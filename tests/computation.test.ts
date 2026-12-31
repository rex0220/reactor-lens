// 途中で区切れる計算と、途中を見る関数（ENG-08、設計書 5.3 の 1・2・5、AD-23・AD-29）
import { describe, expect, it } from 'vitest';
import { advance, type Change, createSession, type Glance, type HistoryRecord, initialState, inspect, type Plant, SECTION_LENGTHS, type SectionLength, type Session, startSection, type State, stateAt, type Watcher, withControls } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';
import { SAMPLES } from '../src/samples';
import { changed, isDeepFrozen, type Json, plantOf, put, randomNumbers, STARTUP_SAMPLE_IDS, USUAL_SAMPLE_IDS } from './helpers';
import { stepper } from './run';

const after10 = (set: object, ...others: ((json: Json) => void)[]): Plant => plantOf(changed((json) => [put('schedule', [{ at: 10, set }]), ...others].forEach((change) => change(json))));
/** 履歴の動きだけを見るときの、粗い刻みの原子炉 */
const quick = (schedule: unknown = []): Plant => compilePlant(plantOf(changed(put('schedule', schedule))).definition, 20);
/** 見たものを、呼ばれた順にためる */
function recorder() {
  const states: State[] = [];
  const glances: Glance[] = [];
  const order: string[] = [];
  const watcher: Watcher = {
    onTick: (glance) => {
      glances.push(glance);
      order.push(`数値 ${glance.tick}`);
    },
    onState: (state) => {
      states.push(state);
      order.push(`状態 ${state.tick}`);
    },
  };
  return { states, glances, order, watcher };
}

describe('1 区間を、刻みの数で区切る（ENG-04・ENG-08、AD-23）', () => {
  it.each([1, 2, 3, 4])('種 %d: どう区切っても、途中を見ても、advance() とビットまで同じ。見た値は、1 刻みずつ進めた値と同じ', (seed) => {
    const random = randomNumbers(seed);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const plant = plantOf(changed((json) => {
      Object.assign(json, structuredClone(SAMPLES[pick([...USUAL_SAMPLE_IDS, ...STARTUP_SAMPLE_IDS])]));
      json.core.doppler = pick([0, -2.5]);
      json.core.moderator = pick([0, -20]);
      json.core.decayHeat = random() < 0.7;
    }));
    const next = stepper(plant);
    let state = initialState(plant);
    for (let i = 0; i < 60; i += 1) {
      const change = pick<Change>([{}, {}, {}, { rod: random() }, { load: random() }, { pump: random() < 0.7 }]);
      const made = state.scram && change.rod !== undefined ? null : withControls(plant, state, change);
      if (made?.kind === 'changed') ({ state } = made);
      const length = pick([0.1, 0.1, 1, 1, 1, 60] as const);
      const whole = advance(plant, state, length);
      const { states, glances, order, watcher } = recorder();
      const run = startSection(plant, state, length, watcher);
      let result = null;
      while (!result) result = run.next(pick([1, 3, 20, 777]));
      expect(JSON.stringify(result)).toBe(JSON.stringify(whole));
      expect(run.next(1)).toBe(result); // 終わった後は、同じものを返す
      if (result.kind !== 'advanced') {
        expect(order).toEqual([]);
        break;
      }

      // 区間の初めは、予定の操作を入れた後の値
      const due = plant.schedule[state.applied];
      const from = due?.tick === state.tick ? state.applied + 1 : state.applied;
      expect(states[0]).toMatchObject({ tick: state.tick, applied: from });
      expect(states.every(isDeepFrozen)).toBe(true);
      expect(glances.map(({ tick }) => tick)).toEqual(Array.from({ length: result.state.tick - state.tick + 1 }, (_, k) => state.tick + k));
      const marks = glances.map(({ tick }) => tick).filter((tick, k) => k === 0 || length === 0.1 || tick % 20 === 0 || tick === result?.state.tick);
      expect(states.map(({ tick }) => tick)).toEqual(marks);
      expect(order.indexOf(`状態 ${result.state.tick}`)).toBe(order.indexOf(`数値 ${result.state.tick}`) + 1);
      let now = state;
      for (const glance of glances) {
        if (glance.tick > now.tick) ({ state: now } = next(now));
        const { power, neutron, reactivity, fuel, water } = inspect(plant, now);
        const wanted: Glance = { tick: now.tick, power, neutron, reactivity, fuel, water, rod: now.rod, slow: now.slow, rodControl: null };
        if (JSON.stringify(glance) !== JSON.stringify(wanted)) expect(glance).toEqual(wanted);
        const seen = states.find(({ tick }) => tick === glance.tick);
        if (seen && glance.tick > state.tick && JSON.stringify(seen) !== JSON.stringify(now)) expect(seen).toEqual(now);
      }
      ({ state } = result);
    }
  });

  it('範囲の端にいるか、計算できなければ、その理由で終わる（ENG-07・PHY-11）', () => {
    const plant = after10({ rod: 17 });
    const start = initialState(plant);
    const { order, watcher } = recorder();
    expect(startSection(plant, { ...start, fuel: 1800 }, 1, watcher).next(1)).toEqual({ kind: 'at-end', reason: 'boiling' });
    expect(order).toEqual([]);
    const run = startSection(plant, { ...start, pressure: Number.NaN }, 1);
    for (let i = 0; i < 2; i += 1) expect(run.next(5)).toEqual({ kind: 'cannot-compute', reason: 'not-finite' });
    for (const ticks of [0, -1, Number.NaN]) expect(() => run.next(ticks)).toThrow(RangeError);
  });

  it('途中の値を書き換えても、計算には戻らない。見る関数の中でも、後からでも（設計書 5.3 の 2、2C-01）', () => {
    const plant = plantOf(SAMPLES['boron-dilute-1']);
    const start = initialState(plant);
    /** 数を、中まですべて 0 にする */
    const wreck = (value: object): void => {
      for (const [key, each] of Object.entries(value)) {
        if (typeof each === 'object' && each !== null) wreck(each);
        else Object.assign(value, { [key]: 0 });
      }
    };
    const ends = [null, 'すぐに', '後で'].map((when) => {
      let kept: Glance[] = [];
      const run = startSection(plant, start, 1, { onTick: (glance) => (when === 'すぐに' ? wreck(glance) : void kept.push(glance)) });
      let result = null;
      while (result === null) {
        result = run.next(7);
        if (when === '後で') for (const glance of kept) wreck(glance);
        kept = [];
      }
      return result;
    });
    expect(ends[0]).toMatchObject({ kind: 'advanced', state: { slow: { boron: 800 } } });
    expect(ends.slice(1)).toStrictEqual([ends[0], ends[0]]);
    expect(start.slow).toStrictEqual(plant.slow!.start);
  });

  it('見る関数からの呼び直しは例外。例外の後は、続けられない（付録 B.6 の 1RA-07）', () => {
    const plant = after10({ rod: 17 });
    const again = startSection(plant, initialState(plant), 1, { onState: () => void again.next() });
    expect(() => again.next()).toThrow('同じ計算');
    expect(() => again.next()).toThrow('続けられません');
    const broken = startSection(plant, initialState(plant), 1, { onTick: ({ tick }) => { if (tick === 7) throw new Error('見る側の誤り'); } });
    expect(broken.next(6)).toBeNull();
    expect(() => broken.next()).toThrow('見る側の誤り');
    expect(() => broken.next()).toThrow('続けられません');
  });
});

