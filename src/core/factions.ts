/**
 * Factions: a recipe for a whole group, not a single look. A faction says which garments, colours,
 * camo and hair its members may have, which roles it fields (each with its own kit and BadGun
 * weapon), and the spread of bodies. Every member is different but clearly belongs; style, race
 * and every slider stay free to change.
 *
 * Uniforms are generic, period-plausible kit: no insignia, flags or unit markings.
 */
import { CharacterRecipe, GARMENTS, Opt, randomOutfit, randomRecipe, SlotId, SLOTS, StyleId, Theme, THEMES } from './recipe';
import type { RaceId } from './races';
import { Rng, subSeed } from './rng';
import { PATTERNS } from './patterns';
import type { WeaponArchetype } from '../weapons/badgun';

export interface FactionRole {
  id: string;
  label: string;
  /** how often this role turns up in a squad */
  weight: number;
  /** slot pools that replace the faction's for this role */
  slots?: Partial<Record<SlotId, Opt>>;
  /** BadGun weapon types for this role (none = empty hands) */
  weapons?: WeaponArchetype[];
}

export interface Faction {
  label: string;
  blurb: string;
  /** look: a theme to start from, plus overrides */
  base: string;
  slots?: Partial<Record<SlotId, Opt>>;
  palette?: string[];
  accents?: string[];
  slotPalette?: Theme['slotPalette'];
  patterns?: Theme['patterns'];
  skins?: string[];
  /** hair (and beard) colours */
  hairColors?: string[];
  /** chance a member is a woman */
  women: number;
  height?: [number, number];
  /** BadGun styles their weapons are drawn from */
  weaponStyles: string[];
  roles: FactionRole[];
}

const OLIVE = ['#4e5a34', '#55603a', '#5d6640', '#4a5236'];
const HAIR_MIL: Opt = { none: 2, short: 5, messy: 1 };

