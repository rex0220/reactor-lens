import { describe, expect, it } from 'vitest';
import { type Change, createSession, type PlantEvent, type Session } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import type { Happening } from '../src/explain';
import { createNotes, landmarksOf, type Notes } from '../src/ui/model/landmarks';
import { autoSlowJson, changed, planned, plantOf, put, randomNumbers } from './helpers';

// できごとと手の操作の控え（UI-08・UI-09。設計書 5.8・5.10）。控えを、毎回すべての記録を調べた結果と比べる。

/** 残っている記録を、初めから調べ直した一覧 */
function listOf(session: Session): { position: number; what: Happening }[] {
  const list: { position: number; what: Happening }[] = [];
  for (let position = session.oldest + 1; position <= session.latest; position += 1) {
    const { cause, events, state } = session.record(position);
    if (cause.kind === 'control' && !('scram' in cause.change)) list.push({ position, what: { kind: 'control', tick: state.tick, change: cause.change } });
    for (const what of events) list.push({ position, what });
  }
  return list;
}
function check(session: Session, notes: Notes): void {
  const list = listOf(session);
  expect(notes.all()).toEqual(list);
  expect(notes.all()).toBe(notes.all());
  const now = session.current.position;
  for (const kind of landmarksOf(session.plant)) {
    const found = list.filter(({ position, what }) => what.kind === kind && position <= now).map(({ position }) => position);
    expect(notes.before(kind), kind).toBe(found.length === 0 ? null : Math.max(...found) - 1);
  }
}
/** 操作する。画面（player.ts）と同じ順で、控えに知らせる */
function control(session: Session, notes: Notes, change: Change): void {
  notes.forgetLater();
  session.control(change);
}
/** 自動スクラムを切って負荷を 10% にすると、逃がし弁が何度も開いて閉じる */
const cycling = (): Session => createSession(plantOf(changed((json) => Object.assign(json, { schedule: [{ at: 10, set: { load: 10, autoScram: false } }] }))));

describe('できごとの一覧と、「直前へ」（UI-08・UI-09）', () => {
  it('でたらめに進めて、戻って、操作しても、初めから調べ直した一覧と同じ。上限で古い記録が消えても', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = randomNumbers(seed);
      const session = createSession(plantOf(SAMPLES[(['rod-out-1', 'load-drop-1', 'pump-stop-1'] as const)[seed % 3]!]), { limit: seed % 2 === 0 ? 8 : 1000 });
      const notes = createNotes(session);
      for (let move = 0; move < 60; move += 1) {
        const dice = random();
        if (dice < 0.5) session.step(([1, 1, 60] as const)[Math.floor(random() * 3)]!);
        else if (dice < 0.65) session.stepBack();
        else if (dice < 0.75) session.seek(session.oldest + Math.floor(random() * (session.latest - session.oldest + 1)));
        else if (dice < 0.95) control(session, notes, ([{ load: random() }, { rod: random() }, { autoScram: random() < 0.3 }, { scram: true }, { load: random(), pump: false }] satisfies Change[])[Math.floor(random() * 5)]!);
        else if (dice < 0.97) {
          session.reset();
          notes.forgetLater();
        }
        // 毎回は調べない。調べない間に、何件も増えたり、捨てられたりする
        if (random() < 0.4) check(session, notes);
      }
      check(session, notes);
    }
  });

  it('「直前へ」は、いまの記録も含めて過去へ探す。続けて押すと、その前のものへ移る。閉じただけの記録では止まらない（1B-06）', () => {
    const session = cycling();
    const notes = createNotes(session);
    const kindsAt = (position: number): PlantEvent['kind'][] => session.record(position).events.map(({ kind }) => kind);
    while (session.current.state.tick < 200 * 200) session.step(1);
    const opened = Array.from({ length: session.latest }, (_, i) => i + 1).filter((position) => kindsAt(position).includes('relief-open'));
    const closedOnly = Array.from({ length: session.latest }, (_, i) => i + 1).filter((position) => kindsAt(position).join() === 'relief-close');
    expect(opened.length).toBeGreaterThan(2);
    expect(closedOnly.length).toBeGreaterThan(2);
    // 開いた記録に、着いたところから
    session.seek(opened.at(-1)!);
    for (const position of [...opened].reverse()) {
      const event = session.record(position).events.find(({ kind }) => kind === 'relief-open')!;
      expect(notes.before('relief-open')).toBe(position - 1);
      session.seek(position - 1);
      expect(session.current.state.tick).toBeLessThan(event.tick);
    }
    expect(notes.before('relief-open')).toBeNull();
    // 閉じただけの記録からは、その前に開いた記録へ
    session.seek(closedOnly[1]!);
    expect(notes.before('relief-open')).toBe(Math.max(...opened.filter((position) => position < closedOnly[1]!)) - 1);
  });

  it('1 つの区間で閉じて開いた記録も、開いた記録として見つける（1B-06）', () => {
    const session = cycling();
    const notes = createNotes(session);
    let found = false;
    for (let count = 0; count < 30 && !found; count += 1) {
      session.step(600);
      const kinds = session.current.events.map(({ kind }) => kind);
      found = kinds.join() === 'relief-close,relief-open';
      check(session, notes);
    }
    expect(found).toBe(true);
    expect(notes.before('relief-open')).toBe(session.current.position - 1);
  });

  it('手動のスクラムは、操作とは別に数えず、スクラムのできごと 1 つにする', () => {
    const session = createSession(plantOf(SAMPLES['steady-1']));
    const notes = createNotes(session);
    control(session, notes, { scram: true });
    expect(notes.all().map(({ what }) => what.kind)).toEqual(['scram']);
    expect(notes.before('scram')).toBe(0);
    control(session, notes, { load: 0.5 });
    expect(notes.all().map(({ what }) => what.kind)).toEqual(['scram', 'control']);
  });

  it('制御棒が端に着く直前は、自動の調整の原子炉だけで選べる。端に着いた記録も、いまの記録も含めて過去へ探す（UI-32）', () => {
    expect(landmarksOf(plantOf(SAMPLES['steady-1']))).toEqual(['scram', 'relief-open', 'range-end']);
    for (const id of ['auto-step-1', 'auto-night-1'] as const) expect(landmarksOf(plantOf(SAMPLES[id]))).toEqual(['scram', 'relief-open', 'range-end', 'rod-limit']);
    // ホウ素を足して抜ききり、手で戻して入れ直し、もう一度抜ききる
    const session = createSession(plantOf(autoSlowJson(put('start.rod', 20), planned([10, { boron: 2000 }]))));
    const notes = createNotes(session);
    const isLimit = (position: number): boolean => session.record(position).events.some(({ kind }) => kind === 'rod-limit');
    const reach = (): number => {
      for (let count = 0; count < 200; count += 1) {
        session.step(60);
        if (isLimit(session.latest)) return session.latest;
      }
      throw new Error('抜ききりません');
    };
    const first = reach();
    control(session, notes, { rod: 0.02 });
    session.step(60);
    control(session, notes, { rod: null });
    const second = reach();
    check(session, notes);
    expect([notes.before('rod-limit'), second > first + 2]).toEqual([second - 1, true]);
    session.seek(second - 1);
    expect(notes.before('rod-limit')).toBe(first - 1);
    session.seek(first - 1);
    expect(notes.before('rod-limit')).toBeNull();
    check(session, notes);
  });
});
