import { type HistoryRecord, inspect } from '../engine';
import { type Happened, happenedIn } from './happenings';
import { EVENTS, hasPassed, isChange, plannedNext, storyOf, type Told, TOPICS } from './story';
import type { BwrTopic, Story } from './topics';

// 沸騰水型の解説に書く話題（docs/architecture.md 7.9）。
// 画面を動かすのに要る分だけ。圧力と泡、落ち着いたかの判断、スクラムの後の話題は、7.13 の 4 で足す。

function changeTopics(happened: readonly Happened<'bwr'>[], isStanding: boolean): readonly BwrTopic[] {
  const changes = happened.filter(isChange<'bwr'>).slice(-EVENTS);
  const switched = isStanding ? changes.flatMap(({ what }) => ('change' in what && what.change.autoScram !== undefined ? [what.change.autoScram] : [])).slice(-1) : [];
  return [...(changes.length === 0 ? [] : [{ kind: 'changed', changes, isIdle: false } as const]), ...switched.map((isOn) => ({ kind: 'auto-scram', isOn }) as const)];
}

export function explainBwr(told: Told<'bwr'>): Story<'bwr'> {
  const { plant, before, records } = told;
  const last = records.at(-1) as HistoryRecord<'bwr'>;
  const { power, reactivity } = inspect(plant, last.state);
  const happened = before === null ? [] : happenedIn(before, records);
  const standing: BwrTopic = { kind: 'standing', power: power / plant.rated.power, reactivity: reactivity.total };
  const next = last.cause.kind === 'initial' && before === null ? plannedNext(plant, last) : null;
  const topics: readonly BwrTopic[] = [
    ...changeTopics(happened, !hasPassed(told)),
    standing,
    ...(next === null ? [] : [{ kind: 'planned', next } as const]),
    ...(last.cause.kind === 'initial' && before === null ? [{ kind: 'guide' } as const] : []),
  ].slice(0, TOPICS);
  const isTold = ({ what }: Happened<'bwr'>): boolean => topics.some((topic) => topic.kind === 'changed' && topic.changes.some((change) => change.what === what));
  return storyOf(told, topics, happened.filter((one) => !isTold(one)));
}
