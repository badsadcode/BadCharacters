/**
 * Monster features for humanoid races: snouts, tails, claws and fur. They hang off the same 25
 * bones (a tail follows the hips), so every monster plays every animation.
 */
import type { PartMap } from './body';
import { weightsOf } from './body';
import { Part, ring, Ring } from './loft';
import { add, norm, scale, sub, V3 } from './math';
import type { Race } from './races';
import { Rng, subSeed } from './rng';
import type { Skeleton } from './skeleton';

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];

/** a frame (p, q) perpendicular to a direction */
function frame(dir: V3): { p: V3; q: V3 } {
  const ref: V3 = Math.abs(dir[1]) < 0.9 ? Y : X;
  const p = norm([ref[1] * dir[2] - ref[2] * dir[1], ref[2] * dir[0] - ref[0] * dir[2], ref[0] * dir[1] - ref[1] * dir[0]]);
  const q = norm([dir[1] * p[2] - dir[2] * p[1], dir[2] * p[0] - dir[0] * p[2], dir[0] * p[1] - dir[1] * p[0]]);
  return { p, q };
}
/** a tapering tube through points */
function path(name: string, material: string, pts: V3[], radii: number[], w: ReturnType<typeof weightsOf>, n = 2.4, flat = 1): Part {
  const rings: Ring[] = pts.map((P, i) => {
    const dir = norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
    const { p, q } = frame(dir);
    return ring(P, p, q, radii[i], radii[i] * flat, n, w);
  });
  return { name, material, capStart: true, capEnd: true, lod: 'small', rings };
}

