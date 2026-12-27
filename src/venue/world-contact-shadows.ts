import {
  CircleGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  type Scene,
  ShaderMaterial,
  type Vector3,
} from "three";

const vertexShader = `
varying vec2 contactUv;
varying float density;
void main() {
  // The flat circle has no y extent, so its unused vertical scale carries opacity.
  density = instanceMatrix[1][1];
  contactUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = `
varying vec2 contactUv;
varying float density;
void main() {
  float edge = length(contactUv * 2.0 - 1.0);
  gl_FragColor = vec4(0.011, 0.006, 0.017, 0.44 * density * (1.0 - smoothstep(0.0, 0.97, edge)));
}
`;

export function createWorldContactShadows(scene: Scene) {
  const geometry = new CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
  const matrix = new Matrix4();
  let capacity = 0;
  let count = 0;
  let mesh: InstancedMesh | undefined;

  return {
    begin(guests: number) {
      guests *= 2;
      if (guests > capacity) {
        mesh?.removeFromParent();
        mesh?.dispose();
        capacity = 2 ** Math.ceil(Math.log2(Math.max(8, guests)));
        mesh = new InstancedMesh(geometry, material, capacity);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.renderOrder = -1;
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
      count = 0;
    },
    place(
      position: Vector3,
      supportHeight: number,
      seated: boolean,
      solo = false,
      sweep = 0,
      lift = 0,
    ) {
      if (!mesh) return;
      const air = seated ? 0 : Math.min(1, Math.max(0, lift / 0.38));
      const density = 1 - 0.65 * air;
      matrix.makeScale(
        seated ? 0.29 : 0.36 + 0.09 * air,
        density,
        seated ? 0.2 : 0.28 + 0.07 * air,
      );
      matrix.setPosition(position.x, supportHeight + 0.013, position.z);
      mesh.setMatrixAt(count++, matrix);
      if (!seated) {
        // A softer second lobe points away from the stage.
        const angle = solo
          ? Math.PI - 0.28
          : Math.atan2(position.x, Math.max(2, position.z + 10)) + sweep;
        const length = solo ? 0.4 : 0.62 + 0.32 * Math.abs(sweep);
        matrix.makeRotationY(angle);
        matrix.elements[5] = density;
        matrix.elements[0] *= 0.22;
        matrix.elements[2] *= 0.22;
        matrix.elements[8] *= length;
        matrix.elements[10] *= length;
        matrix.setPosition(
          position.x + Math.sin(angle) * 0.27,
          supportHeight + 0.012,
          position.z + Math.cos(angle) * 0.27,
        );
        mesh.setMatrixAt(count++, matrix);
      }
    },
    end() {
      if (!mesh) return;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = count > 0;
    },
    dispose() {
      mesh?.removeFromParent();
      mesh?.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
