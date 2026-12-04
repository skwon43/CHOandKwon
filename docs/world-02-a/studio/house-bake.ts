import { Light, Mesh, MeshStandardMaterial, type Object3D, SRGBColorSpace, TextureLoader } from "three";

type HouseManifest = { atlas: string; atlasIntensity: number; receiverNodes: string[]; replacedLights: string[] };

export async function prepareHouseBake(root: Object3D) {
  const response = await fetch("/assets/house-bake.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`라이트맵 명세 요청 실패 (HTTP ${response.status})`);
  const data = await response.json() as HouseManifest;
  if (data.atlas !== "house-lightmap.png" || !Number.isFinite(data.atlasIntensity) || data.atlasIntensity <= 0
    || !Array.isArray(data.receiverNodes) || !data.receiverNodes.length
    || !Array.isArray(data.replacedLights) || !data.replacedLights.length) {
    throw new Error("라이트맵 명세가 올바르지 않습니다.");
  }
  const names = new Set(data.receiverNodes);
  const lightNames = new Set(data.replacedLights);
  const matched = new Set<string>();
  const receivers: Array<{ mesh: Mesh; originals: Mesh["material"] }> = [];
  const lightVisibility = new Map<Light, boolean>();
  root.traverse((object) => {
    const name = String(object.userData.name ?? object.name);
    if (object instanceof Light && lightNames.has(name)) lightVisibility.set(object, object.visible);
    if (!(object instanceof Mesh) || !object.geometry.getAttribute("uv1")) return;
    for (let ancestor: Object3D | null = object; ancestor && ancestor !== root; ancestor = ancestor.parent) {
      const receiver = String(ancestor.userData.name ?? ancestor.name);
      if (!names.has(receiver)) continue;
      matched.add(receiver);
      receivers.push({ mesh: object, originals: object.material });
      break;
    }
  });
  if (matched.size !== names.size || lightVisibility.size !== lightNames.size) {
    throw new Error(`라이트맵 연결 불일치 (${matched.size}/${names.size} 표면, ${lightVisibility.size}/${lightNames.size} 광원)`);
  }

  const atlas = await new TextureLoader().loadAsync(`/assets/${data.atlas}`);
  atlas.colorSpace = SRGBColorSpace;
  atlas.channel = 1;
  atlas.flipY = false;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  const mapped = new Set(receivers.map(({ mesh }) => mesh));

  for (const { originals } of receivers) {
    for (const material of Array.isArray(originals) ? originals : [originals]) {
      if (!(material instanceof MeshStandardMaterial) || materials.has(material)) continue;
      const baked = material.clone();
      baked.lightMap = atlas;
      baked.lightMapIntensity = data.atlasIntensity;
      materials.set(material, baked);
    }
  }

  return {
    includes(mesh: Mesh) { return mapped.has(mesh); },
    apply(on: boolean, houseLevel = 1) {
      for (const material of materials.values()) material.lightMapIntensity = data.atlasIntensity * houseLevel;
      for (const { mesh, originals } of receivers) {
        if (!on) mesh.material = originals;
        else if (Array.isArray(originals)) mesh.material = originals.map((item) => materials.get(item as MeshStandardMaterial) ?? item);
        else mesh.material = materials.get(originals as MeshStandardMaterial) ?? originals;
      }
      for (const [light, visible] of lightVisibility) light.visible = !on && visible;
    },
    info: { receivers: receivers.length, lightMapSize: [atlas.image.width as number, atlas.image.height as number], replacedLights: lightVisibility.size },
    dispose() {
      for (const { mesh, originals } of receivers) mesh.material = originals;
      for (const [light, visible] of lightVisibility) light.visible = visible;
      for (const material of materials.values()) material.dispose();
      atlas.dispose();
    },
  };
}
