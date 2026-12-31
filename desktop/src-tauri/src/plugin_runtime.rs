//! Runs each plugin in its own QuickJS engine and thread, with a memory and a CPU limit.
//! The engine has no file, network or DOM access: a plugin only talks through messages, which the
//! permission broker (Plugin.ts) checks.

use std::{
    cell::RefCell,
    collections::HashMap,
    rc::Rc,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
        mpsc::{self, RecvTimeoutError},
    },
    time::{Duration, Instant},
};

use rquickjs::{Context, Function, Runtime};

#[derive(Clone, Copy)]
pub struct Limits {
    pub memory: usize,
    /// Longest the plugin may run without giving the hand back.
    pub turn: Duration,
    /// Running time allowed within each `window`.
    pub budget: Duration,
    pub window: Duration,
}

pub const LIMITS: Limits = Limits {
    memory: 32 * 1024 * 1024,
    turn: Duration::from_secs(2),
    budget: Duration::from_millis(2500),
    window: Duration::from_secs(10),
};

const MAX_STACK: usize = 512 * 1024;
const MAX_MESSAGES_PER_TURN: usize = 200;
const MAX_MESSAGE_BYTES: usize = 4 * 1024 * 1024;
const MEMORY: &str = "mémoire dépassée";
const CPU: &str = "temps processeur dépassé";
const PRELUDE: &str = include_str!("plugin_prelude.js");

pub struct Handle {
    inbox: mpsc::Sender<String>,
    stop: Arc<AtomicBool>,
}

