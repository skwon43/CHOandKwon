import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const [input, output] = process.argv.slice(2);
assert.ok(input && output && resolve(input) !== resolve(output),
  "Usage: node gate-f-bar.mjs <source.glb> <candidate.glb>");

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const source = await readFile(input);
assert.equal(source.toString("ascii", 0, 4), "glTF");
assert.equal(source.readUInt32LE(4), 2);
assert.equal(source.readUInt32LE(8), source.length);
assert.equal(source.readUInt32LE(16), 0x4e4f534a);
const jsonEnd = 20 + source.readUInt32LE(12);
const model = JSON.parse(source.toString("utf8", 20, jsonEnd));
const binaryChunk = source.subarray(jsonEnd);
assert.equal(binaryChunk.readUInt32LE(4), 0x004e4942);
assert.equal(binaryChunk.readUInt32LE(0) + 8, binaryChunk.length);

const stone = "ART | WB1 Stone_Black";
const oak = "AR2 Bar | Smoked oak cabinetry";
const frames = "WB1 Metal_Black";
const brass = "WB1 Metal_Brass";
const opal = "WB1 Emissive_Amber | Table diffuser";
const backdrop = "AR2 Bar | Amber shelf backplate";
const amber = "AR2 Bar | Amber bottle glass";
const olive = "AR2 Bar | Olive bottle glass";
const smoke = "AR2 Bar | Smoky bottle glass";
const ceramic = "AR2 Bar | Ivory ceramic bottle";
const paper = "AR2 Bar | Warm unbranded stock";
const tumbler = "WR1 | Brushed smoked glass";

// Factors are scene-linear glTF values. The worktop retains its authored maps.
const finishes = {
  stone: { rgb: [0.84, 0.86, 0.90], roughness: 0.76, normal: 0.79 },
  oak: { rgb: [0.036, 0.024, 0.018], roughness: 0.63 },
  frames: { rgb: [0.022, 0.025, 0.029], roughness: 0.44, metal: 0.39 },
  brass: { rgb: [0.33, 0.212, 0.105], roughness: 0.37, metal: 0.74 },
  pendantBrass: { rgb: [0.39, 0.258, 0.129], roughness: 0.32, metal: 0.76 },
  ribbon: { rgb: [0.66, 0.38, 0.17], emissive: [0.68, 0.31, 0.108], strength: 0.79 },
  pendantOpal: { rgb: [0.68, 0.46, 0.25], emissive: [0.81, 0.415, 0.171], strength: 0.94 },
  toeKick: { rgb: [0.64, 0.33, 0.15], emissive: [0.42, 0.18, 0.062] },
  backdrop: { rgb: [0.041, 0.030, 0.024], roughness: 0.66, metal: 0.05, removeEmission: true },
  amber: { rgb: [0.142, 0.043, 0.009], roughness: 0.22, coat: 0.27, coatRoughness: 0.16 },
  olive: { rgb: [0.034, 0.077, 0.024], roughness: 0.25, coat: 0.25, coatRoughness: 0.19 },
  smoke: { rgb: [0.031, 0.057, 0.069], roughness: 0.23, coat: 0.29, coatRoughness: 0.16 },
  ceramic: { rgb: [0.32, 0.27, 0.208], roughness: 0.41, coat: 0.13, coatRoughness: 0.26 },
  paper: { rgb: [0.256, 0.208, 0.139], roughness: 0.84, coat: 0 },
  shelfGlass: { rgb: [0.069, 0.077, 0.081], roughness: 0.17, metal: 0.08 },
  counterGlass: { rgb: [0.061, 0.074, 0.079], roughness: 0.16, metal: 0.04, alpha: 0.56 },
};