export const FACTIONS: Record<string, Faction> = {
  vc: {
    label: 'Viet Cong guerrillas',
    blurb: 'Black cotton, conical hats, sandals, chest rigs. Lightly equipped, mixed men and women.',
    base: 'vietnam',
    slots: {
      hair: { short: 4, messy: 1, ponytail: 1, none: 1 },
      head: { conical: 4, none: 2, bandana: 1, boonie: 1 },
      mask: { none: 1 },
      top: { longsleeve: 4, tee: 1 },
      bottom: { pants: 4, shorts: 1 },
      legs: { none: 1 },
      feet: { sandals: 5, none: 1 },
      hands: { none: 1 },
      armor: { chestrig: 3, bandolier: 1, none: 2 },
      belt: { belt: 2, utility: 1, none: 1 },
      back: { none: 3, backpack: 1 },
      neck: { scarf: 2, none: 2 },
      prop: { none: 1 },
    },
    palette: ['#1d1d22', '#23242b', '#2a2930', '#2f3038', '#3a3328'],
    accents: ['#7a6a4a', '#5d5a3c', '#3a3a2a', '#8a7a55'],
    slotPalette: { head: ['#d8c58a', '#cdb878', '#c2ad6c'], feet: ['#2a2420', '#3a2e24'], neck: ['#4a5a7a', '#5a4a3a', '#2f4a3a'] },
    patterns: { neck: { plaid: 2, solid: 1 } },
    skins: ['#e8b896', '#d29b74', '#c99c74', '#b57b55'],
    hairColors: ['#141010', '#1e1611', '#2a1d14'],
    women: 0.35,
    height: [1.55, 1.72],
    weaponStyles: ['vietnam', 'ww2'],
    roles: [
      { id: 'rifleman', label: 'Rifleman', weight: 6, weapons: ['rifle'] },
      { id: 'gunner', label: 'Machine gunner', weight: 1, weapons: ['lmg'], slots: { armor: { bandolier: 1 } } },
      { id: 'scout', label: 'Scout', weight: 2, weapons: ['smg'], slots: { head: { none: 2, bandana: 1 }, back: { none: 1 } } },
      { id: 'cadre', label: 'Cadre', weight: 1, weapons: ['pistol'], slots: { head: { boonie: 1, none: 1 }, top: { fatigues: 1, longsleeve: 1 } } },
    ],
  },
  nva: {
    label: 'North Vietnamese Army',
    blurb: 'Regular infantry: pith helmets, green fatigues, chest rigs and rucksacks.',
    base: 'vietnam',
    slots: {
      hair: HAIR_MIL,
      head: { pith: 5, none: 1 },
      mask: { none: 1 },
      top: { fatigues: 4, longsleeve: 1 },
      bottom: { pants: 3, cargo: 1 },
      legs: { none: 1 },
      feet: { sandals: 2, jungle: 2 },
      hands: { none: 1 },
      armor: { chestrig: 4, webbing: 1 },
      belt: { utility: 2, belt: 1 },
      back: { backpack: 3, none: 1 },
      neck: { none: 1 },
      prop: { none: 1 },
    },
    palette: ['#59633f', '#4f5a38', '#5f6a44', '#6a6e4a'],
    accents: ['#3e4a2c', '#6b5a3a', '#2f3a22'],
    slotPalette: { head: ['#6a6e4a', '#77754d', '#5f6a44'], feet: ['#2a2420', '#3a3a30'] },
    // plain cloth: no camo
    patterns: {},
    skins: ['#e8b896', '#d29b74', '#c99c74', '#b57b55'],
    hairColors: ['#141010', '#1e1611', '#2a1d14'],
    women: 0.1,
    height: [1.58, 1.75],
    weaponStyles: ['vietnam', 'ww2'],
    roles: [
      { id: 'rifleman', label: 'Rifleman', weight: 6, weapons: ['rifle'] },
      { id: 'gunner', label: 'Machine gunner', weight: 1, weapons: ['lmg'] },
      { id: 'radio', label: 'Radio operator', weight: 1, weapons: ['smg'], slots: { back: { radio: 1 } } },
      { id: 'officer', label: 'Officer', weight: 1, weapons: ['pistol'], slots: { armor: { none: 1 }, back: { none: 1 } } },
    ],
  },
  usmc_vn: {
    label: 'US Marines (Vietnam era)',
    blurb: 'M1 helmets with camo covers, flak vests, jungle boots, ALICE packs.',
    base: 'vietnam',
    slots: {
      hair: { short: 4, none: 1 },
      head: { m1: 6, boonie: 1 },
      mask: { none: 1 },
      top: { fatigues: 5, tee: 1 },
      bottom: { cargo: 3, pants: 1 },
      legs: { none: 1 },
      feet: { jungle: 1 },
      hands: { none: 1 },
      armor: { flak: 5, bandolier: 1 },
      belt: { utility: 1 },
      back: { alice: 3, none: 1 },
      neck: { none: 4, scarf: 1 },
      prop: { none: 1 },
    },
    palette: OLIVE,
    accents: ['#2f3a22', '#6b5a3a', '#3e4a2c'],
    patterns: { head: { erdl: 3, solid: 1 }, top: { solid: 4, erdl: 1 }, bottom: { solid: 4, erdl: 1 } },
    women: 0,
    height: [1.68, 1.9],
    weaponStyles: ['vietnam'],
    roles: [
      { id: 'rifleman', label: 'Rifleman', weight: 6, weapons: ['rifle'] },
      { id: 'gunner', label: 'Machine gunner', weight: 1, weapons: ['lmg'], slots: { armor: { bandolier: 1, flak: 1 } } },
      { id: 'radio', label: 'Radio operator', weight: 1, weapons: ['rifle'], slots: { back: { radio: 1 } } },
      { id: 'pointman', label: 'Point man', weight: 1, weapons: ['shotgun'], slots: { head: { boonie: 1 } } },
      { id: 'corpsman', label: 'Corpsman', weight: 1, weapons: ['pistol'], slots: { back: { backpack: 1 } } },
    ],
  },
  usmc_modern: {
    label: 'US Marines (modern)',
    blurb: 'Digital camo, plate carriers, modern helmets, assault packs.',
    base: 'modern',
    slots: {
      hair: { short: 4, none: 2 },
      head: { modern: 6, patrol: 1, boonie: 1 },
      mask: { none: 4, goggles: 1, shemagh: 1 },
      top: { combat: 1 },
      bottom: { cargo: 1 },
      legs: { kneepads: 2, none: 1 },
      feet: { hikers: 2, boots: 1 },
      hands: { gloves: 2, none: 1 },
      armor: { platecarrier: 5, chestrig: 1 },
      belt: { utility: 1 },
      back: { assault: 2, none: 1 },
      neck: { none: 1 },
      prop: { none: 1 },
    },
    palette: ['#7d7458', '#8a8060', '#6e6a4e', '#5d6448'],
    accents: ['#4a4636', '#a89a72', '#3e4a2c'],
    patterns: { top: { digital: 4, solid: 1 }, bottom: { digital: 4, solid: 1 }, head: { digital: 2, solid: 1 } },
    women: 0.15,
    height: [1.62, 1.92],
    weaponStyles: ['modern'],
    roles: [
      { id: 'rifleman', label: 'Rifleman', weight: 5, weapons: ['rifle'] },
      { id: 'autorifle', label: 'Automatic rifleman', weight: 2, weapons: ['lmg'] },
      { id: 'marksman', label: 'Designated marksman', weight: 1, weapons: ['sniper'], slots: { head: { boonie: 1, modern: 1 } } },
      { id: 'breacher', label: 'Breacher', weight: 1, weapons: ['shotgun'] },
      { id: 'leader', label: 'Squad leader', weight: 1, weapons: ['rifle', 'pistol'], slots: { back: { radio: 1, assault: 1 } } },
    ],
  },
  ww2_us: {
    label: 'US Army (WWII)',
    blurb: 'M1 helmets, field jackets, webbing, leggings.',
    base: 'ww2',
    slots: {
      hair: HAIR_MIL,
      head: { m1: 6, sidecap: 1 },
      mask: { none: 1 },
      top: { fieldjacket: 4, longsleeve: 1 },
      bottom: { pants: 3, cargo: 1 },
      legs: { gaiters: 3, none: 1 },
      feet: { boots: 1 },
      hands: { none: 1 },
      armor: { webbing: 4, bandolier: 1 },
      belt: { utility: 2, belt: 1 },
      back: { backpack: 2, none: 1 },
      neck: { none: 4, scarf: 1 },
      prop: { none: 1 },
    },
    palette: ['#5f5a3e', '#6a6446', '#55503a', '#706a4c'],
    accents: ['#3a3628', '#8a7a55', '#4a4434'],
    women: 0,
    height: [1.65, 1.88],
    weaponStyles: ['ww2'],
    roles: [
      { id: 'rifleman', label: 'Rifleman', weight: 6, weapons: ['rifle'] },
      { id: 'gunner', label: 'Machine gunner', weight: 1, weapons: ['lmg'] },
      { id: 'sergeant', label: 'Sergeant', weight: 1, weapons: ['smg'] },
      { id: 'officer', label: 'Officer', weight: 1, weapons: ['pistol'], slots: { head: { m1: 2, peaked: 1 } } },
    ],
  },
  resistance: {
    label: 'Resistance fighters (WWII)',
    blurb: 'Civilian clothes, berets and caps, scarves, whatever weapons came in the drop.',
    base: 'casual',
    slots: {
      hair: { short: 4, messy: 2, long: 1, bun: 1 },
      head: { beret: 3, cap: 2, none: 2 },
      mask: { none: 1 },
      top: { jacket: 3, coat: 2, longsleeve: 2 },
      bottom: { pants: 4, breeches: 1 },
      legs: { none: 1 },
      feet: { boots: 3, tallboots: 1 },
      hands: { none: 2, gloves: 1 },
      armor: { none: 3, bandolier: 1 },
      belt: { belt: 2, none: 1 },
      back: { none: 2, backpack: 1 },
      neck: { scarf: 3, none: 1 },
      prop: { none: 1 },
    },
    palette: ['#3a3530', '#4a4038', '#2e3238', '#5a4a3a', '#3e3a2e'],
    accents: ['#8a2a2a', '#c8b890', '#2a3a5a', '#6a5a3a'],
    women: 0.4,
    weaponStyles: ['ww2'],
    roles: [
      { id: 'fighter', label: 'Fighter', weight: 5, weapons: ['smg', 'rifle'] },
      { id: 'sniper', label: 'Sharpshooter', weight: 1, weapons: ['sniper'] },
      { id: 'courier', label: 'Courier', weight: 2, weapons: ['pistol'], slots: { armor: { none: 1 }, back: { backpack: 1 } } },
    ],
  },
  ww1_british: {
    label: 'British infantry (WWI)',
    blurb: 'Brodie helmets, service tunics, breeches and puttees.',
    base: 'ww1',
    slots: {
      hair: HAIR_MIL,
      head: { brodie: 6, peaked: 1 },
      mask: { none: 5, gasmask: 1 },
      top: { tunicww1: 1 },
      bottom: { breeches: 1 },
      legs: { puttees: 1 },
      feet: { boots: 1 },
      hands: { none: 1 },
      armor: { webbing: 4, bandolier: 1 },
      belt: { belt: 1 },
      back: { ww1pack: 3, none: 1 },
      neck: { none: 1 },
      prop: { none: 1 },
    },
    palette: ['#7a6a48', '#6e6040', '#84744e'],
    accents: ['#4a4030', '#8a7a55', '#5a4a34'],
    women: 0,
    height: [1.62, 1.82],
    weaponStyles: ['ww1'],
    roles: [
      { id: 'rifleman', label: 'Rifleman', weight: 7, weapons: ['rifle'] },
      { id: 'gunner', label: 'Lewis gunner', weight: 1, weapons: ['lmg'] },
      { id: 'officer', label: 'Officer', weight: 1, weapons: ['pistol'], slots: { head: { peaked: 1 }, armor: { none: 1 }, back: { none: 1 } } },
    ],
  },
  raiders: {
    label: 'Wasteland raiders',
    blurb: 'Scrap armour, mohawks, goggles, whatever still shoots.',
    base: 'raider',
    women: 0.4,
    weaponStyles: ['scrap'],
    roles: [
      { id: 'raider', label: 'Raider', weight: 5, weapons: ['rifle', 'shotgun', 'smg'] },
      { id: 'boss', label: 'Warboss', weight: 1, weapons: ['lmg'], slots: { armor: { scrap: 1 } } },
      { id: 'scav', label: 'Scavenger', weight: 2, weapons: ['pistol', 'crossbow'] },
    ],
  },
  orbital: {
    label: 'Orbital infantry',
    blurb: 'Future soldiers: visor helmets, exo armour, energy weapons.',
    base: 'future',
    women: 0.4,
    weaponStyles: ['scifi', 'cyber'],
    roles: [
      { id: 'trooper', label: 'Trooper', weight: 5, weapons: ['rifle'] },
      { id: 'heavy', label: 'Heavy', weight: 1, weapons: ['lmg'], slots: { armor: { exo: 1 } } },
      { id: 'sniper', label: 'Sniper', weight: 1, weapons: ['sniper'] },
      { id: 'pilot', label: 'Pilot', weight: 1, weapons: ['pistol'], slots: { back: { jetpack: 1 } } },
    ],
  },
  knights: {
    label: 'Order of knights',
    blurb: 'Plate, great helms and tabards; crossbowmen at the back.',
    base: 'knight',
    women: 0.2,
    weaponStyles: ['fantasy'],
    roles: [
      { id: 'knight', label: 'Knight', weight: 4 },
      { id: 'crossbowman', label: 'Crossbowman', weight: 2, weapons: ['crossbow'], slots: { head: { helmet: 1, hood: 1 }, armor: { chestplate: 1 } } },
    ],
  },
  pirates: {
    label: 'Pirate crew',
    blurb: 'Tricorns, bandanas, sashes and striped shirts; cutlasses, flintlocks and the odd parrot. Pick Skeleton as the race for a cursed crew.',
    base: 'pirate',
    women: 0.25,
    height: [1.6, 1.85],
    weaponStyles: ['steampunk'],
    roles: [
      { id: 'deckhand', label: 'Deckhand', weight: 5, weapons: [], slots: { prop: { cutlass: 3, none: 1 } } },
      { id: 'gunner', label: 'Gunner', weight: 2, weapons: ['pistol'], slots: { armor: { waistcoat: 1, none: 1 } } },
      { id: 'musketeer', label: 'Musketeer', weight: 1, weapons: ['rifle'] },
      { id: 'quartermaster', label: 'Quartermaster', weight: 1, weapons: ['pistol'], slots: { head: { tricorn: 1 }, top: { coat: 1 }, armor: { waistcoat: 1 } } },
      { id: 'captain', label: 'Captain', weight: 1, weapons: ['pistol'], slots: { head: { bicorne: 2, tricorn: 1 }, top: { coat: 1 }, armor: { waistcoat: 1 }, back: { parrot: 1, none: 1 }, feet: { tallboots: 1 } } },
    ],
  },
  expedition_1890: {
    label: 'Expedition (1890s)',
    blurb: 'Pith helmets and slouch hats, khaki and puttees, rucksacks and bolt-action rifles: surveyors, hunters and porters a long way from home.',
    base: 'explorer',
    slots: {
      hair: { short: 4, messy: 1, none: 1 },
      beard: { full: 2, mustache: 3, stubble: 1, none: 2 },
      head: { pith: 4, slouch: 2, none: 1 },
      mask: { none: 1 },
      top: { longsleeve: 3, coat: 1 },
      bottom: { breeches: 2, pants: 2 },
      legs: { puttees: 2, gaiters: 1, none: 1 },
      feet: { tallboots: 2, boots: 2 },
      hands: { none: 1 },
      armor: { none: 3, bandolier: 1, waistcoat: 1 },
      belt: { belt: 1 },
      back: { rucksack: 2, ww1pack: 1, none: 1 },
      neck: { scarf: 1, none: 2 },
      prop: { none: 1 },
    },
    palette: ['#b9a77a', '#a8956a', '#c4b48a', '#8a7a55', '#d8ccaa'],
    accents: ['#5a3d26', '#3b2818', '#6a5030'],
    slotPalette: { head: ['#e8e0c8', '#d8ccaa', '#c4b48a', '#6a5a44'], feet: ['#3b2818', '#5a3d26'], neck: ['#8a2a20', '#d8ccaa', '#3a4a6a'] },
    patterns: {},
    hairColors: ['#2a1d14', '#4a2f1b', '#8a5a2b', '#b07a3a', '#8c8c8c', '#3b2414'],
    women: 0.15,
    height: [1.62, 1.86],
    weaponStyles: ['ww1'],
    roles: [
      { id: 'hunter', label: 'Hunter', weight: 3, weapons: ['rifle'], slots: { head: { slouch: 2, pith: 1 }, armor: { bandolier: 2, none: 1 } } },
      { id: 'surveyor', label: 'Surveyor', weight: 2, weapons: [], slots: { prop: { staff: 1 }, head: { pith: 1 } } },
      { id: 'porter', label: 'Porter', weight: 3, weapons: [], slots: { head: { slouch: 1, none: 1 }, back: { rucksack: 2, ww1pack: 1 }, legs: { none: 1 } } },
      { id: 'guide', label: 'Guide', weight: 1, weapons: ['rifle'], slots: { head: { slouch: 1 }, legs: { gaiters: 1, none: 1 } } },
      { id: 'leader', label: 'Expedition leader', weight: 1, weapons: ['pistol'], slots: { head: { pith: 1 }, top: { coat: 1 }, armor: { waistcoat: 1 } } },
    ],
  },
  river_folk_1890: {
    label: 'River folk (1890s)',
    blurb: 'Raftsmen, boatmen, ferrymen and fishers: flat caps and slouch hats, waistcoats, rolled sleeves, scarves and heavy boots.',
    base: 'peasant',
    slots: {
      hair: { short: 3, messy: 2, long: 1, ponytail: 1 },
      beard: { full: 2, mustache: 2, stubble: 2, none: 1 },
      head: { flatcap: 3, slouch: 2, bowler: 1, none: 1 },
      mask: { none: 1 },
      top: { longsleeve: 4, tunic: 1 },
      bottom: { pants: 3, breeches: 1 },
      legs: { none: 1 },
      feet: { boots: 3, tallboots: 2, none: 1 },
      hands: { none: 1 },
      armor: { waistcoat: 3, none: 2 },
      belt: { belt: 2, sash: 1 },
      back: { none: 1 },
      neck: { scarf: 2, none: 2 },
      prop: { none: 1 },
    },
    palette: ['#5a4a3a', '#3a3a3a', '#6a5a44', '#4a4038', '#7a6a52', '#e0d6c0', '#4a5a6a'],
    accents: ['#2a2018', '#8a6a3a', '#3a3028'],
    slotPalette: { head: ['#3a3430', '#4a4038', '#2a2622', '#5a4a3a'], neck: ['#8a2a20', '#3a4a6a', '#6a5a2a', '#e0d6c0'] },
    patterns: { top: { solid: 3, stripes: 1 }, armor: { solid: 4, plaid: 1 } },
    hairColors: ['#2a1d14', '#4a2f1b', '#5a3a22', '#8a5a2b', '#b07a3a', '#d8b46a', '#8c8c8c'],
    women: 0.25,
    height: [1.6, 1.84],
    weaponStyles: ['ww1'],
    roles: [
      { id: 'raftsman', label: 'Raftsman', weight: 3, weapons: [] },
      { id: 'boatman', label: 'Boatman', weight: 3, weapons: [], slots: { head: { flatcap: 2, none: 1 } } },
      { id: 'fisher', label: 'Fisher', weight: 2, weapons: [], slots: { head: { slouch: 2, flatcap: 1 }, feet: { tallboots: 1 } } },
      { id: 'ferryman', label: 'Ferryman', weight: 1, weapons: [], slots: { head: { bowler: 2, flatcap: 1 }, top: { longsleeve: 1 }, armor: { waistcoat: 1 } } },
      { id: 'lookout', label: 'Lookout', weight: 1, weapons: ['shotgun', 'rifle'], slots: { head: { slouch: 1, flatcap: 1 } } },
    ],
  },
  horde: {
    label: 'Zombie horde',
    blurb: 'Torn clothes from every walk of (former) life.',
    base: 'zombie',
    women: 0.5,
    weaponStyles: [],
    roles: [{ id: 'walker', label: 'Walker', weight: 1 }],
  },
};

