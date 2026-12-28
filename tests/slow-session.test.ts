// キセノンとホウ素を計算する実験の、区間・履歴・外から来た状態（STP-11・STP-13・SHR-02・SHR-04。設計書 6.6、AD-34・AD-37）
import { describe, expect, it } from 'vitest';
import { advance, createSession, initialState, inspect, isMajor, type Plant, type PlantEvent, restoreState, SECTION_LENGTHS, type SectionLength, startSection, type State } from '../src/engine';
import { compilePlant } from '../src/engine/definition/compile';
import type { SlowState } from '../src/engine/slow';
import { changed, isDeepFrozen, type Json, plantOf, put, slowJson } from './helpers';

/** 止めた後のキセノン（設計書 6.7）と、ホウ素を薄める実験の、予定の操作だけを写したもの */
const pit = plantOf(slowJson(10, put('schedule', [{ at: 10, set: { scram: true } }])));
const dilute = plantOf(slowJson(800, put('schedule', [{ at: 10, set: { boron: 790 } }])));
const quick = (plant: Plant): Plant => compilePlant(plant.definition, 10);
const amounts = ({ slow }: State): SlowState => slow as SlowState;
const told = (plant: Plant, events: readonly PlantEvent[]): string[] => events.map((event) => `${event.kind}${event.kind === 'rods-out' ? (event.isEnough ? ' +' : ' -') : ''} ${(event.tick / plant.ticksPerSecond).toFixed(1)}`);
/** URL を通したのと同じく、文字にして読み戻した値 */
const sent = (state: State): Json => JSON.parse(JSON.stringify(state));

/** 粗い刻みで `seconds` 秒まで進めた状態を、製品の刻みの状態に直す。何時間も先から始めるため */
function jump(plant: Plant, seconds: number): State {
  const session = createSession(quick(plant));
  while (session.current.state.tick < seconds * 10) if (session.step(60)) throw new Error('進めない');
  const { state } = session.current;
  const found = restoreState(plant, { ...state, tick: state.tick * 20, scram: state.scram && { ...state.scram, tick: state.scram.tick * 20 } });
  if (!found) throw new Error('断った');
  return found;
}
/** `end` 秒まで、同じ長さの区間で進める */
function walk(plant: Plant, from: State, end: number, length: SectionLength): { state: State; events: readonly PlantEvent[] } {
  let state = from;
  const events: PlantEvent[] = [];
  while (state.tick < end * plant.ticksPerSecond) {
    const result = advance(plant, state, length);
    if (result.kind !== 'advanced') throw new Error(result.kind);
    ({ state } = result);
    events.push(...result.events);
  }
  return { state, events };
}

describe('1 時間の区間（STP-11、ENG-04）', () => {
  it.each([
    ['ホウ素を薄める 1 時間', dilute, () => initialState(dilute), 3600],
    ['谷に入る前後', pit, () => jump(pit, 10_140), 10_800],
    ['谷を出る前後', pit, () => jump(pit, 56_580), 57_600],
  ] as const)('%s: 0.1 秒・1 秒・1 分・10 分の繰り返しと、状態もできごとも、ビットまで同じ', (_, plant, from, end) => {
    const start = from();
    const [whole, ...others] = [...SECTION_LENGTHS].reverse().map((length) => walk(plant, start, end, length));
    expect(told(plant, whole!.events).length).toBeGreaterThan(0);
    for (const other of others) expect(JSON.stringify(other)).toBe(JSON.stringify(whole));
    expect([whole!.state.tick, isDeepFrozen(whole!.state)]).toEqual([end * 200, true]);
  });

  it('崩壊熱を無しにして止めた後、1 時間の区間でも、標準の熱容量なら、収支の残りは 90 J まで（PHY-07、P40）', () => {
    // 出る熱がほとんど無く、水がゆっくり冷え続けると、丸め誤差がいつも同じ向きに出る。理論の上限は 90 J（付録 C.16）
    const plant = plantOf(slowJson(10, (json) => [put('core.decayHeat', false), put('schedule', [{ at: 1, set: { scram: true } }])].forEach((change) => change(json))));
    const session = createSession(plant);
    const rests = [...Array(7)].map(() => {
      session.step(3600);
      return Math.abs(session.current.energy!.residual);
    });
    expect(session.current.state.tick).toBe(5 * 3600 * 200); // 初めの 2 件は、予定の操作の直前と、スクラムの瞬間まで
    expect(Math.max(...rests)).toBeLessThan(90);
    expect(Math.max(...rests)).toBeGreaterThan(50);
  });

  it('目盛りは 3,600 秒の倍数。どの実験でも使える', () => {
    const fast = quick(plantOf(changed(put('schedule', []))));
    for (const plant of [fast, quick(plantOf(slowJson()))]) {
      const session = createSession(plant);
      session.step(60);
      session.step(3600);
      expect(session.current.state.tick).toBe(36_000);
    }
  });
});

