import {
  Box3,
  CapsuleGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PerspectiveCamera,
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
import { instanceInterior } from "../../docs/world-02-a/studio/interior-instances";
import type { CrowdTier } from "../../docs/world-02-a/studio/optimized-crowd";
import type { ClockSample } from "../audio/timeline";
import { loadWorldPreviewAssets } from "./preview-assets";
import { createStride } from "./world-motion";
import { createMotionMeter } from "./world-motion-meter";
import { createTravel, createVenueMotor } from "./world-motor";
import { createVenueRenderSurface } from "./render-surface";
import {
  getStudioSpawn,
  hasStudioLineOfSight,
  moveStudioPlayer,
  type StudioPose,
  studioSupportHeight,
} from "./studio-motion";
import { appearanceFor, createAppearanceKit } from "./world-appearance";
import { createArrangement } from "./world-arrangement";
import { WORLD_ART_03_MANIFEST, type WorldArtManifestUrl } from "./world-art-release";
import {
  createWorldAvatarChat,
  WORLD_CHAT_BUBBLE_RANGE_SQUARED,
  type WorldAvatarChatBubble,
} from "./world-avatar-chat";
import { createWorldAvatarPicker } from "./world-avatar-picking";
import { createDanceCombo } from "./world-combo";
import { createWorldContactShadows } from "./world-contact-shadows";
import type {
  WorldGesture,
  WorldGuest,
  WorldPose,
  WorldSeatCommand,
  WorldSnapshot,
} from "./world-contract";
import { createWorldCrowd } from "./world-crowd";
import { createDancer, createGroove, type Groove } from "./world-dance";
import { createShowDynamics } from "./world-dynamics";
import { createFogJets } from "./world-fog-jets";
import {
  createWorldLightmapReview,
  readWorldRenderReview,
  type WorldRenderReview,
} from "./world-lightmap-review";
import { createStageMeter, quietStage } from "./world-music";
import { artistFocus, createNight } from "./world-night";
import { createWardrobe, guestSeed } from "./world-outfits";
import {
  createAutoWorldResolution,
  WORLD_RENDER_SCALES,
  type WorldQuality,
  type WorldRenderScale,
  worldRenderScale,
  worldScenePixelRatio,
  worldStageQuality,
} from "./world-render-quality";
import { createWorldSeatAnimation } from "./world-seat-animation";
import {
  activeSeatPrompt,
  nearbySeatPrompt,
  renderWorldSeat,
  type WorldSeatPrompt,
} from "./world-seat-render";
import { blocksReservedSeatWalk, type WorldSeatAnchor } from "./world-seats";
import { type CameraMode, styleSeed } from "./world-show";
import {
  createWorldStageLighting,
  readStageEffectSelection,
} from "./world-stage-lighting";
import { createWorldStageReflection } from "./world-stage-reflections";
import {
  createEffectEdges,
  createStageSounds,
  type StageSound,
} from "./world-stage-sounds";
import {
  readWorldStageCue,
  WORLD_STAGE_PATTERNS,
  WORLD_STAGE_PRESETS,
  type WorldStagePreview,
} from "./world-stage-timeline";
import { mergeWorldStaticSurfaces } from "./world-static-surfaces";
import { createWorldZoneReflections } from "./world-zone-reflections";

export type { WorldAvatarChatBubble } from "./world-avatar-chat";

export type WorldRenderResolution = {
  sceneScale: number;
  scale: WorldRenderScale;
  nativeDpr: number;
  pixelRatio: number;
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
};

import { createAudienceDetail } from "./world-audience-detail";
import { createCapture } from "./world-capture";
import { type CrowdResponse, createCrowdResponse } from "./world-dance";
import { createDirector } from "./world-director";
import { createEffectBudget } from "./world-effect-budget";
import { createEncore } from "./world-encore";
import { createFinish } from "./world-finish";
import { frameGate } from "./world-gpu";
import { createHighFrameBudget } from "./world-high-budget";
import type { ShowDesk } from "./world-show";
import { createStageMic, headReference } from "./world-stage-mic";

type SceneOptions = {
  resumeAutoScale?: WorldRenderScale;
  assetManifest?: WorldArtManifestUrl;
  onUnavailable(lost?: boolean): void;
  onReady(): void;
  onRenderResolution(resolution: WorldRenderResolution): void;
  onPose(pose: WorldPose): void;
  onGesture(): void;
  onSelectGuest?(id: string, anchor: { x: number; y: number }): void;
  onSeatAction?(command: WorldSeatCommand): void;
  onSeatPrompt?(prompt: WorldSeatPrompt | null): void;
  chatBubbleClassName: string;
  chatLabelClassName: string;
  musicElement?: { readonly current: HTMLAudioElement | null };
  getSharedClock?(): ClockSample | null;
  diagnostics?: boolean;
  onDanceChange?(move: number | undefined): void;
};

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
  seatsEnabled: boolean,
  wardrobe: ReturnType<typeof createWardrobe>,
  appearanceKit: ReturnType<typeof createAppearanceKit>,
  detail: ReturnType<typeof createAudienceDetail>,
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
  const seed = guestSeed(guest.id);
  let fit = guest.style?.outfit ?? seed;
  wardrobe.dress(rig, fit);
  let appearanceSeed = guest.style ? styleSeed(guest.style) : seed;
  appearanceKit.apply(rig, appearanceSeed);
  const dancer = createDancer(root, seed);
  const response = createCrowdResponse(root, seed);
  const neutralHead = headReference(root);
  let mic: ReturnType<typeof createStageMic> | undefined;
  const seating = seatsEnabled ? createWorldSeatAnimation(rig) : undefined;

  const stride = createStride(rig, asset.idle);
  const priorPosition = root.position.clone();
  let priorYaw = guest.heading;
  let bank = 0;
  let momentum = 0;
  let current: WorldPose["clip"] = guest.clip;
  const skeletons = new Set<Skeleton>();
  const hitMeshes: Mesh[] = [];
  rig.traverse((object) => {
    if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
  });
  rig.traverseVisible((object) => {
    if (object instanceof Mesh) hitMeshes.push(object);
  });
  const hand = rig.getObjectByName("hand_r");
  const arm = rig.getObjectByName("upperarm_r");
  const head = rig.getObjectByName("head");
  const torso = rig.getObjectByName("spine_02");
  const previousArmPose = new Quaternion();
  const boneWorld = new Quaternion();
  const reach = new Quaternion();
  const side = new Vector3();
  const up = new Vector3(0, 1, 0);
  let armPosed = false;
  let labelRise = 0;
  let effect: "gesture" | "stagger" | "recover" | null = null;
  let seatAnimation: string | null = null;
  let seatProgress: number | null = null;
  let hitSeatAnchor: WorldSeatAnchor | undefined;
  let hitBoundsStale = false;

  const label = selectLabel
    ? document.createElement("button")
    : document.createElement("span");
  label.className = labelClassName;
  label.dataset.testid = "world-avatar-label";
  label.dataset.guestId = guest.id;
  label.textContent = guest.displayName;
  label.hidden = true;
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
    detail: detail.bind(rig),
    motionSeed: seed,
    get seed() {
      return fit;
    },
    get skinSeed() {
      return appearanceSeed;
    },
    changeOutfit(index: number, nextAppearance?: number) {
      fit = index;
      if (nextAppearance !== undefined) appearanceSeed = nextAppearance;
      wardrobe.dress(rig, fit);
      appearanceKit.apply(rig, appearanceSeed);
      hitMeshes.length = 0;
      rig.traverseVisible((object) => {
        if (object instanceof Mesh) hitMeshes.push(object);
      });
    },
    get danceFrame() {
      return dancer;
    },
    get labelRise() {
      return labelRise;
    },
    get lift() {
      return Math.max(0, dancer.lift + effectRoot.position.y);
    },
    clearDance() {
      dancer.finishFrame(0, false);
      response.reset();
      mic?.reset();
      dancer.restore();
    },
    get hitMeshes() {
      // Three caches the standing bounds used by SkinnedMesh.raycast. Refresh
      // them for a changed seat pose only when a pointer needs the hit meshes.
      if (hitBoundsStale) {
        for (const mesh of hitMeshes) {
          if (!(mesh instanceof SkinnedMesh)) continue;
          mesh.computeBoundingSphere();
          if (mesh.boundingBox) mesh.computeBoundingBox();
        }
        hitBoundsStale = false;
      }
      return hitMeshes;
    },
    tick(
      clip: WorldPose["clip"],
      dt: number,
      event: WorldGesture | null,
      age: number,
      groove: Groove,
      dance: boolean,
      move: number | undefined,
      atDecks: boolean,
      singing: boolean,
      watch: boolean,
      styleWalk: boolean,
      seconds: number,
      reactionAge: number,
      responseType: CrowdResponse,
      gesture: ShowDesk["gesture"],
      jump: number,
      seat?: ReturnType<typeof renderWorldSeat>,
    ) {
      if (dancer.active) hitBoundsStale = true;
      response.reset();
      mic?.reset();
      dancer.restore();
      if (armPosed && arm) {
        arm.quaternion.copy(previousArmPose);
        armPosed = false;
      }
      if (seatAnimation) seating?.reset();
      current = seat ? "Idle" : clip;
      const distance = Math.hypot(
        root.position.x - priorPosition.x,
        root.position.z - priorPosition.z,
      );
      priorPosition.copy(root.position);
      stride.tick(dt, distance, current === "Walk", !!seat);
      animateGesture(seat ? null : event, age);
      dancer.apply(
        groove,
        dt,
        dance && !seat && !effect && clip === "Idle",
        move,
        atDecks,
        !styleWalk,
      );
      const turning = turnTo(priorYaw, root.rotation.y) / Math.max(0.001, dt);
      priorYaw = root.rotation.y;
      bank +=
        (Math.max(-1, Math.min(1, turning / 6)) - bank) * (1 - Math.exp(-dt * 10));
      momentum += ((clip === "Walk" ? 1 : 0) - momentum) * (1 - Math.exp(-dt * 12));
      if (styleWalk && dt && !effect && !seat && clip === "Walk")
        dancer.walk(stride.phase, stride.weight * (0.38 + Math.abs(bank) * 0.32), bank);
      if (styleWalk && !seat && !effect && clip === "Idle" && momentum > 0.01) {
        effectRoot.rotation.x -= 0.085 * momentum;
        effectRoot.rotation.z += 0.075 * bank * momentum;
      }
      if (
        styleWalk &&
        dt &&
        !effect &&
        !seat &&
        clip === "Idle" &&
        !dancer.active &&
        stride.weight < 0.04 &&
        move === undefined
      )
        dancer.idle(seconds);
      dancer.finishFrame(dt, styleWalk && !seat && !effect);
      // Reserve space for the whole phrase. Tracking a wrist frame by frame
      // would make the name bounce and the profile target hard to click.
      if (!styleWalk || seat) labelRise = 0;
      else if (dancer.active && dancer.move >= 3)
        labelRise = Math.min(0.36, labelRise + dt * 2);
      else if (labelRise > 0) labelRise = Math.max(0, labelRise - dt * 1.5);
      if (watch && !effect && !seat && clip === "Idle" && move === undefined) {
        const toStage = Math.atan2(root.position.x, root.position.z + 8.54);
        const turn = turnTo(root.rotation.y, toStage);
        const look = Math.abs(turn) < 1.45 ? turn : 0;
        const w = response.pose(seconds, reactionAge, responseType, look);
        effectRoot.position.y = w + 0.005 * Math.sin(seconds * 2.04 + (seed % 31));
      }
      if (watch && move && !effect && !seat && clip === "Idle")
        effectRoot.position.y += jump;
      const ageSec = gesture ? seconds - gesture.at / 1000 : -1;
      const leading =
        gesture && ageSec >= 0 && ageSec < 2.4 && styleWalk && !seat && !effect;
      const reaching = leading && gesture?.kind === "PassMic";
      if (leading && !reaching) response.lead(ageSec, gesture?.kind === "Wave");
      if ((singing || reaching) && !seat && !effect) {
        mic ??= createStageMic(root, neutralHead);
        mic.perform(
          reaching ? smoothstep(Math.min(1, ageSec * 2.4, (2.4 - ageSec) * 2.4)) : 0,
        );
      }
      if (dancer.active) hitBoundsStale = true;
      if (seat)
        seating?.apply(seat.anchor, seat.phase, seat.progress, seat.standingOrigin);
      const nextSeat = seating ? seat : undefined;
      const nextAnimation = nextSeat?.animation ?? null;
      const nextProgress = nextSeat?.progress ?? null;
      hitBoundsStale ||=
        nextSeat?.anchor !== hitSeatAnchor ||
        nextAnimation !== seatAnimation ||
        nextProgress !== seatProgress;
      hitSeatAnchor = nextSeat?.anchor;
      seatAnimation = nextAnimation;
      seatProgress = nextProgress;
    },
    setName(displayName: string) {
      label.textContent = displayName;
    },
    appearance() {
      return {
        outfit: fit % 12,
        features: appearanceFor(appearanceSeed),
        dancing: dancer.active,
        danceBeat: dancer.active ? dancer.beat : null,
        jumpLift: dancer.lift,
        labelRise,
        reactionLift: effectRoot.position.y,
        dance: dancer.move,
        clip: current,
        clipTime: current === "Walk" ? stride.phase : stride.idleTime,
        strideWeight: stride.weight,
        jogWeight: stride.jog,
        effect,
        seatAnimation,
        seatProgress,
      };
    },
    handPosition(target: Vector3) {
      return hand?.getWorldPosition(target);
    },
    labelAnchor(target: Vector3, independent: boolean) {
      // B-03's head joint starts at the base of the neck. The local offset clears the crown.
      if (head && independent)
        return target.set(0, 0.22, 0).applyMatrix4(head.matrixWorld);
      target.copy(root.position);
      target.y += independent ? 0.16 + 1.76 * Math.cos(effectRoot.rotation.x) : 1.82;
      return target;
    },
    bodyAnchor(target: Vector3, independent: boolean) {
      if (torso && independent) return target.setFromMatrixPosition(torso.matrixWorld);
      target.copy(root.position).y += 1.12;
      return target;
    },
    dispose() {
      mic?.dispose();
      stride.dispose();
      for (const skeleton of skeletons) skeleton.dispose();
      label.remove();
      root.removeFromParent();
    },
  };
}

