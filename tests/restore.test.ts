// 外から来た状態の検査と、直前の記録とのつながり（SHR-01・SHR-02・SHR-04、設計書 5.3 の 3・4）
import { describe, expect, it } from 'vitest';
import { advance, createSession, initialState, inspect, LAST_TICK, type Plant, restoreState, startSection, type State } from '../src/engine/pwr-only';
import { PRESSURE_LIMIT } from '../src/engine/constants';
import { boilingMargin, rangeEnd } from '../src/engine/state';
import { SAMPLES } from '../src/samples';
import { changed, isDeepFrozen, type Json, plantOf, put, randomNumbers } from './helpers';
import { productRecords } from './records';

const steady = plantOf(changed(put('schedule', [])));
const base = initialState(steady);
/** URL を通したのと同じく、文字にして読み戻した値。済んだ予定の数は渡さない */
const sent = (state: State): Json => {
  const json: Json = JSON.parse(JSON.stringify(state));
  delete json.applied;
  return json;
};
const pass = (state: Json, plant = steady): boolean => restoreState(plant, state) !== null;

describe('外から来た状態の検査（SHR-02、AD-27）', () => {
  it.each([1, 2, 3])('種 %d: 製品の記録を断らない。直前の記録とつながり、できごとと収支も同じになる（SHR-01・SHR-04）', (seed) => {
    const seen = { start: 0, control: 0, section: 0, scram: 0, end: 0 };
    productRecords(seed, 400, (plant, before, record) => {
      const [state, earlier] = [restoreState(plant, sent(record.state)), restoreState(plant, sent(before))];
      if (!state || !earlier) throw new Error(`断った: ${JSON.stringify(record)}`);
      if (JSON.stringify(state) !== JSON.stringify(record.state)) expect(state).toStrictEqual(record.state);
      expect(isDeepFrozen(state)).toBe(true);
      const session = createSession(plant, { opening: { state, before: earlier } });
      expect([session.droppedBefore, session.oldest, session.latest, session.current.position]).toEqual([false, 0, 1, 1]);
      const { position: _, ...rest } = record;
      expect(session.current).toStrictEqual({ position: 1, ...rest });
      // 直前が定義の初めの状態なら、始まりから動かした履歴と同じ（5.3 の 4）
      const isStart = JSON.stringify(earlier) === JSON.stringify(initialState(plant));
      expect(session.record(0)).toStrictEqual({ position: 0, cause: { kind: isStart ? 'initial' : 'opened' }, state: earlier, events: [], energy: null });
      if (isStart) seen.start += 1;
      seen[record.cause.kind as 'control' | 'section'] += 1;
      if (record.events.some(({ kind }) => kind === 'scram')) seen.scram += 1;
      if (rangeEnd(plant, state)) seen.end += 1;
    });
    expect(Math.min(seen.start, seen.control, seen.section, seen.scram, seen.end)).toBeGreaterThan(2);
  });

  it('1 つでも外れた値は断る。例外は出さない', () => {
    expect(pass(sent(base))).toBe(true);
    const wrong: Record<string, unknown[]> = {
      tick: [-1, 0.5, LAST_TICK + 1, Infinity],
      neutron: [0, -1, 10.1],
      precursors: [[], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 0], [1, 1, 1, 1, 1, 11], [1, 1, 1, 1, 1, null], [1, 1, 1, 1, 1, 1, 1], '111111'],
      decay: [[], Array(8).fill(1), [...Array(8).fill(1), -1]],
      fuel: [273, 3001],
      water: [273, 3001, 700],
      steamSide: [273, 3001],
      flow: [0, -0.1, 2.1, 1e-9],
      pressure: [0.9e6, 21e6],
      boilingPressure: [0, 15.6e6],
      reliefOpen: [true, 0, 'false'],
      rod: [-0.01, 1.01],
      load: [-0.01, 1.11],
      scram: [{ reason: 'manual' }, { reason: 'manual', tick: -1 }, { reason: 'manual', tick: 1 }, { reason: 'power?', tick: 0 }, { tick: 0 }, 'manual', false],
      controls: [{}, { ...base.controls, rod: 1.1 }, { ...base.controls, load: 1.2 }, { ...base.controls, pumpSpeed: 0.4 }, { ...base.controls, pump: 1 }, { ...base.controls, autoScram: 'yes' }],
    };
    // 計算しない実験では、無いことと `null` を同じとみなす（v1.0.0 の URL には、無い）
    wrong.slow = [{ iodine: 1, xenon: 1, boron: 800 }, 0];
    (wrong.controls as unknown[]).push({ ...base.controls, boron: 800 });
    // 自動の調整も、計算しない実験では、無いことと `null` を同じとみなす（DEF-18）
    wrong.rodControl = [{ usual: 0, way: 0 }, 0];
    (wrong.controls as unknown[]).push({ ...base.controls, rod: null });
    // 炉型は、URL には無い。あれば、原子炉と同じでなければ断る（DEF-11）
    wrong.type = ['bwr', null, 0];
    expect(Object.keys(wrong).sort()).toEqual(Object.keys(sent(base)).sort());
    for (const [name, values] of Object.entries(wrong)) {
      for (const value of [...values, Number.NaN, ...(['slow', 'type', 'rodControl'].includes(name) ? [] : [undefined]), '1', [], {}]) expect(pass({ ...sent(base), [name]: value }), `${name}: ${JSON.stringify(value)}`).toBe(false);
    }
    for (const value of [null, undefined, 1, 'x', [], {}]) expect(pass(value)).toBe(false);
  });

  it('数の列に抜けた所があれば断る。範囲の端にいて、読み出しに使われないときも（1C-06）', () => {
    const plant = plantOf(SAMPLES["rod-out-1"]);
    const edge = { ...sent(initialState(plant)), flow: 0.469 };
    const [precursors, decay] = [edge.precursors, edge.decay] as [number[], number[]];
    expect([pass(edge), rangeEnd(plant, restoreState(plant, edge)!) !== null]).toEqual([true, true]);
    for (const [name, list] of [['precursors', precursors], ['decay', decay]] as const) {
      for (const holes of [Array(list.length), list.map((x) => x), list.map((x) => x)].map((copy, i) => (i > 0 && delete copy[i === 1 ? 0 : copy.length - 1], copy))) {
        expect(holes).toHaveLength(list.length);
        expect(pass({ ...edge, [name]: holes }), name).toBe(false);
      }
    }
  });

  it('弁の境目と等しい圧力、とても小さい流量、時刻の上限は通す', () => {
    const { reliefOpen, reliefClose } = steady.pressurizer;
    expect([reliefOpen, reliefOpen + 1].map((pressure) => pass({ ...sent(base), pressure }))).toEqual([true, false]);
    expect([reliefClose, reliefClose - 1].map((pressure) => pass({ ...sent(base), pressure, reliefOpen: true }))).toEqual([true, false]);
    expect(pass({ ...sent(base), tick: LAST_TICK })).toBe(true);
    // 崩壊熱を無しにして止めると、流量は減り続ける（1 日で 0.0002 ほど）
    const plant = plantOf(changed((json) => [put('schedule', [{ at: 1, set: { pump: false } }, { at: 2, set: { scram: true } }]), put('core.decayHeat', false)].forEach((change) => change(json))));
    const session = createSession(plant);
    while (session.current.state.flow > 0.001 && session.latest < 30) session.step(600);
    const { state } = session.current;
    expect(state.flow).toBeLessThan(0.001);
    expect(restoreState(plant, sent(state))).toStrictEqual(state);
  });

  it('範囲の端からの行き過ぎは、決めた幅まで（5.3 の 3）', () => {
    // 圧力の上限と弁の境目では、弁が開いているほうだけを見る
    const over = (excess: number) => pass({ ...sent(base), pressure: PRESSURE_LIMIT + excess, reliefOpen: true });
    expect([0, 0.04e6, 0.06e6].map(over)).toEqual([true, true, false]);
    const margin = (kelvin: number) => {
      let [low, high] = [base.water, base.water + 40];
      for (let i = 0; i < 60; i += 1) {
        const water = (low + high) / 2;
        if (boilingMargin(steady, { ...base, water }) > kelvin) low = water;
        else high = water;
      }
      return pass({ ...sent(base), water: high });
    };
    expect([1, -1, -3].map(margin)).toEqual([true, true, false]);
  });

  it('次の 1 刻みが計算できない組み合わせは断る（付録 B.5 の 1A-01）', () => {
    const starved = { ...sent(base), rod: 1, precursors: Array(6).fill(1e-20) };
    expect(advance(steady, { ...starved, applied: 0 }, 0.1)).toEqual({ kind: 'cannot-compute', reason: 'neutron' });
    expect(pass(starved)).toBe(false);
  });

  it('済んだ予定の数は、渡された値を使わず、時刻から求める（AD-15）', () => {
    const plant = plantOf(changed(put('schedule', [{ at: 1, set: { load: 95 } }, { at: 2, set: { load: 90 } }])));
    for (const [tick, applied] of [[0, 0], [200, 0], [201, 1], [400, 1], [401, 2]] as const) expect(restoreState(plant, { ...sent(base), tick, applied: 9 })?.applied).toBe(applied);
  });

  it('検査を通ったでたらめな状態から進めても、画面に出せない値にならない。計算できなくなれば、理由を出して止まる（ENG-07）', () => {
    const random = randomNumbers(7);
    const between = (low: number, high: number): number => low + (high - low) * random();
    const spread = (low: number, high: number): number => Math.exp(between(Math.log(low), Math.log(high)));
    const count = { passed: 0, refused: 0, failed: 0, advanced: 0 };
    const isFinite = (value: unknown): boolean => (typeof value === 'object' && value !== null ? Object.values(value).every(isFinite) : typeof value !== 'number' || Number.isFinite(value));
    while (count.passed < 400) {
      const pressure = between(11e6, 17.2e6);
      const tick = 200 * Math.floor(between(3, 1000));
      const state = restoreState(steady, {
        tick, neutron: spread(1e-10, 10), precursors: base.precursors.map(() => spread(1e-10, 10)), decay: base.decay.map(() => spread(1e-6, 10)),
        fuel: between(540, 1400), water: between(540, 615), steamSide: between(500, 590), flow: spread(1e-3, 1.2),
        pressure, boilingPressure: Math.min(pressure, between(8e6, 17e6)), reliefOpen: pressure > 16.2e6, rod: random(), load: between(0, 1.1),
        scram: random() < 0.4 ? { reason: 'manual', tick: tick - between(0, 600) } : null,
        controls: { rod: random(), pump: random() < 0.6, pumpSpeed: between(0.5, 1.1), load: between(0, 1.1), autoScram: random() < 0.5 },
      });
      if (!state) {
        count.refused += 1;
        continue;
      }
      count.passed += 1;
      const seen = (now: State): void => { if (!isFinite(inspect(steady, now)) || !(now.flow > 0 && now.pressure > 0)) throw new Error(`おかしな値: ${JSON.stringify(now)}`); };
      const result = startSection(steady, state, 60, { onState: seen }).next();
      if (result?.kind === 'cannot-compute') count.failed += 1;
      if (result?.kind === 'advanced') count.advanced += 1;
    }
    expect(Math.min(count.refused, count.failed, count.advanced)).toBeGreaterThan(0);
  });
});

