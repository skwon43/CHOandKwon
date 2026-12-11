import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const stageBeamAperture = 0.066;

const shaftVertex = `
attribute float beamOpacity;
varying vec3 worldPoint;
varying vec3 worldNormal;
varying vec3 beamColor;
varying float axial;
varying float opacity;

void main() {
  axial = clamp(0.5 - position.y, 0.0, 1.0);
  opacity = beamOpacity;
  beamColor = instanceColor;
  mat3 instanceBasis = mat3(instanceMatrix);
  vec3 squaredScale = vec3(
    dot(instanceBasis[0], instanceBasis[0]),
    dot(instanceBasis[1], instanceBasis[1]),
    dot(instanceBasis[2], instanceBasis[2])
  );
  // Keep the entrance at the glass aperture even as the far radius changes.
  float aperture = ${stageBeamAperture} * inversesqrt(squaredScale.x);
  float radius = mix(aperture, 1.0, axial);
  vec3 tapered = vec3(position.x * radius, position.y, position.z * radius);
  vec3 taperedNormal = vec3(normal.x, 1.0 - aperture, normal.z);
  vec4 world = modelMatrix * instanceMatrix * vec4(tapered, 1.0);
  worldPoint = world.xyz;
  worldNormal = normalize(mat3(modelMatrix) * instanceBasis * (taperedNormal / squaredScale));
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const shaftFragment = `
uniform float edgeGlow;
varying vec3 worldPoint;
varying vec3 worldNormal;
varying vec3 beamColor;
varying float axial;
varying float opacity;

void main() {
  vec3 toEye = cameraPosition - worldPoint;
  float eyeDistance = length(toEye);
  float face = max(0.0, dot(normalize(worldNormal), toEye / max(eyeDistance, 0.0001)));
  float core = face * face * face;
  float launch = mix(0.67, 1.0, smoothstep(0.0, 0.09, axial));
  float lengthFalloff = launch * (1.0 - smoothstep(0.76, 1.0, axial)) * (1.0 - 0.34 * axial);
  float shoulder = edgeGlow * face * (1.0 - core);
  float launchCore = 0.13 * core * (1.0 - smoothstep(0.05, 0.26, axial));
  float falloff = min(1.0, lengthFalloff * (core * 0.86 + face * 0.14 + shoulder + launchCore));
  float nearFade = smoothstep(0.12, 0.62, eyeDistance);
  gl_FragColor = vec4(mix(beamColor, vec3(0.72, 0.82, 1.0), 0.08 * core), opacity * falloff * nearFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // With premultiplied source-over, every layer remains between its color and
  // the existing destination. Crossing shafts cannot accumulate to white.
  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.93));
  #include <premultiplied_alpha_fragment>
}
`;

const poolVertex = `
varying vec2 poolPoint;
varying vec3 poolColor;
void main() {
  poolPoint = position.xz;
  poolColor = instanceColor;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const poolFragment = `
uniform float level;
varying vec2 poolPoint;
varying vec3 poolColor;
void main() {
  float distance = dot(poolPoint, poolPoint);
  float soft = 1.0 - smoothstep(0.06, 0.98, distance);
  float mottled = 0.82 + 0.18 * sin(poolPoint.x * 13.0 + poolPoint.y * 4.0)
    * sin(poolPoint.y * 17.0 - poolPoint.x * 3.0);
  gl_FragColor = vec4(poolColor, level * soft * soft * mottled);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function rotatingBody() {
  const parts = [
    new CylinderGeometry(0.099, 0.116, 0.166, 14).translate(0, 0.106, 0),
    new CylinderGeometry(0.122, 0.122, 0.028, 14, 1, true).translate(0, 0.027, 0),
    new CylinderGeometry(0.108, 0.108, 0.014, 14, 1, true).translate(0, 0.006, 0),
    new CylinderGeometry(0.081, 0.097, 0.053, 12).translate(0, 0.204, 0),
  ];
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error("Incompatible stage fixture geometry.");
  return geometry;
}

function makeFloorBase() {
  const parts = [
    new BoxGeometry(0.39, 0.075, 0.32).translate(0, 0.044, 0),
    new BoxGeometry(0.31, 0.045, 0.275).translate(0, 0.101, 0),
    new BoxGeometry(0.075, 0.188, 0.16).translate(-0.151, 0.184, 0),
    new BoxGeometry(0.075, 0.188, 0.16).translate(0.151, 0.184, 0),
  ];
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error("Incompatible stage fixture base geometry.");
  return geometry;
}

export function createWorldStageEffects(fixtures: number, floorFixtures: number) {
  const shaftGeometry = new CylinderGeometry(1, 1, 1, 20, 1, true);
  const opacity = new InstancedBufferAttribute(new Float32Array(fixtures), 1).setUsage(
    DynamicDrawUsage,
  );
  shaftGeometry.setAttribute("beamOpacity", opacity);
  const shafts = new InstancedMesh(
    shaftGeometry,
    new ShaderMaterial({
      uniforms: { edgeGlow: { value: 0 } },
      vertexShader: shaftVertex,
      fragmentShader: shaftFragment,
      blending: NormalBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      name: "Instanced volumetric stage shafts",
    }),
    fixtures,
  );
  shafts.renderOrder = 2;
  const pools = new InstancedMesh(
    new PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      uniforms: { level: { value: 0.2 } },
      vertexShader: poolVertex,
      fragmentShader: poolFragment,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      name: "Stage light pools",
    }),
    fixtures,
  );
  pools.renderOrder = 1;
  const fixtureMetal = new MeshStandardMaterial({
    color: "#34363f",
    roughness: 0.5,
    metalness: 0.44,
  });
  const housings = new InstancedMesh(rotatingBody(), fixtureMetal, fixtures);
  const lenses = new InstancedMesh(
    new CircleGeometry(0.086, 16).rotateX(Math.PI / 2),
    new MeshBasicMaterial({ color: 0xffffff }),
    fixtures,
  );
  const floorBases = new InstancedMesh(makeFloorBase(), fixtureMetal, floorFixtures);
  for (const mesh of [shafts, pools, lenses]) {
    mesh.instanceColor = new InstancedBufferAttribute(
      new Float32Array(fixtures * 3),
      3,
    ).setUsage(DynamicDrawUsage);
  }
  const meshes = [shafts, pools, housings, lenses, floorBases] as const;
  for (const mesh of meshes) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
  }
  return {
    shafts,
    opacity,
    pools,
    housings,
    lenses,
    floorBases,
    meshes,
    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      fixtureMetal.dispose();
      shafts.material.dispose();
      pools.material.dispose();
      lenses.material.dispose();
    },
  };
}
