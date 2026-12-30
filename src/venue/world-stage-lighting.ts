import {
  Color,
  Group,
  type Intersection,
  Matrix4,
  Mesh,
  type Object3D,
  Quaternion,
  Raycaster,
  type Scene,
  SpotLight,
  Vector3,
} from "three";
import type { StudioQuality } from "../../docs/world-02-a/studio/quality";
import type { Arrangement } from "./world-arrangement";
import { createClubLook } from "./world-club";
import { createDeckLights } from "./world-deck-lights";
import { type MusicLevels, quietStage } from "./world-music";
import { houseCue } from "./world-night";
import { createOptics } from "./world-optics";
import { type ShowDesk, soloLevel } from "./world-show";
import { stageCredit } from "./world-stage-bill";
import { createWorldStageBar, createWorldStageDisplay } from "./world-stage-display";
import { createWorldStageEffects, stageBeamAperture } from "./world-stage-effects";
import { stageLasers } from "./world-stage-lasers";
import type { readWorldStageCue } from "./world-stage-timeline";

const order = [1, 2, 3, 4, 8, 9, 5, 6, 7, 10, 11];
const beamsToHall = new Set([1, 2, 3, 6, 7]);
const overheadAims = [
  [0.34, 0.011, -2.51],
  [-4.03, 0.011, -1.1],
  [1.23, 0.011, -2.35],
  [-1.35, 0.761, -7.99],
  [0.15, 0.761, -9.06],
  [1.9, 0.011, 4.45],
  [-1.66, 0.011, 3.8],
] as const;
const floorLights = [
  { index: 8, x: -3.65, to: [-1.03, 4.28, -10.82], violet: false },
  { index: 9, x: 3.65, to: [1.03, 4.28, -10.82], violet: true },
  { index: 10, x: -4.58, to: [-3.38, 4.45, -10.91], violet: true },
  { index: 11, x: 4.58, to: [3.38, 4.45, -10.91], violet: false },
] as const;
// Projected pools retain moving floor color without adding a spot to every room material.
const budget = {
  low: {
    beams: 2,
    lights: 0,
    pools: 1,
    glow: 0,
    detail: 0.22,
    reflection: 0.11,
    motionIntervalMs: 1000 / 24,
  },
  balanced: {
    beams: 6,
    lights: 0,
    pools: 3,
    glow: 0,
    detail: 0.55,
    reflection: 0.17,
    motionIntervalMs: 1000 / 30,
  },
  high: {
    beams: 11,
    lights: 2,
    pools: 5,
    glow: 0.24,
    detail: 1,
    reflection: 0.28,
    motionIntervalMs: 1000 / 45,
  },
} as const satisfies Record<StudioQuality, object>;
const presets = {
  STANDBY: { movement: 0.22, power: 0.32, haze: 2.15, display: 0.44 },
  LIVE: { movement: 0.85, power: 0.78, haze: 4.35, display: 0.87 },
  PEAK: { movement: 1.17, power: 1, haze: 5.7, display: 1.12 },
};
const colors = {
  off: new Color("#282b3e"),
  lensCore: new Color(0xffffff),
};
const up = new Vector3(0, 1, 0);
const one = new Vector3(1, 1, 1);
const stageDeckHeight = 0.75;
const beamSurfaceClearance = 0.018;
const physicalSpotHalfAngle = 0.145;
const maximumShaftOpacity = 0.48;
const defaultEffects = { beams: true, spotlights: true, display: true };
type StageEffects = typeof defaultEffects;

export function readStageEffectSelection(value: unknown): Partial<StageEffects> | null {
  if (typeof value === "boolean")
    return { beams: value, spotlights: value, display: value };
  if (!value || typeof value !== "object") return null;
  const options = value as Partial<StageEffects>;
  const result: Partial<StageEffects> = {};
  for (const key of ["beams", "spotlights", "display"] as const) {
    if (typeof options[key] === "boolean") result[key] = options[key];
  }
  return result;
}

