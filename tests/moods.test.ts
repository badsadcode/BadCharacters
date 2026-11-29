import { describe, expect, it } from 'vitest';
import { randomRecipe, StyleId } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { worldPose } from '../src/core/anim';
import { MOODS, IDLE_MOODS } from '../src/core/moods';
import { clipCategory } from '../src/core/categories';

describe('walk moods', () => {
  for (const style of ['realistic', 'blocky', 'chibi'] as StyleId[]) {
    it(`${style}: every mood loops seamlessly and keeps its feet on the floor`, () => {
      const ch = generateCharacter(randomRecipe(12, style, 'casual', 'human'));
      const sk = ch.skeleton;
      const names = [...Object.keys(MOODS).map((m) => `Walk${m}`), ...Object.keys(IDLE_MOODS).map((m) => `Idle${m}`)];
      for (const n of names) {
        const c = ch.clips.find((x) => x.name === n)!;
        expect(c, n).toBeTruthy();
        expect(clipCategory(n)).toBe('moods');
        const a = worldPose(sk, c.sample(0));
        const b = worldPose(sk, c.sample(c.duration));
        for (let i = 0; i < a.pos.length; i++) for (let k = 0; k < 3; k++) expect(Math.abs(a.pos[i][k] - b.pos[i][k]), `${n} loop`).toBeLessThan(0.005);
        // the lowest foot point never sinks into the floor, and something is always near it
        for (let f = 0; f < 16; f++) {
          const wp = worldPose(sk, c.sample((f / 16) * c.duration));
          const low = Math.min(wp.pos[sk.index.LeftToes][1], wp.pos[sk.index.RightToes][1], wp.pos[sk.index.LeftFoot][1], wp.pos[sk.index.RightFoot][1]);
          expect(low, `${n} @${f}`).toBeGreaterThan(-0.03 * sk.dims.H);
          expect(low, `${n} @${f}`).toBeLessThan(0.12 * sk.dims.H);
        }
      }
    });
  }
  it('moods really differ from the plain walk', () => {
    const ch = generateCharacter(randomRecipe(12, 'realistic', 'casual', 'human'));
    const sk = ch.skeleton;
    const head = (n: string) => worldPose(sk, ch.clips.find((x) => x.name === n)!.sample(0.2)).pos[sk.index.Head];
    const walk = head('Walk');
    expect(head('WalkSneak')[1]).toBeLessThan(walk[1] - 0.05); // crouched
    expect(head('WalkOld')[2]).toBeGreaterThan(walk[2] + 0.03); // stooped forward
    // the game drives speed: speedScale says how fast each mood walks compared to Walk
    const speed = (n: string) => ch.clips.find((x) => x.name === n)!.info!.speedScale as number;
    expect(speed('WalkOld')).toBeLessThan(1);
    expect(speed('WalkScared')).toBeGreaterThan(1);
  });
});
