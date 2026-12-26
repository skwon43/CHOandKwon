import { changeDesk, distanceGain } from "../../src/venue/world-show";
import { analyzeSong } from "../../src/venue/world-audio-map";
import { floor } from "./floor.js";
import { createFrameMeter } from "./frame-meter.mjs";
import { createWorldVenueScene } from "../../src/venue/preview-scene";
import { WORLD_ART_03_MANIFEST } from "../../src/venue/world-art-release";
const $ = (id) => document.getElementById(id);
const audio = document.querySelector("audio");
const preview = new URLSearchParams(location.search);
const performanceLabel = $("performance");
performanceLabel.hidden = !preview.has("stats");
if (preview.get("quality") === "high") $("quality").value = "high";
let spatial = false,
  desk;
function refreshVolume(player) {
  const gain = spatial && player ? distanceGain(player.x, -player.y) : 1;
  const target = Number($("volume").value) * gain;
  if (audio.volume !== target) audio.volume = target;
}
refreshVolume();
$("volume").oninput = () => refreshVolume(window.venueRenderSnapshot?.().player);
$("seek").oninput = (e) => {
  if (Number.isFinite(audio.duration))
    audio.currentTime = audio.duration * Number(e.target.value);
};
audio.ontimeupdate = () => {
  const s = Math.floor(audio.currentTime);
  $("time").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    $("seek").value = audio.currentTime / audio.duration;
    $("seek").style.setProperty("--played", Number($("seek").value) * 100 + "%");
  }
};
const noop = () => {};

let view = "stage",
  enabled = true,
  local,
  timer;