impl Handle {
    pub fn post(&self, message: String) {
        // A closed inbox means the plugin was already stopped, and the app already told.
        let _ = self.inbox.send(message);
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// Starts a plugin. `emit` receives its messages, and `{"type":"fatal"}` if it has to be stopped.
pub fn spawn(code: String, limits: Limits, emit: impl Fn(String) + Send + 'static) -> Handle {
    let (inbox, messages) = mpsc::channel::<String>();
    let stop = Arc::new(AtomicBool::new(false));
    let stopped = stop.clone();
    std::thread::spawn(move || {
        if let Err(why) = run(&code, limits, &messages, &stopped, &emit)
            && !stopped.load(Ordering::Relaxed)
        {
            emit(serde_json::json!({ "type": "fatal", "reason": why }).to_string());
        }
    });
    Handle { inbox, stop }
}

struct Engine {
    context: Context,
    runtime: Runtime,
    limits: Limits,
    deadline: Arc<Mutex<Instant>>,
    outbox: Rc<RefCell<Vec<String>>>,
    flooded: Rc<RefCell<bool>>,
    window_start: Instant,
    used: Duration,
}

impl Engine {
    fn new(limits: Limits, stop: Arc<AtomicBool>) -> rquickjs::Result<Self> {
        let runtime = Runtime::new()?;
        runtime.set_memory_limit(limits.memory);
        runtime.set_max_stack_size(MAX_STACK);
        let deadline = Arc::new(Mutex::new(Instant::now() + limits.turn));
        let until = deadline.clone();
        runtime.set_interrupt_handler(Some(Box::new(move || {
            stop.load(Ordering::Relaxed) || until.lock().is_ok_and(|end| Instant::now() >= *end)
        })));
        let context = Context::full(&runtime)?;
        let outbox = Rc::new(RefCell::new(Vec::new()));
        let flooded = Rc::new(RefCell::new(false));
        let (out, flood) = (outbox.clone(), flooded.clone());
        context.with(|ctx| {
            let post = Function::new(ctx.clone(), move |message: String| {
                let mut out = out.borrow_mut();
                if out.len() >= MAX_MESSAGES_PER_TURN || message.len() > MAX_MESSAGE_BYTES {
                    *flood.borrow_mut() = true;
                } else {
                    out.push(message);
                }
            })?;
            ctx.globals().set("__post", post)?;
            ctx.eval::<(), _>(PRELUDE)
        })?;
        Ok(Self {
            context,
            runtime,
            limits,
            deadline,
            outbox,
            flooded,
            window_start: Instant::now(),
            used: Duration::ZERO,
        })
    }

    /// One turn of the plugin: `work`, then the promises it started, all within the limits.
    fn turn(
        &mut self,
        emit: &impl Fn(String),
        work: impl FnOnce(&rquickjs::Ctx) -> rquickjs::Result<()>,
    ) -> Result<(), String> {
        if self.window_start.elapsed() >= self.limits.window {
            self.window_start = Instant::now();
            self.used = Duration::ZERO;
        }
        let allowed = self
            .limits
            .turn
            .min(self.limits.budget.saturating_sub(self.used));
        let start = Instant::now();
        let end = start + allowed;
        *self.deadline.lock().map_err(|e| e.to_string())? = end;

        let failure = self.context.with(|ctx| {
            work(&ctx).err().map(|error| match error {
                rquickjs::Error::Exception => {
                    let thrown = ctx.catch();
                    thrown
                        .as_exception()
                        .and_then(|e| e.message())
                        .unwrap_or_else(|| "erreur dans l'extension".into())
                }
                other => other.to_string(),
            })
        });
        // A failed job is a rejected promise: the next ones still run.
        self.context
            .with(|ctx| while Instant::now() < end && ctx.drain_jobs().is_err() {});
        self.used += start.elapsed();

        if Instant::now() >= end {
            return Err(CPU.into());
        }
        let memory = self.runtime.memory_usage().malloc_size;
        if memory as usize > self.limits.memory / 10 * 8 {
            return Err(MEMORY.into());
        }
        if *self.flooded.borrow() {
            return Err("trop de messages".into());
        }
        if let Some(why) = failure {
            return Err(if why.contains("out of memory") {
                MEMORY.into()
            } else {
                why
            });
        }
        let messages = std::mem::take(&mut *self.outbox.borrow_mut());
        messages.into_iter().for_each(emit);
        Ok(())
    }

    /// Milliseconds until the next timer of the plugin, if it has one.
    fn next_timer(&self) -> Option<Duration> {
        let ms: f64 = self
            .context
            .with(|ctx| {
                let next: Function = ctx.globals().get("__nextDelay")?;
                next.call(())
            })
            .unwrap_or(-1.0);
        (ms >= 0.0).then(|| Duration::from_millis(ms as u64))
    }
}

fn run(
    code: &str,
    limits: Limits,
    messages: &mpsc::Receiver<String>,
    stop: &Arc<AtomicBool>,
    emit: &impl Fn(String),
) -> Result<(), String> {
    let mut engine = Engine::new(limits, stop.clone()).map_err(|e| e.to_string())?;
    engine.turn(emit, |ctx| ctx.eval::<(), _>(code))?;
    while !stop.load(Ordering::Relaxed) {
        let received = match engine.next_timer() {
            Some(delay) => messages.recv_timeout(delay),
            None => messages.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match received {
            Ok(message) => engine.turn(emit, |ctx| {
                let deliver: Function = ctx.globals().get("__deliver")?;
                deliver.call((message,))
            })?,
            Err(RecvTimeoutError::Timeout) => engine.turn(emit, |ctx| {
                let run_due: Function = ctx.globals().get("__runDue")?;
                run_due.call(())
            })?,
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    Ok(())
}

#[derive(Default)]
pub struct Plugins {
    running: Mutex<HashMap<u32, Handle>>,
    next: AtomicU32,
}

#[tauri::command]
pub fn plugin_start(
    plugins: tauri::State<'_, Plugins>,
    code: String,
    on_message: tauri::ipc::Channel<String>,
) -> Result<u32, String> {
    let id = plugins.next.fetch_add(1, Ordering::Relaxed);
    let handle = spawn(code, LIMITS, move |message| {
        if let Err(e) = on_message.send(message) {
            tracing::warn!("plugin message not delivered: {e}");
        }
    });
    plugins
        .running
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id, handle);
    Ok(id)
}

#[tauri::command]
pub fn plugin_post(plugins: tauri::State<'_, Plugins>, id: u32, message: String) {
    if let Ok(running) = plugins.running.lock()
        && let Some(handle) = running.get(&id)
    {
        handle.post(message);
    }
}

#[tauri::command]
pub fn plugin_stop(plugins: tauri::State<'_, Plugins>, id: u32) {
    if let Ok(mut running) = plugins.running.lock() {
        running.remove(&id);
    }
}

/// Called when the screen (re)loads: the plugins of the previous page are orphans.
#[tauri::command]
pub fn plugin_stop_all(plugins: tauri::State<'_, Plugins>) {
    if let Ok(mut running) = plugins.running.lock() {
        running.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SMALL: Limits = Limits {
        memory: 8 * 1024 * 1024,
        turn: Duration::from_millis(200),
        budget: Duration::from_millis(400),
        window: Duration::from_secs(10),
    };

    /// The same bootstrap as the app, read from its TypeScript source.
    fn with_bootstrap(plugin: &str) -> String {
        let source = include_str!("../../src/plugins/sandbox.ts");
        let start = source.find("BOOTSTRAP = `").expect("bootstrap") + "BOOTSTRAP = `".len();
        let length = source[start..].find('`').expect("end of bootstrap");
        format!("{}\n{plugin}", &source[start..start + length])
    }

    fn start(plugin: &str) -> (Handle, mpsc::Receiver<serde_json::Value>) {
        let (out, messages) = mpsc::channel();
        let handle = spawn(with_bootstrap(plugin), SMALL, move |m| {
            let _ = out.send(serde_json::from_str(&m).expect("json"));
        });
        (handle, messages)
    }

    fn next(messages: &mpsc::Receiver<serde_json::Value>) -> serde_json::Value {
        messages
            .recv_timeout(Duration::from_secs(5))
            .expect("a message")
    }

    #[test]
    fn answers_hooks_and_pings() {
        let (plugin, out) = start("epikodi.register({ double: async (x) => x * 2 })");
        plugin.post(r#"{"type":"ping"}"#.into());
        assert_eq!(next(&out)["type"], "pong");
        plugin.post(r#"{"type":"hook","id":1,"name":"double","args":[21]}"#.into());
        assert_eq!(next(&out)["result"], 42);
    }

    #[test]
    fn has_timers_and_the_web_helpers_plugins_use() {
        let (_plugin, out) = start(
            r#"setTimeout(() => postMessage({
                q: String(new URLSearchParams({ q: "a b&c" })),
                time: new Date(2026, 0, 1, 9, 5).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
                io: [typeof fetch, typeof XMLHttpRequest, typeof require, typeof process],
            }), 10)"#,
        );
        let answer = next(&out);
        assert_eq!(answer["q"], "q=a+b%26c");
        assert_eq!(answer["time"], "09:05");
        assert_eq!(answer["io"], serde_json::json!(vec!["undefined"; 4]));
    }

    #[test]
    fn stops_a_plugin_that_loops() {
        let (_plugin, out) = start("while (true) {}");
        assert_eq!(
            next(&out),
            serde_json::json!({ "type": "fatal", "reason": CPU })
        );
    }

    #[test]
    fn stops_a_plugin_that_loops_through_promises() {
        let (_plugin, out) = start("const again = () => Promise.resolve().then(again); again()");
        assert_eq!(next(&out)["reason"], CPU);
    }

    #[test]
    fn stops_a_plugin_that_keeps_the_processor_busy_in_slices() {
        let (_plugin, out) = start(
            "setInterval(() => { const end = Date.now() + 150; while (Date.now() < end) {} }, 250)",
        );
        assert_eq!(next(&out)["reason"], CPU);
    }

    #[test]
    fn stops_a_plugin_that_eats_memory() {
        let (_plugin, out) =
            start("const all = []; while (true) all.push(new Array(10000).fill(all.length))");
        assert_eq!(next(&out)["reason"], MEMORY);
    }

    #[test]
    fn runs_the_shipped_plugins() {
        for code in [
            include_str!("../../../plugins/horloge/main.js"),
            include_str!("../../../plugins/veille/main.js"),
            include_str!("../../../plugins/meteo/main.js"),
            include_str!("../../../plugins/source-archive/main.js"),
            include_str!("../../../plugins/metadata-wikipedia/main.js"),
        ] {
            let (plugin, out) = start(code);
            plugin.post(r#"{"type":"ping"}"#.into());
            loop {
                let message = next(&out);
                assert_ne!(message["type"], "fatal", "{message}");
                if message["type"] == "pong" {
                    break;
                }
            }
        }
    }
}
