/**
 * Garment fit: per outfit slot, nudge, resize and turn what's there, for the shapes and sizes the
 * generator didn't fit well (a cap on a cube head, a helmet too low, boots too narrow).
 *
 * A slot's parts are transformed in the rest pose, before meshing, so the result is skinned and
 * animated like any garment. Hats, hair, beards and masks turn and scale about the head's centre;
 * tops, armour and back gear about the chest; bottoms and belts about the hips; the neck slot about
 * the neck. Pairs (boots, gloves, leg wear) each work about their own centre and mirror: Move X
 * moves both outward, Turn turns both outward, Width widens each.
 *
 * An adjusted garment no longer hides the body under it (nothing is culled), so moving or shrinking
 * it can never open a hole. Default fit = the garment exactly as generated.
 */
import { qChain, qRotate, qx, qy, qz, DEG, V3 } from './math';
import type { Part, Ring } from './loft';
import type { Skeleton } from './skeleton';
import type { CharacterRecipe, SlotId } from './recipe';

export interface GarmentFit {
  /** move (cm): x = toward the character's left (outward for pairs), y = up, z = forward */
  x?: number;
  y?: number;
  z?: number;
  /** overall size and per-axis stretch (%, 100 = as made) */
  size?: number;
  width?: number;
  height?: number;
  depth?: number;
  /** degrees: turn about the vertical, tilt forward, lean to the side (outward for pairs) */
  turn?: number;
  tilt?: number;
  lean?: number;
}

export const FIT_KEYS: { key: keyof GarmentFit; label: string; min: number; max: number; step: number; def: number; unit: string }[] = [
  { key: 'x', label: 'Move X', min: -10, max: 10, step: 0.2, def: 0, unit: 'cm' },
  { key: 'y', label: 'Move Y', min: -10, max: 10, step: 0.2, def: 0, unit: 'cm' },
  { key: 'z', label: 'Move Z', min: -10, max: 10, step: 0.2, def: 0, unit: 'cm' },
  { key: 'size', label: 'Size', min: 70, max: 140, step: 1, def: 100, unit: '%' },
  { key: 'width', label: 'Width', min: 70, max: 140, step: 1, def: 100, unit: '%' },
  { key: 'height', label: 'Height', min: 70, max: 140, step: 1, def: 100, unit: '%' },
  { key: 'depth', label: 'Depth', min: 70, max: 140, step: 1, def: 100, unit: '%' },
  { key: 'turn', label: 'Turn', min: -45, max: 45, step: 1, def: 0, unit: '°' },
  { key: 'tilt', label: 'Tilt', min: -45, max: 45, step: 1, def: 0, unit: '°' },
  { key: 'lean', label: 'Lean', min: -45, max: 45, step: 1, def: 0, unit: '°' },
];

/** true when a fit changes nothing */
export function isDefaultFit(f?: GarmentFit): boolean {
  return !f || FIT_KEYS.every((k) => (f[k.key] ?? k.def) === k.def);
}

const HEAD_SLOTS = new Set(['hair', 'beard', 'head', 'mask']);
const CHEST_SLOTS = new Set(['top', 'armor', 'back']);
const HIP_SLOTS = new Set(['bottom', 'belt']);
const PAIRED = new Set(['feet', 'hands', 'legs']);
/** the body's own parts that share a slot's prefix (the head, the neck) */
const BODY_MATERIALS = new Set(['skin', 'face', 'joint']);

/** does this part belong to the garment in `slot`? */
export function partOfSlot(p: Part, slot: SlotId): boolean {
  return p.name.split('.')[0] === slot && !BODY_MATERIALS.has(p.material);
}

function pivotFor(slot: SlotId, sk: Skeleton): V3 | undefined {
  const d = sk.dims;
  const bone = (n: string) => sk.bones[sk.index[n]].world;
  if (HEAD_SLOTS.has(slot)) {
    const h = bone('Head');
    return [h[0], d.chinY + 0.5 * d.headH, h[2]];
  }
  if (CHEST_SLOTS.has(slot)) return bone('Chest');
  if (HIP_SLOTS.has(slot)) return bone('Hips');
  if (slot === 'neck') return bone('Neck');
  return undefined;
}

/** apply each slot's fit to its parts (parts of slots without a fit are returned as they are) */
export function applyFits(rc: CharacterRecipe, sk: Skeleton, parts: Part[]): Part[] {
  const slots = (Object.keys(rc.outfit) as SlotId[]).filter((s) => s !== 'prop' && !isDefaultFit(rc.outfit[s]?.fit));
  if (!slots.length) return parts;
  return parts.map((p) => {
    const slot = slots.find((s) => partOfSlot(p, s));
    if (!slot) return p;
    const f = rc.outfit[slot]!.fit!;
    let pivot = pivotFor(slot, sk);
    let m = 1;
    if (PAIRED.has(slot) || !pivot) {
      // each of a pair about its own centre, mirrored left/right
      const c = p.rings.reduce<V3>((s, r) => [s[0] + r.c[0], s[1] + r.c[1], s[2] + r.c[2]], [0, 0, 0]).map((v) => v / p.rings.length) as V3;
      pivot = c;
      m = c[0] < -1e-4 ? -1 : 1;
    }
    return transformPart(p, pivot, f, PAIRED.has(slot) ? m : 1);
  });
}

function transformPart(p: Part, pivot: V3, f: GarmentFit, m: number): Part {
  const k = (f.size ?? 100) / 100;
  const S: V3 = [((f.width ?? 100) / 100) * k, ((f.height ?? 100) / 100) * k, ((f.depth ?? 100) / 100) * k];
  const R = qChain(qy(m * (f.turn ?? 0) * DEG), qx((f.tilt ?? 0) * DEG), qz(-m * (f.lean ?? 0) * DEG));
  const off: V3 = [(m * (f.x ?? 0)) / 100, (f.y ?? 0) / 100, (f.z ?? 0) / 100];
  const sc = (v: V3): V3 => [v[0] * S[0], v[1] * S[1], v[2] * S[2]];
  const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
  const nrm = (v: V3): V3 => {
    const l = len(v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const ring = (r: Ring): Ring => {
    const rel = qRotate(R, sc([r.c[0] - pivot[0], r.c[1] - pivot[1], r.c[2] - pivot[2]]));
    const sp = sc(r.p);
    const sq = sc(r.q);
    const P = nrm(qRotate(R, sp));
    const q0 = qRotate(R, sq);
    const dq = q0[0] * P[0] + q0[1] * P[1] + q0[2] * P[2];
    const Q = nrm([q0[0] - P[0] * dq, q0[1] - P[1] * dq, q0[2] - P[2] * dq]);
    const D: V3 = [P[1] * Q[2] - P[2] * Q[1], P[2] * Q[0] - P[0] * Q[2], P[0] * Q[1] - P[1] * Q[0]];
    const kq = len(sq);
    return {
      ...r,
      c: [pivot[0] + rel[0] + off[0], pivot[1] + rel[1] + off[1], pivot[2] + rel[2] + off[2]],
      p: P,
      q: Q,
      d: D,
      a: r.a * len(sp),
      b: r.b * kq,
      ...(r.fb !== undefined ? { fb: r.fb * kq } : {}),
      ...(r.bb !== undefined ? { bb: r.bb * kq } : {}),
    };
  };
  // an adjusted garment no longer hides what's under it
  return { ...p, rings: p.rings.map(ring), spec: undefined };
}
