import { describe, expect, it } from 'vitest';
import { advance, type Change, createSession, DEFAULT_HISTORY_LIMIT, type Energy, type HistoryRecord, initialState, type Plant, type PlantEvent, type SectionLength, type Session, type State, type Stop, withControls } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';
import { changed, isDeepFrozen, plantOf, put, randomNumbers } from './helpers';

const plantWith = (schedule: unknown, power = 100): Plant => plantOf(changed((json) => [put('schedule', schedule), put('start.power', power)].forEach((change) => change(json))));
/** 履歴の動きだけを見るときの、粗い刻みの原子炉。1 時間でも、すぐに計算できる */
const quick = (schedule: unknown, ticksPerSecond = 20): Plant => compilePlant(plantWith(schedule).definition, ticksPerSecond);
/** `seconds` 秒より先が、必ず計算できなくなる原子炉 */
const broken = (plant: Plant, seconds: number): Plant => ({ ...plant, schedule: [{ tick: seconds * plant.ticksPerSecond, change: { pumpSpeed: Number.NaN } }] });

const at = (session: Session): number => session.current.state.tick / session.plant.ticksPerSecond;
const range = ({ oldest, latest, current }: Session): number[] => [oldest, current.position, latest];
const snapshot = (session: Session): string => JSON.stringify([range(session), session.current]);

/** 単純な配列で書いた履歴。設計書 3.6 の表を、そのまま書いたもの */
class PlainHistory {
  private records: { state: State; events: readonly PlantEvent[]; energy: Energy | null; section: boolean }[];
  private at = 0;
  private dropped = 0;
  constructor(private readonly plant: Plant, private readonly limit: number) {
    this.records = [{ state: initialState(plant), events: [], energy: null, section: false }];
  }
  private get here() {
    return this.records[this.at] as PlainHistory['records'][number];
  }
  private push(record: PlainHistory['records'][number]): void {
    this.records = [...this.records.slice(0, this.at + 1), record];
    if (this.records.length > this.limit) {
      this.records.shift();
      this.dropped += 1;
    }
    this.at = this.records.length - 1;
  }
  step(length: SectionLength): string | null {
    if (this.at < this.records.length - 1) {
      this.at += 1;
      return null;
    }
    const result = advance(this.plant, this.here.state, length);
    if (result.kind !== 'advanced') return result.kind;
    this.push({ state: result.state, events: result.events, energy: result.energy, section: true });
    return null;
  }
  nextEvent(): string {
    const pressed = this.here.state.tick;
    const past = this.at < this.records.length - 1;
    for (;;) {
      const halt = this.step(600);
      if (halt) return halt;
      const { state, events, section } = this.here;
      if (events.some(({ kind }) => ['scram', 'relief-open', 'range-end'].includes(kind))) return 'event';
      if (section && this.plant.schedule.some(({ tick }, i) => i >= state.applied && tick === state.tick)) return 'scheduled';
      const hour = 3600 * this.plant.ticksPerSecond;
      if (Math.floor(state.tick / hour) > Math.floor(pressed / hour)) return 'mark';
      if (past && this.at === this.records.length - 1) return 'latest';
    }
  }
  stepBack(): boolean {
    if (this.at === 0) return false;
    this.at -= 1;
    return true;
  }
  seek(position: number): void {
    this.at = position - this.dropped;
  }
  control(change: Change): string {
    const result = withControls(this.plant, this.here.state, change);
    if (result.kind === 'changed') this.push({ state: result.state, events: change.scram ? [{ kind: 'scram', tick: this.here.state.tick, reason: 'manual' }] : [], energy: null, section: false });
    return result.kind;
  }
  reset(): void {
    Object.assign(this, new PlainHistory(this.plant, this.limit));
  }
  get view() {
    const { state, events, energy } = this.here;
    const first = this.at === 0;
    return { position: this.at + this.dropped, oldest: this.dropped, latest: this.records.length - 1 + this.dropped, state, events: first ? [] : events, energy: first ? null : energy };
  }
}

