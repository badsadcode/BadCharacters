import { describe, expect, it } from 'vitest';
import { FACTIONS, factionFile, factionMember, factionSquad, isCustomFaction, parseFactionFile, registerFaction, unregisterFaction } from '../src/core/factions';
import { THEMES } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { exportGlb } from '../src/export/gltf';

describe('factions', () => {
  for (const [id, f] of Object.entries(FACTIONS)) {
    it(`${id}: members wear only the faction's kit, roles carry their weapons`, () => {
      const base = THEMES[f.base];
      for (let seed = 1; seed <= 12; seed++) {
        const rc = factionMember(seed, id, 'realistic');
        expect(rc.faction?.id).toBe(id);
        const role = f.roles.find((r) => r.id === rc.faction!.role)!;
        for (const [slot, g] of Object.entries(rc.outfit)) {
          if (slot === 'hair' || slot === 'beard') continue;
          const pool = role.slots?.[slot as keyof typeof role.slots] ?? f.slots?.[slot as keyof typeof f.slots] ?? base.slots[slot as keyof typeof base.slots];
          if (pool) expect(Object.keys(pool), `${slot}=${g.id}`).toContain(g.id);
        }
        if (role.weapons?.length && f.weaponStyles.length) expect(role.weapons).toContain(rc.weapon!.archetype);
        else expect(rc.weapon).toBeUndefined();
      }
    });
  }
  it('a squad keeps the chosen style and builds valid characters', () => {
    const squad = factionSquad(3, 'vc', 'voxel', 4);
    for (const rc of squad) {
      expect(rc.style).toBe('voxel');
      expect(exportGlb(generateCharacter(rc)).length).toBeGreaterThan(1000);
    }
    expect(new Set(squad.map((r) => r.faction!.role)).size).toBeGreaterThan(1);
  });
});

describe('factions as data', () => {
  it('every built-in faction survives a save/load round trip unchanged', () => {
    for (const id of Object.keys(FACTIONS)) {
      const text = JSON.stringify(factionFile(id));
      const back = parseFactionFile(text);
      expect(back.errors, id).toEqual([]);
      expect(back.warnings, id).toEqual([]);
      expect(back.id).toBe(id);
      expect(back.faction).toEqual(FACTIONS[id]);
    }
  });

  it('a custom faction from a file generates members and squads', () => {
    const file = {
      format: 'badcharacters-faction',
      version: 1,
      id: 'bog_cultists',
      faction: {
        label: 'Bog cultists',
        blurb: 'Hoods, rags and sticks.',
        base: 'peasant',
        women: 0.5,
        height: [1.6, 1.8],
        palette: ['#3a4a2a', '#4a3a2a'],
        slots: { head: { hood: 3, none: 1 }, feet: { none: 1 } },
        weaponStyles: [],
        roles: [{ id: 'cultist', label: 'Cultist', weight: 3 }, { label: 'Bog priest', weight: 1, slots: { neck: { scarf: 1 } } }],
      },
    };
    const r = parseFactionFile(JSON.stringify(file));
    expect(r.errors).toEqual([]);
    registerFaction(r.id!, r.faction!);
    try {
      expect(isCustomFaction('bog_cultists')).toBe(true);
      const squad = factionSquad(7, 'bog_cultists', 'realistic', 6);
      expect(squad.map((m) => m.faction!.role)).toContain('bog_priest');
      for (const m of squad) {
        expect(['hood', 'none']).toContain(m.outfit.head.id);
        expect(m.outfit.feet.id).toBe('none');
        expect(m.body.height).toBeGreaterThan(1.4);
        const ch = generateCharacter(m);
        expect(ch.primitives.length).toBeGreaterThan(0);
      }
    } finally {
      unregisterFaction('bog_cultists');
    }
    expect(FACTIONS.bog_cultists).toBeUndefined();
  });

  it('bad files are refused, unknown bits are dropped with a warning', () => {
    expect(parseFactionFile('{nope').errors.length).toBe(1);
    expect(parseFactionFile(JSON.stringify({ label: 'X', base: 'nowhere', roles: [{ label: 'A' }] })).errors.join()).toMatch(/base look/);
    expect(parseFactionFile(JSON.stringify({ label: 'X', base: 'casual', roles: [] })).errors.join()).toMatch(/role/);
    const r = parseFactionFile(JSON.stringify({ label: 'X', base: 'casual', palette: ['#112233', 'red'], slots: { head: { jetpack: 2, cap: 1 }, wings: { big: 1 } }, roles: [{ label: 'A', weapons: ['rifle', 'railgun'] }] }));
    expect(r.errors).toEqual([]);
    expect(r.faction!.palette).toEqual(['#112233']);
    expect(r.faction!.slots).toEqual({ head: { cap: 1 } });
    expect(r.faction!.roles[0].weapons).toEqual(['rifle']);
    expect(r.warnings.length).toBeGreaterThanOrEqual(4);
    expect(() => registerFaction('vc', r.faction!)).toThrow();
  });
});

describe('example faction files', () => {
  it('every file in factions/ loads cleanly and generates', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const files = readdirSync('factions').filter((f) => f.endsWith('.badfaction.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const r = parseFactionFile(readFileSync(`factions/${f}`, 'utf8'));
      expect(r.errors, f).toEqual([]);
      expect(r.warnings, f).toEqual([]);
      registerFaction(`test_${r.id}`, r.faction!);
      try {
        for (const m of factionSquad(3, `test_${r.id}`, 'blocky', 3)) expect(generateCharacter(m).primitives.length).toBeGreaterThan(0);
      } finally {
        unregisterFaction(`test_${r.id}`);
      }
    }
  });
});