const pickWeighted = <T extends { weight: number }>(r: Rng, list: T[]): T => {
  let x = r.next() * list.reduce((s, i) => s + i.weight, 0);
  for (const i of list) if ((x -= i.weight) <= 0) return i;
  return list[list.length - 1];
};

/**
 * One member of a faction. Style and race are yours; outfit, colours, body spread, role and weapon
 * come from the faction. Pass `role` to force one ('any' or unset = rolled by weight).
 */
export function factionMember(seed: number, factionId: string, style: StyleId, race: RaceId = 'human', role?: string): CharacterRecipe {
  const f = FACTIONS[factionId];
  if (!f) throw new Error(`no faction "${factionId}"`);
  const r = new Rng(subSeed(seed, `faction.${factionId}`));
  const ro = role && role !== 'any' ? (f.roles.find((x) => x.id === role) ?? f.roles[0]) : pickWeighted(r, f.roles);
  const rc = randomRecipe(seed, style, f.base, race);
  const base = THEMES[f.base];
  const theme: Theme = {
    ...base,
    slots: { ...base.slots, ...f.slots, ...ro.slots },
    palette: f.palette ?? base.palette,
    accents: f.accents ?? base.accents,
    slotPalette: { ...base.slotPalette, ...f.slotPalette },
    patterns: f.patterns ?? base.patterns,
  };
  rc.outfit = randomOutfit(seed, theme);
  // bodies: who serves, how tall, which skin tones (other races keep their own skin)
  const woman = r.chance(f.women);
  rc.body.gender = Math.round((woman ? 0.78 + 0.2 * r.next() : 0.2 * r.next()) * 1000) / 1000;
  if (f.height) rc.body.height = Math.round((f.height[0] + (f.height[1] - f.height[0]) * r.next() - (woman ? 0.06 : 0)) * rc.body.height / 1.75 * 1000) / 1000;
  if (f.skins && race === 'human') rc.body.skin = r.pick(f.skins);
  if (woman) rc.outfit.beard = { ...rc.outfit.beard, id: 'none' };
  if (f.hairColors) {
    const hc = r.pick(f.hairColors);
    for (const slot of ['hair', 'beard'] as const) rc.outfit[slot] = { ...rc.outfit[slot], color: hc, color2: hc };
    rc.face.browColor = hc;
  }
  const weapons = ro.weapons ?? [];
  if (weapons.length && f.weaponStyles.length) rc.weapon = { archetype: r.pick(weapons), style: r.pick(f.weaponStyles), seed: 1 + Math.floor(r.next() * 9999) };
  else delete rc.weapon;
  rc.faction = { id: factionId, role: ro.id };
  rc.name = `${ro.label} ${rc.name.split(' ')[1] ?? rc.name}`;
  return rc;
}

