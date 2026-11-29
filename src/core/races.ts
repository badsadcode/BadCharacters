/**
 * Races (from the Thornwake race reference sheets) and fine proportion sliders.
 *
 * A race is a set of multipliers on top of a style, so "goblin" works in every style: a faceted
 * goblin, a blocky goblin, a chibi goblin (which is mostly ears). Styles decide how a character
 * is drawn; races decide what it is.
 */

export type EarShape = 'round' | 'pointed' | 'elf' | 'wide' | 'bat';
export type RaceId = 'human' | 'orc' | 'elf' | 'dwarf' | 'hobbit' | 'goblin' | 'gremlin' | 'mutant' | 'golem' | 'sprout' | 'skeleton' | 'werewolf' | 'ghoul' | 'troll' | 'lizardfolk';

export interface Race {
  label: string;
  blurb: string;
  /** typical height range for an adult (metres, realistic style) */
  height: [number, number];
  /** multiplies the style's heads-tall (lower = bigger head relative to body) */
  headsTall: number;
  headW: number;
  torso: number;
  arm: number;
  leg: number;
  /** leg / arm length as a fraction of the body, relative to human */
  legFrac: number;
  armFrac: number;
  shoulders: number;
  hand: number;
  foot: number;
  neckLen: number;
  neckThick: number;
  jaw: number;
  nose: number;
  ears: EarShape;
  earScale: number;
  tusks?: boolean;
  /** added to the random muscle / fat / belly rolls */
  muscle: number;
  fat: number;
  belly: number;
  /** default posture, 0 upright … 1 hunched */
  hunch: number;
  /** relative size of eyes and mouth on the face texture */
  face: number;
  skins: string[];
  /** seeded asymmetry, growths and maybe horns */
  mutant?: boolean;
  /** stone golem: rock chunks and moss */
  rocky?: boolean;
  /** flower golem: flowers, leaves and a glowing heartstone */
  sprout?: boolean;
  /** no flesh: bones, a ribcage and a skull (clothes keep the living shape) */
  bones?: boolean;
  /** monster features (see monsters.ts): snout length (× head depth), tail length (× body unit), claws, fur tufts */
  muzzle?: number;
  tail?: number;
  tailRoot?: number;
  claws?: boolean;
  fur?: boolean;
}

