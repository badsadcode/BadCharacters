/**
 * Recipe → Character: skeleton + skinned mesh primitives (one per material) + face texture +
 * animation clips + optional fat/muscle morph targets. Pure and deterministic.
 */
import { buildClips, Clip } from './anim';
import { buildBody } from './body';
import { skeletonize } from './bones';
import { buildClothing } from './clothing';
import { paintFace, Texture } from './face';
import { paintPattern } from './patterns';
import { subSeed } from './rng';
import { appendMesh, computeNormals, emptyMesh, loftPart, MeshData, Part, simplifyRings, unweld } from './loft';
import { cullHidden } from './shell';
import { add, cross, dot, qRotate, scale, sub, V3 } from './math';
import { addPropBones } from './props';
import { CharacterRecipe, GARMENTS, MaterialKind, SlotId, SLOTS, STYLES } from './recipe';
import { buildSkeleton, computeDims, Skeleton } from './skeleton';
import { weaponClips } from './hold';
import { withInteractions } from './interact';
import { spreadClips } from './spread';
import { plantStationaryFeet } from './ik';
import { twistClips } from './twist';
import { idleFloor, torsoProfile } from './torso';
import { SCULPTED, sculptBody, voxelize } from './sculpt';
import { applyFits } from './fit';
import { SPREAD, sv } from './races';
import { buildWeapon, BuiltWeapon } from '../weapons/badgun';

export interface MaterialDef {
  name: string;
  color: string;
  metallic: number;
  roughness: number;
  /** uses the face texture */
  textured?: boolean;
  /** its own fabric pattern texture */
  texture?: Texture;
  /** pattern id, to pick the texture filter */
  pattern?: string;
  /** emissive map (bioluminescent spots) */
  emissiveTexture?: Texture;
  alpha?: number;
  emissive?: string;
}

export interface MorphTarget {
  name: string;
  /** per primitive: position deltas, normal deltas */
  deltas: { positions: number[]; normals: number[] }[];
}

/** clips that make sense as upper-body layers over locomotion */
export const UPPER_LAYERS = [
  'Wave', 'Talk', 'Eat', 'Drink', 'Point', 'Shrug', 'Clap', 'CrossArms', 'Listen', 'HandsInPockets', 'ScratchHead', 'CheckWatch',
  'Yawn', 'PhoneCall', 'PhoneText', 'Read', 'KnockDoor', 'CarryBagIdle', 'CarryDuffleIdle', 'CarryBoxIdle', 'CarryLantern',
  'RifleAim', 'RifleReady', 'PistolAim', 'PistolReady', 'BowShoot', 'CrossbowShoot', 'Punch',
];

export interface Primitive {
  material: string;
  mesh: MeshData;
  /** with mesh.splitGarments: which separate mesh it belongs to ('body', a slot, 'prop') */
  group?: string;
}

export interface Character {
  recipe: CharacterRecipe;
  skeleton: Skeleton;
  primitives: Primitive[];
  materials: Record<string, MaterialDef>;
  texture: Texture;
  clips: Clip[];
  morphs: MorphTarget[];
  /** the BadGun weapon in the hands, if the recipe has one */
  weapon?: BuiltWeapon;
  /** with mesh.lods: lower-detail versions of the whole character, for distance (level 1, 2) */
  lods?: { level: number; primitives: Primitive[]; triangles: number }[];
  stats: { triangles: number; vertices: number; bones: number; parts: number; /** triangles before hidden-layer culling and ring simplification */ unoptimized: number };
}

const KIND: Record<MaterialKind | 'glass', { metallic: number; roughness: number }> = {
  cloth: { metallic: 0, roughness: 0.92 },
  leather: { metallic: 0, roughness: 0.62 },
  metal: { metallic: 0.85, roughness: 0.38 },
  plastic: { metallic: 0, roughness: 0.45 },
  rubber: { metallic: 0, roughness: 0.7 },
  glass: { metallic: 0, roughness: 0.08 },
};

export const DETAIL = { low: 8, medium: 12, high: 20 } as const;