describe('履歴（STP-01〜STP-10、AD-18）', () => {
  it.each([[1, 1], [2, 2], [3, 3], [4, 8], [5, 40], [6, 1000]])('種 %d・上限 %d: でたらめな操作で、単純な配列の実装と同じ', (first, limit) => {
    let seed = first;
    const random = (): number => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const plant = quick([{ at: 1.5, set: { load: 95 } }, { at: 2, set: { rod: 25, pumpSpeed: 100 } }, { at: 600, set: { rod: 21, load: 100 } }, { at: 3600, set: { scram: true } }, { at: 4000, set: { rod: 0, load: 50 } }], 10);
    const session = createSession(plant, { limit });
    const plain = new PlainHistory(plant, limit);
    const seen = new Set<string>();
    for (let i = 0; i < 600; i += 1) {
      const u = random();
      let [a, b]: [unknown, unknown] = [null, null];
      if (u < 0.4) {
        const length = pick([0.1, 0.1, 1, 1, 60, 600] as const);
        [a, b] = [session.step(length)?.kind ?? null, plain.step(length)];
      } else if (u < 0.5) [a, b] = [session.nextEvent().kind, plain.nextEvent()];
      else if (u < 0.72) [a, b] = [session.stepBack(), plain.stepBack()];
      else if (u < 0.8) {
        const to = session.oldest + Math.floor(random() * (session.latest - session.oldest + 1));
        session.seek(to);
        plain.seek(to);
      } else if (u < 0.97) {
        const change = pick<Change>([{ rod: pick([0.17, 0.2, 0.25]) }, { load: pick([0.5, 0.9, 1]) }, { load: 0.9, rod: 0.2 }, { pumpSpeed: pick([0.95, 1]) }, { autoScram: random() < 0.7 }, { scram: true }, {}]);
        [a, b] = [session.control(change).kind, plain.control(change)];
      } else {
        session.reset();
        plain.reset();
      }
      expect(a, `${i} 回目`).toBe(b);
      seen.add(String(a));
      const { position, state, events, energy } = session.current;
      const actual = { position, oldest: session.oldest, latest: session.latest, state, events, energy };
      if (JSON.stringify(actual) !== JSON.stringify(plain.view)) expect(actual, `${i} 回目`).toEqual(plain.view);
    }
    for (const kind of ['event', 'scheduled', 'mark', 'changed', 'unchanged', 'refused', 'false', ...(limit > 1 ? ['true', 'latest'] : [])]) expect([...seen]).toContain(kind);
  });

  it('Step Back で戻した記録は、前の記録そのもの。先へ戻るときは、計算し直さない（STP-04・STP-05）', () => {
    const session = createSession(plantWith([{ at: 1, set: { pump: false } }]));
    const passed: HistoryRecord[] = [session.current];
    while (at(session) < 5) {
      session.step(0.1);
      passed.push(session.current);
    }
    const before = JSON.stringify(passed);
    for (const record of passed.slice(0, -1).reverse()) {
      expect(session.stepBack()).toBe(true);
      expect(session.current).toBe(record);
    }
    expect(session.stepBack()).toBe(false);
    for (const record of passed.slice(1)) {
      expect(session.step(600)).toBeNull(); // 過去位置では、長さによらず、次の記録へ移る
      expect(session.current).toBe(record);
    }
    expect(JSON.stringify(passed)).toBe(before);
    expect(passed.every(isDeepFrozen)).toBe(true);
  });

  it('残っていない位置は読めない。上限は 1 以上の整数', () => {
    const session = createSession(quick([]), { limit: 3 });
    for (let i = 0; i < 5; i += 1) session.step(0.1);
    expect(range(session)).toEqual([3, 5, 5]);
    for (const position of [2, 6, 3.5, Number.NaN, -1]) {
      expect(() => session.seek(position)).toThrow(RangeError);
      expect(() => session.record(position)).toThrow(RangeError);
    }
    expect(session.current.position).toBe(5);
    for (const limit of [0, -1, 1.5, Number.NaN]) expect(() => createSession(quick([]), { limit })).toThrow(RangeError);
    expect(DEFAULT_HISTORY_LIMIT).toBe(20_000);
  });

  it('いちばん古い記録は「始まり」とみなし、できごとも収支も持たない。番号は振り直さない（STP-06）', () => {
    const plant = quick([{ at: 1, set: { pump: false } }]);
    const [all, few] = [createSession(plant), createSession(plant, { limit: 4 })];
    for (let i = 0; i < 40; i += 1) {
      all.step(0.1);
      few.step(0.1);
      expect(few.current.state).toEqual(all.current.state);
      expect(few.record(few.oldest)).toMatchObject({ position: few.oldest, events: [], energy: null });
      expect(few.latest - few.oldest).toBe(Math.min(3, i + 1));
      if (i > 0) expect(few.record(few.latest)).toEqual(all.record(few.latest));
    }
  });

  it('Reset は、定義の初めの状態からやり直す（STP-10）', () => {
    const session = createSession(quick([]), { limit: 3 });
    for (let i = 0; i < 9; i += 1) session.step(1);
    session.control({ rod: 0.1 });
    session.reset();
    expect([range(session), session.current]).toEqual([[0, 0, 0], { position: 0, cause: { kind: 'initial' }, state: initialState(session.plant), events: [], energy: null }]);
    expect(session.step(1)).toBeNull();
    expect(range(session)).toEqual([0, 1, 1]);
  });
});

