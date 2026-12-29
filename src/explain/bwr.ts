import { type EnergyOf, type HistoryRecord, inspect, type PlantOf, type ReadingsOf, type StateOf, travelIn } from '../engine';
import { bwrStoresOf, type Digest as AnyDigest, isCalm, NOTABLE_STORE, written } from './digest';
import { type Happened as AnyHappened, happenedIn } from './happenings';
import { type Course, courseOf, moverOf } from './leg';
import { EVENTS, hasPassed, heatTopic, isChange, NOTABLE, plannedNext, powerTopics, reliefTopics, storyOf, type Told, TOPICS } from './story';
import type { BwrPending, BwrPlace, BwrTopic, Difference, Story, VoidReason } from './topics';
import { causesOf, type VoidCause } from './voids';

// 沸騰水型の解説に書く話題と数値を選ぶ（docs/architecture.md 7.9）。

type Plant = PlantOf<'bwr'>;
type State = StateOf<'bwr'>;
type Readings = ReadingsOf<'bwr'>;
type Digest = AnyDigest<'bwr'>;
type Happened = AnyHappened<'bwr'>;
type VoidsTopic = Extract<BwrTopic, { kind: 'voids' }>;

const signOf = (value: number): -1 | 0 | 1 => (value > 0 ? 1 : value < 0 ? -1 : 0);
/** 書いた数字どうしの向き */
const wayOf = (from: number, to: number, n: 1 | 2 | 3): -1 | 0 | 1 => signOf(written(to, n) - written(from, n));

function scramTopics({ tickSeconds }: Plant, happened: readonly Happened[], { rod, tick: now }: State): readonly BwrTopic[] {
  for (const { what, state } of happened) {
    if (what.kind !== 'scram') continue;
    const { reason, tick } = what;
    const isScheduled = happened.some(({ what: other }) => other.kind === 'scheduled' && other.tick === tick && other.change.scram === true);
    return [{ kind: 'scram', reason, isScheduled, value: { power: state.neutron, 'high-pressure': state.pressure, manual: null }[reason], rod, stage: rod === 1 ? 'entered' : travelIn((now - tick) * tickSeconds) > 0 ? 'entering' : 'waiting' }];
  }
  return [];
}
function changeTopics(happened: readonly Happened[]): readonly BwrTopic[] {
  const changes = happened.filter(isChange<'bwr'>).slice(-EVENTS);
  return changes.length === 0 ? [] : [{ kind: 'changed', changes, isIdle: false }];
}
/** 操作だけの記録に添えること。時間が過ぎていないので、目標のほかは変わっていない */
function pendingTopics(happened: readonly Happened[], { controls, valve }: State): readonly BwrTopic[] {
  const changes = happened.flatMap(({ what }) => ('change' in what ? [what.change] : []));
  const has = (key: 'rod' | 'flow' | 'valve' | 'autoScram'): boolean => changes.some((change) => change[key] !== undefined);
  // 圧力の調整を切ると、弁の目標は、いまの開きそのものになる（7.8）
  const isHeld = has('valve') && controls.valve === valve;
  const what: BwrPending[] = [];
  if (has('rod') || happened.some(({ what: { kind } }) => kind === 'scram')) what.push('rods');
  if (has('flow')) what.push('flow');
  if (has('valve') && !isHeld) what.push('valve');
  return [
    ...(isHeld ? [{ kind: 'held', valve } as const] : []),
    ...(what.length > 0 ? [{ kind: 'pending', what } as const] : []),
    ...(has('autoScram') ? [{ kind: 'auto-scram', isOn: controls.autoScram } as const] : []),
  ];
}

