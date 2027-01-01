import { type Glance, type HistoryRecord, inspect, type Plant, readRodControl, type RodControlReadings, type State, stateAt } from '../src/engine/pwr-only';
import type { Addition, RodEnd, RodReactivity, RodRoute, Side, Topic } from '../src/explain';
import type { Story } from './pwr';

// 制御棒の自動の調整の解説（UI-31）を、すべての刻みの値と、別に比べる（設計書 9.9・9.12）。解説のコードは使わない。
// 棒が動いたことは、続いた 2 つの刻みの位置の差だけで決め、向きも、その符号で決める。差・食い違いの分・目標は、エンジンの読み出し（auto-steps.test.ts で調べてある）から採る。

const { format } = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false });
/** 書いた桁（0.1）の数字 */
const digit = (value: number): number => Number(format(value)) || 0;
const point = (rod: number): number => digit(rod * 100);
const pcm = (reactivity: number): number => digit(reactivity * 1e5);
const hundredth = (kelvins: number): number => Math.round(Math.abs(kelvins) * 100 + 1e-7) / 100;

/** 当てはまる、いちばん後ろの番号。無ければ −1 */
const lastIndex = <T>(all: readonly T[], fits: (one: T, i: number) => boolean): number => {
  let at = all.length - 1;
  while (at >= 0 && !fits(all[at] as T, at)) at -= 1;
  return at;
};

type Parts = Exclude<keyof Glance['reactivity'], 'total'>;
type Moved = Extract<Topic, { kind: 'rods-moved' }>;
type Limits = Extract<Topic, { kind: 'rods-limit' }>;
type Kinds = readonly Topic['kind'][];

/** 調べた区間の数。話題の、どの書き分けが出たか */
export type AutoCounts = Record<string, number>;
/** judge.ts と judge-slow.ts で、別に求めたこと */
export interface AutoFound {
  /** 先に書く話題。スクラムの次に、`棒の動き` が入ることがある */
  readonly urgent: Kinds;
  /** 熱出力の段落の数 */
  readonly powers: 1 | 2;
  /** 落ち着いている（5.9・6.9 の条件と、棒が動いていないこと） */
  readonly isCalm: boolean;
  /** キセノンの話題。計算しなければ空 */
  readonly xenon: Kinds;
  /** 打ち消し合い（6.9）が当てはまる */
  readonly isOffset: boolean;
  /** スクラムの後の話題 */
  readonly stopped: Kinds;
}

/** 自動の調整が棒を動かした、1 刻み */
interface Move {
  /** 刻みの初め */
  readonly at: Glance;
  readonly control: RodControlReadings;
  readonly side: Side;
  readonly amount: number;
  readonly cause: 'warmth' | 'mismatch';
}
const controlOf = ({ rodControl }: Glance): RodControlReadings => {
  if (rodControl === null) throw new Error('自動の調整を計算していない');
  return rodControl;
};
const signOf = (side: Side): 1 | -1 => (side === 'in' ? 1 : -1);
export function movesIn(glances: readonly Glance[]): readonly Move[] {
  return glances.slice(1).flatMap((now, i): readonly Move[] => {
    const at = glances[i]!;
    const [control, amount] = [controlOf(at), now.rod - at.rod];
    if (amount === 0 || !control.isAuto) return [];
    const side = amount > 0 ? 'in' : 'out';
    return [{ at, control, side, amount: Math.abs(amount), cause: control.error * signOf(side) >= control.lead * signOf(side) ? 'warmth' : 'mismatch' }];
  });
}
const sum = (moves: readonly Move[], side: Side, cause?: Move['cause']): number => moves.reduce((all, each) => all + (each.side === side && (cause === undefined || each.cause === cause) ? each.amount : 0), 0);
export const turnsIn = (moves: readonly Move[]): number => moves.filter(({ side }, i) => i > 0 && moves[i - 1]!.side !== side).length;

const changeOf = (glances: readonly Glance[], part: Parts | 'total'): number => glances.at(-1)!.reactivity[part] - glances[0]!.reactivity[part];
/** 手の操作か、予定の操作で棒を触ったか、スクラムした */
const isHandled = (records: readonly HistoryRecord[]): boolean =>
  records.some(({ cause, events }) => (cause.kind === 'control' && 'rod' in cause.change) || events.some((event) => event.kind === 'scram' || (event.kind === 'scheduled' && 'rod' in event.change)));

