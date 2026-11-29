/**
 * BadCharacters from the command line.
 *
 *   npm run cli -- batch [options]                       many characters → one GLB each + manifest.json
 *   npm run cli -- export <style> <theme> <seed> [dir]   one character
 *   npm run cli -- samples [dir]                         one GLB per style × a couple of themes
 *
 * batch options (all optional):
 *   --count 20                 how many (default 10)
 *   --seed 1                   first seed; member i uses seed + i·101 (default 1)
 *   --out out/batch            output folder
 *   --style realistic          or --styles realistic,blocky (picked per member)
 *   --race human               or --races human,orc,skeleton
 *   --theme casual             look to roll from (ignored with a faction)
 *   --faction vc               a built-in faction, or --faction-file my.badfaction.json
 *   --role rifleman            force a faction role (default: rolled by weight)
 *   --clips Idle,Walk,Run      only these animations (default: all)
 *   --categories move,weapons  only animations in these browser categories
 *   --no-anims                 no animations at all
 *   --layers                   also export the Upper_* layers
 *   --morphs                   Fat± / Muscle± shape keys
 *   --split                    clothes as separate meshes (swappable)
 *   --lods                     add _LOD1 / _LOD2 meshes for distance
 *   --embed-weapon             put the faction's BadGun weapon in the GLB
 *   --detail low|medium|high   --pose T|A   --flat (faceted shading)
 *   --recipes                  also write each .badchar.json
 *   --free-feet                don't plant the feet (the clips as they were before foot planting)
 *   --no-twist                 no hip / torso twist in work clips (the clips as they were before it)
 *   --no-arm-room              tool / fighting clips as they were before arm room (arms may sink into wide bodies)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateCharacter } from '../src/core/character';
import { CharacterRecipe, randomRecipe, StyleId, STYLES, THEMES } from '../src/core/recipe';
import { exportGlb } from '../src/export/gltf';
import { FACTIONS, factionMember, parseFactionFile, registerFaction } from '../src/core/factions';
import { RACES, type RaceId } from '../src/core/races';
import { clipCategory } from '../src/core/categories';
import { Rng } from '../src/core/rng';

const [cmd = 'samples', ...args] = process.argv.slice(2);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function exportOne(style: StyleId, theme: string, seed: number, dir: string) {
  const rc = randomRecipe(seed, style, theme);
  const ch = generateCharacter(rc);
  const glb = exportGlb(ch);
  mkdirSync(dir, { recursive: true });
  const base = join(dir, `${style}_${theme}_${seed}_${slug(rc.name)}`);
  writeFileSync(`${base}.glb`, glb);
  writeFileSync(`${base}.badchar.json`, JSON.stringify(rc, null, 2));
  console.log(`${base}.glb  ${(glb.length / 1024).toFixed(0)} KB  ${ch.stats.triangles} tris  ${ch.stats.bones} bones  ${ch.morphs.length} morphs`);
}

/** --key value / --flag parsing */
function options(argv: string[]) {
  const o: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      o[k] = next;
      i++;
    } else o[k] = true;
  }
  return o;
}
const list = (v: string | true | undefined) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