/** 区間のどこかで、圧力の調整が切れていたか。弁の決め方は、区間の初めに入る予定の操作か、スクラムでしか変わらない */
const isFreed = ({ before, records }: Told<'bwr'>): boolean =>
  records.some(({ cause, events }, i) => {
    if (cause.kind !== 'section') return false;
    const from = (i === 0 ? before : records[i - 1])?.state.controls.valve ?? null;
    const set = events.flatMap((event) => (event.kind === 'scheduled' && event.change.valve !== undefined && !event.skipped.includes('valve') ? [event.change.valve] : []));
    return (set.length > 0 ? set[0] : from) !== null;
  });

/** 圧力の動き。わけは、炉心で出る蒸気と、出ていく蒸気の差の向きが、圧力の向きと合うときだけ書く */
function pressureMove(told: Told<'bwr'>, { first, last }: Digest): VoidsTopic['pressure'] {
  const way = wayOf(first.pressure / 1e6, last.pressure / 1e6, 3);
  if (way === 0 || !isFreed(told)) return null;
  const energies = told.records.flatMap(({ energy }) => (energy === null ? [] : [energy]));
  const sum = (value: (energy: EnergyOf<'bwr'>) => number): number => energies.reduce((all, energy) => all + value(energy), 0);
  const gain = sum(({ fission, decay, fuel, turbine, bypass, relief }) => fission + decay - fuel - turbine - bypass - relief);
  return { from: first.pressure, to: last.pressure, isGaining: signOf(gain) === way ? way > 0 : null, isRelieving: sum(({ relief }) => relief) > 0 };
}

const DRIVERS = ['heat', 'flow', 'pressure'] as const;
/** 泡の割合を動かしたわけ。動いた向きの、いちばん大きいものと、逆向きの、いちばん大きいもの。書いた桁（0.01 ポイント）で 0 なら、書かない */
function reasonsOf(causes: Readonly<Record<VoidCause, number>>, way: number, { first, last }: Digest): readonly VoidReason[] {
  // わけになった量の向き。熱が増えれば泡は増え、流量と圧力が増えれば、泡は減る
  const moves = { heat: wayOf(first.heat * 100, last.heat * 100, 1), flow: -wayOf(first.flow * 100, last.flow * 100, 1), pressure: -wayOf(first.pressure / 1e6, last.pressure / 1e6, 3) };
  const reason = (cause: VoidCause): VoidReason => {
    const change = causes[cause];
    const isAligned = cause !== 'late' && moves[cause] * change > 0;
    return { cause, change, way: !isAligned ? 0 : cause === 'heat' ? signOf(change) : signOf(-change) };
  };
  const largest = (from: readonly VoidCause[], toward: number): readonly VoidCause[] =>
    from.filter((cause) => written(causes[cause] * 100, 2) * toward > 0).sort((a, b) => Math.abs(causes[b]) - Math.abs(causes[a])).slice(0, 1);
  const main = largest([...DRIVERS, 'late'], way);
  if (main.length === 0) return [];
  return [...main, ...(main[0] === 'late' ? largest(DRIVERS, way) : []), ...largest([...DRIVERS, 'late'], -way)].map(reason);
}
function bubblesMove({ reactivity }: Plant, digest: Digest): VoidsTopic['bubbles'] {
  const { first, last, voids } = digest;
  const way = wayOf(first.void * 100, last.void * 100, 2);
  if (way === 0) return null;
  const change = last.reactivity.void - first.reactivity.void;
  return {
    from: first.void,
    to: last.void,
    flow: [first.flow, last.flow],
    reasons: voids === null ? [] : reasonsOf(causesOf(voids), way, digest),
    reactivity: reactivity.void === 0 ? 'none' : written(change * 1e5) === 0 ? null : change,
  };
}
/** 圧力と泡（UI-22）。どちらも書くことが無ければ、出さない */
function voidsTopics(told: Told<'bwr'>, digest: Digest): readonly VoidsTopic[] {
  const [pressure, bubbles] = [pressureMove(told, digest), bubblesMove(told.plant, digest)];
  return pressure === null && bubbles === null ? [] : [{ kind: 'voids', pressure, bubbles }];
}

