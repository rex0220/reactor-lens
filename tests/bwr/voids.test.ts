// 泡の割合の動きの内訳（UI-22。設計書 7.9、AD-46、付録 F.7）
import { describe, expect, it } from 'vitest';
import type { SectionLength } from '../../src/engine';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';
import { type Digest, joinDigests } from '../../src/explain';
import { causesOf, joinShares, type VoidShares } from '../../src/explain/voids';
import type { BwrSampleId } from '../../src/samples';
import { plantOf } from '../../src/share/experiment';
import { bwr } from './helpers';
import { causesIn, replay } from './judge';
import { stage } from './story-tools';

const plant = (id: BwrSampleId): BwrPlant => plantOf(id) as BwrPlant;
/** `lengths` の長さで順に進めた、区間ごとの要約 */
function digestsOf(made: BwrPlant, lengths: readonly SectionLength[]): readonly Digest<'bwr'>[] {
  const at = stage(made);
  return lengths.map((length) => {
    at.step(length);
    return at.player.digestOf(at.player.record) as Digest<'bwr'>;
  });
}
const join = (all: readonly Digest<'bwr'>[]): Digest<'bwr'> => all.reduce((sum, one) => joinDigests<'bwr'>(sum, one));
/** ポイント。書く桁（0.01）に丸める */
const points = ({ voids }: Digest<'bwr'>): Record<string, number> => Object.fromEntries(Object.entries(causesOf(voids as VoidShares)).map(([cause, share]) => [cause, Number((share * 100).toFixed(2)) || 0]));
const change = ({ first, last }: Digest<'bwr'>): number => (last.void - first.void) * 100;
/** 0.01 の桁で、1 つまでの違い。試作とは、つぶれた分の求め方が違う（付録 C.24） */
const near = (value: number): number => expect.closeTo(value, 1.69) as number;
const seconds = (count: number): readonly SectionLength[] => Array.from({ length: count }, () => 1 as const);

describe('試作の値と合う（付録 F.7）', () => {
  const ROWS: readonly (readonly [id: BwrSampleId, at: number, change: number, heat: number, flow: number, pressure: number])[] = [
    ['bwr-flow-1', 20, 0.83, -0.99, 1.73, 0.09],
    ['bwr-flow-1', 50, 3.11, -6.08, 8.87, 0.31],
    ['bwr-valve-1', 20, -0.27, 0.31, 0, -0.58],
    ['bwr-valve-1', 32, -0.63, 0.98, 0, -1.6],
    ['bwr-void-1', 18, 0.65, 0.75, 0, -0.1],
  ];
  it.each(ROWS)('%s、始めから %d 秒', (id, at, moved, heat, flow, pressure) => {
    const all = digestsOf(plant(id), seconds(at + 3));
    const upTo = all.filter(({ last }) => last.tick <= at * 200);
    expect(upTo.at(-1)?.last.tick).toBe(at * 200);
    const joined = join(upTo);
    expect([Number(change(joined).toFixed(2)), points(joined)]).toEqual([near(moved), { heat: near(heat), flow: near(flow), pressure: near(pressure), late: 0 }]);
  });
  it('流量の実験の 600 秒', () => {
    const joined = join(digestsOf(plant('bwr-flow-1'), [600, 600]));
    expect([Number(change(joined).toFixed(2)), points(joined)]).toEqual([near(2.42), { heat: near(-6.95), flow: near(9.08), pressure: near(0.29), late: 0 }]);
  });
});

describe('内訳の合計と、まとめ方', () => {
  const made = { 流量: plant('bwr-flow-1'), 弁: plant('bwr-valve-1'), 正の係数: plant('bwr-void-1'), 係数の無い流量: bwr(['core.void', 0], ['schedule', [{ at: 10, set: { flow: 60 } }]]) };
  it.each(Object.entries(made))('%s: 4 つの合計は、泡の割合の差と 0.001 ポイントまで合う', (_, one) => {
    for (const digest of digestsOf(one, [...seconds(35), 60, 60])) {
      const total = Object.values(causesOf(digest.voids as VoidShares)).reduce((sum, share) => sum + share) * 100;
      expect(Math.abs(total - change(digest))).toBeLessThan(0.001);
    }
  });

  it.each(Object.entries(made))('%s: 細かい区間をまとめた内訳は、1 度に求めた内訳と同じ', (_, one) => {
    // 10 秒から、大きなできごとか 60 秒まで。1 分の区間 1 件と、1 秒の区間をまとめたもの
    const long = digestsOf(one, [60, 60])[1] as Digest<'bwr'>;
    const short = join(digestsOf(one, seconds(60)).filter(({ first, last }) => first.tick >= long.first.tick && last.tick <= long.last.tick));
    expect([short.first.tick, short.last.tick]).toEqual([long.first.tick, long.last.tick]);
    const [a, b] = [causesOf(short.voids as VoidShares), causesOf(long.voids as VoidShares)];
    for (const cause of ['heat', 'flow', 'pressure', 'late'] as const) expect(Math.abs(a[cause] - b[cause])).toBeLessThan(1e-13);
    expect(short).toEqual({ ...long, voids: short.voids, calm: short.calm });
  });

  it('圧力が速く動く区間でも、合計は、泡の割合の差と 0.001 ポイントまで合う', () => {
    // 弁を絞って圧力を上げ、スクラムする。初めの 1 秒で、0.23 MPa 上がる。つぶれた分を、刻みの終わりの泡の割合で求めると、0.0036 ポイントずれる（付録 C.24）
    const at = stage(bwr(['core.void', 72.6], ['core.doppler', -1.87]));
    at.control({ valve: 0.9 });
    at.step(60);
    at.control({ scram: true });
    at.step(1);
    const digest = at.player.digestOf(at.player.record) as Digest<'bwr'>;
    expect(digest.last.pressure - digest.first.pressure).toBeGreaterThan(0.2e6);
    const total = Object.values(causesOf(digest.voids as VoidShares)).reduce((sum, share) => sum + share) * 100;
    expect(Math.abs(total - change(digest))).toBeLessThan(0.001);
  });

  it('まとめる順によらない', () => {
    const [a, b, c] = digestsOf(made.弁, seconds(13)).slice(10).map(({ voids }) => voids) as [VoidShares, VoidShares, VoidShares];
    const [left, right] = [causesOf(joinShares(joinShares(a, b), c)), causesOf(joinShares(a, joinShares(b, c)))];
    for (const cause of ['heat', 'flow', 'pressure', 'late'] as const) expect(left[cause]).toBeCloseTo(right[cause], 15);
  });

  it('わけごとの式を別々に積分した値と、0.001 ポイントまで合う。前からの遅れは、区間の初めの差が減った分', () => {
    const at = stage(made.弁);
    for (let count = 0; count < 34; count += 1) {
      const before = at.player.record;
      at.step(1);
      const { record } = at.player;
      const mine = causesIn(made.弁, [replay(made.弁, before, record, 20)]);
      const theirs = causesOf((at.player.digestOf(record) as Digest<'bwr'>).voids as VoidShares);
      for (const cause of ['heat', 'flow', 'pressure', 'late'] as const) expect(Math.abs(theirs[cause] * 100 - mine[cause])).toBeLessThan(0.001);
    }
  });
});
