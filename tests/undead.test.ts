import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { randomRecipe, SLOTS, StyleId } from '../src/core/recipe';
import { buildRawParts, generateCharacter } from '../src/core/character';
import { buildSkeleton } from '../src/core/skeleton';
import { worldPose } from '../src/core/anim';
import { exportGlb } from '../src/export/gltf';
import { factionSquad } from '../src/core/factions';

const require = createRequire(import.meta.url);
const validator = require('gltf-validator');

describe('skeletons', () => {
  for (const style of ['realistic', 'blocky', 'chibi', 'brick'] as StyleId[]) {
    it(`${style}: bones instead of flesh, a valid file, every clip still plays`, async () => {
      const rc = randomRecipe(4, style, 'base', 'skeleton');
      for (const s of SLOTS) rc.outfit[s] = { ...rc.outfit[s], id: 'none' };
      const parts = buildRawParts(rc, buildSkeleton(rc));
      const names = new Set(parts.map((p) => p.name));
      for (const n of ['spine', 'rib', 'sternum', 'pelvis', 'clavicle', 'head']) expect(names.has(n), n).toBe(true);
      expect(names.has('torso')).toBe(false);
      expect(names.has('nose')).toBe(false);
      // limbs are much thinner than a living arm of the same recipe
      const human = buildRawParts({ ...rc, body: { ...rc.body, race: 'human' } }, buildSkeleton({ ...rc, body: { ...rc.body, race: 'human' } }));
      const mid = (ps: typeof parts) => ps.find((p) => p.name === 'leg')!.rings.find((r) => r.tag === 'midThigh')!.a;
      expect(mid(parts)).toBeLessThan(mid(human) * 0.6);
      const ch = generateCharacter(rc);
      const report = await validator.validateBytes(exportGlb(ch));
      expect(report.issues.numErrors).toBe(0);
      for (const c of ch.clips.slice(0, 40)) for (const p of worldPose(ch.skeleton, c.sample(c.duration * 0.5)).pos) for (const v of p) expect(Number.isFinite(v)).toBe(true);
    });
  }
});

describe('pirates', () => {
  it('every pirate piece builds and exports', async () => {
    for (const style of ['realistic', 'blocky', 'chibi'] as StyleId[]) {
      const rc = randomRecipe(9, style, 'pirate', 'human');
      Object.assign(rc.outfit, {
        head: { ...rc.outfit.head, id: 'tricorn' },
        mask: { ...rc.outfit.mask, id: 'eyepatch' },
        armor: { ...rc.outfit.armor, id: 'waistcoat' },
        back: { ...rc.outfit.back, id: 'parrot' },
        prop: { ...rc.outfit.prop, id: 'cutlass' },
      });
      rc.mesh = { ...rc.mesh, exportProps: true };
      const names = buildRawParts(rc, buildSkeleton(rc)).map((p) => p.name);
      for (const n of ['head.tricorn', 'head.tricorn.brim', 'mask.eyepatch', 'armor.waistcoat', 'back.parrot.body', 'prop.cutlass.blade']) expect(names, `${style} ${n}`).toContain(n);
      const report = await validator.validateBytes(exportGlb(generateCharacter(rc)));
      expect(report.issues.numErrors).toBe(0);
    }
  });
  it('a cursed crew: the pirate faction with skeletons', () => {
    const squad = factionSquad(11, 'pirates', 'stylized', 5, 'skeleton');
    expect(new Set(squad.map((m) => m.faction!.role)).size).toBe(5);
    for (const m of squad) {
      expect(m.body.race).toBe('skeleton');
      expect(generateCharacter(m).primitives.length).toBeGreaterThan(0);
    }
  });
});

describe('monsters', () => {
  const expect_: Record<string, string[]> = {
    werewolf: ['muzzle', 'tail', 'claw', 'fur', 'fang'],
    lizardfolk: ['muzzle', 'tail', 'claw'],
    ghoul: ['claw'],
    troll: ['claw', 'tusk'],
  };
  for (const [race, parts] of Object.entries(expect_)) {
    it(`${race}: its features are there, and it exports and animates`, async () => {
      for (const style of ['realistic', 'blocky'] as StyleId[]) {
        const rc = randomRecipe(6, style, 'peasant', race as never);
        const names = new Set(buildRawParts(rc, buildSkeleton(rc)).map((p) => p.name));
        for (const n of parts) expect(names.has(n), `${style} ${race} ${n}`).toBe(true);
        if (parts.includes('muzzle')) expect(names.has('nose')).toBe(false);
        const ch = generateCharacter(rc);
        const report = await validator.validateBytes(exportGlb(ch));
        expect(report.issues.numErrors).toBe(0);
        const walk = ch.clips.find((c) => c.name === 'Walk')!;
        for (const p of worldPose(ch.skeleton, walk.sample(0.3)).pos) for (const v of p) expect(Number.isFinite(v)).toBe(true);
      }
    });
  }
  it('mummy: wrapped head with glowing eyes, bandage pattern on the body', () => {
    const rc = randomRecipe(2, 'realistic', 'mummy', 'human');
    expect(rc.outfit.mask.id).toBe('wraps');
    expect(rc.outfit.top.pattern).toBe('bandage');
    const names = buildRawParts(rc, buildSkeleton(rc)).map((p) => p.name);
    expect(names).toContain('mask.wraps');
    expect(names.filter((n) => n.startsWith('mask.wraps.eye')).length).toBe(2);
    expect(names).not.toContain('nose');
    const ch = generateCharacter(rc);
    expect(ch.materials.eyeglow.emissive).toBeTruthy();
  });
});