const scene = createWorldVenueScene($("room"), {
  assetManifest: WORLD_ART_03_MANIFEST,
  diagnostics: true,
  chatLabelClassName: "name",
  chatBubbleClassName: "name",
  onUnavailable() {
    $("signal").textContent = "WebGL unavailable";
    $("track").textContent = "WebGL unavailable";
  },
  onReady() {
    $("ending").disabled =
      $("fog").disabled =
      $("face").disabled =
      $("fit").disabled =
      $("look").disabled =
      $("intro").disabled =
      $("play").disabled =
        false;
    scene.artwork("/sublevel-01-hero.webp");
    scene.billing("local", "FIRST STAGE", "BASEMENT SIGNAL", "");
    camera();
    markMove();
    const meter = createFrameMeter();
    const reset = () => {
      meter.reset();
      performanceLabel.textContent = "";
    };
    document.addEventListener("visibilitychange", reset);
    $("quality").addEventListener("change", reset);
    audio.addEventListener("play", reset);
    audio.addEventListener("pause", reset);
    audio.addEventListener("seeking", reset);
    timer = setInterval(() => {
      const snap = window.venueRenderSnapshot();
      const state = snap.stage;
      refreshVolume(snap.player);
      if (!performanceLabel.hidden && !document.hidden) {
        const sample = meter.sample(performance.now(), snap.frames);
        if (sample) {
          const average = sample.average ? " · 10S AVG " + sample.average : "";
          performanceLabel.textContent =
            " / " + snap.quality.toUpperCase() + " " + Math.round(snap.sceneScale * 100)
            + "% · " + sample.fps + " FPS" + average;
        }
      }
      $("meters").textContent = snap.fps + " FPS / " + snap.drawCalls + " DRAWS";
      $("meters").textContent += " · " + (state?.passage ?? "Standby");
      $("signal").textContent = audio.paused
        ? "STANDBY"
        : state?.house.blackout > 0.6
          ? "BLACKOUT"
          : state?.house.rig < 0.5
            ? "SPOTLIGHT"
            : state?.reactive
              ? state.look.toUpperCase() +
                "  /  BASS " +
                Math.round(state.bass * 100) +
                "%"
              : "TIMELINE";
    }, 150);
  },
  onDanceChange(move) {
    markMove(move);
    if (move && (view === "stage" || view === "cinema" || view === "eyes")) closeUp();
  },
  // The soundcheck has no presence server to echo movement back.
  onPose(pose) {
    Object.assign(guests[0], pose);
    guests[0].sequence++;
  },
  onGesture: noop,
  onRenderResolution: noop,
  musicElement: { current: audio },
  getSharedClock: () =>
    audio.paused
      ? null
      : {
          clientMidpointMs: performance.now(),
          session: {
            serverTimeMs: audio.currentTime * 1000,
            startedAtMs: 0,
            loop: false,
            track: {
              id: "local",
              title: $("track").textContent,
              durationSeconds: audio.duration,
            },
          },
        },
});
function camera(mode = "stage") {
  view = mode;
  window.setVenueCameraPreview?.(null);
  scene.changeCamera(mode === "portrait" ? "follow" : mode);
  for (const el of document.querySelectorAll("[data-camera]")) {
    el.setAttribute("aria-pressed", String(mode === el.dataset.camera));
  }
  $("portrait").setAttribute("aria-pressed", String(mode === "portrait"));
  $("view").textContent =
    mode === "stage"
      ? matchMedia("(pointer:coarse)").matches
        ? "Walk"
        : "Walk / WASD"
      : "Stage view";
  document.body.classList.toggle(
    "mobile-move",
    ["follow", "eyes", "free"].includes(mode),
  );
}
function startWalking() {
  if (view === "stage" || view === "cinema" || view === "portrait") camera("follow");
}
function toggleHud(hidden) {
  $("console").open = false;
  $("hud").hidden = hidden;
  $("restore").hidden = !hidden;
  if (hidden) $("room").querySelector("canvas")?.focus({ preventScroll: true });
}
$("hide").onclick = () => toggleHud(true);
$("restore").onclick = () => toggleHud(false);
$("open").onclick = () => $("file").click();
$("portrait").onclick = () => {
  closeUp();
  $("console").open = false;
};
window.addEventListener(
  "keydown",
  (event) => {
    if (
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.isComposing ||
      event.defaultPrevented ||
      event.repeat
    )
      return;
    if (event.key === "Escape") {
      toggleHud(false);
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest("select,textarea,input:not([type=range]),[contenteditable]")
    )
      return;
    if (event.code === "KeyH") toggleHud(!$("hud").hidden);
    if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(event.code)) {
      if (event.code.startsWith("Arrow") && event.target instanceof HTMLInputElement)
        return;
      if (event.code.startsWith("Arrow"))
        $("room").querySelector("canvas")?.focus({ preventScroll: true });
      startWalking();
      $("console").open = false;
    }
  },
  true,
);
$("room").addEventListener(
  "pointerdown",
  () => {
    $("console").open = false;
    startWalking();
  },
  true,
);
for (const button of document.querySelectorAll("[data-step]")) {
  const [right, ahead] = button.dataset.step.split(",").map(Number);
  let stepping;
  const stop = () => clearInterval(stepping);
  button.onpointerdown = (event) => {
    if (!event.isPrimary) return;
    button.setPointerCapture(event.pointerId);
    stop();
    // Match the 3.6 units/s keyboard walk, even on a held touch.
    const step = () => scene.nudge(right * 0.18, ahead * 0.18);
    step();
    stepping = setInterval(step, 50);
  };
  button.onlostpointercapture = stop;
  window.addEventListener("blur", stop);
}
scene.setQuality($("quality").value);
const guests = [
  {
    id: "self",
    role: "audience",
    displayName: "You",
    sequence: 1,
    x: 0,
    y: -2,
    floor: 0,
    heading: 0,
    clip: "Idle",
  },
  {
    id: "dj",
    role: "performer",
    displayName: "DJ",
    sequence: 1,
    x: 0,
    y: 10.91,
    floor: 0.75,
    heading: Math.PI,
    clip: "Idle",
  },
];
let crowd = 22;
function populate() {
  scene.update({
    desk,
    serverTime: Date.now(),
    selfId: "self",
    active: true,
    guests: crowd
      ? [...guests, ...(crowd === 22 ? floor.filter((_, i) => i % 2 === 0) : floor)]
      : guests,
  });
  $("crowd").textContent = "Crowd: " + (crowd || "OFF");
}
populate();
$("crowd").onclick = () => {
  crowd = crowd === 22 ? floor.length : crowd ? 0 : 22;
  populate();
};
function markMove(move) {
  for (const el of document.querySelectorAll("[data-move]"))
    el.setAttribute("aria-pressed", String(Number(el.dataset.move) === move));
}
for (const el of document.querySelectorAll("[data-move]"))
  el.onclick = () => scene.chooseDance(Number(el.dataset.move));
