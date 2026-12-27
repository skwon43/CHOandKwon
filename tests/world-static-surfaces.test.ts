import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { mergeWorldStaticSurfaces } from "../src/venue/world-static-surfaces";

function triangleGeometry() {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3),
  );
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
  );
  geometry.setAttribute("uv", new Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  geometry.setAttribute(
    "uv1",
    new Float32BufferAttribute([0.25, 0.5, 0.5, 0.5, 0.25, 0.75], 2),
  );
  geometry.setIndex([0, 1, 2]);
  return geometry;
}

function fixture(
  root: Group,
  name: string,
  material: MeshStandardMaterial,
  x: number,
  z = 1,
) {
  const parent = new Group();
  parent.userData.name = name;
  parent.position.set(x, 0, z);
  const mesh = new Mesh(triangleGeometry(), material);
  parent.add(mesh);
  root.add(parent);
  return { parent, mesh };
}

describe("static building surfaces", () => {
  it("batches the renewed lounge by side and bay while keeping its distinct atlas coordinates", () => {
    const root = new Group();
    const material = new MeshStandardMaterial({ lightMap: new Texture() });
    const first = fixture(root, "AR2 WestSofa1", material, -11, 4);
    const second = fixture(root, "AR2 WestSofa2", material, -11, 8);
    const opposite = fixture(root, "AR2 EastSofa1", material, 11, 4);
    const hero = fixture(root, "AR2 WestSofa3", material, -11, 2);
    const otherBay = fixture(root, "AR2 WestSofa4", material, -11, -3);
    const uv = [0.125, 0.125, 0.25, 0.125, 0.125, 0.25];
    second.mesh.geometry.setAttribute("uv1", new Float32BufferAttribute(uv, 2));

    expect(mergeWorldStaticSurfaces(root).batches).toBe(0);
    const result = mergeWorldStaticSurfaces(root, true);
    expect(result).toMatchObject({ batches: 1, sourceMeshes: 2 });
    const merged = root.children.at(-1)?.children[0] as Mesh;
    expect([...merged.geometry.getAttribute("uv1").array]).toEqual([
      ...first.mesh.geometry.getAttribute("uv1").array,
      ...uv,
    ]);
    expect([opposite, hero, otherBay].every(({ mesh }) => mesh.visible)).toBe(true);
    result.dispose();
  });

  it("merges neighboring opaque surfaces with both UV sets and keeps the original walk nodes", () => {
    const root = new Group();
    root.position.set(20, 2, -8);
    const originalMaterial = new MeshStandardMaterial({ lightMap: new Texture() });
    const first = fixture(root, "Walk_Left", originalMaterial, 1);
    const second = fixture(root, "Walk_Right", originalMaterial, 3);
    first.parent.userData.walk_surface_id = "Left";
    second.parent.userData.walk_surface_id = "Right";
    const localPosition = [...first.mesh.geometry.getAttribute("position").array];

    const result = mergeWorldStaticSurfaces(root);
    expect(result).toMatchObject({ batches: 1, sourceMeshes: 2 });
    expect(first.parent.visible).toBe(true);
    expect(first.parent.userData.walk_surface_id).toBe("Left");
    expect(second.parent.userData.walk_surface_id).toBe("Right");
    expect(first.mesh.visible).toBe(false);
    expect(second.mesh.visible).toBe(false);
    expect([...first.mesh.geometry.getAttribute("position").array]).toEqual(
      localPosition,
    );

    const merged = root.children.at(-1)?.children[0];
    expect(merged).toBeInstanceOf(Mesh);
    if (!(merged instanceof Mesh)) throw new Error("Expected a merged mesh");
    expect(merged.material).toBe(originalMaterial);
    expect([...merged.geometry.index.array]).toEqual([0, 1, 2, 3, 4, 5]);
    expect([...merged.geometry.getAttribute("position").array]).toEqual([
      1, 0, 1, 2, 0, 1, 1, 0, 2, 3, 0, 1, 4, 0, 1, 3, 0, 2,
    ]);
    for (const uv of ["uv", "uv1"]) {
      const originalUv = [...first.mesh.geometry.getAttribute(uv).array];
      expect([...merged.geometry.getAttribute(uv).array]).toEqual([
        ...originalUv,
        ...originalUv,
      ]);
    }
    expect(mergeWorldStaticSurfaces(root)).toMatchObject({
      batches: 0,
      sourceMeshes: 0,
    });
    let mergedDisposals = 0;
    let originalDisposals = 0;
    merged.geometry.addEventListener("dispose", () => {
      mergedDisposals += 1;
    });
    first.mesh.geometry.addEventListener("dispose", () => {
      originalDisposals += 1;
    });
    originalMaterial.addEventListener("dispose", () => {
      originalDisposals += 1;
    });
    result.dispose();
    result.dispose();
    expect(first.mesh.visible).toBe(true);
    expect(second.mesh.visible).toBe(true);
    expect(root.children).toEqual([first.parent, second.parent]);
    expect(mergedDisposals).toBe(1);
    expect(originalDisposals).toBe(0);
  });

  it("excludes incompatible geometry, states, proxy meshes and distant regions", () => {
    const root = new Group();
    const originalMaterial = new MeshStandardMaterial();
    fixture(root, "Solid_A", originalMaterial, 1);
    fixture(root, "Solid_B", originalMaterial, 3);
    const far = fixture(root, "Solid_Far", originalMaterial, 1, 14);
    const mirrored = fixture(root, "Solid_Mirror", originalMaterial, 2);
    mirrored.mesh.scale.x = -1;
    const restricted = fixture(root, "Solid_Restricted", originalMaterial, 2);
    restricted.mesh.geometry.setDrawRange(0, 3);
    const mixedUvs = fixture(root, "Solid_MixedUvs", originalMaterial, 2);
    mixedUvs.mesh.geometry.deleteAttribute("uv1");
    const explicitOrder = fixture(root, "Solid_Order", originalMaterial, 2);
    explicitOrder.parent.renderOrder = 2;
    const proxy = fixture(root, "Solid_Proxy", originalMaterial, 2);
    proxy.parent.userData.collision_id = "Protected";
    const morph = fixture(root, "Solid_Morph", originalMaterial, 2);
    morph.mesh.geometry.morphAttributes.position = [
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3),
    ];
    const translucentMaterial = new MeshStandardMaterial({ transparent: true });
    const transparent = [
      fixture(root, "Solid_TransparentA", translucentMaterial, 1),
      fixture(root, "Solid_TransparentB", translucentMaterial, 3),
    ];
    const otherKind = fixture(root, "Walk_KeepSeparate", originalMaterial, 2);
    const unrelated = fixture(root, "AR3 Booth", originalMaterial, 2);
    const distinctMaterial = fixture(root, "Solid_Other", originalMaterial.clone(), 2);

    expect(mergeWorldStaticSurfaces(root)).toMatchObject({
      batches: 1,
      sourceMeshes: 2,
    });
    for (const source of [
      far,
      mirrored,
      restricted,
      mixedUvs,
      explicitOrder,
      proxy,
      morph,
      ...transparent,
      otherKind,
      unrelated,
      distinctMaterial,
    ]) {
      expect(source.mesh.visible).toBe(true);
    }
  });
});