describe('次のできごとまで（STP-03・STP-13、AD-34）', () => {
  it('谷の実験では、予定の直前、スクラム、谷に入る、谷を出る、24 時間の目盛り、の順に止まる', () => {
    const plant = quick(pit);
    const session = createSession(plant);
    const stops = [...Array(6)].map(() => {
      const { kind } = session.nextEvent();
      return `${kind} ${(session.current.state.tick / 10).toFixed(0)}: ${told(plant, session.current.events).join('、')}`;
    });
    expect(stops).toEqual(['scheduled 10: ', 'event 600: scheduled 10.0、scram 10.0', 'event 10191: rods-out - 10191.4', 'event 56635: rods-out + 56635.1', 'mark 86400: ', 'mark 172800: ']);

    // 10 分の Step の繰り返しと、記録がすべて同じ
    const other = createSession(plant);
    while (other.current.state.tick < 1_728_000) other.step(600);
    expect(other.latest).toBe(session.latest);
    for (let i = 0; i <= other.latest; i += 1) if (JSON.stringify(other.record(i)) !== JSON.stringify(session.record(i))) expect(other.record(i)).toEqual(session.record(i));
  });

  it('計算しない実験では、1 時間の目盛りのまま', () => {
    const session = createSession(quick(plantOf(changed(put('schedule', [])))));
    expect([session.nextEvent().kind, session.current.state.tick]).toEqual(['mark', 36_000]);
  });
});

describe('外から来た状態（SHR-02）', () => {
  const base = sent(initialState(dilute));
  const passes = (state: Json, plant = dilute): boolean => restoreState(plant, state) !== null;

  it('ヨウ素とキセノンは 0 より大きく 10 以下、濃度と目標は 1〜2,000 ppm', () => {
    const put3 = (slow: Json): Json => ({ ...base, slow: { ...base.slow, ...slow } });
    for (const slow of [{}, { iodine: 1e-9 }, { iodine: 10, xenon: 10 }, { boron: 800.5 }]) expect(passes(put3(slow)), JSON.stringify(slow)).toBe(true);
    for (const key of ['iodine', 'xenon']) for (const value of [0, -1, 10.1, Number.NaN, '1', null, undefined]) expect(passes(put3({ [key]: value })), `${key}: ${String(value)}`).toBe(false);
    for (const value of [0, 0.99, 2000.1, -1, Number.NaN, '800', null, undefined]) {
      expect(passes(put3({ boron: value })), `boron: ${String(value)}`).toBe(false);
      expect(passes({ ...base, controls: { ...base.controls, boron: value } }), `目標: ${String(value)}`).toBe(false);
    }
    for (const slow of [null, undefined, 1, [], {}]) expect(passes({ ...base, slow }), JSON.stringify(slow)).toBe(false);
    expect(passes({ ...base, controls: { ...base.controls, boron: 1 } })).toBe(true);
  });

  it('計算しない実験の状態と、取り違えない', () => {
    const fast = plantOf(changed(put('schedule', [])));
    expect([passes(sent(initialState(fast)), fast), passes(sent(initialState(fast))), passes(base, fast)]).toEqual([true, false, false]);
    expect(passes({ ...sent(initialState(fast)), slow: base.slow }, fast)).toBe(false);
  });
});