function materialsFor(rc: CharacterRecipe): Record<string, MaterialDef> {
  const m: Record<string, MaterialDef> = {
    skin: { name: 'Skin', color: rc.body.skin, metallic: 0, roughness: STYLES[rc.style]?.gloss ?? 0.75 },
    joint: { name: 'Joints', color: shade(rc.body.skin, 0.72), metallic: 0, roughness: STYLES[rc.style]?.gloss ?? 0.6 },
    face: { name: 'Face', color: '#ffffff', metallic: 0, roughness: 0.75, textured: true },
    visor: { name: 'Visor', color: '#0b0b0d', metallic: 0.2, roughness: 0.6 },
    tusk: { name: 'Tusk', color: '#ece2c6', metallic: 0, roughness: 0.5 },
    tyre: { name: 'Tyre', color: '#1c1c1c', metallic: 0, roughness: 0.85 },
    divglass: { name: 'DiveGlass', color: '#0c1a22', metallic: 0.2, roughness: 0.08, emissive: '#06222c' },
    lamp: { name: 'Lamp', color: '#222222', metallic: 0, roughness: 0.3, emissive: '#fff2c0' },
    rock: { name: 'Rock', color: shade(rc.body.skin, 0.78), metallic: 0, roughness: 0.9 },
    moss: { name: 'Moss', color: '#5f7d3a', metallic: 0, roughness: 0.95 },
    petal: { name: 'Petals', color: '#f4f1e6', metallic: 0, roughness: 0.8 },
    flowercore: { name: 'FlowerCentre', color: '#f2c230', metallic: 0, roughness: 0.7 },
    leaf: { name: 'Leaves', color: '#6fa040', metallic: 0, roughness: 0.85 },
    heart: { name: 'Heartstone', color: '#3a2a10', metallic: 0, roughness: 0.4, emissive: '#ffcf5a' },
    growth: { name: 'Growth', color: mutantGrowth(rc.body.skin), metallic: 0, roughness: 0.6 },
    horn: { name: 'Horn', color: '#d8cfb4', metallic: 0, roughness: 0.55 },
    visorglow: { name: 'VisorGlow', color: '#0a1a22', metallic: 0.3, roughness: 0.2, emissive: rc.outfit.head?.color2 ?? '#00d0ff' },
    armorglow: { name: 'ArmorGlow', color: '#0a1a22', metallic: 0.3, roughness: 0.3, emissive: rc.outfit.armor?.color2 ?? '#00d0ff' },
    glass: { name: 'Glass', color: '#bfe6ff', ...KIND.glass, alpha: 0.28 },
  };
  for (const slot of Object.keys(rc.outfit) as SlotId[]) {
    const g = rc.outfit[slot];
    const kind = GARMENTS[slot][g.id]?.kind ?? 'cloth';
    m[slot] = { name: `${cap(slot)}_${g.id}`, color: g.color, ...KIND[kind] };
    if (g.pattern && g.pattern !== 'solid') {
      m[slot] = { ...m[slot], name: `${m[slot].name}_${g.pattern}`, color: '#ffffff', texture: paintPattern(g.pattern, g.color, g.color2, subSeed(rc.seed, `pattern.${slot}`)), pattern: g.pattern };
    }
    const accentKind: MaterialKind = kind === 'metal' ? 'metal' : slot === 'feet' ? 'rubber' : kind;
    m[`${slot}.2`] = { name: `${cap(slot)}_${g.id}_accent`, color: g.color2, ...KIND[accentKind] };
    if (slot === 'armor' && g.id === 'hivis') m[`${slot}.2`].roughness = 0.25;
    if (rc.theme === 'scifi' && slot === 'top') m[`${slot}.2`].emissive = g.color2;
  }
  m.hair = { name: 'Hair', color: rc.outfit.hair.color, metallic: 0, roughness: 0.9 };
  m.beard = { name: 'Beard', color: rc.outfit.beard.color, metallic: 0, roughness: 0.9 };
  m.prop = { name: `Prop_${rc.outfit.prop.id}`, color: rc.outfit.prop.color, metallic: 0, roughness: 0.7 };
  m['prop.2'] = { name: `Prop_${rc.outfit.prop.id}_wrap`, color: rc.outfit.prop.color2, metallic: 0, roughness: 0.8 };
  m.fur = { name: 'Fur', color: shade(rc.body.skin, 0.72), metallic: 0, roughness: 0.95 };
  m.eyeglow = { name: 'EyeGlow', color: '#3a2a08', metallic: 0, roughness: 0.4, emissive: '#ffb83a' };
  m.snout = { name: 'Snout', color: '#1a1412', metallic: 0, roughness: 0.35 };
  m['prop.metal'] = { name: 'Steel', color: '#c8ccd2', ...KIND.metal };
  m['prop.dark'] = { name: 'Dark', color: '#141210', metallic: 0, roughness: 0.4 };
  // the first PlayStation's 15-bit colour: 5 bits per channel
  if (STYLES[rc.style]?.palette15) for (const k of Object.keys(m)) m[k] = { ...m[k], color: to15bit(m[k].color), ...(m[k].emissive ? { emissive: to15bit(m[k].emissive!) } : {}) };
  return m;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** a darker (k < 1) or lighter (k > 1) version of a colour */
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v * k)).toString(16).padStart(2, '0')).join('');
}
/** growths: the skin tone, angrier */
function mutantGrowth(skin: string) {
  const n = parseInt(skin.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v * [0.78, 0.86, 0.66][i]));
  return '#' + c.map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('');
}

