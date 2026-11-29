/**
 * Proportions → skeleton. All landmark maths lives here so body, clothing, rig and animation
 * agree on where every joint is.
 *
 * Conventions (documented in docs/RIG.md):
 *  - metres, +Y up, character faces +Z, character's LEFT is +X, feet on y = 0
 *  - every bone's rest rotation is identity; bones are pure translations from their parent
 *  - bone names are Unity HumanBodyBones names, so humanoid auto-mapping works out of the box
 */
import { add, clamp, lerp, norm, scale, V3 } from './math';
import { CharacterRecipe, STYLES } from './recipe';
import { EarShape, RACES, sv } from './races';
import { Rng, subSeed } from './rng';
import { frameMap, handToolFrame, handWeaponFrame } from './hold';

export interface Bone {
  name: string;
  parent: number; // -1 for root
  /** rest position in world space */
  world: V3;
}

export interface Socket {
  name: string;
  bone: string;
  world: V3;
  /** orientation (world, rest pose); unset = aligned with the bone (identity) */
  rot?: [number, number, number, number];
  /** surface sockets with character-aligned axes: the direction they're snapped onto the skin along */
  snap?: V3;
}

/** Every number the mesh builders need, in metres. */
export interface Dims {
  H: number;
  u: number; // body unit (1 ≈ a realistic 1.8 m adult)
  headH: number;
  headHW: number;
  headHD: number;
  chinY: number;
  neckBaseY: number;
  neckR: number;
  hipY: number;
  torsoLen: number;
  shoulderY: number;
  shoulderX: number;
  shoulderHW: number;
  chestHW: number;
  chestHD: number;
  waistHW: number;
  waistHD: number;
  hipHW: number;
  hipHD: number;
  belly: number;
  breast: number;
  pecs: number;
  butt: number;
  hipJX: number;
  kneeY: number;
  ankleY: number;
  thighR: number;
  midThighR: number;
  kneeR: number;
  calfR: number;
  ankleR: number;
  footLen: number;
  footHW: number;
  armDir: V3; // rest direction of the LEFT arm
  upperArmLen: number;
  foreArmLen: number;
  handLen: number;
  handHW: number;
  handHT: number;
  deltR: number;
  upperArmR: number;
  elbowR: number;
  foreArmR: number;
  wristR: number;
  /** superellipse exponent: 2 = ellipse, big = box */
  n: number;
  eyeLine: number;
  faceScale: number;
  /** race & fine-slider extras */
  jaw: number;
  /** head shape, -1 … 1 each (0 = the style's own head): see races.ts SHAPE_SLIDERS */
  headShape: { chin: number; cheeks: number; brow: number; skullTop: number; skullBack: number; taper: number };
  ears: EarShape;
  earScale: number;
  noseScale: number;
  tusks: boolean;
  hunch: number;
  eyeSize: number;
  eyeSpacing: number;
  mouthWidth: number;
  /** per-side arm bulk (mutants: one arm went to the gym) */
  armL: number;
  armR: number;
  mutant: boolean;
  /** a skeleton: the head is a skull */
  skull: boolean;
}

export interface Skeleton {
  bones: Bone[];
  sockets: Socket[];
  dims: Dims;
  index: Record<string, number>;
  /** bone carrying the Pose.hips translation (default 'Hips'; creatures use 'Body') */
  moveBone?: string;
}

