// でたらめな定義と操作（ENG-07・TST-02・PHY-07）。区間ごとに `advance()` で進め、同じ区間を 1 刻みずつもう一度進めて、途中も調べる
import { advance, initialState, restoreState, SECTION_LENGTHS, type SectionLength, type State, withControls } from '../../src/engine/pwr-only';
import { PRESSURE_LIMIT, VOLUME_LIMIT } from '../../src/engine/constants';
import { type Change, compilePlant, type Plant } from '../../src/engine/definition/compile';
import { totalReactivity } from '../../src/engine/kinetics';
import { steamVolume, waterVolume } from '../../src/engine/pressurizer';
import { boilingMargin, currentReactivity, type RangeEnd, rangeEnd } from '../../src/engine/state';
import { type Json, plantOf, put, randomNumbers, slowItems, standard, TWELVE } from '../helpers';
import { endOf, isBroken, stepper } from '../run';
import { type Report, Tally } from './report';
import { kindOf } from './steps';

/** 範囲の端を超えた量。端ごとの、名前と単位 */
export const OVERSHOOT: Record<RangeEnd, readonly [name: string, amount: (plant: Plant, state: State) => number]> = {
  prompt: ['行き過ぎ（反応度）pcm', (plant, state) => (totalReactivity(currentReactivity(plant, state)) - plant.kinetics.delayedFraction) * 1e5],
  boiling: ['行き過ぎ（沸騰）K', (plant, state) => -boilingMargin(plant, state)],
  fuel: ['行き過ぎ（燃料）K', (plant, state) => state.fuel - plant.fuelLimit],
  pressure: ['行き過ぎ（圧力）MPa', (_, state) => (state.pressure - PRESSURE_LIMIT) / 1e6],
  full: ['行き過ぎ（加圧器）m³', (plant, state) => VOLUME_LIMIT - steamVolume(plant, state.water)],
  empty: ['行き過ぎ（加圧器）m³', (plant, state) => VOLUME_LIMIT - waterVolume(plant, state.water)],
};

/** v1.0.0 のときの 4 つ。1 時間を混ぜると、種ごとの並びが変わって前の記録と比べられず、時間も 5 倍になる。1 時間の区間は、`isSlow` のほうで調べる */
export const LENGTHS = SECTION_LENGTHS.filter((length) => length <= 600);

/** キセノンが増えて減るまで進むように、1 時間を多めにする */
export const SLOW_LENGTHS = [...LENGTHS, 3600, 3600, 3600] as const;

/** 収支の残りの下限（J。PHY-07、P40）。丸め誤差がいつも同じ向きに出ると、1 時間で、標準の熱容量なら 90 J、20% 増やした定義なら 107 J までになる（付録 C.16） */
const REST = 110;

/** 外へ出して読み戻しても、同じ状態になるか（SHR-02）。出力・群・範囲の端の行き過ぎの幅も、ここで調べられる（設計書 8.6） */
export function isPassed(plant: Plant, state: State): boolean {
  const { applied: _, ...json }: Json = JSON.parse(JSON.stringify(state));
  const read = restoreState(plant, json);
  return read !== null && JSON.stringify(read) === JSON.stringify(state);
}

/**
 * `advance()` で 1 区間進め、同じ区間を 1 刻みずつもう一度進めて、途中の値・収支・範囲の端を調べる。途中の状態は、1 刻み前のものと一緒に `see` に渡す。
 * おかしければ `fail` で知らせる。計算できなければ `null` を返す。
 */
export function walkSection(plant: Plant, state: State, length: SectionLength, tally: Tally, fail: (what: string) => void, see: (now: State, before: State) => void) {
  const result = advance(plant, state, length);
  if (result.kind !== 'advanced') {
    fail(`${result.kind} ${result.reason}`);
    return null;
  }
  const next = stepper(plant);
  let [now, before] = [state, state];
  while (now.tick < result.state.tick) {
    before = now;
    ({ state: now } = next(now));
    if (isBroken(now)) fail(`${now.tick} 刻みの値がおかしい`);
    see(now, before);
  }
  if (JSON.stringify(now) !== JSON.stringify(result.state)) fail('1 刻みずつ進めた状態と違う');

  const { fission, decay, residual } = result.energy;
  if (!(Math.abs(residual) <= Math.max(REST, (fission + decay) * 1e-6))) fail(`収支の残り ${residual} J`);
  tally.count('区間');
  tally.width('収支の残り J', Math.abs(residual));
  const end = endOf(result.events);
  if ((rangeEnd(plant, result.state) ?? undefined) !== end) fail('範囲の端の知らせが合わない');
  if (end) {
    if (rangeEnd(plant, before)) fail('1 刻みより多く超えた');
    const [name, amount] = OVERSHOOT[end as RangeEnd];
    tally.width(name, amount(plant, result.state));
  }
  return result;
}