/** スクラムの後の、蒸気の行き先 */
function steamTopic({ rated }: Plant, readings: Readings): BwrTopic {
  const { turbine, bypass, relief, valve } = readings;
  const all = (Object.entries({ turbine, bypass, relief, ...bwrStoresOf(readings) }) as [BwrPlace, number][]).map(([place, heat]) => ({ place, heat })).sort((a, b) => Math.abs(b.heat) - Math.abs(a.heat));
  const large = all.filter(({ heat }) => Math.abs(heat) >= NOTABLE * rated.power);
  const isFaint = large.length === 0;
  return {
    kind: 'steam',
    route: written(turbine / 1e6) > 0 ? 'turbine' : written(bypass / 1e6) > 0 ? 'bypass' : 'closed',
    valve,
    destinations: isFaint ? all.slice(0, 1).filter(({ heat }) => written(heat / 1e6) !== 0) : large,
    isFaint,
  };
}
/** いちばん熱がたまるか、減っている所。どこも小さければ、書かない */
function unsettledTopics(readings: Readings): readonly BwrTopic[] {
  const [[place, rate]] = (Object.entries(bwrStoresOf(readings)) as [['fuel' | 'steam' | 'water', number]]).sort(([, a], [, b]) => Math.abs(b) - Math.abs(a));
  return Math.abs(rate) < NOTABLE_STORE ? [] : [{ kind: 'unsettled', place, rate }];
}

const calmTopic = ({ rated }: Plant, readings: Readings): BwrTopic => ({ kind: 'calm', readings, share: readings.power / rated.power });
/** 落ち着いた所の、始めとの違い */
function sinceTopics({ start, rated }: Plant, { controls }: State, { power, fuel, void: bubbles, reactivity }: Readings): readonly BwrTopic[] {
  const all: readonly Difference[] = [
    { key: 'power', from: start.power, to: power / rated.power },
    { key: 'fuel', from: start.fuel, to: fuel },
    { key: 'void', from: start.void, to: bubbles },
  ];
  // 温度の 273.15 は、0.1 ℃ の桁に響くので、℃ に直してから比べる
  const shown = ({ key }: Difference, value: number): number => written(key === 'fuel' ? value - 273.15 : value * 100);
  const differences = all.filter((one) => shown(one, one.from) !== shown(one, one.to));
  if (differences.length === 0) return [];
  const [isRodMoved, isFlowMoved] = [controls.rod !== start.rod, controls.flow !== 1];
  const pcm = (value: number): number => written(value * 1e5);
  const lessonFor = (): Extract<BwrTopic, { kind: 'since' }>['lesson'] => {
    // 見どころは、熱出力が変わり、1 つだけを動かしたときに書く
    if (differences[0]?.key !== 'power' || controls.valve !== null || isRodMoved === isFlowMoved) return null;
    if (isRodMoved) return 'rods';
    return pcm(reactivity.void) * pcm(reactivity.doppler) < 0 ? 'flow' : null;
  };
  return [{ kind: 'since', differences, reactivity, lesson: lessonFor() }];
}

/** 弁を絞ったときのように、圧力が泡を動かし、泡が熱出力を動かしたか（3RB-01） */
function isLed([topic]: readonly VoidsTopic[], { first, last }: Digest, { rated }: Plant): boolean {
  if (topic === undefined || topic.pressure === null || topic.bubbles === null) return false;
  const [pressure, bubbles] = [topic.pressure, topic.bubbles].map(({ from, to }) => to - from) as [number, number];
  const way = wayOf((first.power / rated.power) * 100, (last.power / rated.power) * 100, 1);
  return pressure * bubbles < 0 && (last.reactivity.void - first.reactivity.void) * way > 0;
}
/** 熱出力の動き。山か谷で 2 つに分けると入り切らなければ、前・山・後の値だけを、1 つにまとめる */
function courseTopics(course: Course<'bwr'>, room: number): readonly BwrTopic[] {
  if (course.extreme === null || room >= 2) return powerTopics(course);
  const { extreme, legs: [a, b] } = course;
  return [{ kind: 'bend', extreme, power: [a.power[0], b.power[1]], reactivity: [a.reactivity[0], b.reactivity[1]] }];
}