export const RACES: Record<RaceId, Race> = {
  human: {
    label: 'Human', blurb: 'The baseline. Surprisingly versatile.',
    height: [1.6, 1.92], headsTall: 1, headW: 1, torso: 1, arm: 1, leg: 1, legFrac: 1, armFrac: 1, shoulders: 1, hand: 1, foot: 1,
    neckLen: 1, neckThick: 1, jaw: 1, nose: 1, ears: 'round', earScale: 1, muscle: 0, fat: 0, belly: 0, hunch: 0, face: 1,
    skins: ['#f3d2b8', '#e8b896', '#d29b74', '#b57b55', '#8d5a3b', '#6b4029', '#4a2c1d'],
  },
  orc: {
    label: 'Orc', blurb: 'Two metres of shoulders. Tusks optional, attitude not.',
    height: [1.95, 2.25], headsTall: 1.12, headW: 1.08, torso: 1.04, arm: 1.32, leg: 1.22, legFrac: 0.97, armFrac: 1.04, shoulders: 1.42, hand: 1.25, foot: 1.15,
    neckLen: 0.55, neckThick: 1.55, jaw: 1.25, nose: 1.3, ears: 'pointed', earScale: 1.1, tusks: true, muscle: 0.45, fat: 0.05, belly: 0, hunch: 0.25, face: 0.95,
    skins: ['#7d8a4e', '#6f7d45', '#8a9455', '#5e6b3c', '#9aa06a', '#7a8560'],
  },
  elf: {
    label: 'Elf', blurb: 'Tall, slender, judgemental about your posture.',
    height: [1.8, 2.0], headsTall: 1.08, headW: 0.94, torso: 0.86, arm: 0.84, leg: 0.88, legFrac: 1.05, armFrac: 1.03, shoulders: 0.92, hand: 0.95, foot: 0.95,
    neckLen: 1.25, neckThick: 0.85, jaw: 0.9, nose: 0.85, ears: 'elf', earScale: 1.3, muscle: -0.1, fat: -0.25, belly: 0, hunch: -0.1, face: 1,
    skins: ['#f6dcc6', '#ecc8a8', '#d9b08c', '#c9a27a', '#e6d3c0', '#b98a66'],
  },
  dwarf: {
    label: 'Dwarf', blurb: 'Four and a half heads tall, of which all are stubborn.',
    height: [1.25, 1.45], headsTall: 0.62, headW: 1.05, torso: 1.5, arm: 1.42, leg: 1.48, legFrac: 0.78, armFrac: 0.96, shoulders: 1.22, hand: 1.35, foot: 1.2,
    neckLen: 0.35, neckThick: 1.5, jaw: 1.15, nose: 1.35, ears: 'round', earScale: 1.1, muscle: 0.3, fat: 0.15, belly: 0.5, hunch: 0.1, face: 1,
    skins: ['#e8b896', '#d29b74', '#c58a63', '#b57b55', '#f0c8a8', '#8d5a3b'],
  },
  hobbit: {
    label: 'Hobbit', blurb: 'Short, round, big feet, second breakfast.',
    height: [1.0, 1.2], headsTall: 0.72, headW: 1.02, torso: 1.15, arm: 1.05, leg: 1.15, legFrac: 0.86, armFrac: 1, shoulders: 1, hand: 1.1, foot: 1.6,
    neckLen: 0.6, neckThick: 1.1, jaw: 1, nose: 1.1, ears: 'pointed', earScale: 0.75, muscle: 0, fat: 0.25, belly: 0.35, hunch: 0, face: 1.1,
    skins: ['#f3d2b8', '#e8b896', '#d29b74', '#c58a63', '#b57b55'],
  },
  goblin: {
    label: 'Goblin', blurb: 'Big head, bigger ears, the longest arms in the business.',
    height: [1.0, 1.25], headsTall: 0.5, headW: 1.15, torso: 0.95, arm: 1.05, leg: 1.02, legFrac: 0.95, armFrac: 1.16, shoulders: 0.9, hand: 1.5, foot: 1.5,
    neckLen: 0.8, neckThick: 0.75, jaw: 0.85, nose: 1.6, ears: 'wide', earScale: 1.6, muscle: -0.2, fat: -0.2, belly: 0, hunch: 0.45, face: 1.25,
    skins: ['#a7a95a', '#9a9c50', '#b4b46a', '#8c9046', '#b8a65e', '#9fa86a'],
  },
  gremlin: {
    label: 'Gremlin', blurb: 'Do not feed after midnight. Do not let it near the wiring.',
    height: [0.8, 1.0], headsTall: 0.48, headW: 1.1, torso: 0.92, arm: 1.0, leg: 1.0, legFrac: 0.96, armFrac: 1.2, shoulders: 0.88, hand: 1.6, foot: 1.4,
    neckLen: 0.9, neckThick: 0.7, jaw: 0.8, nose: 1.2, ears: 'bat', earScale: 2.1, muscle: -0.15, fat: -0.25, belly: 0, hunch: 0.55, face: 1.3,
    skins: ['#c58a63', '#b07a58', '#8f8a62', '#a39070', '#7f8a6a', '#b59a7a'],
  },
  mutant: {
    label: 'Mutant', blurb: 'One arm went to the gym. The rest of it went to the reactor.',
    height: [1.7, 2.1], headsTall: 1.02, headW: 1.05, torso: 1.12, arm: 1.1, leg: 1.08, legFrac: 0.97, armFrac: 1.06, shoulders: 1.15, hand: 1.15, foot: 1.1,
    neckLen: 0.6, neckThick: 1.3, jaw: 1.2, nose: 1.1, ears: 'round', earScale: 0.9, muscle: 0.25, fat: 0.05, belly: 0, hunch: 0.5, face: 1,
    skins: ['#8a9a7a', '#9a8aa0', '#7a8a8a', '#a0947a', '#8fa08a', '#b08a8a'],
    mutant: true,
  },
  golem: {
    label: 'Stone golem', blurb: 'Two and a half metres of animated quarry. Mossy where it stood still too long.',
    height: [2.1, 2.5], headsTall: 1.25, headW: 1.05, torso: 1.3, arm: 1.5, leg: 1.38, legFrac: 0.92, armFrac: 1.08, shoulders: 1.45, hand: 1.45, foot: 1.3,
    neckLen: 0.25, neckThick: 1.6, jaw: 1.3, nose: 0.9, ears: 'round', earScale: 0.6, muscle: 0.5, fat: 0, belly: 0, hunch: 0.25, face: 0.9,
    skins: ['#8a8a82', '#9a958a', '#7a7a74', '#a39e90', '#8a8070'],
    rocky: true,
  },
  sprout: {
    label: 'Flower golem', blurb: 'A gentle construct of pale stone and wood, blooming wherever it stops to think.',
    height: [1.7, 2.0], headsTall: 1.0, headW: 0.95, torso: 0.82, arm: 0.78, leg: 0.8, legFrac: 1.02, armFrac: 1.04, shoulders: 0.95, hand: 1.0, foot: 1.0,
    neckLen: 1.1, neckThick: 0.8, jaw: 1.05, nose: 0.6, ears: 'round', earScale: 0.5, muscle: -0.2, fat: -0.3, belly: 0, hunch: 0, face: 0.95,
    skins: ['#d8d2c0', '#c8c0aa', '#e0dccc', '#bfb8a2'],
    sprout: true,
  },
  skeleton: {
    label: 'Skeleton', blurb: 'Rattling, grinning and surprisingly well dressed. Every animation still works; nothing to hold it together but spite.',
    height: [1.6, 1.85], headsTall: 1.0, headW: 0.94, torso: 0.9, arm: 1, leg: 1, legFrac: 1, armFrac: 1, shoulders: 0.95, hand: 1, foot: 1,
    neckLen: 1.05, neckThick: 1, jaw: 0.92, nose: 0, ears: 'round', earScale: 0, muscle: -0.4, fat: -0.5, belly: -0.5, hunch: 0.08, face: 1,
    skins: ['#e8e0c8', '#ddd2b4', '#d2c6a4', '#e4dcc8', '#c9bc98'],
    bones: true,
  },
  werewolf: {
    label: 'Werewolf', blurb: 'Two metres of fur, claws and bad decisions. Hunched, long-armed, with a wolf\'s muzzle and a tail.',
    height: [1.95, 2.25], headsTall: 1.05, headW: 1.05, torso: 1.2, arm: 1.25, leg: 1.15, legFrac: 0.96, armFrac: 1.12, shoulders: 1.35, hand: 1.35, foot: 1.2,
    neckLen: 0.7, neckThick: 1.5, jaw: 1.1, nose: 0, ears: 'pointed', earScale: 1.7, muscle: 0.45, fat: -0.1, belly: -0.2, hunch: 0.42, face: 0.9,
    skins: ['#5a4a3a', '#6b5a48', '#4a4038', '#7a6a58', '#3a3430', '#8a7a68'],
    muzzle: 0.95, tail: 0.5, tailRoot: 0.07, claws: true, fur: true,
  },
  ghoul: {
    label: 'Ghoul', blurb: 'Grey, gaunt and hungry, with long clawed hands and a crouch that never quite straightens.',
    height: [1.6, 1.85], headsTall: 1.02, headW: 0.92, torso: 0.82, arm: 0.85, leg: 0.88, legFrac: 1, armFrac: 1.16, shoulders: 0.95, hand: 1.25, foot: 1.1,
    neckLen: 1.1, neckThick: 0.8, jaw: 0.85, nose: 0.6, ears: 'pointed', earScale: 0.9, muscle: -0.2, fat: -0.6, belly: -0.5, hunch: 0.62, face: 1.05,
    skins: ['#8a9a8a', '#9aa494', '#7a8a80', '#a4a89a', '#6e7c74'],
    claws: true,
  },
  troll: {
    label: 'Troll', blurb: 'Huge, slow, mossy and very sure of itself. Tusks, a nose like a potato and hands like shovels.',
    height: [2.3, 2.7], headsTall: 1.15, headW: 1.1, torso: 1.4, arm: 1.5, leg: 1.4, legFrac: 0.88, armFrac: 1.18, shoulders: 1.35, hand: 1.6, foot: 1.45,
    neckLen: 0.3, neckThick: 1.7, jaw: 1.35, nose: 2.2, ears: 'pointed', earScale: 1.2, tusks: true, muscle: 0.2, fat: 0.35, belly: 0.5, hunch: 0.35, face: 0.85,
    skins: ['#6a7a5a', '#5a6a4a', '#7a8a6a', '#4a5a40', '#6a6a58'],
    claws: true,
  },
  lizardfolk: {
    label: 'Lizardfolk', blurb: 'Scaled, long-snouted and cold-blooded, with a heavy tail for balance and claws for everything else.',
    height: [1.75, 2.0], headsTall: 1.1, headW: 0.9, torso: 1.0, arm: 1.0, leg: 1.05, legFrac: 0.98, armFrac: 1.04, shoulders: 1.05, hand: 1.15, foot: 1.25,
    neckLen: 1.25, neckThick: 1.1, jaw: 0.9, nose: 0, ears: 'round', earScale: 0, muscle: 0.2, fat: -0.3, belly: -0.3, hunch: 0.2, face: 0.95,
    skins: ['#4a7a4a', '#3a6a5a', '#5a8a3a', '#2a5a4a', '#6a8a4a', '#7a6a3a'],
    muzzle: 1.15, tail: 0.95, tailRoot: 0.1, claws: true,
  },
};

