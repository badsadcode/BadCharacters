/**
 * Your own models on a character: hair, beards, hats, masks, pouches, armour, a coat.
 *
 * Three ways to attach one:
 * - `bone`   rigid, stays exactly where you modelled it (model it around an exported character in
 *            Blender, at the same scale) and follows one bone. Best for hair, beards, hats, masks.
 * - `socket` rigid, the model's origin goes on a socket (Socket_LeftThighOuter, Socket_Chin…).
 *            Best for items modelled at the origin: pouches, holsters, glasses, a pipe.
 * - `wear`   skinned: every vertex takes the skin weights of the nearest point of the character,
 *            so it bends at the elbows, knees and waist like the clothes do. Best for coats,
 *            trousers, capes, long hair down the back.
 *
 * Each has an offset, a turn and a scale on top. The model bytes live in an asset registry (the
 * studio keeps them in the browser); a recipe only refers to them by id.
 */
import type { Quat, V3 } from './math';
import type { Skeleton } from './skeleton';

export type AttachMode = 'bone' | 'socket' | 'wear';

export interface Attachment {
  /** asset id (see registerAsset) */
  asset: string;
  /** shown in the studio and used for the node name */
  name: string;
  mode: AttachMode;
  /** bone mode: the bone it follows; socket mode: the socket */
  target?: string;
  /** metres (character space for bone / wear, socket space for socket) */
  offset: V3;
  /** degrees, applied X then Y then Z */
  turn: V3;
  scale: number;
  hidden?: boolean;
}

// ───────────────────────────────────────────────────────── assets
const ASSETS = new Map<string, { name: string; bytes: Uint8Array }>();

/** a short content hash, so the same file always gets the same id */
export function assetId(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 16777619);
    h2 = Math.imul(h2 ^ bytes[i], 2246822519);
  }
  return `a${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}${bytes.length.toString(36)}`;
}
export function registerAsset(bytes: Uint8Array, name = 'model'): string {
  const id = assetId(bytes);
  if (!ASSETS.has(id)) ASSETS.set(id, { name, bytes });
  return id;
}
export const getAsset = (id: string) => ASSETS.get(id);
export const hasAsset = (id: string) => ASSETS.has(id);
export const assetIds = () => [...ASSETS.keys()];

// ───────────────────────────────────────────────────────── transforms
/** X then Y then Z, degrees → quaternion [x, y, z, w] */
export function eulerQuat(t: V3): Quat {
  const [x, y, z] = t.map((v) => (v * Math.PI) / 360);
  const qx: Quat = [Math.sin(x), 0, 0, Math.cos(x)];
  const qy: Quat = [0, Math.sin(y), 0, Math.cos(y)];
  const qz: Quat = [0, 0, Math.sin(z), Math.cos(z)];
  const mul = (a: Quat, b: Quat): Quat => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  return mul(qz, mul(qy, qx));
}

/** the bone an in-place model most likely belongs to: the one nearest its centre */
export function nearestBone(sk: Skeleton, centre: V3): string {
  let best = 'Head';
  let bd = Infinity;
  for (const b of sk.bones) {
    if (b.name === 'Root') continue;
    const d = Math.hypot(b.world[0] - centre[0], b.world[1] - centre[1], b.world[2] - centre[2]);
    if (d < bd) {
      bd = d;
      best = b.name;
    }
  }
  return best;
}

export const defaultAttachment = (asset: string, name: string, mode: AttachMode = 'bone', target?: string): Attachment => ({
  asset,
  name,
  mode,
  target,
  offset: [0, 0, 0],
  turn: [0, 0, 0],
  scale: 1,
});
