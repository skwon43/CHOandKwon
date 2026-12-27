import {
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  Scene,
  ShaderChunk,
  type WebGLRenderer,
} from "three";
import { expect, test } from "vitest";
import { createWorldLightmapReview } from "../src/venue/world-lightmap-review";

test("the render review isolates diffuse irradiance and specular radiance", () => {
  const scene = new Scene();
  const geometry = new BoxGeometry();
  const surface = new MeshStandardMaterial();
  const mesh = new Mesh(geometry, surface);
  const renderer = { toneMapping: 0 } as WebGLRenderer;
  scene.add(mesh);
  const review = createWorldLightmapReview(scene, scene, renderer);

  try {
    const fragmentSource = (environment: "diffuse" | "specular" | "off") => {
      review.setComposite({ environment });
      const shader = {
        fragmentShader: "#include <lights_fragment_maps>",
      } as Parameters<MeshStandardMaterial["onBeforeCompile"]>[0];
      mesh.material.onBeforeCompile(shader, renderer);
      return shader.fragmentShader;
    };
    const diffuse = fragmentSource("diffuse");
    const specular = fragmentSource("specular");
    const off = fragmentSource("off");

    expect(ShaderChunk.lights_fragment_maps).toContain(
      "iblIrradiance += getIBLIrradiance",
    );
    expect(diffuse).toContain("iblIrradiance += getIBLIrradiance");
    expect(diffuse).not.toMatch(/\bradiance\s*\+=/);
    expect(specular).not.toContain("iblIrradiance += getIBLIrradiance");
    expect(specular).toMatch(/\bradiance\s*\+=/);
    expect(off).not.toMatch(
      /\b(?:iblIrradiance|radiance|retroIBLRadiance|clearcoatRadiance)\s*\+=/,
    );
  } finally {
    review.dispose();
    geometry.dispose();
    surface.dispose();
  }
});
