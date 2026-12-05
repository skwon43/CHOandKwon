import {
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  type Scene,
  SpotLight,
  Vector3,
} from "three";
import { createArtLightShaft } from "../../docs/world-02-a/studio/art-light";
import type { StudioQuality } from "../../docs/world-02-a/studio/quality";
import { createWorldStageDisplay } from "./world-stage-display";
import type { readWorldStageCue } from "./world-stage-timeline";

const maxLights = 7;
const order = [1, 2, 3, 4, 5, 6, 7];
const budget = {
  low: { beams: 2, lights: 0, detail: 0, reflection: 0.11, motionIntervalMs: 1000 / 24 },
  balanced: { beams: 4, lights: 2, detail: 0.48, reflection: 0.17, motionIntervalMs: 1000 / 36 },
  high: { beams: 7, lights: 4, detail: 1, reflection: 0.28, motionIntervalMs: 0 },
} as const satisfies Record<StudioQuality, object>;
const presets = {
  STANDBY: { movement: 0.27, power: 0.45, haze: 0.48, display: 0.30 },
  LIVE: { movement: 1, power: 0.93, haze: 0.86, display: 0.63 },
  PEAK: { movement: 1.54, power: 1.22, haze: 1.39, display: 0.91 },
};
const colors = {
  violet: new Color("#9766f4"),
  lavender: new Color("#bc83ff"),
  teal: new Color("#43dcdf"),
  blue: new Color("#548dff"),
};
const up = new Vector3(0, 1, 0);
const one = new Vector3(1, 1, 1);
const defaultEffects = { beams: true, spotlights: true, display: true };
type StageEffects = typeof defaultEffects;

export function readStageEffectSelection(value: unknown): Partial<StageEffects> | null {
  if (typeof value === "boolean") return { beams: value, spotlights: value, display: value };
  if (!value || typeof value !== "object") return null;
  const options = value as Partial<StageEffects>;
  const result: Partial<StageEffects> = {};
  for (const key of ["beams", "spotlights", "display"] as const) {
    if (typeof options[key] === "boolean") result[key] = options[key];
  }
  return result;
}

