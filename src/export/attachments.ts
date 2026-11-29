/**
 * Writing a character's own-model attachments (see core/attach.ts) into its glTF:
 * rigid ones become a child of a bone or socket node, worn ones become extra primitives of the
 * character's skinned mesh, with skin weights copied from the nearest points of the character.
 */
import type { Character } from '../core/character';
import { Attachment, eulerQuat, getAsset } from '../core/attach';
import type { Quat, V3 } from '../core/math';
import { trs } from '../rigger/glb';
import { loadModel } from '../rigger/model';
import type { Buf } from './gltf';
import { embedGlb, mergeResources } from './embed';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ARRAY_BUFFER = 34962;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** skin weights for arbitrary points, copied (blended) from the character's own vertices */
export function weightTransfer(ch: Character) {
  const pos: number[] = [];
  const jw: { j: number[]; w: number[] }[] = [];
  for (const p of ch.primitives) {
    const m = p.mesh;
    for (let i = 0; i < m.positions.length / 3; i++) {
      pos.push(m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]);
      jw.push({ j: m.joints.slice(i * 4, i * 4 + 4), w: m.weights.slice(i * 4, i * 4 + 4) });
    }
  }
  const cell = 0.06;
  const grid = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (let i = 0; i < pos.length / 3; i++) {
    const k = key(Math.floor(pos[i * 3] / cell), Math.floor(pos[i * 3 + 1] / cell), Math.floor(pos[i * 3 + 2] / cell));
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  return (p: V3): { joints: number[]; weights: number[] } => {
    const cx = Math.floor(p[0] / cell);
    const cy = Math.floor(p[1] / cell);
    const cz = Math.floor(p[2] / cell);
    // nearest few vertices: widen the search until something turns up
    let found: { i: number; d: number }[] = [];
    for (let r = 1; r <= 12 && found.length < 4; r++) {
      found = [];
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++)
          for (let z = cz - r; z <= cz + r; z++)
            for (const i of grid.get(key(x, y, z)) ?? []) found.push({ i, d: Math.hypot(pos[i * 3] - p[0], pos[i * 3 + 1] - p[1], pos[i * 3 + 2] - p[2]) });
    }
    found.sort((a, b) => a.d - b.d);
    const near = found.slice(0, 4);
    const acc = new Map<number, number>();
    const d0 = near[0]?.d ?? 0;
    for (const { i, d } of near) {
      // inverse distance, measured from the nearest one so far-away points still blend smoothly
      const f = 1 / (0.01 + d - d0);
      jw[i].j.forEach((j, k) => acc.set(j, (acc.get(j) ?? 0) + jw[i].w[k] * f));
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
    const joints = [0, 0, 0, 0];
    const weights = [0, 0, 0, 0];
    top.forEach(([j, w], k) => {
      joints[k] = j;
      weights[k] = w / sum;
    });
    if (!top.length) weights[0] = 1;
    return { joints, weights };
  };
}

const nodeName = (a: Attachment) => `Attach_${a.name.replace(/[^A-Za-z0-9_]+/g, '_')}`;

export function writeAttachments(json: any, bb: Buf, ch: Character, meshIndex: number, warnings: string[] = []) {
  const list = (ch.recipe.attachments ?? []).filter((a) => !a.hidden);
  if (!list.length) return;
  const sk = ch.skeleton;
  let transfer: ReturnType<typeof weightTransfer> | undefined;
  for (const a of list) {
    const asset = getAsset(a.asset);
    if (!asset) {
      warnings.push(`${a.name}: model not loaded, skipped`);
      continue;
    }
    const r = eulerQuat(a.turn).map(r6) as Quat;
    const s = [a.scale, a.scale, a.scale].map(r6) as V3;
    if (a.mode === 'bone' || a.mode === 'socket') {
      let parent = -1;
      let t: V3 = a.offset;
      if (a.mode === 'bone') {
        const bi = sk.index[a.target ?? 'Head'] ?? sk.index.Head;
        parent = bi;
        // modelled in place, in character space: undo the bone's rest position (rest rotations are identity)
        const bw = sk.bones[bi].world;
        t = [a.offset[0] - bw[0], a.offset[1] - bw[1], a.offset[2] - bw[2]];
      } else {
        parent = json.nodes.findIndex((n: any) => n.name === a.target);
        if (parent < 0) {
          warnings.push(`${a.name}: no socket "${a.target}", skipped`);
          continue;
        }
      }
      // the model turns and scales about its own origin, then moves by the offset
      embedGlb(json, bb, asset.bytes, parent, { t: t.map(r6) as V3, r, s }, { name: nodeName(a), animPrefix: `${nodeName(a)}_` });
      continue;
    }
    // ── worn: rebuild the geometry in character space and skin it like the body under it
    transfer ??= weightTransfer(ch);
    const model = loadModel(asset.bytes, { keepPlacement: true, transform: trs(a.offset, r, s) });
    const { accOff, matOff } = mergeResources(json, bb, model.gltf);
    const mesh = json.meshes[meshIndex];
    const nTargets = mesh.primitives[0]?.targets?.length ?? 0;
    for (const mp of model.prims) {
      const src = model.gltf.json.meshes[mp.mesh].primitives[mp.prim];
      const n = mp.positions.length / 3;
      const joints = new Array(n * 4).fill(0);
      const weights = new Array(n * 4).fill(0);
      for (let i = 0; i < n; i++) {
        const w = transfer([mp.positions[i * 3], mp.positions[i * 3 + 1], mp.positions[i * 3 + 2]]);
        for (let k = 0; k < 4; k++) {
          joints[i * 4 + k] = w.joints[k];
          weights[i * 4 + k] = w.weights[k];
        }
      }
      const attributes: any = {};
      for (const [k, v] of Object.entries(src.attributes as Record<string, number>)) if (!/^(POSITION|NORMAL|TANGENT|JOINTS_|WEIGHTS_)/.test(k)) attributes[k] = v + accOff;
      attributes.POSITION = bb.f32(Array.from(mp.positions), 'VEC3', ARRAY_BUFFER, true);
      if (mp.normals) attributes.NORMAL = bb.f32(Array.from(mp.normals), 'VEC3', ARRAY_BUFFER);
      attributes.JOINTS_0 = bb.u8vec4(joints, ARRAY_BUFFER);
      attributes.WEIGHTS_0 = bb.f32(weights, 'VEC4', ARRAY_BUFFER);
      const prim: any = { attributes, indices: bb.indices(Array.from(mp.indices), n), mode: 4, extras: { badcharacters: { attachment: a.name } } };
      if (src.material !== undefined) prim.material = src.material + matOff;
      // every primitive of a mesh needs the same morph targets: worn items don't change with them
      if (nTargets) {
        const zero = new Array(n * 3).fill(0);
        prim.targets = Array.from({ length: nTargets }, () => ({ POSITION: bb.f32(zero, 'VEC3', ARRAY_BUFFER, true), NORMAL: bb.f32(zero, 'VEC3', ARRAY_BUFFER) }));
      }
      mesh.primitives.push(prim);
    }
  }
}