describe('直前の記録とのつながり（SHR-04、AD-37・P37）', () => {
  const dropped = (plant: Plant, before: State, state: State): boolean => createSession(plant, { opening: { state, before } }).droppedBefore;
  /** 1 刻みで目盛りに着く所から、1 刻み進めた状態 */
  const after = (plant: Plant, from: State): { state: State; events: readonly PlantEvent[] } => {
    const result = startSection(plant, from, 0.1).next(1);
    if (result?.kind !== 'advanced') throw new Error('1 刻みで、目盛りに着くはず');
    return result;
  };
  const shift = (state: State, by: number): State => ({ ...state, slow: { ...amounts(state), xenon: amounts(state).xenon * (1 + by) } });
  const isEnough = (state: State): boolean => inspect(pit, state).rodsOut >= 0;

  it('製品の記録は、谷に入る・出る区間も、ホウ素が着く区間も、つながる', () => {
    for (const [plant, from, kind] of [[pit, jump(pit, 10_140), 'rods-out'], [pit, jump(pit, 56_580), 'rods-out'], [dilute, jump(dilute, 360), 'boron-arrived']] as const) {
      const result = advance(plant, from, 60);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      expect(result.events.map((event) => event.kind)).toEqual([kind]);
      const opened = createSession(plant, { opening: { state: restoreState(plant, sent(result.state)) as State, before: restoreState(plant, sent(from)) } });
      expect([opened.droppedBefore, opened.current.events, opened.current.energy]).toEqual([false, result.events, result.energy]);
      expect(opened.current.state).toStrictEqual(result.state);
    }
    // 操作だけの記録
    const session = createSession(dilute);
    session.control({ boron: 1000 });
    expect(dropped(dilute, session.record(0).state, session.current.state)).toBe(false);
  });

  it.each([['谷に入る', 1], ['谷を出る', 1e-6]])('%s瞬間の両側を、許す差より小さい幅でまたいだら、つながらない', (_, iodine) => {
    const far = jump(pit, 7200);
    const from = (xenon: number): State => ({ ...far, tick: far.tick - 1, slow: { iodine, xenon, boron: 10 } });
    // キセノンが少なければ、1 刻みの後も「届く」。境を、最後の桁まで絞る
    let [low, high] = [1, 2];
    for (let i = 0; i < 80; i += 1) {
      const middle = (low + high) / 2;
      if (isEnough(after(pit, from(middle)).state)) low = middle;
      else high = middle;
    }
    const [enough, short] = [after(pit, from(low)), after(pit, from(high))];
    expect([isEnough(enough.state), isEnough(short.state)]).toEqual([true, false]);
    // どちらか片方だけで、またいだできごとが起きている
    expect([enough, short].map(({ events }) => events.filter(isMajor).length)).toEqual(iodine === 1 ? [0, 1] : [1, 0]);
    expect([dropped(pit, from(low), enough.state), dropped(pit, from(high), short.state)]).toEqual([false, false]);
    expect([dropped(pit, from(low), shift(enough.state, 5e-10)), dropped(pit, from(high), shift(short.state, -5e-10))]).toEqual([true, true]);
    // 境の同じ側なら、同じ幅でもつながる
    expect([dropped(pit, from(low), shift(enough.state, -5e-10)), dropped(pit, from(high), shift(short.state, 5e-10))]).toEqual([false, false]);
  });

  it('ホウ素が着いた記録を、着く前にずらすと、つながらない。着く前どうしなら、つながる', () => {
    const session = createSession(dilute);
    while (session.current.events.every(({ kind }) => kind !== 'boron-arrived')) session.step(session.current.state.tick < 72_000 ? 60 : 1);
    const [state, before] = [session.current.state, session.record(session.current.position - 1).state];
    const moved = (from: State, by: number): State => ({ ...from, slow: { ...amounts(from), boron: amounts(from).boron * (1 + by) } });
    expect([amounts(state).boron, dropped(dilute, before, state)]).toEqual([790, false]);
    expect([dropped(dilute, before, moved(state, 5e-10)), dropped(dilute, before, moved(state, -5e-10))]).toEqual([true, true]);
    const earlier = session.record(session.current.position - 2).state;
    expect(dropped(dilute, earlier, moved(before, 5e-10))).toBe(false);
  });

  it('制御棒が着いた記録も、同じ（v1.0.0 の実験でも。P37）', () => {
    const plant = plantOf(changed(put('schedule', [{ at: 1, set: { rod: 19 } }])));
    const session = createSession(plant);
    while (session.current.events.every(({ kind }) => kind !== 'rod-arrived')) session.step(1);
    const [state, before] = [session.current.state, session.record(session.current.position - 1).state];
    expect([state.rod, dropped(plant, before, state)]).toEqual([0.19, false]);
    for (const by of [9e-10, -9e-10]) expect(dropped(plant, before, { ...state, rod: state.rod + by })).toBe(true);
    const earlier = session.record(session.current.position - 2).state;
    expect(dropped(plant, earlier, { ...before, rod: before.rod + 9e-10 })).toBe(false);
  });

  it('3 つの量は割合で 10 億分の 1 まで、目標は等しくなければ、つながらない', () => {
    const session = createSession(dilute);
    for (let i = 0; i < 3; i += 1) session.step(60);
    const [state, before] = [session.current.state, session.record(session.current.position - 1).state];
    for (const key of ['iodine', 'xenon', 'boron'] as const) {
      const by = (share: number): State => ({ ...state, slow: { ...amounts(state), [key]: amounts(state)[key] * (1 + share) } });
      expect([dropped(dilute, before, by(5e-10)), dropped(dilute, before, by(3e-9))], key).toEqual([false, true]);
    }
    expect(dropped(dilute, before, { ...state, controls: { ...state.controls, boron: 790.0000001 } })).toBe(true);
  });
});