describe('操作の記録（STP-05・STP-07・STP-08、AD-21）', () => {
  it('1 回の操作は 1 件の記録になり、時間は進まない。過去位置なら、後の記録を捨てる', () => {
    const session = createSession(quick([]));
    for (let i = 0; i < 5; i += 1) session.step(1);
    session.seek(2);
    expect(session.control({ load: 0.9, rod: 0.2 }).kind).toBe('changed');
    expect(range(session)).toEqual([0, 3, 3]);
    expect(session.current).toMatchObject({ cause: { kind: 'control', change: { load: 0.9 } }, events: [], energy: null, state: { tick: 40 } });
    expect(session.stepBack()).toBe(true);
    expect(session.current.state.controls.load).toBe(1);
  });

  it('変わらない操作と、受け付けない操作では、後の記録も捨てない', () => {
    const session = createSession(quick([]));
    session.control({ scram: true });
    for (let i = 0; i < 5; i += 1) session.step(1);
    session.seek(2);
    const before = snapshot(session);
    expect(session.control({ load: 1 })).toEqual({ kind: 'unchanged' });
    expect(session.control({ scram: true })).toEqual({ kind: 'unchanged' });
    expect(session.control({ rod: 0.1, pump: false })).toEqual({ kind: 'refused', reason: 'scrammed' });
    expect(() => session.control({ load: 2 })).toThrow(RangeError);
    expect(snapshot(session)).toBe(before);
  });

  it('手動のスクラムのできごとは、操作の記録に付く。Step Back で、できごとも消える', () => {
    const session = createSession(quick([]));
    session.step(1);
    session.control({ scram: true });
    expect(session.current).toMatchObject({ cause: { kind: 'control', change: { scram: true } }, events: [{ kind: 'scram', tick: 20, reason: 'manual' }], energy: null });
    expect(isDeepFrozen(session.current)).toBe(true);
    session.step(1);
    expect(session.current.events).toEqual([]);
    session.seek(1);
    expect([session.current.events, session.current.state.scram]).toEqual([[], null]);
  });

  it('範囲の端に届いた後も、操作の記録は足せるが、先へは進めない（PHY-11）', () => {
    const session = createSession(plantWith([{ at: 10, set: { load: 100 } }], 10));
    while (!session.step(60)) { /* 進める所まで */ }
    expect(session.current.events.at(-1)).toMatchObject({ kind: 'range-end', reason: 'empty' });
    const { latest } = session;
    expect(session.step(0.1)).toEqual({ kind: 'at-end', reason: 'empty' });
    expect(session.nextEvent()).toEqual({ kind: 'at-end', reason: 'empty' });
    expect(session.latest).toBe(latest);
    expect(session.control({ load: 0 }).kind).toBe('changed');
    expect(session.step(0.1)).toEqual({ kind: 'at-end', reason: 'empty' });
    // 過去へ戻れば、残っている記録をたどれる
    session.seek(0);
    expect(session.nextEvent()).toEqual({ kind: 'scheduled' });
    expect(session.stepBack()).toBe(true);
  });

  it('予定の操作を過ぎてから戻り、別の操作をしても、予定の操作は、その時刻に入る', () => {
    const session = createSession(quick([{ at: 2, set: { load: 90 } }]));
    for (let i = 0; i < 4; i += 1) session.step(1);
    expect(session.current.state.applied).toBe(1);
    session.seek(1);
    session.control({ rod: 0.21 });
    session.step(1);
    expect(session.current.state).toMatchObject({ tick: 40, applied: 0, controls: { load: 1, rod: 0.21 } });
    session.step(1);
    expect(session.current.state).toMatchObject({ applied: 1, controls: { load: 0.9, rod: 0.21 } });
    expect(session.current.events[0]).toMatchObject({ kind: 'scheduled', tick: 40 });
  });
});

