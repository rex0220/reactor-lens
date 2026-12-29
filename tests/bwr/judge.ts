import { expect } from 'vitest';
import { type GlanceOf, type HistoryRecord, initialState, inspect, type StateOf } from '../../src/engine';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';
import { applySchedule } from '../../src/engine/section';
import type { BwrTopic, Story as AnyStory, VoidCause, VoidReason } from '../../src/explain';
import { digit, judgeCourse, judgeExtreme, type Moves, pcm, readable } from '../judge';
import { tick } from './helpers';

// 沸騰水型の解説に書いた話題・値・順を、解説のコードを使わずに、すべての刻みから別に求めて比べる（UI-05・UI-22・GEN-04。設計書 7.9・7.12）

type State = StateOf<'bwr'>;
type Glance = GlanceOf<'bwr'>;
type Story = AnyStory<'bwr'>;
type Rec = HistoryRecord<'bwr'>;

/** 書いた桁（小数 n 桁）の数字 */
const formats = ([2, 3] as const).map((n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: n, useGrouping: false }));
const hundredth = (value: number): number => Number(formats[0]!.format(value));
const thousandth = (value: number): number => Number(formats[1]!.format(value));

/** 釣り合う泡の割合。出口の蒸気の割合を、沸き始めから出口まで、まっすぐ増えるとして、泡の割合の式を積分する */
function balanced({ bubbles: { exitQuality, slip } }: BwrPlant, heat: number, flow: number, pascals: number): number {
  const x = pascals / 1e6 - 7;
  const ratio = slip * (0.0493686 + 0.00909716 * x + 0.000396217 * x * x);
  const boiling = 0.769066 - 0.0279359 * x + 0.000653342 * x * x;
  const quality = (exitQuality * heat) / flow;
  const slope = 1 - ratio; // 泡の割合 = 蒸気 ÷（ratio + slope × 蒸気）
  if (quality <= 1e-9) return 0;
  return boiling * (1 / slope - (ratio / (slope * slope * quality)) * Math.log((ratio + slope * quality) / ratio));
}

/** 1 刻みの終わりの値。`moves` は、その刻みで、わけごとに、釣り合う泡の割合が動いた分。`pushed` は、圧力で、すぐにつぶれた分 */
export interface Moment {
  readonly glance: Glance;
  readonly moves: Readonly<Record<'heat' | 'flow' | 'pressure', number>>;
  readonly pushed: number;
  /** その刻みの初めに、弁を手で決めていたか。その刻みで、逃がし弁から蒸気が出たか */
  readonly isFreed: boolean;
  readonly isRelieving: boolean;
}
/** 0.1 秒の目盛りなど、「落ち着いている」を調べる所 */
export interface Mark {
  readonly tick: number;
  readonly isQuiet: boolean;
}
export interface Replayed {
  /** 区間の初めの値。わけは、まだ動いていない */
  readonly moments: readonly Moment[];
  readonly marks: readonly Mark[];
  /** 区間の初めの状態で、泡の割合が、釣り合う値から離れている分 */
  readonly behind: number;
}

/** 熱のたまる所（W） */
export const storesIn = (plant: BwrPlant, state: State): Readonly<Record<'fuel' | 'steam' | 'water', number>> => {
  const { power, fuelToWater, turbine, bypass, relief, steamToWater } = inspect<'bwr'>(plant, state);
  return { fuel: power - fuelToWater, steam: fuelToWater - turbine - bypass - relief - steamToWater, water: steamToWater };
};
/** 反応度と熱の出入りがほとんど無く、手で動かすものが、どれも目標に着いている */
function isQuiet(plant: BwrPlant, state: State): boolean {
  const { rod, flow, valve, controls } = state;
  const isThere = rod === controls.rod && flow === controls.flow && (controls.valve === null || controls.valve === valve);
  return isThere && Math.abs(inspect<'bwr'>(plant, state).reactivity.total) < 0.1e-5 && Object.values(storesIn(plant, state)).every((rate) => Math.abs(rate) < 0.5e6);
}
/** 反応度の大きさ（pcm）が、`seconds` 秒で `from` から `to` になった。いまか、同じ割合で 60 秒続いたときに、0.05 pcm 以上か（P69）。製品とは別に、対数で求める */
export function isAway(from: number, to: number, seconds: number): boolean {
  if (to <= 1e-10) return false;
  const rate = to > from ? (Math.log(to) - Math.log(from)) / seconds : 0;
  return Math.log(to) + 60 * rate >= Math.log(0.05);
}
const glanceOf = (plant: BwrPlant, state: State): Glance => {
  const { power, neutron, reactivity, fuel, rod, void: bubbles, flow, pressure, fuelToWater } = inspect<'bwr'>(plant, state);
  return { tick: state.tick, power, neutron, reactivity, fuel, rod, void: bubbles, flow, pressure, heat: fuelToWater / plant.rated.power };
};
const NONE = { heat: 0, flow: 0, pressure: 0 } as const;

