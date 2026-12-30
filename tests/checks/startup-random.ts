// 起動の、でたらめな原子炉と操作（TST-18・ENG-07・PHY-07）と、必ず含めると決めた場合。設計書 8.12
import { type Change, initialState, type Plant, readStartup, restoreState, SECTION_LENGTHS, type State, withControls } from '../../src/engine/pwr-only';
import { HOT_POWER, scramShare, VOLUME_LIMIT } from '../../src/engine/constants';
import type { ControlChange } from '../../src/engine/definition/types';
import { totalReactivity } from '../../src/engine/kinetics';
import { waterVolume } from '../../src/engine/pressurizer';
import { applySchedule } from '../../src/engine/section';
import { boilingMargin, currentReactivity, type RangeEnd, rangeEnd } from '../../src/engine/state';
import { acting, type Json, plantOf, put, randomNumbers, startupJson, TWELVE } from '../helpers';
import { endOf, isBroken, runTicks } from '../run';
import { walkSection } from './random';
import { type Report, Tally } from './report';

/**
 * 棒が落ちきった後の、反応度の上限（pcm）。水がいちばん冷えるのは、加圧器の水が無くなって、計算が終わる所（設計書 付録 G.6）。燃料は、水より冷えない。
 * 12 個の値が標準で、係数がいちばん強いとき、約 −2,900.9 pcm
 */
export function shutdownLimit(plant: Plant): number {
  const { scramWorth, doppler, moderator } = plant.reactivity;
  const { water } = plant.start;
  const shrink = waterVolume(plant, water) - waterVolume(plant, water - 1); // 1 K 冷えたときの、縮む体積（m³）
  const cooled = (waterVolume(plant, water) - VOLUME_LIMIT) / shrink;
  return (-scramWorth - (doppler + moderator) * cooled) * 1e5;
}
/** 範囲の端を行き過ぎる 1 刻みの分（pcm） */
const OVER = 0.1;
/** 1 時間の区間は、時間がかかるので、20 区間に 1 つほどにする */
const SHORT = SECTION_LENGTHS.filter((length) => length <= 600);

const pcm = (plant: Plant, state: State): number => totalReactivity(currentReactivity(plant, state)) * 1e5;

/** 外へ出して読み戻しても、同じ状態になるか（SHR-02）。出力・群・範囲の端の行き過ぎの幅も、ここで調べられる（設計書 8.6） */
function isPassed(plant: Plant, state: State): boolean {
  const { applied: _, ...json }: Json = JSON.parse(JSON.stringify(state));
  const read = restoreState(plant, json);
  return read !== null && JSON.stringify(read) === JSON.stringify(state);
}
/** 読み出しの数が、どれも有限か */
function isReadable(plant: Plant, state: State): boolean {
  const { times, goal, tenfold } = readStartup(plant, state)!;
  return times > 0 && Number.isFinite(times) && (goal === null || (goal > 0 && Number.isFinite(goal))) && (typeof tenfold !== 'number' || (tenfold > 0 && tenfold <= 86_400));
}

/** すべての刻みの状態を、1 刻み前のものと一緒に渡すと、止まった後の反応度と、臨界に届いた回数を調べる。`write` で、見た値の幅を書く */
function watchStartup(plant: Plant, fail: (what: string) => void) {
  const seen = { neutron: 0, group: 0, reactivity: -Infinity, down: -Infinity, room: Infinity, margin: Infinity };
  let last = Number.NaN;
  let [reached, still] = [0, 0];
  let isTold = false;
  const limit = shutdownLimit(plant) + OVER;
  return {
    see: (now: State, before: State): void => {
      const reactivity = pcm(plant, now);
      const isDown = now.scram !== null && scramShare((now.tick - now.scram.tick) / plant.ticksPerSecond) === 1;
      if (isDown) {
        seen.down = Math.max(seen.down, reactivity);
        seen.room = Math.min(seen.room, limit - reactivity);
        if (!(reactivity < limit) && !isTold) fail(`止まった後の反応度（${now.tick} 刻みで ${reactivity} pcm、上限 ${limit} pcm）`);
        isTold ||= !(reactivity < limit);
      } else seen.reactivity = Math.max(seen.reactivity, reactivity);
      seen.neutron = Math.max(seen.neutron, now.neutron);
      for (const group of now.precursors) if (group > seen.group) seen.group = group;
      if (now.neutron > 1e-3) seen.margin = Math.min(seen.margin, boilingMargin(plant, now));
      // エンジンの決め方を使わずに、もう一度調べる（STP-18）
      if (!before.scram && before.neutron < HOT_POWER && (Number.isNaN(last) ? pcm(plant, before) : last) < 0 && reactivity >= 0) {
        reached += 1;
        if (before.rod === now.rod) still += 1;
      }
      last = reactivity;
    },
    /** 臨界に届いた回数と、そのうち、棒が動いていなかった回数 */
    reached: () => [reached, still] as const,
    write: (tally: Tally, prefix = ''): void => {
      tally.width(`${prefix}核分裂の出力の最大 倍`, seen.neutron);
      tally.width(`${prefix}遅発中性子の群の最大 倍`, seen.group);
      if (seen.reactivity > -Infinity) tally.width(`${prefix}反応度の最大 pcm`, seen.reactivity);
      if (seen.down > -Infinity) tally.width(`${prefix}棒が落ちきった後の反応度の最大 pcm`, seen.down);
      if (seen.room < Infinity) tally.width(`${prefix}止まった後の反応度の、上限までの差 pcm`, seen.room);
      if (seen.margin < Infinity) tally.width(`${prefix}沸騰までの余裕の最小 K`, seen.margin);
    },
  };
}

