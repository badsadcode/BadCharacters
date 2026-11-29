import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { randomRecipe } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { defaultAttachment, eulerQuat, nearestBone, registerAsset } from '../src/core/attach';
import { buildGltf, Buf, exportGlb, toGlb } from '../src/export/gltf';
import { parseGlb, readAccessor } from '../src/rigger/glb';
import type { V3 } from '../src/core/math';

const require = createRequire(import.meta.url);
const validator = require('gltf-validator');

/** a tiny GLB: one coloured box of half-size h centred on c (in the file's own space) */
function boxGlb(c: V3, h: number, colour: [number, number, number, number] = [0.8, 0.2, 0.2, 1]): Uint8Array {
  const bb = new Buf();
  const P: number[] = [];
  const N: number[] = [];
  const I: number[] = [];
  const faces: [V3, V3, V3][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  for (const [n, u, v] of faces) {
    const b = P.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) P.push(c[k] + h * (n[k] + su * u[k] + sv * v[k]));
      N.push(...n);
    }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const json: any = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Box', mesh: 0 }],
    materials: [{ name: 'BoxMat', pbrMetallicRoughness: { baseColorFactor: colour } }],
    meshes: [{ primitives: [{ attributes: { POSITION: bb.f32(P, 'VEC3', 34962, true), NORMAL: bb.f32(N, 'VEC3', 34962) }, indices: bb.indices(I, P.length / 3), material: 0, mode: 4 }] }],
  };
  const bin = bb.concat();
  json.buffers = [{ byteLength: bin.length }];
  json.bufferViews = bb.views;
  json.accessors = bb.accessors;
  return toGlb(json, bin);
}

describe('own models on a character', () => {
  const rc = randomRecipe(3, 'realistic', 'casual', 'human');
  const sk = generateCharacter(rc).skeleton;
  const head = sk.bones[sk.index.Head].world;
  const forearm = sk.bones[sk.index.LeftLowerArm].world;
  const hand = sk.bones[sk.index.LeftHand].world;
  const midForearm: V3 = [(forearm[0] + hand[0]) / 2, (forearm[1] + hand[1]) / 2, (forearm[2] + hand[2]) / 2];

  it('picks the nearest bone for a model made in place', () => {
    expect(nearestBone(sk, [head[0], head[1] + 0.1, head[2]])).toBe('Head');
    expect(nearestBone(sk, midForearm)).toMatch(/Left(LowerArm|Hand)/);
  });

  it('bone, socket and worn attachments all export as a valid glTF', async () => {
    const hat = registerAsset(boxGlb([head[0], head[1] + 0.15, head[2]], 0.06), 'hat');
    const pouch = registerAsset(boxGlb([0, 0, 0.02], 0.03, [0.2, 0.6, 0.2, 1]), 'pouch');
    const sleeve = registerAsset(boxGlb(midForearm, 0.05, [0.2, 0.2, 0.8, 1]), 'sleeve');
    const r = {
      ...rc,
      attachments: [
        defaultAttachment(hat, 'Hat', 'bone', 'Head'),
        { ...defaultAttachment(pouch, 'Pouch', 'socket', 'Socket_LeftThighOuter'), turn: [0, 0, 15] as V3, scale: 1.5 },
        defaultAttachment(sleeve, 'Sleeve', 'wear'),
      ],
    };
    const ch = generateCharacter(r);
    const warnings: string[] = [];
    const { json } = buildGltf(ch, { warnings });
    expect(warnings).toEqual([]);
    const glb = exportGlb(ch);
    const report = await validator.validateBytes(glb);
    expect(report.issues.numErrors, JSON.stringify(report.issues.messages.slice(0, 5))).toBe(0);

    // rigid: the hat node hangs off the Head bone, placed so the model lands where it was made
    const hatNode = json.nodes.findIndex((n: any) => n.name === 'Attach_Hat');
    expect(json.nodes[sk.index.Head].children).toContain(hatNode);
    expect(json.nodes[hatNode].translation[1]).toBeCloseTo(-head[1], 5);
    // socket: under the socket node, turned and scaled
    const sock = json.nodes.findIndex((n: any) => n.name === 'Socket_LeftThighOuter');
    const pouchNode = json.nodes.findIndex((n: any) => n.name === 'Attach_Pouch');
    expect(json.nodes[sock].children).toContain(pouchNode);
    expect(json.nodes[pouchNode].scale).toEqual([1.5, 1.5, 1.5]);
    const q = eulerQuat([0, 0, 15]);
    json.nodes[pouchNode].rotation.forEach((v: number, i: number) => expect(v).toBeCloseTo(q[i], 5));

    // worn: extra primitives of the character's own skinned mesh, weighted to the forearm
    const g = parseGlb(glb);
    const worn = g.json.meshes[0].primitives.filter((p: any) => p.extras?.badcharacters?.attachment === 'Sleeve');
    expect(worn.length).toBe(1);
    const joints = readAccessor(g, worn[0].attributes.JOINTS_0).data;
    const weights = readAccessor(g, worn[0].attributes.WEIGHTS_0).data;
    const arm = new Set([sk.index.LeftLowerArm, sk.index.LeftHand, sk.index.LeftUpperArm]);
    for (let i = 0; i < weights.length; i += 4) {
      expect(weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3]).toBeCloseTo(1, 4);
      expect(arm.has(joints[i]), `vertex ${i / 4} → bone ${joints[i]}`).toBe(true);
    }
  });

  it('a missing model is skipped with a warning, not a broken file', () => {
    const ch = generateCharacter({ ...rc, attachments: [defaultAttachment('nope', 'Ghost', 'bone', 'Head')] });
    const warnings: string[] = [];
    buildGltf(ch, { warnings });
    expect(warnings[0]).toMatch(/Ghost/);
  });
});
