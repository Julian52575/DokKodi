// Uses the player: playback.events (what is playing) and playback.control (pause when time is up).
let until = null; // timestamp when the playback must pause
let nowPlaying = null;
let ticker = null;

const minutesLeft = () => Math.max(1, Math.ceil((until - Date.now()) / 60000));

function draw() {
  const status = until
    ? `Pause dans ${minutesLeft()} min`
    : nowPlaying
      ? `En lecture : ${nowPlaying}`
      : "Minuteur de veille";
  const controls = until
    ? [{ type: "button", label: "Annuler", action: "cancel" }]
    : [15, 30, 60].map((m) => ({ type: "button", label: `${m} min`, action: "set", value: String(m) }));
  epikodi.ui.set("footer", {
    type: "stack", direction: "row", align: "center", gap: 3, wrap: true, label: "Minuteur de veille",
    children: [{ type: "icon", name: "timer", tone: "muted" }, { type: "text", id: "status", text: status, tone: "muted" }, ...controls],
  });
}

function stopTimer() {
  until = null;
  if (ticker) clearInterval(ticker);
  ticker = null;
}

async function tick() {
  if (until && Date.now() >= until) {
    stopTimer();
    await epikodi.player.pause();
  }
  draw();
}

epikodi.register({
  onAction(action, value) {
    if (action === "set") {
      until = Date.now() + Number(value) * 60000;
      if (ticker) clearInterval(ticker);
      ticker = setInterval(tick, 10_000);
    } else if (action === "cancel") {
      stopTimer();
    }
    draw();
  },
  onPlaybackEvent(event) {
    if (event.kind === "play") nowPlaying = event.title || null;
    if (event.kind === "stop" || event.kind === "ended") {
      nowPlaying = null;
      stopTimer(); // nothing left to pause
    }
    draw();
  },
});

draw();
