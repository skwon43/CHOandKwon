import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  Color,
  ConeGeometry,
  FogExp2,
  Group,
  Mesh,
  NoToneMapping,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SpotLight,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { StudioModel } from "./assets";

const shaftVertex = `
  uniform float beamLength;
  varying vec3 worldPoint;
  varying vec3 worldNormal;
  varying float heightFromLens;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    worldPoint = world.xyz;
    worldNormal = normalize(mat3(modelMatrix) * normal);
    heightFromLens = clamp(0.5 - position.y / beamLength, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const shaftFragment = `
  uniform vec3 color;
  uniform float opacity;
  varying vec3 worldPoint;
  varying vec3 worldNormal;
  varying float heightFromLens;
  void main() {
    float normalView = max(0.0, dot(normalize(worldNormal), normalize(cameraPosition - worldPoint)));
    float gain = smoothstep(0.0, 0.065, heightFromLens) * pow(1.0 - heightFromLens, 1.7);
    float edge = pow(normalView, 2.15);
    gl_FragColor = vec4(color, edge * gain * opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createArtLightShaft(light: SpotLight, length: number, segments = 24) {
  const geometry = new ConeGeometry(Math.tan(light.angle) * length, length, segments, 1, true);
  const material = new ShaderMaterial({
    uniforms: {
      color: { value: light.color.clone().multiplyScalar(1.45) },
      opacity: { value: light.userData.art_beam_opacity ?? 0.11 },
      beamLength: { value: length },
    },
    vertexShader: shaftVertex,
    fragmentShader: shaftFragment,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  return new Mesh(geometry, material);
}

export function createArtLighting(scene: Scene, renderer: WebGLRenderer) {
  const beams = new Group();
  beams.name = "Art light haze";
  let environment: WebGLRenderTarget | undefined;
  scene.add(beams);

  function clearBeams() {
    for (const item of [...beams.children]) {
      if (!(item instanceof Mesh)) continue;
      item.geometry.dispose();
      item.material.dispose();
      beams.remove(item);
    }
  }

  function setupEnvironment() {
    const filter = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    try {
      return filter.fromScene(room, 0.06, 0.1, 60, { size: 64 });
    } finally {
      room.dispose();
      filter.dispose();
    }
  }

  return {
    setBeamScene(target: Scene) { target.add(beams); },
    apply(model: StudioModel, art: boolean, generateShafts = true) {
      clearBeams();
      renderer.toneMapping = art ? ACESFilmicToneMapping : NoToneMapping;
      renderer.toneMappingExposure = art ? 1.05 : 1;
      scene.background = new Color(art ? "#0a0a13" : "#171d25");
      scene.fog = art ? new FogExp2("#111020", 0.017) : null;
      if (!art) {
        scene.environment = null;
        return;
      }
      environment ??= setupEnvironment();
      scene.environment = environment.texture;
      scene.environmentIntensity = 0.16;
      if (!generateShafts) return;
      model.root.updateMatrixWorld(true);
      const up = new Vector3(0, 1, 0);
      model.root.traverse((object) => {
        const length = object.userData.art_beam_length;
        if (!(object instanceof SpotLight) || typeof length !== "number" || length <= 0) return;
        const origin = object.getWorldPosition(new Vector3());
        const axis = object.target.getWorldPosition(new Vector3()).sub(origin).normalize();
        const beam = createArtLightShaft(object, length);
        beam.position.copy(origin).addScaledVector(axis, length / 2);
        beam.quaternion.setFromUnitVectors(up, axis.clone().negate());
        beams.add(beam);
      });
    },
    dispose() {
      clearBeams();
      beams.removeFromParent();
      scene.environment = null;
      environment?.dispose();
    },
  };
}