/** 1 つの種で、`runs` 件の原子炉を、それぞれ 20 区間まで動かす。`hasHours` なら、1 時間の区間も混ぜる */
export function checkStartupRandom(seed: number, runs: number, { hasHours = true } = {}): Report {
  const tally = new Tally();
  const random = randomNumbers(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  for (let run = 0; run < runs; run += 1) {
    const json = startupJson();
    // 半分は端の値。2 つの係数は、範囲の全部から選び直す
    for (const [path, low, high] of TWELVE) put(path, random() < 0.5 ? pick([low, high]) : low + (high - low) * random())(json);
    const isFlat = random() < 0.2;
    put('core.doppler', isFlat ? 0 : pick([-2.5, -5, 0, -5 * random()]))(json);
    put('core.moderator', isFlat ? 0 : pick([-20, -40, 0, -40 * random()]))(json);
    json.core.decayHeat = random() < 0.7;
    json.start.autoScram = random() < 0.6;
    const plant = plantOf(json);
    let state = initialState(plant);
    let end: string | undefined;
    const fail = (what: string): void => void tally.failures.push(`種 ${seed}・${run} 件目・${state.tick} 刻み: ${what}`);
    const watch = watchStartup(plant, fail);
    let critical = 0;
    for (let section = 0; section < 20 && !end; section += 1) {
      for (let i = 0; i < 2; i += 1) {
        const change: Change = pick([
          // 臨界の近くと、全部の範囲
          () => ({ rod: pick([0.36, 0.4, 0.42, 0.425, 0.43, 0.44, 0.46, 0.5]) }),
          () => ({ rod: pick([0, 0.36 + 0.2 * random(), 0.36 + 0.2 * random(), random(), 1]) }),
          () => ({ load: pick([0, 0.01, 0.05, 0.1, 0.1 * random()]) }),
          // 流量が 90% を下回ると、すぐにスクラムして、ほかの動きを見られない。だから、少なめにする
          () => (random() < 0.3 ? { pump: random() < 0.6 } : { pumpSpeed: pick([random() < 0.3 ? 0.5 : 0.95, 1, 1.1]) }),
          () => ({ autoScram: random() < 0.6 }),
          () => (random() < 0.15 ? { scram: true as const } : {}),
        ])();
        const result = withControls(plant, state, change);
        if (result.kind === 'changed') ({ state } = result);
      }
      const result = walkSection(plant, state, hasHours && random() < 0.05 ? 3600 : pick(SHORT), tally, fail, watch.see);
      if (result === null) break;
      critical += result.events.filter(({ kind }) => kind === 'critical').length;
      ({ state } = result);
      end = endOf(result.events);
      if (!isPassed(plant, state)) fail('外へ出して、読み戻せない');
      if (!isReadable(plant, state)) fail(`読み出し ${JSON.stringify(readStartup(plant, state))}`);
    }
    const [reached, still] = watch.reached();
    if (critical !== reached) fail(`臨界に届いた回数 ${critical} / ${reached}`);
    tally.count('（臨界に届いた）', reached);
    tally.count('（そのうち、棒が動いていない）', still);
    watch.write(tally);
    tally.width('時間（分）', state.tick / plant.ticksPerSecond / 60);
    tally.checked += 1;
    tally.count(end ?? (state.scram ? `スクラム ${state.scram.reason}` : '最後まで'));
  }
  return tally;
}

interface Must {
  readonly name: string;
  readonly changes: readonly ((json: Json) => void)[];
  readonly schedule: readonly (readonly [at: number, set: ControlChange])[];
  /** 動かす長さ（s） */
  readonly seconds: number;
  /** 臨界に届く回数、スクラムのわけ、範囲の端。無ければ `null` */
  readonly critical: number;
  readonly scram: string | null;
  readonly end: RangeEnd | null;
}
const HOURS = 7200;
const [FLAT, STRONG, NO_DOPPLER] = [
  [put('core.doppler', 0), put('core.moderator', 0)],
  [put('core.doppler', -5), put('core.moderator', -40)],
  [put('core.doppler', 0)],
];
/** 必ず含めると決めた場合（要件 TST-18、設計書 8.12） */
export const STARTUP_MUSTS: readonly Must[] = [
  // 熱が出る前に負荷をかけて、水を冷やしてから止める
  { name: '冷やした後のスクラム', changes: [], schedule: [[1, { load: 10 }], [61, { scram: true }]], seconds: HOURS, critical: 0, scram: 'manual', end: null },
  { name: '冷やした後のスクラム・係数は最大', changes: STRONG, schedule: [[1, { load: 10, autoScram: false }], [66, { scram: true }]], seconds: HOURS, critical: 0, scram: 'manual', end: null },
  // 棒を止めずに、全部抜く
  { name: '全部抜く', changes: [], schedule: [[1, { rod: 0 }]], seconds: HOURS, critical: 1, scram: 'startup-power', end: null },
  { name: '全部抜く・自動スクラムなし', changes: [], schedule: [[1, { rod: 0, autoScram: false }]], seconds: HOURS, critical: 1, scram: null, end: 'pressure' },
  { name: '全部抜く・係数 0', changes: FLAT, schedule: [[1, { rod: 0 }]], seconds: HOURS, critical: 1, scram: 'startup-power', end: null },
  { name: '全部抜く・係数 0・自動スクラムなし', changes: FLAT, schedule: [[1, { rod: 0, autoScram: false }]], seconds: HOURS, critical: 1, scram: null, end: 'prompt' },
  { name: '全部抜く・ドップラーだけ 0・自動スクラムなし', changes: NO_DOPPLER, schedule: [[1, { rod: 0, autoScram: false }]], seconds: HOURS, critical: 1, scram: null, end: 'boiling' },
  // 熱が出た後に、負荷とポンプを動かす
  { name: '負荷 10% で、流量を下げ、ポンプを切る', changes: [], schedule: [[1, { rod: 41 }], [1500, { load: 10 }], [3000, { pumpSpeed: 50 }], [3300, { pump: false }]], seconds: HOURS, critical: 1, scram: 'low-flow', end: null },
  { name: '負荷 10% で、ポンプを切る・自動スクラムなし', changes: [], schedule: [[1, { rod: 41, autoScram: false }], [1500, { load: 10 }], [3000, { pump: false }], [5000, { pump: true, load: 0 }]], seconds: HOURS, critical: 1, scram: null, end: null },
  // 臨界の前に、負荷をかける
  { name: '止まったまま、負荷 10%', changes: [], schedule: [[1, { load: 10 }]], seconds: HOURS, critical: 0, scram: null, end: 'empty' },
  { name: '棒 44% で、負荷 1%', changes: [], schedule: [[1, { rod: 44 }], [600, { load: 1 }]], seconds: HOURS, critical: 1, scram: null, end: 'empty' },
  // スクラムしてから 2 時間
  { name: '負荷 10% でスクラム・係数は最大・2 時間', changes: STRONG, schedule: [[1, { rod: 36 }], [1200, { load: 10 }], [3000, { scram: true }], [3001, { pump: false }]], seconds: 3000 + HOURS, critical: 1, scram: 'manual', end: null },
];

/** `indexes` の場合を、すべての刻みで調べながら動かす */
export function checkStartupMusts(indexes: Iterable<number>): Report {
  const tally = new Tally();
  for (const index of indexes) {
    const { name, changes, schedule, seconds, critical, scram, end } = STARTUP_MUSTS[index] as Must;
    const plant = acting(schedule, ...changes);
    const fail = (what: string): void => void tally.failures.push(`${name}: ${what}`);
    const watch = watchStartup(plant, fail);
    let before = initialState(plant);
    let broken = 0;
    const { state, events } = runTicks(plant, seconds, (now) => {
      if (isBroken(now)) broken += 1;
      watch.see(now, before);
      before = now;
    });
    const kinds = events.map((event) => ('reason' in event ? `${event.kind} ${event.reason}` : event.kind));
    const reached = rangeEnd(plant, state);
    tally.checked += 1;
    tally.count(`${name}: ${kinds.join('・')}`);
    if (broken > 0) fail(`おかしな値が ${broken} 刻み`);
    if (reached !== end) fail(`終わり方 ${reached}（${state.tick / plant.ticksPerSecond} 秒）`);
    if (!reached && state.tick !== seconds * plant.ticksPerSecond) fail('途中で止まった');
    if ((state.scram?.reason ?? null) !== scram) fail(`スクラム ${state.scram?.reason}`);
    if (applySchedule(plant, state).events.length > 0 || (!end && state.applied !== schedule.length)) fail('予定の操作が残った');
    const counted = kinds.filter((kind) => kind === 'critical').length;
    if (counted !== critical || watch.reached()[0] !== critical) fail(`臨界に届いた回数 ${counted} / ${watch.reached()[0]}`);
    if (!isPassed(plant, state)) fail('外へ出して、読み戻せない');
    if (!isReadable(plant, state)) fail(`読み出し ${JSON.stringify(readStartup(plant, state))}`);
    tally.width(`${name} 終わり 秒`, state.tick / plant.ticksPerSecond);
    watch.write(tally, `${name} `);
  }
  return tally;
}
