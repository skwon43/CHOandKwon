import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from "three";
import { expect, it } from "vitest";
import { createWorldStageLighting } from "../src/venue/world-stage-lighting";
import { readWorldStageCue } from "../src/venue/world-stage-timeline";

it("animates the main and side screens and batches moving fixtures by quality", () => {
  const root = new Group();
  const room = new Scene().add(root);
  const effects = new Scene();
  for (let index = 1; index <= 7; index += 1) {
    const fixture = new SpotLight("white", 100);
    fixture.userData.objectId = `stage.light.spot-0${index}`;
    fixture.position.set(index - 4, 4.46, -5.02);
    fixture.add(fixture.target);
    root.add(fixture);
  }
  const screenGeometry = new PlaneGeometry();
  const originalScreenMaterial = new MeshBasicMaterial();
  const displays = [
    new Mesh(screenGeometry, originalScreenMaterial),
    new Mesh(screenGeometry, originalScreenMaterial),
    new Mesh(screenGeometry, originalScreenMaterial),
  ];
  displays[0].userData.objectId = "stage.led.wall";
  displays[1].userData.stage_led_bar = "L";
  displays[2].userData.stage_led_bar = "R";
  root.add(...displays);
  const stage = createWorldStageLighting(root, room, effects);
  let time = 0;

  function cue(quality: "low" | "balanced" | "high", reduced = false) {
    time += 48;
    stage.update(
      readWorldStageCue(time, 1000 + time, null, {
        preset: "LIVE",
        startedAtMs: 0,
      }),
      time,
      0.048,
      quality,
      reduced,
    );
    return stage.read();
  }

  try {
    expect(displays.every(({ material }) => material instanceof ShaderMaterial)).toBe(
      true,
    );
    expect(cue("low")).toMatchObject({ beams: 2, pools: 1, ledBars: 2, spotlights: 0 });
    const shafts = effects.children[0].children.find(
      (object) =>
        object instanceof InstancedMesh && object.material.name.includes("shafts"),
    );
    expect(shafts).toBeInstanceOf(InstancedMesh);
    const footlights = effects.children[0].children.find(
      (object) =>
        object instanceof InstancedMesh &&
        object.material.name === "Downstage footlights",
    );
    expect(footlights).toMatchObject({ visible: false, count: 16 });
    expect(cue("balanced")).toMatchObject({
      beams: 6,
      pools: 3,
      ledBars: 2,
      spotlights: 0,
      shaftGlow: false,
    });
    expect(footlights?.visible).toBe(true);
    expect(cue("high")).toMatchObject({
      beams: 11,
      pools: 5,
      ledBars: 2,
      spotlights: 2,
      shaftGlow: true,
    });
    expect(room.environmentIntensity).toBeCloseTo(0.28 * 0.8 * 0.8);
    stage.setFloorPoolsPreview(false);
    expect(cue("high")).toMatchObject({ beams: 11, pools: 0, spotlights: 2 });
    stage.setFloorPoolsPreview(undefined);
    expect(cue("high")).toMatchObject({ beams: 11, pools: 5, spotlights: 2 });
    expect(
      readWorldStageCue(82_000, 82_000, null, {
        preset: "LIVE",
        startedAtMs: 0,
        fixedElapsedSeconds: 3.2,
      }).elapsedSeconds,
    ).toBe(3.2);
    expect(cue("high", true)).toMatchObject({
      beams: 0,
      pools: 0,
      reduced: true,
      spotlights: 0,
      shaftGlow: false,
    });
    expect(footlights?.visible).toBe(false);
    const reducedDisplay = displays[0].material;
    if (!(reducedDisplay instanceof ShaderMaterial))
      throw new Error("Missing LED shader.");
    expect(reducedDisplay.uniforms.time.value).toBe(0);
    stage.setEffects({ display: false, beams: false });
    expect(displays.every(({ material }) => material === originalScreenMaterial)).toBe(
      true,
    );
    expect(cue("balanced")).toMatchObject({ beams: 0, pools: 3, ledBars: 2 });
    expect(footlights?.visible).toBe(false);
  } finally {
    stage.dispose();
    screenGeometry.dispose();
    originalScreenMaterial.dispose();
  }
  expect(effects.children).toHaveLength(0);
});

it("keeps one depth-tested premultiplied shaft from its lens to the actual floor", () => {
  const root = new Group();
  const room = new Scene().add(root);
  const effects = new Scene();
  const fixture = new SpotLight("white", 100);
  fixture.userData.objectId = "stage.light.spot-01";
  fixture.position.set(-4.8, 4.46, -5.02);
  fixture.add(fixture.target);
  const floor = new Mesh(new PlaneGeometry(24, 32), new MeshBasicMaterial());
  floor.name = "Walk_VerificationDeck";
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.5;
  root.add(fixture, floor);
  const stage = createWorldStageLighting(root, room, effects);

  try {
    stage.update(
      readWorldStageCue(3200, 3200, null, { preset: "LIVE", startedAtMs: 0 }),
      3200,
      1 / 60,
      "balanced",
      false,
    );
    const shafts = effects.children[0].children.find(
      (object) =>
        object instanceof InstancedMesh && object.material.name.includes("shafts"),
    );
    const pools = effects.children[0].children.find(
      (object) =>
        object instanceof InstancedMesh && object.material.name === "Stage light pools",
    );
    if (!(shafts instanceof InstancedMesh) || !(pools instanceof InstancedMesh)) {
      throw new Error("Missing stage effect batch.");
    }
    expect(shafts.material).toMatchObject({
      blending: NormalBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    const transform = new Matrix4();
    shafts.getMatrixAt(0, transform);
    const start = new Vector3(0, 0.5, 0).applyMatrix4(transform);
    const stop = new Vector3(0, -0.5, 0).applyMatrix4(transform);
    expect(start.distanceTo(fixture.position)).toBeLessThan(1e-6);
    expect(stop.y).toBeGreaterThan(0.5);
    expect(stop.y).toBeLessThan(0.525);
    pools.getMatrixAt(0, transform);
    const pool = new Vector3().setFromMatrixPosition(transform);
    expect(pool.y).toBeCloseTo(0.511);
    expect(Math.hypot(pool.x - stop.x, pool.z - stop.z)).toBeLessThan(0.02);
  } finally {
    stage.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
  }
});