/** every part, before culling and simplification */
export function buildRawParts(rc: CharacterRecipe, sk: Skeleton): Part[] {
  const body = buildBody(rc, sk);
  // each slot's fit (moved, resized, turned to suit this body), if any
  const cloth = applyFits(rc, sk, buildClothing(rc, sk, body));
  // skeletons: the clothes were cut from the living body above; now strip the flesh
  return [...Object.values(sk.dims.skull ? skeletonize(body, sk) : body), ...cloth];
}

/** geometric tolerance for ring simplification, per detail level (metres per body unit) */
const SIMPLIFY = { low: 0.006, medium: 0.0022, high: 0.0008 } as const;

/**
 * The parts that actually get meshed: hidden stretches culled, redundant rings dropped.
 * `masks` (kept ring indices per part) can be passed in so morph variants share topology.
 */
/** visible joints (mannequin balls, toy pegs) only show where no garment covers that spot of the limb */
const JOINT_SPOTS: Record<string, [string, string]> = {
  neck: ['neck', 'low'],
  shoulder: ['arm', 'shoulder'],
  elbow: ['arm', 'elbow'],
  wrist: ['arm', 'wrist'],
  hip: ['leg', 'top'],
  knee: ['leg', 'knee'],
  ankle: ['leg', 'ankle'],
};
function hideCoveredJoints(parts: Part[]): Part[] {
  const byId = new Map(parts.filter((p) => p.id).map((p) => [p.id!, p]));
  return parts.filter((p) => {
    if (!p.name.startsWith('joint.')) return true;
    const [, spot, side] = p.name.split('.');
    const [limb, tag] = JOINT_SPOTS[spot] ?? [];
    if (!limb) return true;
    const src = limb === 'neck' ? 'neck' : `${limb}.${side === 'Left' ? 'L' : 'R'}`;
    const body = byId.get(src);
    if (!body) return true;
    const k = body.rings.findIndex((r) => r.tag === tag);
    return !parts.some((q) => q.spec && !q.spec.body && q.spec.src === src && q.spec.k0 <= k + 0.3 && q.spec.k1 >= k - 0.3);
  });
}

export function buildParts(rc: CharacterRecipe, sk: Skeleton, masks?: number[][], raw?: Part[], tolScale = 1): { parts: Part[]; masks: number[][] } {
  // separate clothes: keep the body whole under them (a game may take the jacket off)
  const all = raw ?? buildRawParts(rc, sk);
  const parts = rc.mesh.splitGarments ? all : cullHidden(hideCoveredJoints(all));
  const tol = SIMPLIFY[rc.mesh.detail] * sk.dims.u * (STYLES[rc.style]?.simplify ?? 1) * tolScale;
  const outMasks: number[][] = [];
  const out = parts.map((p, i) => {
    let keep = masks?.[i];
    if (!keep || keep[keep.length - 1] !== p.rings.length - 1) keep = p.lod === 'box' ? p.rings.map((_, k) => k) : simplifyRings(p.rings, tol);
    outMasks.push(keep);
    return keep.length === p.rings.length ? p : { ...p, rings: keep.map((k) => p.rings[k]), vertexWeights: p.vertexWeights && ((ri: number, xn: number, yn: number, r: Part['rings'][number]) => p.vertexWeights!(keep![ri], xn, yn, r)) };
  });
  return { parts: out, masks: outMasks };
}

