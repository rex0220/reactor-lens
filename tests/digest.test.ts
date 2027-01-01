import { describe, expect, it } from 'vitest';
import { type Glance, initialState, inspect, type Readings } from '../src/engine/pwr-only';
import { joinDigests } from '../src/explain';
import { type Band, createDigester, isCalm, written } from '../src/explain/digest';
import { courseOf, type Part, type Reason } from '../src/explain/leg';
import { SAMPLES } from '../src/samples';
import { fixed } from '../src/text/format';
import { plantOf, randomNumbers } from './helpers';
import type { Digest } from './pwr';

// 区間の要約と、熱出力の動きの分け方（UI-05・GEN-04。設計書 5.9、AD-28、付録 B.6）。値の並びをじかに渡して、数え上げた答えと比べる。

const plant = plantOf(SAMPLES['steady-1']);
const start = initialState(plant);
/** 熱出力（定格の %）と、反応度の 3 つの内訳（pcm）から作る、1 刻みの値 */
function glance(tick: number, percent: number, [rods, doppler, moderator]: readonly [number, number, number]): Glance {
  const parts = { rods: rods * 1e-5, doppler: doppler * 1e-5, moderator: moderator * 1e-5, xenon: 0, boron: 0 };
  return { tick, power: (percent / 100) * plant.rated.power, neutron: percent / 100, reactivity: { ...parts, total: parts.rods + parts.doppler + parts.moderator }, fuel: 900 + tick, water: 580 + tick, rod: tick / 1000, slow: null, rodControl: null };
}
function digestOf(list: readonly Glance[]): Digest {
  const digester = createDigester(plant, start, null);
  for (const each of list) digester.tick(each);
  return digester.end() as Digest;
}
const bandOf = (list: readonly Glance[]): Band => {
  const [powers, totals] = [list.map(({ power }) => power), list.map(({ reactivity }) => reactivity.total)];
  return { low: Math.min(...powers), high: Math.max(...powers), lowReactivity: Math.min(...totals), highReactivity: Math.max(...totals) };
};
/** すべてを並べて数え上げた答え。同じ高さなら、早いほう */
function counted(list: readonly Glance[]): Omit<Digest, 'calm' | 'flows' | 'voids' | 'startup' | 'rods'> {
  const powers = list.map(({ power }) => power);
  const turnAt = (index: number) => ({ at: list[index] as Glance, before: bandOf(list.slice(0, index + 1)), after: bandOf(list.slice(index)) });
  return { first: list[0] as Glance, last: list.at(-1) as Glance, all: bandOf(list), top: turnAt(powers.indexOf(Math.max(...powers))), bottom: turnAt(powers.indexOf(Math.min(...powers))) };
}

describe('書いた桁の数字（1RB-07・1E-01）', () => {
  it('画面に書く数字と、いつも同じ。ちょうど境目の値でも', () => {
    const numberIn = (value: number): number => Number(fixed(value, 1).replaceAll(',', '').replace('−', '-'));
    expect([written(100.05), fixed(100.05, 1), written(-0.04), written(0.05), written(-63.85)]).toEqual([1000, '100.0', 0, 1, -639]);
    const random = randomNumbers(6);
    for (let count = 0; count < 5000; count += 1) {
      const value = (Math.round((random() - 0.5) * 40_000) + 0.5) / 10 + (random() < 0.5 ? 0 : (random() - 0.5) * 1e-11);
      expect(written(value) / 10, String(value)).toBeCloseTo(numberIn(value), 9);
    }
  });
});

