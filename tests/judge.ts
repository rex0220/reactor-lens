import { expect } from 'vitest';
import { type Glance, type HistoryRecord, inspect, type Plant, SECTION_LENGTHS, type SectionLength, startSection, type State } from '../src/engine/pwr-only';
import type { Leg, Story, Topic } from '../src/explain';
import { tellStory, TEXTS } from '../src/text';
import { isLedByFission, judgeSlow, type SlowCounts, slowCounts } from './judge-slow';

// 解説に書いたことを、すべての刻みの値と、別に比べる（UI-05・GEN-04。設計書 5.9、AD-28）。

/** 書いた桁（0.1）の数字。画面と同じ書き方で丸める。書式は、作るのが遅いので、使い回す */
const { format } = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false });
const digit = (value: number): number => Number(format(value));
const pcm = (reactivity: number): number => digit(reactivity * 1e5);

/** 途中で終わらなければ、どの記録の区間よりも先まで行く長さ */
const LONGEST = Math.max(...SECTION_LENGTHS) as SectionLength;

/** 続いた記録の間の、すべての刻みの数値と、0.1 秒ごとの状態 */
export interface Traced {
  readonly glances: readonly Glance[];
  readonly states: readonly State[];
}
/** 計算し直す */
export function trace(plant: Plant, before: HistoryRecord, records: readonly HistoryRecord[]): Traced {
  const glances: Glance[] = [];
  const states: State[] = [];
  let from = before.state;
  for (const { cause, state } of records) {
    if (cause.kind === 'section') {
      const run = startSection(plant, from, LONGEST, { onTick: (glance) => void (glance.tick <= state.tick && glances.push(glance)), onState: (seen) => void (seen.tick <= state.tick && states.push(seen)) });
      while ((glances.at(-1)?.tick ?? -1) < state.tick) if (run.next(Math.max(state.tick - (glances.at(-1)?.tick ?? from.tick), 1)) !== null) break;
    }
    from = state;
  }
  return { glances, states };
}

/** 熱の出入りの差（W） */
export const storesIn = (plant: Plant, state: State): Readonly<Record<'fuel' | 'water' | 'steamSide', number>> => {
  const { power, fuelToWater, waterToSteam, turbine, dump } = inspect(plant, state);
  return { fuel: power - fuelToWater, water: fuelToWater - waterToSteam, steamSide: waterToSteam - turbine - dump };
};