function routeIn(moves: readonly Move[], glances: readonly Glance[], isMixed: boolean): RodRoute {
  const turns = turnsIn(moves);
  if (isMixed) return { kind: 'amounts', in: sum(moves, 'in'), out: sum(moves, 'out'), turns };
  const rods = glances.map(({ rod }) => rod);
  const [from, to] = [rods[0]!, rods.at(-1)!];
  const [low, high] = [rods.reduce((a, b) => Math.min(a, b)), rods.reduce((a, b) => Math.max(a, b))];
  const start = moves[0]!.side;
  const turn = start === 'in' ? high : low;
  if (turns === 1 && ![point(from), point(to)].includes(point(turn))) return { kind: 'turned', side: start, from, turn, to };
  const ends = [point(from), point(to)].sort((a, b) => a - b);
  const range = turns === 0 || (point(low) === ends[0] && point(high) === ends[1]) ? null : ([low, high] as const);
  if (point(from) !== point(to)) return { kind: 'moved', side: moves.at(-1)!.side, from, to, turns, range };
  return turns === 0 ? { kind: 'slight', side: start, rod: to } : { kind: 'returned', rod: to, turns, range };
}
function whyIn(moves: readonly Move[]): Moved['why'] {
  const side: Side = sum(moves, 'in') >= sum(moves, 'out') ? 'in' : 'out';
  const [warmth, mismatch] = [sum(moves, side, 'warmth'), sum(moves, side, 'mismatch')];
  const causes = (warmth >= mismatch ? (['warmth', 'mismatch'] as const) : (['mismatch', 'warmth'] as const)).filter((cause) => sum(moves, side, cause) > 0 && sum(moves, side, cause) * 3 >= Math.max(warmth, mismatch));
  return {
    side,
    causes: causes.map((cause) => {
      const size = ({ control }: Move): number => Math.abs(cause === 'warmth' ? control.error : control.lead);
      const { at, control } = moves.filter((each) => each.side === side && each.cause === cause).reduce((a, b) => (size(b) > size(a) ? b : a));
      return { cause, at: { tick: at.tick, error: control.error, mismatch: control.mismatch, usual: control.usual } };
    }),
  };
}
/** 終わりのようす（9.9 の表の、上から順） */
function endIn(plant: Plant, state: State, glances: readonly Glance[], moves: readonly Move[], claim: Claim): RodEnd {
  if (state.scram !== null) return { kind: 'scrammed' };
  if (state.controls.rod !== null) return { kind: 'manual' };
  const last = glances.at(-1)!;
  const { total, way, stuck } = controlOf(last);
  const { start, stop } = plant.rodControl!;
  if (Math.abs(total) >= start && state.rod === (total > 0 ? 1 : 0)) return { kind: 'stuck', side: total > 0 ? 'in' : 'out' };
  if (stuck !== null) return { kind: 'stuck', side: stuck };
  if (way !== 0) {
    const side: Side = way > 0 ? 'in' : 'out';
    return { kind: moves.at(-1)!.at === glances.at(-2) && moves.at(-1)!.side === side ? 'moving' : 'starting', side };
  }
  claim(Math.abs(total) < start, '動かさないのに、合計が、動かし始める境に届いている');
  // 最後に、動かしたか、端で動かそうとした刻みの、次の刻みで止まった
  const tried = lastIndex(glances, (glance, i) => i < glances.length - 1 && controlOf(glance).isAuto && (glances[i + 1]!.rod !== glance.rod || controlOf(glance).stuck !== null));
  const halted = glances[tried + 1]!;
  if (halted.rod === 0 || halted.rod === 1) return { kind: 'limit', side: halted.rod === 0 ? 'out' : 'in' };
  const { isAuto, total: sumThen, way: wayThen } = controlOf(halted);
  if (!isAuto || wayThen !== 0) return { kind: 'cut' };
  claim(Math.abs(sumThen) < stop || sumThen * signOf(moves.at(-1)!.side) < 0, '止まる境を下回っていないのに、止まった');
  return { kind: 'below', total, isNear: hundredth(total) >= start };
}
function reactivityIn(glances: readonly Glance[], isMixed: boolean, claim: Claim): RodReactivity | null {
  const [rods, total] = [changeOf(glances, 'rods'), changeOf(glances, 'total')];
  if (pcm(rods) === 0) return null;
  const others = (['doppler', 'moderator', 'xenon', 'boron'] as const)
    .map((part) => ({ part, change: changeOf(glances, part) }))
    .filter(({ change }) => pcm(change) !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const [listed, rest] = [others.slice(0, 2), others.slice(2).reduce((all, { change }) => all + change, 0)];
  const largest = Math.max(Math.abs(rods), Math.abs(others[0]?.change ?? 0));
  const how = others.length === 0 ? (pcm(rods) === pcm(total) ? 'alone' : 'mostly') : Math.abs(total) * 10 < largest ? 'cancelled' : 'net';
  const first = others[0];
  const against = how === 'net' && (first?.part === 'xenon' || first?.part === 'boron') && Math.sign(first.change) !== Math.sign(rods) ? first.part : null;
  // 並べた数の和と、書いた合計の違いは、丸めの分まで
  const numbers = [rods, ...listed.map(({ change }) => change), ...(pcm(rest) === 0 ? [] : [rest])].map(pcm);
  claim(Math.abs(numbers.reduce((a, b) => a + b, 0) - pcm(total)) <= 0.2 + 1e-9, `並べた反応度の和が、書いた合計と違う（${numbers.join('、')} と ${pcm(total)}）`);
  return { how, rods, listed, rest: pcm(rest) === 0 ? null : rest, total, against, isMixed };
}
function limitsIn(plant: Plant, state: State, glances: readonly Glance[]): Limits | null {
  const last = glances.at(-1)!;
  const { error, total, lack: now } = controlOf(last);
  const isAuto = state.controls.rod === null && state.scram === null;
  const side: Side = total > 0 ? 'in' : 'out';
  const isStuck = isAuto && state.rod === (side === 'in' ? 1 : 0) && controlOf(last).stuck !== null;
  const most = glances.reduce((a, b) => (controlOf(b).lack > controlOf(a).lack ? b : a));
  const size = controlOf(most).lack;
  const parts = (['moderator', 'xenon', 'boron'] as const).filter((part) => pcm(last.reactivity[part]) !== 0).map((part) => ({ part, reactivity: last.reactivity[part] }));
  if (!isStuck && digit(size * 100) === 0) return null;
  return {
    kind: 'rods-limit',
    stuck: isStuck ? { side, error, water: inspect(plant, state).water, parts } : null,
    // 1 つの刻みしか見ていなければ、いまが最大かは分からない
    lack: digit(size * 100) === 0 ? null : { size, tick: most.tick, now, isNow: glances.length === 1 ? null : most.tick === state.tick },
  };
}
/** 動いていない区間の終わりの、動かないわけか、これから動かすこと */
function stillIn(plant: Plant, glances: readonly Glance[]): Topic {
  const { error, lead, total, way } = controlOf(glances.at(-1)!);
  const isReached = Math.abs(total) >= plant.rodControl!.start;
  const state = isReached ? 'reached' : way !== 0 ? 'going' : hundredth(total) >= plant.rodControl!.start ? 'near' : 'short';
  return { kind: 'rods-still', state, side: way > 0 ? 'in' : 'out', error, lead: hundredth(lead) === 0 ? null : lead, total };
}
/** 始めとの違いの、見どころ */
function lessonIn(plant: Plant, state: State): Extract<Topic, { kind: 'since' }>['lesson'] {
  const { start, slow } = plant;
  const { controls } = state;
  const share = digit((inspect(plant, state).power / plant.rated.power) * 100);
  const [isRodSame, isLoadSame, isPowerSame] = [point(state.rod) === point(start.rod), controls.load === start.load, share === digit(start.power * 100)];
  if (!controls.pump || controls.pumpSpeed !== 1) return null;
  if (slow !== null && state.slow!.boron !== slow.start.boron) return isRodSame && isLoadSame && isPowerSame ? 'boron' : null;
  if (isLoadSame) return isRodSame || !isPowerSame || controls.rod === null ? null : 'rods';
  if (isPowerSame || share !== digit(controls.load * 100)) return null;
  return isRodSame ? 'load' : controls.rod === null ? 'auto' : null;
}

type Claim = (isTrue: boolean, what: string) => void;
/** 数は 1e-12 まで、ほかは同じか。違えば、場所を返す */
function different(a: unknown, b: unknown, at = ''): string | null {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a)) ? null : `${at}: ${a} と ${b}`;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Object.is(a, b) ? null : `${at}: ${String(a)} と ${String(b)}`;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return keys.reduce<string | null>((found, key) => found ?? different((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${at}.${key}`), null);
}

/** 終わりの次の 1 刻みで、棒が動く向き。予定の操作が入る時刻なら null */
function nextWay(plant: Plant, state: State): number | null {
  if (plant.schedule[state.applied]?.tick === state.tick || inspect(plant, state).end !== null) return null;
  return Math.sign(stateAt(plant, state, state.tick + 1).rod - state.rod);
}

/** 区間の解説の、自動の調整にかかわる所と、話題の順を調べる */
export function judgeAuto(plant: Plant, records: readonly HistoryRecord[], { headline, topics, additions, others: rest }: Story, glances: readonly Glance[], found: AutoFound, claim: Claim, counts: AutoCounts): void {
  const { state } = records.at(-1)!;
  const count = (name: string): void => void (counts[name] = (counts[name] ?? 0) + 1);
  const isMixed = isHandled(records);
  const moves = movesIn(glances);
  const events = records.flatMap((record) => record.events);
  const limit = events.filter((event) => event.kind === 'rod-limit').at(-1) ?? null;
  const control = readRodControl(plant, state)!;

  // わけごとの量の和に、手で動かした分とスクラムの分を足すと、棒の動いた量と同じ。混ざるのは、区間の中で棒を触ったか、スクラムしたときだけ。わけは、動いた向きと同じ符号で、合計の半分以上
  const others = glances.slice(1).reduce((all, { rod }, i) => all + (controlOf(glances[i]!).isAuto ? 0 : rod - glances[i]!.rod), 0);
  claim(Math.abs(sum(moves, 'in') - sum(moves, 'out') + others - (glances.at(-1)!.rod - glances[0]!.rod)) < 1e-12, 'わけごとの量の和が、棒の動いた量と違う');
  claim(isMixed || moves.length === 0 || others === 0, '手で動かした分が混ざっているのに、分けていない');
  // 切っただけ、入れ直しただけなら、手動の刻みで動いていない（付録 B.26 の 5D-02）
  const isByHand = Math.abs(others) > 1e-9;
  for (const { side, cause, control: { error, lead, total } } of moves) claim((cause === 'warmth' ? error : lead) * signOf(side) >= Math.abs(total) / 2 - 1e-12, 'わけの向きか、大きさ');
  const next = state.scram === null ? nextWay(plant, state) : null;
  if (next !== null && state.controls.rod === null) claim(next === control.way, '次の刻みで動く向き');

  const moved = (): Moved | null => {
    if (moves.length === 0) return null;
    const why = whyIn(moves);
    const goals = [glances[0]!, glances.at(-1)!].map((glance) => controlOf(glance).goal) as [number, number];
    return {
      kind: 'rods-moved',
      route: routeIn(moves, glances, isMixed),
      why,
      goal: digit(goals[0] - 273.15) !== digit(goals[1] - 273.15) && why.causes.some(({ cause }) => cause === 'warmth') ? goals : null,
      limit,
      end: endIn(plant, state, glances, moves, claim),
      reactivity: state.scram === null ? reactivityIn(glances, isByHand, claim) : null,
    };
  };
  const [move, limits] = [moved(), limitsIn(plant, state, glances)];
  const { power, fuel, water, fuelToWater, waterToSteam, turbine, dump } = inspect(plant, state);
  const isSince = ([[plant.start.power * 100, (power / plant.rated.power) * 100], [plant.start.fuel - 273.15, fuel - 273.15], [plant.start.water - 273.15, water - 273.15]] as const).some(([a, b]) => digit(a) !== digit(b));
  const since: Kinds = isSince ? ['since'] : [];
  const unsettled: Kinds = [power - fuelToWater, fuelToWater - waterToSteam, waterToSteam - turbine - dump].some((heat) => Math.abs(heat) >= 0.5e6) ? ['unsettled'] : [];
  const course: Kinds = found.powers === 2 ? ['power', 'power'] : ['power'];
  const isManual = state.controls.rod !== null;
  const first: Kinds = limits === null ? [] : ['rods-limit'];
  const usual = (): Kinds => {
    if (state.scram !== null) return found.stopped;
    if (move !== null) return ['rods-moved', ...first, ...course, ...found.xenon, ...unsettled];
    const why: Kinds = isManual || (limits !== null && limits.stuck !== null) ? [] : ['rods-still'];
    if (isManual && found.isOffset) return [...first, 'offset', ...found.xenon, ...since];
    if (isManual && !found.isCalm) return [...first, ...course, ...unsettled, ...found.xenon];
    if (found.isOffset) return [...first, 'offset', ...why, ...found.xenon, ...since];
    return found.isCalm ? [...first, 'calm', ...since, ...why, ...found.xenon] : [...first, ...course, ...why, ...found.xenon, ...unsettled];
  };
  const at = found.urgent.indexOf('scram') + 1;
  const all = [...(move !== null && at > 0 ? [...found.urgent.slice(0, at), 'rods-moved' as const, ...found.urgent.slice(at)] : found.urgent), ...usual()];
  const wanted = all.slice(0, 3);
  const kinds = topics.map(({ kind }) => kind);
  claim(kinds.join() === wanted.join(), `話題の順（${wanted.join()} のはず）`);

  for (const topic of topics) {
    const want = topic.kind === 'rods-moved' ? move : topic.kind === 'rods-limit' ? limits : topic.kind === 'rods-still' ? stillIn(plant, glances) : topic.kind === 'since' ? { ...topic, lesson: lessonIn(plant, state) } : topic;
    const gap = different(topic, want);
    claim(gap === null, `${topic.kind} の中身（${gap}）`);
    // 「動かさない」と書いた区間では、1 刻みも動いていない
    if (topic.kind === 'rods-still' || topic.kind === 'calm') claim(isMixed || glances.every(({ rod }) => rod === glances[0]!.rod), '棒が動いたのに、動いていないと書いた');
    if (topic.kind === 'calm') claim(control.way === 0, '棒が動いているのに、落ち着いていると書いた');
  }
  for (const cause of move?.why.causes ?? []) {
    const way = signOf(move!.why.side);
    // 書いた桁に丸めても、2 つの値の大小か、差の符号が、動かした向きと合う
    claim(cause.cause === 'warmth' ? digit(cause.at.error) * way > 0 : (digit(cause.at.mismatch * 100) - digit(cause.at.usual * 100)) * way >= 0.7, 'わけに添えた値の大小');
  }

  // 棒の分の数は、「棒の動き」と、区間の全体を書いた熱出力の段落とで同じ（付録 B.26 の 5D-04）
  for (const topic of topics) {
    if (topic.kind !== 'power' || topic.extreme !== null || !('mover' in topic.leg) || topic.leg.mover?.part !== 'rods' || !move?.reactivity) continue;
    const { how, rods, total } = move.reactivity;
    claim(pcm(topic.leg.mover.change) === pcm(how === 'alone' ? total : rods), '棒の分の数が、2 つの段落で違う');
    count('棒の分を、2 つの段落に書いた');
  }

  // 段落の終わりに添える文
  const added: Addition[] = [];
  const isMoving = state.load !== state.controls.load && state.scram === null;
  const place = topics.findIndex((topic) => topic.kind === 'changed' && topic.changes.some(({ what }) => 'change' in what && 'load' in what.change));
  const at2 = place >= 0 ? place : kinds.lastIndexOf('power');
  if (isMoving && at2 >= 0) added.push({ at: at2, kind: 'load', goal: state.controls.load, load: state.load, seconds: Math.abs(state.controls.load - state.load) / plant.secondary.loadRate });
  if (limits !== null && limits.lack !== null && !kinds.includes('rods-limit') && state.scram === null) added.push({ at: 2, kind: 'lack', size: limits.lack.size, now: limits.lack.now });
  const gap = different(additions, added);
  claim(gap === null, `添える文（${gap}）`);
  // 足りない区間では、どこかに、必ず書く
  if (limits !== null && limits.lack !== null && state.scram === null) claim(kinds.includes('rods-limit') || additions.some(({ kind }) => kind === 'lack'), '足りないのに、書いていない');

  // 端に着いたことは、見出しと、段落か「できごと」の行に出る
  const arrivals = events.filter(({ kind }) => kind === 'rod-limit');
  if (arrivals.length > 1 && kinds.includes('rods-moved')) count('端に 2 度着いた');
  const isMajor = events.some(({ kind }) => ['range-end', 'scram', 'relief-open', 'rods-out'].includes(kind));
  claim((headline.kind === 'section' && headline.major?.kind === 'rod-limit') === (arrivals.length > 0 && !isMajor), '見出しの「端に着いた」');
  const listed = rest.filter(({ what }) => what.kind === 'rod-limit').map(({ what }) => what);
  claim(arrivals.filter((event) => !(kinds.includes('rods-moved') && event === limit)).slice(-3).every((event) => listed.includes(event as never)) || rest.length >= 3, '書かなかった「端に着いた」が、できごとの行に無い');
  claim(!kinds.includes('rods-moved') || limit === null || !listed.includes(limit as never), '段落に書いた「端に着いた」を、できごとの行にも書いた');

  for (const topic of topics) {
    count(topic.kind);
    if (topic.kind === 'rods-moved') {
      count(`位置 ${topic.route.kind}`);
      count(`終わり ${topic.end.kind}${topic.end.kind === 'below' && topic.end.isNear ? '（すぐ手前）' : ''}`);
      if (isMixed && state.scram === null) count(isByHand ? '手で動かした分が混ざる' : '入り切りだけ');
      if (topic.reactivity !== null) count(`反応度 ${topic.reactivity.how}${topic.reactivity.against === null ? '' : `（${topic.reactivity.against}）`}`);
      count(`わけ ${topic.why.side} ${topic.why.causes.map(({ cause }) => cause).join('・')}`);
      if (topic.limit !== null && topic.end.kind !== 'stuck' && topic.end.kind !== 'limit') count('端に着いて、離れた');
    }
    if (topic.kind === 'rods-limit') count(`端 ${topic.stuck?.side ?? '無し'}・足りない ${topic.lack === null ? '無し' : topic.lack.isNow ? 'いまが最大' : digit(topic.lack.now * 100) === 0 ? '済んだ' : 'いまも'}`);
    if (topic.kind === 'rods-still') count(`動かない ${topic.state}`);
    if (topic.kind === 'since') count(`始めとの違い ${topic.lesson}`);
  }
  for (const { kind } of additions) count(`添える ${kind}`);
  if (isManual) count('手動');
}

/** 操作だけの記録の解説（9.9）。棒を触ったときに書くことを、いまの値から別に求める（付録 B.26 の 5D-01） */
export function judgeHand(plant: Plant, before: State, { cause, state }: HistoryRecord, { topics, additions }: Story, glance: Glance, claim: Claim, counts: AutoCounts): void {
  const { controls: { rod }, scram } = state;
  const isTouched = cause.kind === 'control' && 'rod' in cause.change;
  const { total, way } = controlOf(glance);
  const isAtEnd = Math.abs(total) >= plant.rodControl!.start && state.rod === (total > 0 ? 1 : 0);
  const want = ((): Topic | null => {
    if (!isTouched || scram !== null) return null;
    if (rod !== null) return rod === state.rod && before.controls.rod === null ? { kind: 'rods-held', rod } : null;
    const limits = limitsIn(plant, state, [glance]);
    claim(!isAtEnd || (limits !== null && limits.stuck !== null && way === 0), '端にいて、境に届いているのに、読み出しが「動けない」になっていない');
    return limits !== null && limits.stuck !== null ? limits : stillIn(plant, [glance]);
  })();
  const told = topics.filter(({ kind }) => kind.startsWith('rods-'));
  const gap = different(told, want === null ? [] : [want]);
  claim(gap === null, `操作だけの記録に書いた、棒のこと（${gap}）`);
  claim(want === null || topics[1] === told[0], '操作のすぐ次に書いていない');
  const pending = topics.flatMap((topic) => (topic.kind === 'pending' ? topic.what : []));
  claim(pending.includes('rods') === ((isTouched && want === null) || (cause.kind === 'control' && 'scram' in cause.change)) || topics.length === 3, '棒の位置が、まだ変わっていないこと');
  const isMoving = state.load !== state.controls.load && scram === null && cause.kind === 'control' && 'load' in cause.change;
  claim(additions.length === (isMoving ? 1 : 0), '操作だけの記録に添える文');
  if (want?.kind === 'rods-limit') counts[`操作だけ 端 ${want.stuck!.side}`] = (counts[`操作だけ 端 ${want.stuck!.side}`] ?? 0) + 1;
  else if (want !== null) counts[`操作だけ ${want.kind === 'rods-still' ? want.state : want.kind}`] = (counts[`操作だけ ${want.kind === 'rods-still' ? want.state : want.kind}`] ?? 0) + 1;
}
