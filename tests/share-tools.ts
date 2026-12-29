// 共有 URL のテストで使う道具
import { expect } from 'vitest';
import type { ReactorType, SectionLength } from '../src/engine';
import type { SampleId, TypeOf } from '../src/samples';
import { decodeShare, type Shared, type ShareProblem } from '../src/share';
import { plantOf, type Settings, usualOf } from '../src/share/experiment';
import { FIRST_LENGTH, FIRST_LOOK, type Look } from '../src/share/look';
import { type Opened, openText, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';

const NO_BREAK = (): boolean => true;
export const play = <S extends SampleId>(sample: S, settings: Partial<Settings> = {}): Player<TypeOf<S>> => {
  const player = createPlayer<TypeOf<S>>(plantOf(sample, { ...usualOf(sample), ...settings }));
  player.setAnimated(false);
  return player;
};
export const settle = (player: Player): void => {
  while (player.isBusy) player.advance(1 / 64, NO_BREAK);
};
export const go = <T extends ReactorType>(player: Player<T>, ...lengths: readonly SectionLength[]): Player<T> => {
  for (const length of lengths) {
    player.setLength(length);
    player.step();
    settle(player);
  }
  return player;
};
export const written = (sample: SampleId, player: Player, look: Look = FIRST_LOOK, length: SectionLength = FIRST_LENGTH): string => {
  const text = textOf({ sample, player, look }, length);
  if (text === null) throw new Error('URL にできません');
  return text;
};
export const read = (text: string): Shared => {
  const result = decodeShare(text);
  if (!result.ok) throw new Error(`${result.problem}: ${text}`);
  return result.shared;
};
export const problem = (text: string): ShareProblem | null => {
  const result = decodeShare(text);
  return result.ok ? null : result.problem;
};
export const opened = (text: string): Opened => {
  const result = openText(text);
  if (typeof result === 'string') throw new Error(`${result}: ${text}`);
  return result;
};

/** 操作とスクラムの後、「次のできごとまで」を `times` 回進めた履歴で、どの記録も、URL から開くと同じになるか（SHR-04） */
export function checkReopen(sample: SampleId, times: number): readonly string[] {
  const player = play(sample);
  go(player, 0.1, 1, 60);
  player.control({ scram: true });
  for (let i = 0; i < times; i += 1) {
    player.nextEvent();
    settle(player);
    go(player, 0.1, 1, 60);
  }
  let events = 0;
  for (let position = 0; position <= player.latest; position += 1) {
    const isNear = [position - 1, position].some((each) => each >= 0 && player.recordAt(each).events.length > 0);
    if (!isNear && position > 6 && position % 10 !== 0) continue;
    player.seek(position);
    const { record } = player;
    const { player: other, notice } = opened(written(sample, player));
    expect([other.record.position, other.latest, other.droppedBefore, notice]).toEqual([position === 0 ? 0 : 1, position === 0 ? 0 : 1, false, null]);
    expect(other.record).toStrictEqual({ ...record, position: other.record.position });
    events += record.events.length;
    if (position === 0) continue;
    other.stepBack();
    expect(other.record.state).toStrictEqual(player.recordAt(position - 1).state);
    expect(other.record.cause.kind).toBe(position === 1 ? 'initial' : 'opened');
  }
  expect(events).toBeGreaterThan(0);
  return Array.from({ length: player.latest + 1 }, (_, position) => player.recordAt(position)).flatMap(({ events }) => events.map(({ kind }) => kind));
}
