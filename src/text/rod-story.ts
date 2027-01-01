import type { Plant } from '../engine';
import type { Addition, RodEnd, RodMoment, RodReactivity, RodRoute, RodTopic, Side } from '../explain';
import * as f from './format';
import type { Text } from './index';
import { rodRuleOf } from './rod-control';
import { partName } from './story-parts';

// 制御棒の自動の調整だけの解説の文（docs/architecture.md 9.9）。言い回しは、言語ごとの辞書（`rodStory`）が持つ。

/** 入れた量か、抜いた量（ポイント）。書いた桁で 0 なら、`amount` は null */
export interface AmountWords {
  readonly side: Side;
  readonly amount: string | null;
}
/** 前と後の位置。`turns` は、向きを変えた回数で、0 なら null。`range` は、動いた幅 */
export interface MovedWords {
  readonly side: Side;
  readonly from: string;
  readonly to: string;
  readonly turns: number | null;
  readonly range: readonly [low: string, high: string] | null;
}
/** わけの 1 つ。`warmth` の `gap` は、符号の無い温度の差。`mismatch` は、いまの差と、ならした差（ポイント） */
export type CauseWords = { readonly time: string } & ({ readonly cause: 'warmth'; readonly gap: string } | { readonly cause: 'mismatch'; readonly now: string; readonly usual: string });
/** 反応度の内訳の差。`list` の初めは、制御棒で、`rods` と同じ数 */
export interface RodReactivityWords {
  readonly rods: string;
  readonly list: readonly (readonly [part: string, value: string])[];
  readonly rest: string | null;
  readonly total: string;
  readonly isMixed: boolean;
}
/** 水の温度と目標。`gap` は、書いた桁で 0 なら null */
export interface WaterWords {
  readonly water: string;
  readonly gap: string | null;
  readonly isHotter: boolean;
}
/** 足りない大きさ。`now` は、足りていれば null。`isNow` は、いまが最大か。分からなければ null */
export interface LackWords {
  readonly most: string;
  readonly time: string;
  readonly now: string | null;
  readonly isNow: boolean | null;
}
/** 差と合計。`lead` は、書いた桁で 0 なら null */
export interface StillWords {
  readonly error: string;
  readonly lead: string | null;
  readonly total: string;
}

const gapText = (kelvins: number): string => `${f.signed(kelvins, 2)} ℃`;
const points = (share: number): string => f.signed(share * 100, 1);
/** 自動の調整の決まりの、動かし始める境と、止める境 */
function bounds(plant: Plant): readonly [start: string, stop: string] {
  const rule = plant.type === 'pwr' ? rodRuleOf(plant) : null;
  return rule === null ? ['', ''] : [rule.start, rule.stop];
}

