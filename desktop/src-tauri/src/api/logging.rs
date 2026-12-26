//! HTTP logs as JSON lines with OpenTelemetry semantic-convention field names, in a set of
//! files capped at MAX_FILES x MAX_FILE_BYTES (50 MB): the oldest file is overwritten first.

use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Instant,
};

use axum::{
    extract::{Request, State},
    middleware::Next,
    response::Response,
};
use tracing_subscriber::{
    EnvFilter, Layer as _, filter::filter_fn, fmt, layer::SubscriberExt, util::SubscriberInitExt,
};

const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_FILES: usize = 5;
const FILE_NAME: &str = "http.log";

/// Events from this module go to the log folder only; the terminal gets the "listening on" lines.
const FILE_ONLY: &str = module_path!();

/// Writes to `http.log`; past `max_bytes` it shifts `http.log.N` to `.N+1` and drops the last.
pub struct RotatingFile {
    dir: PathBuf,
    max_bytes: u64,
    max_files: usize,
    file: File,
    size: u64,
}

impl RotatingFile {
    pub fn open(dir: &Path, max_bytes: u64, max_files: usize) -> io::Result<Self> {
        fs::create_dir_all(dir)?;
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join(FILE_NAME))?;
        let size = file.metadata()?.len();
        Ok(Self {
            dir: dir.to_path_buf(),
            max_bytes,
            max_files,
            file,
            size,
        })
    }

    fn path(&self, n: usize) -> PathBuf {
        if n == 0 {
            self.dir.join(FILE_NAME)
        } else {
            self.dir.join(format!("{FILE_NAME}.{n}"))
        }
    }

    fn rotate(&mut self) -> io::Result<()> {
        let _ = fs::remove_file(self.path(self.max_files - 1));
        for n in (0..self.max_files - 1).rev() {
            let _ = fs::rename(self.path(n), self.path(n + 1));
        }
        self.file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.path(0))?;
        self.size = 0;
        Ok(())
    }
}

impl Write for RotatingFile {
    /// tracing writes one whole line per call, so a line never spans two files.
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if self.size > 0 && self.size + buf.len() as u64 > self.max_bytes {
            self.rotate()?;
        }
        let n = self.file.write(buf)?;
        self.size += n as u64;
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

/// Console (readable, startup lines only) + log dir (JSON, everything). RUST_LOG overrides the default level.
pub fn init(log_dir: &Path) {
    let filter = || EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let file_layer = match RotatingFile::open(log_dir, MAX_FILE_BYTES, MAX_FILES) {
        Ok(f) => Some(
            fmt::layer()
                .json()
                .flatten_event(true)
                .with_writer(Mutex::new(f))
                .with_filter(filter()),
        ),
        Err(e) => {
            eprintln!("HTTP logs not written to {}: {e}", log_dir.display());
            None
        }
    };
    let _ = tracing_subscriber::registry()
        .with(
            fmt::layer()
                .with_filter(filter())
                .with_filter(filter_fn(|m| m.target() != FILE_ONLY)),
        )
        .with(file_layer)
        .try_init();
}

pub fn server_stopped(server: &'static str, e: &dyn std::fmt::Display) {
    tracing::error!(server.name = server, error.r#type = %e, "{server} server stopped: {e}");
}

/// One event per request; 5xx are errors, 4xx warnings. Logs the path only, never the query.
pub async fn log_request(State(server): State<&'static str>, req: Request, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_owned();
    let start = Instant::now();
    let res = next.run(req).await;
    let status = res.status().as_u16();
    let duration = start.elapsed().as_secs_f64();
    macro_rules! event {
        ($level:ident) => {
            tracing::$level!(
                server.name = server,
                http.request.method = %method,
                url.path = %path,
                http.response.status_code = status,
                http.server.request.duration = duration,
                error.r#type = (status >= 500).then(|| status.to_string()),
                "{method} {path} {status}"
            )
        };
    }
    match status {
        500.. => event!(error),
        400..=499 => event!(warn),
        _ => event!(info),
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_at_most_max_files_of_max_bytes() {
        let dir = std::env::temp_dir().join(format!("dokkodi-log-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut w = RotatingFile::open(&dir, 100, 3).unwrap();
        for i in 0..50 {
            w.write_all(format!("line {i:02} {}\n", "x".repeat(30)).as_bytes())
                .unwrap();
        }
        let mut names: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(names, ["http.log", "http.log.1", "http.log.2"]);
        for n in &names {
            assert!(fs::metadata(dir.join(n)).unwrap().len() <= 100, "{n}");
        }
        assert!(
            fs::read_to_string(dir.join("http.log"))
                .unwrap()
                .contains("line 49")
        );
        fs::remove_dir_all(&dir).unwrap();
    }
}
