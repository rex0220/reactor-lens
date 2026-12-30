import { expect } from 'vitest';
import { type Glance, type HistoryRecord, inspect, type Plant, readStartup, type State } from '../src/engine/pwr-only';
import type { Point, Shift, StartupTopic, Topic } from '../src/explain';
import type { Story } from './pwr';

// 起動の解説（UI-27）を、すべての刻みの値と、別に比べる（設計書 8.9・8.12）。解説のコードは使わない。
// 源と釣り合う量・落ち着いたか・10 倍までの時間は、エンジンの読み出し（startup-read.test.ts で調べてある）から採る。

/** 小数 1 桁の数と、書いた割合（%）と、倍率。丸めが、画面の字と同じことは、climb.test.ts で調べる */
const digit = (value: number): number => Number(value.toFixed(1)) || 0;
export function smallDigit(percent: number): number {
  const near = Number(percent.toPrecision(2));
  return near < 1 ? near : digit(percent);
}
const timesDigit = (times: number): number => Number(times.toPrecision(3));
const pcm = (reactivity: number): number => digit(reactivity * 1e5);

type Stage = 'below' | 'rising' | 'hot';
const stageIn = ({ neutron, reactivity }: Glance): Stage => (neutron >= 1e-4 ? 'hot' : reactivity.total < 0 ? 'below' : 'rising');
const warmthIn = ({ reactivity: { doppler, moderator } }: Pick<Glance, 'reactivity'>): number => doppler + moderator;

/** 当てはまる、いちばん後ろの番号。無ければ −1 */
const lastIndex = <T>(all: readonly T[], fits: (one: T) => boolean): number => all.reduce((found, one, i) => (fits(one) ? i : found), -1);

/** 調べた区間の数。話題の、どの書き分けが出たか */
export type StartupCounts = Record<string, number>;
export interface Checked {
  readonly plant: Plant;
  readonly records: readonly HistoryRecord[];
  readonly glances: readonly Glance[];
  /** いまの記録より前の、履歴の状態。新しい順 */
  readonly history: () => Iterable<State>;
  /** 落ち着いている（5.9 の条件） */
  readonly isSettled: boolean;
  /** 熱出力の話題の数。途中に山か谷があれば 2 */
  readonly powers: 1 | 2;
}

function shiftIn(plant: Plant, state: State, glances: readonly Glance[]): Shift {
  const [a, b] = [glances[0]!, glances.at(-1)!];
  const { power, turbine } = inspect(plant, state);
  const totals = glances.map(({ reactivity }) => reactivity.total);
  const rods = glances.map(({ rod }) => rod);
  const spread = (values: readonly number[]): [number, number] => values.reduce<[number, number]>(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);
  const [[lowest, highest], [deepest, shallowest]] = [spread(totals), spread(rods)] as const;
  const total = [a.reactivity.total, b.reactivity.total] as const;
  const isRodPart = pcm(a.reactivity.rods) !== pcm(b.reactivity.rods);
  const isWarmPart = pcm(warmthIn(a)) !== pcm(warmthIn(b));
  const isCooler = b.fuel + b.water < a.fuel + a.water;
  const isLoaded = isCooler && power < turbine / 10;
  const gap = ({ fuel, water }: Glance): [number, number] => [fuel - plant.start.fuel, water - plant.start.water];
  if (isRodPart && isWarmPart) return { kind: 'both', rods: [a.reactivity.rods, b.reactivity.rods], warmth: [warmthIn(a), warmthIn(b)], total, isLoaded };
  if (isRodPart) return { kind: 'rods', isOut: b.rod < a.rod, total, warmth: warmthIn(b) };
  if (isWarmPart) {
    const [before, after] = [gap(a), gap(b)];
    const ways = after.map((each, i) => Math.sign(digit(each) - digit(before[i]!))) as [-1 | 0 | 1, -1 | 0 | 1];
    // 書いた桁で動いていなければ、燃料と水のそれぞれの、丸める前の向き（4D-01）
    const isSlight = ways[0] === 0 && ways[1] === 0;
    const raw = [Math.sign(b.fuel - a.fuel), Math.sign(b.water - a.water)] as [-1 | 0 | 1, -1 | 0 | 1];
    return { kind: 'warmed', total, warmth: { fuel: after[0], water: after[1], doppler: b.reactivity.doppler, moderator: b.reactivity.moderator }, ways: isSlight ? raw : ways, isSlight, isLoaded };
  }
  if (pcm(lowest) !== pcm(highest)) {
    const [out, back] = [Math.min(a.rod, b.rod) - deepest, shallowest - Math.max(a.rod, b.rod)];
    if (out <= 0 && back <= 0) return { kind: 'wandered', low: lowest, high: highest, total: total[1] };
    return out >= back ? { kind: 'returned', isOut: true, rod: deepest, farthest: highest, total: total[1] } : { kind: 'returned', isOut: false, rod: shallowest, farthest: lowest, total: total[1] };
  }
  return { kind: 'same', total: total[1], isCold: pcm(warmthIn(b)) === 0 && gap(b).every((each) => digit(each) === 0) };
}