/** a squad: `n` members with consecutive seeds, every role represented before repeats where possible */
export function factionSquad(seed: number, factionId: string, style: StyleId, n = 6, race: RaceId = 'human'): CharacterRecipe[] {
  const f = FACTIONS[factionId];
  const roles = [...f.roles].sort((a, b) => b.weight - a.weight);
  return Array.from({ length: n }, (_, i) => factionMember(seed + i * 101, factionId, style, race, i < roles.length && i > 0 ? roles[i].id : undefined));
}

// ───────────────────────────────────────────────────────── factions as data
/**
 * A faction is plain data, so it can live in a file: `.badfaction.json`. The studio's faction
 * editor writes these; anyone can write one by hand. Built-in factions are the ones above;
 * custom ones are registered at runtime (and kept by the studio in the browser).
 */
export const FACTION_FORMAT = 'badcharacters-faction';
export interface FactionFile {
  format: typeof FACTION_FORMAT;
  version: 1;
  id: string;
  faction: Faction;
}

export const BUILTIN_FACTIONS: ReadonlySet<string> = new Set(Object.keys(FACTIONS));
export const isCustomFaction = (id: string) => !!FACTIONS[id] && !BUILTIN_FACTIONS.has(id);

/** add or replace a custom faction (built-ins can't be replaced: save under a new id) */
export function registerFaction(id: string, f: Faction) {
  if (BUILTIN_FACTIONS.has(id)) throw new Error(`"${id}" is a built-in faction`);
  FACTIONS[id] = f;
}
export function unregisterFaction(id: string) {
  if (isCustomFaction(id)) delete FACTIONS[id];
}

