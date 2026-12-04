import {
  type AnimationAction,
  AnimationMixer,
  type Camera,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  RingGeometry,
  Scene,
  SkinnedMesh,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { createVenueRenderSurface } from "../../../src/venue/render-surface";
import {
  getStudioSpawn,
  moveStudioPlayer,
  placeStudioCrowd,
  type StudioDensity,
  type StudioPose,
  type StudioRole,
} from "../../../src/venue/studio-motion";
import {
  type AvatarAsset,
  disposeAsset,
  readAvatar,
  readVenueModel,
  type StudioModel,
  studioBuffer,
  studioPoint,
  type WorldPlan,
} from "./assets";
import { createStudioCamera, setAspect, type Travel, type ViewMode } from "./camera";
import { createArtLighting } from "./art-light";
import { createStudioDiagnostics } from "./diagnostics";
import { prepareHouseBake } from "./house-bake";
import { instanceInterior } from "./interior-instances";
import { createOptimizedCrowd } from "./optimized-crowd";
import { type OptimizationMode, studioQuality, type StudioQuality } from "./quality";
import { createStudioGpuTimer } from "./studio-gpu";

const models = {
  blockout: "underground_club.glb", art: "underground_club_art.glb",
  art2: "underground_club_art02.glb", opt: "underground_club_baked.glb",
};
type ModelVersion = keyof typeof models | "local";
const playerSpeed = 3.6;
const viewLabels = { follow: "3인칭 플레이", free: "자유 카메라", observer: "관람 카메라" };

function ui<T extends HTMLElement>(id: string) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`World Studio UI element missing: ${id}`);
  return element as T;
}

function setStatus(state: "loading" | "error" | "ready", message: string) {
  const element = ui("status");
  element.dataset.state = state;
  element.textContent = message;
}

function placeActor(root: Group, pose: StudioPose) {
  root.position.set(pose.x, pose.floor, -pose.y);
}

function actor(asset: AvatarAsset, phase = 0) {
  const root = new Group();
  root.add(clone(asset.root));
  const mixer = new AnimationMixer(root);
  const idle = mixer.clipAction(asset.idle);
  const walk = mixer.clipAction(asset.walk);
  idle.time = phase * asset.idle.duration;
  idle.play();
  let active: AnimationAction = idle;
  return {
    root,
    tick(dt: number, moving = false) {
      const next = moving ? walk : idle;
      if (active !== next) {
        next.reset().setEffectiveWeight(1).play();
        active.crossFadeTo(next, 0.16, false);
        active = next;
      }
      mixer.update(dt);
    },
    animation() {
      return { clip: active.getClip().name, time: active.time };
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      root.traverse((object) => { if (object instanceof SkinnedMesh) object.skeleton.dispose(); });
      root.removeFromParent();
    },
  };
}