type Spot = Point & { readonly total: number };
/** 状態ごとの、落ち着いた点。履歴を何度もたどるので、控えておく */
const spots = new WeakMap<State, Spot | null>();
/** 臨界の棒の位置の見込み。落ち着いていなければ、無い */
function guessIn(plant: Plant, state: State, history: () => Iterable<State>): StartupTopic | null {
  const read = (at: State): Spot | null => {
    let spot = spots.get(at);
    if (spot !== undefined) return spot;
    const { isSettled, goal } = readStartup(plant, at)!;
    const { reactivity } = inspect(plant, at);
    spots.set(at, (spot = isSettled ? { rod: at.rod, goal: goal!, warmth: warmthIn({ reactivity }), total: reactivity.total } : null));
    return spot;
  };
  const now = read(state);
  if (now === null) return null;
  const start = { rod: 1, goal: 1, warmth: 0, total: -(plant.kinetics.source * plant.kinetics.generationTime) / plant.start.power };
  const isLike = (point: Spot): boolean => Math.abs(point.warmth - now.warmth) < Math.abs(point.total - now.total) / 100;
  const isFit = (point: Spot): boolean => point.rod !== now.rod && (point.goal >= 1.1 * now.goal || now.goal >= 1.1 * point.goal) && isLike(point);
  let used: Spot | null = null;
  for (const at of history()) {
    const point = read(at);
    if (point === null || !isFit(point)) continue;
    used = point;
    break;
  }
  if (used === null && isFit(start)) used = start;
  if (used === null) return { kind: 'no-guess', why: pcm(now.warmth) !== 0 && !isLike(start) ? 'warmth' : 'little' };
  // 逆数を、棒の位置に対して直線で結び、0 になる所
  const slope = (1 / now.goal - 1 / used.goal) / (now.rod - used.rod);
  const plain = ({ rod, goal, warmth }: Point): Point => ({ rod, goal: expect.closeTo(goal, 9) as number, warmth });
  return { kind: 'guess', points: [plain(used), plain(now)], rod: expect.closeTo(used.rod - 1 / used.goal / slope, 7) as number, isWarmed: digit(state.water - plant.start.water) !== 0 };
}