/** 区間の前の、操作も予定の操作も無かった間の、0.1 秒ごとの状態。直近 10 秒ぶんがあればよい */
export interface Lead {
  readonly states: readonly State[];
  /** その前は、始めの釣り合い（DEF-04） */
  readonly isBalanced: boolean;
}
const CALM_SECONDS = 10;
/** 当てはまる、いちばん後ろの番号。無ければ −1 */
const lastIndex = <T>(all: readonly T[], fits: (one: T) => boolean): number => all.reduce((found, one, i) => (fits(one) ? i : found), -1);
/** 直近 10 秒の状態。ちょうどその時刻が無ければ、その前の 1 つから */
export function latest({ ticksPerSecond }: Plant, states: readonly State[]): { readonly states: readonly State[]; readonly isLong: boolean } {
  const since = (states.at(-1) as State).tick - CALM_SECONDS * ticksPerSecond;
  const first = lastIndex(states, ({ tick }) => tick <= since);
  return { states: first < 0 ? states : states.slice(first), isLong: first >= 0 };
}
/** その記録で、操作をしたか、予定の操作が入ったか。予定の操作は、いつも区間の初めに入る */
export const isOperation = ({ cause, events }: HistoryRecord): boolean => cause.kind === 'control' || events.some(({ kind }) => kind === 'scheduled');
/** いつもの話題より先に書くもの。記録に残ったできごとと、終わりの状態だけから求める（2D-01） */
function urgentIn(plant: Plant, records: readonly HistoryRecord[]): readonly Topic['kind'][] {
  const events = records.flatMap((record) => record.events);
  const has = (...kinds: readonly string[]): boolean => events.some(({ kind }) => kinds.includes(kind));
  // スクラムだけの操作は、スクラムの段落に書く
  const isChanged = records.some(({ cause }) => cause.kind === 'control' && cause.change.scram !== true) || events.some((event) => event.kind === 'scheduled' && (event.skipped.length > 0 || Object.keys(event.change).join() !== 'scram'));
  const all = { end: inspect(plant, (records.at(-1) as HistoryRecord).state).end !== null, scram: has('scram'), relief: has('relief-open', 'relief-close'), changed: isChanged };
  return (Object.keys(all) as (keyof typeof all)[]).filter((kind) => all[kind]).slice(0, 3);
}
/** 最後の操作の後の、直近 10 秒のどの時点でも、反応度と熱の出入りが、ほとんど無いか（1B-04・1RB-03） */
function isQuietFor(plant: Plant, records: readonly HistoryRecord[], leadIn: () => Lead, states: readonly State[]): boolean {
  const last = lastIndex(records, isOperation);
  // 同じ時刻の状態が 2 つあれば、後のほうが、操作を入れた後
  const operated = last < 0 ? null : records[last]!.cause.kind === 'control' ? records[last]!.state.tick : (records[last]!.events.find(({ kind }) => kind === 'scheduled')?.tick ?? null);
  const isQuiet = (state: State): boolean => Math.abs(inspect(plant, state).reactivity.total) < 0.1e-5 && Object.values(storesIn(plant, state)).every((rate) => Math.abs(rate) < 0.5e6);
  const own = latest(plant, operated === null ? states : states.slice(lastIndex(states, ({ tick }) => tick === operated)));
  if (!own.states.every(isQuiet)) return false;
  if (own.isLong || operated !== null) return own.isLong;
  const lead = leadIn();
  const all = latest(plant, [...lead.states, ...states]);
  return (all.isLong || lead.isBalanced) && all.states.every(isQuiet);
}

export interface Counts {
  sections: number;
  calm: number;
  readonly reasons: Record<Leg['reason'], number>;
  readonly slow: SlowCounts;
}
export const counts = (): Counts => ({ sections: 0, calm: 0, reasons: { sign: 0, still: 0, through: 0, same: 0, facts: 0 }, slow: slowCounts() });