/** Fine proportion sliders, all -1 … 1, 0 = the race/style default. */
export const SHAPE_SLIDERS = [
  ['shoulders', 'Shoulders', 'Torso'],
  ['chest', 'Chest depth', 'Torso'],
  ['bust', 'Bust / pecs', 'Torso'],
  ['waist', 'Waist', 'Torso'],
  ['belly', 'Belly', 'Torso'],
  ['hips', 'Hips', 'Torso'],
  ['glutes', 'Glutes', 'Torso'],
  ['posture', 'Posture (hunch)', 'Torso'],
  ['shoulderJoints', 'Arms attach (in ↔ out)', 'Arms'],
  ['armLength', 'Arm length', 'Arms'],
  ['elbowSplit', 'Upper arm ↔ forearm', 'Arms'],
  ['armThickness', 'Arm thickness', 'Arms'],
  ['upperArms', 'Upper arms (biceps)', 'Arms'],
  ['forearms', 'Forearms', 'Arms'],
  ['handSize', 'Hand size', 'Arms'],
  ['armSpread', 'Arm swing-out (animations)', 'Arms'],
  ['hipJoints', 'Legs attach (together ↔ apart)', 'Legs'],
  ['legThickness', 'Leg thickness', 'Legs'],
  ['thighs', 'Thighs', 'Legs'],
  ['calves', 'Calves', 'Legs'],
  ['kneeSplit', 'Thigh ↔ shin', 'Legs'],
  ['footSize', 'Foot size', 'Legs'],
  ['footWidth', 'Foot width', 'Legs'],
  ['joints', 'Joints (bony ↔ chunky)', 'Legs'],
  ['legSpread', 'Leg swing-out (animations)', 'Legs'],
  ['neckLength', 'Neck length', 'Head'],
  ['neckThickness', 'Neck thickness', 'Head'],
  ['headWidth', 'Head width', 'Head'],
  ['headDepth', 'Head depth', 'Head'],
  ['headLength', 'Head length ↕', 'Head'],
  ['jaw', 'Jaw', 'Head'],
  ['chin', 'Chin (receding ↔ strong)', 'Head'],
  ['cheekbones', 'Cheekbones', 'Head'],
  ['brow', 'Brow ridge', 'Head'],
  ['skullTop', 'Skull top (domed ↔ flat)', 'Head'],
  ['skullBack', 'Back of skull', 'Head'],
  ['headTaper', 'Pear ↔ egg', 'Head'],
  ['earSize', 'Ear size', 'Face'],
  ['noseSize', 'Nose size', 'Face'],
  ['eyeSize', 'Eye size', 'Face'],
  ['eyeSpacing', 'Eye spacing', 'Face'],
  ['mouthWidth', 'Mouth width', 'Face'],
] as const;
export type ShapeKey = (typeof SHAPE_SLIDERS)[number][0];
export type Shape = Partial<Record<ShapeKey, number>>;

