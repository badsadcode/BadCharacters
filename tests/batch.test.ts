import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomRecipe } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { buildGltf, exportGlb } from '../src/export/gltf';
import { parseGlb } from '../src/rigger/glb';

const require = createRequire(import.meta.url);
const validator = require('gltf-validator');

describe('LODs', () => {
  for (const style of ['realistic', 'blocky', 'chibi'] as const) {
    it(`${style}: LOD1 and LOD2 are lighter, share the skeleton, and the file is valid`, async () => {
      const rc = randomRecipe(41, style, 'soldier', 'human');
      rc.mesh = { ...rc.mesh, lods: true, morphs: true };
      const ch = generateCharacter(rc);
      const [l1, l2] = ch.lods!;
      expect(l1.triangles).toBeLessThan(ch.stats.triangles * 0.85);
      expect(l2.triangles).toBeLessThan(l1.triangles * 0.85);
      const { json } = buildGltf(ch);
      const names = json.nodes.filter((n: any) => n.skin === 0).map((n: any) => n.name);
      expect(names.some((n: string) => n.endsWith('_LOD0'))).toBe(true);
      expect(names.some((n: string) => n.endsWith('_LOD1'))).toBe(true);
      expect(names.some((n: string) => n.endsWith('_LOD2'))).toBe(true);
      const report = await validator.validateBytes(exportGlb(ch));
      expect(report.issues.numErrors, JSON.stringify(report.issues.messages.slice(0, 3))).toBe(0);
    });
  }
  it('off by default: no LOD nodes, names unchanged', () => {
    const { json } = buildGltf(generateCharacter(randomRecipe(41, 'realistic', 'soldier', 'human')));
    expect(json.nodes.some((n: any) => /_LOD\d$/.test(n.name ?? ''))).toBe(false);
  });
});

describe('batch generator (CLI)', () => {
  it('writes N GLBs and a manifest; a faction squad covers every role; clip filter applies', () => {
    const out = mkdtempSync(join(tmpdir(), 'bc-batch-'));
    execFileSync('npx', ['tsx', 'tools/cli.ts', 'batch', '--count', '5', '--faction', 'pirates', '--styles', 'realistic,blocky', '--clips', 'Idle,Walk', '--out', out], { stdio: 'pipe' });
    const glbs = readdirSync(out).filter((f) => f.endsWith('.glb'));
    expect(glbs.length).toBe(5);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(m.characters.length).toBe(5);
    expect(new Set(m.characters.map((c: any) => c.role)).size).toBe(5);
    for (const c of m.characters) expect(['realistic', 'blocky']).toContain(c.style);
    const g = parseGlb(new Uint8Array(readFileSync(join(out, glbs[0]))));
    expect(g.json.animations.map((a: any) => a.name).sort()).toEqual(['Idle', 'Walk']);
    // same command, same seed → the same characters
    const out2 = mkdtempSync(join(tmpdir(), 'bc-batch-'));
    execFileSync('npx', ['tsx', 'tools/cli.ts', 'batch', '--count', '5', '--faction', 'pirates', '--styles', 'realistic,blocky', '--clips', 'Idle,Walk', '--out', out2], { stdio: 'pipe' });
    const m2 = JSON.parse(readFileSync(join(out2, 'manifest.json'), 'utf8'));
    expect(m2.characters.map((c: any) => c.file)).toEqual(m.characters.map((c: any) => c.file));
  }, 120000);
  it('refuses unknown names with a helpful message', () => {
    expect(() => execFileSync('npx', ['tsx', 'tools/cli.ts', 'batch', '--faction', 'nope'], { stdio: 'pipe' })).toThrow(/unknown faction/);
  }, 60000);
});
