import {
  Box3,
  DataTexture,
  Light,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  LoadingManager,
  type Material,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  type Object3D,
  SkinnedMesh,
  SRGBColorSpace,
  TextureLoader,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  type AvatarAsset,
  disposeAsset,
  readVenueModel,
  type WorldPlan,
} from "../../docs/world-02-a/studio/assets";
import { readVenueArtContracts } from "./preview-art-contracts";
import { WORLD_ART_03_MANIFEST, WORLD_BASE_MANIFEST } from "./world-art-release";
import { venueProbeZones } from "./world-zone-reflections";

type AssetReference = { url: string };
type ReleaseManifest = {
  schemaVersion: number;
  venue: {
    model: AssetReference;
    plan: AssetReference;
    lightmap: AssetReference;
    lightmapManifest: AssetReference;
    seatAnchors?: AssetReference;
    stageControls?: AssetReference;
  };
  avatar: {
    id: string;
    faceId: string;
    joints: number;
    runtimeYawCorrectionRadians: number;
    model: AssetReference;
  };
};
type LightmapManifest = {
  atlas: string;
  optimizedGlb: string;
  atlasIntensity: number;
  receiverNodes: string[];
  replacedLights: string[];
  hdrAtlas?: string;
  probes?: Record<(typeof venueProbeZones)[number], string>;
};

type LightmapFinish = Readonly<{
  irradiance: number;
  albedo: number;
}>;

const existingFinish: LightmapFinish = { irradiance: 1, albedo: 1 };
const loungeLeather: LightmapFinish = { irradiance: 2.45, albedo: 1 };
const loungeStone: LightmapFinish = { irradiance: 1.45, albedo: 1 };
const ceilingConcrete: LightmapFinish = { irradiance: 0.72, albedo: 0.81 };

function lightmapFinish(
  receiver: Object3D,
  material: MeshStandardMaterial,
  refinedLounge: boolean,
): LightmapFinish {
  if (!refinedLounge) return existingFinish;
  const name = receiver.userData.name ?? receiver.name;
  if (name === "Ceiling_Slab" || name === "Ceiling_Service_ribs") {
    return ceilingConcrete;
  }
  if (receiver.userData.wb1_refined_lightmap !== true) return existingFinish;
  // Keep the existing PBR base color, normal and roughness inputs. The local
  // pilot gains apply to baked diffuse irradiance, before the Lambert term.
  if (name === "AR2 WestSofa3" && material.name.includes("WB1 Leather")) {
    return loungeLeather;
  }
  if (name === "AR2 WestTable3" && material.name === "ART | WB1 Stone_Black") {
    return loungeStone;
  }
  return existingFinish;
}

function localAsset({ url }: AssetReference) {
  if (!/^\/world\/(?:art-03\/)?[A-Za-z0-9_-]+\.(glb|png|json|exr)$/.test(url)) {
    throw new Error("Invalid preview asset location.");
  }
  return url;
}

async function request(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok)
    throw new Error(`Preview asset request failed (${response.status}): ${url}`);
  return response;
}

