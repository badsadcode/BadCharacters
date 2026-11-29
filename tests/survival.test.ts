import { describe, expect, it } from 'vitest';
import { randomRecipe, StyleId } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { worldPose } from '../src/core/anim';
import { clipCategory } from '../src/core/categories';

const NAMES = ['Surrender', 'SurrenderIdle', 'SurrenderKneel', 'SurrenderKneelIdle', 'EnterCarFromLeft', 'ExitCarFromLeft', 'EnterCarFromRight', 'ExitCarFromRight', 'OpenTrunk', 'SearchTrunk', 'CloseTrunk', 'SearchLow', 'SearchHigh', 'PourCan', 'PullStartCord', 'FillBottle', 'BandageArm', 'BandageLeg', 'StirPot', 'WarmHands', 'CatchBreath'];

describe('survival set', () => {
  for (const style of ['realistic', 'blocky', 'chibi'] as StyleId[]) {
    const ch = generateCharacter(randomRecipe(9, style, 'casual', 'human'));
    const sk = ch.skeleton;
    const H = sk.dims.H;
    const clip = (n: string) => ch.clips.find((c) => c.name === n)!;
    it(`${style}: every clip samples cleanly, has a category, and keeps its feet on the ground`, () => {
      for (const n of NAMES) {
        const c = clip(n);
        expect(c, n).toBeTruthy();
        expect(['survival', 'ride', 'combat']).toContain(clipCategory(n));
        for (let i = 0; i <= 12; i++) {
          const wp = worldPose(sk, c.sample((i / 12) * c.duration));
          for (const p of wp.pos) for (const v of p) expect(Number.isFinite(v)).toBe(true);
          if (/Car/.test(n)) continue;
          const low = Math.min(wp.pos[sk.index.LeftFoot][1], wp.pos[sk.index.RightFoot][1]);
          expect(low, `${n} @${i}`).toBeGreaterThan(-0.03 * H);
          expect(low, `${n} @${i}`).toBeLessThan(0.12 * H);
        }
      }
    });
    it(`${style}: getting into the car ends with the hips over the seat; out of it ends standing`, () => {
      const c = clip('EnterCarFromLeft');
      const seat = c.info!.seatHips as number[];
      const end = worldPose(sk, c.sample(c.duration)).pos[sk.index.Hips];
      expect(Math.abs(end[0] - seat[0])).toBeLessThan(0.03 * H);
      expect(Math.abs(end[1] - seat[1])).toBeLessThan(0.03 * H);
      const ex = worldPose(sk, clip('ExitCarFromLeft').sample(clip('ExitCarFromLeft').duration)).pos[sk.index.Hips];
      expect(Math.abs(ex[0])).toBeLessThan(0.02 * H);
      // the mirrored one sits on the other side
      const m = worldPose(sk, clip('EnterCarFromRight').sample(c.duration)).pos[sk.index.Hips];
      expect(m[0]).toBeCloseTo(-end[0], 2);
    });
  }
});

describe('planted feet', () => {
  const rc = randomRecipe(5, 'realistic', 'casual', 'human');
  const on = generateCharacter(rc);
  const off = generateCharacter({ ...rc, mesh: { ...rc.mesh, plantFeet: false } });
  const sk = on.skeleton;
  const drift = (ch: typeof on, n: string) => {
    const c = ch.clips.find((x) => x.name === n)!;
    const a = worldPose(sk, c.sample(0));
    let m = 0;
    for (let i = 1; i <= 16; i++) {
      const w = worldPose(sk, c.sample((i / 16) * c.duration));
      for (const b of ['LeftFoot', 'RightFoot']) m = Math.max(m, Math.hypot(...([0, 1, 2].map((k) => w.pos[sk.index[b]][k] - a.pos[sk.index[b]][k]) as [number, number, number])));
    }
    return m;
  };
  it('idles and standing clips keep their feet still', () => {
    for (const n of ['Idle', 'IdleTired', 'IdleDrunk', 'Talk', 'PoleRaft', 'AxeChop']) {
      expect(drift(on, n), n).toBeLessThan(0.025 * sk.dims.H);
      expect(drift(on, n), n).toBeLessThanOrEqual(drift(off, n) + 1e-6);
    }
  });
  it('clips that move the feet are untouched, and the switch gives the old clips back exactly', () => {
    for (const n of ['Walk', 'Run', 'LedgeHang', 'TurnLeft90', 'DeathForward', 'WallHugFrontLeft']) {
      const a = on.clips.find((c) => c.name === n)!.sample(0.3);
      const b = off.clips.find((c) => c.name === n)!.sample(0.3);
      expect(JSON.stringify(a), n).toBe(JSON.stringify(b));
    }
    expect(drift(off, 'IdleDrunk')).toBeGreaterThan(0.05);
  });
});

describe('surrender', () => {
  const ch = generateCharacter(randomRecipe(9, 'realistic', 'casual', 'human'));
  const sk = ch.skeleton;
  it('hands up above the head; kneeling with the hands behind the head', () => {
    const up = worldPose(sk, ch.clips.find((c) => c.name === 'SurrenderIdle')!.sample(0.5));
    for (const S of ['Left', 'Right']) expect(up.pos[sk.index[`${S}Hand`]][1]).toBeGreaterThan(up.pos[sk.index.Head][1]);
    const kn = worldPose(sk, ch.clips.find((c) => c.name === 'SurrenderKneelIdle')!.sample(0.5));
    expect(kn.pos[sk.index.Head][1]).toBeLessThan(0.8 * sk.dims.H);
    for (const S of ['Left', 'Right']) {
      const h = kn.pos[sk.index[`${S}Hand`]];
      const hd = kn.pos[sk.index.Head];
      expect(h[2]).toBeLessThan(hd[2]);
      expect(Math.hypot(h[0] - hd[0], h[1] - hd[1], h[2] - hd[2])).toBeLessThan(0.18 * sk.dims.H);
    }
  });
});
