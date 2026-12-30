import type { Plant as AnyPlant, PlantOf, ReactorType, StateOf } from '../engine';
import { inspect, type Plant, type Readings, readStartup, type StartupReadings, type State } from '../engine/pwr-only';
import { type Digest as AnyDigest, written, writtenTimes } from './digest';
import type { Happened as AnyHappened } from './happenings';
import { pcm, signOf } from './leg';
import type { Heading, Multiples, Point, Reached, Shift, StartupTopic, Topic, Warmth } from './topics';

// 起動の原子炉だけの話題（docs/architecture.md 8.9）。熱が出ている間とスクラムの後の、熱出力の話題は explain.ts。

type Digest = AnyDigest<'pwr'>;
type Glance = Digest['first'];
type Happened = AnyHappened<'pwr'>;

/** 見込みに使う 2 点の、倍率の違い（倍）。ほとんど同じ 2 点では、増えたことを、見る人が確かめられない */
const APART = 1.1;
/** 見込みに使う 2 点の、温度の分の反応度の違い。2 点の反応度の差に対する割合 */
const SAME_WARMTH = 0.01;
/** 増え方の平均を書く、いちばん小さい倍率 */
const DECADE = 10;
/** 出る熱が、タービンが使う熱のこの割合より小さければ、「熱がほとんど出ていない」とみなす */
const COLD = 0.1;

const warmthOf = ({ doppler, moderator }: Readings['reactivity']): number => doppler + moderator;
const isFlat = ({ reactivity: { doppler, moderator } }: Plant): boolean => doppler === 0 && moderator === 0;

/** 落ち着いた状態の、見込みに使う点。落ち着いていないか、起動の原子炉でなければ null */
export function pointOf<T extends ReactorType>(plant: PlantOf<T>, state: StateOf<T>): Point | null;
export function pointOf(plant: AnyPlant, state: StateOf<ReactorType>): Point | null {
  if (plant.type !== 'pwr' || plant.startup === null || state.type !== 'pwr') return null;
  const reading = readStartup(plant, state);
  return reading === null || !reading.isSettled || reading.goal === null ? null : { rod: state.rod, goal: reading.goal, warmth: warmthOf(inspect(plant, state).reactivity) };
}
/** 源と釣り合う量の倍率から求めた、反応度の合計 */
const reactivityAt = ({ kinetics: { source, generationTime }, start }: Plant, { goal }: Point): number => -(source * generationTime) / (goal * start.power);
const isSameWarmth = (plant: Plant, now: Point, past: Point): boolean => Math.abs(now.warmth - past.warmth) < SAME_WARMTH * Math.abs(reactivityAt(plant, now) - reactivityAt(plant, past));
/** `past` を、見込みの 1 つ目の点に使えるか（AD-54） */
const isUsable = (plant: Plant, now: Point, past: Point): boolean => past.rod !== now.rod && Math.max(past.goal / now.goal, now.goal / past.goal) >= APART && isSameWarmth(plant, now, past);
/**
 * 見込みの 1 つ目の点を、それまでの記録の点 `pasts`（新しい順）から探す。`now` は、いまの記録の点。落ち着いていないか、使える点が無ければ null。
 * 解説は、履歴を持たないので、頼む側が探して渡す（`Told` の `past`）
 */
export function findPast<T extends ReactorType>(plant: PlantOf<T>, now: Point | null, pasts: Iterable<Point | null>): Point | null;
export function findPast(plant: AnyPlant, now: Point | null, pasts: Iterable<Point | null>): Point | null {
  if (plant.type !== 'pwr' || now === null) return null;
  for (const past of pasts) if (past !== null && isUsable(plant, now, past)) return past;
  return null;
}
/** 臨界の棒の位置の見込み。落ち着いているときだけ */
function guessTopics(plant: Plant, state: State, past: Point | null): readonly StartupTopic[] {
  const now = pointOf<'pwr'>(plant, state);
  if (now === null) return [];
  const start: Point = { rod: plant.start.rod, goal: 1, warmth: 0 };
  const first = past ?? start;
  if (!isUsable(plant, now, first)) return [{ kind: 'no-guess', why: pcm(now.warmth) !== 0 && !isSameWarmth(plant, now, start) ? 'warmth' : 'little' }];
  const rod = now.rod - ((first.rod - now.rod) * (1 / now.goal)) / (1 / first.goal - 1 / now.goal);
  return [{ kind: 'guess', points: [first, now], rod, isWarmed: written(state.water - plant.start.water) !== 0 }];
}