describe('区間の要約（AD-28・AD-29）', () => {
  it('書いた桁の数字は、画面と同じく、0 から離れるほうへ丸める', () => {
    expect([1.04, 1.05, 1.06, -1.04, -1.05, -1.06, -0.04, 0].map((value) => written(value))).toEqual([10, 11, 11, -10, -11, -11, 0, 0]);
  });

  it('山と谷と、そこまで・そこからの幅が、数え上げた答えと同じ。2 つをつなげても同じ', () => {
    const random = randomNumbers(11);
    for (let run = 0; run < 400; run += 1) {
      // 同じ値が何度も出るように、少ない種類から選ぶ
      const list = Array.from({ length: 2 + Math.floor(random() * 12) }, (_, tick) => glance(tick, 97 + Math.floor(random() * 6), [Math.floor(random() * 9) - 4, 0, 0]));
      const whole = digestOf(list);
      expect(whole).toEqual({ ...counted(list), calm: null, flows: null, voids: null, startup: null, rods: null });
      const cut = 1 + Math.floor(random() * (list.length - 1));
      // 後の区間は、前の区間の終わりから始まる
      expect(joinDigests(digestOf(list.slice(0, cut)), digestOf(list.slice(cut - 1)))).toEqual(whole);
    }
  });

  it('キセノンの 4 つの内訳の和は、台形で足す。つなげると、足した値になる（6.9）', () => {
    const slow = plantOf(SAMPLES['xenon-day-1']);
    const from = initialState(slow);
    const readings = inspect(slow, from);
    const rates = (scale: number): Readings => ({ ...readings, slow: { ...readings.slow!, rates: { fromIodine: 4 * scale, fromFission: 3 * scale, absorbed: 2 * scale, decayed: scale } } });
    const digestFor = (marks: readonly (readonly [tick: number, scale: number])[]): Digest => {
      const digester = createDigester(slow, from, null);
      digester.tick(glance(0, 100, [0, 0, 0]));
      for (const [tick, scale] of marks) digester.mark({ ...from, tick }, rates(scale));
      return digester.end() as Digest;
    };
    const flowsOf = (seconds: number) => ({ fromIodine: 4 * seconds, fromFission: 3 * seconds, absorbed: 2 * seconds, decayed: seconds });
    expect(digestFor([[0, 1]]).flows).toEqual(flowsOf(0));
    // 0〜20 刻みは 0.1 秒で 1 から 3、20〜30 刻みは 0.05 秒で 3 から 1
    const [a, b] = [digestFor([[0, 1], [20, 3]]), digestFor([[20, 3], [30, 1]])];
    for (const [digest, seconds] of [[a, 0.2], [b, 0.1], [joinDigests(a, b), 0.3], [digestFor([[0, 1], [20, 3], [30, 1]]), 0.3]] as const) {
      for (const [part, value] of Object.entries(flowsOf(seconds))) expect(digest.flows?.[part as 'decayed']).toBeCloseTo(value, 12);
    }
    expect(joinDigests({ ...a, flows: null }, b).flows).toBeNull();
  });

  it('落ち着き始めた時刻は、つなげると、後の区間のものになる', () => {
    const digest = digestOf([glance(0, 100, [0, 0, 0]), glance(3000, 100, [0, 0, 0])]);
    expect([joinDigests({ ...digest, calm: 5 }, { ...digest, calm: null }).calm, joinDigests({ ...digest, calm: null }, { ...digest, calm: 7 }).calm]).toEqual([null, 7]);
    expect([null, 1000, 1001].map((calm) => isCalm(plant, { ...digest, calm }))).toEqual([false, true, false]);
  });
});

