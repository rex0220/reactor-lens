import { type HistoryRecord, inspect, type Plant, type PlantEvent, type Readings, type State } from '../engine/pwr-only';
import { type Digest, isCalm, NOTABLE_STORE, storesOf, written } from './digest';
import { type Happened, happenedIn } from './happenings';
import { type Course, courseOf } from './leg';
import { backTopics, isStill, offsetTopics, rodsOutTopic, xenonTopics } from './slow';
import type { Destination, Difference, Drive, Headline, Pending, Story, Topic } from './topics';

// 解説に書く話題と数値を選ぶ（docs/architecture.md 5.9・6.9）。

/** 解説する、続いた記録 */
export interface Told {
  readonly plant: Plant;
  /** `records` の 1 つ前の記録。残っていなければ null */
  readonly before: HistoryRecord | null;
  /** 古い順。ふつうは、いまの記録 1 件。`Run` の間は、前に書き換えてから後のすべて */
  readonly records: readonly [HistoryRecord, ...HistoryRecord[]];
  /** `records` の要約をつなげたもの。区間が無いか、分からなければ null */
  readonly digest: Digest | null;
}

/** 本文の段落と、並べるできごとの数の上限 */
const TOPICS = 3;
const EVENTS = 3;
/** 熱の行き先に書く大きさ。定格の 0.1%（3 MW） */
const NOTABLE = 0.001;
/** 水が浮く力が、こすれの力のこの割合より小さければ、勢いで流れているとみなす（1B-05） */
const CARRIED = 0.8;

/** 見出しに書く順 */
const MAJORS = ['range-end', 'scram', 'relief-open', 'rods-out'] as const satisfies readonly PlantEvent['kind'][];

function scramTopics(happened: readonly Happened[], { dropped }: Readings): readonly Topic[] {
  for (const { what, state } of happened) {
    if (what.kind !== 'scram') continue;
    const { reason, tick } = what;
    const { neutron, flow, pressure } = state;
    const values = { power: neutron, 'low-flow': flow, 'high-pressure': pressure, 'low-pressure': pressure, manual: null };
    const isScheduled = happened.some(({ what: other }) => other.kind === 'scheduled' && other.tick === tick && other.change.scram === true);
    return [{ kind: 'scram', reason, isScheduled, value: values[reason], dropped: dropped ?? 0 }];
  }
  return [];
}
function reliefTopics(happened: readonly Happened[], { reliefOpen: isOpen }: State): readonly Topic[] {
  const count = (kind: PlantEvent['kind']): number => happened.filter(({ what }) => what.kind === kind).length;
  const [opened, closed] = [count('relief-open'), count('relief-close')];
  return opened + closed === 0 ? [] : [{ kind: 'relief', opened, closed, isOpen }];
}
/** スクラムだけの予定の操作は、スクラムの段落に書く */
const isChange = ({ what }: Happened): boolean => what.kind === 'control' || (what.kind === 'scheduled' && (what.skipped.length > 0 || Object.keys(what.change).some((key) => key !== 'scram')));
function changeTopics(happened: readonly Happened[]): readonly Topic[] {
  const changes = happened.filter(isChange).slice(-EVENTS);
  const isIdle = changes.some(({ what, state }) => 'change' in what && what.change.load !== undefined && state.scram !== null && state.scram.tick <= what.tick);
  return changes.length === 0 ? [] : [{ kind: 'changed', changes, isIdle }];
}

/** 操作だけの記録に添えること。時間が過ぎていないので、目標のほかは変わっていない */
function pendingTopics(happened: readonly Happened[], { controls, scram }: State): readonly Topic[] {
  const keys = new Set(happened.flatMap(({ what }) => (what.kind === 'scram' ? ['scram'] : 'change' in what ? Object.keys(what.change) : [])));
  const what: Pending[] = [];
  if (keys.has('rod') || keys.has('scram')) what.push('rods');
  if (keys.has('load') && scram === null) what.push('load');
  if (keys.has('pump') || keys.has('pumpSpeed')) what.push('flow');
  if (keys.has('boron')) what.push('boron');
  return [...(what.length > 0 ? [{ kind: 'pending', what } as const] : []), ...(keys.has('autoScram') ? [{ kind: 'auto-scram', isOn: controls.autoScram } as const] : [])];
}

