import type { ReactorType } from '../engine';
import { type HistoryRecord, inspect, type Plant, type Readings, readStartup, type State } from '../engine/pwr-only';
import { explainBwr } from './bwr';
import { type Digest as AnyDigest, isCalm, NOTABLE_STORE, storesOf, written } from './digest';
import { happenedIn, type Happened as AnyHappened } from './happenings';
import { courseOf } from './leg';
import { backTopics, isStill, offsetTopics, rodsOutTopic, xenonTopics } from './slow';
import { EVENTS, hasPassed, heatTopic, isChange, NOTABLE, plannedNext, powerTopics, reliefTopics, storyOf, type Told, TOPICS } from './story';
import { startupTopics, stoppedTopic } from './startup';
import type { Destination, Difference, Drive, Pending, Point, Story, Topic } from './topics';

type Digest = AnyDigest<'pwr'>;
type Happened = AnyHappened<'pwr'>;

// 解説に書く話題と数値を選ぶ（docs/architecture.md 5.9・6.9）。沸騰水型は bwr.ts、起動の原子炉だけの話題は startup.ts で選ぶ。

/** 水が浮く力が、こすれの力のこの割合より小さければ、勢いで流れているとみなす（1B-05） */
const CARRIED = 0.8;

function scramTopics(happened: readonly Happened[], { dropped }: Readings): readonly Topic[] {
  for (const { what, state } of happened) {
    if (what.kind !== 'scram') continue;
    const { reason, tick } = what;
    const { neutron, flow, pressure } = state;
    const values = { power: neutron, 'startup-power': neutron, 'low-flow': flow, 'high-pressure': pressure, 'low-pressure': pressure, manual: null };
    const isScheduled = happened.some(({ what: other }) => other.kind === 'scheduled' && other.tick === tick && other.change.scram === true);
    return [{ kind: 'scram', reason, isScheduled, value: values[reason], dropped: dropped ?? 0 }];
  }
  return [];
}
function changeTopics(happened: readonly Happened[]): readonly Topic[] {
  const changes = happened.filter(isChange<'pwr'>).slice(-EVENTS);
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
function shutdownTopics(plant: Plant, { controls }: State, readings: Readings): readonly [heat: Topic, cooling: Topic] {
  const { turbine, dump, flow, forces } = readings;
  const notable = NOTABLE * plant.rated.power;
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
    heatTopic(plant, readings),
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
  const [isPowerMoved, isRodMoved, isLoadMoved] = [differences.some(({ key }) => key === 'power'), controls.rod !== start.rod, controls.load !== start.load];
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

/** 運転中の、熱出力と反応度の動き。落ち着いていれば、そのことだけ */
function runningTopic(plant: Plant, state: State, readings: Readings, digest: Digest | null): readonly Topic[] {
  if (digest === null) return [standingTopic(plant, readings)];
  const course = courseOf<'pwr'>(plant, digest);
  return course.extreme === null && course.legs[0].reason === 'same' && isCalm(plant, digest) && isStill(plant, state, readings) ? [calmTopic(plant, readings)] : powerTopics(course);
}
/** 運転中の話題。続けて、熱のたまる所か、落ち着いていれば、始めとの違い */
function runningTopics(plant: Plant, state: State, readings: Readings, digest: Digest | null): readonly Topic[] {
  const topics = runningTopic(plant, state, readings, digest);
  return [...topics, ...(topics[0]?.kind === 'calm' ? sinceTopics(plant, state, readings) : unsettledTopics(readings))];
}
/** 区間か、いまの状態の話題。スクラムの後か、キセノンとホウ素を計算しているかで、順が違う（6.9 の表）。起動の原子炉は、8.9 の表 */
function sectionTopics(plant: Plant, state: State, readings: Readings, digest: Digest | null, happened: readonly Happened[], past: Point | null): readonly Topic[] {
  const startup = state.scram === null ? readStartup(plant, state) : null;
  if (startup !== null) return startupTopics({ plant, state, readings, digest, happened, past }, startup, () => runningTopic(plant, state, readings, digest), unsettledTopics(readings));
  const xenon = xenonTopics(plant, readings, digest);
  if (state.scram === null) {
    const offset = digest === null ? [] : offsetTopics(plant, digest);
    return offset.length > 0 ? [...offset, ...xenon, ...sinceTopics(plant, state, readings)] : [...runningTopics(plant, state, readings, digest), ...xenon];
  }
  const back = backTopics(plant, readings, digest, NOTABLE * plant.rated.power);
  if (back.length > 0) return [...back, ...(digest === null ? [] : powerTopics(courseOf<'pwr'>(plant, digest, true))), ...xenon];
  const [heat, cooling] = shutdownTopics(plant, state, readings);
  const [crossing = null] = happened.flatMap(({ what }) => (what.kind === 'rods-out' ? [what] : [])).slice(-1);
  if (crossing !== null) return [rodsOutTopic(readings, crossing), ...xenon, heat];
  return xenon[0]?.kind === 'xenon' ? [...xenon, rodsOutTopic(readings, null), heat] : [heat, cooling, ...xenon];
}
const standingTopic = ({ rated }: Plant, readings: Readings): Topic => ({ kind: 'standing', power: readings.power / rated.power, reactivity: readings.reactivity.total });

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
      return topics.some((topic) => topic.kind === 'changed' && topic.changes.some((change) => change.what === what)) || (has('scram') && !isChange<'pwr'>({ what }));
    case 'rods-out':
      return topics.some((topic) => topic.kind === 'rods-out' && topic.crossing === what);
    case 'critical':
      return topics.some((topic) => 'reached' in topic && topic.reached?.tick === what.tick);
    case 'rod-arrived':
    case 'rod-limit':
    case 'boron-arrived':
      return false;
  }
}