/** 1 件の区間を、1 刻みずつ計算し直す。`every` は、「落ち着いている」を調べる間隔（刻み） */
export function replay(plant: BwrPlant, before: Rec, { state: goal }: Rec, every: number): Replayed {
  let state = applySchedule<'bwr'>(plant, before.state).state;
  let past = glanceOf(plant, state);
  const behind = past.void - balanced(plant, past.heat, past.flow, past.pressure);
  const moments: Moment[] = [{ glance: past, moves: NONE, pushed: 0, isFreed: false, isRelieving: false }];
  // 係数が正なら、いまの大きさか、同じ割合で 60 秒増え続けた大きさが、0.05 pcm 以上の間は、数え直す（P69）
  let last = { tick: state.tick, pcm: Math.abs(past.reactivity.total) * 1e5 };
  const isPositive = plant.reactivity.void > 0;
  const marks: Mark[] = [{ tick: state.tick, isQuiet: !(isPositive && isAway(Infinity, last.pcm, 1)) && isQuiet(plant, state) }];
  while (state.tick < goal.tick) {
    const isFreed = state.controls.valve !== null;
    const { state: next, heats } = tick(plant, state);
    const now = glanceOf(plant, next);
    // 熱、流量、圧力の順に、1 つずつ新しい値にする（設計書 7.9）
    const goals = [[past.heat, past.flow, past.pressure], [now.heat, past.flow, past.pressure], [now.heat, now.flow, past.pressure], [now.heat, now.flow, now.pressure]].map(([heat, flow, pressure]) => balanced(plant, heat!, flow!, pressure!)) as [number, number, number, number];
    const moves = { heat: goals[1] - goals[0], flow: goals[2] - goals[1], pressure: goals[3] - goals[2] };
    moments.push({ glance: now, moves, pushed: -plant.bubbles.collapse * ((past.void + now.void) / 2) * (now.pressure - past.pressure), isFreed, isRelieving: heats.relief > 0 });
    [state, past] = [next, now];
    if (state.tick !== goal.tick && state.tick % every !== 0) continue;
    const pcm = Math.abs(now.reactivity.total) * 1e5;
    marks.push({ tick: state.tick, isQuiet: !(isPositive && isAway(last.pcm, pcm, (state.tick - last.tick) / plant.ticksPerSecond)) && isQuiet(plant, state) });
    last = { tick: state.tick, pcm };
  }
  expect(state).toEqual(goal);
  return { moments, marks, behind };
}

/** 泡の割合を動かした分（ポイント）。わけごとに、遅れて追いかける式を、別々に積分する */
export function causesIn({ bubbles, tickSeconds }: BwrPlant, parts: readonly Replayed[]): Readonly<Record<VoidCause, number>> {
  const { delay } = bubbles;
  const keep = Math.exp(-tickSeconds / delay);
  /** 釣り合う値が、刻みの間に 1 だけ、まっすぐ動いたときに、泡が追いつく分 */
  const caught = 1 - (delay / tickSeconds) * (1 - keep);
  const share = { heat: 0, flow: 0, pressure: 0 };
  const goal = { heat: 0, flow: 0, pressure: 0 };
  let ticks = 0;
  for (const { moments } of parts) {
    for (const { moves, pushed } of moments.slice(1)) {
      for (const key of ['heat', 'flow', 'pressure'] as const) {
        const push = key === 'pressure' ? (pushed * delay * (1 - keep)) / tickSeconds : 0;
        share[key] = share[key] * keep + goal[key] * (1 - keep) + moves[key] * caught + push;
        goal[key] += moves[key];
      }
      ticks += 1;
    }
  }
  const late = -(parts[0] as Replayed).behind * (1 - Math.exp((-ticks * tickSeconds) / delay));
  return { heat: share.heat * 100, flow: share.flow * 100, pressure: share.pressure * 100, late: late * 100 };
}

