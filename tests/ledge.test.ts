import { describe, expect, it } from 'vitest';
import { randomRecipe, StyleId } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { worldPose } from '../src/core/anim';
import { clipCategory } from '../src/core/categories';

describe('ledges and walls', () => {
  for (const style of ['realistic', 'blocky', 'chibi'] as StyleId[]) {
    const ch = generateCharacter(randomRecipe(33, style, 'explorer', 'human'));
    const sk = ch.skeleton;
    const d = sk.dims;
    const clip = (n: string) => ch.clips.find((c) => c.name === n)!;

    it(`${style}: hanging and shimmying keep both hands on the ledge and the body out of the wall`, () => {
      for (const n of ['LedgeHang', 'LedgeShimmyLeft', 'LedgeShimmyRight']) {
        const c = clip(n);
        expect(clipCategory(n)).toBe('traverse');
        for (let i = 0; i <= 12; i++) {
          const wp = worldPose(sk, c.sample((i / 12) * c.duration));
          for (const S of ['Left', 'Right']) {
            const h = wp.pos[sk.index[`${S}Hand`]];
            // the wrist sits just above the ledge top, near the edge
            expect(Math.abs(h[1]), `${n} ${S} hand height @${i}`).toBeLessThan(0.08 * d.H);
            expect(Math.abs(h[2]), `${n} ${S} hand z @${i}`).toBeLessThan(0.1 * d.H);
          }
          for (const b of ['Hips', 'Chest', 'LeftFoot', 'RightFoot', 'LeftLowerLeg', 'RightLowerLeg']) expect(wp.pos[sk.index[b]][2], `${n} ${b} @${i}`).toBeLessThan(0);
        }
      }
    });

    it(`${style}: climbing up ends standing on top; nothing passes through the wall on the way`, () => {
      const c = clip('LedgeClimbUp');
      const R: Record<string, number> = { Hips: d.hipHD, Chest: d.chestHD, LeftLowerLeg: d.kneeR, RightLowerLeg: d.kneeR, LeftFoot: d.ankleR, RightFoot: d.ankleR };
      for (let i = 0; i <= 40; i++) {
        const wp = worldPose(sk, c.sample((i / 40) * c.duration));
        for (const [b, r] of Object.entries(R)) {
          const p = wp.pos[sk.index[b]];
          // below the top surface, nothing goes further in than the wall face (+ a little slack)
          if (p[1] < -0.02) expect(p[2] + r, `${b} @${i}`).toBeLessThan(0.05 * d.H);
        }
      }
      const end = worldPose(sk, c.sample(c.duration));
      const top = c.info!.endsStandingAt as number[];
      for (const S of ['Left', 'Right']) {
        const f = end.pos[sk.index[`${S}Foot`]];
        expect(Math.abs(f[1] - d.ankleY)).toBeLessThan(0.03 * d.H);
        expect(Math.abs(f[2] - top[2])).toBeLessThan(0.05 * d.H);
      }
    });

    it(`${style}: wall hugs keep the palms on the wall; moving loops are seamless`, () => {
      for (const n of ['WallHugFront', 'WallHugFrontLeft', 'WallHugFrontRight', 'WallHugBack', 'WallHugBackLeft', 'WallHugBackRight', 'LedgeShimmyLeft', 'Fall']) {
        const c = clip(n);
        const a = worldPose(sk, c.sample(0));
        const b = worldPose(sk, c.sample(c.duration));
        for (let i = 0; i < a.pos.length; i++) for (let k = 0; k < 3; k++) expect(Math.abs(a.pos[i][k] - b.pos[i][k]), `${n} loop`).toBeLessThan(0.005);
        if (!n.startsWith('WallHug')) continue;
        const wall = (c.info!.wallAhead as number) ?? -(c.info!.wallBehind as number);
        const wp = worldPose(sk, c.sample(c.duration * 0.3));
        for (const S of ['Left', 'Right']) {
          const h = wp.pos[sk.index[`${S}Hand`]];
          expect(Math.abs(h[2] - wall), `${n} ${S} hand to wall`).toBeLessThan(0.07 * d.H);
        }
      }
    });
  }
});
