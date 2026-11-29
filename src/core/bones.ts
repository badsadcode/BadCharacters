/**
 * Skeletons: the same rig and every animation, but the flesh is gone. Limbs become bone shafts with
 * knobbly joints, the torso becomes a spine, a ribcage, a pelvis and collarbones, the neck a stack
 * of vertebrae, and the head a skull (see face.ts). Clothes are cut from the living body BEFORE
 * this runs, so a skeleton's coat still hangs where a person's would: classic undead pirate.
 */
import type { PartMap } from './body';
import { weightsOf } from './body';
import { Part, ring, Ring } from './loft';
import { lerp, V3 } from './math';
import type { Skeleton } from './skeleton';

/** how much of each ring is left: [width, depth] by tag */
const ARM: Record<string, [number, number]> = {
  top: [0.55, 0.55], shoulder: [0.55, 0.55], deltoid: [0.34, 0.34], bicep: [0.28, 0.28], aboveElbow: [0.34, 0.34],
  elbow: [0.48, 0.46], belowElbow: [0.38, 0.3], forearm: [0.36, 0.24], wristUp: [0.42, 0.28], wrist: [0.46, 0.34], end: [0.4, 0.3],
};
const LEG: Record<string, [number, number]> = {
  top: [0.5, 0.5], thighTop: [0.36, 0.36], midThigh: [0.26, 0.26], aboveKnee: [0.36, 0.34], knee: [0.52, 0.5],
  belowKnee: [0.42, 0.4], calf: [0.28, 0.26], shin: [0.26, 0.24], ankle: [0.5, 0.48], end: [0.5, 0.45],
};

const thin = (p: Part, by: (r: Ring, i: number) => [number, number]): Part => ({
  ...p,
  rings: p.rings.map((r, i) => {
    const [ka, kb] = by(r, i);
    return { ...r, a: r.a * ka, b: r.b * kb, fb: 0, bb: 0 };
  }),
});