async function readB03(
  buffer: ArrayBuffer,
  manifest: ReleaseManifest["avatar"],
): Promise<AvatarAsset> {
  if (
    manifest.id !== "B-03" ||
    manifest.faceId !== "B-03" ||
    manifest.joints !== 53 ||
    Math.abs(manifest.runtimeYawCorrectionRadians - Math.PI) > 1e-6
  ) {
    throw new Error("The preview avatar configuration is invalid.");
  }

  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:") || url.startsWith("data:")) return url;
    throw new Error("Preview avatar resources must be embedded.");
  });
  const gltf = await new GLTFLoader(manager).parseAsync(buffer, "");
  const expectedNodes = new Set([
    "B03_Face_Eyes",
    "B03_Face_Eyebrows",
    "B03_Face_Eyelashes",
    "B03_Skin_Visible",
  ]);
  let hasSkeleton = false;
  gltf.scene.traverse((object) => {
    expectedNodes.delete(String(object.userData.name ?? object.name));
    if (
      object instanceof SkinnedMesh &&
      object.skeleton.bones.length === manifest.joints
    )
      hasSkeleton = true;
  });
  const bounds = new Box3().setFromObject(gltf.scene, true);
  const idle = gltf.animations.find(({ name }) => name === "Idle");
  const walk = gltf.animations.find(({ name }) => name === "Walk");
  if (
    !hasSkeleton ||
    expectedNodes.size ||
    !idle ||
    !walk ||
    Math.abs(bounds.min.y) > 0.025 ||
    Math.abs(bounds.max.y - 1.75) > 0.025
  ) {
    disposeAsset(gltf.scene);
    throw new Error("The B-03 avatar failed the face, skin or movement check.");
  }
  gltf.scene.rotation.y = manifest.runtimeYawCorrectionRadians;
  gltf.scene.updateMatrixWorld(true);
  return { root: gltf.scene, idle, walk };
}