describe('決めた時刻の状態（設計書 5.3 の 5）', () => {
  const plant = after10({ rod: 17 });
  const at = (seconds: number): State => {
    let state = initialState(plant);
    while (state.tick < seconds * 200) state = stateAt(plant, state, Math.min(seconds * 200, state.tick < 2000 ? 2000 : Infinity));
    return state;
  };

  it('1 刻みずつ進めた状態と同じ。続きからも進められる。予定の操作は、進めるときに入る', () => {
    const next = stepper(plant);
    const before = at(10);
    expect(stateAt(plant, before, 2000)).toBe(before); // 同じ時刻なら、操作も入れない
    expect(before.applied).toBe(0);
    let now = before;
    let onward = before;
    for (const tick of [2001, 2007, 2060, 3333, 14_000]) {
      while (now.tick < tick) ({ state: now } = next(now));
      onward = stateAt(plant, onward, tick);
      expect(stateAt(plant, before, tick)).toStrictEqual(now);
      expect(onward).toStrictEqual(now);
      expect(isDeepFrozen(onward)).toBe(true);
    }
    const { glances, watcher } = recorder();
    stateAt(plant, before, 2060, watcher);
    expect(glances).toHaveLength(61);
  });

  it('予定の操作か、大きなできごとを越える時刻と、戻る時刻は、例外', () => {
    for (const tick of [-1, 0.5, 2001, 9000, Number.NaN]) expect(() => stateAt(plant, initialState(plant), tick)).toThrow(RangeError);
    expect(() => stateAt(plant, at(12), 2000)).toThrow(RangeError);
    const trip = after10({ pump: false });
    const stopped = stateAt(trip, initialState(trip), 2000);
    const scram = advance(trip, stopped, 600);
    if (scram.kind !== 'advanced') throw new Error(scram.reason);
    expect(stateAt(trip, stopped, scram.state.tick)).toStrictEqual(scram.state);
    expect(() => stateAt(trip, stopped, scram.state.tick + 1)).toThrow(RangeError);
    expect(() => stateAt(trip, { ...stopped, fuel: 1800 }, 2001)).toThrow(RangeError);
  });
});

