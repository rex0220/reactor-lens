// 必ず含めると決めた、大きなホウ素の操作と、長くおく場合（TST-09。設計書 6.12、付録 E.5）
import type { ControlChange } from '../../src/engine/definition/types';
import { compilePlant } from '../../src/engine/definition/compile';
import { totalReactivity } from '../../src/engine/kinetics';
import { currentReactivity } from '../../src/engine/state';
import { type Json, plantOf, put, slowJson } from '../helpers';
import { endOf, isBroken, runTicks } from '../run';
import { type Report, Tally } from './report';
import { kindOf } from './steps';

const HOUR = 3600;
interface Case {
  readonly name: string;
  /** 始めの濃度（ppm）と、係数（pcm/K） */
  readonly boron: number;
  readonly doppler?: number;
  readonly moderator?: number;
  readonly autoScram?: boolean;
  readonly schedule: readonly (readonly [at: number, set: ControlChange])[];
  readonly hours: number;
  /** 終わり方。最後まで進めば `null` */
  readonly end: string | null;
  /** 止めた後に、核分裂の出力が 0.1% を超えて戻る */
  readonly isBack: boolean;
}
const STRONG = { doppler: -5, moderator: -40 };
const NONE = { doppler: 0, moderator: 0 };
const washed = (pump: boolean): Case['schedule'] => [[10, { scram: true }], [11, { boron: 1, pump }]];
export const RETURNS: readonly Case[] = [
  // 800 ppm でスクラムして、薄められるだけ薄める
  { name: '薄める・係数は標準', boron: 800, schedule: washed(true), hours: 24, end: 'boiling', isBack: true },
  { name: '薄める・係数は最大', boron: 800, ...STRONG, schedule: washed(true), hours: 24, end: 'boiling', isBack: true },
  { name: '薄める・係数は 0', boron: 800, ...NONE, schedule: washed(true), hours: 24, end: 'pressure', isBack: true },
  { name: '薄める・係数は標準・ポンプなし', boron: 800, schedule: washed(false), hours: 24, end: 'boiling', isBack: true },
  { name: '薄める・係数は最大・ポンプなし', boron: 800, ...STRONG, schedule: washed(false), hours: 24, end: 'boiling', isBack: true },
  { name: '薄める・係数は 0・ポンプなし', boron: 800, ...NONE, schedule: washed(false), hours: 24, end: 'boiling', isBack: true },
  // キセノンが減るだけで、臨界に戻る
  { name: '止めたまま・係数は最大', boron: 10, ...STRONG, schedule: [[10, { scram: true }]], hours: 60, end: null, isBack: true },
  // 止めた後に濃くする
  { name: '止めて 2,000 ppm へ', boron: 10, schedule: [[10, { scram: true }], [70, { boron: 2000 }]], hours: 40, end: null, isBack: false },
  // 運転中に、端の濃度へ
  { name: '運転中に 1 ppm へ', boron: 800, schedule: [[10, { boron: 1 }]], hours: 8, end: 'boiling', isBack: false },
  { name: '運転中に 1 ppm へ・係数は 0・自動スクラムなし', boron: 800, ...NONE, autoScram: false, schedule: [[10, { boron: 1 }]], hours: 8, end: 'boiling', isBack: false },
  { name: '運転中に 2,000 ppm へ', boron: 800, schedule: [[10, { boron: 2000 }]], hours: 8, end: 'empty', isBack: false },
  { name: '運転中に 2,000 ppm へ・係数は 0', boron: 800, ...NONE, schedule: [[10, { boron: 2000 }]], hours: 8, end: null, isBack: false },
];

/** `indexes` の場合を、`ticksPerSecond` の刻みで動かす */
export function checkReturns(indexes: Iterable<number>, ticksPerSecond: number): Report {
  const tally = new Tally();
  for (const index of indexes) {
    const { name, boron, doppler = -2.5, moderator = -20, autoScram = true, schedule, hours, end, isBack } = RETURNS[index] as Case;
    const json: Json = slowJson(boron, (each) => {
      Object.assign(each.core, { doppler, moderator });
      put('start.autoScram', autoScram)(each);
      each.schedule = schedule.map(([at, set]) => ({ at, set }));
    });
    const plant = compilePlant(plantOf(json).definition, ticksPerSecond);
    let [broken, highest, lowest, back] = [0, -Infinity, Infinity, Number.NaN];
    const { state, events } = runTicks(plant, hours * HOUR, (now) => {
      if (isBroken(now)) broken += 1;
      if (now.tick % (ticksPerSecond / 10) !== 0) return;
      const total = totalReactivity(currentReactivity(plant, now)) * 1e5;
      [highest, lowest] = [Math.max(highest, total), Math.min(lowest, total)];
      if (Number.isNaN(back) && now.scram && now.tick - now.scram.tick > 600 * ticksPerSecond && now.neutron > 0.001) back = now.tick / ticksPerSecond / HOUR;
    });
    const at = state.tick / ticksPerSecond / HOUR;
    const reached = endOf(events) ?? null;
    tally.checked += 1;
    tally.count(`${name}: ${[...new Set(events.map(kindOf))].join('・') || 'できごと無し'}`);
    if (broken > 0) tally.failures.push(`${name}: おかしな値が ${broken} 刻み`);
    if (reached !== end) tally.failures.push(`${name}: 終わり方 ${reached}（${at} 時間）`);
    if (reached === null && at !== hours) tally.failures.push(`${name}: 途中で止まった`);
    if (Number.isNaN(back) === isBack) tally.failures.push(`${name}: 核分裂の出力が 0.1% を超えた時刻 ${back}`);
    tally.width(`${name} 終わり 時間`, at);
    if (isBack) tally.width(`${name} 出力が 0.1% を超える 時間`, back);
    tally.width(`${name} 反応度 pcm`, lowest, highest);
  }
  return tally;
}