describe('途中から始める履歴（SHR-04、付録 B.5 の 1A-02・1A-03、B.6 の 1RA-01・1RA-02）', () => {
  const dropped = (plant: Plant, before: State, state: State): boolean => {
    const session = createSession(plant, { opening: { state, before } });
    const kind = JSON.stringify(state) === JSON.stringify(initialState(plant)) ? 'initial' : 'opened';
    if (session.droppedBefore) expect([session.latest, session.current]).toEqual([0, { position: 0, cause: { kind }, state, events: [], energy: null }]);
    return session.droppedBefore;
  };

  it('製品の記録になり得ない組は、直前の記録を捨てて、いまの状態だけで始める', () => {
    const count: Record<string, number> = {};
    productRecords(11, 250, (plant, before, { state, cause }) => {
      const { scram } = state;
      const wrong: Record<string, State | false | null> = {
        '同じ状態': before,
        '時刻が戻る': before.tick > 0 && { ...state, tick: before.tick - 1 },
        '1 時間では届かない': { ...state, tick: before.tick + 720_001 },
        '区間の途中の時刻': (count['区間の途中の時刻'] ?? 0) < 20 && { ...state, tick: before.tick + 120_001 },
        '目盛りでない時刻': cause.kind === 'section' && { ...state, tick: state.tick + 1 },
        '水の温度を 100 万分の 1 ずらす': { ...state, water: state.water * (1 + 1e-6) },
        'スクラムの時刻を 1 刻みずらす': scram && scram.tick >= 1 && { ...state, scram: { ...scram, tick: scram.tick - 1 } },
        '前からのスクラムの時刻を 0.0009 刻みずらす': before.scram && scram && { ...state, scram: { ...scram, tick: scram.tick - 0.0009 } },
        'スクラムの理由を替える': scram && { ...state, scram: { ...scram, reason: scram.reason === 'manual' ? 'power' : 'manual' } },
        'スクラムの後に棒の目標を変える': before.scram && { ...before, controls: { ...before.controls, rod: before.controls.rod === 0.5 ? 0.6 : 0.5 } },
        '時刻の合わない手動のスクラム': !before.scram && before.tick > 0 && { ...before, scram: { reason: 'manual', tick: before.tick - 1 } },
        '操作と一緒に、水の温度も変える': cause.kind === 'control' && { ...state, water: state.water + 1e-9 * state.water },
      };
      for (const [name, state_] of Object.entries(wrong)) {
        if (!state_) continue;
        count[name] = (count[name] ?? 0) + 1;
        if (!dropped(plant, before, state_)) throw new Error(`つながった: ${name} ${JSON.stringify([before, state_])}`);
      }
    });
    expect(Object.keys(count)).toHaveLength(12);
    expect(Math.min(...Object.values(count))).toBeGreaterThan(5);
  });

  it('つながるかは、いまの状態の時刻までの計算で決める。1 時間の区間の終わりまでは計算しない（SHR-04）', () => {
    let last = 0;
    const state = { ...sent(base), tick: 120_001 } as State;
    const session = createSession(steady, { opening: { state, before: base, watcher: { onTick: ({ tick }) => void (last = tick) } } });
    expect([session.droppedBefore, last]).toEqual([true, 120_001]);
  });

  it('いちばん古い記録が、定義の初めの状態なら、始まりとする。最後の桁の違いは許し、中身は渡された値のまま（SHR-01）', () => {
    const kindOf = (state: State): string => {
      const session = createSession(steady, { opening: { state } });
      expect(session.current.state).toBe(state);
      return session.current.cause.kind;
    };
    const near = { ...base, fuel: base.fuel + 5e-9, neutron: 1 + 5e-10 };
    expect([base, near].map(kindOf)).toEqual(['initial', 'initial']);
    const others: State[] = [{ ...base, tick: 1 }, { ...base, fuel: base.fuel + 1e-6 }, { ...base, neutron: 1 + 1e-6 }, { ...base, controls: { ...base.controls, load: 0.9 } }, { ...base, controls: { ...base.controls, autoScram: false } }];
    expect(others.map(kindOf)).toEqual(others.map(() => 'opened'));
    // 1 区間進めたものの、直前の記録でも同じ
    const session = createSession(steady, { opening: { state: near } });
    session.step(1);
    const { state } = session.current;
    expect(createSession(steady, { opening: { state, before: near } }).record(0).cause.kind).toBe('initial');
  });

  it('最後の桁が違うだけの状態はつながり、履歴には、渡された状態を入れる（SHR-01）', () => {
    const before = initialState(steady);
    const moved = createSession(steady);
    moved.control({ load: 0.9 });
    moved.step(1);
    const { state } = moved.current;
    const other: State = { ...state, fuel: state.fuel + 5e-10, neutron: state.neutron * (1 + 1e-10), decay: state.decay.map((amount) => amount * (1 - 1e-10)) };
    expect(dropped(steady, moved.record(1).state, other)).toBe(false);
    const session = createSession(steady, { opening: { state: other, before: moved.record(1).state } });
    expect(session.current.state).toBe(other);
    expect(session.current.energy).toEqual(moved.current.energy);
    expect(dropped(steady, before, other)).toBe(true);
  });

  it('範囲の端の両側を、許す差より小さい幅でまたいだら、つながらない（1RA-01）', () => {
    const plant = plantOf(changed((json) => [put('schedule', []), put('core.doppler', 0), put('core.moderator', 0), put('start.autoScram', false)].forEach((change) => change(json))));
    const from = (fuel: number): State => ({ ...initialState(plant), tick: 19, flow: 2, neutron: 5, precursors: Array(6).fill(5), fuel });
    const after = (fuel: number): State => {
      const result = startSection(plant, from(fuel), 0.1).next(1);
      if (result?.kind !== 'advanced') throw new Error('1 刻みで、目盛りに着くはず');
      return result.state;
    };
    let [low, high] = [1700, 1773];
    for (let i = 0; i < 80; i += 1) {
      const middle = (low + high) / 2;
      if (rangeEnd(plant, after(middle))) high = middle;
      else low = middle;
    }
    const [inside, reached] = [after(low), after(high)];
    expect([rangeEnd(plant, inside), rangeEnd(plant, reached)]).toEqual([null, 'fuel']);
    const shifted = (state: State, by: number): State => ({ ...state, fuel: state.fuel + by });
    expect([dropped(plant, from(low), inside), dropped(plant, from(high), reached)]).toEqual([false, false]);
    expect([dropped(plant, from(low), shifted(inside, 5e-9)), dropped(plant, from(high), shifted(reached, -5e-9))]).toEqual([true, true]);
    // 端の同じ側なら、同じ幅でもつながる
    expect([dropped(plant, from(low), shifted(inside, -5e-9)), dropped(plant, from(high), shifted(reached, 5e-9))]).toEqual([false, false]);
  });

  it('続きは、もとの履歴と同じ。Step Back で戻れ、Reset は、定義の初めの状態に戻す（STP-04・STP-10）', () => {
    const plant = plantOf(structuredClone(SAMPLES['pump-stop-1']));
    const session = createSession(plant);
    for (let i = 0; i < 12; i += 1) session.step(1);
    const { position } = session.current;
    const seen: State[] = [];
    const opened = createSession(plant, { opening: { state: session.current.state, before: session.record(position - 1).state, watcher: { onState: (state) => void seen.push(state) } } });
    expect([seen.at(0)?.tick, seen.at(-1)]).toEqual([session.record(position - 1).state.tick, session.current.state]);
    for (let i = 0; i < 5; i += 1) {
      session.step(60);
      opened.step(60);
      expect({ ...opened.current, position: 0 }).toStrictEqual({ ...session.current, position: 0 });
    }
    opened.seek(1);
    expect(opened.stepBack()).toBe(true);
    expect(opened.current.state).toBe(session.record(position - 1).state);
    expect(opened.stepBack()).toBe(false);
    opened.reset();
    expect([opened.oldest, opened.latest, opened.current.cause, opened.current.state]).toEqual([0, 0, { kind: 'initial' }, initialState(plant)]);
  });

  it('直前の記録が無くても、上限が 1 件でも、始められる', () => {
    const plant = plantOf(structuredClone(SAMPLES['rod-out-1']));
    const [before, state] = [0.1, 1].map((length) => advance(plant, initialState(plant), length as 0.1 | 1)).map((result) => (result.kind === 'advanced' ? result.state : base)) as [State, State];
    for (const none of [undefined, null]) {
      const session = createSession(plant, { opening: { state, before: none } });
      expect([session.latest, session.droppedBefore, session.current.cause]).toEqual([0, false, { kind: 'opened' }]);
    }
    const one = createSession(plant, { limit: 1, opening: { state, before } });
    expect([one.oldest, one.latest, one.current.state, one.current.events, one.current.energy, one.droppedBefore]).toEqual([1, 1, state, [], null, false]);
    expect(one.step(1)).toBeNull();
    expect(createSession(plant).droppedBefore).toBe(false);
  });
});