export function skeletonize(body: PartMap, sk: Skeleton): PartMap {
  const d = sk.dims;
  const u = d.u;
  const W = (...p: [string, number][]) => weightsOf(sk, ...p);
  const out: PartMap = {};
  for (const [k, p] of Object.entries(body)) {
    if (k === 'torso' || k === 'nose' || k.startsWith('ear.')) continue;
    if (p.name === 'arm') out[k] = thin(p, (r) => ARM[r.tag ?? ''] ?? [0.4, 0.4]);
    else if (p.name === 'leg') out[k] = thin(p, (r) => LEG[r.tag ?? ''] ?? [0.4, 0.4]);
    else if (p.name === 'hand') out[k] = thin(p, () => [0.7, 0.45]);
    else if (p.name === 'thumb') out[k] = thin(p, () => [0.6, 0.6]);
    else if (p.name === 'foot') out[k] = thin(p, () => [0.72, 0.62]);
    // the neck: vertebrae, alternately knobbly and thin
    else if (p.name === 'neck') out[k] = thin(p, (_r, i) => (i % 2 ? [0.42, 0.42] : [0.55, 0.55]));
    else out[k] = p;
  }

  const torso = body.torso;
  const at = (tag: string) => torso.rings.find((r) => r.tag === tag)!;
  const hip = at('hip');
  const waist = at('waist');
  const armpit = at('armpit');
  const neckBase = at('neckBase');
  const chest = at('chest');
  const spineW = (y: number): [string, number][] =>
    y < lerp(hip.c[1], waist.c[1], 0.5) ? [['Hips', 1]] : y < chest.c[1] ? [['Spine', 0.5], ['Chest', 0.5]] : [['UpperChest', 1]];

  // ── spine: a column of vertebrae up the back, from the pelvis to the neck
  const backZ = (r: Ring) => r.c[2] - r.b * 0.55;
  const spine: Ring[] = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = lerp(hip.c[1], neckBase.c[1], t);
    // follow the torso's back line
    const lo = torso.rings.filter((r) => r.c[1] <= y).pop() ?? torso.rings[0];
    const hi = torso.rings.find((r) => r.c[1] >= y) ?? torso.rings[torso.rings.length - 1];
    const f = hi === lo ? 0 : (y - lo.c[1]) / (hi.c[1] - lo.c[1]);
    const z = lerp(backZ(lo), backZ(hi), f);
    const rad = (i % 2 ? 0.024 : 0.032) * u;
    spine.push(ring([0, y, z], [1, 0, 0], [0, 0, 1], rad, rad * 0.9, 2.2, W(...spineW(y))));
  }
  out.spine = { name: 'spine', material: 'skin', capStart: true, capEnd: true, lod: 'small', rings: spine };

  // ── ribcage: hoops around the chest, from just above the waist to the armpits
  const hoop = (name: string, c: V3, a: number, b: number, tube: number, w: [string, number][]): Part => {
    const rings: Ring[] = [];
    const M = 18;
    for (let i = 0; i <= M; i++) {
      const th = (i / M) * Math.PI * 2;
      const pt: V3 = [c[0] + a * Math.cos(th), c[1], c[2] + b * Math.sin(th)];
      const nrm = Math.hypot(b * Math.cos(th), a * Math.sin(th)) || 1;
      rings.push(ring(pt, [(b * Math.cos(th)) / nrm, 0, (a * Math.sin(th)) / nrm], [0, 1, 0], tube, tube * 0.7, 2, W(...w)));
    }
    return { name, material: 'skin', capStart: true, capEnd: true, lod: 'small', rings };
  };
  const ribs = 6;
  for (let i = 0; i < ribs; i++) {
    const t = i / (ribs - 1);
    const y = lerp(lerp(waist.c[1], chest.c[1], 0.45), lerp(chest.c[1], armpit.c[1], 0.85), t);
    const lo = torso.rings.filter((r) => r.c[1] <= y).pop()!;
    const hi = torso.rings.find((r) => r.c[1] >= y) ?? lo;
    const f = hi === lo ? 0 : (y - lo.c[1]) / (hi.c[1] - lo.c[1]);
    const a = lerp(lo.a, hi.a, f) * lerp(0.86, 0.9, t);
    const b = lerp(lo.b, hi.b, f) * 0.86;
    const z = lerp(lo.c[2], hi.c[2], f);
    out[`rib.${i}`] = hoop('rib', [0, y, z], a, b, 0.014 * u, y < chest.c[1] ? [['Chest', 1]] : [['UpperChest', 1]]);
  }
  // breastbone down the front of the ribcage
  const sternTop = lerp(chest.c[1], armpit.c[1], 0.85);
  const sternLo = lerp(waist.c[1], chest.c[1], 0.55);
  const front = (y: number) => {
    const lo = torso.rings.filter((r) => r.c[1] <= y).pop()!;
    const hi = torso.rings.find((r) => r.c[1] >= y) ?? lo;
    const f = hi === lo ? 0 : (y - lo.c[1]) / (hi.c[1] - lo.c[1]);
    return lerp(lo.c[2] + lo.b, hi.c[2] + hi.b, f) * 0.86;
  };
  out.sternum = {
    name: 'sternum', material: 'skin', capStart: true, capEnd: true, lod: 'small',
    rings: [0, 0.5, 1].map((t) => {
      const y = lerp(sternLo, sternTop, t);
      return ring([0, y, front(y)], [1, 0, 0], [0, 0, 1], 0.03 * u * (t === 1 ? 1.2 : 0.8), 0.012 * u, 2.4, W(['UpperChest', t], ['Chest', 1 - t]));
    }),
  };

  // ── pelvis: the iliac crest as a wide hoop, plus a smaller one lower down
  out.pelvis = hoop('pelvis', [0, hip.c[1] + 0.035 * u, hip.c[2] - hip.b * 0.08], hip.a * 0.8, hip.b * 0.62, 0.03 * u, [['Hips', 1]]);
  out.pelvisLow = hoop('pelvis', [0, hip.c[1] - 0.03 * u, hip.c[2] - hip.b * 0.05], hip.a * 0.55, hip.b * 0.45, 0.022 * u, [['Hips', 1]]);

  // ── collarbones: from the top of the breastbone out to each shoulder
  for (const s of [1, -1] as const) {
    const S = s > 0 ? 'Left' : 'Right';
    const sh = sk.bones[sk.index[`${S}UpperArm`]].world;
    const from: V3 = [s * 0.025 * u, sternTop + 0.01 * u, front(sternTop) * 0.95];
    const to: V3 = [sh[0] * 0.92, sh[1] + 0.01 * u, sh[2] + 0.02 * u];
    const dir: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const len = Math.hypot(...dir);
    const p: V3 = [0, 1, 0];
    const q: V3 = [dir[1] * 0 - dir[2] * 1, dir[2] * 0 - dir[0] * 0, dir[0] * 1 - dir[1] * 0].map((v) => v / len) as V3;
    out[`clavicle.${s > 0 ? 'L' : 'R'}`] = {
      name: 'clavicle', material: 'skin', capStart: true, capEnd: true, lod: 'small',
      rings: [0, 0.5, 1].map((t) => ring([from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t], p, q, 0.014 * u, 0.014 * u, 2, W(['UpperChest', 1 - t * 0.5], [`${S}Shoulder`, t * 0.5]))),
    };
  }
  return out;
}