/** 区間の解説を調べる。合わなければ例外。落ち着いていると書いたかと、0.1 秒ごとの状態を返す */
export function judge(plant: Plant, before: HistoryRecord, records: readonly HistoryRecord[], story: Story, sum: Counts, leadIn: () => Lead, { glances, states }: Traced = trace(plant, before, records)): { readonly isCalm: boolean; readonly states: readonly State[] } {
  const { state } = records.at(-1) as HistoryRecord;
  const { headline, topics } = story;
  const where = `${before.state.tick} → ${state.tick}: ${JSON.stringify(topics.map(({ kind }) => kind))}`;
  const claim = (isTrue: boolean, what: string): void => {
    if (!isTrue) throw new Error(`${what}（${where}）`);
  };
  sum.sections += 1;
  claim(headline.kind === 'section' && headline.from === before.state.tick && headline.to === state.tick, '見出し');
  claim(topics.length >= 1 && topics.length <= 3, '段落の数');
  const percent = ({ power }: Glance): number => digit((power / plant.rated.power) * 100);
  const powers = glances.map(percent);
  const [first, last] = [glances[0] as Glance, glances.at(-1) as Glance];
  claim(last.tick === state.tick, '計算し直し');

  const told = topics.flatMap((topic) => (topic.kind === 'power' ? [topic] : []));
  const [highest, lowest] = [powers.reduce((a, b) => Math.max(a, b)), powers.reduce((a, b) => Math.min(a, b))];
  const outside = { peak: digit(highest - Math.max(percent(first), percent(last))), trough: digit(Math.min(percent(first), percent(last)) - lowest) };
  if (told.length > 0) {
    const { extreme } = told[0]!;
    claim(extreme !== null || (outside.peak <= 0 && outside.trough <= 0), '山か谷を書いていない');
    if (extreme !== null) {
      const at = glances.find(({ tick }) => tick === extreme.tick) as Glance;
      claim(percent(at) === (extreme.kind === 'peak' ? highest : lowest) && digit(extreme.power * 100) === percent(at), '山か谷の値');
      claim(outside[extreme.kind] === Math.max(outside.peak, outside.trough) && outside[extreme.kind] > 0, '山と谷の選び方');
    }
    told.forEach(({ leg, half }, i) => {
      sum.reasons[leg.reason] += 1;
      claim(half === (extreme === null ? null : i === 0 ? 'before' : 'after'), 'そこまでと、その後');
      const inside = extreme === null ? glances : glances.filter(({ tick }) => (half === 'before' ? tick <= extreme.tick : tick >= extreme.tick));
      judgeLeg(leg, inside, percent, claim);
      if (state.scram !== null && !['same', 'facts'].includes(leg.reason)) claim(isLedByFission(plant, inside[0] as Glance, inside.at(-1) as Glance), '止まった後の、熱出力の動きのわけ');
    });
  }

  for (const topic of topics) {
    if (topic.kind === 'unsettled') {
      const stores = storesIn(plant, state);
      claim(topic.rate === stores[topic.place] && Object.values(stores).every((rate) => Math.abs(rate) <= Math.abs(topic.rate)) && Math.abs(topic.rate) >= 0.5e6, '熱のたまる所');
    }
    if (topic.kind === 'calm') {
      claim(powers.every((power) => power === powers[0]), '落ち着いているのに、熱出力が動いた');
      claim(topic.readings.power === inspect(plant, state).power, '落ち着いているときの値');
    }
    if (topic.kind === 'heat' || topic.kind === 'cooling') claim(state.scram !== null, 'スクラムしていないのに、止まった後と書いた');
    if (topic.kind === 'cooling') {
      const { turbine, dump } = inspect(plant, state);
      const heats: Readonly<Record<string, number>> = { turbine, dump, ...storesIn(plant, state) };
      const large = Object.keys(heats).filter((place) => Math.abs(heats[place]!) >= 0.001 * plant.rated.power);
      claim(topic.destinations.every(({ place, heat }) => heat === heats[place]), '熱の行き先の値');
      claim(topic.isFaint === (large.length === 0) && (topic.isFaint || topic.destinations.map(({ place }) => place).sort().join() === large.sort().join()), '熱の行き先の選び方');
    }
  }
  // 書く順。話題を落としても、入れ替えても、書くべきときに書かなくても、見つける（2D-01）
  const kinds = topics.map(({ kind }) => kind);
  const urgent = urgentIn(plant, records);
  const isCalm = kinds.includes('calm');
  const isLevel = outside.peak <= 0 && outside.trough <= 0 && percent(first) === percent(last);
  const isSettled = state.scram === null && isLevel && isQuietFor(plant, records, leadIn, states);
  claim(kinds.slice(0, urgent.length).join() === urgent.join() && !kinds.slice(urgent.length).some((kind) => ['end', 'scram', 'relief', 'changed'].includes(kind)), `先に書く話題（${urgent.join()} のはず）`);
  if (plant.slow === null) claim(isCalm === (isSettled && urgent.length < 3), isSettled ? '落ち着いているのに、書いていない' : 'まだ落ち着いていない');
  else judgeSlow(plant, records, story, glances, { urgent, isSettled, powers: outside.peak > 0 || outside.trough > 0 ? 2 : 1 }, claim, sum.slow);
  if (isCalm) sum.calm += 1;
  return { isCalm, states };
}