const keys = new Set<string>();
const validKeys = new Set(["w", "s", "a", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"]);

function travel(): Travel {
  return {
    ahead: Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown")),
    right: Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft")),
    lift: Number(keys.has("e")) - Number(keys.has("q")),
  };
}

async function openStudio() {
  const viewport = createVenueRenderSurface(ui("viewport"), "#171d25", () => {
    setStatus("error", "WebGL 연결이 끊겼습니다. 페이지를 다시 열어 주세요.");
  });
  if (!viewport) throw new Error("이 브라우저에서 WebGL2를 사용할 수 없습니다.");
  const surface = viewport;
  const { scene, canvas, renderer } = surface;
  canvas.tabIndex = 0;
  canvas.dataset.testid = "studio-canvas";
  canvas.setAttribute("aria-label", "3D 플레이 화면");

  const planResponse = await fetch("/assets/club_plan.json", { cache: "no-store" });
  if (!planResponse.ok) throw new Error("공간 명세를 불러오지 못했습니다.");
  const [plan, kit] = await Promise.all([planResponse.json() as Promise<WorldPlan>, readAvatar()]);
  const camera = createStudioCamera(plan);
  const player = actor(kit);
  const actors = new Group();
  actors.add(player.root);
  scene.add(actors);
  const avatarScene = new Scene();
  const avatarSky = new HemisphereLight("#c3d4f4", "#514650", 0.57);
  const avatarKey = new DirectionalLight("#fff4e9", 0.36);
  avatarKey.position.set(-4.5, 10, 5.8);
  const avatarRim = new DirectionalLight("#98a7fb", 0.21);
  avatarRim.position.set(3, 4, -8);
  const avatarHouse = new PointLight("#ffb777", 28, 17);
  avatarHouse.position.set(0, 3.4, 11);
  avatarScene.add(avatarSky, avatarKey, avatarRim, avatarHouse);
  const indicator = new Mesh(new RingGeometry(0.30, 0.328, 32), new MeshBasicMaterial({ color: "#6bd0bc" }));
  indicator.rotation.x = -Math.PI / 2;
  indicator.position.y = 0.011;
  player.root.add(indicator);

  const hemisphere = new HemisphereLight("#c3d4f4", "#514650", 1.45);
  scene.add(hemisphere);
  const key = new DirectionalLight("#fff4e9", 1.15);
  key.position.set(-4.5, 10, 5.8);
  scene.add(key);
  const violet = new DirectionalLight("#9b77f1", 0.30);
  violet.position.set(-7.0, 4.5, -11.0);
  scene.add(violet);
  const teal = new DirectionalLight("#65f6de", 0.30);
  teal.position.set(7.0, 4.5, -8.0);
  scene.add(teal);
  const artLighting = createArtLighting(scene, renderer);

  const modeInput = ui<HTMLSelectElement>("view-mode");
  const viewInput = ui<HTMLSelectElement>("observer-camera");
  const roleInput = ui<HTMLSelectElement>("role");
  const densityInput = ui<HTMLSelectElement>("crowd");
  const proxyInput = ui<HTMLInputElement>("proxies");
  const modelInput = ui<HTMLInputElement>("model-file");
  const versionInput = ui<HTMLSelectElement>("model-version");
  const qualityInput = ui<HTMLSelectElement>("quality");
  const optimizationInput = ui<HTMLSelectElement>("optimization");

  let role: StudioRole = "audience";
  let mode: ViewMode = "follow";
  let pose = getStudioSpawn(plan);
  let facing = 0;
  let lastCollision: string | null = null;
  let aspect = 16 / 9;
  let model: StudioModel | undefined;
  let houseBake: Awaited<ReturnType<typeof prepareHouseBake>> | undefined;
  const query = new URLSearchParams(window.location.search);
  const requested = query.get("model");
  let version: ModelVersion = requested === "art" || requested === "art2" || requested === "opt" ? requested : "blockout";
  let source = models[version];
  let pendingVersion: ModelVersion = version;
  let selectedFile: File | undefined;
  let reloadToken = 0;
  let loadRevision = 0;
  let instanced = { batches: 0, sourceMeshes: 0 };
  let density: StudioDensity = 0;
  let crowd: ReturnType<typeof actor>[] = [];
  let optimizedCrowd: ReturnType<typeof createOptimizedCrowd> | undefined;
  let crowdPoses: readonly StudioPose[] = [];
  let minSpacing: number | null = null;
  let quality: StudioQuality = "high";
  let optimizationMode: OptimizationMode = "both";
  let useBakedLight = false;
  let useCrowdOptimization = false;
  const gpu = createStudioGpuTimer(renderer.getContext() as WebGL2RenderingContext, query.get("gpuTiming") === "1");
  renderer.info.autoReset = false;
  const extraViews = { "AR2-Lounge": "전면 소셜 라운지", "AR2-Bar": "바 카운터", "AR2-Terraces": "측면 관람석" };
  const diagnostics = query.get("diagnostics") === "1" ? createStudioDiagnostics(() => model ? {
    model: model.root, scene, renderer, actors: [player.root, ...crowd.map(({ root }) => root)],
    camera: (mode === "observer" ? model.cameras.get(viewInput.value) : undefined) ?? camera.live,
  } : undefined) : undefined;
  if (diagnostics) Object.defineProperty(window, "worldStudioDiagnostics", { value: diagnostics, configurable: true });

  function setInspectionOptions() {
    for (const option of [...viewInput.options]) if (option.value.startsWith("AR2-")) option.remove();
    for (const [id, label] of Object.entries(extraViews)) {
      if (model?.cameras.has(id)) viewInput.add(new Option(label, id));
    }
    if (!model?.cameras.has(viewInput.value)) viewInput.value = "REF-04";
  }

  function surfaceVisibility() {
    if (!model) return;
    for (const proxy of model.proxies) proxy.visible = proxyInput.checked;
    for (const part of model.cutaway) part.visible = mode !== "observer" || viewInput.value !== "REF-01";
  }

  function selectMode(next: ViewMode) {
    mode = next;
    modeInput.value = mode;
    camera.changeMode(mode);
    viewInput.hidden = mode !== "observer";
    ui("observer-label").hidden = viewInput.hidden;
    ui("view-label").textContent = viewLabels[mode];
    ui("controls").textContent = mode === "observer" ? "관람 구도를 선택하세요"
      : mode === "free" ? "WASD 이동 · Q/E 높이 · 드래그 회전 · 휠 화각"
        : "WASD 이동 · 드래그 시점 · 휠 거리";
    keys.clear();
    surfaceVisibility();
  }

  function reset() {
    pose = getStudioSpawn(plan);
    player.root.rotation.y = 0;
    facing = 0;
    lastCollision = null;
    placeActor(player.root, pose);
    camera.reset();
    selectMode("follow");
  }

  function replaceCrowd(count: StudioDensity) {
    diagnostics?.reset();
    for (const extra of crowd) extra.dispose();
    density = count;
    const arrangement = placeStudioCrowd(plan, count);
    minSpacing = arrangement.minSpacing;
    crowdPoses = arrangement.people;
    const members = crowdPoses.map((pose, i) => ({ pose, phase: ((i * 17) % 23) / 23, heading: (((i * 13) % 17) - 8) * 0.029 }));
    if (useCrowdOptimization) {
      if (!optimizedCrowd) {
        optimizedCrowd = createOptimizedCrowd(kit, (phase) => actor(kit, phase));
        actors.add(optimizedCrowd.root);
      }
      optimizedCrowd.replace(members);
      crowd = [];
    } else {
      optimizedCrowd?.replace([]);
      crowd = members.map(({ pose, phase, heading }) => {
        const character = actor(kit, phase);
        placeActor(character.root, pose);
        character.root.rotation.y = heading;
        actors.add(character.root);
        return character;
      });
    }
    ui("crowd-spacing").textContent = minSpacing === null ? "–" : `${minSpacing.toFixed(2)} m`;
  }

  function describeQuality() {
    const profile = studioQuality[quality];
    const lights = useBakedLight ? "고정광 베이크" : "고정광 실시간";
    const lod = useCrowdOptimization ? `관객 LOD ${profile.midHz}/${profile.farHz} Hz` : "관객 원본 스킨";
    ui("quality-details").textContent = `${Math.round(profile.resolution * 100)}% 해상도 · ${lights} · 실시간 그림자 꺼짐 · ${lod}`;
  }

  function applyOptimization() {
    const optimized = version === "opt" && Boolean(houseBake);
    const bake = optimized && (optimizationMode === "both" || optimizationMode === "bake");
    const lod = optimized && (optimizationMode === "both" || optimizationMode === "crowd");
    optimizationInput.disabled = !optimized;
    houseBake?.apply(bake);
    if (bake) {
      avatarScene.fog = scene.fog;
      avatarScene.environment = scene.environment;
      avatarScene.environmentIntensity = scene.environmentIntensity;
      avatarScene.add(actors);
    } else scene.add(actors);
    artLighting.setBeamScene(bake ? avatarScene : scene);
    useBakedLight = bake;
    if (useCrowdOptimization !== lod) {
      useCrowdOptimization = lod;
      replaceCrowd(density);
    }
    gpu.clear();
    describeQuality();
  }

  async function load(next: ModelVersion, file?: File) {
    const ticket = ++reloadToken;
    pendingVersion = next;
    const name = next === "local" ? (file?.name ?? "로컬 GLB") : models[next];
    setStatus("loading", `${name} 불러오는 중…`);
    try {
      if (next === "local" && !file) throw new Error("로컬 GLB를 선택하세요.");
      if (file && file.size > 32 * 1024 * 1024) throw new Error("32MB 이하의 GLB를 선택하세요.");
      const candidate = await readVenueModel(file ? await file.arrayBuffer() : await studioBuffer(`/assets/${name}`), plan);
      let candidateBake: typeof houseBake;
      try {
        if (next === "opt") candidateBake = await prepareHouseBake(candidate.root);
      } catch (error) {
        disposeAsset(candidate.root);
        throw error;
      }
      if (ticket !== reloadToken) {
        candidateBake?.dispose();
        disposeAsset(candidate.root);
        return;
      }
      let art = next === "art" || next === "art2" || next === "opt";
      if (next === "local") {
        candidate.root.traverse((object) => { if (object.userData.art_beam_length) art = true; });
      }
      diagnostics?.reset();
      artLighting.apply(candidate, art);
      hemisphere.intensity = art ? 0.43 : 1.45;
      key.intensity = art ? 0.28 : 1.15;
      violet.intensity = art ? 0 : 0.3;
      teal.intensity = art ? 0 : 0.3;
      houseBake?.dispose();
      if (model) disposeAsset(model.root);
      model = candidate;
      houseBake = candidateBake;
      instanced = next === "art2" || next === "opt" ? instanceInterior(candidate.root, candidateBake?.includes) : { batches: 0, sourceMeshes: 0 };
      source = name;
      version = next;
      versionInput.value = version;
      ui("studio-phase").textContent = version === "opt" ? "WORLD-OPT-01" : version === "art2" ? "WORLD-ART-02" : art ? "WORLD-ART-01" : "WORLD-02-A";
      loadRevision += 1;
      scene.add(model.root);
      applyOptimization();
      for (const preset of model.cameras.values()) setAspect(preset, aspect);
      setInspectionOptions();
      surfaceVisibility();
      setStatus("ready", `${name} · 준비 완료`);
    } catch (error) {
      if (ticket !== reloadToken) return;
      if (model) versionInput.value = version;
      const reason = error instanceof Error ? error.message : String(error);
      setStatus("error", model ? `${reason} 기존 모델에서 계속합니다.` : reason);
    }
  }

  ui("reset").addEventListener("click", reset);
  modeInput.addEventListener("change", () => selectMode(modeInput.value as ViewMode));
  viewInput.addEventListener("change", surfaceVisibility);
  roleInput.addEventListener("change", () => { role = roleInput.value as StudioRole; reset(); });
  densityInput.addEventListener("change", () => replaceCrowd(Number(densityInput.value) as StudioDensity));
  proxyInput.addEventListener("change", surfaceVisibility);
  versionInput.value = version;
  versionInput.addEventListener("change", () => {
    const option = versionInput.value;
    if (option === "art" || option === "art2" || option === "blockout" || option === "opt") void load(option);
  });
  qualityInput.value = quality;
  qualityInput.addEventListener("change", () => {
    quality = qualityInput.value as StudioQuality;
    const { resolution } = studioQuality[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * resolution);
    gpu.clear();
    describeQuality();
  });
  optimizationInput.value = optimizationMode;
  optimizationInput.addEventListener("change", () => {
    optimizationMode = optimizationInput.value as OptimizationMode;
    applyOptimization();
  });
  modelInput.addEventListener("change", () => {
    selectedFile = modelInput.files?.[0];
    if (selectedFile) void load("local", selectedFile);
  });
  ui("reload").addEventListener("click", () => { void load(pendingVersion, pendingVersion === "local" ? selectedFile : undefined); });
  ui("restore").addEventListener("click", () => {
    selectedFile = undefined;
    modelInput.value = "";
    void load("blockout");
  });

  function onKeyDown(event: KeyboardEvent) {
    if (!validKeys.has(event.key.toLowerCase()) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLElement && event.target.matches("input,select,button,textarea,[contenteditable]")) return;
    event.preventDefault();
    keys.add(event.key.toLowerCase());
  }
  function onKeyUp(event: KeyboardEvent) { keys.delete(event.key.toLowerCase()); }
  function clearKeys() { keys.clear(); }
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clearKeys);
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.button !== 2) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (canvas.hasPointerCapture(event.pointerId)) camera.rotate(event.movementX, event.movementY);
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  canvas.addEventListener("wheel", (event) => {
    if (mode === "observer") return;
    event.preventDefault();
    camera.zoom(event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1));
  }, { passive: false });
  surface.observeSize((width, height) => {
    aspect = width / height;
    setAspect(camera.live, aspect);
    if (model) for (const preset of model.cameras.values()) setAspect(preset, aspect);
  });

  let previous = performance.now();
  let lastHud = 0;
  let meanFrame = 16.7;
  let raf = 0;
  let disposed = false;
  const render = { frame: 0, calls: 0, triangles: 0, cpuMs: 0, cpuUpdateMs: 0, frameMs: 0, fps: 0, inViewCrowd: 0 };
  const projected = new Vector3();
  function readZone() {
    const containing = plan.zones.filter(({ bounds: [x0, y0, x1, y1] }) =>
      pose.x >= x0 && pose.x <= x1 && pose.y >= y0 && pose.y <= y1);
    return (containing.find(({ id }) => id !== "Lobby") ?? containing[0])?.label ?? "클럽 통로";
  }

  function draw(view: Camera) {
    renderer.info.reset();
    if (!useBakedLight) {
      gpu.run("main", render.frame, () => surface.render(view));
      return;
    }
    gpu.run("world", render.frame, () => surface.render(view));
    renderer.autoClear = false;
    try { gpu.run("avatars", render.frame, () => renderer.render(avatarScene, view)); }
    finally { renderer.autoClear = true; }
  }
  function tick(now: number) {
    const updateStart = performance.now();
    const frameMs = now - previous;
    const dt = Math.min(frameMs / 1000, 0.1);
    previous = now;
    const input = travel();
    const before = pose;
    if (mode === "follow" && model && (input.ahead || input.right)) {
      const next = moveStudioPlayer(plan, pose, camera.heading(input, playerSpeed * dt), role);
      pose = next.pose;
      lastCollision = next.hit;
    }
    const movedX = pose.x - before.x;
    const movedY = pose.y - before.y;
    const moving = Math.hypot(movedX, movedY) > 0.00001;
    if (moving) facing = -Math.atan2(movedX, movedY);
    const turning = Math.atan2(Math.sin(facing - player.root.rotation.y), Math.cos(facing - player.root.rotation.y));
    player.root.rotation.y += turning * (1 - Math.exp(-15 * dt));
    placeActor(player.root, pose);
    if (diagnostics?.animationEnabled() !== false) {
      player.tick(dt, moving);
      for (const extra of crowd) extra.tick(dt);
    }
    camera.tick(pose, input, dt);
    const preset = mode === "observer" ? model?.cameras.get(viewInput.value) : undefined;
    const view = preset ?? camera.live;
    if (useCrowdOptimization) optimizedCrowd?.update(view, dt, canvas.height, quality, diagnostics?.animationEnabled() !== false);
    gpu.poll();
    const start = performance.now();
    render.cpuUpdateMs = start - updateStart;
    draw(view);
    render.cpuMs = performance.now() - start;
    render.frameMs = frameMs;
    meanFrame += (frameMs - meanFrame) * 0.08;
    render.fps = 1000 / meanFrame;
    render.frame += 1;
    render.calls = renderer.info.render.calls;
    render.triangles = renderer.info.render.triangles;
    if (now - lastHud >= 240) {
      lastHud = now;
      render.inViewCrowd = crowdPoses.filter((at) => {
        projected.set(at.x, at.floor + 0.9, -at.y).project(view);
        return Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && Math.abs(projected.z) <= 1;
      }).length;
      ui("fps").textContent = render.fps.toFixed(1);
      ui("frame-time").textContent = `${meanFrame.toFixed(1)} ms`;
      ui("cpu-time").textContent = `${render.cpuMs.toFixed(1)} ms`;
      ui("draw-calls").textContent = String(render.calls);
      ui("triangles").textContent = render.triangles.toLocaleString("ko-KR");
      ui("zone").textContent = readZone();
    }
    raf = requestAnimationFrame(tick);
  }

  const snapshot = () => {
    const preset = mode === "observer" ? model?.cameras.get(viewInput.value) : undefined;
    const lod = useCrowdOptimization ? optimizedCrowd?.stats() : undefined;
    return {
      model: { ready: !!model, version, loadRevision, source, meshes: model?.meshes ?? 0, instanced, animations: [kit.idle.name, kit.walk.name] },
      role,
      mode,
      player: { position: [pose.x, pose.y, pose.floor], heading: player.root.rotation.y, animation: player.animation(), lastCollision, surface: pose.surface, zone: readZone() },
      camera: preset ? { ...camera.read(pose), position: studioPoint(preset.getWorldPosition(new Vector3())), selected: viewInput.value, lastCollision: null } : camera.read(pose),
      proxies: { visible: proxyInput.checked, count: model?.proxies.length ?? 0 },
      crowd: { requested: density, count: crowdPoses.length, animated: lod?.visible ?? crowd.length, minSpacing, inView: render.inViewCrowd, lod },
      optimization: { quality, mode: optimizationMode, baked: useBakedLight, crowd: useCrowdOptimization,
        resolution: studioQuality[quality].resolution, liveShadows: renderer.shadowMap.enabled, bake: houseBake?.info },
      gpu: gpu.read(),
      render: { ...render },
      environment: { drawingBuffer: [canvas.width, canvas.height], devicePixelRatio: renderer.getPixelRatio(), context: renderer.getContext().getParameter(renderer.getContext().VERSION) },
    };
  };
  Object.defineProperty(window, "worldStudioSnapshot", { value: snapshot, configurable: true });
  describeQuality();
  reset();
  raf = requestAnimationFrame(tick);
  void load(version);

  window.addEventListener("pagehide", (event) => {
    if (event.persisted || disposed) return;
    disposed = true;
    diagnostics?.reset();
    reloadToken += 1;
    cancelAnimationFrame(raf);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", clearKeys);
    for (const extra of crowd) extra.dispose();
    optimizedCrowd?.dispose();
    player.dispose();
    indicator.geometry.dispose();
    indicator.material.dispose();
    disposeAsset(kit.root);
    artLighting.dispose();
    houseBake?.dispose();
    if (model) disposeAsset(model.root);
    gpu.clear();
    surface.dispose();
  });
}

void openStudio().catch((error: unknown) => {
  setStatus("error", error instanceof Error ? error.message : String(error));
});