describe('次のできごとまで（STP-03、AD-16）', () => {
  it('10 分の Step の繰り返しと同じ結果になり、1 時間の目盛りで止まる', () => {
    const plant = plantWith([{ at: 10, set: { pump: false } }]);
    const [jump, steps] = [createSession(plant), createSession(plant)];
    expect([jump.nextEvent(), at(jump)]).toEqual([{ kind: 'scheduled' }, 10]);
    expect(jump.nextEvent()).toEqual({ kind: 'event' });
    expect(jump.current.events.map(({ kind }) => kind)).toEqual(['scheduled', 'scram']);
    expect([jump.nextEvent(), at(jump)]).toEqual([{ kind: 'mark' }, 3600]);
    expect([jump.nextEvent(), at(jump)]).toEqual([{ kind: 'mark' }, 7200]);
    while (steps.latest < jump.latest) steps.step(600);
    for (let i = 0; i <= jump.latest; i += 1) expect(jump.record(i)).toStrictEqual(steps.record(i));
  });

  it('過去位置から始めても、同じ所で止まる。最新に着いたら、そこで止まる', () => {
    const session = createSession(quick([{ at: 10, set: { pump: false } }]));
    const stops = [1, 2, 3].map(() => [session.nextEvent().kind, session.current.position]);
    session.step(1);
    session.seek(0);
    expect([1, 2, 3].map(() => [session.nextEvent().kind, session.current.position])).toEqual(stops);
    expect([session.nextEvent(), session.current.position]).toEqual([{ kind: 'latest' }, session.latest]);
  });

  it('予定の操作の直前の記録が残る。予定の時刻に手の操作を挟んでも、同じ予定で 1 回しか止まらない（0RB-02）', () => {
    const session = createSession(quick([{ at: 5, set: { load: 90 } }, { at: 8, set: { load: 95 } }]));
    session.step(1);
    expect([session.nextEvent().kind, at(session), session.current.state.controls.load]).toEqual(['scheduled', 5, 1]);
    session.control({ rod: 0.21 });
    session.control({ pumpSpeed: 0.95 });
    expect([session.nextEvent().kind, at(session), session.current.state.applied]).toEqual(['scheduled', 8, 1]);
    session.seek(2); // 5 秒に着いた記録
    expect(session.record(2).state.tick).toBe(100);
    expect([session.nextEvent().kind, at(session)]).toEqual(['scheduled', 8]);
  });

  it('手動のスクラムの記録で止まる。いまいる記録では、もう止まらない', () => {
    const session = createSession(quick([]));
    session.step(1);
    session.control({ scram: true });
    session.step(1);
    session.seek(0);
    expect([session.nextEvent().kind, session.current.position]).toEqual(['event', 2]);
    expect([session.nextEvent().kind, session.current.position]).toEqual(['latest', 3]);
  });

  it('理由が重なれば、できごと・予定・目盛り・最新の順で、先のものを返す（0RB-03）', () => {
    const session = createSession(quick([{ at: 3600, set: { load: 90 } }]));
    expect([session.nextEvent().kind, at(session)]).toEqual(['scheduled', 3600]);
    session.seek(0);
    expect(session.nextEvent().kind).toBe('scheduled'); // 最新でもある
    const hour = createSession(quick([]));
    hour.nextEvent();
    hour.seek(0);
    expect([hour.nextEvent().kind, hour.current.position]).toEqual(['mark', hour.latest]);
    // 予定の時刻に着く刻みで、スクラムする: 流量低のスクラムの刻みを調べ、その終わりに予定を置く
    const plain = quick([{ at: 1, set: { pump: false } }]);
    const trial = createSession(plain);
    trial.nextEvent();
    trial.nextEvent();
    const meeting: Plant = { ...plain, schedule: [...plain.schedule, { tick: trial.current.state.tick, change: { load: 0.5 } }] };
    const both = createSession(meeting);
    both.nextEvent();
    expect([both.nextEvent().kind, both.current.state.tick === meeting.schedule[1]?.tick, both.current.state.applied]).toEqual(['event', true, 1]);
  });

  it('目盛り・予定の操作・スクラム・範囲の端が、同じ刻みに重なる（3.9）', () => {
    // 自動スクラムを切ってポンプを止めると、沸騰して終わる。その時刻を調べ、終わりがちょうど 1 時間になるように、ポンプを止める
    const off = { pump: false, autoScram: false };
    const trial = createSession(quick([{ at: 10, set: off }]));
    while (trial.current.events.at(-1)?.kind !== 'range-end') expect(trial.nextEvent().kind).not.toBe('at-end');
    const hour = 3600 * 20;
    const stopAt = hour - (trial.current.state.tick - 200);
    // 1 刻み前に自動スクラムを入れ直すと、その刻みの初めにスクラムし、終わりに範囲の端に届く。終わりの時刻に、もう 1 つ予定を置く
    const plain = quick([]);
    const plant: Plant = { ...plain, schedule: [{ tick: stopAt, change: off }, { tick: hour - 1, change: { autoScram: true } }, { tick: hour, change: { load: 0.5 } }] };
    const session = createSession(plant);
    while (session.current.state.tick < hour - 1) session.nextEvent();
    expect(session.nextEvent()).toEqual({ kind: 'event' });
    expect(session.current.state).toMatchObject({ tick: hour, applied: 2, scram: { reason: 'low-flow', tick: hour - 1 } });
    expect(session.current.events.map((event) => [event.kind, event.tick])).toEqual([['scheduled', hour - 1], ['scram', hour - 1], ['range-end', hour]]);
    // 端にいるので、その時刻の予定は入らず、先へも進まない
    const before = snapshot(session);
    for (const attempt of [() => session.step(0.1), () => session.nextEvent()]) expect(attempt()).toEqual({ kind: 'at-end', reason: 'boiling' });
    expect(snapshot(session)).toBe(before);
  });

  it.each([1, 2, 3])('上限 %d 件でも、いま起きたことを見落とさない', (limit) => {
    const session = createSession(quick([{ at: 10, set: { pump: false } }]), { limit });
    expect([1, 2, 3].map(() => session.nextEvent().kind)).toEqual(['scheduled', 'event', 'mark']);
    expect(session.latest - session.oldest).toBe(limit - 1);
  });

  it.each([1, 2, 3, 100])('上限 %d 件: 途中で計算できなくなっても、済んだ区間は残す（ENG-07）', (limit) => {
    const session = createSession(broken(quick([]), 1500), { limit });
    expect([session.nextEvent().kind, at(session)]).toEqual(['scheduled', 1500]);
    const before = snapshot(session);
    for (const attempt of [() => session.step(1), () => session.nextEvent()]) expect(attempt()).toMatchObject({ kind: 'cannot-compute' });
    expect(snapshot(session)).toBe(before);
    if (limit === 100) expect(range(session)).toEqual([0, 3, 3]); // 10 分・20 分・25 分
  });
});

