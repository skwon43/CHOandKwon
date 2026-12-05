import {
  type AnimationAction,
  AnimationMixer,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Quaternion,
  RingGeometry,
  Scene,
  type Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { createArtLighting } from "../../docs/world-02-a/studio/art-light";
import { type AvatarAsset, disposeAsset } from "../../docs/world-02-a/studio/assets";
import { createStudioCamera, setAspect } from "../../docs/world-02-a/studio/camera";
import { loadWorldPreviewAssets } from "./preview-assets";
import { createVenueRenderSurface } from "./render-surface";
import {
  getStudioSpawn,
  hasStudioLineOfSight,
  moveStudioPlayer,
  type StudioPose,
} from "./studio-motion";
import {
  createWorldAvatarChat,
  WORLD_CHAT_BUBBLE_RANGE_SQUARED,
  type WorldAvatarChatBubble,
} from "./world-avatar-chat";
import { createWorldAvatarPicker } from "./world-avatar-picking";
import type {
  WorldGesture,
  WorldGuest,
  WorldPose,
  WorldSnapshot,
} from "./world-contract";
import {
  createAutoWorldResolution,
  WORLD_RENDER_SCALES,
  type WorldQuality,
  type WorldRenderScale,
  worldRenderScale,
  worldScenePixelRatio,
} from "./world-render-quality";

export type { WorldAvatarChatBubble } from "./world-avatar-chat";

export type WorldRenderResolution = {
  scale: WorldRenderScale;
  nativeDpr: number;
  pixelRatio: number;
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
};

type SceneOptions = {
  onUnavailable(): void;
  onReady(): void;
  onRenderResolution(resolution: WorldRenderResolution): void;
  onPose(pose: WorldPose): void;
  onGesture(): void;
  onSelectGuest?(id: string, anchor: { x: number; y: number }): void;
  chatBubbleClassName: string;
  chatLabelClassName: string;
  diagnostics?: boolean;
};

const speed = 3.6;
const fadeSeconds = 0.16;
const movementKeys = new Set([
  "w",
  "s",
  "a",
  "d",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
]);
const effectSeconds = 1.65;
const selectDragThreshold = 8;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const smoothstep = (value: number) => {
  const u = clamp(value, 0, 1);
  return u * u * (3 - 2 * u);
};
const turnTo = (current: number, target: number) =>
  Math.atan2(Math.sin(target - current), Math.cos(target - current));

function createGuestAvatar(
  asset: AvatarAsset,
  guest: WorldGuest,
  layer: HTMLElement,
  labelClassName: string,
  selectLabel?: (label: HTMLElement) => void,
) {
  const root = new Group();
  root.name = "B-03 participant";
  root.userData.avatarId = "B-03";
  const effectRoot = new Group();
  const rig = clone(asset.root);
  root.add(effectRoot);
  effectRoot.add(rig);
  root.position.set(guest.x, guest.floor, -guest.y);
  root.rotation.y = guest.heading;

  const mixer = new AnimationMixer(rig);
  const actions = {
    Idle: mixer.clipAction(asset.idle),
    Walk: mixer.clipAction(asset.walk),
  };
  let current: AnimationAction = actions[guest.clip].play();
  const skeletons = new Set<Skeleton>();
  const hitMeshes: Mesh[] = [];
  rig.traverse((object) => {
    if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
  });
  rig.traverseVisible((object) => {
    if (object instanceof Mesh) hitMeshes.push(object);
  });
  const arm = rig.getObjectByName("upperarm_r");
  const head = rig.getObjectByName("head");
  const previousArmPose = new Quaternion();
  const boneWorld = new Quaternion();
  const reach = new Quaternion();
  const side = new Vector3();
  const up = new Vector3(0, 1, 0);
  let armPosed = false;
  let effect: "gesture" | "stagger" | "recover" | null = null;

  const label = selectLabel
    ? document.createElement("button")
    : document.createElement("span");
  label.className = labelClassName;
  label.dataset.testid = "world-avatar-label";
  label.dataset.guestId = guest.id;
  label.textContent = guest.displayName;
  if (label instanceof HTMLButtonElement && selectLabel) {
    label.type = "button";
    label.setAttribute("aria-haspopup", "dialog");
    label.setAttribute("aria-expanded", "false");
    label.style.pointerEvents = "auto";
    label.style.cursor = "pointer";
    label.addEventListener("click", () => selectLabel(label));
  }
  layer.append(label);

  function animateGesture(event: WorldGesture | null, age: number) {
    effect = null;
    effectRoot.position.set(0, 0, 0);
    effectRoot.rotation.set(0, 0, 0);
    if (!event || age < 0 || age >= effectSeconds) return;
    if (event.actorId === guest.id && age < 0.67) {
      const forward = smoothstep(age / 0.22) * (1 - smoothstep((age - 0.26) / 0.4));
      effect = "gesture";
      effectRoot.rotation.x = -0.16 * forward;
      effectRoot.position.z = -0.09 * forward;
      if (arm) {
        previousArmPose.copy(arm.quaternion);
        armPosed = true;
        arm.getWorldQuaternion(boneWorld).invert();
        side
          .set(1, 0, 0)
          .applyAxisAngle(up, root.rotation.y)
          .applyQuaternion(boneWorld)
          .normalize();
        arm.quaternion.multiply(reach.setFromAxisAngle(side, 1.34 * forward));
      }
      return;
    }
    if (event.targetId === guest.id && age >= 0.2) {
      const recoil =
        smoothstep((age - 0.2) / 0.5) * (1 - smoothstep((age - 0.96) / 0.66));
      effect = age < 0.96 ? "stagger" : "recover";
      effectRoot.rotation.x = 1.21 * recoil;
      effectRoot.rotation.z = -0.12 * recoil;
      effectRoot.position.z = 0.24 * recoil;
    }
  }

  return {
    root,
    label,
    hitMeshes,
    tick(clip: WorldPose["clip"], dt: number, event: WorldGesture | null, age: number) {
      if (armPosed && arm) {
        arm.quaternion.copy(previousArmPose);
        armPosed = false;
      }
      const next = actions[clip];
      if (next !== current) {
        next.reset().setEffectiveWeight(1).play();
        current.crossFadeTo(next, fadeSeconds, false);
        current = next;
      }
      mixer.update(dt);
      animateGesture(event, age);
    },
    setName(displayName: string) {
      label.textContent = displayName;
    },
    appearance() {
      return { clip: current.getClip().name, clipTime: current.time, effect };
    },
    labelAnchor(target: Vector3) {
      // B-03's head joint starts at the base of the neck. The local offset clears the crown.
      if (head) return target.set(0, 0.22, 0).applyMatrix4(head.matrixWorld);
      target.copy(root.position);
      target.y += 0.16 + 1.76 * Math.cos(effectRoot.rotation.x);
      return target;
    },
    bodyAnchor(target: Vector3) {
      return target.set(0, 1.12, 0).applyMatrix4(effectRoot.matrixWorld);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(rig);
      for (const skeleton of skeletons) skeleton.dispose();
      label.remove();
      root.removeFromParent();
    },
  };
}

type GuestActor = { guest: WorldGuest; avatar: ReturnType<typeof createGuestAvatar> };

function addAvatarLighting(scene: Scene) {
  const sky = new HemisphereLight("#c3d4f4", "#514650", 0.68);
  const key = new DirectionalLight("#fff4e9", 0.46);
  const rim = new DirectionalLight("#98a7fb", 0.26);
  const amber = new PointLight("#ffb777", 28, 17);
  key.position.set(-4.5, 10, 5.8);
  rim.position.set(3, 4, -8);
  amber.position.set(0, 3.4, 11);
  scene.add(sky, key, rim, amber);
}

function playGestureSound(context: AudioContext) {
  if (context.state !== "running") return;
  const start = context.currentTime;
  const voice = context.createOscillator();
  const volume = context.createGain();
  voice.type = "sine";
  voice.frequency.setValueAtTime(145, start);
  voice.frequency.exponentialRampToValueAtTime(49, start + 0.085);
  volume.gain.setValueAtTime(0.075, start);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
  voice.connect(volume).connect(context.destination);
  voice.onended = () => {
    voice.disconnect();
    volume.disconnect();
  };
  voice.start(start);
  voice.stop(start + 0.12);
}

export function createWorldVenueScene(host: HTMLElement, options: SceneOptions) {
  let unavailable = false;
  let loadError: string | null = null;
  const fail = (error: string) => {
    if (unavailable) return;
    unavailable = true;
    loadError = error;
    options.onUnavailable();
  };
  let quality: WorldQuality = "auto";
  let autoResolution = createAutoWorldResolution();
  let nativeDpr = window.devicePixelRatio;
  const surface = createVenueRenderSurface(
    host,
    "#111019",
    () => fail("WebGL context lost."),
    worldScenePixelRatio(quality, nativeDpr, autoResolution.scale),
  );
  if (!surface) {
    fail("WebGL2 is unavailable.");
    return {
      update(_snapshot: WorldSnapshot | null) {},
      setChatBubbles(_messages: readonly WorldAvatarChatBubble[]) {},
      setQuality(_quality: WorldQuality) {},
      setInputBlocked(_blocked: boolean) {},
      setSelectedGuest(_id: string | null) {},
      nudge(_right: number, _ahead: number) {},
      dispose() {},
    };
  }
  const { scene, canvas, renderer } = surface;
  const avatarScene = new Scene();
  const actors = new Group();
  avatarScene.add(actors);
  const selectionRing = new Mesh(
    new RingGeometry(0.348, 0.365, 48),
    new MeshBasicMaterial({
      color: "#ab85ff",
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.visible = false;
  avatarScene.add(selectionRing);
  const picker = createWorldAvatarPicker();
  addAvatarLighting(avatarScene);
  const art = createArtLighting(scene, renderer);
  renderer.info.autoReset = false;
  canvas.tabIndex = 0;
  canvas.dataset.testid = "world-play-canvas";
  canvas.setAttribute("aria-label", "3D 공연장 이동 화면");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  const labels = document.createElement("div");
  labels.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:hidden";
  host.append(labels);
  const chat = createWorldAvatarChat(labels, options.chatBubbleClassName);

  const controller = new AbortController();
  const { signal } = controller;
  const guests = new Map<string, GuestActor>();
  const keys = new Set<string>();
  const labelAnchor = new Vector3();
  const projected = new Vector3();
  const selectionAnchor = new Vector3();
  const hoverCameraPosition = new Vector3();
  const hoverCameraOrientation = new Quaternion();
  let snapshot: WorldSnapshot | null = null;
  let latestGesture: WorldGesture | null = null;
  let heardGesture: string | null = null;
  let audio: AudioContext | undefined;
  let room: Awaited<ReturnType<typeof loadWorldPreviewAssets>> | undefined;
  let camera: ReturnType<typeof createStudioCamera> | undefined;
  let screenWidth = 0;
  let screenHeight = 0;
  let renderResolution: WorldRenderResolution | null = null;
  let resolutionOverride: WorldRenderScale | null = null;
  let localId: string | null = null;
  let pose: StudioPose | undefined;
  let heading = 0;
  let desiredHeading = 0;
  let clip: WorldPose["clip"] = "Idle";
  let lastCollision: string | null = null;
  let lastPublished: WorldPose | undefined;
  let nextSend = 0;
  let nudgeUntil = 0;
  let settleAfter = 0;
  let frameRequest = 0;
  let previousFrame = 0;
  let frames = 0;
  let drawCalls = 0;
  let triangles = 0;
  let frameMs = 0;
  let pointer: {
    id: number;
    x: number;
    y: number;
    startX: number;
    startY: number;
    select: boolean;
    dragged: boolean;
  } | null = null;
  let hoverPosition: { x: number; y: number } | null = null;
  let hoveredId: string | null = null;
  let selectedId: string | null = null;
  let nextHoverCheck = 0;
  let hoverDirty = false;
  let inputBlocked = false;
  let disposed = false;

  const localGuest = () => snapshot?.guests.find(({ id }) => id === snapshot?.selfId);
  const localPose = (): WorldPose | undefined =>
    pose && { x: pose.x, y: pose.y, floor: pose.floor, heading, clip };

  function setHoveredGuest(id: string | null) {
    if (hoveredId === id) return;
    guests.get(hoveredId ?? "")?.avatar.label.removeAttribute("data-hovered");
    hoveredId = id;
    if (id) guests.get(id)?.avatar.label.setAttribute("data-hovered", "");
    canvas.style.cursor = id ? "pointer" : "";
  }

  function setSelectedGuest(id: string | null) {
    const next = id === snapshot?.selfId ? null : id;
    if (selectedId === next) return;
    const prior = guests.get(selectedId ?? "")?.avatar.label;
    prior?.removeAttribute("data-selected");
    prior?.setAttribute("aria-expanded", "false");
    selectedId = next;
    const label = guests.get(next ?? "")?.avatar.label;
    label?.setAttribute("data-selected", "");
    label?.setAttribute("aria-expanded", "true");
  }

  function selectGuestLabel(id: string, label: HTMLElement) {
    const avatar = guests.get(id)?.avatar;
    if (!avatar || !room || !camera || !localId || id === localId || label.hidden)
      return;
    avatar.labelAnchor(selectionAnchor).y -= 0.12;
    if (picker.blocked(room.plan, camera.live.position, selectionAnchor)) return;
    const bounds = label.getBoundingClientRect();
    options.onSelectGuest?.(id, {
      x: bounds.left + bounds.width / 2,
      y: bounds.bottom,
    });
  }

  function* avatarPickTargets() {
    for (const { guest, avatar } of guests.values()) {
      yield { id: guest.id, position: avatar.root.position, meshes: avatar.hitMeshes };
    }
  }

  function guestAt(x: number, y: number) {
    if (!room || !camera || !localId || !snapshot?.active || !options.onSelectGuest)
      return null;
    return picker.pick(
      camera.live,
      canvas.getBoundingClientRect(),
      x,
      y,
      avatarPickTargets(),
      room.plan,
      localId,
    );
  }

  function syncGuests() {
    if (!room || !camera) return;
    const active = snapshot?.active ? snapshot.guests : [];
    const activeIds = new Set(active.map(({ id }) => id));
    if (hoveredId && !activeIds.has(hoveredId)) setHoveredGuest(null);
    if (selectedId && !activeIds.has(selectedId)) setSelectedGuest(null);
    for (const [id, entry] of guests) {
      if (activeIds.has(id)) continue;
      entry.avatar.dispose();
      guests.delete(id);
    }
    for (const guest of active) {
      const existing = guests.get(guest.id);
      if (existing) {
        if (guest.sequence >= existing.guest.sequence) {
          if (existing.guest.displayName !== guest.displayName)
            existing.avatar.setName(guest.displayName);
          existing.guest = guest;
        }
      } else {
        const avatar = createGuestAvatar(
          room.avatar,
          guest,
          labels,
          options.chatLabelClassName,
          options.onSelectGuest && guest.id !== snapshot?.selfId
            ? (label) => selectGuestLabel(guest.id, label)
            : undefined,
        );
        if (guest.id === selectedId) {
          avatar.label.setAttribute("data-selected", "");
          avatar.label.setAttribute("aria-expanded", "true");
        }
        hoverDirty = true;
        actors.add(avatar.root);
        guests.set(guest.id, { guest, avatar });
      }
    }
    const self = localGuest();
    if (snapshot?.active && self && self.id !== localId) {
      localId = self.id;
      pose = { x: self.x, y: self.y, floor: self.floor, surface: "Main" };
      heading = desiredHeading = self.heading;
      clip = self.clip;
      lastCollision = null;
      lastPublished = localPose();
      nextSend = 0;
      camera.reset();
    }
    if (!snapshot?.active && localId !== null) {
      localId = null;
      pose = getStudioSpawn(room.plan);
      keys.clear();
      camera.reset();
    }
  }

  function update(next: WorldSnapshot | null) {
    snapshot = next;
    if (
      next?.gesture &&
      (!latestGesture || next.gesture.startedAt >= latestGesture.startedAt)
    ) {
      latestGesture = next.gesture;
    }
    if (!next?.active) latestGesture = null;
    syncGuests();
  }

  function applyRenderResolution() {
    const scale = resolutionOverride ?? worldRenderScale(quality, autoResolution.scale);
    const pixelRatio = worldScenePixelRatio(quality, nativeDpr, scale);
    surface?.setBufferPixelRatio(pixelRatio);
    if (!screenWidth || !screenHeight) return;
    const context = renderer.getContext();
    const next = {
      scale,
      nativeDpr,
      pixelRatio,
      width: context.drawingBufferWidth,
      height: context.drawingBufferHeight,
      cssWidth: screenWidth,
      cssHeight: screenHeight,
    };
    if (
      renderResolution?.scale === scale &&
      renderResolution.nativeDpr === next.nativeDpr &&
      renderResolution.pixelRatio === next.pixelRatio &&
      renderResolution.width === next.width &&
      renderResolution.height === next.height &&
      renderResolution.cssWidth === next.cssWidth &&
      renderResolution.cssHeight === next.cssHeight
    )
      return;
    renderResolution = next;
    options.onRenderResolution(next);
  }

  function applyQuality() {
    const haze = avatarScene.getObjectByName("Art light haze");
    if (haze) haze.visible = quality !== "low";
    applyRenderResolution();
  }

  surface.observeSize((width, height) => {
    screenWidth = width;
    screenHeight = height;
    if (camera) setAspect(camera.live, width / height);
    autoResolution.reset();
    applyRenderResolution();
  });

  let dprQuery: MediaQueryList | undefined;
  function watchDevicePixelRatio() {
    dprQuery?.removeEventListener("change", watchDevicePixelRatio);
    const next = window.devicePixelRatio;
    dprQuery = window.matchMedia(`(resolution: ${next}dppx)`);
    dprQuery.addEventListener("change", watchDevicePixelRatio, { signal });
    if (next === nativeDpr) return;
    nativeDpr = next;
    autoResolution.reset();
    applyRenderResolution();
  }
  watchDevicePixelRatio();
  window.addEventListener(
    "resize",
    () => {
      if (window.devicePixelRatio !== nativeDpr) watchDevicePixelRatio();
    },
    { signal },
  );
  document.addEventListener("visibilitychange", () => autoResolution.reset(), {
    signal,
  });

  function unlockAudio() {
    if (!snapshot?.gestureAvailable && !snapshot?.gestureConsent) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume().catch(() => {});
    } catch {
      // Animation and the server event remain usable on browsers without audio.
    }
  }

  function requestGesture() {
    if (!snapshot?.active || !snapshot.gestureAvailable || !pose || !localId) return;
    const forwardX = -Math.sin(heading);
    const forwardY = Math.cos(heading);
    const facing = snapshot.guests.some((guest) => {
      if (!pose || guest.id === localId) return false;
      const dx = guest.x - pose.x;
      const dy = guest.y - pose.y;
      const distance = Math.hypot(dx, dy, guest.floor - pose.floor);
      return (
        distance > 0.07 &&
        distance <= 1.5 &&
        dx * forwardX + dy * forwardY >= 0.52 * distance
      );
    });
    if (facing) {
      unlockAudio();
      options.onGesture();
    }
  }

  function advance(right: number, ahead: number, distance: number) {
    if (!pose || !room || !camera || !localId || !snapshot?.active) return false;
    const prior = pose;
    const travel = { right, ahead, lift: 0 };
    const result = moveStudioPlayer(
      room.plan,
      prior,
      camera.heading(travel, distance),
      localGuest()?.role ?? "audience",
    );
    pose = result.pose;
    lastCollision = result.hit;
    const x = pose.x - prior.x;
    const y = pose.y - prior.y;
    if (Math.hypot(x, y) < 0.00001) return false;
    desiredHeading = -Math.atan2(x, y);
    return true;
  }

  function nudge(right: number, ahead: number) {
    if (inputBlocked || !Number.isFinite(right) || !Number.isFinite(ahead)) return;
    const amount = Math.max(1, Math.hypot(right, ahead));
    if (advance(right / amount, ahead / amount, Math.min(amount, 1))) {
      heading = desiredHeading;
      nudgeUntil = performance.now() + 180;
      settleAfter = nudgeUntil + 230;
    }
  }

  function publishPose(now: number) {
    if (!localId || !snapshot?.active) return;
    const current = localPose();
    if (!current) return;
    const previous = lastPublished;
    const changedClip = current.clip !== previous?.clip;
    if (
      previous &&
      !changedClip &&
      (now < nextSend ||
        (Math.hypot(
          current.x - previous.x,
          current.y - previous.y,
          current.floor - previous.floor,
        ) < 0.004 &&
          Math.abs(turnTo(previous.heading, current.heading)) < 0.02))
    )
      return;
    lastPublished = current;
    nextSend = now + 66;
    options.onPose(current);
  }

  function settlePrediction(now: number, dt: number) {
    const self = localGuest();
    if (
      !pose ||
      !room ||
      !localId ||
      !snapshot?.active ||
      snapshot.awaitingPose ||
      !self ||
      clip !== "Idle" ||
      self.clip !== "Idle" ||
      now < settleAfter
    )
      return;
    const dx = self.x - pose.x;
    const dy = self.y - pose.y;
    const distance = Math.hypot(dx, dy, self.floor - pose.floor);
    const turn = turnTo(heading, self.heading);
    if (distance < 0.004 && Math.abs(turn) < 0.004) return;

    const blend = 1 - Math.exp(-16 * dt);
    const correction = moveStudioPlayer(
      room.plan,
      pose,
      [dx * blend, dy * blend],
      self.role,
    );
    if (distance > 0.8 || correction.hit || distance < 0.02) {
      const authoritative = {
        x: self.x,
        y: self.y,
        floor: self.floor,
        surface: pose.surface,
      };
      pose = moveStudioPlayer(room.plan, authoritative, [0, 0], self.role).pose;
    } else pose = correction.pose;
    desiredHeading = self.heading;
    heading = Math.atan2(
      Math.sin(heading + turn * blend),
      Math.cos(heading + turn * blend),
    );
    lastPublished = localPose();
  }

  function draw(now: number) {
    if (disposed || unavailable || !pose || !camera || !room) return;
    const elapsed = previousFrame ? Math.max(0, now - previousFrame) : 0;
    const dt = Math.min(elapsed / 1000, 0.075);
    previousFrame = now;
    frameMs = elapsed;
    if (
      quality === "auto" &&
      resolutionOverride === null &&
      snapshot?.active &&
      !document.hidden
    ) {
      const scale = autoResolution.scale;
      if (autoResolution.frame(now) !== scale) applyRenderResolution();
    }
    const right =
      Number(keys.has("d") || keys.has("arrowright")) -
      Number(keys.has("a") || keys.has("arrowleft"));
    const ahead =
      Number(keys.has("w") || keys.has("arrowup")) -
      Number(keys.has("s") || keys.has("arrowdown"));
    if (right || ahead) settleAfter = now + 390;
    const moved = !!(right || ahead) && advance(right, ahead, speed * dt);
    heading += turnTo(heading, desiredHeading) * (1 - Math.exp(-15 * dt));
    heading = Math.atan2(Math.sin(heading), Math.cos(heading));
    clip = moved || now < nudgeUntil ? "Walk" : "Idle";
    publishPose(now);
    settlePrediction(now, dt);
    camera.tick(pose, { right, ahead, lift: 0 }, dt);

    const event = latestGesture;
    const gestureAge = event ? (Date.now() - event.startedAt) / 1000 : -1;
    if (
      event &&
      audio &&
      event.id !== heardGesture &&
      gestureAge >= 0.2 &&
      gestureAge < 0.8 &&
      (localId === event.targetId || localId === event.actorId)
    ) {
      heardGesture = event.id;
      playGestureSound(audio);
    }
    const interpolation = 1 - Math.exp(-11 * dt);
    for (const { guest, avatar } of guests.values()) {
      if (guest.id === localId) {
        avatar.root.position.set(pose.x, pose.floor, -pose.y);
        avatar.root.rotation.y = heading;
      } else {
        const position = avatar.root.position;
        if (
          hoverPosition &&
          (Math.hypot(
            guest.x - position.x,
            guest.floor - position.y,
            guest.y + position.z,
          ) > 0.012 ||
            Math.abs(turnTo(avatar.root.rotation.y, guest.heading)) > 0.015)
        )
          hoverDirty = true;
        position.x += (guest.x - position.x) * interpolation;
        position.y += (guest.floor - position.y) * interpolation;
        position.z += (-guest.y - position.z) * interpolation;
        avatar.root.rotation.y +=
          turnTo(avatar.root.rotation.y, guest.heading) * interpolation;
      }
      avatar.tick(guest.id === localId ? clip : guest.clip, dt, event, gestureAge);
    }
    const view = camera.live;
    const selected = selectedId && guests.get(selectedId);
    selectionRing.visible = !!selected && selectedId !== localId && !!snapshot?.active;
    if (selectionRing.visible && selected) {
      selectionRing.position.copy(selected.avatar.root.position);
      selectionRing.position.y += 0.035;
    }
    renderer.info.reset();
    surface?.render(view);
    renderer.autoClear = false;
    try {
      renderer.render(avatarScene, view);
    } finally {
      renderer.autoClear = true;
    }
    if (
      hoverPosition &&
      !pointer &&
      !inputBlocked &&
      now >= nextHoverCheck &&
      (hoverDirty ||
        hoverCameraPosition.distanceToSquared(view.position) > 0.0004 ||
        hoverCameraOrientation.angleTo(view.quaternion) > 0.008)
    ) {
      setHoveredGuest(guestAt(hoverPosition.x, hoverPosition.y));
      hoverCameraPosition.copy(view.position);
      hoverCameraOrientation.copy(view.quaternion);
      hoverDirty = false;
      nextHoverCheck = now + 90;
    }
    const chatFrame = chat.beginFrame();
    const lineOrigin: [number, number, number] = [
      view.position.x,
      -view.position.z,
      view.position.y,
    ];
    for (const { guest, avatar } of guests.values()) {
      const position = avatar.root.position;
      avatar.labelAnchor(labelAnchor);
      projected.copy(labelAnchor).project(view);
      const inFrame =
        projected.z >= -1 &&
        projected.z <= 1 &&
        Math.abs(projected.x) < 1 &&
        Math.abs(projected.y) < 1;
      const checksPeerSight = guest.id !== localId && !!options.onSelectGuest;
      const target: [number, number, number] = [
        labelAnchor.x,
        -labelAnchor.z,
        labelAnchor.y - 0.12,
      ];
      const visible =
        inFrame &&
        (!checksPeerSight || hasStudioLineOfSight(room.plan, lineOrigin, target));
      avatar.label.hidden = !visible;
      if (visible) {
        const x = ((projected.x + 1) * screenWidth) / 2;
        const y = ((1 - projected.y) * screenHeight) / 2;
        avatar.label.style.left = `${x}px`;
        avatar.label.style.setProperty("--world-actor-y", `${y}px`);
        const message = chatFrame && chat.messageFor(guest.id);
        if (message) {
          const distanceSquared =
            (position.x - pose.x) ** 2 +
            (position.y - pose.floor) ** 2 +
            (position.z + pose.y) ** 2;
          if (
            distanceSquared <= WORLD_CHAT_BUBBLE_RANGE_SQUARED &&
            (checksPeerSight || hasStudioLineOfSight(room.plan, lineOrigin, target))
          ) {
            chat.place({
              message,
              label: avatar.label,
              x,
              y,
              distanceSquared,
              self: guest.id === localId,
            });
          }
        }
      }
    }
    if (chatFrame) chat.endFrame(screenWidth, screenHeight);
    drawCalls = renderer.info.render.calls;
    triangles = renderer.info.render.triangles;
    frames += 1;
    frameRequest = requestAnimationFrame(draw);
  }

  function isInterface(target: EventTarget | null) {
    return (
      target instanceof Element &&
      Boolean(
        target.closest(
          "input, select, textarea, button, a[href], summary, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='log'], [role='dialog']",
        ),
      )
    );
  }

  function releaseInput() {
    keys.clear();
    hoverPosition = null;
    setHoveredGuest(null);
    const pointerId = pointer?.id;
    pointer = null;
    if (pointerId !== undefined && canvas.hasPointerCapture(pointerId))
      canvas.releasePointerCapture(pointerId);
  }

  window.addEventListener(
    "keydown",
    (event) => {
      if (
        inputBlocked ||
        event.defaultPrevented ||
        event.isComposing ||
        !localId ||
        !snapshot?.active ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isInterface(event.target)
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "f" && !event.repeat && snapshot.gestureAvailable) {
        event.preventDefault();
        requestGesture();
      } else if (movementKeys.has(key)) {
        event.preventDefault();
        keys.add(key);
      }
    },
    { signal },
  );
  window.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()), {
    signal,
  });
  window.addEventListener("blur", releaseInput, { signal });
  window.addEventListener(
    "focusin",
    (event) => {
      if (isInterface(event.target)) releaseInput();
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (
        inputBlocked ||
        pointer ||
        !event.isPrimary ||
        (event.button !== 0 && event.button !== 2)
      )
        return;
      canvas.focus({ preventScroll: true });
      hoverPosition = null;
      setHoveredGuest(null);
      pointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        startX: event.clientX,
        startY: event.clientY,
        select:
          !!options.onSelectGuest &&
          (event.button === 2 || event.pointerType === "touch"),
        dragged: false,
      };
      if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
      unlockAudio();
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (!pointer) {
        if (
          !inputBlocked &&
          options.onSelectGuest &&
          event.pointerType === "mouse" &&
          !event.buttons
        ) {
          hoverPosition = { x: event.clientX, y: event.clientY };
          hoverDirty = true;
        }
        return;
      }
      if (pointer.id !== event.pointerId) return;
      if (pointer.select && !pointer.dragged) {
        if (
          Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) <
          selectDragThreshold
        )
          return;
        pointer.dragged = true;
      }
      camera?.rotate(event.clientX - pointer.x, event.clientY - pointer.y);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (event) => {
      const active = pointer;
      if (!active || active.id !== event.pointerId) return;
      pointer = null;
      if (
        !inputBlocked &&
        active.select &&
        !active.dragged &&
        Math.hypot(event.clientX - active.startX, event.clientY - active.startY) <
          selectDragThreshold
      ) {
        const id = guestAt(event.clientX, event.clientY);
        if (id) options.onSelectGuest?.(id, { x: event.clientX, y: event.clientY });
      }
      if (event.pointerType === "mouse" && !inputBlocked && options.onSelectGuest) {
        hoverPosition = { x: event.clientX, y: event.clientY };
        hoverDirty = true;
      }
    },
    { signal },
  );
  for (const type of ["pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(
      type,
      (event) => {
        if (event instanceof PointerEvent && event.pointerId === pointer?.id)
          pointer = null;
      },
      { signal },
    );
  }
  canvas.addEventListener(
    "pointerleave",
    () => {
      hoverPosition = null;
      setHoveredGuest(null);
    },
    { signal },
  );
  canvas.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (inputBlocked || !camera) return;
      event.preventDefault();
      camera.zoom(
        event.deltaY *
          (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? screenHeight : 1),
      );
    },
    { passive: false, signal },
  );

  function diagnosticPickAnchor(avatar: GuestActor["avatar"], rect: DOMRect) {
    if (!camera) return null;
    avatar.bodyAnchor(selectionAnchor).project(camera.live);
    if (
      Math.abs(selectionAnchor.x) >= 1 ||
      Math.abs(selectionAnchor.y) >= 1 ||
      Math.abs(selectionAnchor.z) > 1
    )
      return null;
    return {
      x: rect.left + ((selectionAnchor.x + 1) * rect.width) / 2,
      y: rect.top + ((1 - selectionAnchor.y) * rect.height) / 2,
    };
  }

  const diagnostics = (includePickAnchors = false) => {
    // Frame sampling should not force layout after the nameplates move.
    const rect = includePickAnchors ? canvas.getBoundingClientRect() : null;
    return {
      ready: Boolean(room && !unavailable),
      error: loadError,
      quality,
      frames,
      drawCalls,
      triangles,
      frameMs,
      renderResolution,
      player: pose && {
        id: localId,
        ...localPose(),
        lastCollision,
        ...guests.get(localId ?? "")?.avatar.appearance(),
      },
      actors: [...guests.values()].map(({ guest, avatar }) => ({
        id: guest.id,
        displayName: guest.displayName,
        x: avatar.root.position.x,
        y: -avatar.root.position.z,
        floor: avatar.root.position.y,
        heading: avatar.root.rotation.y,
        ...(rect && { pickAnchor: diagnosticPickAnchor(avatar, rect) }),
        ...avatar.appearance(),
        target: {
          x: guest.x,
          y: guest.y,
          floor: guest.floor,
          heading: guest.heading,
          clip: guest.clip,
        },
      })),
      camera: pose && camera?.read(pose),
      gesture: latestGesture,
      lightmap: room && {
        receivers: room.lightmap.receivers,
        size: room.lightmap.size,
        replacedLights: room.lightmap.replacedLights,
      },
      drawingBuffer: [canvas.width, canvas.height],
      selection: { selectedId, hoveredId, ringVisible: selectionRing.visible },
    };
  };
  function setVenueRenderScale(value: unknown) {
    if (value !== null && !WORLD_RENDER_SCALES.some((scale) => scale === value)) return;
    resolutionOverride = value as WorldRenderScale | null;
    autoResolution.reset();
    applyRenderResolution();
  }
  const diagnosticsMethods = { venueRenderSnapshot: diagnostics, setVenueRenderScale };
  if (options.diagnostics) {
    for (const [key, value] of Object.entries(diagnosticsMethods)) {
      Object.defineProperty(window, key, { value, configurable: true });
    }
  }

  void loadWorldPreviewAssets(signal)
    .then((loaded) => {
      if (disposed || unavailable) {
        loaded.lightmap.dispose();
        disposeAsset(loaded.model.root);
        disposeAsset(loaded.avatar.root);
        return;
      }
      room = loaded;
      camera = createStudioCamera(loaded.plan);
      pose = getStudioSpawn(loaded.plan);
      if (screenWidth && screenHeight)
        setAspect(camera.live, screenWidth / screenHeight);
      scene.add(loaded.model.root);
      art.apply(loaded.model, true);
      picker.setVenue(loaded.model.root);
      avatarScene.fog = scene.fog;
      avatarScene.environment = scene.environment;
      avatarScene.environmentIntensity = scene.environmentIntensity;
      art.setBeamScene(avatarScene);
      applyQuality();
      syncGuests();
      options.onReady();
      frameRequest = requestAnimationFrame(draw);
    })
    .catch((error: unknown) => {
      if (!disposed) fail(error instanceof Error ? error.message : String(error));
    });

  return {
    update,
    setChatBubbles: chat.setMessages,
    setSelectedGuest,
    setInputBlocked(blocked: boolean) {
      inputBlocked = blocked;
      if (blocked) releaseInput();
    },
    setQuality(next: WorldQuality) {
      if (next === quality) return;
      quality = next;
      if (next === "auto") autoResolution = createAutoWorldResolution();
      applyQuality();
    },
    nudge,
    dispose() {
      if (disposed) return;
      disposed = true;
      controller.abort();
      cancelAnimationFrame(frameRequest);
      chat.dispose();
      selectionRing.removeFromParent();
      selectionRing.geometry.dispose();
      selectionRing.material.dispose();
      for (const { avatar } of guests.values()) avatar.dispose();
      guests.clear();
      if (room) {
        room.lightmap.dispose();
        disposeAsset(room.model.root);
        disposeAsset(room.avatar.root);
      }
      avatarScene.environment = null;
      art.dispose();
      labels.remove();
      if (audio) void audio.close().catch(() => {});
      if (options.diagnostics) {
        for (const [key, value] of Object.entries(diagnosticsMethods)) {
          if (Object.getOwnPropertyDescriptor(window, key)?.value === value)
            Reflect.deleteProperty(window, key);
        }
      }
      surface.dispose();
    },
  };
}
