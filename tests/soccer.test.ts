import { describe, expect, it } from 'vitest';
import { buildClips, worldPose, type Clip } from '../src/core/anim';
import { buildSkeleton } from '../src/core/skeleton';
import { randomRecipe, type StyleId } from '../src/core/recipe';
import { clipCategory } from '../src/core/categories';

export const SOCCER = [
  'SoccerIdle', 'SoccerJog', 'SoccerSprint', 'SoccerDribble', 'SoccerBackpedal', 'SoccerShuffleLeft', 'SoccerShuffleRight',
  'SoccerPass', 'SoccerShot', 'SoccerChip', 'SoccerCross', 'SoccerVolley', 'SoccerHeader', 'SoccerJumpHeader', 'SoccerTrapFoot', 'SoccerTrapChest',
  'SoccerThrowIn', 'SoccerTackle', 'SoccerSlideTackle', 'SoccerCelebrate',
  'GKReady', 'GKDiveLeft', 'GKDiveRight', 'GKCatchHigh', 'GKCatchLow', 'GKPunt', 'GKThrow',
];
const LOOPS = ['SoccerIdle', 'SoccerJog', 'SoccerSprint', 'SoccerDribble', 'SoccerBackpedal', 'SoccerShuffleLeft', 'SoccerShuffleRight', 'GKReady'];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the soccer set', () => {
  for (const style of ['realistic', 'chibi', 'blocky'] as StyleId[])
    it(`${style}: every clip is there, in Sports, and keeps its feet on (never in) the floor`, () => {
      const sk = buildSkeleton(randomRecipe(5, style, 'athlete', 'human'));
      const clips = buildClips(sk);
      const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
      const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map((b) => sk.index[b]);
      const restLow = Math.min(...feet.map((i) => rest.pos[i][1]));
      for (const n of SOCCER) {
        const c = clips.find((x) => x.name === n) as Clip;
        expect(c, n).toBeTruthy();
        expect(clipCategory(n), n).toBe('sports');
        for (let i = 0; i <= 60; i++) {
          const w = worldPose(sk, c.sample((i / 60) * c.duration));
          expect(w.pos.every((p) => p.every(Number.isFinite)), `${n} finite`).toBe(true);
          expect(Math.min(...feet.map((k) => w.pos[k][1])) - restLow, `${n} at ${i}/60`).toBeGreaterThan(-0.01);
        }
      }
    });

  const sk = buildSkeleton(randomRecipe(5, 'realistic', 'athlete', 'human'));
  const clips = buildClips(sk);
  const clip = (n: string) => clips.find((c) => c.name === n)!;
  const at = (n: string, t: number, b: string) => worldPose(sk, clip(n).sample(t)).pos[sk.index[b]];

  it('the loops join up seamlessly', () => {
    for (const n of LOOPS) {
      const c = clip(n);
      expect(c.loop, n).toBe(true);
      const a = worldPose(sk, c.sample(0));
      const b = worldPose(sk, c.sample(c.duration));
      for (let i = 0; i < a.pos.length; i++) expect(dist(a.pos[i], b.pos[i]), `${n} ${sk.bones[i].name}`).toBeLessThan(0.005);
    }
  });

  it('kicks meet the ball where and when they say', () => {
    for (const n of ['SoccerPass', 'SoccerShot', 'SoccerChip', 'SoccerCross', 'SoccerVolley', 'GKPunt']) {
      const c = clip(n);
      const ball = c.info!.ballAt as number[];
      const t = c.info!.ballTime as number;
      const foot = at(n, t, 'RightFoot');
      const toes = at(n, t, 'RightToes');
      // the foot (ankle to toes) is right at the ball
      const mid = [(foot[0] + toes[0]) / 2, (foot[1] + toes[1]) / 2, (foot[2] + toes[2]) / 2];
      expect(Math.min(dist(foot, ball), dist(toes, ball), dist(mid, ball)), n).toBeLessThan(0.22);
      // the plant foot stands still from just after planting until after contact
      const a = at(n, t - 0.1, 'LeftToes');
      for (const dt of [-0.05, 0, 0.05, 0.1]) expect(dist(at(n, t + dt, 'LeftToes'), a), `${n} plant foot at ${dt}`).toBeLessThan(0.012);
      // and the player ends where it says, standing
      if (c.travel) expect(Math.abs(worldPose(sk, c.sample(c.duration)).pos[sk.index.Hips][2] - c.travel[2]), n).toBeLessThan(0.02);
    }
  });

  it('the keeper\'s hands reach the ball', () => {
    for (const n of ['GKCatchHigh', 'GKCatchLow']) {
      const c = clip(n);
      const ball = c.info!.ballAt as number[];
      const t = c.info!.ballTime as number;
      for (const s of ['Left', 'Right']) expect(dist(at(n, t, `${s}Hand`), ball), `${n} ${s}`).toBeLessThan(0.25);
    }
    // a dive covers ground and ends lying down, and the mirrored dive is its mirror image
    const L = worldPose(sk, clip('GKDiveLeft').sample(1.2)).pos[sk.index.Hips];
    const R = worldPose(sk, clip('GKDiveRight').sample(1.2)).pos[sk.index.Hips];
    expect(L[0]).toBeGreaterThan(0.8 * sk.dims.hipY);
    expect(L[1]).toBeLessThan(0.45 * sk.dims.hipY);
    expect(R[0]).toBeCloseTo(-L[0], 3);
  });

  it('the side shuffle never crosses its feet', () => {
    for (const n of ['SoccerShuffleLeft', 'SoccerShuffleRight']) {
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * clip(n).duration;
        expect(at(n, t, 'LeftFoot')[0] - at(n, t, 'RightFoot')[0], `${n} at ${i}`).toBeGreaterThan(0.05);
      }
    }
  });

  it('a throw-in keeps both feet on the ground until the ball is gone', () => {
    const c = clip('SoccerThrowIn');
    const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
    const tr = c.info!.ballTime as number;
    for (let t = 0.65; t <= tr + 0.05; t += 0.03) {
      for (const s of ['Left', 'Right']) {
        const k = sk.index[`${s}Toes`];
        expect(worldPose(sk, c.sample(t)).pos[k][1] - rest.pos[k][1], `${s} at ${t.toFixed(2)}`).toBeLessThan(0.02);
      }
    }
  });
});