/** 見たものの数 */
export interface BwrCounts {
  sections: number;
  /** 書いた話題 */
  readonly topics: Record<string, number>;
  /** 書いた、泡のわけの、いちばん大きいもの */
  readonly causes: Record<string, number>;
  /** わけの並びが、桁の境か同点のすぐそばで、決められないので、比べなかった数 */
  close: number;
  /** 運転中に、圧力と泡を先に書いた数。わけごと */
  readonly firsts: Record<'mover' | 'led' | 'urgent', number>;
  /** 別に求めた内訳の合計と、泡の割合の差（ポイント） */
  rest: number;
  /** 解説の内訳の合計と、泡の割合の差（ポイント） */
  total: number;
  /** 解説に書いた内訳と、別に求めた内訳の差（ポイント） */
  apart: number;
  /** 「落ち着いている」と書いた後の 60 秒の、熱出力の動き（定格に対する %） */
  drift: number;
}
export const bwrCounts = (): BwrCounts => ({ sections: 0, topics: {}, causes: {}, close: 0, firsts: { mover: 0, led: 0, urgent: 0 }, rest: 0, total: 0, apart: 0, drift: 0 });

/** 内訳の差として許す大きさ（ポイント）。積分のやり方の違いの分 */
const ROOM = 0.0003;
const movesOf = (a: Glance, b: Glance): Moves => ({
  rods: [b.reactivity.rods - a.reactivity.rods, a.rod, b.rod],
  doppler: [b.reactivity.doppler - a.reactivity.doppler, a.fuel, b.fuel],
  void: [b.reactivity.void - a.reactivity.void, a.void, b.void],
});
/** 反応度をいちばん動かしたもの。無ければ null */
function mainOf(a: Glance, b: Glance): string | null {
  const way = Math.sign(pcm(b.reactivity.total) - pcm(a.reactivity.total));
  const [main] = Object.entries(movesOf(a, b)).filter(([, [change]]) => way !== 0 && Math.sign(pcm(change)) === way).sort(([, [x]], [, [y]]) => Math.abs(y) - Math.abs(x));
  return main?.[0] ?? null;
}

