// 「落ち着いた」と、落ち着いていないわけを、製品の刻みで 10 分先まで進めて確かめる（PHY-28・TST-19・P84・P89・P91・P94・P95）。設計書 8.4・8.12
import { type Change, initialState, type Plant, readStartup, restoreState, type StartupReadings, type State, withControls } from '../../src/engine/pwr-only';
import { rangeEnd } from '../../src/engine/state';
import { advanceTick } from '../../src/engine/tick';
import { plantOf, put, randomNumbers, startupJson, TWELVE } from '../helpers';
import { type Report, Tally } from './report';

/** 10 分の動きの、許す大きさ。いまの量との差 1% と、この先の 0.1% を合わせた 1.1% に、わずかな余裕を足す（設計書 8.12） */
export const SETTLED_LIMIT = 0.012;
const MINUTES = 600;
/** 10 分のちょうど境のスクラムは、どちらに読んでもよい（s） */
const EDGE = 60;
/** 水の向きを比べる、いちばん小さい動き（K）。小さい負荷が 1 刻みの中で 0 になるときは、これより小さく、向きに意味が無い */
const SEEN = 1e-5;

export interface Later {
  /** 10 分の間の、中性子のいちばん大きい動き（割合）。スクラムするまで */
  readonly most: number;
  /** 10 分の間の、水の温度のいちばん大きい動き（K）。スクラムするまで */
  readonly warmed: number;
  /** スクラムするまでの時間（s）。11 分の間にしなければ、無限大 */
  readonly scram: number;
  /** 10 分の間に、計算の範囲の端に届いたか。届いたら、そこで終わる */
  readonly isEnded: boolean;
}
/** 操作をせずに、製品の刻みで進めて、いちばん大きい動きを調べる */
export function laterOf(plant: Plant, from: State): Later {
  let state = from;
  let [most, warmed] = [0, 0];
  for (let tick = 1; tick <= (MINUTES + EDGE) * plant.ticksPerSecond; tick += 1) {
    const next = advanceTick(plant, state);
    if (typeof next === 'string') throw new Error(`計算できない: ${JSON.stringify(from)}`);
    ({ state } = next);
    if (state.scram) return { most, warmed, scram: (state.scram.tick - from.tick) / plant.ticksPerSecond, isEnded: false };
    if (tick > MINUTES * plant.ticksPerSecond) continue;
    most = Math.max(most, Math.abs(state.neutron / from.neutron - 1));
    if (Math.abs(state.water - from.water) > Math.abs(warmed)) warmed = state.water - from.water;
    if (rangeEnd(plant, state) !== null) return { most, warmed, scram: Infinity, isEnded: true };
  }
  return { most, warmed, scram: Infinity, isEnded: false };
}

/** 読み出しの答えが、10 分先までの本当の動きと合わなければ、そのわけ。合えば `null` */
export function wrongIn(plant: Plant, state: State, { isSettled, unsettled }: StartupReadings): string | null {
  const { most, warmed, scram, isEnded } = laterOf(plant, state);
  if (isSettled && scram < MINUTES - EDGE) return `落ち着いた後、${scram} 秒でスクラムする`;
  if (isSettled && isEnded) return '落ち着いた後、計算の範囲の端に届く';
  if (isSettled && most > SETTLED_LIMIT) return `落ち着いた後、${most} 動く`;
  if (unsettled === 'tripping' && scram === Infinity && !isEnded) return 'スクラムしない';
  if ((unsettled === 'warming' || unsettled === 'cooling') && scram === Infinity && Math.abs(warmed) > SEEN && warmed > 0 !== (unsettled === 'warming')) return `水の動きが逆（${unsettled}、${warmed} K）`;
  return null;
}

type Random = () => number;
const pickFrom = (random: Random) => <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
/** `low` から `high` までの、桁がまんべんなく出る数 */
const spread = (random: Random, low: number, high: number): number => low * (high / low) ** random();

function randomPlant(random: Random): Plant {
  const pick = pickFrom(random);
  const json = startupJson();
  if (random() < 0.5) for (const [path, low, high] of TWELVE) put(path, low + (high - low) * random())(json);
  const [doppler, moderator] = pick([[-2.5, -20], [-2.5, -20], [-5, 0], [0, -40], [-5, -40], [-5 * random(), -40 * random()], [0, 0]] as const);
  Object.assign(json.core, { doppler, moderator });
  json.start.autoScram = random() < 0.7;
  return plantOf(json);
}

