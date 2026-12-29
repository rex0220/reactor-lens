// 沸騰水型の解説を、すべての刻みの値と別に比べる（UI-05・UI-22。設計書 7.9・7.12、付録 F.11）
import { inspect, parsePlant, type SectionLength, type StateOf } from '../../src/engine';
import type { BwrChange } from '../../src/engine/definition/bwr-compile';
import { type BwrCounts, bwrCounts } from '../bwr/judge';
import { bwrJson, bwrOf, chooser, type Put } from '../bwr/helpers';
import { follower, stage, walk } from '../bwr/story-tools';
import type { Json } from '../helpers';
import { type Report, Tally } from './report';

type Act = readonly [at: number, set: Json];
const at10 = (set: Json): readonly Act[] => [[10, set]];
const isOff: Put = ['start.autoScram', false];
/** 付録 F.11 の 21 の操作。4 つの実験と、いろいろな係数・操作。操作の値は % */
const CASES: Readonly<Record<string, readonly [changes: readonly Put[], acts: readonly Act[]]>> = {
  定格運転: [[], []],
  再循環の流量を下げる: [[], at10({ flow: 60 })],
  圧力の調整を止める: [[], at10({ valve: 95 })],
  正のボイド係数: [[['core.void', 100]], at10({ rod: 14.5 })],
  '係数 −100・棒': [[], at10({ rod: 14.5 })],
  '係数 +10・棒': [[['core.void', 10]], at10({ rod: 14.5 })],
  '係数 0・流量': [[['core.void', 0]], at10({ flow: 60 })],
  '2 つの係数が 0・流量': [[['core.void', 0], ['core.doppler', 0]], at10({ flow: 60 })],
  '流量 80%': [[], at10({ flow: 80 })],
  流量を戻す: [[], [[10, { flow: 60 }], [400, { flow: 100 }]]],
  '棒 20%': [[], at10({ rod: 20 })],
  棒を全部抜く: [[], at10({ rod: 0 })],
  '係数 −150 と −5・流量': [[['core.void', -150], ['core.doppler', -5]], at10({ flow: 60 })],
  '弁 98%': [[], at10({ valve: 98 })],
  '弁 105%': [[], at10({ valve: 105 })],
  '弁を絞って、調整へ戻す': [[], [[10, { valve: 95 }], [28, { valve: null }]]],
  '弁を閉める・スクラムなし': [[isOff], at10({ valve: 0 })],
  手動のスクラム: [[], at10({ scram: true })],
  '係数 +100・スクラムなし': [[['core.void', 100], isOff], at10({ rod: 14.5 })],
  流量と棒: [[], at10({ flow: 90, rod: 13 })],
  '始め 50%・流量': [[['start.power', 50]], at10({ flow: 70 })],
};
export const STORY_CASES = Object.keys(CASES);

function record(tally: Tally, prefix: string, { sections, topics, causes, close, firsts, rest, total, apart, drift }: BwrCounts): void {
  const named = { 区間: sections, ...topics, ...Object.fromEntries(Object.entries(causes).map(([cause, amount]) => [`わけ ${cause}`, amount])), わけを比べなかった: close, ...Object.fromEntries(Object.entries(firsts).map(([why, amount]) => [`先に書く ${why}`, amount])) };
  for (const [name, amount] of Object.entries(named)) tally.count(`${prefix}${name}`, amount);
  tally.width('内訳の合計と、泡の差（ポイント）', 0, total);
  tally.width('別に求めた内訳の合計と、泡の差（ポイント）', 0, rest);
  tally.width('別に求めた内訳との差（ポイント）', 0, apart);
  tally.width('落ち着いたと書いた後の 60 秒の、熱出力の動き（%）', 0, drift);
}
/** 1 つの操作を、`end` 秒か範囲の端まで進めて、`lengths` の長さの区間のすべてで調べる */
export function checkBwrCase(name: string, lengths: readonly [SectionLength, ...number[]] = [0.1, 1, 10, 60, 600], end = 1800): Report {
  const tally = new Tally();
  const [changes, acts] = CASES[name] as (typeof CASES)[string];
  try {
    walk(bwrOf(Object.assign(bwrJson(...changes), { schedule: acts.map(([at, set]) => ({ at, set })) })), lengths, end).forEach((sum, i) => record(tally, `${lengths[i]} 秒: `, sum));
  } catch (error) {
    tally.failures.push(`${name}: ${(error as Error).message}`);
  }
  tally.checked = 1;
  return tally;
}

/** 1 つの種で、`runs` 件のでたらめな原子炉に、6 回ずつ操作を入れる。操作の後は、いろいろな長さの区間で、10 分まで進める */
export function checkBwrStories(seed: number, runs: number): Report {
  const tally = new Tally();
  const { random, pick } = chooser(seed);
  for (let run = 0; run < runs; ) {
    const json = bwrJson(
      ['core.void', pick([-100, -100, -150, 0, 10, 100, -150 + 250 * random()])],
      ['core.doppler', pick([-1.8, -1.8, 0, -5, -5 * random()])],
      ['core.decayHeat', random() < 0.8],
      ['start.power', pick([100, 100, 50, 10])],
      ['start.autoScram', random() < 0.6],
    );
    if (!parsePlant(json).ok) continue; // 止まり続ける余裕が無い定義は、検査が断る
    const at = stage(bwrOf(json));
    const { player } = at;
    const sum = bwrCounts();
    const follow = follower(at, [sum]);
    const stateOf = (): StateOf<'bwr'> => player.record.state;
    const isOver = (): boolean => inspect<'bwr'>(player.plant, stateOf()).end !== null;
    const changes: readonly (() => BwrChange)[] = [
      () => ({ rod: pick([0.1, 0.14, 0.145, 0.15, 0.155, 0.2]) }),
      () => ({ flow: pick([0.6, 0.7, 0.9, 0.99, 1, 1.02]) }),
      () => ({ valve: pick([0.9, 0.95, 0.98, 1, 1.05]) }),
      () => ({ valve: stateOf().valve }), // 圧力の調整を切る。弁は、いまの開きのまま
      () => ({ valve: null }),
      () => ({ rod: 0.145, flow: 0.95 }),
      () => ({ scram: true }),
    ];
    try {
      for (let move = 0; move < 6 && !isOver(); move += 1) {
        const old = player.record;
        at.control(pick(changes)());
        if (player.record !== old) follow.operate();
        const until = at.seconds() + (move === 5 ? 600 : pick([5, 20, 60, 300]));
        while (at.seconds() < until && !isOver()) {
          const length = pick([0.1, 1, 1, 1, 60, 600] as const);
          at.step(length);
          follow.check(length);
        }
      }
    } catch (error) {
      tally.failures.push(`種 ${seed}・${run} 件目・${stateOf().tick} 刻み: ${(error as Error).message}`);
    }
    record(tally, '', sum);
    tally.checked += 1;
    run += 1;
  }
  return tally;
}