/** 区間 1 つか、続いた区間をまとめたものを調べる。`quietSince` は、「落ち着いている」の条件が、いつから続いているか（刻み）。落ち着いていると書いたかを返す */
export function judgeBwr(plant: BwrPlant, before: Rec, records: readonly Rec[], story: Story, parts: readonly Replayed[], quietSince: number | null, sum: BwrCounts): boolean {
  const { state } = records.at(-1) as Rec;
  const { headline, topics } = story;
  const kinds = topics.map(({ kind }) => kind);
  const where = `${before.state.tick} → ${state.tick}: ${kinds.join()}`;
  const claim = (isTrue: boolean, what: string): void => {
    if (!isTrue) throw new Error(`${what}（${where}）`);
  };
  const same = (given: unknown, wanted: unknown, what: string): void => claim(JSON.stringify(given) === JSON.stringify(wanted), `${what}: ${JSON.stringify(given)} ≠ ${JSON.stringify(wanted)}`);
  readable(story);
  sum.sections += 1;
  claim(headline.kind === 'section' && headline.from === before.state.tick && headline.to === state.tick, '見出し');

  const moments = parts.flatMap((part) => part.moments);
  const glances = moments.map(({ glance }) => glance);
  const [first, last] = [glances[0] as Glance, glances.at(-1) as Glance];
  const now = inspect<'bwr'>(plant, state);
  const percent = ({ power }: Glance): number => digit((power / plant.rated.power) * 100);
  const isScrammed = state.scram !== null;

  // 先に書くもの。進めない、スクラム、逃がし弁、操作の順
  const events = records.flatMap((record) => record.events);
  const has = (...names: readonly string[]): boolean => events.some(({ kind }) => names.includes(kind));
  const changes = events.filter((event) => event.kind === 'scheduled' && (event.skipped.length > 0 || Object.keys(event.change).join() !== 'scram'));
  const urgent = [now.end !== null && 'end', has('scram') && 'scram', has('relief-open', 'relief-close') && 'relief', changes.length > 0 && 'changed'].filter((kind) => kind !== false);

  // 圧力と泡
  const [p0, p1] = [thousandth(first.pressure / 1e6), thousandth(last.pressure / 1e6)];
  const isPressure = p0 !== p1 && moments.some(({ isFreed }) => isFreed);
  const [v0, v1] = [hundredth(first.void * 100), hundredth(last.void * 100)];
  const hasVoids = isPressure || v0 !== v1;
  const raised = last.reactivity.void - first.reactivity.void;

  // 熱出力の動き
  const told = topics.flatMap((topic) => (topic.kind === 'power' ? [topic] : []));
  const outside = judgeCourse<'bwr'>(told, glances, percent, movesOf, claim);
  const isBent = outside.peak > 0 || outside.trough > 0;
  const isLevel = !isBent && percent(first) === percent(last);
  const main = mainOf(first, last);
  const isLed = isPressure && v0 !== v1 && (last.pressure - first.pressure) * (last.void - first.void) < 0 && raised * (percent(last) - percent(first)) > 0;
  const stores = storesIn(plant, state);
  const isFilling = Object.values(stores).some((rate) => Math.abs(rate) >= 0.5e6);

  // いまの状態の話題を、順に並べる
  const isCalm = !isScrammed && isLevel && quietSince !== null && state.tick - quietSince >= 10 * plant.ticksPerSecond;
  const start = inspect<'bwr'>(plant, initialState<'bwr'>(plant));
  const shown = ({ power, fuel, void: bubbles }: typeof start): readonly number[] => [digit((power / plant.rated.power) * 100), digit(fuel - 273.15), digit(bubbles * 100)];
  const differences = (['power', 'fuel', 'void'] as const).filter((_, i) => shown(start)[i] !== shown(now)[i]);
  const voids = hasVoids ? ['voids'] : [];
  const usual = ((): readonly string[] => {
    if (isScrammed) return [...voids, 'heat', 'steam'];
    if (isCalm) return ['calm', ...voids, ...(differences.length > 0 ? ['since'] : [])];
    const power = !isBent ? ['power'] : 3 - urgent.length - voids.length >= 2 ? ['power', 'power'] : ['bend'];
    const isFirst = urgent.length >= 2 || main === 'void' || isLed;
    if (hasVoids && isFirst) sum.firsts[urgent.length >= 2 ? 'urgent' : main === 'void' ? 'mover' : 'led'] += 1;
    return [...(isFirst ? [...voids, ...power] : [...power, ...voids]), ...(isFilling ? ['unsettled'] : [])];
  })();
  same(kinds, [...urgent, ...usual].slice(0, 3), '話題と順');
  // 先に書くものが 1 つまでなら、「圧力と泡」と、熱出力の動きか、止まった後の熱が、両方とも入る
  if (urgent.length <= 1 && hasVoids) claim(kinds.includes('voids') && kinds.some((kind) => ['power', 'bend', 'heat', 'calm'].includes(kind)), '両方は入っていない');

  // できごとの行。段落に書いていないもの
  const rest = events.filter(({ kind }) => !(kind === 'range-end' && kinds.includes('end')) && !(kind === 'scram' && kinds.includes('scram')) && !(kind.startsWith('relief') && kinds.includes('relief')) && !(kind === 'scheduled' && kinds.includes('changed')));
  const isScramOnly = events.some((event) => event.kind === 'scheduled' && !changes.includes(event));
  if (!isScramOnly && changes.length <= 3) claim(story.others.length + story.omitted === rest.length, 'できごとの行');

  for (const topic of topics) {
    sum.topics[topic.kind] = (sum.topics[topic.kind] ?? 0) + 1;
    judgeTopic(topic);
  }
  return isCalm;

  function judgeTopic(topic: BwrTopic): void {
    switch (topic.kind) {
      case 'end':
        return same([topic.reason, topic.pressure], [now.end, state.pressure], '範囲の端');
      case 'scram': {
        const event = events.find(({ kind }) => kind === 'scram') as Extract<(typeof events)[number], { kind: 'scram' }>;
        const by = records.find((record) => record.events.includes(event)) as Rec;
        // 棒は、0.12 秒の間は動かない（7.4 の表）
        const stage = state.rod === 1 ? 'entered' : (state.tick - event.tick) * plant.tickSeconds > 0.12 ? 'entering' : 'waiting';
        return same([topic.reason, topic.value, topic.rod, topic.stage, topic.isScheduled], [event.reason, event.reason === 'power' ? by.state.neutron : event.reason === 'high-pressure' ? by.state.pressure : null, state.rod, stage, event.reason === 'manual'], 'スクラム');
      }
      case 'relief':
        return same([topic.opened, topic.closed, topic.isOpen], [events.filter(({ kind }) => kind === 'relief-open').length, events.filter(({ kind }) => kind === 'relief-close').length, state.pressure > plant.vessel.reliefOpen], '逃がし弁');
      case 'bend':
        judgeExtreme<'bwr'>(topic.extreme, glances, percent, outside, claim);
        return same([topic.power.map((value) => digit(value * 100)), topic.reactivity], [[percent(first), percent(last)], [first.reactivity.total, last.reactivity.total]], '山か谷の、前と後');
      case 'voids':
        return judgeVoids(topic);
      case 'heat':
        return same([topic.power, topic.decay, topic.fission], [now.power, plant.kinetics.decayGroups.length === 0 ? null : now.decayPower, now.power - now.decayPower >= 3e6 ? now.power - now.decayPower : null], '止まった後の熱');
      case 'steam': {
        const heats = Object.entries({ turbine: now.turbine, bypass: now.bypass, relief: now.relief, ...stores }).sort(([, a], [, b]) => Math.abs(b) - Math.abs(a));
        const large = heats.filter(([, heat]) => Math.abs(heat) >= 3e6);
        const faint = heats.slice(0, 1).filter(([, heat]) => digit(heat / 1e6) !== 0);
        const route = digit(now.turbine / 1e6) > 0 ? 'turbine' : digit(now.bypass / 1e6) > 0 ? 'bypass' : 'closed';
        return same([topic.route, topic.valve, topic.isFaint, topic.destinations.map(({ place, heat }) => [place, heat])], [route, state.valve, large.length === 0, large.length === 0 ? faint : large], '蒸気の行き先');
      }
      case 'calm':
        return same([topic.readings.power, topic.share], [now.power, now.power / plant.rated.power], '落ち着いているときの値');
      case 'since': {
        const { rod, flow, valve } = state.controls;
        const isRod = rod !== plant.start.rod;
        const isFlow = flow !== 1;
        const { void: bubbles, doppler } = now.reactivity;
        const lesson = !differences.includes('power') || valve !== null || isRod === isFlow ? null : isRod ? 'rods' : Math.sign(pcm(bubbles)) * Math.sign(pcm(doppler)) === -1 ? 'flow' : null;
        if (plant.reactivity.void === 0) claim(lesson !== 'flow', '係数 0 で、流量のせいにした');
        return same([topic.differences.map(({ key }) => key), topic.lesson], [differences, lesson], '始めとの違い');
      }
      case 'unsettled':
        return claim(topic.rate === stores[topic.place] && Object.values(stores).every((rate) => Math.abs(rate) <= Math.abs(topic.rate)), '熱のたまる所');
      default:
    }
  }

  function judgeVoids({ pressure, bubbles }: Extract<BwrTopic, { kind: 'voids' }>): void {
    claim((pressure !== null) === isPressure && (bubbles !== null) === (v0 !== v1), '圧力と泡の、どちらを書くか');
    if (pressure !== null) {
      // 蒸気と水にたまった熱が増えていれば、出る蒸気のほうが多い
      const held = plant.vessel.steamCapacity * (state.pressure - before.state.pressure) + plant.vessel.waterCapacity * (state.boilingPressure - before.state.boilingPressure);
      const isGaining = held * (p1 - p0) > 0 ? held > 0 : null;
      if (Math.abs(held) > 200) same(pressure.isGaining, isGaining, '圧力のわけ');
      same([pressure.from, pressure.to, pressure.isRelieving], [first.pressure, last.pressure, moments.some(({ isRelieving }) => isRelieving)], '圧力');
    }
    const mine = causesIn(plant, parts);
    const change = (last.void - first.void) * 100;
    const gap = Math.abs(Object.values(mine).reduce((all, value) => all + value) - change);
    sum.rest = Math.max(sum.rest, gap);
    claim(gap < 0.001, `泡の内訳の合計が、泡の差と ${gap} ポイント違う`);
    if (bubbles === null) return;
    same([bubbles.from, bubbles.to, bubbles.flow], [first.void, last.void, [first.flow, last.flow]], '泡の割合');
    const { void: coefficient } = plant.reactivity;
    same(bubbles.reactivity, coefficient === 0 ? 'none' : pcm(raised) === 0 ? null : raised, '泡の反応度');
    if (typeof bubbles.reactivity === 'number') claim(Math.sign(bubbles.reactivity) === Math.sign(coefficient) * Math.sign(v1 - v0), '泡と反応度の向き');
    judgeReasons(bubbles.reasons, mine, Math.sign(v1 - v0));
  }

  function judgeReasons(reasons: readonly VoidReason[], mine: Readonly<Record<VoidCause, number>>, way: number): void {
    // 書いた値は、別に求めた値と合う
    for (const { cause, change } of reasons) {
      const apart = Math.abs(change * 100 - mine[cause]);
      sum.apart = Math.max(sum.apart, apart);
      claim(apart < ROOM, `${cause} の分が、別に求めた値と ${apart} ポイント違う`);
    }
    const names = Object.keys(mine) as VoidCause[];
    /** `toward` の向きの、いちばん大きいもの */
    const top = (from: readonly VoidCause[], toward: number): readonly VoidCause[] => from.filter((cause) => hundredth(mine[cause]) * toward > 0).sort((a, b) => Math.abs(mine[b]) - Math.abs(mine[a])).slice(0, 1);
    const drivers = names.filter((cause) => cause !== 'late');
    const largest = top(names, way);
    const wanted = largest.length === 0 ? [] : [...largest, ...(largest[0] === 'late' ? top(drivers, way) : []), ...top(names, -way)];
    // 桁の境か、同点のすぐそばでは、どちらの並びでもよい
    const isClose = names.some((a) => Math.abs(Math.abs(mine[a]) - 0.005) < ROOM || names.some((b) => a < b && Math.abs(mine[a] - mine[b]) < ROOM && Math.abs(mine[a]) > 0.004));
    if (isClose && JSON.stringify(reasons.map(({ cause }) => cause)) !== JSON.stringify(wanted)) sum.close += 1;
    else same(reasons.map(({ cause }) => cause), wanted, '泡のわけ');
    if (reasons.length > 0) sum.causes[reasons[0]!.cause] = (sum.causes[reasons[0]!.cause] ?? 0) + 1;
    // わけになった量の向き。熱が増えたか、流量か圧力が減れば、泡は増える
    const ways = { heat: Math.sign(digit(last.heat * 100) - digit(first.heat * 100)), flow: Math.sign(digit(last.flow * 100) - digit(first.flow * 100)), pressure: Math.sign(p1 - p0), late: 0 };
    for (const { cause, change, way: written } of reasons) {
      const expected = cause === 'heat' ? Math.sign(change) : -Math.sign(change);
      claim(written === (ways[cause] === expected ? expected : 0), `${cause} の向き`);
    }
  }
}
