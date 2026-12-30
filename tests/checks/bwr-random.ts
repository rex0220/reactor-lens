// 沸騰水型の、でたらめな原子炉と操作（TST-13・ENG-07・PHY-07・PHY-23）と、必ず含めると決めた場合。設計書 7.12
// 区間ごとに `advance()` で進め、同じ区間を 1 刻みずつもう一度進めて、途中も調べる
import { advance, initialState, parsePlant, SECTION_LENGTHS, withControls } from '../../src/engine';
import { DEPRESSURIZED, SAFETY_PRESSURE } from '../../src/engine/bwr/constants';
import { currentReactivity, type RangeEnd, rangeEnd, type State } from '../../src/engine/bwr/state';
import type { BwrChange, BwrPlant } from '../../src/engine/definition/bwr-compile';
import type { BwrControlChange } from '../../src/engine/definition/bwr-types';
import { applySchedule } from '../../src/engine/section';
import { bwrJson, bwrOf, chooser, kindsOf, type Put, runTicks, tick, TWELVE } from '../bwr/helpers';
import { put } from '../helpers';
import { type Report, Tally } from './report';

const isPositive = (value: number): boolean => value > 0 && value < Infinity;
/** 有限で、0 より大きいはずの値と、泡・流量・弁・棒の範囲（ENG-07・PHY-17）。おかしければ `true` */
export const isBwrBroken = ({ neutron, fuel, void: bubbles, flow, pressure, boilingPressure, valve, rod, precursors, decay }: State): boolean =>
  !(isPositive(neutron) && isPositive(fuel) && isPositive(pressure) && isPositive(boilingPressure) && precursors.every(isPositive) && decay.every(isPositive) && bubbles >= 0 && bubbles < 1 && flow >= 0.6 && flow <= 1.02 && valve >= 0 && valve <= 1.1 && rod >= 0 && rod <= 1);

/** 範囲の端を超えた量。端ごとの、名前と、許す幅（設計書 7.6） */
const OVERSHOOT: Record<RangeEnd, readonly [name: string, room: number, amount: (plant: BwrPlant, state: State) => number]> = {
  prompt: ['行き過ぎ（反応度）pcm', 50, (plant, state) => (currentReactivity(plant, state) - plant.kinetics.delayedFraction) * 1e5],
  fuel: ['行き過ぎ（燃料）K', 150, (plant, state) => state.fuel - plant.fuelLimit],
  pressure: ['行き過ぎ（圧力の上）MPa', 0.05, (_, state) => (state.pressure - SAFETY_PRESSURE) / 1e6],
  depressurized: ['行き過ぎ（圧力の下）MPa', 0.01, (_, state) => (DEPRESSURIZED - state.pressure) / 1e6],
};

/** ふだんの区間。1 時間は、時間がかかるので、20 区間に 1 つほどにする */
const SHORT = SECTION_LENGTHS.filter((length) => length <= 600);

/** 収支の残りの下限（J。PHY-07、P40） */
const REST = 110;
/** スクラムの 5 秒後からの反応度は、これより小さいはず（PHY-23）。定義の検査が求める余裕（P62）と同じ。圧力の端を行き過ぎる 1 刻みぶん（0.1 pcm）だけ、広げる */
const SHUTDOWN = -499.9;

/** すべての刻みの状態を渡すと、止まった後の反応度と、値のおかしさを調べる。同じことは、初めの 1 刻みだけを知らせる。`write` で、見た値の幅を書く */
function watchState(plant: BwrPlant, fail: (what: string) => void) {
  const SEEN = ['反応度 pcm', 'スクラムの 5 秒後からの反応度 pcm', '核分裂の出力 %', '泡の割合 %', '圧力 MPa'] as const;
  // 何億刻みも見るので、数の並びに直に書く
  const [low, high] = [SEEN.map(() => Infinity), SEEN.map(() => -Infinity)];
  const note = (which: number, value: number): void => {
    if (value < (low[which] as number)) low[which] = value;
    if (value > (high[which] as number)) high[which] = value;
  };
  const calm = 5 * plant.ticksPerSecond;
  const told = new Set<string>();
  const tell = (what: string, detail: string): void => {
    if (!told.has(what)) fail(`${what}（${detail}）`);
    told.add(what);
  };
  return {
    see: (now: State): void => {
      if (isBwrBroken(now)) tell('値がおかしい', `${now.tick} 刻み`);
      const reactivity = currentReactivity(plant, now) * 1e5;
      const isDown = now.scram !== null && now.tick >= now.scram.tick + calm;
      if (isDown && !(reactivity < SHUTDOWN)) tell('止まった後の反応度', `${now.tick} 刻みで ${reactivity} pcm`);
      note(isDown ? 1 : 0, reactivity);
      note(2, now.neutron * 100);
      note(3, now.void * 100);
      note(4, now.pressure / 1e6);
    },
    write: (tally: Tally, prefix = ''): void => SEEN.forEach((name, i) => low[i] !== Infinity && tally.width(`${prefix}${name}`, low[i] as number, high[i] as number)),
  };
}