/** 倍率の、前と後と、途中の山か谷。両方あれば、前と後から遠いほう（割合で） */
function multiplesOf({ start }: Plant, { neutron }: State, digest: Digest | null): Multiples {
  const times = (level: number): number => level / start.power;
  const to = times(neutron);
  if (digest === null || digest.startup === null) return { from: null, to, move: 0, turn: null };
  const from = times(digest.first.neutron);
  const { high, low } = digest.startup;
  const [before, after, top, bottom] = [from, to, times(high.neutron), times(low.neutron)].map(writtenTimes) as [number, number, number, number];
  const [over, under] = [top / Math.max(before, after), Math.min(before, after) / bottom];
  const [kind, level] = over >= under ? (['peak', high] as const) : (['trough', low] as const);
  return { from, to, move: signOf(after - before), turn: Math.max(over, under) > 1 ? { kind, tick: level.tick, times: times(level.neutron) } : null };
}

/** 臨界に届いた、いちばん新しいできごと。区間の初めからそこまでに、反応度をいちばん増やしたものも調べる */
function reachedIn(plant: Plant, digest: Digest | null, happened: readonly Happened[], stage: StartupReadings['stage']): Reached | null {
  const [last = null] = happened.filter(({ what }) => what.kind === 'critical').slice(-1);
  if (last === null || digest === null) return null;
  const { what, state } = last;
  const { reactivity } = inspect(plant, state);
  const [rods, warmth] = [reactivity.rods - digest.first.reactivity.rods, warmthOf(reactivity) - warmthOf(digest.first.reactivity)];
  const cause = Math.max(pcm(rods), pcm(warmth)) <= 0 ? null : rods >= warmth ? 'rods' : 'water';
  const { total } = digest.last.reactivity;
  return { tick: what.tick, rod: state.rod, times: state.neutron / plant.start.power, cause, isBack: stage === 'below', fallen: stage === 'hot' && pcm(total) < 0 ? total : null };
}

const warmthFrom = ({ start }: Plant, { fuel, water, reactivity: { doppler, moderator } }: Pick<Glance, 'fuel' | 'water' | 'reactivity'>): Warmth => ({ fuel: fuel - start.fuel, water: water - start.water, doppler, moderator });
/** 区間の間の、反応度の動き（8.9 の表。上から順に見る） */
function shiftOf(plant: Plant, { power, turbine }: Readings, { first, last, all, startup }: Digest): Shift {
  const total = [first.reactivity.total, last.reactivity.total] as const;
  const rods = [first.reactivity.rods, last.reactivity.rods] as const;
  const warmth = [warmthOf(first.reactivity), warmthOf(last.reactivity)] as const;
  const isMoved = ([from, to]: readonly [number, number]): boolean => pcm(from) !== pcm(to);
  const isWandered = pcm(all.lowReactivity) !== pcm(all.highReactivity);
  const isLoaded = last.fuel + last.water < first.fuel + first.water && power < COLD * turbine;
  if (isMoved(rods)) return isMoved(warmth) ? { kind: 'both', rods, warmth, total, isLoaded } : { kind: 'rods', isOut: rods[1] > rods[0], total, warmth: warmth[1] };
  const [low, high] = startup?.rods ?? [last.rod, last.rod];
  const [out, back] = [Math.min(first.rod, last.rod) - low, high - Math.max(first.rod, last.rod)];
  if (isWandered && !isMoved(warmth) && Math.max(out, back) > 0) {
    const isOut = out >= back;
    return { kind: 'returned', isOut, rod: isOut ? low : high, farthest: isOut ? all.highReactivity : all.lowReactivity, total: total[1] };
  }
  const [before, now] = [warmthFrom(plant, first), warmthFrom(plant, last)];
  if (isMoved(warmth)) {
    const waysOf = (write: (kelvin: number) => number): readonly [-1 | 0 | 1, -1 | 0 | 1] => [signOf(write(now.fuel) - write(before.fuel)), signOf(write(now.water) - write(before.water))];
    const ways = waysOf(written);
    const isSlight = ways.every((way) => way === 0);
    return { kind: 'warmed', total, warmth: now, ways: isSlight ? waysOf((kelvin) => kelvin) : ways, isSlight, isLoaded };
  }
  if (isWandered) return { kind: 'wandered', low: all.lowReactivity, high: all.highReactivity, total: total[1] };
  return { kind: 'same', total: total[1], isCold: pcm(warmth[1]) === 0 && written(now.fuel) === 0 && written(now.water) === 0 };
}