/** 前の記録が無いときの話題。始まりは釣り合っている（DEF-04） */
function firstTopics(plant: Plant, record: HistoryRecord, readings: Readings, past: Point | null): readonly Topic[] {
  const { cause, state } = record;
  if (cause.kind !== 'initial') return sectionTopics(plant, state, readings, null, [], past);
  const next = plannedNext(plant, record);
  return [plant.startup === null ? calmTopic(plant, readings) : stoppedTopic(readings), ...(next === null ? [] : [{ kind: 'planned', next } as const]), { kind: 'guide' }];
}

function explainPwr(told: Told<'pwr'>): Story<'pwr'> {
  const { plant, before, records, digest, past = null } = told;
  const last = records.at(-1) as HistoryRecord;
  const { state } = last;
  const readings = inspect(plant, state);
  const happened = before === null ? [] : happenedIn(before, records);
  const urgent: readonly Topic[] = [
    ...(readings.end === null ? [] : [{ kind: 'end', reason: readings.end, readings } as const]),
    ...scramTopics(happened, readings),
    ...reliefTopics(happened, state.reliefOpen),
  ];
  const usual = before === null ? firstTopics(plant, last, readings, past) : hasPassed(told) ? sectionTopics(plant, state, readings, digest, happened, past) : pendingTopics(happened, state);
  // 「臨界に届いた」が入った段落は、操作より先に書く（8.9）
  const lead = usual.filter((topic) => 'reached' in topic && topic.reached !== null);
  const topics = [...urgent, ...lead, ...changeTopics(happened), ...usual.filter((topic) => !lead.includes(topic))].slice(0, TOPICS);
  return storyOf(told, topics, happened.filter((one) => !isTold(one, topics)));
}

export function explain<T extends ReactorType>(told: Told<T>): Story<T>;
export function explain(told: Told): Story {
  return told.plant.type === 'bwr' ? explainBwr(told as Told<'bwr'>) : explainPwr(told as Told<'pwr'>);
}
