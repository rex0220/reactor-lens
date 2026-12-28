// キセノンとホウ素の 3 つの実験の結末が、12 個の仮の値を 20% ずつ増減した 4,096 通りで変わらないか（TST-07・TST-08）。合否の表は設計書 6.7
import { initialState, type Plant, type State } from '../../src/engine/pwr-only';
import { compilePlant } from '../../src/engine/definition/compile';
import { currentReactivity, rodsOut } from '../../src/engine/state';
import { SAMPLES } from '../../src/samples';
import { COMBINATIONS, type Json, plantOf, type SlowSampleId, variant } from '../helpers';
import { runTicks } from '../run';
import { every, type Report, Tally } from './report';
import { ENDS, kindOf } from './steps';
import { cover, watchUse } from './unused';

const HOUR = 3600;
/** 40 時間の実験は、0.1 秒の刻みで計算してよい（TST-08） */
export const COARSE = 10;
const FINE = 200;

/** 合否に使う値。単位は、名前の終わりのとおり。反応度のほかは、割合で比べる */
type Values = Readonly<Record<string, number>>;
interface Seen {
  readonly kinds: readonly string[];
  readonly state: State;
  readonly values: Values;
  /** 一度も使われなかった仮の値の桁（unused.ts） */
  readonly unused: number;
}
interface Sample {
  /** 値を調べる間隔（s）。0 なら、すべての刻み */
  readonly every: number;
  readonly ticksPerSecond: number;
  /** 起きるできごとのすべて（6.7 の表） */
  readonly kinds: readonly string[];
  /** すべての通りで満たす幅。両端を含む */
  readonly rules: Readonly<Record<string, readonly [low: number, high: number]>>;
}
/** ちょうどの値を含まない側の端 */
const over = (value: number): number => value * (1 + Number.EPSILON);

export const SLOW_RULES: Readonly<Record<SlowSampleId, Sample>> = {
  'xenon-pit-1': {
    every: 60,
    ticksPerSecond: COARSE,
    kinds: ['scheduled', 'scram', 'rods-out -', 'rods-out +'],
    rules: { '谷に入る 時間': [1.5, 5.5], '底 時間': [7.5, 8.5], '底 pcm': [-Infinity, -200], '谷を出る 時間': [11.5, 19.5] },
  },
  'xenon-day-1': {
    every: 60,
    ticksPerSecond: COARSE,
    kinds: ['scheduled'],
    rules: { '山からの下がり K': [over(3), Infinity], '底からの上がり K': [over(5), Infinity], '終わりの核分裂の出力 %': [89.5, 92.5] },
  },
  'boron-dilute-1': {
    every: 0,
    ticksPerSecond: FINE,
    kinds: ['scheduled', 'boron-arrived'],
    rules: { '核分裂の出力の最大 %': [0, 102], '終わりの核分裂の出力 %': [99.9, 100.1], '水の上がり K': [over(1.5), Infinity] },
  },
};

/** 実験を `seconds` 秒まで動かし、合否に使う値を求める。途中までなら、まだ決まらない値は `NaN` になる */
export function observeSlow(id: SlowSampleId, json: Json, ticksPerSecond = SLOW_RULES[id].ticksPerSecond, seconds = ENDS[id], watch: (plant: Plant, state: State) => void = () => {}): Seen {
  const plant = compilePlant(plantOf(json).definition, ticksPerSecond);
  const start = initialState(plant);
  const use = watchUse(plant);
  const step = Math.max(SLOW_RULES[id].every * ticksPerSecond, 1);
  const bottom = { value: Infinity, at: Number.NaN };
  let [highest, peak, dip] = [0, -Infinity, Infinity];
  const { state, events } = runTicks(plant, seconds, (now) => {
    use.see(now);
    if (now.tick % step !== 0) return;
    watch(plant, now);
    highest = Math.max(highest, now.neutron);
    const [hours, warmed] = [now.tick / ticksPerSecond / HOUR, now.water - start.water];
    if (hours <= 0.5) peak = Math.max(peak, warmed);
    else dip = Math.min(dip, warmed);
    if (id !== 'xenon-pit-1') return;
    const out = rodsOut(plant, currentReactivity(plant, now));
    if (out < bottom.value) [bottom.value, bottom.at] = [out, hours];
  });
  const crossedAt = (isEnough: boolean): number => (events.find((event) => event.kind === 'rods-out' && event.isEnough === isEnough)?.tick ?? Number.NaN) / ticksPerSecond / HOUR;
  const warmed = state.water - start.water;
  const values: Record<SlowSampleId, () => Values> = {
    'xenon-pit-1': () => ({ '谷に入る 時間': crossedAt(false), '底 時間': bottom.at, '底 pcm': bottom.value * 1e5, '谷を出る 時間': crossedAt(true) }),
    'xenon-day-1': () => ({ '山からの下がり K': peak - dip, '底からの上がり K': warmed - dip, '終わりの核分裂の出力 %': state.neutron * 100 }),
    'boron-dilute-1': () => ({ '核分裂の出力の最大 %': highest * 100, '終わりの核分裂の出力 %': state.neutron * 100, '水の上がり K': warmed }),
  };
  return { kinds: events.map(kindOf), state, values: values[id](), unused: use.unused() };
}