/** 1 つの種で、`runs` 件の原子炉を、それぞれ 20 区間まで動かす。`isSlow` なら、キセノンとホウ素を計算し、ホウ素の操作と 1 時間の区間を足す（TST-09）。何時間も進めるので、`ticksPerSecond` で刻みを粗くできる */
export function checkRandom(seed: number, runs: number, { isSlow = false, ticksPerSecond = 200 } = {}): Report {
  const tally = new Tally();
  const random = randomNumbers(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  for (let run = 0; run < runs; run += 1) {
    const json = standard();
    json.schedule = [];
    json.start = { power: pick([10, 50, 100]), rod: 20, autoScram: random() < 0.5 };
    json.core.decayHeat = random() < 0.5;
    // 半分は端の値
    for (const [path, low, high] of TWELVE) put(path, random() < 0.5 ? pick([low, high]) : low + (high - low) * random())(json);
    put('core.doppler', pick([0, -2.5, -5]))(json);
    put('core.moderator', pick([0, -20, -40]))(json);
    if (isSlow) Object.assign(json, slowItems(pick([1, 10, 800, 2000, 1 + 1999 * random()])));
    const plant = compilePlant(plantOf(json).definition, ticksPerSecond);
    let state = initialState(plant);
    let end: string | undefined;
    const fail = (what: string): void => void tally.failures.push(`種 ${seed}・${run} 件目・${state.tick} 刻み: ${what}`);

    for (let section = 0; section < 20 && !end; section += 1) {
      for (let i = 0; i < 2; i += 1) {
        const change: Change = pick([
          () => ({ rod: pick([0, 0.1, 0.2, 0.5, 1, random()]) }),
          () => ({ pump: random() < 0.6 }),
          () => ({ pumpSpeed: pick([0.5, 1, 1.1]) }),
          () => ({ load: pick([0, 0.1, 1, 1.1, random()]) }),
          () => ({ autoScram: random() < 0.5 }),
          () => (random() < 0.1 ? { scram: true as const } : {}),
          ...(isSlow ? [() => ({ boron: pick([1, 1, 10, 800, 2000, 1 + 1999 * random()]) }), () => (random() < 0.3 ? { scram: true as const } : {})] : []),
        ])();
        const result = withControls(plant, state, change);
        if (result.kind === 'changed') ({ state } = result);
      }
      let [moved, neutron, reactivity] = [0, 0, -Infinity];
      const result = walkSection(plant, state, pick(isSlow ? SLOW_LENGTHS : LENGTHS), tally, fail, (now, before) => {
        moved = Math.max(moved, Math.abs(now.pressure - before.pressure));
        neutron = Math.max(neutron, now.neutron);
        if (now.tick % 20 === 0) reactivity = Math.max(reactivity, totalReactivity(currentReactivity(plant, now)));
      });
      if (result === null) break;
      tally.width('1 刻みで動く圧力 MPa', moved / 1e6);
      tally.width('核分裂の出力の最大 %', neutron * 100);
      if (reactivity > -Infinity) tally.width('反応度の最大 pcm', reactivity * 1e5);
      end = endOf(result.events);
      if (result.state.slow) tally.width('キセノンの量', result.state.slow.xenon);
      for (const event of result.events) if (event.kind === 'rods-out' || event.kind === 'boron-arrived') tally.count(kindOf(event));
      ({ state } = result);
    }
    if (isSlow) tally.width('時間', state.tick / plant.ticksPerSecond / 3600);
    tally.checked += 1;
    tally.count(end ?? '最後まで');
  }
  return tally;
}
