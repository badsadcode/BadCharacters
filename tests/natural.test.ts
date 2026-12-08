import { describe, expect, it } from 'vitest';
import { buildClips, worldPose, type Clip } from '../src/core/anim';
import { spline } from '../src/core/natural';
import { buildSkeleton } from '../src/core/skeleton';
import { randomRecipe, type StyleId } from '../src/core/recipe';

const NATURAL = ['JumpNatural', 'JumpForwardNatural', 'LandNatural'];
const LOOPS = ['IdleNatural', 'WalkNatural', 'RunNatural'];
const JUMPS = ['JumpNatural', 'JumpForwardNatural'];

describe('the natural set', () => {
  it('the spline flows through its keys without overshooting them', () => {
    const k: [number, number][] = [[0, 0], [1, 0], [2, 1], [3, 1], [4, 0]];
    for (let t = 0; t <= 4; t += 0.01) {
      const v = spline(k, t);
      expect(v).toBeGreaterThanOrEqual(-1e-9);
      expect(v).toBeLessThanOrEqual(1 + 1e-9);
    }
    // between two equal keys it stays put (a planted foot stays planted)
    for (let t = 0; t <= 1; t += 0.05) expect(spline(k, t)).toBeCloseTo(0, 9);
    // and it keeps moving through a key on a slope instead of stopping there
    const r: [number, number][] = [[0, 0], [1, 1], [2, 2]];
    expect(spline(r, 1.01) - spline(r, 0.99)).toBeGreaterThan(0.015);
  });

  for (const style of ['realistic', 'chibi', 'blocky'] as StyleId[])
    it(`${style}: natural jumps keep the feet on (never in) the floor, start and end standing`, () => {
      const sk = buildSkeleton(randomRecipe(5, style, 'casual', 'human'));
      const clips = buildClips(sk);
      const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
      const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map((b) => sk.index[b]);
      const restLow = Math.min(...feet.map((i) => rest.pos[i][1]));
      for (const n of NATURAL) {
        const c = clips.find((x) => x.name === n) as Clip;
        expect(c, n).toBeTruthy();
        const low = (t: number) => {
          const w = worldPose(sk, c.sample(t));
          return Math.min(...feet.map((i) => w.pos[i][1])) - restLow;
        };
        for (let i = 0; i <= 120; i++) expect(low((i / 120) * c.duration), `${n} at ${i}/120`).toBeGreaterThan(-0.01);
        const end = worldPose(sk, c.sample(c.duration));
        const tz = c.travel?.[2] ?? 0;
        for (const b of ['LeftFoot', 'RightFoot']) {
          const i = sk.index[b];
          expect(Math.abs(end.pos[i][1] - rest.pos[i][1]), `${n} ${b} height at the end`).toBeLessThan(0.01);
          expect(Math.abs(end.pos[i][2] - rest.pos[i][2] - tz), `${n} ${b} at the end`).toBeLessThan(0.01);
        }
        if (n !== 'LandNatural') expect(Math.abs(low(0)), n).toBeLessThan(0.01);
      }
      for (const n of LOOPS) {
        const c = clips.find((x) => x.name === n) as Clip;
        expect(c.loop, n).toBe(true);
        let ground = 1;
        for (let i = 0; i <= 120; i++) {
          const w = worldPose(sk, c.sample((i / 120) * c.duration));
          const y = Math.min(...feet.map((k) => w.pos[k][1])) - restLow;
          expect(y, `${n} at ${i}/120`).toBeGreaterThan(-0.01);
          ground = Math.min(ground, y);
        }
        // something is always on (or right at) the floor in a walk and an idle
        if (n !== 'RunNatural') expect(ground, n).toBeLessThan(0.01);
      }
    });

  it('the natural loops join up seamlessly', () => {
    const sk = buildSkeleton(randomRecipe(5, 'realistic', 'casual', 'human'));
    const clips = buildClips(sk);
    for (const n of LOOPS) {
      const c = clips.find((x) => x.name === n) as Clip;
      const a = worldPose(sk, c.sample(0));
      const b = worldPose(sk, c.sample(c.duration));
      for (let i = 0; i < a.pos.length; i++) {
        const d = Math.hypot(a.pos[i][0] - b.pos[i][0], a.pos[i][1] - b.pos[i][1], a.pos[i][2] - b.pos[i][2]);
        expect(d, `${n} bone ${i}`).toBeLessThan(0.004);
      }
    }
  });

  it('walking and running feet don\'t skate: a planted foot moves back at exactly the ground speed', () => {
    const sk = buildSkeleton(randomRecipe(5, 'realistic', 'casual', 'human'));
    const clips = buildClips(sk);
    const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
    for (const n of ['WalkNatural', 'RunNatural']) {
      const c = clips.find((x) => x.name === n) as Clip;
      const speed = (c.info as { speed: number }).speed;
      expect(speed, n).toBeGreaterThan(n === 'RunNatural' ? 2 : 0.7);
      let checked = 0;
      const dt = 0.01;
      for (let i = 0; i < 100; i++) {
        const t = (i / 100) * (c.duration - dt);
        const a = worldPose(sk, c.sample(t));
        const b = worldPose(sk, c.sample(t + dt));
        for (const s of ['Left', 'Right']) {
          const k = sk.index[`${s}Toes`];
          const k2 = sk.index[`${s}Foot`];
          // flat on the floor (toes and ankle both down): the foot must slide back at the speed
          const flat = a.pos[k][1] - rest.pos[k][1] < 0.003 && a.pos[k2][1] - rest.pos[k2][1] < 0.003 && b.pos[k2][1] - rest.pos[k2][1] < 0.003;
          if (!flat) continue;
          expect((a.pos[k2][2] - b.pos[k2][2]) / dt, `${n} ${s} at ${t.toFixed(2)}`).toBeCloseTo(speed, 0);
          checked++;
        }
      }
      expect(checked, n).toBeGreaterThan(2);
    }
  });

  it('the legs work out of step: one foot leaves the floor and lands before the other', () => {
    const sk = buildSkeleton(randomRecipe(5, 'realistic', 'casual', 'human'));
    const clips = buildClips(sk);
    const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
    for (const n of JUMPS) {
      const c = clips.find((x) => x.name === n) as Clip;
      const off: Record<string, number> = {};
      const on: Record<string, number> = {};
      for (let i = 0; i <= 400; i++) {
        const t = (i / 400) * c.duration;
        const w = worldPose(sk, c.sample(t));
        for (const s of ['Left', 'Right']) {
          const toe = w.pos[sk.index[`${s}Toes`]][1] - rest.pos[sk.index[`${s}Toes`]][1];
          if (toe > 0.03 && off[s] === undefined) off[s] = t;
          if (off[s] !== undefined && on[s] === undefined && t > off[s] + 0.1 && toe < 0.02) on[s] = t;
        }
      }
      expect(Math.abs(off.Left - off.Right), `${n} take-off`).toBeGreaterThan(0.01);
      expect(Math.abs(on.Left - on.Right), `${n} landing`).toBeGreaterThan(0.01);
    }
  });

  it('feet don\'t slide while they are planted in the crouch', () => {
    const sk = buildSkeleton(randomRecipe(5, 'realistic', 'casual', 'human'));
    const clips = buildClips(sk);
    for (const n of JUMPS) {
      const c = clips.find((x) => x.name === n) as Clip;
      const at = (t: number, b: string) => worldPose(sk, c.sample(t)).pos[sk.index[b]];
      for (const b of ['LeftToes', 'RightToes']) {
        const a = at(0.05, b);
        for (const t of [0.15, 0.25, 0.35, 0.4]) {
          const p = at(t, b);
          expect(Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]), `${n} ${b} at ${t}`).toBeLessThan(0.005);
        }
      }
    }
  });

  it('the originals are still there', () => {
    const sk = buildSkeleton(randomRecipe(5, 'realistic', 'casual', 'human'));
    const names = buildClips(sk).map((c) => c.name);
    for (const n of ['Jump', 'JumpForward', 'JumpRunning', 'JumpHurdle']) expect(names).toContain(n);
  });
});