export function computeDims(rc: CharacterRecipe): Dims {
  const st = STYLES[rc.style];
  const b = rc.body;
  const g = clamp(b.gender);
  const m = clamp(b.muscle);
  const f = clamp(b.fat);
  const H = b.height;
  const race = RACES[b.race ?? 'human'] ?? RACES.human;
  // newer styles soften how much a race's bulk stacks on the style's own thickness
  // (styles without raceBlend keep the original, full multiplication: unchanged output)
  const rb = st.raceBlend;
  const R = (x: number) => (rb === undefined ? x : 1 + (x - 1) * rb);
  const sh = b.shape;
  const k = (key: Parameters<typeof sv>[1], amt: number) => 1 + amt * sv(sh, key);
  // head height ↔ width: a longer head is narrower for the same size, so it isn't just bigger
  const headLong = k('headLength', 0.14);
  const headH = (H / (st.headsTall * R(race.headsTall))) * b.headScale * headLong;
  const neckLen = st.neck * headH * race.neckLen * k('neckLength', 0.6);
  const chinY = H - headH;
  const neckBaseY = chinY - neckLen;
  const bodyRest = neckBaseY;
  const u = bodyRest / 1.49;
  const legLen = bodyRest * Math.min(0.72, st.legFrac * race.legFrac) * (1 + 0.08 * b.legLength);
  const hipY = legLen;
  const torsoLen = neckBaseY - hipY;
  const T = st.torso * R(race.torso);
  const L = st.leg * R(race.leg) * k('legThickness', 0.25);
  const A = st.arm * R(race.arm) * k('armThickness', 0.25);
  // `def` flattens anatomical taper toward the limb's average for blocky styles
  const def = (avg: number, x: number) => lerp(avg, x, st.definition);

  const chestHW = u * T * (lerp(0.165, 0.145, g) + 0.02 * m + 0.03 * f) * k('shoulders', 0.1) * Math.sqrt(R(race.shoulders));
  const chestHD = u * T * (lerp(0.105, 0.092, g) + 0.02 * m + 0.03 * f) * lerp(1, 0.85, 1 - st.definition) * k('chest', 0.08);
  const waistHW = u * T * (def(0.15, lerp(0.135, 0.112, g)) + 0.004 * m + 0.075 * f) * k('waist', 0.2);
  const waistHD = u * T * (lerp(0.088, 0.08, g) + 0.004 * m + 0.07 * f) * lerp(1, 0.85, 1 - st.definition) * k('waist', 0.15);
  let hipHW = u * T * (def(0.155, lerp(0.148, 0.172, g)) + 0.035 * f) * k('hips', 0.2);
  const hipHD = u * T * (lerp(0.098, 0.108, g) + 0.035 * f) * lerp(1, 0.85, 1 - st.definition) * k('hips', 0.12);
  const shoulderHW = u * T * (lerp(0.19, 0.162, g) + 0.025 * m + 0.015 * f) * R(race.shoulders) * k('shoulders', 0.22);

  const thighR = u * L * (def(0.07, 0.082) + 0.018 * m + 0.035 * f + 0.008 * g) * k('thighs', 0.25);
  // hip joints: where the legs attach (the slider moves them apart / together; the pelvis follows)
  const hipJX = Math.max(hipHW - thighR + 0.006 * u, thighR * 0.96) + 0.045 * u * sv(sh, 'hipJoints');
  hipHW = Math.max(hipHW, hipJX + thighR - 0.004 * u);

  const ankleY = 0.075 * legLen;
  const kneeY = ankleY + (hipY - ankleY) * (0.48 + 0.06 * sv(sh, 'kneeSplit'));
  const legAvg = 0.06;

  const armLen = bodyRest * st.armFrac * race.armFrac * k('armLength', 0.15);
  const deltR = u * A * (def(0.047, 0.056) + 0.024 * m + 0.018 * f - 0.006 * g);
  const restAngle = rc.rig.restPose === 'A' ? -38 : 0;
  const armDir = norm([Math.cos((restAngle * Math.PI) / 180), Math.sin((restAngle * Math.PI) / 180), 0]);
  const handK = R(race.hand) * k('handSize', 0.3);
  const handLen = armLen * 0.25 * st.hand * Math.max(1, Math.sqrt(A) * 0.85) * handK;
  const roundness = clamp(b.roundness + 0.15 * f);

  return {
    H,
    u,
    headH,
    headHW: (headH / headLong) * st.headW * lerp(1, 0.95, g) * (1 + 0.08 * f) * race.headW * k('headWidth', 0.2),
    headHD: (headH / headLong) * st.headD * k('headDepth', 0.2),
    chinY,
    neckBaseY,
    neckR: Math.min(headH * st.headW * 0.6 * race.headW, u * (lerp(0.058, 0.046, g) + 0.018 * m + 0.016 * f) * Math.sqrt(T) * R(race.neckThick) * k('neckThickness', 0.3)),
    hipY,
    torsoLen,
    shoulderY: neckBaseY - 0.1 * torsoLen,
    // shoulder joints: where the arms attach (the slider moves them out from / in toward the torso)
    shoulderX: Math.max(shoulderHW - deltR * 0.55, chestHW * 0.75) + 0.05 * u * sv(sh, 'shoulderJoints'),
    shoulderHW,
    chestHW,
    chestHD,
    waistHW,
    waistHD,
    hipHW,
    hipHD,
    belly: Math.max(0, u * T * (0.075 * f ** 1.2 + 0.05 * race.belly + 0.05 * sv(sh, 'belly'))),
    breast: Math.max(0, u * T * g * (0.032 + 0.03 * f) * Math.min(1, 0.4 + st.definition) * k('chest', 0.8) * k('bust', 0.9)),
    pecs: Math.max(0, u * T * (m * (1 - g) * 0.02 * k('chest', 0.8) + 0.02 * (1 - g) * sv(sh, 'bust'))),
    butt: Math.max(0, u * T * (0.012 + 0.018 * g + 0.02 * f + 0.03 * sv(sh, 'glutes')) * st.definition),
    hipJX,
    kneeY,
    ankleY,
    thighR,
    midThighR: u * L * (def(legAvg, 0.07) + 0.02 * m + 0.03 * f + 0.006 * g) * k('thighs', 0.3),
    kneeR: u * L * (def(legAvg, 0.047) + 0.006 * m + 0.012 * f) * k('joints', 0.2),
    calfR: u * L * (def(legAvg, 0.055) + 0.014 * m + 0.014 * f) * k('calves', 0.3),
    ankleR: u * L * (def(legAvg, 0.034) + 0.004 * m + 0.006 * f) * k('joints', 0.2),
    footLen: u * 0.27 * st.foot * lerp(1, 0.92, g) * Math.max(1, L * 0.85) * R(race.foot) * k('footSize', 0.3),
    footHW: u * 0.27 * st.foot * 0.2 * Math.max(1, L * 0.9) * Math.sqrt(R(race.foot)) * k('footSize', 0.2) * k('footWidth', 0.3),
    armDir,
    upperArmLen: (armLen - handLen) * (0.53 + 0.05 * sv(sh, 'elbowSplit')),
    foreArmLen: (armLen - handLen) * (0.47 - 0.05 * sv(sh, 'elbowSplit')),
    handLen,
    handHW: Math.max(handLen * 0.27, u * A * (def(0.042, 0.029) + 0.004 * m) * 1.3 * handK),
    handHT: Math.max(handLen * 0.11, u * A * (def(0.042, 0.029) + 0.004 * m) * 0.75 * Math.sqrt(handK)),
    deltR,
    upperArmR: u * A * (def(0.042, 0.046) + 0.02 * m + 0.02 * f - 0.005 * g) * k('upperArms', 0.3),
    elbowR: u * A * (def(0.042, 0.036) + 0.006 * m + 0.01 * f) * k('joints', 0.2),
    foreArmR: u * A * (def(0.042, 0.042) + 0.012 * m + 0.01 * f - 0.004 * g) * k('forearms', 0.3),
    wristR: u * A * (def(0.042, 0.029) + 0.004 * m + 0.004 * f) * k('joints', 0.2),
    // box-section styles have true corners: describe them as (nearly) perfect boxes so hats and
    // shells size themselves to enclose the corners, not a rounded approximation
    n: st.section === 'box' ? 60 : lerp(10, 2.2, roundness),
    eyeLine: st.eyeLine,
    faceScale: st.faceScale * race.face,
    jaw: race.jaw * k('jaw', 0.2),
    headShape: { chin: sv(sh, 'chin'), cheeks: sv(sh, 'cheekbones'), brow: sv(sh, 'brow'), skullTop: sv(sh, 'skullTop'), skullBack: sv(sh, 'skullBack'), taper: sv(sh, 'headTaper') },
    ears: race.ears,
    earScale: race.earScale * k('earSize', 0.5),
    noseScale: race.nose * k('noseSize', 0.5),
    tusks: !!race.tusks,
    hunch: Math.max(-0.3, Math.min(1, race.hunch + 0.6 * sv(sh, 'posture'))),
    eyeSize: k('eyeSize', 0.45),
    eyeSpacing: k('eyeSpacing', 0.3),
    mouthWidth: k('mouthWidth', 0.4),
    ...mutantArms(rc, !!race.mutant),
    mutant: !!race.mutant,
    skull: !!race.bones,
  };
}