describe('途中で止める（ENG-08）', () => {
  it.each([1, 2, 3])('上限 %d 件でも、止めた後は、新しい区間を始めず、済んだ区間は残る', (limit) => {
    const session = createSession(quick([]), { limit });
    const search = session.startNextEvent();
    expect([search.next(), search.next()]).toEqual([null, null]);
    search.interrupt();
    const before = snapshot(session);
    expect(search.next()).toEqual({ kind: 'interrupted' });
    expect(snapshot(session)).toBe(before);
    expect(range(session)).toEqual([Math.max(0, 3 - limit), 2, 2]);
  });

  it('1 回分ずつ進め、止めた後は、新しい区間を始めない。済んだ区間は残る', () => {
    const session = createSession(quick([]));
    const search = session.startNextEvent();
    expect(range(session)).toEqual([0, 0, 0]);
    expect([search.next(), search.next()]).toEqual([null, null]);
    expect([at(session), session.latest]).toEqual([1200, 2]);
    search.interrupt();
    for (let i = 0; i < 3; i += 1) expect(search.next()).toEqual({ kind: 'interrupted' });
    expect([at(session), session.latest]).toEqual([1200, 2]);
    // 続きは、止めた所から
    expect([session.nextEvent().kind, at(session), session.latest]).toEqual(['mark', 3600, 6]);
  });

  it('最後まで進めると、1 回で進めたときと同じ。止まった後は、同じ答えを返す', () => {
    const plant = quick([{ at: 1000, set: { pump: false } }]);
    const [one, many] = [createSession(plant), createSession(plant)];
    one.nextEvent();
    const search = many.startNextEvent();
    const stops = [1, 2, 3, 4].map(() => search.next());
    expect(stops).toEqual([null, { kind: 'scheduled' }, { kind: 'scheduled' }, { kind: 'scheduled' }]);
    search.interrupt();
    expect(search.next()).toEqual({ kind: 'scheduled' });
    expect(snapshot(many)).toBe(snapshot(one));
  });

  it.each([
    ['操作', (session: Session) => session.control({ rod: 0.21 })],
    ['Step Back', (session: Session) => session.stepBack()],
    ['Step', (session: Session) => session.step(1)],
    ['Reset', (session: Session) => session.reset()],
  ])('途中で %s をしたら、続きを計算しない', (_, act) => {
    for (const limit of [1, 100]) {
      const session = createSession(quick([]), { limit });
      const search = session.startNextEvent();
      search.next();
      const { position } = session.current;
      act(session);
      if (session.current.position === position) continue; // 上限が 1 件なら、Step Back はできない
      const before = snapshot(session);
      expect(search.next()).toEqual({ kind: 'interrupted' });
      expect(snapshot(session)).toBe(before);
    }
  });

  it.each([
    ['戻ってから進む', (session: Session) => [session.stepBack(), session.step(1)]],
    ['seek で離れてから戻る', (session: Session) => [session.seek(0), session.seek(1)]],
    ['操作してから戻る', (session: Session) => [session.control({ pump: false }), session.stepBack()]],
  ])('途中で %s と、同じ記録にいても、続きを計算しない（付録 B.3 の 0D-01）', (_, act) => {
    const session = createSession(quick([]));
    const search = session.startNextEvent();
    search.next();
    const { current } = session;
    act(session);
    expect(session.current).toBe(current);
    const before = [snapshot(session), session.latest];
    expect([search.next(), search.next()]).toEqual([{ kind: 'interrupted' }, { kind: 'interrupted' }]);
    expect([snapshot(session), session.latest]).toEqual(before);
  });

  it('過去の記録を 1 つの探索がたどったら、もう 1 つの探索は止まる（付録 B.4 の 0S-01）', () => {
    const session = createSession(quick([]));
    session.step(1);
    session.stepBack();
    const [a, b] = [session.startNextEvent(), session.startNextEvent()];
    expect(a.next()).toEqual({ kind: 'latest' });
    const before = [snapshot(session), session.latest];
    expect(b.next()).toEqual({ kind: 'interrupted' });
    expect([snapshot(session), session.latest]).toEqual(before);
  });

  it.each([1, 2, 4, 100])('上限 %d 件: 3 つの探索とでたらめな操作を混ぜても、履歴が動いた後の探索だけが止まる', (limit) => {
    const session = createSession(quick([{ at: 900, set: { load: 95 } }, { at: 4000, set: { pump: false } }], 10), { limit });
    const random = randomNumbers(limit);
    const pick = (count: number): number => Math.floor(random() * count);
    /** 探索と、最後に進めてから履歴が動いたか。`stop` は、止まった後の答え */
    const start = () => ({ search: session.startNextEvent(), moved: false, stop: null as Stop | null });
    const searches = [start(), start(), start()];
    const seen = { interrupted: 0, others: 0 };
    for (let i = 0; i < 4000; i += 1) {
      const from = session.current.position;
      const used = pick(12);
      const own = searches[used];
      let reset = false;
      if (own) {
        const before = [snapshot(session), session.latest];
        const stop = own.search.next();
        if (own.stop) expect(stop).toEqual(own.stop);
        else if (own.moved) expect(stop).toEqual({ kind: 'interrupted' });
        else expect(stop?.kind).not.toBe('interrupted');
        if (own.stop || own.moved) expect([snapshot(session), session.latest]).toEqual(before);
        if (!own.stop) seen[own.moved ? 'interrupted' : 'others'] += 1;
        [own.moved, own.stop] = [false, stop];
      } else if (used < 5) searches[pick(3)] = start();
      else if (used < 7) session.stepBack();
      else if (used < 9) session.step(pick(2) ? 1 : 600);
      else if (used < 10) session.seek(session.oldest + pick(session.latest - session.oldest + 1));
      else if (used < 11) session.control({ load: pick(2) ? 1 : 0.95 });
      else if (pick(8) === 0) {
        session.reset();
        reset = true;
      }
      // どの操作も、履歴を動かせば、位置が必ず変わる。例外は、初めにいるときの reset だけ
      if (reset || session.current.position !== from) for (const other of searches) if (other !== own) other.moved = true;
    }
    expect(Math.min(seen.interrupted, seen.others)).toBeGreaterThan(50);
  });

  it('何も動かさなかった操作は、中断とみなさない', () => {
    const session = createSession(quick([]));
    const search = session.startNextEvent();
    expect([session.stepBack(), session.control({ pump: true }).kind]).toEqual([false, 'unchanged']);
    session.seek(0);
    expect(search.next()).toBeNull();
    expect(at(session)).toBe(600);
  });
});