/** 止まった後の、熱と冷やし方（1B-05） */
function shutdownTopics({ rated, kinetics }: Plant, { controls }: State, readings: Readings): readonly [heat: Topic, cooling: Topic] {
  const { power, decayPower, turbine, dump, flow, forces } = readings;
  const notable = NOTABLE * rated.power;
  const fission = power - decayPower;
  const drive = (): Drive => {
    if (controls.pump) return 'pump';
    if (written(flow * 100) === 0) return 'faint';
    return forces.lift < CARRIED * forces.friction ? 'coasting' : 'natural';
  };
  const all: readonly Destination[] = Object.entries({ turbine, dump, ...storesOf(readings) })
    .map(([place, heat]) => ({ place, heat }) as Destination)
    .sort((a, b) => Math.abs(b.heat) - Math.abs(a.heat));
  const large = all.filter(({ heat }) => Math.abs(heat) >= notable);
  const isFaint = large.length === 0;
  const destinations = isFaint ? all.slice(0, 1).filter(({ heat }) => written(heat / 1e6) !== 0) : large;
  return [
    { kind: 'heat', power, share: power / rated.power, fission: fission >= notable ? fission : null, decay: kinetics.decayGroups.length === 0 ? null : decayPower },
    { kind: 'cooling', drive: drive(), flow, destinations, isFaint },
  ];
}

/** いちばん熱がたまるか、減っている所。どこも小さければ、書かない */
function unsettledTopics(readings: Readings): readonly Topic[] {
  const [largest] = (Object.entries(storesOf(readings)) as ['fuel' | 'water' | 'steamSide', number][]).sort(([, a], [, b]) => Math.abs(b) - Math.abs(a));
  if (largest === undefined || Math.abs(largest[1]) < NOTABLE_STORE) return [];
  return [{ kind: 'unsettled', place: largest[0], rate: largest[1] }];
}

const calmTopic = ({ rated }: Plant, readings: Readings): Topic => ({ kind: 'calm', readings, share: readings.power / rated.power });
/** 落ち着いた所の、始めとの違い */
function sinceTopics({ start, rated, slow }: Plant, { controls, slow: now }: State, { power, fuel, water, reactivity }: Readings): readonly Topic[] {
  const share = power / rated.power;
  const all: readonly Difference[] = [
    { key: 'power', from: start.power, to: share },
    { key: 'fuel', from: start.fuel, to: fuel },
    { key: 'water', from: start.water, to: water },
  ];
  // 温度の 273.15 は、0.1 ℃ の桁に響くので、℃ に直してから比べる
  const shown = ({ key }: Difference, value: number): number => written(key === 'power' ? value * 100 : value - 273.15);
  const differences = all.filter((one) => shown(one, one.from) !== shown(one, one.to));
  if (differences.length === 0) return [];
  const [isPowerMoved, isRodMoved, isLoadMoved] = [differences.some(({ key }) => key === 'power'), controls.rod !== start.rod, controls.load !== start.power];
  // ホウ素も動かしていれば、見どころを分けられない。ホウ素だけなら、制御棒と同じ見どころを書く（6.9）
  const isBoronMoved = slow !== null && now !== null && now.boron !== slow.start.boron;
  const isPumpSame = controls.pump && controls.pumpSpeed === 1;
  // 2 次系の弁が熱を逃がしていれば、出力は負荷に付いていっていない（1D-01）
  const isMatched = written(share * 100) === written(controls.load * 100);
  const lessonFor = (): Extract<Topic, { kind: 'since' }>['lesson'] => {
    if (!isPumpSame) return null;
    if (isBoronMoved) return !isRodMoved && !isLoadMoved && !isPowerMoved ? 'boron' : null;
    if (isRodMoved && !isLoadMoved && !isPowerMoved) return 'rods';
    return isLoadMoved && !isRodMoved && isPowerMoved && isMatched ? 'load' : null;
  };
  return [{ kind: 'since', differences, power: share, reactivity, lesson: lessonFor() }];
}

