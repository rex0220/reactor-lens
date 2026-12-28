// 4 つの実験の結末が、12 個の仮の値を 20% ずつ増減した 4,096 通りで変わらないか（TST-03）。合否の表は設計書 3.8
import { initialState, type Plant, type PlantEvent, type State } from '../../src/engine/pwr-only';
import { thermalPower } from '../../src/engine/kinetics';
import { boilingMargin, currentReactivity } from '../../src/engine/state';
import { SAMPLES } from '../../src/samples';
import { COMBINATIONS, type FastSampleId, plantOf, variant } from '../helpers';
import { endOf, runTicks } from '../run';
import { every, type Report, Tally } from './report';
import { cover, watchUse } from './unused';

interface Outcome {
  readonly start: State;
  readonly state: State;
  readonly scram: Extract<PlantEvent, { kind: 'scram' }> | undefined;
  /** 熱出力（定格を 1 とする）と圧力（Pa）の、途中の最大 */
  readonly highestPower: number;
  readonly highestPressure: number;
  /** 終わりの、熱出力、1 次系の平均の温度の変化（K）、反応度の内訳 */
  readonly power: number;
  readonly warmed: number;
  readonly doppler: number;
  readonly moderator: number;
}
const within = (value: number, low: number, high: number): boolean => value >= low && value <= high;

/** 実験ごとの、終わりの時刻（s）と、満たすべきこと */
const RULES: Record<FastSampleId, { seconds: number; rules: Record<string, (plant: Plant, outcome: Outcome, events: readonly PlantEvent[]) => boolean> }> = {
  'steady-1': {
    seconds: 600,
    rules: {
      できごとが無い: (_, __, events) => events.length === 0,
      ずれが100万分の1以下: (_, { start, state }) => (['neutron', 'fuel', 'water', 'steamSide', 'flow', 'pressure'] as const).every((key) => Math.abs(state[key] / start[key] - 1) <= 1e-6),
    },
  },
  'rod-out-1': {
    seconds: 910,
    rules: {
      スクラムしない: (_, { scram }) => !scram,
      熱出力の最大: (_, { highestPower }) => within(highestPower, 1.05, 1.15),
      終わりの熱出力: (_, { power }) => within(power, 0.999, 1.001),
      水が温まる: (_, { warmed }) => warmed > 1,
      内訳の符号: (_, { doppler, moderator }) => doppler < 0 && moderator < 0,
    },
  },
  'load-drop-1': {
    seconds: 910,
    rules: {
      スクラムしない: (_, { scram }) => !scram,
      熱出力の最大: (_, { highestPower }) => highestPower <= 1.0001,
      圧力の最大: (_, { highestPressure }) => highestPressure > 15.55e6,
      終わりの熱出力: (_, { power }) => within(power, 0.899, 0.901),
      水が温まる: (_, { warmed }) => warmed > 1,
      内訳の符号: (_, { doppler, moderator }) => doppler > 0 && moderator < 0,
    },
  },
  'pump-stop-1': {
    seconds: 3610,
    rules: {
      流量低でスクラム: (plant, { scram }) => scram?.reason === 'low-flow' && within(scram.tick / plant.ticksPerSecond - 10, 0.5, 2),
      終わりの熱出力: (_, { power }) => within(power, 0.012, 0.015),
      自然循環: (_, { state }) => within(state.flow, 0.04, 0.07),
    },
  },
};

/** 番号で選んだ組み合わせを、実験の最後まで計算する */
export function checkOutcomes(id: FastSampleId, indexes: Iterable<number>): Report {
  const { seconds, rules } = RULES[id];
  const tally = new Tally();
  const runs = cover(indexes, (representative) => {
    const plant = plantOf(variant(SAMPLES[id], representative));
    const start = initialState(plant);
    const use = watchUse(plant);
    let [highestPower, highestPressure, margin] = [0, 0, Infinity];
    const { state, events } = runTicks(plant, seconds, (now) => {
      use.see(now);
      highestPower = Math.max(highestPower, thermalPower(plant.kinetics, now.neutron, now.decay));
      highestPressure = Math.max(highestPressure, now.pressure);
      if (now.tick % 20 === 0) margin = Math.min(margin, boilingMargin(plant, now));
    });
    const scram = events.find((event) => event.kind === 'scram');
    const { doppler, moderator } = currentReactivity(plant, state);
    const power = thermalPower(plant.kinetics, state.neutron, state.decay);
    const warmed = state.water - start.water;
    const outcome: Outcome = { start, state, scram, highestPower, highestPressure, power, warmed, doppler, moderator };

    const write = (index: number): void => {
      tally.checked += 1;
      tally.count([...new Set(events.map((event) => ('reason' in event ? `${event.kind} ${event.reason}` : event.kind)))].join('・') || 'できごと無し');
      if (state.tick !== seconds * plant.ticksPerSecond || endOf(events)) tally.failures.push(`${index}: 最後まで進まない`);
      // どの実験も、予定の操作は 1 つまでで、手でスクラムするものは無い
      const planned = events.filter((event) => event.kind === 'scheduled' || (event.kind === 'scram' && event.reason === 'manual')).map(({ kind, tick }) => `${kind} ${tick}`);
      if (planned.join() !== plant.schedule.map(({ tick }) => `scheduled ${tick}`).join()) tally.failures.push(`${index}: 予定の操作 ${planned.join('・')}`);
      for (const [name, isMet] of Object.entries(rules)) if (!isMet(plant, outcome, events)) tally.failures.push(`${index}: ${name}`);
      tally.width('熱出力の最大 %', highestPower * 100);
      tally.width('終わりの熱出力 %', power * 100);
      tally.width('圧力の最大 MPa', highestPressure / 1e6);
      tally.width('余裕の最小 K', margin);
      tally.width('1 次系の平均の変化 K', warmed);
      tally.width('ドップラー pcm', doppler * 1e5);
      tally.width('減速材 pcm', moderator * 1e5);
      tally.width('終わりの流量 %', state.flow * 100);
      if (scram) tally.width('操作からスクラムまで 秒', scram.tick / plant.ticksPerSecond - 10);
    };
    return { unused: use.unused(), write };
  });
  tally.count('（計算した数）', runs);
  return tally;
}

/** ふだんのテストで調べる 66 通り。63 個おきなら、どの値も、低いほうと高いほうが 33 通りずつになる（設計書 3.9） */
export const SOME = every(63, COMBINATIONS);
