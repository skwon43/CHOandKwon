import {
  AdditiveBlending,
  Box3,
  Mesh,
  type Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import type { StudioPlan } from "./studio-motion";
import { createClubLook } from "./world-club";
import type { WorldStagePreset } from "./world-stage-timeline";

const vertex = `
varying vec3 floorPoint;
void main() {
  floorPoint = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(floorPoint, 1.0);
}
`;

const fragment = `
varying vec3 floorPoint;
uniform vec3 panelCenter;
uniform vec3 panelSize;
uniform float elapsed;
uniform float brightness;
uniform vec3 baseColor;
uniform vec3 accentColor;

void main() {
  vec3 toViewer = cameraPosition - floorPoint;
  vec3 reflected = vec3(-toViewer.x, toViewer.y, -toViewer.z);
  if (abs(reflected.z) < 0.002) discard;
  float distanceToPanel = (panelCenter.z - floorPoint.z) / reflected.z;
  if (distanceToPanel <= 0.0) discard;
  vec2 source = floorPoint.xy + reflected.xy * distanceToPanel - panelCenter.xy;
  vec2 uv = source / panelSize.xy;
  vec2 ripple = vec2(sin(floorPoint.x * 12.8 + floorPoint.z * 7.6),
                     cos(floorPoint.x * 9.1 - floorPoint.z * 14.3));
  uv += ripple * 0.025;
  float betweenPanels = 1.0 - smoothstep(0.40, 0.67, abs(uv.x));
  float verticalMask = 1.0 - smoothstep(0.18, 0.78, abs(uv.y));
  float plasma = 0.63 + 0.37 * sin(uv.x * 12.0 - uv.y * 4.3 + elapsed * 0.37);
  float barDistance = (abs(uv.x) - 0.63) * 8.0;
  float bars = exp(-barDistance * barDistance) * verticalMask;
  float angle = clamp(abs(toViewer.y) / max(0.01, length(toViewer)), 0.0, 1.0);
  float grazing = 0.21 + 0.79 * pow(1.0 - angle, 3.0);
  float surfaceVariance = 0.76 + 0.12 * ripple.x + 0.12 * sin(floorPoint.x * 2.1 + floorPoint.z * 1.6);
  vec3 spectrum = mix(baseColor, accentColor, smoothstep(-0.42, 0.43, uv.x + 0.09 * plasma));
  float alpha = (betweenPanels * verticalMask * plasma + bars * 0.56) * grazing * brightness * surfaceVariance;
  gl_FragColor = vec4(spectrum, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const gains = { STANDBY: 0.16, LIVE: 0.41, PEAK: 0.5 } satisfies Record<
  WorldStagePreset,
  number
>;

export function createWorldStageReflection(
  root: Object3D,
  plan: StudioPlan,
  look = createClubLook(),
) {
  const hall = plan.walk_surfaces.find((surface) => surface.id === "Main");
  const panel = new Box3();
  root.traverse((part) => {
    if (part.userData.objectId === "stage.led.wall")
      panel.union(new Box3().setFromObject(part));
  });
  if (!hall || panel.isEmpty()) return;

  const [minX, minY, maxX, maxY] = hall.bounds;
  const halfWidth = Math.min(6.82, (maxX - minX) / 2 - 0.1);
  const front = Math.min(7.35, maxY - 0.1);
  const rear = Math.max(-10.45, minY + 0.1);
  if (halfWidth <= 0 || front <= rear) return;
  const geometry = new PlaneGeometry(2 * halfWidth, front - rear).rotateX(-Math.PI / 2);
  const uniforms = {
    panelCenter: { value: panel.getCenter(new Vector3()) },
    panelSize: { value: panel.getSize(new Vector3()) },
    elapsed: { value: 0 },
    brightness: { value: 0 },
    baseColor: { value: look.base },
    accentColor: { value: look.accent },
  };
  if (uniforms.panelSize.value.x <= 0 || uniforms.panelSize.value.y <= 0) {
    geometry.dispose();
    return;
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "Stage LED floor reflection";
  mesh.position.set((minX + maxX) / 2, hall.z0 + 0.012, -(front + rear) / 2);
  mesh.visible = false;
  return {
    mesh,
    update(
      preset: WorldStagePreset,
      time: number,
      dt: number,
      enabled: boolean,
      reduced: boolean,
      energy = 0,
      rig = 1,
    ) {
      mesh.visible = enabled;
      if (!enabled) return;
      uniforms.elapsed.value = reduced ? 0 : time;
      const target = rig * gains[preset] * (reduced ? 0.35 : 1 + energy * 0.58);
      uniforms.brightness.value +=
        (target - uniforms.brightness.value) * (1 - Math.exp(-4 * dt));
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