/** sides around each ring for a part, from the detail level and the part's size class */
export function sidesFor(p: Part, K: number): number {
  if (p.sides) return p.sides;
  if (p.lod === 'box' || p.section === 'box') return 4;
  if (p.bevel) return 8;
  if (p.lod === 'small') return K >= 20 ? 12 : K >= 12 ? 8 : K >= 8 ? 6 : 4;
  // near-boxy cross-sections: extra sides would only sit on flat faces
  const n = p.rings.reduce((s, r) => s + r.n, 0) / p.rings.length;
  if (n >= 7) return K >= 20 ? 12 : Math.min(K, 8);
  return K;
}

/** which mesh a part goes in when clothes are split: its slot, 'prop', or the body */
export function garmentGroup(name: string): string {
  const g = name.split('.')[0];
  return (SLOTS as string[]).includes(g) || g === 'prop' ? g : 'body';
}

function meshesFor(parts: Part[], K: number, bevel = 0, section?: 'box', split = false): Map<string, MeshData> {
  const by = new Map<string, MeshData>();
  for (const p0 of parts) {
    // Boxy style: every body part, garment and hat gets the bevelled-box profile (props stay round)
    const keepRound = p0.lod === 'box' || /^prop|^glass/.test(p0.material);
    const p = keepRound ? p0 : section ? { ...p0, section } : bevel ? { ...p0, bevel } : p0;
    const key = split ? `${garmentGroup(p0.name)}|${p.material}` : p.material;
    if (!by.has(key)) by.set(key, emptyMesh());
    const m = emptyMesh();
    loftPart(p, sidesFor(p, K), m);
    // boxes get hard edges; everything else is smooth within the part
    if (p.lod === 'box' || p.section === 'box') appendMesh(by.get(key)!, unweld(m));
    else {
      computeNormals(m);
      appendMesh(by.get(key)!, m);
    }
  }
  return by;
}

/**
 * Gear sockets are first placed from the body measurements; this moves each one onto the real
 * skin (the unclothed body, as meshed), 1 cm out along its +Z, so it sits right on every style.
 */
function snapGearSockets(sk: Skeleton, raw: Part[], K: number, bevel: number, section?: 'box') {
  const gear = sk.sockets.filter((s) => (s.rot || s.snap) && !s.name.includes('Hand'));
  if (!gear.length) return;
  const skin = raw.filter((p) => p.material === 'skin' || p.material === 'face');
  const tris: V3[][] = [];
  for (const m of meshesFor(skin, Math.min(K, 12), bevel, section).values()) {
    const P = m.positions;
    const I = m.indices;
    for (let i = 0; i < I.length; i += 3) tris.push([0, 1, 2].map((k) => [P[I[i + k] * 3], P[I[i + k] * 3 + 1], P[I[i + k] * 3 + 2]] as V3));
  }
  const margin = 0.01 * sk.dims.u;
  for (const s of gear) {
    const n = s.snap ?? qRotate(s.rot!, [0, 0, 1]);
    // from 40 cm out, straight back in: the first skin hit, never further than 8 cm from the estimate
    // (nudged off the centre line: rings have a seam there, and a ray down a seam can slip through)
    const o = add(add(s.world, scale(n, 0.4)), [0.0013, 0.0007, 0]);
    const dir = scale(n, -1);
    let tmin = Infinity;
    for (const [a, b, c] of tris) {
      const e1 = sub(b, a);
      const e2 = sub(c, a);
      const pv = cross(dir, e2);
      const det = dot(e1, pv);
      if (Math.abs(det) < 1e-12) continue;
      const tv = sub(o, a);
      const uu = dot(tv, pv) / det;
      if (uu < 0 || uu > 1) continue;
      const qv = cross(tv, e1);
      const vv = dot(dir, qv) / det;
      if (vv < 0 || uu + vv > 1) continue;
      const t = dot(e2, qv) / det;
      if (t > 0 && t < tmin) tmin = t;
    }
    if (Math.abs(tmin - 0.4) < 0.08) s.world = add(add(o, scale(dir, tmin - margin)), [-0.0013, -0.0007, 0]);
  }
}