const view = (session: Session): string => JSON.stringify([session.oldest, session.latest, session.current]);
/** 2 つの計算の始め方。どちらも、最新位置から 1 区間を計算する */
const STARTS = {
  startStep: (session: Session, watcher?: Watcher) => session.startStep(600, watcher),
  startNextEvent: (session: Session, watcher?: Watcher) => session.startNextEvent(watcher),
} as const;
const BOTH = Object.entries(STARTS);

describe('履歴の計算を、少しずつ進める（ENG-08）', () => {
  it.each([1, 3, 1000])('上限 %d 件: どう区切っても、step() と nextEvent() と同じ履歴になる。1 回で、区間の終わりは越えない', (limit) => {
    const plant = quick([{ at: 2, set: { load: 90 } }, { at: 900, set: { pump: false } }]);
    const random = randomNumbers(limit);
    const [plain, split] = [createSession(plant, { limit }), createSession(plant, { limit })];
    for (let i = 0; i < 60; i += 1) {
      const back = random();
      if (back < 0.3) expect(split.stepBack()).toBe(plain.stepBack());
      const isStep = random() < 0.6;
      const length = SECTION_LENGTHS[Math.floor(random() * SECTION_LENGTHS.length)] as SectionLength;
      // 上限が 1 件だと、足した記録のできごとはすぐ消える。同じ区間を、上限の無い履歴で計算したものと比べる（1C-03）
      const [{ state }, isPast] = [plain.current, plain.current.position < plain.latest];
      const halt = isStep ? plain.step(length) : null;
      const eventsOf = (): HistoryRecord['events'] => {
        if (isPast) return plain.current.events;
        const alone = createSession(plant, { opening: { state, before: null } });
        alone.step(length);
        return alone.current.events;
      };
      const expected = isStep ? (halt ?? { kind: 'done', events: eventsOf() }) : plain.nextEvent();
      const run = isStep ? split.startStep(length) : split.startNextEvent();
      let end = null;
      while (!end) {
        const { latest } = split;
        end = run.next(Math.ceil(random() * 5000));
        expect(split.latest - latest).toBeLessThanOrEqual(1);
      }
      expect(end).toEqual(expected);
      expect(view(split)).toBe(view(plain));
    }
  });

  it('startStep() は、足した記録か、移った記録のできごとを返す。上限が 1 件で、記録から消えていても（1C-03）', () => {
    const plant = quick([{ at: 2, set: { load: 90 } }, { at: 3.5, set: { scram: true } }]);
    const kindsOf = (session: Session): string[][] =>
      Array.from({ length: 6 }, () => {
        const end = session.startStep(1).next();
        return end?.kind === 'done' ? end.events.map(({ kind }) => kind) : [];
      });
    const long = createSession(plant);
    const expected = kindsOf(long);
    expect(expected.flat()).toEqual(expect.arrayContaining(['scheduled', 'scram']));
    expect(kindsOf(createSession(plant, { limit: 1 }))).toEqual(expected);
    // 過去の記録をたどるときも、同じ
    long.seek(0);
    expect(kindsOf(long)).toEqual(expected);
  });

  it('過去位置の startStep() は、次の記録へ移って、すぐ終わる。計算もせず、見る関数も呼ばない（STP-05）', () => {
    const session = createSession(quick());
    session.step(1);
    session.step(1);
    const { current } = session;
    session.stepBack();
    const { order, watcher } = recorder();
    const run = session.startStep(600, watcher);
    expect([run.next(1), run.next(1)]).toEqual([{ kind: 'done', events: [] }, { kind: 'done', events: [] }]);
    expect(session.current).toBe(current);
    expect(order).toEqual([]);
  });

  it.each(BOTH)('%s: 途中で止めたら、計算していた区間は残さない', (_, start) => {
    for (const limit of [1, 100]) {
      const session = createSession(quick(), { limit });
      session.step(1);
      const before = view(session);
      const run = start(session);
      expect(run.next(100)).toBeNull();
      expect(view(session)).toBe(before);
      run.interrupt();
      expect([run.next(), run.next()]).toEqual([{ kind: 'interrupted' }, { kind: 'interrupted' }]);
      expect(view(session)).toBe(before);
    }
  });

  it.each(BOTH)('%s: 計算の途中に、ほかの操作が履歴を動かしたら、続きを計算しない', (_, start) => {
    const session = createSession(quick());
    session.step(1);
    for (const act of [() => session.control({ load: 0.95 }), () => [session.stepBack(), session.step(1)], () => session.step(1), () => session.reset()]) {
      const run = start(session);
      expect(run.next(100)).toBeNull();
      act();
      const before = view(session);
      expect(run.next()).toEqual({ kind: 'interrupted' });
      expect(view(session)).toBe(before);
    }
  });
});