export function monsterParts(parts: PartMap, sk: Skeleton, race: Race, seed: number) {
  const d = sk.dims;
  const u = d.u;
  const W = (...p: [string, number][]) => weightsOf(sk, ...p);
  const hw = W(['Head', 1]);

  // ── snout: a muzzle out of the lower face, a dark nose at the tip, a lower jaw under it
  if (race.muzzle) {
    delete parts.nose;
    const L = race.muzzle * d.headHD * 1.5;
    const y0 = d.chinY + 0.33 * d.headH;
    const z0 = d.headHD * 0.7;
    const w0 = d.headHW * 0.55;
    const h0 = 0.3 * d.headH;
    const droop = -0.05 * d.headH;
    const R = (t: number, kw: number, kh: number) => ring([0, y0 + droop * t * t, z0 + L * t], X, Y, w0 * kw, h0 * kh, 2.4, hw);
    parts.muzzle = { name: 'muzzle', material: 'skin', capStart: true, capEnd: true, rings: [R(0, 1, 1), R(0.35, 0.82, 0.8), R(0.75, 0.6, 0.6), R(1, 0.48, 0.5)] };
    parts.muzzleNose = { name: 'muzzle.nose', material: 'snout', capStart: true, capEnd: true, lod: 'small', rings: [0, 1].map((t) => ring([0, y0 + droop + h0 * 0.28, z0 + L * (0.97 + 0.06 * t)], X, Y, w0 * 0.3 * (1 - 0.3 * t), h0 * 0.22 * (1 - 0.3 * t), 2.2, hw)) };
    const jy = y0 - h0 * 0.75;
    parts.jaw = { name: 'jaw', material: 'skin', capStart: true, capEnd: true, rings: [0, 0.5, 0.9].map((t) => ring([0, jy + 0.02 * d.headH * t, z0 * 0.9 + L * 0.85 * t], X, Y, w0 * (0.85 - 0.4 * t), h0 * (0.45 - 0.2 * t), 2.4, hw)) };
    // a pair of fangs over the lower lip
    for (const s of [1, -1]) {
      const b: V3 = [s * w0 * 0.42, y0 - h0 * 0.35, z0 + L * 0.8];
      parts[`fang.${s}`] = path(`fang`, 'tusk', [b, add(b, [0, -0.06 * d.headH, 0.005 * u]), add(b, [0, -0.1 * d.headH, 0.008 * u])], [0.018 * d.headH, 0.012 * d.headH, 0.002 * d.headH], hw, 2.2);
    }
  }

  // ── tail: out from the base of the spine, back and down, curling up at the tip
  if (race.tail) {
    const torso = parts.torso;
    const hip = torso?.rings.find((r) => r.tag === 'hip');
    const back = hip ? hip.c[2] - hip.b * 0.95 : -0.1 * u;
    const L = race.tail * u;
    const b: V3 = [0, d.hipY + 0.04 * u, back];
    const pts: V3[] = [];
    const radii: number[] = [];
    const N = 7;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      pts.push(add(b, [0, -L * (0.55 * t - 0.25 * t * t * t), -L * (0.75 * t)]));
      radii.push((race.tailRoot ?? 0.06) * u * (1 - 0.85 * t) + 0.004 * u);
    }
    parts.tail = path('tail', 'skin', pts, radii, W(['Hips', 1]), 2.3);
  }

  // ── claws: on the fingertips and toes
  if (race.claws) {
    for (const s of [1, -1]) {
      const S = s > 0 ? 'Left' : 'Right';
      const side = s > 0 ? 'L' : 'R';
      const hand = parts[`hand.${side}`];
      const tip = hand?.rings.find((r) => r.tag === 'tips') ?? hand?.rings[hand.rings.length - 2];
      if (tip) {
        const dir = tip.d;
        for (let i = 0; i < 4; i++) {
          const off = scale(tip.p, ((i - 1.5) / 1.5) * tip.a * 0.75);
          const b = add(add(tip.c, off), scale(dir, tip.b * 0.2));
          parts[`claw.${side}.${i}`] = path('claw', 'tusk', [b, add(b, add(scale(dir, 0.03 * u), scale(tip.q, -0.008 * u))), add(b, add(scale(dir, 0.05 * u), scale(tip.q, -0.02 * u)))], [0.006 * u, 0.004 * u, 0.0008 * u], W([`${S}Hand`, 1]), 2.2);
        }
      }
      const foot = parts[`foot.${side}`];
      const toe = foot?.rings.find((r) => r.tag === 'toes');
      if (toe) {
        for (let i = 0; i < 3; i++) {
          const b: V3 = [toe.c[0] + ((i - 1) / 1) * toe.a * 0.55, toe.c[1] - toe.b * 0.2, toe.c[2] + d.footLen * 0.2];
          parts[`toeclaw.${side}.${i}`] = path('claw', 'tusk', [b, add(b, [0, -0.004 * u, 0.03 * u]), add(b, [0, -0.012 * u, 0.045 * u])], [0.007 * u, 0.005 * u, 0.001 * u], W([`${S}Foot`, 1]), 2.2);
        }
      }
    }
  }

  // ── fur: tufts on the shoulders, upper back, forearms and calves
  if (race.fur) {
    const r = new Rng(subSeed(seed, 'fur'));
    const tuft = (name: string, bone: string, c: V3, dir: V3, len: number) => {
      parts[name] = path('fur', 'fur', [c, add(c, scale(dir, len * 0.5)), add(c, scale(dir, len))], [0.03 * u, 0.018 * u, 0.002 * u], W([bone, 1]), 2.2);
    };
    const back = -d.chestHD * 0.95;
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * d.chestHW * 0.22;
      tuft(`fur.back.${i}`, 'UpperChest', [x, d.neckBaseY - 0.03 * u - Math.abs(i - 3) * 0.015 * u, back], norm([x * 2, 0.6, -1]), (0.09 + 0.04 * r.next()) * u);
    }
    for (const s of [1, -1]) {
      const S = s > 0 ? 'Left' : 'Right';
      const side = s > 0 ? 'L' : 'R';
      const sh = sk.bones[sk.index[`${S}UpperArm`]].world;
      for (let i = 0; i < 3; i++) tuft(`fur.sh.${side}.${i}`, 'UpperChest', [sh[0] * (0.75 + 0.1 * i), sh[1] + 0.03 * u, -0.02 * u + i * 0.02 * u], norm([s * 0.6, 1, -0.3]), (0.05 + 0.02 * r.next()) * u);
      const el = sk.bones[sk.index[`${S}LowerArm`]].world;
      const wr = sk.bones[sk.index[`${S}Hand`]].world;
      const mid: V3 = [(el[0] + wr[0]) / 2, (el[1] + wr[1]) / 2, (el[2] + wr[2]) / 2];
      tuft(`fur.arm.${side}`, `${S}LowerArm`, add(mid, [0, -d.foreArmR * 0.9, 0]), norm([s * 0.3, -1, -0.5]), 0.05 * u);
      const kn = sk.bones[sk.index[`${S}LowerLeg`]].world;
      tuft(`fur.calf.${side}`, `${S}LowerLeg`, [kn[0], kn[1] - 0.12 * u, -d.calfR * 0.9], norm([0, -0.4, -1]), 0.05 * u);
    }
  }
}
