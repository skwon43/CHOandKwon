// Loaded only by the isolated local voice harness. Never log paths, IDs or SDP.
const { channel } = require("node:diagnostics_channel");
const { performance } = require("node:perf_hooks");
let tick = performance.now();
setInterval(() => {
  const now = performance.now();
  const lag = Math.round(now - tick - 50);
  if (lag >= 80) console.log("voice-timing lag", Date.now(), lag);
  tick = now;
}, 50).unref();
channel("http.server.request.start").subscribe(({ request, response }) => {
  if (request.url.split("?", 1)[0] !== "/api/showcase/live") return;
  const start = performance.now();
  response.once("close", () => {
    console.log(
      "voice-timing",
      request.method,
      Date.now(),
      Math.round(performance.now() - start),
      response.writableFinished ? response.statusCode : "cancelled",
    );
  });
});
channel("kc.db.local-snapshot").subscribe(({ ms }) => {
  console.log("voice-timing snapshot", Date.now(), ms);
});
