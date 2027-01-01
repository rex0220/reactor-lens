import { readRodControl, type RodControlReadings } from '../engine';
import type { Plant, Readings, State } from '../engine/pwr-only';
import { type Digest as AnyDigest, written } from './digest';
import type { Happened as AnyHappened } from './happenings';
import { type Part, PARTS } from './leg';
import { type RodDigest, sideOf } from './rods';
import type { Addition, RodEnd, RodReactivity, RodRoute, Side, Topic } from './topics';

// 制御棒の自動の調整の話題（docs/architecture.md 9.9）。計算しない原子炉では、どれも空を返す。

type Digest = AnyDigest<'pwr'>;
type Happened = AnyHappened<'pwr'>;

/** 少ないほうのわけも書く大きさ。多いほうの、この割合（9.9） */
const NOTABLE_CAUSE = 1 / 3;
/** 反応度の合計が、いちばん大きい内訳の、この割合より小さければ、「打ち消し合った」と書く */
const CANCELLED = 1 / 10;
/** 棒のほかに並べる、反応度の内訳の数 */
const LISTED = 2;
const ZERO_CELSIUS = 273.15;
const point = (rod: number): number => written(rod * 100);
const pcm = (reactivity: number): number => written(reactivity * 1e5);
/** 合計の大きさが、動かし始める境に届いていないのに、書いた桁（0.01 ℃）では同じか */
const isNear = ({ rodControl }: Plant, total: number): boolean => rodControl !== null && Math.abs(total) < rodControl.start && written(Math.abs(total), 2) >= written(rodControl.start, 2);

/** 途中で、入り切り、手の操作、スクラムがあったか。あれば、前と後の位置ではなく、量で書く */
const isHandled = (happened: readonly Happened[]): boolean => happened.some(({ what }) => what.kind === 'scram' || ('change' in what && what.change.rod !== undefined));

/** 自動の調整が、ある向きに動かした量 */
const amountOf = ({ pushes }: RodDigest, side: Side): number => pushes[side].warmth.amount + pushes[side].mismatch.amount;
/** これより小さい位置の差は、足し算の丸めとみなす */
const ROUNDING = 1e-9;
/** 手で動かした分が、前と後の位置の差に残っているか。入り切りをしただけなら、残らない（5D-02） */
const isMovedByHand = ({ first, last }: Digest, rods: RodDigest): boolean => Math.abs(last.rod - first.rod - (amountOf(rods, 'in') - amountOf(rods, 'out'))) > ROUNDING;