$("photo").onclick = () => scene.photo();
$("film").onclick = () => {
  if (!scene.clip()) {
    $("film").textContent = "Unavailable";
    return;
  }
  $("film").disabled = true;
  $("film").textContent = "Recording…";
  setTimeout(() => {
    $("film").disabled = false;
    $("film").textContent = "12s silent";
  }, 12100);
};
$("analyze").onclick = async () => {
  const src = audio.src;
  $("analyze").disabled = true;
  $("analysis").textContent = "Analyzing…";
  try {
    const file = $("file").files[0];
    if (file?.size > 50 * 1024 * 1024 || audio.duration > 600) throw Error();
    const map = await analyzeSong(file ?? (await (await fetch(src)).blob()));
    if (src !== audio.src) return;
    desk = {
      ...(desk ?? changeDesk(undefined, "local", "Auto", Date.now())),
      program: { bpm: map.bpm, offset: map.offset, drops: map.drops, cues: [] },
    };
    populate();
    $("analysis").textContent =
      (map.bpm ? map.bpm + " BPM" : "Tempo uncertain") +
      (map.drops.length ? " · " + map.drops.join("s / ") + "s" : "");
  } catch {
    if (src === audio.src)
      $("analysis").textContent = "Unavailable · max 50 MiB / 10 min";
  } finally {
    $("analyze").disabled = false;
  }
};
$("fog").onclick = () => scene.fireFog();
$("face").onclick = () => {
  const n = (window.venueRenderSnapshot().player.features.tone + 1) % 8;
  scene.setPreviewAppearance(n);
  $("face").textContent = "Look " + (n + 1);
  closeUp();
};
$("fit").onclick = () => {
  const player = window.venueRenderSnapshot().player;
  const index = (player.outfit + 1) % 12;
  scene.setPreviewOutfit(index);
  $("fit").textContent = "Outfit " + (index + 1);
  closeUp();
};
function closeUp() {
  const player = window.venueRenderSnapshot().player;
  if (!player) return;
  camera("portrait");
  const x = player.x - 3.35 * Math.sin(player.heading);
  const z = -player.y - 3.35 * Math.cos(player.heading);
  window.setVenueCameraPreview(
    [x, player.floor + 1.29, z],
    [player.x, player.floor + 0.79, -player.y],
    51,
  );
}
$("look").onchange = (e) => scene.setClubLook(e.target.value);
for (const el of document.querySelectorAll("[data-camera]"))
  el.onclick = () => {
    camera(el.dataset.camera);
    $("console").open = false;
  };
for (const el of document.querySelectorAll("[data-act]"))
  el.onclick = () => {
    desk = changeDesk(desk, "local", el.dataset.act, Date.now());
    populate();
    document
      .querySelector("[data-act=Laser]")
      .setAttribute("aria-pressed", String(desk.lasers));
  };
$("space").onclick = () => {
  spatial = !spatial;
  scene.spatial(spatial);
  $("space").setAttribute("aria-pressed", String(spatial));
};
$("cheer").onclick = () => scene.cheer();
$("quality").onchange = (e) => scene.setQuality(e.target.value);
$("view").onclick = () => {
  camera(view === "stage" ? "follow" : "stage");
  $("console").open = false;
};
$("ending").onclick = () => {
  if (!Number.isFinite(audio.duration)) return;
  audio.currentTime = Math.max(0, audio.duration - 6);
  $("console").open = false;
  start();
};

$("intro").onclick = () => {
  $("console").open = false;
  audio.currentTime = 0;
  start();
};
$("play").onclick = () => (audio.paused ? start() : audio.pause());
function start() {
  audio.play().catch(() => {
    $("track").textContent = "Cannot play audio. Select another file.";
  });
}
function updatePlay() {
  $("play").classList.toggle("playing", !audio.paused);
  const label = audio.paused ? "Play" : "Pause";
  $("play").title = label;
  $("play").setAttribute("aria-label", label);
}
audio.onplaying = audio.onpause = updatePlay;
$("file").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (local) URL.revokeObjectURL(local);
  if (desk) {
    delete desk.program;
    populate();
  }
  $("analysis").textContent = "";
  scene.billing("local", "SUBLEVEL 01", file.name.replace(/\.[a-z0-9]+$/i, ""), "");
  audio.src = local = URL.createObjectURL(file);
  $("track").textContent = file.name;
  start();
};
$("reactive").onclick = () => {
  enabled = !enabled;
  $("reactive").textContent = "Reactive: " + (enabled ? "ON" : "OFF");
  scene.setMusicReactive(enabled);
};
window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  clearInterval(timer);
  scene.dispose();
  if (local) URL.revokeObjectURL(local);
});