type GuestActor = {
  guest: WorldGuest;
  avatar: ReturnType<typeof createGuestAvatar>;
  tier?: CrowdTier | "outside";
  labelX?: number;
  labelY?: number;
};

function addAvatarLighting(scene: Scene, art03: boolean) {
  const sky = new HemisphereLight("#c3d4f4", art03 ? "#615062" : "#514650", 0.68);
  const key = new DirectionalLight("#fff4e9", art03 ? 0.54 : 0.46);
  const rim = new DirectionalLight(art03 ? "#ffd3a2" : "#98a7fb", art03 ? 1.7 : 0.26);
  const amber = new PointLight(
    art03 ? "#ffc99e" : "#ffb777",
    art03 ? 26 : 28,
    art03 ? 23 : 17,
  );
  key.position.set(-4.5, 10, 5.8);
  rim.position.set(3, 4, -8);
  if (art03) amber.position.set(0, 7.2, 3.5);
  else amber.position.set(0, 3.4, 11);
  scene.add(sky, key, rim, amber);
  return { sky, rim };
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
  const startup: Record<string, number> | undefined = options.diagnostics
    ? {}
    : undefined;
  const startupBegan = startup ? performance.now() : 0;
  let startupCheckpoint = startupBegan;
  function measureStartup(phase: string) {
    if (!startup) return;
    const now = performance.now();
    startup[phase] = now - startupCheckpoint;
    startupCheckpoint = now;
  }
  const art03 = options.assetManifest === WORLD_ART_03_MANIFEST;
  let unavailable = false;
  let loadError: string | null = null;
  const fail = (error: string) => {
    if (unavailable) return;
    unavailable = true;
    loadError = error;
    options.onUnavailable(error === "WebGL context lost.");
  };
  let quality: WorldQuality = "auto";
  let autoResolution = createAutoWorldResolution(options.resumeAutoScale);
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
      photo() {},
      clip(_vertical?: boolean, _onError?: () => void) {
        return false;
      },
      configureSounds(_volume: number, _playing: boolean) {},
      previewSound(_kind: StageSound) {},
      chooseDance(_index?: number) {},
      lookSpeed(_speed: number) {},
      changeCamera(_mode: CameraMode) {},
      metrics() {
        return undefined;
      },
      spatial(_on: boolean) {},
      artwork(_url: string) {},
      vocal(
        _active: boolean,
        _priority?: { readonly current: number },
        _loading?: boolean,
      ) {},
      billing(_id: string, _artist: string, _song: string, _next: string) {},
      cheer(_kind?: CrowdResponse) {},
      setQuality(_quality: WorldQuality) {},
      setStageMotionReduced(_reduced: boolean) {},
      setInputBlocked(_blocked: boolean) {},
      setSelectedGuest(_id: string | null) {},
      nudge(_right: number, _ahead: number) {},
      interactSeat() {},
      dispose() {},
    };
  }
  const { scene, canvas, renderer } = surface;
  const capture = createCapture(canvas);
  const finish = art03 ? createFinish() : null;
  const highBudget = createHighFrameBudget(true);
  const fxBudget = createEffectBudget();
  let sleeveUrl = "",
    sleeve: HTMLImageElement | undefined;
  const avatarScene = new Scene();
  const encore = art03 ? createEncore(avatarScene) : undefined;
  const lightTip = new Vector3();
  const actors = new Group();
  avatarScene.add(actors);
  const { sky: avatarSky, rim: avatarRim } = addAvatarLighting(avatarScene, art03);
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
  // A batched actor has no individually rendered skeleton. Reuse one unrendered
  // body volume for those hit tests without promoting any actor to a higher LOD.
  const batchedPickVolume =
    art03 && options.onSelectGuest
      ? new Mesh(new CapsuleGeometry(0.26, 1.22, 3, 8), selectionRing.material)
      : undefined;
  const batchedPickMeshes = batchedPickVolume ? [batchedPickVolume] : [];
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
  const motionMeter =
    new URLSearchParams(location.search).get("motionMeter") === "1"
      ? createMotionMeter(host)
      : undefined;
  const chat = createWorldAvatarChat(labels, options.chatBubbleClassName);

  const controller = new AbortController();
  const { signal } = controller;
  const guests = new Map<string, GuestActor>();
  const anchors = new Map<string, WorldSeatAnchor>();
  const anchorFor = (id: string) => anchors.get(id);
  const occupiedSeats = new Set<string>();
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
  let sounds: ReturnType<typeof createStageSounds> | undefined;
  const cueEdges = createEffectEdges();
  const ignoreSound = () => {};
  let effectVolume = 0,
    playing = false;
  function sound(kind: StageSound) {
    if (
      !audio ||
      !playing ||
      !effectVolume ||
      document.hidden ||
      options.musicElement?.current?.paused
    )
      return;
    try {
      sounds ??= createStageSounds(audio);
      sounds.play(kind, effectVolume);
    } catch {
      /* Optional audio must not stop the render loop. */
    }
  }
  let room: Awaited<ReturnType<typeof loadWorldPreviewAssets>> | undefined;
  let crowd: ReturnType<typeof createWorldCrowd> | undefined;
  let preparingCrowd = false;
  function prepareCrowd() {
    if (preparingCrowd || crowd || !room) return;
    preparingCrowd = true;
    // Separate rig preparation, the first baked pose and shader compilation
    // from the same frame that handles a wave of new participants.
    const model = room.avatar;
    requestAnimationFrame(() => {
      if (signal.aborted || unavailable) return;
      const prepared = createWorldCrowd(model, audienceDetail.reducePose);
      crowd = prepared;
      avatarScene.add(prepared.root);
      requestAnimationFrame(() => {
        if (signal.aborted || unavailable || !camera) return;
        const started = performance.now();
        prepared.prime(camera.live, groove.frame);
        const release = () => {
          if (signal.aborted) return;
          preparingCrowd = false;
          if (startup) startup.crowdWarmupMs = performance.now() - started;
          void audienceDetail.prepare(model.root);
        };
        if (renderer.extensions.has("KHR_parallel_shader_compile")) {
          void renderer
            .compileAsync(prepared.root, camera.live, avatarScene)
            .then(release, release);
        } else release();
      });
    });
  }
  let building: ReturnType<typeof mergeWorldStaticSurfaces> | undefined;
  let interior = { batches: 0, sourceMeshes: 0 };
  let camera: ReturnType<typeof createStudioCamera> | undefined;
  let stage: ReturnType<typeof createWorldStageLighting> | undefined;
  let displayedLook = "";
  let reflection: ReturnType<typeof createWorldStageReflection>;
  let zoneReflections: Awaited<ReturnType<typeof createWorldZoneReflections>>;
  let deckDetail: { mesh: Object3D; center: Vector3 } | undefined;
  let forceDeckDetail = false;
  let lightmapReview: ReturnType<typeof createWorldLightmapReview> | undefined;
  let lightmapOnly = false;
  let renderReview: WorldRenderReview | null = null;
  let floorReflectionsEnabled = true;
  let contactShadows: ReturnType<typeof createWorldContactShadows> | undefined;
  let cameraPreview: PerspectiveCamera | undefined;
  let angle: CameraMode = "follow";
  const director = createDirector();
  let showTime = 0;
  const concertView = new PerspectiveCamera(60, 16 / 9, 0.05, 90);
  function frameConcert(aspect: number) {
    // Allow space above the decks for the entire LED wall on narrower screens.
    const vertical = angle === "stage" ? 41 : 40;
    const fit = (360 / Math.PI) * Math.atan(0.47 / aspect);
    concertView.fov = angle === "eyes" ? 73 : clamp(fit, vertical, 88);
    setAspect(concertView, aspect);
  }
  function changeCamera(mode: CameraMode) {
    if (angle === "free" && mode !== "free") camera?.reset();
    if (mode === "free") camera?.changeMode("free");
    releaseInput();
    angle = mode;
    if (mode !== "follow") cameraPreview = undefined;
    frameConcert(screenHeight ? screenWidth / screenHeight : 16 / 9);
    setHoveredGuest(null);
  }
  let stagePreview: WorldStagePreview | undefined;
  let stageMotionReduced = false;
  let shaderWarmupMs: number | null = null;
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
  let sensitivity = 1;
  const travelInput = createTravel();
  let motor: Awaited<ReturnType<typeof createVenueMotor>>;
  let physics: "loading" | "rapier" | "fallback" = "loading";
  let nudgeRight = 0,
    nudgeAhead = 0;
  let nudgeUntil = 0;
  let nudgeFast = true;
  let pressed = "",
    pressedAt = 0,
    pressedFast = false;
  let settleAfter = 0;
  let frameRequest = 0;
  let suspended = false;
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
  let seatPrompt: WorldSeatPrompt | null = null;
  let checkedSeatPose: StudioPose | undefined;
  let checkedSeatSnapshot: WorldSnapshot | null | undefined;
  let serverTimeOffset: number | undefined;
  let presentedTime = 0;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const localGuest = () => snapshot?.guests.find(({ id }) => id === snapshot?.selfId);
  let chosenDance: number | undefined;
  let resumeDance: { id: string; until: number; move: number } | undefined;
  const combo = createDanceCombo((index) => {
    chosenDance = index;
    publishPose(performance.now());
    options.onDanceChange?.(index);
  });
  function chooseDance(index?: number) {
    if (localGuest()?.seat) return;
    if (index === undefined || (Number.isInteger(index) && index >= 0 && index <= 9)) {
      combo.input(index, performance.now());
    }
  }
  const localPose = (): WorldPose | undefined =>
    pose && {
      x: pose.x,
      y: pose.y,
      floor: pose.floor,
      heading,
      clip,
      dance: chosenDance,
    };
  const visibleView = () =>
    cameraPreview ??
    (angle === "follow" || angle === "free" ? camera?.live : concertView);
  const visibleActors = () =>
    !unavailable && !disposed && !lightmapOnly && renderReview?.avatars !== false;

  function setHoveredGuest(id: string | null) {
    if (hoveredId === id) return;
    guests.get(hoveredId ?? "")?.avatar.label.removeAttribute("data-hovered");
    hoveredId = id;
    if (id) guests.get(id)?.avatar.label.setAttribute("data-hovered", "");
    canvas.style.cursor = id ? "pointer" : "";
  }

  function setSelectedGuest(id: string | null) {
    if (disposed) return;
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
    const actor = guests.get(id);
    const view = visibleView();
    if (
      !actor ||
      !room ||
      !view ||
      !localId ||
      id === localId ||
      label.hidden ||
      !snapshot?.active ||
      inputBlocked ||
      !visibleActors()
    )
      return;
    actor.avatar.labelAnchor(selectionAnchor, actor.tier === "near").y -= 0.12;
    if (picker.blocked(room.plan, view.position, selectionAnchor)) return;
    const bounds = label.getBoundingClientRect();
    options.onSelectGuest?.(id, {
      x: bounds.left + bounds.width / 2,
      y: bounds.bottom,
    });
  }

  function* avatarPickTargets() {
    for (const { guest, avatar, tier } of guests.values()) {
      if (!tier || tier === "outside") continue;
      const position = avatar.root.position;
      if (tier !== "near" && batchedPickVolume) {
        batchedPickVolume.position.copy(position).y += 0.87;
        batchedPickVolume.updateMatrixWorld();
        yield { id: guest.id, position, meshes: batchedPickMeshes };
      } else {
        yield { id: guest.id, position, meshes: avatar.hitMeshes };
      }
    }
  }

  function guestAt(x: number, y: number) {
    const view = visibleView();
    if (
      !room ||
      !view ||
      !localId ||
      !snapshot?.active ||
      !options.onSelectGuest ||
      inputBlocked ||
      !visibleActors()
    )
      return null;
    return picker.pick(
      view,
      canvas.getBoundingClientRect(),
      x,
      y,
      avatarPickTargets(),
      room.plan,
      localId,
    );
  }

  const audienceDetail = createAudienceDetail();
  const wardrobe = createWardrobe();
  const appearanceKit = createAppearanceKit();
  let waitingForAvatars = false;
  function syncGuests() {
    if (!room || !camera) return;
    waitingForAvatars = false;
    const active = snapshot?.active ? snapshot.guests : [];
    const deadline = performance.now() + 4;
    let spawned = 0;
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
          if (
            guest.style &&
            (existing.avatar.seed !== guest.style.outfit ||
              existing.avatar.skinSeed !== styleSeed(guest.style))
          ) {
            existing.avatar.changeOutfit(guest.style.outfit, styleSeed(guest.style));
          }
          existing.guest = guest;
        }
      } else {
        // Slice simultaneous arrivals over frames. Each pass uses the
        // latest roster, so departures never leave stale construction jobs.
        if (
          art03 &&
          !renderReview &&
          guest.id !== snapshot?.selfId &&
          guest.role === "audience" &&
          spawned > 0 &&
          (spawned >= 2 || performance.now() >= deadline)
        ) {
          waitingForAvatars = true;
          continue;
        }
        spawned++;
        const avatar = createGuestAvatar(
          room.avatar,
          guest,
          labels,
          options.chatLabelClassName,
          anchors.size > 0,
          wardrobe,
          appearanceKit,
          audienceDetail,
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
    artist = undefined;
    for (const actor of guests.values())
      if (
        actor.guest.role === "performer" &&
        actor.guest.floor > 0.5 &&
        actor.guest.y >= 7.5
      ) {
        artist = actor;
        break;
      }
    if (snapshot?.active && self && self.id !== localId) {
      localId = self.id;
      combo.clear();
      const resume =
        resumeDance?.id === self.id &&
        !self.seat &&
        resumeDance.until > performance.now()
          ? resumeDance.move
          : undefined;
      resumeDance = undefined;
      chosenDance = self.dance ?? resume;
      pose = { x: self.x, y: self.y, floor: self.floor, surface: "Main" };
      heading = desiredHeading = self.heading;
      clip = self.clip;
      resetTravel();
      lastCollision = null;
      lastPublished = chosenDance === self.dance ? localPose() : undefined;
      nextSend = 0;
      camera.reset();
      if (angle === "free") camera.changeMode("free");
    }
    if (!snapshot?.active && localId !== null) {
      combo.clear();
      // An expired presence lease can interrupt a local input while shaders
      // compile. Resume only this player's selection on a short reconnect.
      resumeDance =
        chosenDance !== undefined && !snapshot?.guests.some((g) => g.id === localId)
          ? { id: localId, until: performance.now() + 15000, move: chosenDance }
          : undefined;
      localId = null;
      pose = getStudioSpawn(room.plan);
      resetTravel();
      camera.reset();
      if (angle === "free") camera.changeMode("free");
    }
  }

  function update(next: WorldSnapshot | null) {
    const previousSeat = localGuest()?.seat;
    const priorRole = localGuest()?.role;
    snapshot = next;
    occupiedSeats.clear();
    for (const guest of next?.guests ?? []) {
      if (guest.seat) occupiedSeats.add(guest.seat.seatId);
    }
    if (typeof next?.serverTime === "number" && Number.isFinite(next.serverTime)) {
      if (serverTimeOffset === undefined) presentedTime = next.serverTime;
      serverTimeOffset = next.serverTime - performance.now();
    }
    if (
      next?.gesture &&
      (!latestGesture || next.gesture.startedAt >= latestGesture.startedAt)
    ) {
      latestGesture = next.gesture;
    }
    if (!next?.active || next.gesture === null) latestGesture = null;
    syncGuests();
    const self = localGuest();

    if (next?.active && self && priorRole && priorRole !== self.role) {
      pose = {
        x: self.x,
        y: self.y,
        floor: self.floor,
        surface: self.floor === 0.75 ? "Stage" : "Main",
      };
      heading = desiredHeading = self.heading;
      clip = "Idle";
      resetTravel();
      lastPublished = localPose();
      nudgeUntil = settleAfter = 0;
    }
    if (next?.active && self && localId === self.id && previousSeat !== self.seat) {
      if (previousSeat?.seatId !== self.seat?.seatId) resetTravel();
      if (previousSeat && !self.seat) {
        pose = {
          x: self.x,
          y: self.y,
          floor: self.floor,
          surface: pose?.surface ?? "Main",
        };
        heading = desiredHeading = self.heading;
        clip = "Idle";
        lastPublished = localPose();
        nudgeUntil = 0;
        settleAfter = 0;
      }
    }
    refreshSeatPrompt();
  }

  function refreshSeatPrompt() {
    if (checkedSeatPose === pose && checkedSeatSnapshot === snapshot) return;
    checkedSeatPose = pose;
    checkedSeatSnapshot = snapshot;
    const self = localGuest();
    const next =
      !snapshot?.active || !snapshot.seatsEnabled || !pose || !self
        ? null
        : self.seat
          ? activeSeatPrompt(self.seat)
          : nearbySeatPrompt(
              room?.artContracts?.seatAnchors.seats ?? [],
              pose,
              occupiedSeats,
            );
    if (next?.seatId === seatPrompt?.seatId && next?.state === seatPrompt?.state)
      return;
    seatPrompt = next;
    options.onSeatPrompt?.(next);
  }

  function interactSeat() {
    if (inputBlocked || !snapshot?.active || !seatPrompt || !options.onSeatAction)
      return;
    const { seatId, state } = seatPrompt;
    if (state !== "available" && state !== "seated") return;
    releaseInput();
    canvas.focus({ preventScroll: true });
    options.onSeatAction(
      state === "seated" ? { type: "stand" } : { type: "sit", seatId },
    );
  }

  function seatVisual(guest: WorldGuest | undefined) {
    if (!guest?.seat) return undefined;
    const anchor = anchors.get(guest.seat.seatId);
    return (
      anchor &&
      renderWorldSeat(anchor, guest.seat, guest, presentedTime, reducedMotion.matches)
    );
  }

  function applyRenderResolution() {
    const scale = resolutionOverride ?? worldRenderScale(quality, autoResolution.scale);
    surface?.setBufferPixelRatio(worldScenePixelRatio(quality, nativeDpr, scale));
    const pixelRatio = renderer.getPixelRatio();
    if (!screenWidth || !screenHeight) return;
    const context = renderer.getContext();
    const next = {
      sceneScale: renderResolution?.sceneScale ?? 1,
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
    highBudget.reset();
    fxBudget.reset();
    const haze = avatarScene.getObjectByName("Art light haze");
    if (haze) haze.visible = !art03 && quality !== "low";
    applyRenderResolution();
  }

  surface.observeSize((width, height) => {
    screenWidth = width;
    screenHeight = height;
    highBudget.reset();
    fxBudget.reset();
    if (camera) setAspect(camera.live, width / height);
    frameConcert(width / height);
    if (cameraPreview) setAspect(cameraPreview, width / height);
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
  function suspendScene() {
    releaseInput();
    sounds?.stop();
    if (frameRequest && !suspended) {
      cancelAnimationFrame(frameRequest);
      suspended = true;
    }
  }
  function restoreScene() {
    if (document.hidden || disposed || unavailable || !suspended) return;
    suspended = false;
    autoResolution.reset();
    previousFrame = 0;
    frameRequest = requestAnimationFrame(draw);
  }
  document.addEventListener(
    "visibilitychange",
    () => (document.hidden ? suspendScene() : restoreScene()),
    { signal },
  );
  window.addEventListener("pagehide", suspendScene, { signal });
  window.addEventListener("pageshow", restoreScene, { signal });
  window.screen.orientation?.addEventListener?.("change", releaseInput, { signal });

  function unlockAudio() {
    if (!effectVolume && !snapshot?.gestureAvailable && !snapshot?.gestureConsent)
      return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume().catch(() => {});
    } catch {
      // Animation and the server event remain usable on browsers without audio.
    }
  }

  // The play button is outside the canvas. Share the existing gesture context.
  function armSounds() {
    if (effectVolume && (!audio || audio.state === "suspended")) unlockAudio();
  }
  window.addEventListener("click", armSounds, { signal, capture: true });
  window.addEventListener("keydown", armSounds, { signal, capture: true });

  function requestGesture() {
    if (
      !snapshot?.active ||
      !snapshot.gestureAvailable ||
      !pose ||
      !localId ||
      localGuest()?.seat
    )
      return;
    const forwardX = -Math.sin(heading);
    const forwardY = Math.cos(heading);
    const facing = snapshot.guests.some((guest) => {
      if (!pose || guest.id === localId || guest.seat) return false;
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
    if (
      !pose ||
      !room ||
      !camera ||
      !localId ||
      !snapshot?.active ||
      localGuest()?.seat
    )
      return false;
    const prior = pose;
    const travel = { right, ahead, lift: 0 };
    const delta = camera.heading(travel, distance);
    const role = localGuest()?.role ?? "audience";
    const result =
      motor?.move(prior, delta, role) ??
      moveStudioPlayer(room.plan, prior, delta, role);
    if (
      occupiedSeats.size &&
      blocksReservedSeatWalk(
        prior,
        result.pose,
        snapshot.guests,
        anchorFor,
        room.plan.avatar.radius,
        localId,
      )
    ) {
      lastCollision = "occupied-seat";
      return false;
    }
    pose = result.pose;
    lastCollision = result.hit;
    const x = pose.x - prior.x;
    const y = pose.y - prior.y;
    if (Math.hypot(x, y) < 0.00001) return false;
    desiredHeading = -Math.atan2(x, y);
    return true;
  }

  function nudge(right: number, ahead: number) {
    if (angle === "free" && camera && pose && !inputBlocked) {
      camera.tick(pose, { right, ahead, lift: 0 }, 0.055);
      return;
    }
    if (inputBlocked || !Number.isFinite(right) || !Number.isFinite(ahead)) return;
    // The pad refreshes every 150 ms. Integrate each impulse over the
    // next frames instead of teleporting almost half a metre per tap.
    nudgeFast = true;
    nudgeRight = right / 0.54;
    nudgeAhead = ahead / 0.54;
    nudgeUntil = performance.now() + 155;
  }

  function publishPose(now: number) {
    if (!localId || !snapshot?.active || localGuest()?.seat) return;
    const current = localPose();
    if (!current) return;
    const previous = lastPublished;
    const changedClip =
      current.clip !== previous?.clip || current.dance !== previous?.dance;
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
      self.seat ||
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

  let jets: ReturnType<typeof createFogJets> | undefined;
  let night: ReturnType<typeof createNight> | undefined;
  let meter: ReturnType<typeof createStageMeter> | undefined;
  let musicReactive = true;
  const groove = createGroove();

  const dynamics = createShowDynamics();
  const arrangement = createArrangement();
  let groupDance = false;
  let leadGesture: ShowDesk["gesture"];
  let singing = false;
  let voicePriority: { readonly current: number } | undefined;
  let loadingAudio = false;
  let artist: GuestActor | undefined;
  let lightDirection = 0;
  const focal = new Vector3(0, 0.75, -8.54);
  let bill = { id: "", artist: "", song: "", next: "" };
  let responseType: CrowdResponse = "clap";
  let reactionAt = -Infinity,
    collective = 0;
  let averageMs = 0;
  let spatial = false;
  const acoustic = { x: 0, z: 0, yaw: 0 };
  const rimWhite = avatarRim.color.clone();
  let danceLive = false;
  let cameraLift = 0;
  let focusLevel = 0;
  function updateStage(now: number, dt: number) {
    if (!stage) return;
    const clock = options.getSharedClock?.() ?? null;
    const cue = readWorldStageCue(
      now,
      presentedTime || Date.now(),
      clock,
      stagePreview,
    );
    showTime = cue.elapsedSeconds;
    const baseQuality = worldStageQuality(quality, autoResolution.scale);
    const stageQuality =
      fxBudget.level === 2 && baseQuality === "high" ? "balanced" : baseQuality;
    const lightParticles = stageQuality === "low" || fxBudget.level > 0;
    const reduced = stageMotionReduced || reducedMotion.matches;
    if (!meter && options.musicElement?.current) {
      meter = createStageMeter(options.musicElement.current, signal);
    }
    const levels =
      meter?.(
        now,
        musicReactive && !reduced && cue.preset !== "STANDBY",
        spatial && cue.preset !== "STANDBY" ? acoustic : undefined,
      ) ?? quietStage;
    danceLive =
      levels !== quietStage &&
      !reduced &&
      cue.preset !== "STANDBY" &&
      !renderReview?.freezeAnimations;

    const track = clock?.session.track;
    const desk =
      snapshot?.desk && snapshot.desk.performanceId === track?.id
        ? snapshot.desk
        : undefined;
    leadGesture = reduced || cue.preset === "STANDBY" ? undefined : desk?.gesture;
    encore?.begin(desk, presentedTime, reduced, lightParticles, stage.look.accent);
    const grid = desk?.program;
    if (localGuest()?.seat) combo.clear();
    else
      combo.tick(
        cue.preset === "STANDBY" ? "" : (track?.id ?? ""),
        cue.preset === "STANDBY"
          ? presentedTime / 600
          : (cue.elapsedSeconds * (grid?.bpm || 100)) / 60 - (grid?.offset ?? 0),
        now,
      );
    const ovation =
      track && snapshot?.crowd?.performanceId === track.id
        ? snapshot.crowd.ovation
        : undefined;
    const cueAge = ovation ? (presentedTime - ovation.at) / 1000 : -1;
    const responding =
      !!ovation &&
      cueAge >= 0 &&
      cueAge < 3.2 &&
      cue.preset !== "STANDBY" &&
      !(desk?.solo && presentedTime - desk.solo.at < 3600) &&
      !renderReview;
    const duration = clock?.session.loop === false ? (track?.durationSeconds ?? 0) : 0;
    if (cue.preset === "STANDBY") {
      stage.bill("SUBLEVEL 01", bill.next || "FIRST STAGE");
    } else if (responding && track && bill.id === track.id) {
      stage.bill(
        bill.artist || "FIRST STAGE",
        ovation?.kind === "encore" ? "ONE MORE SONG" : "MAKE SOME NOISE",
      );
    } else if (track && bill.id === track.id) {
      stage.bill(bill.artist || "FIRST STAGE", bill.song);
    } else {
      stage.bill("FIRST STAGE", track?.title ?? "SUBLEVEL 01");
    }
    groove.update(cue.elapsedSeconds, levels, danceLive, desk?.program);
    const phrase = arrangement.read(
      track?.id ?? "",
      cue.elapsedSeconds,
      duration,
      cue.preset !== "STANDBY",
      levels,
      desk?.program?.drops,
    );
    const crowd = snapshot?.crowd;
    const show = dynamics.update(
      track?.id ?? "",
      cue.elapsedSeconds,
      crowd && crowd.performanceId === track?.id ? crowd.energy : 0,
      grid?.drops,
      phrase.hit,
      !reduced &&
        !renderReview?.freezeAnimations &&
        cue.preset !== "STANDBY" &&
        !(desk?.solo && presentedTime - desk.solo.at < 3600),
    );
    if (responding && !reduced) {
      const swell = Math.sin((Math.PI * cueAge) / 3.2);
      show.burst = Math.max(show.burst, swell * swell * 0.64);
    }
    const groupAge =
      desk?.rallyAt === undefined ? -1 : (presentedTime - desk.rallyAt) / 1000;
    groupDance =
      !reduced &&
      !renderReview?.freezeAnimations &&
      cue.preset !== "STANDBY" &&
      groupAge >= 0 &&
      groupAge < 6;
    if (groupDance && groupAge < 0.54) {
      const phase = groupAge / 0.54;
      show.jump = Math.max(show.jump, 0.96 * phase * (1 - phase));
      show.burst = Math.max(show.burst, 1 - phase);
    }
    groove.syncShow(
      cue.preset === "STANDBY" ? undefined : cue.elapsedSeconds,
      desk?.program,
      phrase.drive,
    );
    // Stage is reset every frame, so the camera offset never accumulates.
    if (angle === "stage" && !reduced && !cameraPreview && !renderReview && artist) {
      const target = Math.min(
        0.085,
        artist.avatar.lift * 0.16 +
          levels.pulse * 0.026 +
          phrase.hit * 0.012 +
          show.burst * 0.06,
      );
      cameraLift += (target - cameraLift) * (1 - Math.exp(-dt * 11));
      concertView.position.y += cameraLift;
    } else cameraLift = 0;
    const feedback =
      cue.preset !== "STANDBY"
        ? collective * Math.exp(-Math.max(0, now - reactionAt) / 1200)
        : 0;
    if (
      !artist ||
      reduced ||
      renderReview ||
      cue.preset === "STANDBY" ||
      !stage.focusEnabled
    )
      focusLevel = 0;
    else {
      const target = artistFocus(
        cue.elapsedSeconds,
        duration,
        singing,
        responding && ovation?.kind === "encore" ? cueAge : -1,
      );
      focusLevel += (target - focusLevel) * (1 - Math.exp(-dt * 5));
    }
    stage.update(
      cue,
      now,
      dt,
      stageQuality,
      reduced,
      levels,
      phrase,
      desk,
      presentedTime,
      feedback,
      duration,
      show,
      focusLevel,
    );
    // Mirror only changes to the resolved look, including automatic cues.
    if (displayedLook !== stage.look.name) {
      displayedLook = stage.look.name;
      host.dataset.venueLook = displayedLook;
    }
    const lightHit = reduced
      ? 0
      : Math.min(
          1,
          levels.pulse * 0.68 +
            phrase.hit * 0.54 +
            show.burst * 0.72 +
            show.heat * 0.15,
        );
    lightDirection = reduced
      ? 0
      : Math.sin(cue.elapsedSeconds * 0.78) * (0.32 + 0.16 * lightHit);
    finish?.glow(lightHit, stage.house.rig);
    jets?.update(
      cue.elapsedSeconds,
      cue.preset !== "STANDBY",
      !reduced,
      dt,
      stage.look.accent,
      desk?.fogAt ? (presentedTime - desk.fogAt) / 1000 : -1,
      lightParticles,
      lightHit,
      stage.house.rig,
      show.fogAge,
      fxBudget.level === 2,
    );
    const paper = desk?.confettiAt ?? 0;
    cueEdges(
      now,
      jets?.mesh.visible ? jets.age : -1,
      paper,
      presentedTime - paper,
      !reduced && !renderReview ? sound : ignoreSound,
    );
    if (artist) focal.copy(artist.avatar.root.position);
    else focal.set(0, 0.75, -10.91);
    night?.update(
      stage.house,
      dt,
      fxBudget.level && stageQuality === "high" ? "balanced" : stageQuality,
      reduced,
      stage.focusEnabled,
      stage.look,
      focal,
      lightHit,
    );
    if (night) {
      avatarRim.color.copy(stage.look.accent).lerp(rimWhite, 0.36);
      avatarRim.intensity = 1.1 + stage.house.rig * (0.9 + levels.pulse * 0.85);
      renderer.toneMappingExposure = 0.12 + 0.17 * stage.house.rig;
    }
    reflection?.update(
      cue.preset,
      cue.elapsedSeconds,
      dt,
      floorReflectionsEnabled && stageQuality === "high" && !fxBudget.level,
      reduced,
      levels.bass + levels.pulse,
      stage.house.rig,
    );
    if (pose) zoneReflections?.update(stageQuality, pose.x, -pose.y, dt);
  }

  const allowFrame = frameGate();
  function draw(now: number) {
    if (disposed || unavailable || !pose || !camera || !room) return;
    if (document.hidden || suspended) {
      suspended = true;
      return;
    }
    const voiceSetup = loadingAudio || now < (voicePriority?.current ?? 0);
    if (!allowFrame(now, voiceSetup)) {
      frameRequest = requestAnimationFrame(draw);
      return;
    }
    if (frames === 0) measureStartup("firstCallbackWaitMs");
    const elapsed = previousFrame ? Math.max(0, now - previousFrame) : 0;
    const dt = Math.min(elapsed / 1000, 0.075);
    previousFrame = now;
    if (waitingForAvatars) syncGuests();
    frameMs = elapsed;
    // Don't let deliberately paced frames downgrade automatic quality.
    if (!voiceSetup)
      fxBudget.frame(
        elapsed,
        !!snapshot?.active &&
          !renderReview &&
          resolutionOverride === null &&
          (quality === "auto" || quality === "high"),
      );
    if (elapsed > 0 && elapsed < 500)
      averageMs = averageMs ? averageMs * 0.94 + elapsed * 0.06 : elapsed;
    if (
      !voiceSetup &&
      quality === "auto" &&
      resolutionOverride === null &&
      snapshot?.active &&
      !document.hidden
    ) {
      const scale = autoResolution.scale;
      if (autoResolution.frame(now) !== scale) applyRenderResolution();
    }
    presentedTime = Math.max(
      presentedTime,
      serverTimeOffset === undefined ? Date.now() : now + serverTimeOffset,
    );
    const self = localGuest();
    const ownSeat = seatVisual(self);
    const right =
      self?.seat && angle !== "free"
        ? 0
        : Number(keys.has("d") || keys.has("arrowright")) -
          Number(keys.has("a") || keys.has("arrowleft"));
    const ahead =
      self?.seat && angle !== "free"
        ? 0
        : Number(keys.has("w") || keys.has("arrowup")) -
          Number(keys.has("s") || keys.has("arrowdown"));
    const pad = now < nudgeUntil && !right && !ahead;
    const sprint = pad ? nudgeFast : keys.has("shift");
    const travel = travelInput.tick(
      pad ? nudgeRight : right,
      pad ? nudgeAhead : ahead,
      sprint,
      dt,
    );
    if (travel.distance > 0) settleAfter = now + 390;
    const origin = pose;
    const moved =
      angle !== "free" &&
      travel.distance > 0 &&
      advance(travel.right, travel.ahead, travel.distance);
    if (motionMeter && moved)
      motionMeter.moved(
        Math.hypot(pose.x - origin.x, pose.y - origin.y),
        pad || right || ahead ? sprint : undefined,
        dt,
      );
    heading += turnTo(heading, desiredHeading) * (1 - Math.exp(-15 * dt));
    heading = Math.atan2(Math.sin(heading), Math.cos(heading));
    clip = !self?.seat && moved ? "Walk" : "Idle";
    publishPose(now);
    settlePrediction(now, dt);
    const viewingPose = ownSeat
      ? {
          ...pose,
          x: ownSeat.x,
          y: -ownSeat.z,
          floor: ownSeat.y - ownSeat.cameraLowering,
        }
      : pose;

    camera.tick(
      viewingPose,
      { right, ahead, lift: Number(keys.has("r")) - Number(keys.has("q")) },
      dt,
    );
    refreshSeatPrompt();

    const event = latestGesture;
    const gestureAge = event ? (Date.now() - event.startedAt) / 1000 : -1;
    if (
      event &&
      audio &&
      !self?.seat &&
      event.id !== heardGesture &&
      gestureAge >= 0.2 &&
      gestureAge < 0.8 &&
      (localId === event.targetId || localId === event.actorId)
    ) {
      heardGesture = event.id;
      playGestureSound(audio);
    }
    if (angle === "eyes") {
      const { yaw, pitch } = camera.read(viewingPose);
      concertView.position.set(viewingPose.x, viewingPose.floor + 1.6, -viewingPose.y);
      concertView.rotation.set(0.24 - pitch, -yaw, 0, "YXZ");
    } else if (angle === "stage") {
      concertView.position.set(0, 1.96, -0.6);
      concertView.lookAt(0, 2.24, -10.45);
    }
    if (
      angle === "cinema" ||
      angle === "portrait" ||
      angle === "shoulder" ||
      angle === "crane"
    ) {
      director.frame(
        concertView,
        room.plan,
        angle,
        showTime,
        stageMotionReduced || reducedMotion.matches,
        !!artist,
        focal,
        dt,
      );
    }
    const view =
      cameraPreview ??
      (angle === "follow" || angle === "free" ? camera.live : concertView);
    if (deckDetail) {
      const distance = quality === "low" ? 13 : 22;
      const cutoff = distance + (deckDetail.mesh.visible ? 1 : 0);
      deckDetail.mesh.visible =
        forceDeckDetail ||
        view.position.distanceToSquared(deckDetail.center) <= cutoff * cutoff;
    }
    if (spatial) {
      acoustic.x = pose.x;
      acoustic.z = -pose.y;
      acoustic.yaw = camera.read(viewingPose).yaw;
    }
    updateStage(now, dt);
    const avatarsVisible = renderReview?.avatars !== false;
    actors.visible = avatarsVisible;
    contactShadows?.begin(guests.size);
    const chatFrame = chat.beginFrame();
    if (!voiceSetup && art03 && guests.size >= 6 && !crowd) prepareCrowd();
    const optimized = art03 && guests.size >= 8 && !preparingCrowd;
    const crowdFrame = optimized && avatarsVisible ? crowd : undefined;
    const crowdQuality = worldStageQuality(quality, autoResolution.scale);
    if (crowdFrame) {
      crowdFrame.begin(
        view,
        renderResolution?.height ?? screenHeight,
        guests.size,
        renderReview?.freezeAnimations ? 0.35 : now / 1000,
        crowdQuality,
        renderReview ? 0 : averageMs,
        fxBudget.level,
        quality === "auto" && !renderReview,
      );
      if (crowdFrame.limited) {
        for (const actor of guests.values()) {
          if (
            actor.guest.id !== localId &&
            actor.guest.role === "audience" &&
            !actor.guest.seat
          )
            crowdFrame.prioritize(actor.avatar.root.position, actor.tier);
        }
      }
    } else crowd?.clear();
    const projection =
      ((renderResolution?.height ?? screenHeight) *
        Math.abs(view.projectionMatrix.elements[5])) /
      2;
    const interpolation = 1 - Math.exp(-11 * dt);
    if (avatarsVisible)
      for (const actor of guests.values()) {
        const { guest, avatar } = actor;
        const seat = guest.id === localId ? ownSeat : seatVisual(guest);
        const position = avatar.root.position;
        if (seat) {
          if (
            hoverPosition &&
            Math.abs(seat.x - position.x) +
              Math.abs(seat.y - position.y) +
              Math.abs(seat.z - position.z) >
              0.012
          )
            hoverDirty = true;
          position.set(seat.x, seat.y, seat.z);
          avatar.root.rotation.y = seat.heading;
        } else if (guest.id === localId) {
          position.set(pose.x, pose.floor, -pose.y);
          avatar.root.rotation.y = heading;
        } else {
          const dx = guest.x - position.x;
          const dz = -guest.y - position.z;
          const turn = turnTo(avatar.root.rotation.y, guest.heading);
          if (
            hoverPosition &&
            (Math.abs(dx) + Math.abs(dz) + Math.abs(guest.floor - position.y) > 0.012 ||
              Math.abs(turn) > 0.015)
          )
            hoverDirty = true;
          position.x += dx * interpolation;
          position.z += dz * interpolation;
          if (art03) {
            const inMotion = Math.abs(dx) + Math.abs(dz) > 0.0001;
            position.y = inMotion
              ? (studioSupportHeight(room.plan, position.x, -position.z) ?? guest.floor)
              : guest.floor;
          } else {
            position.y += (guest.floor - position.y) * interpolation;
          }
          avatar.root.rotation.y += turn * interpolation;
        }
        const protectedActor =
          guest.id === localId ||
          guest.role === "performer" ||
          guest.id === selectedId ||
          (chatFrame && chat.messageFor(guest.id)) ||
          (event &&
            gestureAge >= 0 &&
            gestureAge < effectSeconds &&
            (guest.id === event.actorId || guest.id === event.targetId));
        const previousTier = actor.tier;
        const prior = previousTier === "outside" ? undefined : previousTier;
        const tier =
          protectedActor || !crowdFrame
            ? "near"
            : crowdFrame.classify(avatar.root.position, prior, crowdQuality);
        actor.tier =
          tier !== "outside" &&
          (seat ||
            (guest.clip === "Walk" && crowdQuality === "high" && guests.size < 20))
            ? "near"
            : tier;
        if (hoverPosition && actor.tier !== previousTier) hoverDirty = true;
        avatar.root.visible =
          actor.tier === "near" &&
          !(angle === "eyes" && !cameraPreview && guest.id === localId);
        if (avatar.root.visible) {
          if (crowdFrame && !protectedActor && !seat) {
            const depth = -projected
              .copy(position)
              .applyMatrix4(view.matrixWorldInverse).z;
            avatar.detail(projection / Math.max(0.01, depth));
          } else avatar.detail(Infinity);
        } else avatar.clearDance();
        const own = guest.id === localId;
        const personal = own ? chosenDance : guest.dance;
        const move =
          groupDance &&
          personal !== 0 &&
          !seat &&
          guest.role === "audience" &&
          (own ? clip : guest.clip) === "Idle"
            ? 8
            : personal;
        const atDecks =
          guest.role === "performer" && guest.floor > 0.5 && guest.y > 9.7;
        // Explicit local input remains available with motion reduction. Suppress
        // automatic and remote dancing for viewers who prefer reduced motion.
        const rhythm =
          actor.tier === "outside" ||
          renderReview?.freezeAnimations ||
          (!own && (stageMotionReduced || reducedMotion.matches))
            ? undefined
            : groove.forMove(
                move,
                guest.role === "audience" || actor === artist,
                danceLive,
                presentedTime,
              );
        if (actor.tier === "near") {
          avatar.tick(
            guest.id === localId ? clip : guest.clip,
            renderReview?.freezeAnimations ? 0 : dt,
            event,
            gestureAge,
            rhythm ?? groove.frame,
            !!rhythm,
            move,
            atDecks,
            singing &&
              actor === artist &&
              !(stageMotionReduced || reducedMotion.matches),
            guest.role === "audience" &&
              !stageMotionReduced &&
              !reducedMotion.matches &&
              !renderReview?.freezeAnimations,
            !stageMotionReduced && !reducedMotion.matches,
            presentedTime / 1000,
            (now - reactionAt) / 1000,
            responseType,
            actor === artist ? leadGesture : undefined,
            groupDance && move === 0 ? 0 : dynamics.frame.jump,
            seat,
          );
          if (
            encore?.phones &&
            guest.role === "audience" &&
            avatar.root.visible &&
            avatar.handPosition(lightTip)
          )
            encore.place(lightTip);
        } else if (actor.tier !== "outside") {
          crowdFrame?.place(
            actor.tier,
            avatar.root,
            guest.clip === "Walk" ? "walk" : "idle",
            avatar.seed,
            rhythm,
            avatar.skinSeed,
            move,
            avatar.motionSeed,
            guest.role === "audience" && !seat && !(groupDance && move === 0)
              ? dynamics.frame.jump
              : 0,
          );
        }
        if (actor.tier !== "outside") {
          const seated = seat?.phase === "seated";
          const surface = seated
            ? seat.anchor.seatType === "sofa"
              ? seat.anchor.position[1]
              : seat.anchor.supportHeight
            : position.y;
          contactShadows?.place(
            position,
            surface,
            seated,
            actor === artist,
            lightDirection,
            actor.tier === "near" ? avatar.lift : (crowdFrame?.lift ?? 0),
          );
        }
      }
    encore?.end();
    crowdFrame?.end();
    contactShadows?.end();
    const selected = selectedId ? guests.get(selectedId) : undefined;
    selectionRing.visible = Boolean(
      selected &&
        selected.tier !== "outside" &&
        selectedId !== localId &&
        snapshot?.active &&
        visibleActors(),
    );
    if (selectionRing.visible && selected) {
      const { position } = selected.avatar.root;
      const floor = selected.guest.seat
        ? (studioSupportHeight(room.plan, position.x, -position.z) ??
          selected.guest.floor)
        : position.y;
      selectionRing.position.set(position.x, floor + 0.035, position.z);
    }
    renderer.info.reset();
    if (lightmapOnly && lightmapReview) {
      lightmapReview.render(view);
    } else {
      const high =
        quality === "high" &&
        !renderReview &&
        !stageMotionReduced &&
        !reducedMotion.matches;
      if (!voiceSetup && finish && high && resolutionOverride === null)
        highBudget.frame(elapsed);
      finish?.begin(renderer, high, resolutionOverride === null ? highBudget.scale : 1);
      try {
        if (renderReview?.directLights === false && lightmapReview) {
          lightmapReview.withoutDirectLights(() => surface?.render(view));
        } else surface?.render(view);
        renderer.autoClear = false;
        if (night) renderer.toneMappingExposure = 0.51;
        renderer.render(avatarScene, view);
      } finally {
        finish?.end(renderer);
        renderer.autoClear = true;
      }
      finish?.render(renderer);
    }
    // The High pass can resize independently of the presentation canvas.
    const sceneScale = lightmapOnly && lightmapReview ? 1 : (finish?.inputScale ?? 1);
    if (renderResolution && renderResolution.sceneScale !== sceneScale) {
      renderResolution = { ...renderResolution, sceneScale };
      options.onRenderResolution(renderResolution);
    }
    capture.frame();
    if (hoveredId && !visibleActors()) setHoveredGuest(null);
    if (
      visibleActors() &&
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
    const lineOrigin: [number, number, number] = [
      view.position.x,
      -view.position.z,
      view.position.y,
    ];
    for (const actor of guests.values()) {
      const { guest, avatar, tier } = actor;
      if (!avatarsVisible || lightmapOnly || tier === "outside") {
        if (!avatar.label.hidden) avatar.label.hidden = true;
        continue;
      }
      const position = avatar.root.position;
      avatar.labelAnchor(labelAnchor, tier === "near");
      // Keep the head anchor intact for the line-of-sight and picking checks.
      projected.copy(labelAnchor);
      if (tier === "near") projected.y += avatar.labelRise;
      projected.project(view);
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
      const billOverlap =
        guest.role === "performer" &&
        (angle === "stage" ||
          angle === "cinema" ||
          angle === "portrait" ||
          angle === "shoulder" ||
          angle === "crane") &&
        !chat.messageFor(guest.id) &&
        guest.id !== selectedId;
      const hideLabel = !visible || billOverlap;
      if (avatar.label.hidden !== hideLabel) avatar.label.hidden = hideLabel;
      if (visible && !billOverlap) {
        if (motionMeter && tier === "near" && avatar.root.visible)
          motionMeter.see(avatar.danceFrame, guest.id === localId);
        const x = ((projected.x + 1) * screenWidth) / 2;
        const y = ((1 - projected.y) * screenHeight) / 2;
        if (actor.labelX !== Math.round(x)) {
          actor.labelX = Math.round(x);
          avatar.label.style.left = `${actor.labelX}px`;
        }
        if (actor.labelY !== Math.round(y)) {
          actor.labelY = Math.round(y);
          avatar.label.style.setProperty("--world-actor-y", `${actor.labelY}px`);
        }
        const message = chatFrame && chat.messageFor(guest.id);
        if (message) {
          const distanceSquared =
            (position.x - viewingPose.x) ** 2 +
            (position.y - viewingPose.floor) ** 2 +
            (position.z + viewingPose.y) ** 2;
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
    motionMeter?.draw(physics, danceLive, Date.now());
    if (chatFrame) chat.endFrame(screenWidth, screenHeight);
    drawCalls = renderer.info.render.calls;
    triangles = renderer.info.render.triangles;
    if (frames === 0 && startup) {
      measureStartup("firstCallbackCpuMs");
      startup.firstFramePreparedMs = startupCheckpoint - startupBegan;
    }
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

  function resetTravel() {
    keys.clear();
    pressed = "";
    nudgeUntil = 0;
    travelInput.reset();
  }

  function releaseInput() {
    resetTravel();
    hoverPosition = null;
    setHoveredGuest(null);
    const pointerId = pointer?.id;
    pointer = null;
    if (pointerId !== undefined && canvas.hasPointerCapture(pointerId))
      canvas.releasePointerCapture(pointerId);
  }

  function controlKey(event: KeyboardEvent) {
    // Keep physical movement keys usable with non-Latin keyboard layouts.
    if (/^Key[WASD]$/.test(event.code) && !/^[a-z]$/i.test(event.key)) {
      return event.code.slice(-1).toLowerCase();
    }
    return event.key.toLowerCase();
  }
  window.addEventListener(
    "keydown",
    (event) => {
      // With Num Lock off, key can be "Clear" or a navigation key.
      const key = /^(Digit|Numpad)[0-9]$/.test(event.code)
        ? event.code.slice(-1)
        : controlKey(event);
      if (
        inputBlocked ||
        event.defaultPrevented ||
        event.isComposing ||
        !localId ||
        !snapshot?.active ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (isInterface(event.target) &&
          (!/^[wasd0-9]$/.test(key) ||
            !(event.target instanceof Element) ||
            Boolean(
              event.target.closest(
                "textarea, select, input:not([type=range]):not([type=checkbox]), [contenteditable], [role=textbox], [aria-modal=true], dialog",
              ),
            )))
      )
        return;
      if (/^[0-9]$/.test(key) && !event.repeat && !event.shiftKey) {
        if (
          event.target instanceof Element &&
          event.target.closest(
            "textarea,input,[contenteditable],[role=textbox],dialog,[aria-modal=true]",
          )
        )
          return;
        event.preventDefault();
        chooseDance(Number(key));
      } else if (angle === "free" && (key === "q" || key === "r")) {
        event.preventDefault();
        keys.add(key);
      } else if (key === "e" && !event.repeat && seatPrompt) {
        event.preventDefault();
        interactSeat();
      } else if (key === "f" && !event.repeat && snapshot.gestureAvailable) {
        event.preventDefault();
        requestGesture();
      } else if (key === "shift") {
        keys.add(key);
      } else if (movementKeys.has(key)) {
        event.preventDefault();
        if (event.shiftKey) keys.add("shift");
        if (angle === "free" || !localGuest()?.seat) {
          if (!event.repeat && angle !== "free") {
            pressed = key;
            pressedAt = performance.now();
            pressedFast = event.shiftKey;
            nudgeUntil = 0;
          }
          keys.add(key);
        }
      }
    },
    { signal },
  );
  window.addEventListener(
    "keyup",
    (event) => {
      const key = controlKey(event);
      if (!keys.delete(key) || key !== pressed) return;
      pressed = "";
      // A tap can begin and end between frames. Preserve one short step, not
      // a stuck key. Held input still brakes immediately when released.
      if (
        performance.now() - pressedAt >= 55 ||
        inputBlocked ||
        angle === "free" ||
        localGuest()?.seat
      )
        return;
      for (const other of keys) if (movementKeys.has(other)) return;
      nudgeRight =
        key === "a" || key === "arrowleft"
          ? -1
          : key === "d" || key === "arrowright"
            ? 1
            : 0;
      nudgeAhead =
        key === "w" || key === "arrowup"
          ? 1
          : key === "s" || key === "arrowdown"
            ? -1
            : 0;
      nudgeFast = pressedFast;
      nudgeUntil = pressedAt + (pressedFast ? 235 : 125);
    },
    { signal },
  );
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
        (!event.isPrimary && event.pointerType !== "touch") ||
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
          event.isPrimary &&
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
      camera?.rotate(
        (event.clientX - pointer.x) * sensitivity,
        (event.clientY - pointer.y) * sensitivity,
      );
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

  function diagnosticPickAnchor(
    avatar: GuestActor["avatar"],
    tier: GuestActor["tier"],
    rect: DOMRect,
  ) {
    const view = visibleView();
    if (!view || !tier || tier === "outside" || !visibleActors()) return null;
    avatar.bodyAnchor(selectionAnchor, tier === "near").project(view);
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
    const rect = includePickAnchors === true ? canvas.getBoundingClientRect() : null;
    return {
      ready: Boolean(room && !unavailable),
      motion: { physics, steps: motor?.steps ?? 0 },
      error: loadError,
      quality,
      frames,
      drawCalls,
      triangles,
      textures: renderer.info.memory.textures,
      geometries: renderer.info.memory.geometries,
      programs: renderer.info.programs?.length,
      shaderWarmupMs,
      startup,
      frameMs,
      effectBudget: fxBudget.level,
      fps: averageMs ? Math.round(1000 / averageMs) : 0,
      renderResolution,
      seatPrompt,
      player: pose && {
        id: localId,
        ...localPose(),
        lastCollision,
        seat: localGuest()?.seat ?? null,
        ...guests.get(localId ?? "")?.avatar.appearance(),
      },
      interior,
      building: building && {
        batches: building.batches,
        sourceMeshes: building.sourceMeshes,
      },
      actors: [...guests.values()].map(({ guest, avatar, tier }) => ({
        id: guest.id,
        displayName: guest.displayName,
        x: avatar.root.position.x,
        y: -avatar.root.position.z,
        floor: avatar.root.position.y,
        heading: avatar.root.rotation.y,
        ...(rect && { pickAnchor: diagnosticPickAnchor(avatar, tier, rect) }),
        seat: guest.seat ?? null,
        ...avatar.appearance(),
        tier,
        target: {
          x: guest.x,
          y: guest.y,
          floor: guest.floor,
          heading: guest.heading,
          clip: guest.clip,
          dance: guest.dance,
        },
      })),
      camera: pose && camera?.read(pose),
      gesture: latestGesture,
      cameraMode: angle,
      shot: angle === "cinema" ? director.shot : angle,
      desk: snapshot?.desk,
      finish: finish?.enabled,
      sceneScale: finish?.inputScale ?? 1,
      fogJets: jets?.mesh.visible,
      fogAge: jets?.age,
      fogInstances: jets?.mesh.visible ? jets.mesh.count : 0,
      combo: combo.list,
      groupDance,
      dynamics: { ...dynamics.frame },
      groove: { ...groove.frame },
      encore: encore?.read(),
      headliner: artist
        ? {
            x: focal.x,
            z: focal.z,
            singing,
            gesture:
              leadGesture && presentedTime - leadGesture.at < 2400
                ? leadGesture.kind
                : null,
          }
        : null,
      stage: stage?.read(),
      artistFocus: focusLevel,
      selection: { selectedId, hoveredId, ringVisible: selectionRing.visible },
      roomEnvironmentIntensity: scene.environmentIntensity,
      zoneReflections: zoneReflections?.read(),
      stageDetailLod: deckDetail && {
        visible: deckDetail.mesh.visible,
        forced: forceDeckDetail,
      },
      lightmapOnly,
      renderReview,
      lightmap: room && {
        receivers: room.lightmap.receivers,
        size: room.lightmap.size,
        replacedLights: room.lightmap.replacedLights,
        atlasMode: room.lightmap.readAtlasMode(),
        sampling: room.lightmap.readSampling(),
      },
      drawingBuffer: [canvas.width, canvas.height],
    };
  };
  function setVenueRenderScale(value: unknown) {
    if (value !== null && !WORLD_RENDER_SCALES.some((scale) => scale === value)) return;
    resolutionOverride = value as WorldRenderScale | null;
    autoResolution.reset();
    applyRenderResolution();
  }
  function setVenueStagePreview(preset: unknown, pattern?: unknown, phase?: unknown) {
    if (preset === null) {
      stagePreview = undefined;
      return;
    }
    const next = WORLD_STAGE_PRESETS.find((value) => value === preset);
    if (!next) return;
    const nextPattern = WORLD_STAGE_PATTERNS.find((value) => value === pattern);
    const fixedElapsedSeconds =
      typeof phase === "number" && Number.isFinite(phase) && phase >= 0
        ? phase
        : undefined;
    stagePreview = {
      preset: next,
      pattern: nextPattern,
      startedAtMs: performance.now(),
      fixedElapsedSeconds,
    };
  }

  function setVenueCameraPreview(
    position: unknown,
    target: unknown,
    fov: unknown = 57,
  ) {
    if (position === null) {
      cameraPreview = undefined;
      hoverDirty = true;
      return;
    }
    const isPoint = (value: unknown): value is [number, number, number] =>
      Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
    if (
      !isPoint(position) ||
      !isPoint(target) ||
      typeof fov !== "number" ||
      !Number.isFinite(fov)
    )
      return;
    cameraPreview ??= new PerspectiveCamera(57, 16 / 9, 0.07, 90);
    cameraPreview.position.set(...position);
    cameraPreview.lookAt(...target);
    cameraPreview.fov = clamp(fov, 25, 100);
    setAspect(cameraPreview, screenHeight ? screenWidth / screenHeight : 16 / 9);
    hoverDirty = true;
  }

  const diagnosticsMethods = {
    venueRenderSnapshot: diagnostics,
    setVenueRenderScale,
    setVenueStagePreview,
    setVenueCameraPreview,
    setVenueEnvironmentPreview(value: unknown) {
      if (
        value === 1 ||
        value === 0.8 ||
        value === 0.725 ||
        value === 0.65 ||
        value === 0.5
      ) {
        stage?.setRoomEnvironmentScale(value);
      }
    },
    setVenueLightmapPreview(value: unknown) {
      if (typeof value === "boolean" && lightmapReview) lightmapOnly = value;
    },
    setVenueLightmapSamplingPreview(value: unknown) {
      if (value === "default" || value === "linear" || value === "nearest") {
        return room?.lightmap.setSampling(value) ?? false;
      }
      return false;
    },
    setVenueReflectionPreview(value: { probes?: boolean; floor?: boolean } | null) {
      zoneReflections?.setPreview(value?.probes, value?.floor);
    },
    setVenueStageDetailPreview(value: unknown) {
      if (typeof value === "boolean") forceDeckDetail = value;
    },
    async setVenueHDRLightmapPreview(value: unknown) {
      if (typeof value !== "boolean" || !room) return false;
      lightmapOnly = false;
      lightmapReview?.setComposite(null);
      renderReview = null;
      return room.lightmap.setHDRPreview(value);
    },
    venueMaterialSnapshot: () => lightmapReview?.read(),
    setVenueRenderReview(value: unknown) {
      if (!lightmapReview) return;
      renderReview = readWorldRenderReview(value);
      lightmapReview.setComposite(renderReview);
    },
    setVenueFloorPoolsPreview(value: unknown) {
      if (typeof value === "boolean" || value === null)
        stage?.setFloorPoolsPreview(value ?? undefined);
    },
    setVenueStageEffects(value: unknown) {
      const effects = readStageEffectSelection(value);
      if (effects) stage?.setEffects(effects);
    },
    setVenueFloorReflections(value: unknown) {
      if (typeof value === "boolean") floorReflectionsEnabled = value;
    },
  };
  if (options.diagnostics) {
    for (const [key, value] of Object.entries(diagnosticsMethods)) {
      Object.defineProperty(window, key, { value, configurable: true });
    }
  }

  measureStartup("rendererSetupMs");
  void loadWorldPreviewAssets(signal, options.assetManifest)
    .then(async (loaded) => {
      if (disposed || unavailable) {
        loaded.lightmap.dispose();
        disposeAsset(loaded.model.root);
        disposeAsset(loaded.avatar.root);
        return;
      }
      measureStartup("assetsMs");
      room = loaded;
      for (const seat of loaded.artContracts?.seatAnchors.seats ?? []) {
        anchors.set(seat.seatId, seat);
      }
      camera = createStudioCamera(loaded.plan, { reuseSettledFollow: art03 });
      pose = getStudioSpawn(loaded.plan);
      if (screenWidth && screenHeight)
        setAspect(camera.live, screenWidth / screenHeight);
      scene.add(loaded.model.root);
      if (art03) {
        // Static LED spill and its decal retain the original cyan/violet palette.
        loaded.model.root.traverse((object) => {
          if (
            object instanceof PointLight &&
            /^ART_LED_(cyan|violet)_spill$/.test(object.name)
          )
            object.visible = false;
          if (
            object instanceof Mesh &&
            object.material.name === "ART | Static floor color bounce"
          ) {
            object.visible = false;
            object.material.visible = false;
          }
        });
        interior = instanceInterior(loaded.model.root);
        building = mergeWorldStaticSurfaces(
          loaded.model.root,
          Boolean(loaded.lightmap.probes),
        );
      }
      measureStartup("geometrySetupMs");
      art.apply(loaded.model, true, !art03);
      measureStartup("roomEnvironmentMs");
      if (loaded.lightmap.probes && scene.environment) {
        loaded.model.root.traverse((object) => {
          if (object.userData.name !== "Gate D | Deck and mixer finishing") return;
          deckDetail = {
            mesh: object,
            center: new Box3().setFromObject(object).getCenter(new Vector3()),
          };
        });
        zoneReflections = await createWorldZoneReflections(
          loaded.model.root,
          renderer,
          scene.environment,
          avatarSky,
          signal,
          loaded.lightmap.probes,
        ).catch(() => null);
        if (disposed || unavailable) {
          zoneReflections?.dispose();
          return;
        }
      }
      measureStartup("reflectionSetupMs");
      if (options.onSelectGuest) picker.setVenue(loaded.model.root);
      if (options.diagnostics)
        lightmapReview = createWorldLightmapReview(loaded.model.root, scene, renderer);
      avatarScene.fog = scene.fog;
      avatarScene.environment = scene.environment;
      avatarScene.environmentIntensity = scene.environmentIntensity;
      art.setBeamScene(avatarScene);
      if (art03) {
        if (loaded.artContracts) {
          night = createNight(
            scene,
            avatarScene,
            loaded.artContracts.stageControls.performerPosition,
          );
        }
        jets = createFogJets();
        avatarScene.add(jets.mesh);
        stage = createWorldStageLighting(loaded.model.root, scene, avatarScene);
        reflection = createWorldStageReflection(
          loaded.model.root,
          loaded.plan,
          stage.look,
        );
        if (reflection) scene.add(reflection.mesh);
        contactShadows = createWorldContactShadows(avatarScene);
      }
      applyQuality();
      syncGuests();
      refreshSeatPrompt();
      measureStartup("sceneSetupMs");
      if (art03 && renderer.extensions.has("KHR_parallel_shader_compile")) {
        const start = performance.now();
        updateStage(start, 0);
        // Smaller shows don't use the instanced crowd. The draw loop also
        // primes it at six guests, ahead of the switch at eight.
        if (!renderReview && !reducedMotion.matches && guests.size >= 6) prepareCrowd();
        // Start both passes before presenting a frame, so a cold driver can link programs in parallel.
        await Promise.all([
          renderer.compileAsync(scene, camera.live),
          renderer.compileAsync(avatarScene, camera.live),
        ]);
        if (disposed || unavailable) return;
        shaderWarmupMs = performance.now() - start;
      }
      measureStartup("shaderPreparationMs");
      options.onReady();
      frameRequest = requestAnimationFrame(draw);
      // Physics streams in after the venue is usable. Server-equivalent
      // movement remains available during startup or without WebAssembly.
      void createVenueMotor(loaded.plan, signal)
        .then((ready) => {
          if (signal.aborted || unavailable) {
            ready?.dispose();
            return;
          }
          motor = ready;
          physics = ready ? "rapier" : "fallback";
        })
        .catch(() => {
          physics = "fallback";
        });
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
    photo: capture.request,
    clip: (
      vertical?: boolean,
      onError?: () => void,
      seconds?: 12 | 15 | 30,
      onDone?: () => void,
    ) => capture.clip(vertical, onError, seconds, onDone, () => bill),
    lookSpeed(speed: number) {
      sensitivity = speed;
    },
    changeCamera,
    spatial(on: boolean) {
      spatial = on;
    },
    vocal(active: boolean, priority?: { readonly current: number }, loading = false) {
      singing = active;
      voicePriority = priority;
      loadingAudio = loading;
    },
    billing(id: string, artist: string, song: string, next: string) {
      bill = { id, artist, song, next };
    },
    artwork(url: string) {
      if (!stage || sleeveUrl === url) return;
      sleeveUrl = url;
      stage.setImage(null);
      if (sleeve) sleeve.onload = null;
      if (!url || new URL(url, location.origin).origin !== location.origin) return;
      const img = new Image();
      sleeve = img;
      img.onload = () => {
        if (disposed || sleeve !== img) return;
        const square = document.createElement("canvas");
        square.width = square.height = 512;
        const w = Math.min(img.naturalWidth, img.naturalHeight);
        square
          .getContext("2d")
          ?.drawImage(
            img,
            (img.naturalWidth - w) / 2,
            (img.naturalHeight - w) / 2,
            w,
            w,
            0,
            0,
            512,
            512,
          );
        stage?.setImage(square);
        img.onload = null;
        sleeve = undefined;
      };
      img.src = url;
    },
    configureSounds(volume: number, active: boolean) {
      if (playing && !active) sounds?.stop();
      playing = active;
      effectVolume = volume;
      sounds?.volume(volume);
    },
    previewSound(kind: StageSound) {
      if (!effectVolume) return;
      unlockAudio();
      const context = audio;
      if (!context) return;
      const preview = () => {
        if (signal.aborted || !effectVolume) return;
        sounds ??= createStageSounds(context);
        sounds.play(kind, effectVolume);
      };
      void context
        .resume()
        .then(preview)
        .catch(() => {});
    },
    cheer(kind: CrowdResponse = "clap") {
      const now = performance.now();
      if (now - reactionAt < 700) return;
      responseType = kind;
      collective = Math.min(
        1,
        0.53 + collective * Math.exp(-(now - reactionAt) / 1300),
      );
      reactionAt = now;
    },
    metrics() {
      return {
        fps: averageMs ? Math.round(1000 / averageMs) : 0,
        queue: combo.list,
        drawCalls,
        triangles,
      };
    },
    setQuality(next: WorldQuality) {
      if (next === quality) return;
      quality = next;
      if (next === "auto") autoResolution = createAutoWorldResolution();
      applyQuality();
    },
    setPreviewAppearance(index: number) {
      if (
        options.diagnostics &&
        localId &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < 8
      ) {
        const avatar = guests.get(localId)?.avatar;
        avatar?.changeOutfit(
          avatar.seed,
          (index << 12) |
            ((index % 6) << 18) |
            ((index % 4) << 22) |
            (((index + 1) % 4) << 24),
        );
      }
    },
    setPreviewOutfit(index: number) {
      if (
        options.diagnostics &&
        localId &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < 12
      ) {
        guests.get(localId)?.avatar.changeOutfit(index);
      }
    },
    fireFog() {
      if (options.diagnostics) jets?.fire();
    },
    chooseDance,
    setClubLook(name: string) {
      if (options.diagnostics) stage?.look.select(name);
    },
    setMusicReactive(enabled: boolean) {
      musicReactive = enabled;
    },
    setStageMotionReduced(reduced: boolean) {
      stageMotionReduced = reduced;
    },
    nudge,
    interactSeat,
    dispose() {
      if (disposed) return;
      disposed = true;
      releaseInput();
      controller.abort();
      motor?.dispose();
      motor = undefined;
      cancelAnimationFrame(frameRequest);
      chat.dispose();
      audienceDetail.dispose();
      wardrobe.dispose();
      appearanceKit.dispose();
      crowd?.dispose();
      building?.dispose();
      encore?.dispose();
      capture.dispose();
      finish?.dispose();
      if (sleeve) sleeve.onload = null;
      jets?.dispose();
      night?.dispose();
      stage?.dispose();
      reflection?.dispose();
      lightmapReview?.dispose();
      zoneReflections?.dispose();
      contactShadows?.dispose();
      selectionRing.removeFromParent();
      selectionRing.geometry.dispose();
      batchedPickVolume?.geometry.dispose();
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
      motionMeter?.dispose();
      labels.remove();
      sounds?.dispose();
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