/** 書くはずの話題のうち、起動だけのもの。ほかは、種類だけ */
function expectedIn({ plant, records, glances, history, isSettled, powers }: Checked): readonly (StartupTopic | { readonly kind: Topic['kind'] })[] {
  const { state } = records.at(-1)!;
  const [first, last] = [glances[0]!, glances.at(-1)!];
  const readings = inspect(plant, state);
  const { stage, goal, times, isSettled: isStill, tenfold } = readStartup(plant, state)!;
  const storesOf = { fuel: readings.power - readings.fuelToWater, water: readings.fuelToWater - readings.waterToSteam, steamSide: readings.waterToSteam - readings.turbine - readings.dump };
  const isRestless = Object.values(storesOf).some((rate) => Math.abs(rate) >= 0.5e6);
  const unsettled = isRestless ? [{ kind: 'unsettled' } as const] : [];
  const level = ({ neutron }: Glance): number => neutron / plant.start.power;

  // 倍率の、前と後と、途中の山か谷
  const levels = glances.map(level);
  const top = levels.reduce((best, value, i) => (value > levels[best]! ? i : best), 0);
  const bottom = levels.reduce((best, value, i) => (value < levels[best]! ? i : best), 0);
  const [a, b, high, low] = [level(first), level(last), levels[top]!, levels[bottom]!].map(timesDigit) as [number, number, number, number];
  const [over, under] = [high / Math.max(a, b), Math.min(a, b) / low];
  const at = over >= under ? top : bottom;
  const multiples = { from: level(first), to: level(last), move: Math.sign(b - a) as -1 | 0 | 1, turn: over <= 1 && under <= 1 ? null : { kind: over >= under ? ('peak' as const) : ('trough' as const), tick: glances[at]!.tick, times: levels[at]! } };

  // 臨界に届いた、いちばん新しい記録
  const crossed = records[lastIndex(records, ({ events }) => events.some(({ kind }) => kind === 'critical'))];
  const reachedAt = crossed && glances.find(({ tick }) => tick === crossed.state.tick)!;
  const raised = reachedAt && { rods: reachedAt.reactivity.rods - first.reactivity.rods, water: warmthIn(reachedAt) - warmthIn(first) };
  const reached =
    crossed === undefined || reachedAt === undefined || raised === undefined
      ? null
      : {
          tick: crossed.events.filter(({ kind }) => kind === 'critical').at(-1)!.tick,
          rod: reachedAt.rod,
          times: level(reachedAt),
          cause: pcm(raised.rods) <= 0 && pcm(raised.water) <= 0 ? null : raised.rods >= raised.water ? ('rods' as const) : ('water' as const),
          isBack: stage === 'below',
          // 熱が出ていても、反応度が負なら、源と釣り合う量はある（4D-02）
          fallen: stage === 'hot' && pcm(last.reactivity.total) < 0 ? last.reactivity.total : null,
        };
  const shift = shiftIn(plant, state, glances);

  if (stage === 'below') {
    const way = tenfold === 'falling' ? 'down' : tenfold === null || tenfold === 'settled' ? null : 'up';
    const isMoving = state.rod !== state.controls.rod;
    const isNear = goal !== null && Math.abs(times / goal - 1) < 0.01;
    const headings = (): Extract<StartupTopic, { kind: 'neutrons' }>['heading'] => {
      if (goal === null) return { kind: 'edge', isMoving, way };
      if (isMoving) return { kind: 'moving', goal };
      if (isStill) return { kind: 'settled', goal };
      if (!isNear) return { kind: 'away', goal, way, isToward: way !== null && (way === 'up') === goal > times };
      // わけは、この先の計算で決まる。本当の動きとは、checks/startup-settled.ts で比べる（P94・P95）
      const { unsettled: why } = readStartup(plant, state)!;
      if (why === 'warming' || why === 'cooling') return { kind: 'heat', goal, isWarming: why === 'warming', isFlat: plant.reactivity.doppler === 0 && plant.reactivity.moderator === 0 };
      return why === 'tripping' ? { kind: 'tripping', goal } : { kind: 'passing', goal, way };
    };
    const guess = guessIn(plant, state, history);
    return [{ kind: 'neutrons', reached, multiples, shift: shift.kind === 'same' ? null : shift, heading: headings() }, ...(guess === null ? [] : [guess]), ...unsettled];
  }
  if (stage === 'rising') return [{ kind: 'growth', reached, multiples, pace: tenfold, average: null, shift }, ...unsettled];
  // 熱が出ている。いちばん新しい `rising` の間が、熱が出始めて終わったか
  const stages = glances.map(stageIn);
  const end = stages.lastIndexOf('rising');
  const begin = end < 0 ? -1 : lastIndex(stages.slice(0, end), (each) => each !== 'rising') + 1;
  const isStarted = end >= 0 && stages[end + 1] === 'hot';
  const grown = isStarted ? glances[end + 1]!.neutron / glances[begin]!.neutron : 0;
  const average = grown >= 10 ? { seconds: (glances[end + 1]!.tick - glances[begin]!.tick) * plant.tickSeconds, times: grown } : null;
  return [
    ...(isStarted || reached !== null ? [{ kind: 'growth', reached, multiples, pace: tenfold, average, shift: null } as const] : []),
    ...(isSettled ? [{ kind: 'calm' } as const] : powers === 2 ? [{ kind: 'power' } as const, { kind: 'power' } as const] : [{ kind: 'power' } as const]),
    {
      kind: 'warmth',
      warmth: { fuel: last.fuel - plant.start.fuel, water: last.water - plant.start.water, doppler: last.reactivity.doppler, moderator: last.reactivity.moderator },
      rods: last.reactivity.rods,
      total: last.reactivity.total,
      isFlat: plant.reactivity.doppler === 0 && plant.reactivity.moderator === 0,
    },
    ...unsettled,
  ];
}