export const BONE_NAMES = [
  'Root', 'Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head',
  'LeftShoulder', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'LeftThumbProximal',
  'RightShoulder', 'RightUpperArm', 'RightLowerArm', 'RightHand', 'RightThumbProximal',
  'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes',
  'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'RightToes',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

export function buildSkeleton(rc: CharacterRecipe): Skeleton {
  const d = computeDims(rc);
  const bones: Bone[] = [];
  const index: Record<string, number> = {};
  const add_ = (name: BoneName, parent: BoneName | null, world: V3) => {
    index[name] = bones.length;
    bones.push({ name, parent: parent ? index[parent] : -1, world });
  };
  const tl = d.torsoLen;
  add_('Root', null, [0, 0, 0]);
  add_('Hips', 'Root', [0, d.hipY, 0]);
  add_('Spine', 'Hips', [0, d.hipY + 0.2 * tl, 0]);
  add_('Chest', 'Spine', [0, d.hipY + 0.45 * tl, 0]);
  add_('UpperChest', 'Chest', [0, d.hipY + 0.7 * tl, 0]);
  add_('Neck', 'UpperChest', [0, d.neckBaseY - 0.02 * tl, -0.1 * d.chestHD]);
  add_('Head', 'Neck', [0, d.chinY + 0.12 * d.headH, -0.15 * d.headHD]);
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'Left' : 'Right';
    const dir: V3 = [d.armDir[0] * s, d.armDir[1], 0];
    const sh: V3 = [s * d.shoulderX, d.shoulderY, 0];
    const el = add(sh, scale(dir, d.upperArmLen));
    const wr = add(el, scale(dir, d.foreArmLen));
    add_(`${side}Shoulder` as BoneName, 'UpperChest', [s * Math.min(0.03 * d.u, d.shoulderX * 0.3), d.shoulderY + 0.02 * tl, 0]);
    add_(`${side}UpperArm` as BoneName, `${side}Shoulder` as BoneName, sh);
    add_(`${side}LowerArm` as BoneName, `${side}UpperArm` as BoneName, el);
    add_(`${side}Hand` as BoneName, `${side}LowerArm` as BoneName, wr);
    add_(`${side}ThumbProximal` as BoneName, `${side}Hand` as BoneName, add(add(wr, scale(dir, d.handLen * 0.2)), [0, 0, d.handHW * 0.75]));
  }
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'Left' : 'Right';
    const x = s * d.hipJX;
    add_(`${side}UpperLeg` as BoneName, 'Hips', [x, d.hipY, 0]);
    add_(`${side}LowerLeg` as BoneName, `${side}UpperLeg` as BoneName, [x, d.kneeY, 0]);
    add_(`${side}Foot` as BoneName, `${side}LowerLeg` as BoneName, [x, d.ankleY, 0]);
    add_(`${side}Toes` as BoneName, `${side}Foot` as BoneName, [x, d.ankleY * 0.35, d.footLen * 0.52]);
  }

  const sockets: Socket[] = [
    { name: 'Socket_HeadTop', bone: 'Head', world: [0, d.H, 0] },
    { name: 'Socket_Back', bone: 'UpperChest', world: [0, d.hipY + 0.62 * tl, -d.chestHD * 1.05] },
  ];
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'Left' : 'Right';
    const wr = bones[index[`${side}Hand`]].world;
    const dir: V3 = [d.armDir[0] * s, d.armDir[1], 0];
    sockets.push({ name: `Socket_${side}Hand`, bone: `${side}Hand`, world: add(wr, scale(dir, d.handLen * 0.5)) });
    sockets.push({ name: `Socket_${side}Hip`, bone: 'Hips', world: [s * d.hipHW * 1.05, d.hipY + 0.05 * tl, 0] });
  }
  const sk: Skeleton = { bones, sockets, dims: d, index };
  // oriented weapon sockets: a grip-origin weapon (BadGun convention: +Z muzzle, +Y up) parented
  // here sits in the fist, barrel along the fingers, top along the thumb
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'Left' : 'Right';
    const f = handWeaponFrame(sk, s);
    sockets.push({ name: `Socket_${side}Hand_Weapon`, bone: `${side}Hand`, world: add(bones[index[`${side}Hand`]].world, f.offset), rot: f.rot });
  }
  // oriented tool sockets: a shaft through the fist along the thumb (+Z toward the head), +Y along the fingers
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'Left' : 'Right';
    const f = handToolFrame(sk, s);
    sockets.push({ name: `Socket_${side}Hand_Tool`, bone: `${side}Hand`, world: add(bones[index[`${side}Hand`]].world, f.offset), rot: f.rot });
  }
  sockets.push(...gearSockets(sk));
  return sk;
}