function routeText(route: RodRoute, { rodStory: { route: t } }: Text): string {
  const position = (rod: number): string => f.percent(rod, 1);
  const rangeOf = (range: readonly [number, number] | null): readonly [string, string] | null => range && [position(range[0]), position(range[1])];
  switch (route.kind) {
    case 'amounts': {
      const list = (['in', 'out'] as const).flatMap((side): readonly AmountWords[] => {
        const amount = f.fixed(route[side] * 100, 1);
        return route[side] === 0 ? [] : [{ side, amount: amount === f.fixed(0, 1) ? null : amount }];
      });
      return t.amounts(list, route.turns === 0 ? null : route.turns);
    }
    case 'turned':
      return t.turned(route.side, position(route.from), position(route.turn), position(route.to));
    case 'moved':
      return t.moved({ side: route.side, from: position(route.from), to: position(route.to), turns: route.turns === 0 ? null : route.turns, range: rangeOf(route.range) });
    case 'slight':
      return t.slight(route.side, position(route.rod));
    case 'returned':
      return t.returned(position(route.rod), route.turns, rangeOf(route.range));
  }
}
function endText(end: RodEnd, arrived: string | null, plant: Plant, { rodStory: { end: t } }: Text): readonly string[] {
  const [start, stop] = bounds(plant);
  switch (end.kind) {
    case 'scrammed':
      return [];
    case 'manual':
    case 'cut':
      return [t[end.kind]];
    case 'below':
      return [t.below(stop), t.now(gapText(end.total), start, end.isNear)];
    case 'stuck':
    case 'limit':
      return [t[end.kind](end.side, arrived)];
    case 'moving':
    case 'starting':
      return [t[end.kind](end.side)];
  }
}
function reactivityText({ how, rods, listed, rest, total, against, isMixed }: RodReactivity, text: Text): readonly string[] {
  const { rodStory: { reactivity: t } } = text;
  const words: RodReactivityWords = {
    rods: f.pcm(rods),
    list: [[partName('rods', text), f.pcm(rods)], ...listed.map(({ part, change }) => [partName(part, text), f.pcm(change)] as const)],
    rest: rest === null ? null : f.pcm(rest),
    total: f.pcm(total),
    isMixed,
  };
  return [t[how](words), ...(against === null ? [] : [t.against(partName(against, text))])];
}
function movedText(plant: Plant, { route, why, goal, limit, end, reactivity }: Extract<RodTopic, { kind: 'rods-moved' }>, text: Text): string {
  const { rodStory: t, time, gap } = text;
  const clock = (tick: number): string => f.clock(tick / plant.ticksPerSecond, time);
  const words = (cause: 'warmth' | 'mismatch', at: RodMoment): CauseWords =>
    cause === 'warmth' ? { cause, time: clock(at.tick), gap: f.fixed(Math.abs(at.error), 1) } : { cause, time: clock(at.tick), now: points(at.mismatch), usual: points(at.usual) };
  const [main, other = null] = why.causes.map(({ cause, at }) => words(cause, at));
  // 端に着いた時刻は、そこで止まったなら、終わりのようすと一緒に書く
  const isLast = limit !== null && (end.kind === 'stuck' || end.kind === 'limit') && end.side === limit.end;
  return [
    routeText(route, text),
    ...(main === undefined ? [] : [t.why(why.side, main, other)]),
    ...(goal === null ? [] : [t.goal(f.celsius(goal[0], 1), f.celsius(goal[1], 1), goal[1] > goal[0])]),
    ...(limit === null || isLast ? [] : [t.limit(limit.end, clock(limit.tick))]),
    ...endText(end, isLast ? clock(limit.tick) : null, plant, text),
    ...(reactivity === null ? [] : reactivityText(reactivity, text)),
  ].join(gap);
}
function limitText(plant: Plant, { stuck, lack }: Extract<RodTopic, { kind: 'rods-limit' }>, text: Text): string {
  const { rodStory: { stuck: t, lack: l }, time, gap } = text;
  const told: string[] = [];
  if (stuck !== null) {
    const { side, error, water, parts } = stuck;
    const size = f.fixed(Math.abs(error), 1);
    told.push(t.main(side), t.water({ water: f.celsius(water, 1), gap: size === f.fixed(0, 1) ? null : `${size} ℃`, isHotter: error > 0 }));
    if (parts.length > 0) told.push(t.parts(parts.map(({ part, reactivity }) => ({ part, isRaising: reactivity > 0, change: f.fixed(Math.abs(reactivity) * 1e5, 1) }))));
  }
  if (lack !== null) {
    const now = f.percent(lack.now, 1);
    told.push(l.main({ most: f.percent(lack.size, 1), time: f.clock(lack.tick / plant.ticksPerSecond, time), now: now === f.percent(0, 1) ? null : now, isNow: lack.isNow }));
  }
  return told.join(gap);
}

/** 自動の調整だけの話題 */
export function tellRods(plant: Plant, topic: RodTopic, text: Text): string {
  const { rodStory: t } = text;
  const [start, stop] = bounds(plant);
  switch (topic.kind) {
    case 'rods-auto':
      return topic.goal === null ? t.auto.off : t.auto.on(f.celsius(topic.goal, 1), start);
    case 'rods-moved':
      return movedText(plant, topic, text);
    case 'rods-limit':
      return limitText(plant, topic, text);
    case 'rods-still': {
      const { state, side, error, lead, total } = topic;
      const words: StillWords = { error: gapText(error), lead: lead === null ? null : gapText(lead), total: gapText(total) };
      return state === 'going' ? t.still.going(words, side, stop) : state === 'reached' ? t.still.reached(words, side, start) : t.still[state](words, start);
    }
    case 'rods-held':
      return t.held(f.percent(topic.rod, 1));
  }
}
/** 段落の終わりに添える文 */
export function tellAddition(addition: Addition, { rodStory: { additions: t }, time }: Text): string {
  if (addition.kind === 'lack') return t.lack(f.percent(addition.size, 1), f.percent(addition.now, 1) !== f.percent(0, 1));
  const { goal, load, seconds } = addition;
  return t.load(f.knobPercent(goal), f.percent(load, 1), goal > load, f.clock(Math.ceil(seconds * 10 - 1e-6) / 10, time));
}