/** 起動の区間の解説を調べる。合わなければ例外。`urgent` は、先に書く話題（進めない、スクラム、逃がし弁、操作） */
export function judgeStartup(checked: Checked, { topics, headline, others, omitted }: Story, urgent: readonly Topic['kind'][], sum: StartupCounts): void {
  const { records } = checked;
  const { state } = records.at(-1)!;
  const events = records.flatMap((record) => record.events);
  const criticals = events.filter(({ kind }) => kind === 'critical');
  const usual = state.scram === null ? expectedIn(checked) : [{ kind: 'heat' } as const, { kind: 'cooling' } as const];
  // 「臨界に届いた」が入った話題は、操作より先
  const isLead = (topic: (typeof usual)[number]): boolean => 'reached' in topic && topic.reached !== null;
  const wanted = [...urgent.filter((kind) => kind !== 'changed').map((kind) => ({ kind })), ...usual.filter(isLead), ...urgent.filter((kind) => kind === 'changed').map((kind) => ({ kind })), ...usual.filter((topic) => !isLead(topic))].slice(0, 3);
  expect(topics.map(({ kind }) => kind)).toEqual(wanted.map(({ kind }) => kind));
  for (const [i, want] of wanted.entries()) if (Object.keys(want).length > 1) expect(topics[i]).toEqual(want);
  for (const topic of topics) {
    if (topic.kind !== 'heat') continue;
    const { power, decayPower } = inspect(checked.plant, state);
    // 核分裂の熱は、いまの熱出力の 0.1% 以上なら書く
    expect([topic.power, topic.share, topic.fission, topic.decay]).toEqual([power, power / checked.plant.rated.power, power - decayPower >= power / 1000 ? power - decayPower : null, checked.plant.kinetics.decayGroups.length === 0 ? null : decayPower]);
  }
  // 書かなかったできごとは、下の行に残る。見出しには、いちばん大きいもの
  const isTold = topics.some((topic) => 'reached' in topic && topic.reached !== null);
  const listed = others.flatMap(({ what }) => (what.kind === 'critical' ? [what.tick] : []));
  // 並べきれなければ、古いものから「その前に n 件」に入る
  const untold = criticals.map(({ tick }) => tick).slice(0, isTold ? -1 : undefined);
  expect(listed).toEqual(omitted === 0 ? untold : untold.filter((tick) => tick >= others[0]!.what.tick));
  const isMajor = events.some(({ kind }) => ['range-end', 'scram', 'relief-open'].includes(kind));
  expect(headline.kind === 'section' && headline.major?.kind === 'critical').toBe(criticals.length > 0 && !isMajor);

  const count = (name: string): void => void (sum[name] = (sum[name] ?? 0) + 1);
  for (const topic of topics) {
    count(topic.kind);
    if (topic.kind === 'neutrons') count(`向かう先 ${topic.heading.kind}${'isToward' in topic.heading && !topic.heading.isToward ? '（逆）' : ''}`);
    if (topic.kind === 'neutrons' || topic.kind === 'growth') {
      if (topic.shift !== null) count(`反応度 ${topic.shift.kind}`);
      if (topic.shift !== null && 'isLoaded' in topic.shift && topic.shift.isLoaded) count('負荷の分だけ冷える');
      if (topic.multiples.turn !== null) count(`途中の ${topic.multiples.turn.kind}`);
      if (topic.reached !== null) count(`臨界に届いた ${topic.reached.cause}${topic.reached.isBack ? '（戻った）' : topic.reached.fallen === null ? '' : '（熱が出て、負）'}`);
      if (topic.shift?.kind === 'warmed' && topic.shift.isSlight) count(`わずかに ${topic.shift.ways.join()}`);
    }
    if (topic.kind === 'growth') count(topic.average === null ? `増え方 ${typeof topic.pace === 'number' ? '時間' : topic.pace}` : '増え方 平均');
    if (topic.kind === 'guess' && topic.rod < 0) count('見込み 届かない');
    if (topic.kind === 'no-guess') count(`見込み ${topic.why}`);
  }
}