/** 熱出力と反応度の動き。途中に山か谷があれば、2 つに分ける */
function powerTopics({ extreme, legs }: Course): readonly Topic[] {
  if (extreme === null) return [{ kind: 'power', leg: legs[0], extreme, half: null }];
  return [{ kind: 'power', leg: legs[0], extreme, half: 'before' }, { kind: 'power', leg: legs[1], extreme, half: 'after' }];
}
/** 運転中の、熱出力と反応度の動きと、熱のたまる所。落ち着いていれば、始めとの違い */
function runningTopics(plant: Plant, state: State, readings: Readings, digest: Digest | null): readonly Topic[] {
  if (digest === null) return standingTopics(plant, readings);
  const course = courseOf(plant, digest);
  if (course.extreme === null && course.legs[0].reason === 'same' && isCalm(plant, digest) && isStill(plant, state, readings)) return [calmTopic(plant, readings), ...sinceTopics(plant, state, readings)];
  return [...powerTopics(course), ...unsettledTopics(readings)];
}
/** 区間か、いまの状態の話題。スクラムの後か、キセノンとホウ素を計算しているかで、順が違う（6.9 の表） */
function sectionTopics(plant: Plant, state: State, readings: Readings, digest: Digest | null, happened: readonly Happened[]): readonly Topic[] {
  const xenon = xenonTopics(plant, readings, digest);
  if (state.scram === null) {
    const offset = digest === null ? [] : offsetTopics(plant, digest);
    return offset.length > 0 ? [...offset, ...xenon, ...sinceTopics(plant, state, readings)] : [...runningTopics(plant, state, readings, digest), ...xenon];
  }
  const back = backTopics(plant, readings, digest, NOTABLE * plant.rated.power);
  if (back.length > 0) return [...back, ...(digest === null ? [] : powerTopics(courseOf(plant, digest, true))), ...xenon];
  const [heat, cooling] = shutdownTopics(plant, state, readings);
  const [crossing = null] = happened.flatMap(({ what }) => (what.kind === 'rods-out' ? [what] : [])).slice(-1);
  if (crossing !== null) return [rodsOutTopic(readings, crossing), ...xenon, heat];
  return xenon[0]?.kind === 'xenon' ? [...xenon, rodsOutTopic(readings, null), heat] : [heat, cooling, ...xenon];
}
const standingTopics = ({ rated }: Plant, readings: Readings): readonly Topic[] => [{ kind: 'standing', power: readings.power / rated.power, reactivity: readings.reactivity.total }, ...unsettledTopics(readings)];

/** 話題に書いたので、「できごと」の行には並べないもの */
function isTold({ what }: Happened, topics: readonly Topic[]): boolean {
  const has = (kind: Topic['kind']): boolean => topics.some((topic) => topic.kind === kind);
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
      return topics.some((topic) => topic.kind === 'changed' && topic.changes.some((change) => change.what === what)) || (has('scram') && !isChange({ what } as Happened));
    case 'rods-out':
      return topics.some((topic) => topic.kind === 'rods-out' && topic.crossing === what);
    case 'rod-arrived':
    case 'boron-arrived':
      return false;
  }
}

/** 前の記録が無いときの話題。始まりは釣り合っている（DEF-04） */
function firstTopics(plant: Plant, { cause, state }: HistoryRecord, readings: Readings): readonly Topic[] {
  if (cause.kind !== 'initial') return sectionTopics(plant, state, readings, null, []);
  const [next] = plant.schedule;
  const planned: readonly Topic[] =
    next === undefined ? [] : [{ kind: 'planned', next: { what: { kind: 'scheduled', tick: next.tick, change: next.change, skipped: [] }, before: state.controls, state } }];
  return [calmTopic(plant, readings), ...planned, { kind: 'guide' }];
}

export function explain({ plant, before, records, digest }: Told): Story {
  const last = records.at(-1) as HistoryRecord;
  const { state, cause } = last;
  const readings = inspect(plant, state);
  const happened = before === null ? [] : happenedIn(before, records);
  const hasPassed = before !== null && before.state.tick < state.tick;

  const headlineFor = (): Headline => {
    if (before === null) return { kind: cause.kind === 'initial' ? 'start' : cause.kind === 'opened' ? 'opened' : 'oldest', tick: state.tick };
    if (!hasPassed) return { kind: 'control', tick: state.tick };
    const events = records.flatMap((record) => record.events);
    const [major = null] = MAJORS.flatMap((kind) => events.filter((event) => event.kind === kind).slice(-1));
    return { kind: 'section', from: before.state.tick, to: state.tick, major };
  };
  const urgent: readonly Topic[] = [
    ...(readings.end === null ? [] : [{ kind: 'end', reason: readings.end, readings } as const]),
    ...scramTopics(happened, readings),
    ...reliefTopics(happened, state),
    ...changeTopics(happened),
  ];
  const usual = before === null ? firstTopics(plant, last, readings) : hasPassed ? sectionTopics(plant, state, readings, digest, happened) : pendingTopics(happened, state);
  const topics = [...urgent, ...usual].slice(0, TOPICS);
  const others = happened.filter((one) => !isTold(one, topics));
  return { plant, headline: headlineFor(), topics, others: others.slice(-EVENTS), omitted: Math.max(others.length - EVENTS, 0) };
}