describe('熱出力の動きの分け方と、わけ（AD-28）', () => {
  type Row = readonly [name: string, list: readonly (readonly [percent: number, total: number])[], reason: Reason, move: -1 | 0 | 1];
  const ROWS: readonly Row[] = [
    ['正のまま上がった', [[100, 1], [101, 5], [102, 2]], 'sign', 1],
    ['正から 0 になる間に上がった', [[100, 5], [101, 2], [102, 0]], 'sign', 1],
    ['0 から正になる間に上がった', [[100, 0], [101, 2], [102, 5]], 'sign', 1],
    ['負のまま下がった', [[102, -1], [101, -5], [100, -2]], 'sign', -1],
    ['途中で負になった（1RB-01）', [[100, 3], [101, -2], [102, 3]], 'facts', 1],
    ['途中で正になった（1RB-01）', [[102, -3], [101, 2], [100, -3]], 'facts', -1],
    ['負だが増えて、上がった', [[100, -5], [101, -3], [102, -1]], 'still', 1],
    ['正だが減って、下がった（P13）', [[102, 5], [101, 3], [100, 1]], 'still', -1],
    ['負から正に増えて、上がった', [[100, -5], [101, 1], [102, 4]], 'through', 1],
    ['負から 0 に増えて、上がった', [[100, -5], [101, -1], [102, 0]], 'through', 1],
    ['正から負に減って、下がった', [[102, 5], [101, 1], [100, -4]], 'through', -1],
    ['負で減ったのに、上がった', [[100, -1], [101, -3], [102, -5]], 'facts', 1],
    ['ずっと 0 なのに、上がった', [[100, 0], [101, 0], [102, 0]], 'facts', 1],
    ['書いた桁では、正が 0 と同じ', [[100, 0.04], [101, 0.04], [102, 0.04]], 'facts', 1],
    ['書いた桁では、熱出力が同じ', [[100, 3], [100.02, 3], [100.04, 3]], 'same', 0],
  ];
  it.each(ROWS)('%s', (_, list, reason, move) => {
    const course = courseOf(plant, digestOf(list.map(([percent, total], tick) => glance(tick, percent, [total, 0, 0]))));
    expect([course.extreme, course.legs.map((leg) => [leg.reason, leg.move])]).toEqual([null, [[reason, move]]]);
  });

  type Bent = readonly [name: string, powers: readonly number[], kind: 'peak' | 'trough', tick: number, reasons: readonly Reason[]];
  const RHO = [3, 3, 3, -3, -3, 3, 3];
  const BENT: readonly Bent[] = [
    ['山が 1 つ', [100, 101, 103, 102, 101], 'peak', 2, ['sign', 'through']],
    ['山の後に、もう 1 つ谷がある', [100, 102, 105, 98, 97, 99], 'peak', 2, ['sign', 'facts']],
    ['谷が 1 つ', [100, 97, 95, 96, 98], 'trough', 2, ['facts', 'facts']],
    ['谷の前に、低い山がある', [100, 102, 90, 95, 98], 'trough', 2, ['facts', 'facts']],
    ['山が、前と後から遠い', [100, 98, 110, 105, 99], 'peak', 2, ['facts', 'through']],
    ['谷が、前と後から遠い', [100, 104, 103, 80, 99], 'trough', 3, ['facts', 'facts']],
    ['同じだけ離れていれば、山', [100, 105, 95, 100, 100], 'peak', 1, ['sign', 'facts']],
  ];
  it.each(BENT)('%s: 分けて、もう 1 つの山か谷がある側には、わけを書かない（付録 B.6）', (_, powers, kind, tick, reasons) => {
    const course = courseOf(plant, digestOf(powers.map((percent, at) => glance(at, percent, [RHO[at] as number, 0, 0]))));
    expect([course.extreme?.kind, course.extreme?.tick, course.legs.map((leg) => leg.reason)]).toEqual([kind, tick, reasons]);
    expect(course.extreme?.power).toBeCloseTo((powers[tick] as number) / 100, 12);
    // 2 つに分けた前と後は、山か谷でつながる
    expect(course.legs.map(({ power }) => power.map((share) => Math.round(share * 100)))).toEqual([[powers[0], powers[tick]], [powers[tick], powers.at(-1)]]);
  });

  type Moved = readonly [name: string, change: readonly [number, number, number], part: Part | null];
  const MOVED: readonly Moved[] = [
    ['いちばん動いたもの', [10, 3, 1], 'rods'],
    ['逆向きに大きく動いたものは、選ばない', [5, -4, 2], 'rods'],
    ['合計が減ったら、減らしたもの', [5, -4, -6], 'moderator'],
    ['ドップラー', [0, -8, 3], 'doppler'],
    ['合計が、書いた桁で動かない', [5, -5, 0.04], null],
    ['1 つずつは、書いた桁で動かない', [0.04, 0.04, 0.04], null],
  ];
  it.each(MOVED)('反応度を動かしたもの: %s（1RB-02・1RB-07）', (_, change, part) => {
    const [from, to] = [glance(100, 100, [0, 0, 0]), glance(200, 100, change)];
    const { mover } = courseOf(plant, digestOf([from, to])).legs[0];
    if (part === null) return expect(mover).toBeNull();
    const causes: Partial<Record<Part, readonly number[]>> = { rods: [from.rod, to.rod], doppler: [from.fuel, to.fuel], moderator: [from.water, to.water] };
    expect([mover?.part, [mover?.from, mover?.to]]).toEqual([part, causes[part]]);
    expect(mover?.change).toBeCloseTo(change[['rods', 'doppler', 'moderator'].indexOf(part)]! * 1e-5, 12);
  });
});
