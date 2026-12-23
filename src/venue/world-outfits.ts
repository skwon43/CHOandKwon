import {
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  SphereGeometry,
  Vector3,
} from "three";

// Bind-space prints follow the skinned fabric, including across UV seams.
const print = `
varying vec3 garment;
uniform vec3 ink;
uniform float cut;
float stripe(float d,float w){return 1.-smoothstep(w,w+0.004,abs(d));}
float graphic(){
  vec2 p=vec2(garment.x,garment.y-1.288);
  if(cut>10.5) return stripe(p.y-0.107,0.004)*step(abs(p.x),0.038);
  if(cut>9.5) return stripe(abs(p.x)-0.042,0.011)*step(abs(p.y),0.11);
  if(cut>8.5) return stripe(length(p-vec2(-0.073,0.035))-0.033,0.006);
  if(cut>7.5) return stripe(abs(p.x)-0.155,0.005);
  if(cut<0.5) p*=1.28;
  float x=abs(p.x), y=abs(p.y), r=length(p);
  if(x>0.20 && cut<4.5) return max(stripe(p.y-0.028,0.025),stripe(p.y+0.023,0.006));
  if(cut<0.5){
    // Stencil 01
    float zero=abs(max(abs(p.x+0.047)-0.042,y-0.09));
    float one=min(abs(p.x-0.057),length(vec2(max(abs(p.x-0.041)-0.011,0.),p.y-0.084)));
    return max(stripe(zero,0.014),stripe(one,0.014)*step(y,0.104));
  }
  if(cut<1.5) return max(stripe(p.y-x*0.58+0.038,0.047),stripe(p.y-x*0.58+0.122,0.011));
  if(cut<2.5) return max(stripe(r-0.098,0.012),max(stripe(r-0.067,0.005),stripe(p.y*0.42+p.x,0.010)*step(r,0.148)));
  if(cut<3.5) return max(stripe(y-0.11,0.007),step(y,0.084)*mod(floor(p.x*23.)+floor(p.y*23.),2.));
  if(cut<4.5) return stripe(y-0.076,0.005)*step(x,0.07);
  if(cut<5.5) return 1.-smoothstep(0.095,0.101,pow(sqrt(x)+sqrt(y),2.)*0.64);
  if(cut<6.5) return max(stripe(y-0.078,0.016),stripe(y-0.125,0.007));
  return stripe(x-y,0.023)*step(max(x,y),0.105);
}
`;

const styles = [
  ["#181923", "#20242b", "#eeff68"],
  ["#e2d5b2", "#192739", "#17212a"],
  ["#222439", "#65748d", "#e1ebff"],
  ["#551324", "#131820", "#e79b82"],
  ["#132022", "#918879", "#50ffd7"],
  ["#54395f", "#1d192c", "#e2b8f5"],
  ["#1c3154", "#242533", "#acbcc9"],
  ["#98979b", "#302f2d", "#810d14"],
  ["#232525", "#5e6743", "#ffc334"],
  ["#263724", "#0c1821", "#c1f25b"],
  ["#602235", "#16181d", "#ffb7a3"],
  ["#131821", "#353452", "#f0e8ff"],
].map(([shirt, pants, ink]) => ({
  shirt: new Color(shirt),
  pants: new Color(pants),
  ink: new Color(ink),
}));

export function clothingPart(name: string) {
  if (/brushed fleece|rib knit|sweatshirt thread/i.test(name)) return "shirt";
  if (/twill|topstitch/i.test(name)) return "pants";
  if (/chalk leather/i.test(name)) return "ink";
  return null;
}

export { guestSeed } from "./world-show";

export function outfitFor(seed: number) {
  return styles[seed % styles.length];
}

export function createWardrobe() {
  const cache = new Map<string, MeshStandardMaterial>();
  const originals = new WeakMap<MeshStandardMaterial, MeshStandardMaterial>();
  // Local B-03 head space in metres. Share geometry across all guests.
  const crown = new SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2);
  const rim = new CylinderGeometry(1, 1, 1, 18);
  const visor = new SphereGeometry(1, 16, 6);
  function headwear(root: Object3D, index: number) {
    const head = root.getObjectByName("head");
    if (!head) return;
    head.getObjectByName("Club headwear")?.removeFromParent();
    const shape = index % 4;
    if (!shape) return;
    const hat = new Group();
    hat.name = "Club headwear";
    head.add(hat);
    const { ink, shirt } = styles[index];
    function add(
      geo: SphereGeometry | CylinderGeometry,
      color: Color,
      scale: Vector3,
      y: number,
      z = 0,
    ) {
      const key = `hat${color.getHexString()}`;
      let material = cache.get(key);
      if (!material) {
        material = new MeshStandardMaterial({ color, roughness: 0.83 });
        cache.set(key, material);
      }
      const piece = new Mesh(geo, material);
      piece.scale.copy(scale);
      piece.position.set(0, y, z);
      hat.add(piece);
      return piece;
    }
    if (shape === 1) {
      add(crown, shirt, new Vector3(0.104, 0.134, 0.123), 0.081);
      add(rim, shirt, new Vector3(0.109, 0.053, 0.129), 0.089);
      add(rim, ink, new Vector3(0.11, 0.006, 0.13), 0.076);
    } else if (shape === 2) {
      add(crown, shirt, new Vector3(0.103, 0.104, 0.123), 0.085);
      add(visor, ink, new Vector3(0.103, 0.009, 0.092), 0.082, 0.115);
      if (index === 6) hat.rotation.y = Math.PI;
    } else {
      const black = styles[0].shirt;
      add(crown, black, new Vector3(0.112, 0.085, 0.128), 0.114);
      add(rim, black, new Vector3(0.112, 0.057, 0.128), 0.096);
      add(visor, black, new Vector3(0.158, 0.017, 0.169), 0.068);
    }
  }
  return {
    dress(root: Object3D, seed: number) {
      const index = seed % styles.length;
      const style = styles[index];
      root.traverse((obj) => {
        if (!(obj instanceof Mesh) || !(obj.material instanceof MeshStandardMaterial))
          return;
        const original = originals.get(obj.material) ?? obj.material;
        const part = clothingPart(original.name);
        if (!part) return;
        const key = `${original.uuid}-${index}`;
        let material = cache.get(key);
        if (!material) {
          material = original.clone();
          cache.set(key, material);
          originals.set(material, original);
          const trim = /rib knit|thread/i.test(original.name);
          material.color.copy(trim ? style.ink : style[part]);
          if (trim) material.color.multiplyScalar(index % 3 === 0 ? 0.42 : 0.105);
          if (/brushed fleece/i.test(original.name)) {
            material.customProgramCacheKey = () => "stage-print-1";
            material.onBeforeCompile = (shader) => {
              shader.uniforms.ink = { value: style.ink };
              shader.uniforms.cut = { value: index };
              shader.vertexShader =
                "varying vec3 garment;\n" +
                shader.vertexShader.replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\ngarment=position;",
                );
              shader.fragmentShader =
                print +
                shader.fragmentShader.replace(
                  "#include <color_fragment>",
                  `#include <color_fragment>
              float coverage=graphic();
              diffuseColor.rgb=mix(diffuseColor.rgb,ink,coverage);
              totalEmissiveRadiance+=ink*coverage*0.062;
            `,
                );
            };
          }
        }
        obj.material = material;
      });
      headwear(root, index);
    },
    dispose() {
      crown.dispose();
      rim.dispose();
      visor.dispose();
      for (const material of cache.values()) material.dispose();
      cache.clear();
    },
  };
}
