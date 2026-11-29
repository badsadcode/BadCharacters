import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe } from '../src/core/recipe';
import { worldPose } from '../src/core/anim';
import { TWIST_CLIPS } from '../src/core/twist';

describe('hip and torso twist', () => {
  for (const style of ['realistic', 'blocky'] as const) {
    const rc = randomRecipe(5, style, 'casual', 'human');
    const on = generateCharacter(rc);
    const off = generateCharacter({ ...rc, mesh: { ...rc.mesh, bodyTwist: false } });
    const sk = on.skeleton;
    const compare = (n: string) => {
      const a = on.clips.find((c) => c.name === n)!;
      const b = off.clips.find((c) => c.name === n)!;
      let turn = 0, hand = 0, foot = 0, any = 0;
      for (let i = 0; i <= 24; i++) {
        const t = (i / 24) * a.duration;
        const A = worldPose(sk, a.sample(t));
        const B = worldPose(sk, b.sample(t));
        const d = (x: string) => Math.hypot(...([0, 1, 2].map((k) => A.pos[sk.index[x]][k] - B.pos[sk.index[x]][k]) as [number, number, number]));
        hand = Math.max(hand, d('LeftHand'), d('RightHand'));
        foot = Math.max(foot, d('LeftFoot'), d('RightFoot'));
        for (const x of sk.bones) any = Math.max(any, d(x.name));
        const line = (W: typeof A) => {
          const l = W.pos[sk.index.LeftUpperArm], r = W.pos[sk.index.RightUpperArm];
          return Math.atan2(l[2] - r[2], l[0] - r[0]);
        };
        turn = Math.max(turn, (Math.abs(line(A) - line(B)) * 180) / Math.PI);
      }
      return { turn, hand, foot, any };
    };
    it(`${style}: work clips turn the shoulders, but hands and feet stay where they were`, () => {
      for (const n of Object.keys(TWIST_CLIPS)) {
        const r = compare(n);
        expect(r.turn, n).toBeGreaterThan(2);
        expect(r.turn, n).toBeLessThan(15);
        expect(r.hand, n).toBeLessThan(0.01 * sk.dims.H);
        expect(r.foot, n).toBeLessThan(0.005 * sk.dims.H);
      }
    });
    it(`${style}: every other clip is exactly as it was`, () => {
      for (const c of off.clips) if (!TWIST_CLIPS[c.name]) expect(compare(c.name).any, c.name).toBe(0);
    });
  }
});