/**
 * Gear sockets on the body surface (1 cm out from the skin), for pouches, holsters, pads, lamps
 * and patches. Every one is oriented the same way: +Z points out of the body (mount the item's
 * back face on the XY plane and it sits flush), +Y points up the body (toward the head, or up the
 * limb toward the shoulder / hip).
 */
function gearSockets(sk: Skeleton): Socket[] {
  const d = sk.dims;
  const tl = d.torsoLen;
  const m = 0.01 * d.u;
  const out: Socket[] = [];
  const add1 = (name: string, bone: string, world: V3, outward: V3, up: V3 = [0, 1, 0]) =>
    out.push({ name: `Socket_${name}`, bone, world, rot: frameMap([0, 0, 1], [0, 1, 0], norm(outward), up) });
  const yaw = (deg: number, s = 1): V3 => [Math.sin((deg * Math.PI) / 180) * s, 0, Math.cos((deg * Math.PI) / 180)];
  const back = (deg: number, s = 1): V3 => [Math.sin((deg * Math.PI) / 180) * s, 0, -Math.cos((deg * Math.PI) / 180)];
  // ── torso
  const chestFront = d.chestHD + Math.max(d.pecs, d.breast * 0.5) + m;
  add1('ChestCenter', 'Chest', [0, d.hipY + 0.5 * tl, d.chestHD * 0.98 + d.belly * 0.3 + m], [0, 0, 1]);
  add1('Belly', 'Spine', [0, d.hipY + 0.2 * tl, d.waistHD + d.belly + m], [0, 0, 1]);
  add1('BeltBack', 'Hips', [0, d.hipY + 0.08 * tl, -(d.hipHD + d.butt * 0.5) - m], [0, 0, -1]);
  add1('BackLower', 'Spine', [0, d.hipY + 0.3 * tl, -d.waistHD - m], [0, 0, -1]);
  add1('BackUpper', 'UpperChest', [0, d.hipY + 0.78 * tl, -d.chestHD - m], [0, 0, -1]);
  for (const s of [1, -1] as const) {
    const S = s > 0 ? 'Left' : 'Right';
    // chest pouches: high on the chest, above the bust line, angled a little outward
    add1(`${S}Chest`, 'UpperChest', [s * d.chestHW * 0.5, d.hipY + 0.74 * tl, chestFront * 0.96], yaw(18, s));
    // belt line: front (magazine / utility pouches), side (holster) and back (kidney pouches)
    add1(`${S}BeltFront`, 'Hips', [s * d.waistHW * 0.6, d.hipY + 0.1 * tl, (d.waistHD + d.belly * 0.6) * 0.92 + m], yaw(28, s));
    add1(`${S}BeltSide`, 'Hips', [s * (d.hipHW + m), d.hipY + 0.08 * tl, 0], [s, 0, 0]);
    add1(`${S}BeltBack`, 'Hips', [s * d.hipHW * 0.62, d.hipY + 0.08 * tl, -(d.hipHD * 0.9 + d.butt * 0.4) - m], back(30, s));
    // back: either side of the spine (crossed swords, rifle slings, quivers)
    add1(`${S}Back`, 'UpperChest', [s * d.chestHW * 0.5, d.hipY + 0.7 * tl, -d.chestHD * 0.95 - m], back(12, s));
    // ── arms (rest pose; outward = away from the body, which is "up" in a T-pose)
    const dir: V3 = [d.armDir[0] * s, d.armDir[1], 0];
    const outA = norm([-s * d.armDir[1], d.armDir[0], 0]);
    const sh = sk.bones[sk.index[`${S}UpperArm`]].world;
    const el = sk.bones[sk.index[`${S}LowerArm`]].world;
    const wr = sk.bones[sk.index[`${S}Hand`]].world;
    const upA = scale(dir, -1);
    // shoulder patch / pauldron: on the deltoid
    add1(`${S}Shoulder`, `${S}UpperArm`, add(add(sh, scale(dir, d.upperArmLen * 0.18)), scale(outA, d.deltR + m)), outA, upA);
    add1(`${S}UpperArm`, `${S}UpperArm`, add(add(sh, scale(dir, d.upperArmLen * 0.55)), scale(outA, d.upperArmR + m)), outA, upA);
    // forearm: back of the wrist side (watch, wrist computer, gauntlet)
    add1(`${S}Forearm`, `${S}LowerArm`, add(add(el, scale(dir, d.foreArmLen * 0.7)), scale(outA, d.wristR * 1.1 + m)), outA, upA);
    void wr;
    // ── legs (straight down from the hip joints)
    const x = s * d.hipJX;
    const thighY = d.hipY - 0.4 * (d.hipY - d.kneeY);
    // drop-leg holster / thigh pouch on the outside, cargo pocket on the front
    add1(`${S}ThighOuter`, `${S}UpperLeg`, [x + s * (d.midThighR + m), thighY, 0], [s, 0, 0]);
    add1(`${S}ThighFront`, `${S}UpperLeg`, [x, thighY, d.midThighR + m], [0, 0, 1]);
    add1(`${S}Knee`, `${S}LowerLeg`, [x, d.kneeY, d.kneeR + m], [0, 0, 1]);
    const shinY = d.ankleY + 0.35 * (d.kneeY - d.ankleY);
    add1(`${S}ShinOuter`, `${S}LowerLeg`, [x + s * (d.calfR * 0.85 + m), shinY, 0], [s, 0, 0]);
    add1(`${S}Ankle`, `${S}LowerLeg`, [x + s * (d.ankleR + m), d.ankleY + 0.12 * (d.kneeY - d.ankleY), 0], [s, 0, 0]);
    // ── head: ears (headsets, ear defenders)
    add1(`${S}Ear`, 'Head', [s * (d.headHW + m), d.chinY + 0.5 * d.headH, 0], [s, 0, 0]);
  }
  // forehead (head lamp, NVG mount, goggles) and the back of the head
  add1('Forehead', 'Head', [0, d.chinY + 0.74 * d.headH, d.headHD * 0.92 + m], [0, 0, 1]);
  add1('HeadBack', 'Head', [0, d.chinY + 0.6 * d.headH, -d.headHD - m], [0, 0, -1]);
  // face and scalp: these keep the CHARACTER's axes (+Y up, +Z forward), so hair, beards, glasses
  // and pipes are modelled the way you'd see them on the character, just placed at the right spot
  const face = (name: string, world: V3, snap: V3) => out.push({ name: `Socket_${name}`, bone: 'Head', world, snap: norm(snap) });
  const mouthT = Math.max(0.12, d.eyeLine - 0.28 * Math.min(1.2, d.faceScale * 0.9));
  face('Scalp', [0, d.H, -0.1 * d.headHD], [0, 1, 0]);
  face('Eyes', [0, d.chinY + d.eyeLine * d.headH, d.headHD], [0, 0, 1]);
  face('Mouth', [0, d.chinY + mouthT * d.headH, d.headHD * 0.95], [0, 0, 1]);
  face('Chin', [0, d.chinY + 0.04 * d.headH, d.headHD * 0.8], [0, -0.35, 1]);
  return out;
}

function mutantArms(rc: CharacterRecipe, mutant: boolean) {
  if (!mutant) return { armL: 1, armR: 1 };
  const r = new Rng(subSeed(rc.seed, 'mutant.arm'));
  const big = 1.45 + r.next() * 0.45;
  return r.chance(0.5) ? { armL: big, armR: 0.92 } : { armL: 0.92, armR: big };
}