const stock = { [amber]: "amber", [olive]: "olive", [smoke]: "smoke", [paper]: "paper" };
const cabinet = { [oak]: "oak", [frames]: "frames", [brass]: "brass", [opal]: "ribbon" };
const recipe = {
  "AR2 Bar | Counter cabinet and stone worktop": { ...cabinet, [stone]: "stone" },
  "AR2 Bar | Framed back-bar cabinets and shelves": { ...cabinet, [backdrop]: "backdrop" },
  "AR2 Bar | Curated shelf bottles and glasses": { ...stock, [brass]: "brass", [ceramic]: "ceramic", [tumbler]: "shelfGlass" },
  "AR2 Bar | Grouped counter service items and lamps": {
    ...stock, [frames]: "frames", [brass]: "brass", [opal]: "pendantOpal", [tumbler]: "counterGlass",
  },
  "Visual | Three brass counter pendants": { [frames]: "frames", [brass]: "pendantBrass", [opal]: "pendantOpal" },
  "Polish | Counter toe-kick fixture": { "Polish | Amber opal ribbon": "toeKick" },
};

function finishMaterial(material, profile) {
  const settings = finishes[profile];
  const result = structuredClone(material);
  result.name += ` | Gate F ${profile}`;
  const pbr = result.pbrMetallicRoughness;
  pbr.baseColorFactor = [...settings.rgb, settings.alpha ?? 1];
  if (settings.roughness !== undefined) pbr.roughnessFactor = settings.roughness;
  if (settings.metal !== undefined) pbr.metallicFactor = settings.metal;
  if (settings.normal !== undefined) result.normalTexture.scale = settings.normal;
  if (settings.emissive) result.emissiveFactor = settings.emissive;
  if (settings.strength !== undefined) {
    result.extensions.KHR_materials_emissive_strength.emissiveStrength = settings.strength;
  }
  if (settings.removeEmission) {
    delete result.emissiveFactor;
    delete result.emissiveTexture;
  }
  if (settings.coat !== undefined) {
    if (settings.coat === 0) {
      delete result.extensions.KHR_materials_clearcoat;
    } else {
      result.extensions.KHR_materials_clearcoat.clearcoatFactor = settings.coat;
      result.extensions.KHR_materials_clearcoat.clearcoatRoughnessFactor = settings.coatRoughness;
    }
  }
  if (result.extensions && !Object.keys(result.extensions).length) delete result.extensions;
  if (settings.alpha !== undefined) {
    result.alphaMode = "BLEND";
    result.doubleSided = false;
  }
  return result;
}

const materialByFinish = new Map();
const revisions = [];
for (const [name, rules] of Object.entries(recipe)) {
  const nodes = model.nodes.filter((node) => node.name === name);
  assert.equal(nodes.length, 1, `Expected one canonical bar node for ${name}`);
  const meshId = nodes[0].mesh;
  assert.equal(model.nodes.filter((node) => node.mesh === meshId).length, 1, `${name} shares a mesh`);
  const matched = new Set();
  for (const primitive of model.meshes[meshId].primitives) {
    const materialId = primitive.material;
    const material = model.materials[materialId];
    const profile = rules[material.name];
    if (!profile) continue;
    matched.add(material.name);
    const key = `${materialId}:${profile}`;
    if (!materialByFinish.has(key)) {
      materialByFinish.set(key, model.materials.push(finishMaterial(material, profile)) - 1);
    }
    primitive.material = materialByFinish.get(key);
    revisions.push({ node: name, profile, from: materialId, to: primitive.material });
  }
  assert.deepEqual([...matched].sort(), Object.keys(rules).sort(), `Unexpected materials on ${name}`);
}

const json = Buffer.from(JSON.stringify(model));
const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(20 + padded.length + binaryChunk.length, 8);
header.writeUInt32LE(padded.length, 12);
const result = Buffer.concat([header, padded, binaryChunk]);
await writeFile(output, result);
console.log(JSON.stringify({
  source: sha(source), output: sha(result), bytes: result.length,
  binaryChunk: sha(binaryChunk), materialsAdded: materialByFinish.size, revisions,
}, null, 2));