function batch(argv: string[]) {
  const o = options(argv);
  const count = Math.max(1, Number(o.count ?? 10) | 0);
  const seed0 = Number(o.seed ?? 1) | 0;
  const dir = typeof o.out === 'string' ? o.out : 'out/batch';
  const styles = (list(o.styles).length ? list(o.styles) : [typeof o.style === 'string' ? o.style : 'realistic']) as StyleId[];
  for (const s of styles) if (!STYLES[s]) fail(`unknown style "${s}" (styles: ${Object.keys(STYLES).join(', ')})`);
  const races = (list(o.races).length ? list(o.races) : [typeof o.race === 'string' ? o.race : 'human']) as RaceId[];
  for (const r of races) if (!RACES[r]) fail(`unknown race "${r}" (races: ${Object.keys(RACES).join(', ')})`);
  const theme = typeof o.theme === 'string' ? o.theme : 'casual';
  if (!THEMES[theme]) fail(`unknown theme "${theme}" (themes: ${Object.keys(THEMES).join(', ')})`);

  let faction = typeof o.faction === 'string' ? o.faction : undefined;
  if (typeof o['faction-file'] === 'string') {
    const r = parseFactionFile(readFileSync(o['faction-file'], 'utf8'));
    if (!r.faction) fail(`faction file: ${r.errors.join('; ')}`);
    for (const w of r.warnings) console.warn(`  ⚠ ${w}`);
    faction = FACTIONS[r.id!] ? `${r.id}_file` : r.id!;
    registerFaction(faction, r.faction);
  }
  if (faction && !FACTIONS[faction]) fail(`unknown faction "${faction}" (factions: ${Object.keys(FACTIONS).join(', ')})`);
  const role = typeof o.role === 'string' ? o.role : undefined;
  const clipNames = list(o.clips);
  const categories = list(o.categories);

  mkdirSync(dir, { recursive: true });
  const pick = new Rng(seed0 * 7919 + 13);
  const manifest: Record<string, unknown>[] = [];
  const t0 = Date.now();
  for (let i = 0; i < count; i++) {
    const seed = seed0 + i * 101;
    const style = styles.length > 1 ? pick.pick(styles) : styles[0];
    const race = races.length > 1 ? pick.pick(races) : races[0];
    // like the studio's Squad: every role turns up once before the rest are rolled by weight
    const roles = faction ? [...FACTIONS[faction].roles].sort((a, b) => b.weight - a.weight) : [];
    const r = role ?? (i < roles.length ? roles[i].id : undefined);
    const rc: CharacterRecipe = faction ? factionMember(seed, faction, style, race, r) : randomRecipe(seed, style, theme, race);
    rc.mesh = {
      ...rc.mesh,
      ...(o.detail ? { detail: o.detail as CharacterRecipe['mesh']['detail'] } : {}),
      ...(o.flat ? { shading: 'flat' as const } : {}),
      morphs: !!o.morphs,
      upperLayers: !!o.layers,
      splitGarments: !!o.split,
      lods: !!o.lods,
      ...(o['free-feet'] ? { plantFeet: false } : {}),
      ...(o['no-twist'] ? { bodyTwist: false } : {}),
      ...(o['no-arm-room'] ? { armRoom: false } : {}),
    };
    if (o.pose === 'A' || o.pose === 'T') rc.rig = { ...rc.rig, restPose: o.pose };
    if (rc.weapon && o['embed-weapon']) rc.weapon = { ...rc.weapon, embed: true };
    const ch = generateCharacter(rc);
    if (clipNames.length || categories.length) {
      rc.mesh.clips = ch.clips.map((c) => c.name).filter((n) => clipNames.includes(n) || categories.includes(clipCategory(n)));
      const missing = clipNames.filter((n) => !ch.clips.some((c) => c.name === n));
      if (missing.length && i === 0) console.warn(`  ⚠ no such clip(s): ${missing.join(', ')}`);
    }
    const glb = exportGlb(ch, { animations: !o['no-anims'] });
    const file = `${String(i + 1).padStart(3, '0')}_${slug(rc.name)}.glb`;
    writeFileSync(join(dir, file), glb);
    if (o.recipes) writeFileSync(join(dir, file.replace(/\.glb$/, '.badchar.json')), JSON.stringify(rc, null, 2));
    const clipsOut = o['no-anims'] ? 0 : rc.mesh.clips ? rc.mesh.clips.length : ch.clips.length;
    manifest.push({ file, name: rc.name, seed, style, race, theme: rc.theme, ...(rc.faction ? { faction: rc.faction.id, role: rc.faction.role } : {}), ...(rc.weapon ? { weapon: rc.weapon } : {}), height: rc.body.height, triangles: ch.stats.triangles, clips: clipsOut, kb: Math.round(glb.length / 1024) });
    console.log(`${file}  ${rc.name.padEnd(26)} ${style}/${race}${rc.faction ? ` ${rc.faction.role}` : ''}  ${ch.stats.triangles} tris  ${(glb.length / 1024).toFixed(0)} KB`);
  }
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ generator: 'BadCharacters', made: new Date().toISOString(), options: { count, seed: seed0, styles, races, theme, faction, role, clips: clipNames, categories, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v === true)) }, characters: manifest }, null, 2),
  );
  console.log(`✔ ${count} characters in ${dir} (${((Date.now() - t0) / 1000).toFixed(1)} s), manifest.json`);
}

if (cmd === 'batch') {
  batch(args);
} else if (cmd === 'export') {
  const [style = 'blocky', theme = 'casual', seed = '1', dir = 'out'] = args;
  exportOne(style as StyleId, theme, Number(seed), dir);
} else {
  const dir = args[0] ?? 'out/samples';
  const themes = Object.keys(THEMES);
  let i = 0;
  for (const style of Object.keys(STYLES) as StyleId[]) for (const theme of [themes[i++ % themes.length], themes[(i * 3) % themes.length]]) exportOne(style, theme, 100 + i, dir);
}