export const factionSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'faction';
/** an id that isn't taken yet, based on a label */
export function freeFactionId(label: string): string {
  const base = factionSlug(label);
  let id = base;
  for (let i = 2; FACTIONS[id]; i++) id = `${base}_${i}`;
  return id;
}

export function factionFile(id: string): FactionFile {
  const f = FACTIONS[id];
  if (!f) throw new Error(`no faction "${id}"`);
  return { format: FACTION_FORMAT, version: 1, id, faction: JSON.parse(JSON.stringify(f)) };
}

const HEX = /^#[0-9a-f]{6}$/i;
const ARCHETYPES = new Set<string>(['rifle', 'smg', 'shotgun', 'sniper', 'lmg', 'pistol', 'crossbow']);

/**
 * Check (and tidy) a faction from a file or the editor. Unknown garments, patterns, colours and
 * weapons are dropped with a warning, so a file from a newer version still loads; a faction with
 * no name, an unknown base look or no roles is an error.
 */
export function validateFaction(x: unknown, opts: { weaponStyles?: readonly string[]; patterns?: readonly string[]; garments?: Partial<Record<SlotId, Record<string, unknown>>> } = {}): { faction?: Faction; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const o = (x ?? {}) as Record<string, unknown>;
  const str = (v: unknown, fb = '') => (typeof v === 'string' ? v : fb);
  const num = (v: unknown, fb: number, lo = -Infinity, hi = Infinity) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  const colours = (v: unknown, what: string): string[] | undefined => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) return void warnings.push(`${what}: not a list`) as undefined;
    const ok = v.filter((c) => typeof c === 'string' && HEX.test(c));
    if (ok.length < v.length) warnings.push(`${what}: ${v.length - ok.length} colour(s) aren't #rrggbb, dropped`);
    return ok.length ? ok : undefined;
  };
  const slotMap = (v: unknown, what: string): Partial<Record<SlotId, Opt>> | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== 'object' || v === null) return void warnings.push(`${what}: not an object`) as undefined;
    const out: Partial<Record<SlotId, Opt>> = {};
    for (const [slot, opt] of Object.entries(v)) {
      if (!SLOTS.includes(slot as SlotId)) {
        warnings.push(`${what}: unknown slot "${slot}"`);
        continue;
      }
      const known = (opts.garments ?? GARMENTS)[slot as SlotId] ?? {};
      const clean: Opt = {};
      for (const [id, w] of Object.entries((opt ?? {}) as Record<string, unknown>)) {
        if (!(id in known)) warnings.push(`${what}.${slot}: unknown garment "${id}"`);
        else if (typeof w === 'number' && w > 0) clean[id] = w;
      }
      if (Object.keys(clean).length) out[slot as SlotId] = clean;
      else warnings.push(`${what}.${slot}: nothing allowed, left to the base look`);
    }
    return Object.keys(out).length ? out : undefined;
  };

  const label = str(o.label).trim();
  if (!label) errors.push('the faction needs a name (label)');
  const base = str(o.base);
  if (!THEMES[base]) errors.push(`unknown base look "${base}"`);
  const rolesIn = Array.isArray(o.roles) ? o.roles : [];
  const roles: FactionRole[] = [];
  const seen = new Set<string>();
  for (const r0 of rolesIn) {
    const r = (r0 ?? {}) as Record<string, unknown>;
    const rl = str(r.label).trim() || str(r.id).trim();
    if (!rl) continue;
    let id = factionSlug(str(r.id) || rl);
    while (seen.has(id)) id += '_';
    seen.add(id);
    const weapons = Array.isArray(r.weapons) ? r.weapons.filter((w): w is WeaponArchetype => typeof w === 'string' && ARCHETYPES.has(w)) : [];
    if (Array.isArray(r.weapons) && weapons.length < r.weapons.length) warnings.push(`role ${rl}: unknown weapon type(s) dropped`);
    const slots = slotMap(r.slots, `role ${rl}`);
    // (an empty weapons list is kept: it says "unarmed" explicitly)
    roles.push({ id, label: rl, weight: num(r.weight, 1, 0.01, 100), ...(slots ? { slots } : {}), ...(Array.isArray(r.weapons) ? { weapons } : {}) });
  }
  if (!roles.length) errors.push('the faction needs at least one role');

  const pats = opts.patterns ?? Object.keys(PATTERNS);
  let patterns: Theme['patterns'];
  if (o.patterns && typeof o.patterns === 'object') {
    patterns = {};
    for (const [slot, ws] of Object.entries(o.patterns as Record<string, unknown>)) {
      if (!SLOTS.includes(slot as SlotId)) continue;
      const clean: Record<string, number> = {};
      for (const [pid, w] of Object.entries((ws ?? {}) as Record<string, unknown>)) {
        if (pats && !pats.includes(pid)) warnings.push(`patterns.${slot}: unknown pattern "${pid}"`);
        else if (typeof w === 'number' && w > 0) clean[pid] = w;
      }
      if (Object.keys(clean).length) (patterns as Record<string, unknown>)[slot] = clean;
    }
    // an empty map is meaningful: plain cloth only, none of the base look's camo
  }
  let slotPalette: Theme['slotPalette'];
  if (o.slotPalette && typeof o.slotPalette === 'object') {
    slotPalette = {};
    for (const [slot, cs] of Object.entries(o.slotPalette as Record<string, unknown>)) {
      const c = SLOTS.includes(slot as SlotId) ? colours(cs, `slotPalette.${slot}`) : undefined;
      if (c) slotPalette[slot as SlotId] = c;
    }
    if (!Object.keys(slotPalette).length) slotPalette = undefined;
  }
  const ws = Array.isArray(o.weaponStyles) ? o.weaponStyles.filter((s): s is string => typeof s === 'string' && (!opts.weaponStyles || opts.weaponStyles.includes(s))) : [];
  let height: [number, number] | undefined;
  if (Array.isArray(o.height) && o.height.length === 2) {
    const a = num(o.height[0], 1.6, 0.5, 3);
    const b = num(o.height[1], 1.8, 0.5, 3);
    height = [Math.min(a, b), Math.max(a, b)];
  }
  if (errors.length) return { errors, warnings };
  const f: Faction = {
    label,
    blurb: str(o.blurb),
    base,
    women: num(o.women, 0.5, 0, 1),
    weaponStyles: ws,
    roles,
  };
  const slots = slotMap(o.slots, 'slots');
  if (slots) f.slots = slots;
  const pal = colours(o.palette, 'palette');
  if (pal) f.palette = pal;
  const acc = colours(o.accents, 'accents');
  if (acc) f.accents = acc;
  if (slotPalette) f.slotPalette = slotPalette;
  if (patterns) f.patterns = patterns;
  const sk = colours(o.skins, 'skins');
  if (sk) f.skins = sk;
  const hc = colours(o.hairColors, 'hairColors');
  if (hc) f.hairColors = hc;
  if (height) f.height = height;
  return { faction: f, errors, warnings };
}

/** read a `.badfaction.json` (or a bare faction object) */
export function parseFactionFile(text: string, opts: Parameters<typeof validateFaction>[1] = {}): { id?: string; faction?: Faction; errors: string[]; warnings: string[] } {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text);
  } catch (e) {
    return { errors: [`not valid JSON: ${(e as Error).message}`], warnings: [] };
  }
  const body = j.format === FACTION_FORMAT ? j.faction : j;
  const v = validateFaction(body, opts);
  const label = (v.faction?.label ?? '') as string;
  const id = typeof j.id === 'string' && j.id ? factionSlug(j.id) : factionSlug(label);
  return { ...v, id };
}