/** 番号で選んだ組み合わせを、実験の最後まで計算する（TST-07） */
export function checkSlowOutcomes(id: SlowSampleId, indexes: Iterable<number>): Report {
  const { kinds: expected, rules, ticksPerSecond } = SLOW_RULES[id];
  const tally = new Tally();
  const runs = cover(indexes, (representative) => {
    const { kinds, state, values, unused } = observeSlow(id, variant(SAMPLES[id], representative));
    const write = (index: number): void => {
      tally.checked += 1;
      tally.count(kinds.join('・') || 'できごと無し');
      // 範囲の端に届けば、できごとが増えるので、下の比べで見つかる
      if (state.tick !== ENDS[id] * ticksPerSecond || state.applied !== 1) tally.failures.push(`${index}: 最後まで進まない`);
      if (kinds.join() !== expected.join()) tally.failures.push(`${index}: できごと ${kinds.join('・')}`);
      if ((state.scram?.reason ?? null) !== (id === 'xenon-pit-1' ? 'manual' : null)) tally.failures.push(`${index}: スクラム ${state.scram?.reason}`);
      for (const [name, [low, high]] of Object.entries(rules)) {
        const value = values[name] as number;
        tally.width(name, value);
        if (!(value >= low && value <= high)) tally.failures.push(`${index}: ${name} ${value}`);
      }
    };
    return { unused, write };
  });
  tally.count('（計算した数）', runs);
  return tally;
}

/** 0.1 秒の刻みと製品の刻みで、できごとの種類と順、合否に使う値の差を比べる（TST-08）。`json` ごとに 1 件 */
export function compareTicks(id: SlowSampleId, jsons: Iterable<Json>, seconds = ENDS[id]): Report {
  const tally = new Tally();
  for (const json of jsons) {
    const [coarse, fine] = [observeSlow(id, json, COARSE, seconds), observeSlow(id, json, FINE, seconds)];
    tally.checked += 1;
    const name = `${id} ${tally.checked} 件目`;
    if (coarse.kinds.join() !== fine.kinds.join()) tally.failures.push(`${name}: できごと ${coarse.kinds.join('・')} / ${fine.kinds.join('・')}`);
    for (const [key, value] of Object.entries(fine.values)) {
      const isReactivity = key.endsWith('pcm');
      const gap = isReactivity ? Math.abs(coarse.values[key]! - value) : Math.abs(coarse.values[key]! / value - 1) * 100;
      tally.width(`${key}の差 ${isReactivity ? 'pcm' : '%'}`, gap);
      if (!(gap <= (isReactivity ? 1 : 0.1))) tally.failures.push(`${name}: ${key} ${coarse.values[key]} / ${value}`);
    }
  }
  return tally;
}

/** 標準の値と、511 個おきの 9 通り（TST-08） */
export const compared = (id: SlowSampleId): Json[] => [SAMPLES[id], ...every(511, COMBINATIONS).map((index) => variant(SAMPLES[id], index))];