/** 値を書き換えた共有 URL でだけ作れる状態。源と釣り合う量の近くで、熱・流量・圧力・負荷が、ずれている */
function edited(plant: Plant, random: Random): State | null {
  const pick = pickFrom(random);
  const { heat, rated, secondary, kinetics, reactivity, start } = plant;
  const base = initialState(plant);
  const near = (width: number): number => (random() < 0.5 ? 0 : pick([-1, 1]) * spread(random, 1e-4, width));
  const rod = Math.min(1, reactivity.zeroRod + 0.001 + 0.57 * random() ** 3);
  const load = pick([0, spread(random, 1e-6, 0.1)]);
  const decay = random() < 0.4 ? base.decay : kinetics.decayGroups.map(() => spread(random, 1e-8, 1e-2));
  // 崩壊熱が、燃料から 2 次側へ流れて、釣り合っている温度から、少しずらす
  const power = rated.power * kinetics.decayGroups.reduce((sum, { share }, i) => sum + share * (decay[i] as number), 0);
  const isDumped = power > load * rated.power && random() < 0.5;
  const steamSide = (isDumped ? secondary.dumpFrom + (power - load * rated.power) / secondary.dumpSlope : base.steamSide - pick([0, 10 * random()])) + near(0.1);
  const water = steamSide + power * heat.steamResistance + near(0.05);
  const fuel = water + power * heat.fuelResistance + near(0.05);
  const reliefOpen = random() < 0.25;
  const pressure = pick(reliefOpen ? [16.06 + 0.55 * random()] : [15.5, 15.5, 12.95 + 0.3 * random(), 12.9 + 3.29 * random()]) * 1e6;
  const controls = {
    ...base.controls, rod,
    load: random() < 0.65 ? load : pick([0, spread(random, 1e-5, 0.1)]),
    pump: random() < 0.75, pumpSpeed: pick([1, 1, 0.86 + 0.08 * random(), 0.5 + 0.5 * random()]), autoScram: random() < 0.6,
  };
  const made = { ...base, rod, load, decay, steamSide, water, fuel, flow: pick([1, 0.3 + 0.75 * random()]), pressure, boilingPressure: pressure * pick([1, 0.8 + 0.2 * random()]), reliefOpen, controls };
  const { goal } = readStartup(plant, made) ?? { goal: null };
  if (goal === null || rangeEnd(plant, made) !== null) return null;
  const level = goal * start.power;
  return restoreState(plant, { ...made, neutron: level * (1 + 0.0198 * (random() - 0.5)), precursors: base.precursors.map(() => level) });
}

/** 画面の操作だけで作れる状態。最後の操作の、すぐ後か、しばらく後 */
function operated(plant: Plant, random: Random): State | null {
  const pick = pickFrom(random);
  let state = initialState(plant);
  for (let left = 1 + Math.floor(5 * random()); left > 0; left -= 1) {
    const change = pick<() => Change>([
      () => ({ rod: pick([0.42, 0.44, 0.46, 0.5, 0.42 + 0.58 * random()]) }),
      () => ({ rod: 0.42 + 0.12 * random() }),
      () => ({ load: pick([0, 0, 0.01, 0.1 * random()]) }),
      () => ({ pump: random() < 0.4 }),
      () => ({ pumpSpeed: pick([1, 0.86 + 0.1 * random(), 0.5 + 0.5 * random()]) }),
      () => ({ autoScram: random() < 0.6 }),
    ])();
    const changed = withControls(plant, state, change);
    if (changed.kind === 'changed') ({ state } = changed);
    const seconds = left > 1 ? pick([1, 60, 400, 900]) : pick([0, 0.05, 0.3, 1, 3, 10, 60, 600]);
    for (let ticks = seconds * plant.ticksPerSecond; ticks > 0.5; ticks -= 1) {
      const next = advanceTick(plant, state);
      if (typeof next === 'string' || next.state.scram) return null;
      ({ state } = next);
    }
    if (rangeEnd(plant, state) !== null) return null;
  }
  return state;
}

/** 釣り合う量の近くの状態を `count` 個、でたらめに作って調べる。一部は、画面の操作だけで作る */
export function checkSettled(seed: number, count: number): Report {
  const tally = new Tally();
  const random = randomNumbers(seed);
  while (tally.checked < count) {
    const plant = randomPlant(random);
    const isOperated = random() < 0.12;
    const state = (isOperated ? operated : edited)(plant, random);
    const reading = state && readStartup(plant, state);
    if (state === null || !reading || (!reading.isSettled && reading.unsettled === null)) continue;
    tally.checked += 1;
    tally.count(`${isOperated ? '操作' : '書き換え'} ${reading.unsettled ?? '落ち着いた'}`);
    const wrong = wrongIn(plant, state, reading);
    if (wrong !== null) tally.failures.push(`種 ${seed}・${tally.checked} 件目: ${wrong}（棒 ${state.rod}、負荷 ${state.load} → ${state.controls.load}、流量 ${state.flow}、圧力 ${state.pressure}）`);
  }
  return tally;
}