/** 棒の位置の書き方（9.9 の表）。上から順に見て、初めに当てはまったもの */
function routeOf({ first, last }: Digest, rods: RodDigest, isBroken: boolean): RodRoute {
  const { turns, ways, range: [low, high] } = rods;
  if (isBroken) return { kind: 'amounts', in: amountOf(rods, 'in'), out: amountOf(rods, 'out'), turns };
  const [from, to] = [first.rod, last.rod];
  const [a, b] = [point(from), point(to)];
  if (ways !== null && turns === 1) {
    const turn = ways[0] === 'in' ? high : low;
    if (point(turn) !== a && point(turn) !== b) return { kind: 'turned', side: ways[0], from, turn, to };
  }
  const range = turns > 0 && (point(low) !== Math.min(a, b) || point(high) !== Math.max(a, b)) ? ([low, high] as const) : null;
  const side = ways === null ? 'in' : ways[1];
  if (a !== b) return { kind: 'moved', side, from, to, turns, range };
  return turns === 0 ? { kind: 'slight', side, rod: to } : { kind: 'returned', rod: to, turns, range };
}
/** わけ。多かった向きの、量の多いほう。少ないほうが 3 分の 1 以上なら、両方（AD-60） */
function whyOf(rods: RodDigest): Extract<Topic, { kind: 'rods-moved' }>['why'] {
  const { pushes } = rods;
  const side: Side = amountOf(rods, 'in') >= amountOf(rods, 'out') ? 'in' : 'out';
  const all = (['warmth', 'mismatch'] as const).map((cause) => ({ cause, ...pushes[side][cause] })).sort((a, b) => b.amount - a.amount);
  const largest = all[0]?.amount ?? 0;
  return { side, causes: all.flatMap(({ cause, amount, best }) => (best === null || amount < largest * NOTABLE_CAUSE ? [] : [{ cause, at: { tick: best.tick, error: best.error, mismatch: best.mismatch, usual: best.usual } }])) };
}
/** 終わりのようす（9.9 の表）。上から順に見て、初めに当てはまったもの */
function endOf(plant: Plant, { scram }: State, { isAuto, stuck, way, total }: RodControlReadings, { isMoving, ways, stopped }: RodDigest): RodEnd {
  if (scram !== null) return { kind: 'scrammed' };
  if (!isAuto) return { kind: 'manual' };
  if (stuck !== null) return { kind: 'stuck', side: stuck };
  if (way !== 0) return { kind: isMoving && ways?.[1] === sideOf(way) ? 'moving' : 'starting', side: sideOf(way) };
  if (stopped === null) return { kind: 'cut' };
  return stopped === 'below' ? { kind: 'below', total, isNear: isNear(plant, total) } : { kind: 'limit', side: stopped };
}
/** 反応度の書き方。棒の分を先に、ほかを大きい順に 2 つまで。棒の分が、書いた桁で 0 なら書かない（P113） */
function reactivityOf({ first, last }: Digest, isMixed: boolean): RodReactivity | null {
  const changeOf = (part: Part): number => last.reactivity[part] - first.reactivity[part];
  const rods = changeOf('rods');
  if (pcm(rods) === 0) return null;
  const all = PARTS.filter((part) => part !== 'rods').map((part) => ({ part, change: changeOf(part) }));
  const others = all.filter(({ change }) => pcm(change) !== 0).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const [listed, left] = [others.slice(0, LISTED), others.slice(LISTED)];
  const rest = left.reduce((sum, { change }) => sum + change, 0);
  const total = last.reactivity.total - first.reactivity.total;
  const [main] = others;
  const isCancelled = Math.abs(total) < Math.max(Math.abs(rods), Math.abs(main?.change ?? 0)) * CANCELLED;
  // 書いた桁に出ない分が集まって、棒の分と合計の数が違うことがある。すぐ後の段落の、棒の分と食い違わないように書く（P120）
  const how = main === undefined ? (pcm(total) === pcm(rods) ? 'alone' : 'mostly') : isCancelled ? 'cancelled' : 'net';
  const against = how === 'net' && main !== undefined && (main.part === 'xenon' || main.part === 'boron') && main.change * rods < 0 ? main.part : null;
  return { how, rods, listed, rest: pcm(rest) === 0 ? null : rest, total, against, isMixed };
}

/** 自動の調整が棒を動かしたこと。1 刻みも動かしていなければ、書かない（AD-62） */
export function movedTopics(plant: Plant, state: State, digest: Digest | null, happened: readonly Happened[]): readonly Topic[] {
  const control = readRodControl(plant, state);
  if (control === null || digest === null || digest.rods === null || digest.rods.ways === null) return [];
  const { first, last, rods } = digest;
  const why = whyOf(rods);
  const goals = [first, last].map(({ rodControl }) => rodControl?.goal ?? control.goal) as [number, number];
  const isGoalMoved = written(goals[0] - ZERO_CELSIUS) !== written(goals[1] - ZERO_CELSIUS);
  const [limit = null] = happened.flatMap(({ what }) => (what.kind === 'rod-limit' ? [what] : [])).slice(-1);
  return [
    {
      kind: 'rods-moved',
      route: routeOf(digest, rods, isHandled(happened)),
      why,
      goal: isGoalMoved && why.causes.some(({ cause }) => cause === 'warmth') ? goals : null,
      limit,
      end: endOf(plant, state, control, rods),
      reactivity: state.scram === null ? reactivityOf(digest, isMovedByHand(digest, rods)) : null,
    },
  ];
}