describe('見る関数の中から、履歴を動かす（付録 B.5 の 1A-08、B.6 の 1RA-07）', () => {
  const ACTS: Record<string, (session: Session) => unknown> = {
    'Reset': (session) => session.reset(),
    '操作': (session) => session.control({ load: 0.95 }),
    'Step': (session) => session.step(1),
    '別の startStep()': (session) => session.startStep(1).next(),
    '離れてから戻る': (session) => [session.stepBack(), session.step(1)],
  };
  /** 1 秒の記録の後、10 分までの区間。見る時点は、初め・途中・終わり */
  const TIMES = [20, 400, 12_000];

  it.each(BOTH.flatMap(([name, start]) => Object.keys(ACTS).map((act) => [name, act, start] as const)))('%s の途中で %s: 古い区間は、履歴に入らない', (_, name, start) => {
    const act = ACTS[name] as (session: Session) => unknown;
    for (const limit of [2, 100]) for (const time of TIMES) for (const kind of ['onTick', 'onState'] as const) {
      const [session, plain] = [createSession(quick(), { limit }), createSession(quick(), { limit })];
      session.step(1);
      plain.step(1);
      act(plain);
      let calls = 0;
      const run = start(session, { [kind]: ({ tick }: { tick: number }) => {
        if (calls > 0) calls += 1; // 動かした後は、もう呼ばれない
        if (tick !== time) return;
        calls += 1;
        act(session);
      } });
      expect(run.next()).toEqual({ kind: 'interrupted' });
      expect(calls).toBe(1);
      expect(view(session)).toBe(view(plain));
      expect(run.next()).toEqual({ kind: 'interrupted' });
      expect(view(session)).toBe(view(plain));
    }
  });

  it.each(BOTH)('%s: 計算自身を止める、呼び直す、例外を投げる、のどれでも、記録を足さない', (_, start) => {
    for (const limit of [1, 100]) for (const time of TIMES) {
      const session = createSession(quick(), { limit });
      session.step(1);
      const before = view(session);
      const runWith = (act: (run: ReturnType<typeof start>) => void) => {
        const run: ReturnType<typeof start> = start(session, { onState: ({ tick }) => { if (tick === time) act(run); } });
        return run;
      };
      const stopped = runWith((run) => run.interrupt());
      expect([stopped.next(), stopped.next()]).toEqual([{ kind: 'interrupted' }, { kind: 'interrupted' }]);
      for (const [act, message] of [[(run) => void run.next(), '同じ計算'], [() => { throw new Error('見る側の誤り'); }, '見る側の誤り']] as [(run: ReturnType<typeof start>) => void, string][]) {
        const run = runWith(act);
        expect(() => run.next()).toThrow(message);
        expect(run.next()).toEqual({ kind: 'interrupted' });
      }
      expect(view(session)).toBe(before);
    }
  });

  it('何も動かさなかった操作では、止まらない', () => {
    const session = createSession(quick());
    const run = session.startStep(1, { onState: () => void session.control({ pump: true }) });
    expect(run.next()).toEqual({ kind: 'done', events: [] });
    expect(session.latest).toBe(1);
  });

  it.each(BOTH)('%s: 見る関数が投げたものは、`next()` の結果と同じ形でも、そのまま外へ出す（1C-05）', (_, start) => {
    const session = createSession(quick());
    const run = start(session);
    run.interrupt();
    const result = run.next(); // 「止められた」の値そのもの
    expect(result).toEqual({ kind: 'interrupted' });
    for (const thrown of [result, { kind: 'interrupted' }, undefined, null]) for (const name of ['onTick', 'onState'] as const) {
      const watched = start(session, { [name]: () => { throw thrown; } });
      let caught: unknown = '投げられていない';
      try {
        watched.next();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(thrown);
      expect(watched.next()).toEqual({ kind: 'interrupted' });
      expect(session.latest).toBe(0);
    }
  });

  it('次のできごとまで: 途中で止めても、済んだ区間は残る', () => {
    const session = createSession(quick());
    const run = session.startNextEvent({ onTick: ({ tick }) => { if (tick === 30_000) run.interrupt(); } });
    const ends = [run.next(), run.next(), run.next()];
    expect(ends).toEqual([null, null, { kind: 'interrupted' }]);
    expect([session.latest, session.current.state.tick]).toEqual([2, 24_000]);
  });
});