export function createWorldStageLighting(
  root: Object3D,
  scene: Scene,
  effectsScene: Scene,
) {
  const group = new Group();
  group.name = "Sublevel stage effects";
  effectsScene.add(group);
  const look = createClubLook();
  const display = createWorldStageDisplay(look);
  const bars = {
    L: createWorldStageBar(display, -1),
    R: createWorldStageBar(display, 1),
  };
  const displayMeshes: Array<{
    mesh: Mesh;
    material: Mesh["material"];
    animated: typeof display.material;
  }> = [];
  const fixtures: Array<{
    source?: {
      light: SpotLight;
      intensity: number;
      angle: number;
      targetSpace: Matrix4;
    };
    origin: Vector3;
    restAim: Vector3;
    opacity: number;
    rank: number;
    index: number;
    violet: boolean;
  }> = [];
  const opaqueStructure: Mesh[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse((object) => {
    if (object instanceof Mesh) {
      const side: unknown = object.userData.stage_led_bar;
      const animated =
        object.userData.objectId === "stage.led.wall"
          ? display.material
          : side === "L" || side === "R"
            ? bars[side]
            : undefined;
      if (animated) {
        displayMeshes.push({ mesh: object, material: object.material, animated });
        object.material = animated;
      }
      // The static surface batches keep their source meshes. These authored
      // silhouettes also provide the centerline stop without tracing the crowd.
      if (
        !Array.isArray(object.material) &&
        !object.material.transparent &&
        !object.userData.collision_id
      ) {
        for (
          let part: Object3D | null = object;
          part && part !== root;
          part = part.parent
        ) {
          const name = String(part.userData.name ?? part.name);
          if (!/^(Walk|Solid|Ceiling)_/.test(name)) continue;
          opaqueStructure.push(object);
          break;
        }
      }
    }
    const { objectId, art_beam_opacity: opacity } = object.userData;
    if (!(object instanceof SpotLight) || typeof objectId !== "string") return;
    const index = Number(objectId.match(/^stage\.light\.spot-(\d+)$/)?.[1]);
    const rank = order.indexOf(index);
    const aim = overheadAims[index - 1];
    if (!aim || rank < 0) return;
    const targetSpace = new Matrix4();
    if (object.target.parent)
      targetSpace.copy(object.target.parent.matrixWorld).invert();
    fixtures.push({
      source: {
        light: object,
        intensity: object.intensity,
        angle: object.angle,
        targetSpace,
      },
      origin: object.getWorldPosition(new Vector3()),
      restAim: new Vector3(...aim),
      opacity: typeof opacity === "number" ? opacity : 0.11,
      rank,
      index,
      violet: index % 2 === 1,
    });
  });

  for (const { index, x, to, violet } of floorLights) {
    fixtures.push({
      origin: new Vector3(x, 1.075, -8.04),
      restAim: new Vector3(...to),
      opacity: 0.104,
      rank: order.indexOf(index),
      index,
      violet,
    });
  }
  fixtures.sort((first, second) => first.rank - second.rank);
  const hardware = createWorldStageEffects(fixtures.length, floorLights.length);
  const { shafts, pools, lenses, housings, floorBases, opacity } = hardware;
  const lasers = stageLasers(display);
  const footlights = createDeckLights(display);
  group.add(footlights);
  const opticalTint = new Color();
  const optics = createOptics(fixtures.length);
  group.add(...hardware.meshes, lasers, optics.glow);
  let passage = "Standby",
    drive = 1,
    feedback = 0,
    lastScene = "Auto";
  let showLaser = true;
  const axis = new Vector3();
  const aim = new Vector3();
  const position = new Vector3();
  const scale = new Vector3();
  const rotation = new Quaternion();
  const spin = new Quaternion();
  const matrix = new Matrix4();
  const surfaceNormal = new Vector3();
  const ray = new Raycaster();
  const hits: Intersection[] = [];
  ray.near = 0.055;
  const current = { ...presets.STANDBY };
  const color = new Color();
  let initialized = false;
  let quality: StudioQuality | undefined;
  let roomEnvironmentScale = 0.8;
  let effects = { ...defaultEffects };
  let floorPoolsPreview: boolean | undefined;
  let lastFixtureUpdateMs = -Infinity;
  let beams = 0;
  let spotlights = 0;
  let poolCount = 0;
  let lastCue: ReturnType<typeof readWorldStageCue> | undefined;
  let displayTransition: { pattern: number; time: number; elapsed: number } | undefined;
  let lastReduced = false;
  let intro = houseCue(0, false, false);

  return {
    look,
    setImage: display.setImage,
    bill: display.bill,
    get house() {
      return intro;
    },
    get focusEnabled() {
      return effects.spotlights;
    },
    setFloorPoolsPreview(enabled: boolean | undefined) {
      floorPoolsPreview = enabled;
      lastFixtureUpdateMs = -Infinity;
    },
    setRoomEnvironmentScale(scale: number) {
      roomEnvironmentScale = scale;
      if (quality)
        scene.environmentIntensity = budget[quality].reflection * 0.8 * scale;
    },
    setEffects(next: Partial<StageEffects>) {
      effects = { ...effects, ...next };
      lastFixtureUpdateMs = -Infinity;
      for (const { mesh, material, animated } of displayMeshes) {
        mesh.material = effects.display ? animated : material;
      }
    },
    update(
      cue: ReturnType<typeof readWorldStageCue>,
      nowMs: number,
      dt: number,
      tier: StudioQuality,
      reduced: boolean,
      levels: MusicLevels = quietStage,
      phrase?: Arrangement,
      desk?: ShowDesk,
      serverNow = 0,
      cheer = 0,
      duration = 0,
      dynamics?: import("./world-dynamics").ShowDynamics,
      artistFocus = 0,
    ) {
      const settings = budget[tier];
      intro = houseCue(cue.elapsedSeconds, cue.preset !== "STANDBY", reduced);
      const credit = stageCredit(
        cue.elapsedSeconds,
        duration,
        cue.preset !== "STANDBY",
        reduced,
      );
      intro.rig *= 1 - 0.64 * credit.close;
      intro.key += 0.34 * credit.close;
      passage = phrase?.part ?? "Standby";
      feedback = reduced ? 0 : cheer;
      const heat = reduced ? 0 : (dynamics?.heat ?? 0);
      const burst = reduced ? 0 : (dynamics?.burst ?? 0);
      const dip = reduced ? 0 : (dynamics?.dip ?? 0);
      const targetDrive = reduced
        ? 1
        : (phrase?.drive ?? 1) + feedback * 0.24 + heat * 0.17 + burst * 0.21;
      drive += (targetDrive - drive) * (1 - Math.exp(-dt * 4));
      const solo = !reduced && desk?.solo ? soloLevel(serverNow - desk.solo.at) : 0;
      intro.rig *= 1 - 0.93 * solo;
      if (desk?.solo?.kind === "Blackout") {
        intro.blackout = Math.max(intro.blackout, solo);
        intro.key *= 1 - solo;
      } else intro.key += solo;
      const swell = reduced ? 0 : (phrase?.swell ?? 0);
      const drop = reduced ? 0 : (phrase?.hit ?? 0);
      if (!reduced && !solo && cue.preset !== "STANDBY") {
        intro.rig *= 1 - 0.22 * artistFocus;
        intro.key += 0.38 * artistFocus;
        intro.rig *= (1 - dip * 0.82) * (1 + burst * 0.22);
        intro.rig *= passage === "Break" ? 0.46 : 1 - 0.39 * swell;
        intro.key += passage === "Break" ? 0.34 : 0.17 * swell;
      }
      const sceneName = desk?.scene ?? "Auto";
      if (lastScene !== sceneName) {
        look.select(sceneName);
        lastScene = sceneName;
        lastFixtureUpdateMs = -Infinity;
      }
      showLaser =
        (desk?.lasers ?? true) && passage !== "Break" && swell < 0.78 && dip < 0.35;
      if (tier !== quality) {
        quality = tier;
        scene.environmentIntensity = settings.reflection * 0.8 * roomEnvironmentScale;
        effectsScene.environmentIntensity = settings.reflection;
        shafts.material.uniforms.edgeGlow.value = settings.glow;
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
      look.update(cue.preset === "STANDBY" ? 0 : time, reduced);
      const displayUniforms = display.uniforms;
      displayUniforms.showSleeve.value =
        desk?.cover && displayUniforms.sleeve.value ? 1 : 0;
      displayUniforms.lettering.value = displayUniforms.bill.value ? credit.amount : 0;
      displayUniforms.squeeze.value = dip;
      displayUniforms.response.value = Math.max(feedback, burst, heat * 0.34);
      const glitchAge = desk?.glitchAt ? (serverNow - desk.glitchAt) / 1000 : -1;
      displayUniforms.tear.value =
        reduced || glitchAge < 0 ? 0 : Math.max(0, 1 - glitchAge / 1.65);
      const { bass, body, air, pulse, strength } =
        reduced || cue.preset === "STANDBY" ? quietStage : levels;
      // Shape the low-band attack, keeping sustained bass separate from hits.
      const attack = Math.min(1, Math.max(0, (pulse - 0.065) / 0.79));
      const impact = Math.min(
        1,
        attack * attack * (3 - 2 * attack) +
          (phrase?.hit ?? 0) * strength * 0.32 +
          burst * 0.86 +
          heat * attack * 0.22,
      );
      displayUniforms.music.value.set(bass, body, air, pulse);
      displayUniforms.impact.value = impact;
      displayUniforms.build.value = (phrase?.swell ?? 0) * strength;
      displayUniforms.resonance.value = Math.min(
        1.35,
        strength * intro.rig * drive * (1 + heat * 0.36),
      );
      lasers.visible =
        showLaser && effects.beams && tier !== "low" && strength * intro.rig > 0.001;
      footlights.visible = effects.beams && tier !== "low" && !reduced;
      const foot = footlights.material.uniforms;
      foot.gain.value =
        intro.rig *
        (cue.preset === "STANDBY" ? 0.47 : 0.68 + 0.5 * impact + 0.12 * feedback);
      foot.spread.value =
        (phrase?.hit ?? 0) * 0.31 - (phrase?.swell ?? 0) * 0.19 + impact * 0.31;
      displayUniforms.time.value = reduced ? 0 : time;
      displayUniforms.detail.value = reduced ? 0 : settings.detail;
      displayUniforms.pattern.value = reduced ? 0 : cue.patternIndex;
      displayUniforms.previousTime.value = time;
      displayUniforms.previousPattern.value = cue.previousPatternIndex;
      displayUniforms.patternMix.value = reduced ? 1 : cue.patternMix;
      displayUniforms.level.value = reduced
        ? 0.18
        : intro.rig * drive * current.display * (1 + 0.23 * pulse + 0.14 * air);
      if (credit.close > 0)
        displayUniforms.level.value += 0.31 * credit.close * (1 - solo);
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
      )
        return;
      // Maintain the target rate even when frames fall between its intervals.
      const overrun = nowMs - lastFixtureUpdateMs;
      lastFixtureUpdateMs =
        Number.isFinite(overrun) && motionInterval > 0 && motionInterval < Infinity
          ? nowMs - (overrun % motionInterval)
          : nowMs;
      beams = 0;
      spotlights = 0;
      poolCount = 0;
      let movingHeads = 0;
      let floorHeads = 0;
      optics.begin();
      for (const fixture of fixtures) {
        const { source, origin, rank, index, violet } = fixture;
        const lightVisible = effects.spotlights && !reduced && rank < settings.lights;
        const beamVisible = effects.beams && rank < settings.beams && !reduced;
        const showPool =
          (floorPoolsPreview ?? effects.spotlights) &&
          !reduced &&
          beamsToHall.has(index) &&
          poolCount < settings.pools;
        if (source) source.light.visible = lightVisible;
        if (source && !lightVisible && !beamVisible && !showPool) continue;
        const movement = reduced
          ? 0
          : current.movement * drive * (passage === "Break" ? 0.18 : 1);
        const phase = time * (0.31 + (index % 3) * 0.043) + index * 1.51;
        aim.copy(fixture.restAim);
        aim.x += Math.sin(phase) * (source ? 1.26 : 0.84) * movement;
        aim.z += Math.cos(phase * 0.83 + index) * (source ? 1.04 : 0.62) * movement;
        // Alternate paired moving heads without adding lights or draw calls.
        const bank = index % 2 === 0 ? 1 : -1;
        const sweep = Math.sin(time * 0.86 + rank * 0.42);
        const chase = 0.5 + 0.5 * Math.cos(rank * 1.22 - time * 2.1);
        if (source && !reduced) {
          aim.x +=
            bank *
            strength *
            (look.shape.x * (sweep * 1.48 - impact * 1.55) +
              look.shape.y * (1.23 * impact - 0.55) +
              look.shape.z * (1.06 * chase + 0.68 * impact));
          aim.z +=
            strength *
            (look.shape.y * (1.3 * sweep + 0.98 * impact) - look.shape.z * 1.4 * chase);
        }
        // Fan out from the deck; keep the overhead rig on its authored path.
        if (!source) aim.x += Math.sign(origin.x) * (body * 1.25 + bass * 0.66);
        if (!reduced)
          aim.x *= 1 - 0.32 * (phrase?.swell ?? 0) + 0.48 * (phrase?.hit ?? 0);
        if (source && (swell > 0 || drop > 0)) {
          aim.x = aim.x * (1 - swell * 0.76) + bank * drop * 1.45;
          aim.z += swell * (-8.5 - aim.z) * 0.53 + drop * 1.25;
        }
        axis.copy(aim).sub(origin);
        const authoredLength = axis.length();
        axis.divideScalar(authoredLength);
        rotation.setFromUnitVectors(up, axis.negate());
        axis.negate();
        let end = authoredLength;
        let poolOnFloor = true;
        if ((beamVisible || showPool) && opaqueStructure.length) {
          ray.set(origin, axis);
          // A moving aim can slip over the edge of a raised platform. Keep
          // tracing to the hall floor when that target stops being solid.
          ray.far = authoredLength + (source ? 0.86 / Math.max(-axis.y, 0.25) : 0.03);
          hits.length = 0;
          ray.intersectObjects(opaqueStructure, false, hits);
          const hit = hits[0];
          if (hit?.face) {
            end = Math.max(ray.near, hit.distance - beamSurfaceClearance);
            surfaceNormal
              .copy(hit.face.normal)
              .transformDirection(hit.object.matrixWorld);
            poolOnFloor = surfaceNormal.y > 0.72;
            if (poolOnFloor) aim.copy(hit.point).addScaledVector(up, 0.011);
          }
        }
        const tint = 0.5 + 0.5 * Math.sin(time * 0.21 + index * 0.74);
        color
          .copy(look.base)
          .lerp(
            look.accent,
            violet ? 0.14 * tint + 0.24 * bass : 0.38 + 0.23 * tint + 0.23 * air,
          );
        if (index === 4 || index === 5) color.lerp(colors.lensCore, 0.46);
        const gain = reduced
          ? 0.32
          : current.power *
            drive *
            (0.87 + 0.13 * Math.sin(phase * 0.7) + 0.52 * impact + 0.24 * bass);

        if (source && lightVisible) {
          const { light, targetSpace, intensity, angle } = source;
          light.target.position.copy(aim).applyMatrix4(targetSpace);
          light.color.copy(color);
          light.angle = Math.min(angle, physicalSpotHalfAngle);
          light.intensity = intensity * gain * intro.rig * (violet ? 0.28 : 0.31);
          spotlights += 1;
        }
        if (beamVisible) {
          position.copy(origin).addScaledVector(axis, end / 2);
          const beamWidth =
            stageBeamAperture +
            end *
              (source ? 0.098 : 0.086) *
              (1 - 0.2 * body - 0.24 * impact + 0.15 * chase);
          matrix.compose(position, rotation, scale.set(beamWidth, end, beamWidth));
          shafts.setMatrixAt(beams, matrix);
          shafts.setColorAt(beams, color);
          opacity.setX(
            beams,
            intro.rig *
              Math.min(
                maximumShaftOpacity,
                fixture.opacity *
                  current.haze *
                  (0.68 + 0.31 * bass + 0.52 * impact) *
                  (1 - strength * 0.62 * (1 - chase)),
              ),
          );
          beams += 1;
        }
        if (showPool && poolOnFloor) {
          const yaw = Math.atan2(axis.x, axis.z);
          spin.setFromAxisAngle(up, yaw);
          position.copy(aim);
          matrix.compose(position, spin, scale.set(0.73 + (index % 2) * 0.14, 1, 1.06));
          pools.setMatrixAt(poolCount, matrix);
          pools.setColorAt(poolCount, color);
          poolCount += 1;
        }
        if (!source || beamVisible) {
          matrix.compose(origin, rotation, one);
          housings.setMatrixAt(movingHeads, matrix);
          position.copy(origin).addScaledVector(axis, 0.002);
          matrix.compose(position, rotation, one);
          lenses.setMatrixAt(movingHeads, matrix);
          if (beamVisible && tier !== "low")
            optics.place(
              matrix,
              origin,
              opticalTint
                .copy(color)
                .multiplyScalar(intro.rig * drive * (1.38 + 0.48 * bass)),
            );
          if (beamVisible) color.lerp(colors.lensCore, 0.48 + gain * 0.17);
          lenses.setColorAt(movingHeads, beamVisible ? color : colors.off);
          movingHeads += 1;
        }
        if (!source) {
          spin.setFromAxisAngle(up, Math.atan2(axis.x, axis.z));
          position.set(origin.x, stageDeckHeight, origin.z);
          matrix.compose(position, spin, one);
          floorBases.setMatrixAt(floorHeads, matrix);
          floorHeads += 1;
        }
      }
      optics.finish();
      shafts.count = beams;
      pools.count = poolCount;
      pools.material.uniforms.level.value =
        intro.rig * (0.12 + 0.18 * current.power + 0.17 * bass + 0.12 * pulse);
      housings.count = lenses.count = movingHeads;
      floorBases.count = floorHeads;
      for (const mesh of hardware.meshes) {
        if (!mesh.count) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      if (beams) opacity.needsUpdate = true;
    },
    read() {
      return (
        lastCue && {
          ...lastCue,
          look: look.name,
          passage,
          drive,
          feedback,
          glow: optics.glow.count,
          cover: display.uniforms.showSleeve.value === 1,
          lettering: display.uniforms.lettering.value,
          house: intro,
          lasers: lasers.visible,
          reactive: display.uniforms.resonance.value > 0.001,
          bass: display.uniforms.music.value.x,
          pulse: display.uniforms.music.value.w,
          glitch: display.uniforms.tear.value,
          impact: display.uniforms.impact.value,
          quality,
          reduced: lastReduced,
          beams,
          spotlights,
          pools: poolCount,
          ledBars: displayMeshes.filter(({ animated }) => animated !== display.material)
            .length,
          shaftGlow: quality === "high" && beams > 0,
          effects: { ...effects },
        }
      );
    },
    dispose() {
      for (const { source } of fixtures) {
        if (source) source.light.angle = source.angle;
      }
      for (const { mesh, material } of displayMeshes) mesh.material = material;
      display.disposeBill();
      display.setImage(null);
      display.material.dispose();
      bars.L.dispose();
      bars.R.dispose();
      footlights.geometry.dispose();
      footlights.material.dispose();
      footlights.dispose();
      lasers.geometry.dispose();
      lasers.material.dispose();
      lasers.dispose();
      optics.dispose();
      hardware.dispose();
      group.removeFromParent();
    },
  };
}