function headingOf(plant: Plant, state: State, { times, goal, isSettled, unsettled, tenfold }: StartupReadings): Heading {
  const isMoving = state.rod !== state.controls.rod;
  const way = tenfold === null || tenfold === 'settled' ? null : tenfold === 'falling' ? 'down' : 'up';
  if (goal === null) return { kind: 'edge', isMoving, way };
  if (isMoving) return { kind: 'moving', goal };
  if (isSettled) return { kind: 'settled', goal };
  if (unsettled === 'passing') return { kind: 'passing', goal, way };
  if (unsettled === 'tripping') return { kind: 'tripping', goal };
  if (unsettled !== null) return { kind: 'heat', goal, isWarming: unsettled === 'warming', isFlat: isFlat(plant) };
  return { kind: 'away', goal, way, isToward: way === (goal > times ? 'up' : 'down') };
}

/** 熱が出始めるまでの、増えていた間の時間と倍率。10 倍に足りなければ null */
function averageOf({ tickSeconds }: Plant, digest: Digest | null): Extract<StartupTopic, { kind: 'growth' }>['average'] {
  const climb = digest?.startup?.climb ?? null;
  if (climb === null || climb.next !== 'hot') return null;
  const times = climb.to.neutron / climb.from.neutron;
  return times < DECADE ? null : { seconds: (climb.to.tick - climb.from.tick) * tickSeconds, times };
}

/** 熱が出た後の、温まった分 */
const warmthTopic = (plant: Plant, { fuel, water, reactivity }: Readings): StartupTopic => ({ kind: 'warmth', warmth: warmthFrom(plant, { fuel, water, reactivity }), rods: reactivity.rods, total: reactivity.total, isFlat: isFlat(plant) });

export const stoppedTopic = ({ reactivity: { total } }: Readings): StartupTopic => ({ kind: 'stopped', reactivity: total });

/** 解説の材料。スクラムの後には使わない */
export interface Material {
  readonly plant: Plant;
  readonly state: State;
  readonly readings: Readings;
  /** 前の記録が無ければ null */
  readonly digest: Digest | null;
  readonly happened: readonly Happened[];
  /** 見込みの 1 つ目の点。無ければ null */
  readonly past: Point | null;
}
/**
 * 区間か、いまの状態の話題（8.9 の表）。`power` は、熱が出ている間の、熱出力の動きか「落ち着いている」。`stores` は、熱のたまる所。
 * 「臨界に届いた」は、いつも、初めの話題の `reached` に入る
 */
export function startupTopics(material: Material, reading: StartupReadings, power: () => readonly Topic[], stores: readonly Topic[]): readonly Topic[] {
  const { plant, state, readings, digest, happened, past } = material;
  const { stage, tenfold } = reading;
  const multiples = multiplesOf(plant, state, digest);
  const reached = reachedIn(plant, digest, happened, stage);
  const shift = digest === null ? null : shiftOf(plant, readings, digest);
  if (stage === 'below') return [{ kind: 'neutrons', reached, multiples, shift: shift?.kind === 'same' ? null : shift, heading: headingOf(plant, state, reading) }, ...guessTopics(plant, state, past), ...stores];
  if (stage === 'rising') return [{ kind: 'growth', reached, multiples, pace: tenfold, average: null, shift }, ...stores];
  // 区間の中で、熱が出始めた。初めから出ていれば、書かない
  const isStarted = reached !== null || digest?.startup?.climb?.next === 'hot';
  return [...(isStarted ? [{ kind: 'growth', reached, multiples, pace: tenfold, average: averageOf(plant, digest), shift: null } as const] : []), ...power(), warmthTopic(plant, readings), ...stores];
}