export function generateCharacter(recipe: CharacterRecipe): Character {
  // a real weapon in the hands replaces the outfit's own hand prop (staff, rifle...)
  const rc: CharacterRecipe = recipe.weapon && recipe.outfit.prop ? { ...recipe, outfit: { ...recipe.outfit, prop: { ...recipe.outfit.prop, id: 'none' } } } : recipe;
  const sk = buildSkeleton(rc);
  addPropBones(rc, sk);
  // a style with a polygon budget (PS1) caps the sides whatever the detail setting
  const K = Math.min(DETAIL[rc.mesh.detail] ?? 12, STYLES[rc.style]?.sides ?? Infinity);
  const raw = buildRawParts(rc, sk);
  const { parts, masks } = buildParts(rc, sk, undefined, raw);
  const bevel = STYLES[rc.style]?.bevel ?? 0;
  const section = STYLES[rc.style]?.section;
  snapGearSockets(sk, raw, K, bevel, section);
  const split = !!rc.mesh.splitGarments;
  // sculpted style: the body parts melt into one seamless surface; clothes and small bits stay lofted
  const sculpt = STYLES[rc.style]?.sculpt;
  const sculptCell = (scale: number) => ({ low: 0.016, medium: 0.011, high: 0.008 }[rc.mesh.detail] ?? 0.011) * sk.dims.H * scale;
  const sculpted = (ps: Part[], cell: number, split2: boolean) => {
    const by2 = meshesFor(ps.filter((p) => !SCULPTED.has(p.name)), K, bevel, section, split2);
    const body = raw.filter((p) => SCULPTED.has(p.name));
    // (a little inside the parts' outline: clothes are cut from those parts, the melted joins are fuller)
    for (const [mat, m] of sculptBody(body, { cell, blend: sculpt! * sk.dims.H, inset: 0.005 * sk.dims.H })) {
      const key = split2 ? `body|${mat}` : mat;
      if (!by2.has(key)) by2.set(key, emptyMesh());
      appendMesh(by2.get(key)!, m);
    }
    return by2;
  };
  // voxel art: the body and its clothes filled into cubes; hand props stay as they are
  const voxel = STYLES[rc.style]?.voxel;
  const voxelSize = (scale: number) => (sk.dims.H / (voxel! * ({ low: 0.72, medium: 1, high: 1.36 }[rc.mesh.detail] ?? 1))) * scale;
  const voxels = (ps: Part[], size: number, split2: boolean) => {
    const isProp = (p: Part) => garmentGroup(p.name) === 'prop' || /^prop/.test(p.material);
    const by2 = meshesFor(ps.filter(isProp), K, bevel, section, split2);
    const body = raw.filter((p) => garmentGroup(p.name) === 'body' && p.material !== 'joint');
    const cloth = raw.filter((p) => garmentGroup(p.name) !== 'body' && !isProp(p));
    for (const [mat, m] of voxelize([...body, ...cloth], { size, bodyCount: body.length, hairFrom: true })) {
      const key = split2 ? `body|${mat}` : mat;
      if (!by2.has(key)) by2.set(key, emptyMesh());
      appendMesh(by2.get(key)!, m);
    }
    return by2;
  };
  const by = voxel ? voxels(parts, voxelSize(1), split) : sculpt ? sculpted(parts, sculptCell(1), split) : meshesFor(parts, K, bevel, section, split);
  const order = [...by.keys()];

  // morph targets: rebuild with fat/muscle pushed to the extremes, on the SAME skeleton
  let morphs: MorphTarget[] = [];
  // (a sculpted surface doesn't keep its vertices when the body changes: no blend shapes)
  if (rc.mesh.morphs && !sculpt && !voxel) {
    const variants: [string, Partial<CharacterRecipe['body']>][] = [
      ['Fat+', { fat: 1 }],
      ['Fat-', { fat: 0 }],
      ['Muscle+', { muscle: 1 }],
      ['Muscle-', { muscle: 0 }],
    ];
    for (const [name, patch] of variants) {
      const vr: CharacterRecipe = { ...rc, body: { ...rc.body, ...patch } };
      const vsk: Skeleton = { ...sk, dims: { ...computeDims(vr), armDir: sk.dims.armDir } };
      const vby = meshesFor(buildParts(vr, vsk, masks).parts, K, bevel, section, split);
      const deltas = order.map((mat) => {
        const a = by.get(mat)!;
        const b = vby.get(mat);
        if (!b || b.positions.length !== a.positions.length) return null;
        return { positions: b.positions.map((x, i) => x - a.positions[i]), normals: b.normals.map((x, i) => x - a.normals[i]) };
      });
      if (deltas.every(Boolean)) morphs.push({ name, deltas: deltas as MorphTarget['deltas'] });
    }
    // drop targets that do nothing (e.g. Fat+ on an already maximally fat character)
    morphs = morphs.filter((m) => m.deltas.some((d) => d.positions.some((x) => Math.abs(x) > 1e-5)));
  }

  let primitives: Primitive[] = order.map((key) => (split ? { material: key.split('|')[1], group: key.split('|')[0], mesh: by.get(key)! } : { material: key, mesh: by.get(key)! }));
  if (rc.mesh.shading === 'flat') {
    // faceted look: unweld; morph deltas are unwelded the same way
    primitives = primitives.map((p, pi) => {
      const flat = unweld(p.mesh);
      for (const mt of morphs) {
        const src = mt.deltas[pi];
        const pos: number[] = [];
        const nrm: number[] = [];
        for (const i of p.mesh.indices) {
          pos.push(src.positions[i * 3], src.positions[i * 3 + 1], src.positions[i * 3 + 2]);
          nrm.push(0, 0, 0);
        }
        mt.deltas[pi] = { positions: pos, normals: nrm };
      }
      return { ...p, mesh: flat };
    });
  }

  const materials = materialsFor(rc);
  const body = buildBody(rc, sk);
  const face = paintFace(rc.face, rc.body.skin, sk.dims, body.head, rc.outfit.beard);
  // chunky pixels (PS1): each block of texels takes the colour at its centre
  const texture = STYLES[rc.style]?.pixelFace ? pixelate(face, STYLES[rc.style]!.pixelFace!) : face;
  const triangles = primitives.reduce((s, p) => s + p.mesh.indices.length / 3, 0);
  const unoptimized = buildRawParts(rc, sk).reduce((s, p) => {
    const k = sidesFor(p, K);
    return s + (p.rings.length - 1) * k * 2 + ((p.capStart ? 1 : 0) + (p.capEnd ? 1 : 0)) * k;
  }, 0);
  const vertices = primitives.reduce((s, p) => s + p.mesh.positions.length / 3, 0);
  // arm room: tool and fighting clips keep the arms out of the body as it really is (measured from
  // the mesh, clothes included); off = the clips as they were
  const torso = rc.mesh.armRoom !== false ? torsoProfile(sk, primitives.map((p) => p.mesh)) : undefined;
  const baseClips = buildClips(sk, { rightHandProp: rc.outfit.prop?.id });
  if (torso) idleFloor(sk, torso, baseClips.find((c) => c.name === 'Idle')!);
  let clips = withInteractions(sk, baseClips, torso);
  // arm / leg spread: hanging limbs swing out so they don't pass through wide bodies (0 = as built)
  clips = spreadClips(sk, clips, SPREAD.arms * sv(rc.body.shape, 'armSpread'), SPREAD.legs * sv(rc.body.shape, 'legSpread'));
  // hips and torso turn toward the hands in work / fighting clips (hands and feet stay put); off = as they were
  if (rc.mesh.bodyTwist !== false) clips = twistClips(sk, clips, torso);
  // feet that should stay put stay put (no sliding while the hips sway); off = the clips as they were
  if (rc.mesh.plantFeet !== false) clips = plantStationaryFeet(sk, clips);
  const weapon = recipe.weapon ? buildWeapon(recipe.weapon) : undefined;
  if (weapon) {
    // the weapon's own aim / ready clips replace the generic ones (same names) or join them
    const wc = weaponClips(sk, clips, weapon.hold);
    const names = new Set(wc.map((c) => c.name));
    const rest = clips.filter((c) => !names.has(c.name) && c.name !== 'RestPose');
    clips = [...rest, ...wc, ...clips.filter((c) => c.name === 'RestPose')];
  }
  if (rc.mesh.upperLayers) {
    // upper-body layers: the same motion, spine and up only, to play over any walk or run
    const byName = new Map(clips.map((c) => [c.name, c]));
    const layers = UPPER_LAYERS.filter((n) => byName.has(n)).map((n) => ({ ...byName.get(n)!, name: `Upper_${n}`, mask: 'upper' as const }));
    const rest = clips.filter((c) => c.name === 'RestPose');
    clips = [...clips.filter((c) => c.name !== 'RestPose'), ...layers, ...rest];
  }
  // LODs: the whole character again with fewer sides, coarser rings, and (far away) no small bits
  let lods: Character['lods'];
  if (rc.mesh.lods) {
    const flat = { ...rc, mesh: { ...rc.mesh, splitGarments: false } };
    lods = [
      { level: 1, sides: Math.max(5, Math.round(K * 0.55)), tol: 4, small: Infinity },
      { level: 2, sides: 4, tol: 14, small: 0.02 * sk.dims.u },
    ].map((L) => {
      let ps = buildParts(flat, sk, undefined, raw, L.tol).parts;
      // far away: buttons, claws, eyes and other little things go
      if (L.small < Infinity) ps = ps.filter((p) => p.lod !== 'small' || Math.max(...p.rings.map((r) => Math.max(r.a, r.b))) > L.small);
      const lby = voxel ? voxels(ps, voxelSize(L.level === 1 ? 1.5 : 2.2), false) : sculpt ? sculpted(ps, sculptCell(L.level === 1 ? 1.7 : 2.8), false) : meshesFor(ps, L.sides, bevel, section);
      const prims = [...lby.entries()].map(([material, mesh]) => ({ material, mesh: rc.mesh.shading === 'flat' ? unweld(mesh) : mesh }));
      return { level: L.level, primitives: prims, triangles: prims.reduce((n, p) => n + p.mesh.indices.length / 3, 0) };
    });
  }
  return {
    recipe,
    skeleton: sk,
    primitives,
    materials,
    texture,
    clips,
    weapon,
    morphs,
    ...(lods ? { lods } : {}),
    stats: { triangles, vertices, bones: sk.bones.length, parts: parts.length, unoptimized },
  };
}

/** snap a #rrggbb colour to 5 bits per channel */
function to15bit(hex: string): string {
  const v = parseInt(hex.slice(1, 7), 16);
  const q = (c: number) => Math.round((Math.round((c / 255) * 31) / 31) * 255);
  const r = q((v >> 16) & 255);
  const g = q((v >> 8) & 255);
  const b = q(v & 255);
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
}

/** blocky texture: each `k`×`k` block takes the colour at its centre (same size, so UVs still fit) */
function pixelate(t: Texture, k: number): Texture {
  const rgba = new Uint8Array(t.rgba.length);
  for (let y = 0; y < t.height; y++)
    for (let x = 0; x < t.width; x++) {
      const sx = Math.min(t.width - 1, Math.floor(x / k) * k + (k >> 1));
      const sy = Math.min(t.height - 1, Math.floor(y / k) * k + (k >> 1));
      const s = (sy * t.width + sx) * 4;
      const d = (y * t.width + x) * 4;
      for (let c = 0; c < 4; c++) rgba[d + c] = t.rgba[s + c];
    }
  return { ...t, rgba };
}