async function applyLightmap(
  root: Object3D,
  manifest: LightmapManifest,
  imageUrl: string,
  signal: AbortSignal,
) {
  if (
    imageUrl !== `/world/${manifest.atlas}` ||
    !Number.isFinite(manifest.atlasIntensity) ||
    manifest.atlasIntensity <= 0 ||
    !manifest.receiverNodes?.length ||
    !manifest.replacedLights?.length
  ) {
    throw new Error("Preview lightmap configuration does not match the venue.");
  }
  const receivers = new Set(manifest.receiverNodes);
  const lightsToHide = new Set(manifest.replacedLights);
  const matched = new Set<string>();
  const lights: Light[] = [];
  const meshes: { mesh: Mesh; receiver: Object3D }[] = [];
  const name = (object: Object3D) => String(object.userData.name ?? object.name);
  root.traverse((object) => {
    if (object instanceof Light && lightsToHide.has(name(object))) lights.push(object);
    if (!(object instanceof Mesh) || !object.geometry.getAttribute("uv1")) return;
    for (
      let parent: Object3D | null = object;
      parent && parent !== root;
      parent = parent.parent
    ) {
      const id = name(parent);
      if (!receivers.has(id)) continue;
      matched.add(id);
      meshes.push({ mesh: object, receiver: parent });
      break;
    }
  });
  if (matched.size !== receivers.size || lights.length !== lightsToHide.size) {
    throw new Error(
      "Preview lightmap receivers or lighting do not match the venue model.",
    );
  }
  const image = await (await request(imageUrl, signal)).blob();
  signal.throwIfAborted();
  const blobUrl = URL.createObjectURL(image);
  const atlas = await new TextureLoader()
    .loadAsync(blobUrl)
    .finally(() => URL.revokeObjectURL(blobUrl));
  if (signal.aborted) {
    atlas.dispose();
    signal.throwIfAborted();
  }
  atlas.colorSpace = SRGBColorSpace;
  atlas.channel = 1;
  atlas.flipY = false;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  const refinedLounge = meshes.some(
    ({ receiver }) => receiver.userData.wb1_refined_lightmap === true,
  );
  const materials = new Map<
    MeshStandardMaterial,
    Map<LightmapFinish, MeshStandardMaterial>
  >();
  function bakedMaterial(material: Material, receiver: Object3D): Material {
    if (!(material instanceof MeshStandardMaterial)) return material;
    const finish = lightmapFinish(receiver, material, refinedLounge);
    let variants = materials.get(material);
    if (!variants) {
      variants = new Map();
      materials.set(material, variants);
    }
    const existing = variants.get(finish);
    if (existing) return existing;
    const baked = material.clone();
    baked.lightMap = atlas;
    baked.lightMapIntensity = manifest.atlasIntensity * finish.irradiance;
    if (finish.albedo !== 1) baked.color.multiplyScalar(finish.albedo);
    variants.set(finish, baked);
    return baked;
  }
  const originals = meshes.map(({ mesh }) => ({ mesh, material: mesh.material }));
  for (const { mesh, receiver } of meshes) {
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((material) => bakedMaterial(material, receiver))
      : bakedMaterial(mesh.material, receiver);
  }
  for (const light of lights) light.visible = false;
  const size = [atlas.image.width as number, atlas.image.height as number];
  let hdr: DataTexture | undefined;
  let hdrLoading: Promise<DataTexture> | undefined;
  let requestedHdr = false;
  let displayingHdr = false;
  let sampling: "default" | "linear" | "nearest" = "default";
  let disposed = false;
  const probes = manifest.probes;
  if (probes) for (const zone of venueProbeZones) localAsset({ url: probes[zone] });

  async function loadHdr() {
    const url = localAsset({ url: `/world/${manifest.hdrAtlas}` });
    const [bytes, { EXRLoader }] = await Promise.all([
      request(url, signal).then((value) => value.arrayBuffer()),
      import("three/addons/loaders/EXRLoader.js"),
    ]);
    const { data, width, height, format, type } = new EXRLoader().parse(bytes);
    if (!data || width !== size[0] || height !== size[1])
      throw new Error("HDR atlas data does not match the LDR atlas.");
    signal.throwIfAborted();
    // EXRLoader emits bottom-up scanlines. The glTF UV1 charts use the same top-down orientation as PNG.
    const rowSize = data.length / height;
    const reversed = data.slice();
    for (let row = 0; row < height; row++) {
      reversed.set(
        data.subarray(row * rowSize, (row + 1) * rowSize),
        (height - row - 1) * rowSize,
      );
    }
    const texture = new DataTexture(reversed, width, height, format, type);
    texture.channel = 1;
    texture.colorSpace = LinearSRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    if (disposed || signal.aborted) {
      texture.dispose();
      throw new Error("Venue atlas request was interrupted.");
    }
    return texture;
  }

  return {
    receivers: meshes.length,
    size,
    replacedLights: lights.length,
    probes,
    readAtlasMode: () => (displayingHdr ? "HDR" : "LDR"),
    readSampling: () => sampling,
    setSampling(mode: typeof sampling) {
      if (mode === sampling || disposed) return false;
      sampling = mode;
      atlas.minFilter =
        mode === "default"
          ? LinearMipmapLinearFilter
          : mode === "linear"
            ? LinearFilter
            : NearestFilter;
      atlas.magFilter = mode === "nearest" ? NearestFilter : LinearFilter;
      atlas.anisotropy = mode === "default" ? 4 : 1;
      atlas.needsUpdate = true;
      return true;
    },
    async setHDRPreview(useHdr: boolean) {
      if (!manifest.hdrAtlas || disposed) return false;
      requestedHdr = useHdr;
      if (useHdr && !hdr) {
        hdrLoading ??= loadHdr().catch((error) => {
          hdrLoading = undefined;
          throw error;
        });
        hdr = await hdrLoading;
      }
      if (requestedHdr !== useHdr || disposed) return false;
      displayingHdr = useHdr;
      const changed = new Set<MeshStandardMaterial>();
      for (const variants of materials.values()) {
        for (const [finish, baked] of variants) {
          baked.lightMap = useHdr && hdr ? hdr : atlas;
          baked.lightMapIntensity =
            (useHdr ? Math.PI : manifest.atlasIntensity) * finish.irradiance;
          baked.needsUpdate = true;
          changed.add(baked);
        }
      }
      // Reflection zones can clone a baked material while keeping its atlas and UV1.
      root.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        for (const material of Array.isArray(object.material)
          ? object.material
          : [object.material]) {
          if (
            !(material instanceof MeshStandardMaterial) ||
            changed.has(material) ||
            material.lightMap !== (useHdr ? atlas : hdr)
          )
            continue;
          material.lightMap = useHdr && hdr ? hdr : atlas;
          material.lightMapIntensity *= useHdr
            ? Math.PI / manifest.atlasIntensity
            : manifest.atlasIntensity / Math.PI;
          material.needsUpdate = true;
          changed.add(material);
        }
      });
      return true;
    },
    dispose() {
      disposed = true;
      for (const { mesh, material } of originals) mesh.material = material;
      for (const variants of materials.values()) {
        for (const material of variants.values()) material.dispose();
      }
      atlas.dispose();
      hdr?.dispose();
    },
  };
}