/** 1 つの種で、`runs` 件の原子炉を、それぞれ 20 区間まで動かす。`hasHours` なら、1 時間の区間も混ぜる。止まり続ける余裕が無い定義は、検査が断るので、選び直す */
export function checkBwrRandom(seed: number, runs: number, { hasHours = true } = {}): Report {
  const tally = new Tally();
  const { random, pick } = chooser(seed);
  for (let run = 0; run < runs;) {
    const changes: Put[] = [
      // 半分は端の値。2 つの係数は、下で範囲の全部から選ぶ
      ...TWELVE.map(([path, low, high]): Put => [path, random() < 0.5 ? pick([low, high]) : low + (high - low) * random()]),
      ['core.void', pick([-150, -100, 100, 100, -150 + 250 * random()])],
      ['core.doppler', pick([-5, -1.8, 0, -5 * random()])],
      ['core.decayHeat', random() < 0.7],
      ['start.power', pick([10, 50, 100, 100, 10 + 90 * random()])],
      ['start.autoScram', random() < 0.4],
    ];
    const json = bwrJson(...changes);
    if (!parsePlant(json).ok) {
      tally.count('（検査が断った）');
      continue;
    }
    const plant = bwrOf(json);
    let state = initialState(plant);
    let end: RangeEnd | undefined;
    const fail = (what: string): void => void tally.failures.push(`種 ${seed}・${run} 件目: ${what}`);
    const watch = watchState(plant, fail);
    for (let section = 0; section < 20 && !end; section += 1) {
      for (let i = 0; i < 2; i += 1) {
        const change = pick<() => BwrChange>([
          () => ({ rod: pick([0, 0.3 * random(), 0.3 * random(), 1, random()]) }),
          () => ({ flow: pick([0.6, 1.02, 0.6 + 0.42 * random()]) }),
          () => ({ valve: pick([0, 1.1, 1.1 * random()]) }),
          () => ({ valve: null }),
          () => ({ autoScram: random() < 0.3 }),
          () => (random() < 0.15 ? { scram: true } : {}),
        ])();
        const result = withControls(plant, state, change);
        if (result.kind === 'changed') ({ state } = result);
      }
      const result = advance(plant, state, hasHours && random() < 0.05 ? 3600 : pick(SHORT));
      if (result.kind !== 'advanced') {
        fail(`${result.kind} ${result.reason}`);
        break;
      }
      // 同じ区間を、1 刻みずつ
      let [now, before] = [state, state];
      while (now.tick < result.state.tick) {
        before = now;
        ({ state: now } = tick(plant, now));
        watch.see(now);
      }
      if (JSON.stringify(now) !== JSON.stringify(result.state)) fail('1 刻みずつ進めた状態と違う');
      const { fission, decay, residual } = result.energy;
      const room = (fission + decay) * 1e-6;
      if (!(Math.abs(residual) <= Math.max(REST, room))) fail(`収支の残り ${residual} J`);
      tally.count('（区間）');
      tally.width(room < REST ? '収支の残り（出た熱が少ない区間）J' : '収支の残り J', Math.abs(residual));
      const last = result.events.at(-1);
      end = last?.kind === 'range-end' ? last.reason : undefined;
      if ((rangeEnd(plant, result.state) ?? undefined) !== end) fail('範囲の端の知らせが合わない');
      if (end) {
        if (rangeEnd(plant, before)) fail('1 刻みより多く超えた');
        const [name, room, amount] = OVERSHOOT[end];
        const over = amount(plant, result.state);
        tally.width(name, over);
        if (!(over <= room)) fail(`${name} ${over}`);
      }
      ({ state } = result);
    }
    watch.write(tally);
    tally.width('時間（分）', state.tick / plant.ticksPerSecond / 60);
    run += 1;
    tally.checked += 1;
    tally.count(end ?? (state.scram ? 'スクラムして、最後まで' : '最後まで'));
  }
  return tally;
}