export function createWorldStageLighting(root: Object3D, scene: Scene, effectsScene: Scene) {
  const group = new Group();
  group.name = "Sublevel stage effects";
  effectsScene.add(group);
  const display = createWorldStageDisplay();
  const displayMeshes: Array<{ mesh: Mesh; material: Mesh["material"] }> = [];
  const fixtures: Array<{
    light: SpotLight;
    shaft: ReturnType<typeof createArtLightShaft>;
    origin: Vector3;
    restAim: Vector3;
    targetSpace: Matrix4;
    opacity: number;
    length: number;
    intensity: number;
    rank: number;
    index: number;
  }> = [];
  root.updateWorldMatrix(true, true);
  root.traverse((object) => {
    if (object.userData.objectId === "stage.led.wall" && object instanceof Mesh) {
      displayMeshes.push({ mesh: object, material: object.material });
      object.material = display.material;
      return;
    }
    const { objectId, art_beam_length: length, art_beam_opacity: opacity } = object.userData;
    if (!(object instanceof SpotLight) || typeof objectId !== "string" || typeof length !== "number")
      return;
    const index = Number(objectId.match(/^stage\.light\.spot-(\d+)$/)?.[1]);
    const rank = order.indexOf(index);
    if (rank < 0) return;
    const origin = object.getWorldPosition(new Vector3());
    const axis = object.target.getWorldPosition(new Vector3()).sub(origin).normalize();
    const restAim = origin.clone().addScaledVector(axis, length);
    const targetSpace = new Matrix4();
    if (object.target.parent) targetSpace.copy(object.target.parent.matrixWorld).invert();
    const shaft = createArtLightShaft(object, length, 12);
    shaft.name = objectId;
    shaft.visible = false;
    group.add(shaft);
    fixtures.push({
      light: object,
      shaft,
      origin,
      restAim,
      targetSpace,
      opacity: typeof opacity === "number" ? opacity : 0.11,
      length,
      intensity: object.intensity,
      rank,
      index,
    });
  });

  const headBodies = new InstancedMesh(
    new CylinderGeometry(0.092, 0.12, 0.17, 12),
    new MeshStandardMaterial({ color: "#33323d", roughness: 0.56, metalness: 0.43 }),
    maxLights,
  );
  const headLenses = new InstancedMesh(
    new CylinderGeometry(0.078, 0.082, 0.013, 12),
    new MeshBasicMaterial({ color: 0xffffff }),
    maxLights,
  );
  for (const mesh of [headBodies, headLenses]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
  }
  const axis = new Vector3();
  const aim = new Vector3();
  const position = new Vector3();
  const rotation = new Quaternion();
  const matrix = new Matrix4();
  const current = { ...presets.STANDBY };
  const color = new Color();
  let initialized = false;
  let quality: StudioQuality | undefined;
  let effects = { ...defaultEffects };
  let lastFixtureUpdateMs = -Infinity;
  let beams = 0;
  let spotlights = 0;
  let lastCue: ReturnType<typeof readWorldStageCue> | undefined;
  let displayTransition: { pattern: number; time: number; elapsed: number } | undefined;
  let lastReduced = false;

  return {
    setEffects(next: Partial<StageEffects>) {
      effects = { ...effects, ...next };
      lastFixtureUpdateMs = -Infinity;
      for (const { mesh, material } of displayMeshes) {
        mesh.material = effects.display ? display.material : material;
      }
    },
    update(
      cue: ReturnType<typeof readWorldStageCue>,
      nowMs: number,
      dt: number,
      tier: StudioQuality,
      reduced: boolean,
    ) {
      const settings = budget[tier];
      if (tier !== quality) {
        quality = tier;
        scene.environmentIntensity = settings.reflection;
        effectsScene.environmentIntensity = settings.reflection;
        lastFixtureUpdateMs = -Infinity;
      }
      if (lastCue && (cue.preset === "STANDBY") !== (lastCue.preset === "STANDBY")) {
        displayTransition = {
          pattern: lastCue.patternIndex,
          time: lastCue.elapsedSeconds,
          elapsed: 0,
        };
      }
      lastCue = cue;
      if (lastReduced !== reduced) lastFixtureUpdateMs = -Infinity;
      lastReduced = reduced;
      const target = presets[cue.preset];
      const mix = initialized ? 1 - Math.exp(-1.55 * dt) : 1;
      initialized = true;
      current.movement += ((reduced ? 0 : target.movement) - current.movement) * mix;
      current.power += (target.power - current.power) * mix;
      current.haze += (target.haze - current.haze) * mix;
      current.display += (target.display - current.display) * mix;
      const time = cue.elapsedSeconds;
      const displayUniforms = display.uniforms;
      displayUniforms.time.value = reduced ? 0 : time;
      displayUniforms.detail.value = reduced ? 0 : settings.detail;
      displayUniforms.pattern.value = reduced ? 0 : cue.patternIndex;
      displayUniforms.previousTime.value = time;
      displayUniforms.previousPattern.value = cue.previousPatternIndex;
      displayUniforms.patternMix.value = reduced ? 1 : cue.patternMix;
      displayUniforms.level.value = reduced ? 0.24 : current.display;
      if (displayTransition) {
        displayTransition.elapsed += dt;
        if (displayTransition.elapsed >= 1.8 || reduced || !effects.display) {
          displayTransition = undefined;
        } else {
          const { pattern, time, elapsed } = displayTransition;
          const phase = elapsed / 1.8;
          displayUniforms.previousPattern.value = pattern;
          displayUniforms.previousTime.value = time + elapsed;
          displayUniforms.patternMix.value = phase * phase * (3 - 2 * phase);
        }
      }

      const motionInterval = reduced ? Infinity : settings.motionIntervalMs;
      if (
        lastFixtureUpdateMs !== -Infinity &&
        nowMs - lastFixtureUpdateMs < motionInterval
      ) return;
      // Maintain the target rate even when frames fall between its intervals.
      const overrun = nowMs - lastFixtureUpdateMs;
      lastFixtureUpdateMs =
        Number.isFinite(overrun) && motionInterval > 0 && motionInterval < Infinity
          ? nowMs - (overrun % motionInterval)
          : nowMs;
      beams = 0;
      spotlights = 0;
      for (const fixture of fixtures) {
        const { light, shaft, length, origin, rank, index } = fixture;
        const lightVisible = effects.spotlights && rank < settings.lights && (!reduced || rank < 2);
        const beamVisible = effects.beams && rank < settings.beams && !reduced;
        light.visible = lightVisible;
        shaft.visible = beamVisible;
        if (!lightVisible && !beamVisible) continue;
        const movement = reduced ? 0 : current.movement;
        const phase = time * (0.40 + (index % 3) * 0.036) + index * 1.51;
        aim.copy(fixture.restAim);
        aim.x += (Math.sin(phase) * 1.5 - Math.sign(origin.x) * 1.6) * movement;
        aim.z += Math.cos(phase * 0.83 + index) * 1.5 * movement;
        axis.copy(aim).sub(origin).normalize();
        rotation.setFromUnitVectors(up, axis.negate());
        axis.negate();
        const tint = 0.5 + 0.5 * Math.sin(time * 0.26 + index * 0.74);
        if (index % 2) color.copy(colors.violet).lerp(colors.lavender, reduced ? 0 : tint);
        else color.copy(colors.teal).lerp(colors.blue, reduced ? 0 : tint);
        const gain = reduced ? 0.53 : current.power * (0.91 + 0.09 * Math.sin(phase * 0.7));

        if (lightVisible) {
          light.target.position.copy(aim).applyMatrix4(fixture.targetSpace);
          light.color.copy(color);
          light.intensity = fixture.intensity * gain;
          spotlights += 1;
        }
        if (beamVisible) {
          shaft.position.copy(origin).addScaledVector(axis, length / 2);
          shaft.quaternion.copy(rotation);
          shaft.material.uniforms.color.value.copy(color).multiplyScalar(1.45);
          shaft.material.uniforms.opacity.value = fixture.opacity * current.haze;
          position.copy(origin).addScaledVector(axis, -0.057);
          matrix.compose(position, rotation, one);
          headBodies.setMatrixAt(beams, matrix);
          position.addScaledVector(axis, 0.10);
          matrix.compose(position, rotation, one);
          headLenses.setMatrixAt(beams, matrix);
          headLenses.setColorAt(beams, color);
          beams += 1;
        }
      }
      headBodies.count = headLenses.count = beams;
      if (beams) {
        headBodies.instanceMatrix.needsUpdate = true;
        headLenses.instanceMatrix.needsUpdate = true;
        if (headLenses.instanceColor) headLenses.instanceColor.needsUpdate = true;
      }
    },
    read() {
      return lastCue && {
        ...lastCue,
        quality,
        reduced: lastReduced,
        beams,
        spotlights,
        effects: { ...effects },
      };
    },
    dispose() {
      for (const { mesh, material } of displayMeshes) mesh.material = material;
      display.material.dispose();
      for (const { shaft } of fixtures) {
        shaft.geometry.dispose();
        shaft.material.dispose();
      }
      for (const mesh of [headBodies, headLenses]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
      group.removeFromParent();
    },
  };
}