async function requestVenueArtContracts(
  { seatAnchors, stageControls }: ReleaseManifest["venue"],
  signal: AbortSignal,
): Promise<readonly [unknown, unknown] | null> {
  if (!seatAnchors && !stageControls) return null;
  if (!seatAnchors || !stageControls)
    throw new Error("The venue requires matching seat and stage configurations.");
  return Promise.all([
    request(localAsset(seatAnchors), signal).then((value) => value.json()),
    request(localAsset(stageControls), signal).then((value) => value.json()),
  ]);
}

export async function loadWorldPreviewAssets(
  signal: AbortSignal,
  manifestUrl: string = WORLD_BASE_MANIFEST,
) {
  if (manifestUrl !== WORLD_BASE_MANIFEST && manifestUrl !== WORLD_ART_03_MANIFEST)
    throw new Error("Unsupported preview asset manifest location.");
  const manifest = (await (
    await request(manifestUrl, signal)
  ).json()) as ReleaseManifest;
  if (manifest.schemaVersion !== 1)
    throw new Error("Unsupported preview asset manifest.");
  if (
    manifestUrl === WORLD_ART_03_MANIFEST &&
    (!manifest.venue.seatAnchors || !manifest.venue.stageControls)
  ) {
    throw new Error("The ART-03 venue asset contracts are missing.");
  }
  const modelUrl = localAsset(manifest.venue.model);
  const planResponse = request(localAsset(manifest.venue.plan), signal);
  const venueResponse = request(modelUrl, signal);
  const avatarResponse = request(localAsset(manifest.avatar.model), signal);
  const lightingResponse = request(localAsset(manifest.venue.lightmapManifest), signal);

  const [venue, avatar, lighting, art] = await Promise.allSettled([
    Promise.all([
      planResponse.then((value) => value.json() as Promise<WorldPlan>),
      venueResponse.then((value) => value.arrayBuffer()),
    ]).then(async ([plan, buffer]) => ({
      plan,
      model: await readVenueModel(buffer, plan),
    })),
    avatarResponse
      .then((value) => value.arrayBuffer())
      .then((buffer) => readB03(buffer, manifest.avatar)),
    lightingResponse.then((value) => value.json() as Promise<LightmapManifest>),
    requestVenueArtContracts(manifest.venue, signal),
  ]);
  if (
    venue.status !== "fulfilled" ||
    avatar.status !== "fulfilled" ||
    lighting.status !== "fulfilled" ||
    art.status !== "fulfilled" ||
    signal.aborted
  ) {
    if (venue.status === "fulfilled") disposeAsset(venue.value.model.root);
    if (avatar.status === "fulfilled") disposeAsset(avatar.value.root);
    if (venue.status === "rejected") throw venue.reason;
    if (avatar.status === "rejected") throw avatar.reason;
    if (lighting.status === "rejected") throw lighting.reason;
    if (art.status === "rejected") throw art.reason;
    throw signal.reason;
  }
  try {
    if (modelUrl !== `/world/${lighting.value.optimizedGlb}`)
      throw new Error("The venue lightmap belongs to another model.");
    const artContracts = art.value
      ? readVenueArtContracts(venue.value.plan, venue.value.model.root, art.value)
      : null;
    const lightmap = await applyLightmap(
      venue.value.model.root,
      lighting.value,
      localAsset(manifest.venue.lightmap),
      signal,
    );
    return { ...venue.value, avatar: avatar.value, lightmap, artContracts };
  } catch (error) {
    disposeAsset(venue.value.model.root);
    disposeAsset(avatar.value.root);
    throw error;
  }
}