/** もう動かせないことと、負荷に足りないこと。どちらも無ければ、書かない */
export function limitTopics({ water, reactivity }: Readings, { stuck, error, lack: now }: RodControlReadings, tick: number, digest: Digest | null): readonly Topic[] {
  const most = digest === null ? (now > 0 ? { size: now, tick } : null) : (digest.rods?.lack ?? null);
  const lack = most === null || written(most.size * 100) === 0 ? null : { ...most, now, isNow: digest === null ? null : most.tick === tick };
  if (stuck === null && lack === null) return [];
  const parts = (['moderator', 'xenon', 'boron'] as const).flatMap((part) => (pcm(reactivity[part]) === 0 ? [] : [{ part, reactivity: reactivity[part] }]));
  return [{ kind: 'rods-limit', stuck: stuck && { side: stuck, error, water, parts }, lack }];
}

/** 棒を動かしていないわけか、これから動かすこと。いまの値だけで決まる */
export function stillTopic(plant: Plant, { error, lead, total, way }: RodControlReadings): Topic {
  const start = plant.rodControl?.start ?? 0;
  const state = way === 0 ? (isNear(plant, total) ? 'near' : 'short') : Math.abs(total) >= start ? 'reached' : 'going';
  return { kind: 'rods-still', state, side: sideOf(way), error, lead: written(lead, 2) === 0 ? null : lead, total };
}
/** 操作だけの記録で、自動の調整を入れたか、切っただけのときに書くこと。棒を別の位置へ動かすなら、書かない。端にいて、その先へ動かそうとしていれば、動かないわけは、端にいること（5D-01） */
export function switchTopics(plant: Plant, state: State, readings: Readings, happened: readonly Happened[]): readonly Topic[] {
  const control = readRodControl(plant, state);
  const [last] = happened.filter(({ what }) => 'change' in what && what.change.rod !== undefined).slice(-1);
  if (control === null || last === undefined || state.scram !== null) return [];
  if (control.isAuto) return control.stuck === null ? [stillTopic(plant, control)] : limitTopics(readings, control, state.tick, null);
  return last.before.rod === null && state.controls.rod === state.rod ? [{ kind: 'rods-held', rod: state.rod }] : [];
}

/** 負荷が、決めた値へ動いている途中なら、着くまでを、操作の段落か、熱出力の段落に添える（P108） */
function rampAddition({ rodControl, secondary }: Plant, { load, controls, scram }: State, topics: readonly Topic[]): readonly Addition[] {
  if (rodControl === null || scram !== null || load === controls.load) return [];
  const isLoad = (topic: Topic): boolean => topic.kind === 'changed' && topic.changes.some(({ what }) => 'change' in what && what.change.load !== undefined);
  const places = topics.flatMap((topic, at) => (topic.kind === 'power' || topic.kind === 'standing' ? [at] : []));
  const changed = topics.findIndex(isLoad);
  const at = changed >= 0 ? changed : places.at(-1);
  return at === undefined ? [] : [{ at, kind: 'load', goal: controls.load, load, seconds: Math.abs(controls.load - load) / secondary.loadRate }];
}
/** 段落の終わりに添えること。`all` は、3 つに絞る前の話題。「足りない」が入らなければ、大きさだけを添える */
export function additionsIn(plant: Plant, state: State, all: readonly Topic[], topics: readonly Topic[]): readonly Addition[] {
  const lost = all.slice(topics.length).flatMap((topic) => (topic.kind === 'rods-limit' && topic.lack !== null ? [topic.lack] : []));
  return [...rampAddition(plant, state, topics), ...lost.map(({ size, now }) => ({ at: topics.length - 1, kind: 'lack', size, now }) as const)];
}