/** 日本語の、数えているのではない数字。「1 時間に」は、時刻の「1 時間 0 分」と分ける */
const NAMES = /[12] (?=次系|次側|区間|点|時間に)/g;
/** 文の中の数字を、並べ替えて返す。符号も含める */
const numbersIn = (written: string): string[] => (written.replace(NAMES, '').match(/[+−±]?\d(?:[\d,]*\d)?(?:\.\d+)?/g) ?? []).sort();
/** 2 つの言語の文を調べる（UI-05・GEN-04）。抜けた値や、違う数字があれば例外 */
export function readable(story: Story): void {
  const [ja, en] = [tellStory(story, TEXTS.ja), tellStory(story, TEXTS.en)];
  const linesOf = ({ headline, topics, events }: typeof ja): string[] => [headline, ...topics, ...(events === null ? [] : [events])];
  const [mine, theirs] = [linesOf(ja), linesOf(en)];
  const fail = (what: string): never => {
    throw new Error(`${what}\n${mine.join('\n')}\n${theirs.join('\n')}`);
  };
  if (mine.length !== theirs.length || ja.topics.length !== story.topics.length) fail('文の数が違う');
  mine.forEach((written, i) => {
    const other = theirs[i] as string;
    if ([written, other].some((line) => line.trim() !== line || line === '' || /undefined|NaN|null|\[object|Infinity| {2}|。。|\.\.|（）|\(\)/.test(line))) fail('文が崩れている');
    if (/[ぁ-んァ-ヶ一-龠。、「」（）]/.test(other)) fail('英語の文に、日本語が残っている');
    if (numbersIn(written).join() !== numbersIn(other).join()) fail(`数字が違う（${numbersIn(written).join(' ')} と ${numbersIn(other).join(' ')}）`);
  });
}

function judgeLeg({ reason, move, power, reactivity, mover }: Leg, inside: readonly Glance[], percent: (glance: Glance) => number, claim: (isTrue: boolean, what: string) => void): void {
  const [a, b] = [inside[0] as Glance, inside.at(-1) as Glance];
  claim(digit(power[0] * 100) === percent(a) && digit(power[1] * 100) === percent(b) && reactivity[0] === a.reactivity.total && reactivity[1] === b.reactivity.total, '前と後の値');
  claim(Math.sign(percent(b) - percent(a)) === move, '上がり下がり');
  const rho = inside.map(({ reactivity: { total } }) => pcm(total));
  const [start, end] = [rho[0]! * move, rho.at(-1)! * move];
  if (reason !== 'facts') claim(inside.every((glance) => percent(glance) <= Math.max(percent(a), percent(b)) && percent(glance) >= Math.min(percent(a), percent(b))), '書いていない山か谷');
  if (reason === 'sign') claim(rho.every((value) => value * move >= 0) && start + end > 0, '反応度の符号');
  if (reason === 'still') claim(end < 0 && end > start, '反応度はまだ逆の符号');
  if (reason === 'through') claim(start < 0 && end >= 0, '反応度が符号を越えた');
  if (reason === 'same') claim(move === 0, '熱出力は同じ');
  const way = Math.sign(rho.at(-1)! - rho[0]!);
  const parts = ['rods', 'doppler', 'moderator', 'xenon', 'boron'] as const;
  if (mover === null) return claim(way === 0 || parts.every((part) => Math.sign(pcm(b.reactivity[part] - a.reactivity[part])) !== way), '反応度を動かしたものを書いていない');
  const change = (part: (typeof parts)[number]): number => b.reactivity[part] - a.reactivity[part];
  claim(way !== 0 && Math.sign(mover.change) === way && mover.change === change(mover.part), '反応度を動かしたものの向き');
  claim(parts.every((part) => change(part) * way <= mover.change * way), 'いちばん動かしたもの');
  const causes = { rods: [a.rod, b.rod], doppler: [a.fuel, b.fuel], moderator: [a.water, b.water], xenon: [a.slow?.xenon, b.slow?.xenon], boron: [a.slow?.boron, b.slow?.boron] } as const;
  expect([mover.from, mover.to]).toEqual(causes[mover.part]);
}