interface Must {
  readonly name: string;
  readonly changes: readonly Put[];
  readonly schedule: readonly (readonly [at: number, set: BwrControlChange])[];
  /** 動かす長さ（s） */
  readonly seconds: number;
  /** スクラムのわけと、範囲の端。無ければ `null` */
  readonly scram: string | null;
  readonly end: RangeEnd | null;
}
const STRONG: readonly Put[] = [['core.void', -150], ['core.doppler', -5]];
const COLD: Put = ['core.decayHeat', false];
const HOURS = 7200;
/** 必ず含めると決めた場合（要件 TST-13、設計書 7.12） */
export const BWR_MUSTS: readonly Must[] = [
  // ボイド係数を正にして、自動スクラムを切る
  { name: '係数 +100・スクラムなし・棒を 0.5% 抜く', changes: [['core.void', 100]], schedule: [[1, { rod: 14.5, autoScram: false }]], seconds: HOURS, scram: null, end: null },
  { name: '係数 +100・スクラムなし・棒を全部抜く', changes: [['core.void', 100]], schedule: [[1, { rod: 0, autoScram: false }]], seconds: HOURS, scram: null, end: 'pressure' },
  { name: '係数 +100・スクラムなし・棒を全部入れる', changes: [['core.void', 100]], schedule: [[1, { rod: 100, autoScram: false }]], seconds: HOURS, scram: null, end: null },
  { name: '係数 +100 と 0・10% から棒を全部抜く', changes: [['core.void', 100], ['core.doppler', 0], ['start.power', 10]], schedule: [[1, { rod: 0, autoScram: false }]], seconds: HOURS, scram: null, end: 'prompt' },
  // 圧力の調整を切って、弁を端まで動かす
  { name: '弁を 0% へ', changes: [], schedule: [[1, { valve: 0 }]], seconds: HOURS, scram: 'high-pressure', end: null },
  { name: '弁を 0% へ・スクラムなし', changes: [], schedule: [[1, { valve: 0, autoScram: false }]], seconds: HOURS, scram: null, end: 'pressure' },
  { name: '弁を 110% へ', changes: [], schedule: [[1, { valve: 110 }]], seconds: HOURS, scram: null, end: 'depressurized' },
  // 係数をいちばん強くしてスクラムし、泡が全部つぶれる
  { name: '係数を最大にしてスクラム・崩壊熱なし', changes: [...STRONG, COLD], schedule: [[1, { scram: true }]], seconds: HOURS, scram: 'manual', end: null },
  { name: '係数を最大にしてスクラム・流量 60% から 102% へ', changes: [...STRONG, COLD], schedule: [[1, { scram: true }], [1.1, { flow: 60 }], [700, { flow: 102 }]], seconds: HOURS, scram: 'manual', end: null },
  // 流量を端まで動かす
  { name: '流量を 60% から 102% へ・係数は最大', changes: [...STRONG, ['start.autoScram', false]], schedule: [[1, { flow: 60 }], [120, { flow: 102 }]], seconds: HOURS, scram: null, end: null },
  { name: '流量を 60% へ・係数は +100', changes: [['core.void', 100], ['start.autoScram', false]], schedule: [[1, { flow: 60 }]], seconds: HOURS, scram: null, end: 'pressure' },
  { name: '流量を 102% へ・係数は +100', changes: [['core.void', 100], ['start.autoScram', false]], schedule: [[1, { flow: 102 }]], seconds: HOURS, scram: null, end: null },
];

/** `indexes` の場合を、製品の刻みで動かす */
export function checkBwrMusts(indexes: Iterable<number>): Report {
  const tally = new Tally();
  for (const index of indexes) {
    const { name, changes, schedule, seconds, scram, end } = BWR_MUSTS[index] as Must;
    const json = bwrJson();
    for (const [path, value] of changes) put(path, value)(json);
    json.schedule = schedule.map(([at, set]) => ({ at, set }));
    const plant = bwrOf(json);
    const fail = (what: string): void => void tally.failures.push(`${name}: ${what}`);
    const watch = watchState(plant, fail);
    const { state, events } = runTicks(plant, seconds, watch.see);
    const reached = rangeEnd(plant, state);
    tally.checked += 1;
    tally.count(`${name}: ${[...new Set(kindsOf(events))].join('・')}`);
    if (reached !== end) fail(`終わり方 ${reached}（${state.tick / plant.ticksPerSecond} 秒）`);
    if (!reached && state.tick !== seconds * plant.ticksPerSecond) fail('途中で止まった');
    if ((state.scram?.reason ?? null) !== scram) fail(`スクラム ${state.scram?.reason}`);
    if (applySchedule(plant, state).events.length > 0) fail('予定の操作が残った');
    tally.width(`${name} 終わり 秒`, state.tick / plant.ticksPerSecond);
    watch.write(tally, `${name} `);
  }
  return tally;
}