/** head-shape slider keys (presets set these and leave the rest of the body alone) */
export const HEAD_KEYS = ['headWidth', 'headDepth', 'headLength', 'jaw', 'chin', 'cheekbones', 'brow', 'skullTop', 'skullBack', 'headTaper'] as const;
/** head shapes: starting points for the head sliders */
export const HEAD_PRESETS: Record<string, { label: string; shape: Shape }> = {
  neutral: { label: 'Neutral', shape: {} },
  round: { label: 'Round', shape: { headWidth: 0.3, headLength: -0.4, jaw: 0.2, chin: -0.3, skullTop: -0.3 } },
  square: { label: 'Square', shape: { headWidth: 0.25, jaw: 0.8, chin: 0.5, skullTop: 0.8, headTaper: -0.2 } },
  long: { label: 'Long', shape: { headLength: 0.9, headWidth: -0.3, jaw: -0.2, chin: 0.3 } },
  egg: { label: 'Egg', shape: { headTaper: 0.8, skullTop: -0.4, jaw: -0.4, chin: -0.2 } },
  heart: { label: 'Heart', shape: { headTaper: 0.7, cheekbones: 0.6, jaw: -0.5, chin: -0.2, brow: -0.2 } },
  pear: { label: 'Pear', shape: { headTaper: -0.8, jaw: 0.6, skullTop: -0.2, cheekbones: 0.2 } },
  flattop: { label: 'Flat-top', shape: { skullTop: 1, jaw: 0.3, headLength: -0.2 } },
  brute: { label: 'Brute', shape: { headWidth: 0.4, jaw: 1, chin: 0.8, brow: 1, cheekbones: 0.5, skullTop: 0.4, skullBack: -0.4, headLength: -0.2 } },
  narrow: { label: 'Narrow', shape: { headWidth: -0.5, headDepth: 0.2, jaw: -0.3, cheekbones: -0.3, headLength: 0.3 } },
  longskull: { label: 'Long skull', shape: { skullBack: 1, headLength: 0.3, brow: 0.3 } },
};

/** degrees at ±1 on the arm / leg spread sliders */
export const SPREAD = { arms: 30, legs: 9 };

/** slider value, clamped, with an optional race default added (posture) */
export const sv = (s: Shape | undefined, k: ShapeKey) => Math.max(-1, Math.min(1, s?.[k] ?? 0));