/** 区間か、いまの状態の話題（7.9 の表）。`urgent` は、先に書くものの数 */
function sectionTopics(told: Told<'bwr'>, state: State, readings: Readings, urgent: number): readonly BwrTopic[] {
  const { plant, digest } = told;
  const voids = digest === null ? [] : voidsTopics(told, digest);
  if (state.scram !== null) return [...voids, heatTopic(plant, readings), steamTopic(plant, readings)];
  if (digest === null) return [{ kind: 'standing', power: readings.power / plant.rated.power, reactivity: readings.reactivity.total }, ...unsettledTopics(readings)];
  const course = courseOf<'bwr'>(plant, digest);
  if (course.extreme === null && course.legs[0].reason === 'same' && isCalm(plant, digest)) return [calmTopic(plant, readings), ...voids, ...sinceTopics(plant, state, readings)];
  const power = courseTopics(course, TOPICS - urgent - voids.length);
  const isVoidFirst = urgent >= 2 || moverOf<'bwr'>('bwr', digest.first, digest.last)?.part === 'void' || isLed(voids, digest, plant);
  return [...(isVoidFirst ? [...voids, ...power] : [...power, ...voids]), ...unsettledTopics(readings)];
}

/** 前の記録が無いときの話題。始まりは釣り合っている（DEF-04） */
function firstTopics(told: Told<'bwr'>, record: HistoryRecord<'bwr'>, readings: Readings): readonly BwrTopic[] {
  const { plant } = told;
  if (record.cause.kind !== 'initial') return sectionTopics(told, record.state, readings, 0);
  const next = plannedNext(plant, record);
  return [...(plant.reactivity.void > 0 ? [{ kind: 'positive' } as const] : []), calmTopic(plant, readings), ...(next === null ? [] : [{ kind: 'planned', next } as const]), { kind: 'guide' }];
}

/** 話題に書いたので、「できごと」の行には並べないもの */
function isTold({ what }: Happened, topics: readonly BwrTopic[]): boolean {
  const has = (kind: BwrTopic['kind']): boolean => topics.some((topic) => topic.kind === kind);
  switch (what.kind) {
    case 'range-end':
      return has('end');
    case 'scram':
      return has('scram');
    case 'relief-open':
    case 'relief-close':
      return has('relief');
    case 'control':
    case 'scheduled':
      return topics.some((topic) => topic.kind === 'changed' && topic.changes.some((change) => change.what === what)) || (has('scram') && !isChange<'bwr'>({ what }));
    default:
      return false;
  }
}

export function explainBwr(told: Told<'bwr'>): Story<'bwr'> {
  const { plant, before, records } = told;
  const last = records.at(-1) as HistoryRecord<'bwr'>;
  const { state } = last;
  const readings = inspect(plant, state);
  const happened = before === null ? [] : happenedIn(before, records);
  const urgent: readonly BwrTopic[] = [
    ...(readings.end === null ? [] : [{ kind: 'end', reason: readings.end, pressure: readings.pressure } as const]),
    ...scramTopics(plant, happened, state),
    ...reliefTopics(happened, state.pressure > plant.vessel.reliefOpen),
    ...changeTopics(happened),
  ];
  const usual = before === null ? firstTopics(told, last, readings) : hasPassed(told) ? sectionTopics(told, state, readings, urgent.length) : pendingTopics(happened, state);
  const topics = [...urgent, ...usual].slice(0, TOPICS);
  return storyOf(told, topics, happened.filter((one) => !isTold(one, topics)));
}
