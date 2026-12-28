import { describe, expect, it } from 'vitest';
import type { Advance, Plant, PlantEvent, SectionLength, State } from '../src/engine/pwr-only';
import { advance, initialState, inspect, isMajor, SECTION_LENGTHS } from '../src/engine/pwr-only';
import { currentReactivity } from '../src/engine/state';
import { changed, isDeepFrozen, type Json, plantOf, put } from './helpers';

/** 10 秒後の操作と、そのほかの変更で、原子炉を作る */
const plantWith = (schedule: unknown, ...others: ((json: Json) => void)[]): Plant => plantOf(changed((json) => [put('schedule', schedule), ...others].forEach((change) => change(json))));
const after10 = (set: object, ...others: ((json: Json) => void)[]): Plant => plantWith([{ at: 10, set }], ...others);

type Advanced = Extract<Advance, { kind: 'advanced' }>;
function step(plant: Plant, state: State, length: SectionLength): Advanced {
  const result = advance(plant, state, length);
  if (result.kind !== 'advanced') throw new Error(JSON.stringify(result));
  return result;
}
/** `seconds` 秒か、範囲の端まで、`lengths` の長さを順に繰り返して進める */
function run(plant: Plant, seconds: number, lengths: readonly SectionLength[], from = initialState(plant)) {
  let state = from;
  const sections: Advanced[] = [];
  while (state.tick < seconds * 200) {
    const result = advance(plant, state, lengths[sections.length % lengths.length] as SectionLength);
    if (result.kind === 'cannot-compute') throw new Error(result.reason);
    if (result.kind === 'at-end') break;
    sections.push(result);
    ({ state } = result);
  }
  return { state, sections, events: sections.flatMap(({ events }) => events) };
}
const at = ({ tick }: PlantEvent | State): number => tick / 200;
const named = (events: readonly PlantEvent[]): string[] => events.map((event) => `${event.kind}${'reason' in event ? ` ${event.reason}` : ''} ${at(event).toFixed(2)}`);

describe('1 区間（STP-01・STP-02、AD-14・AD-15）', () => {
  const idle = plantWith([]);

  it('次の目盛りまで進む。外れた時刻からでも、目盛りに戻る', () => {
    const start = initialState(idle);
    expect(SECTION_LENGTHS).toEqual([0.1, 1, 60, 600, 3600]);
    for (const length of SECTION_LENGTHS) expect(at(step(idle, start, length).state)).toBe(length);
    const off = { ...start, tick: 2226 }; // 11.13 秒
    expect(SECTION_LENGTHS.map((length) => at(step(idle, off, length).state))).toEqual([11.2, 12, 60, 600, 3600]);
  });

  it('大きなできごとは、その瞬間で終わる', () => {
    const plant = after10({ pump: false });
    const { sections } = run(plant, 60, [600]);
    expect(sections.map(({ state }) => at(state))).toEqual([10, 11.13, 600]);
    expect(named(sections[1]?.events ?? [])).toEqual(['scheduled 10.00', 'scram low-flow 11.13']);
    expect(sections[1]?.events[1]?.tick).toBeGreaterThan((sections[1]?.state.tick as number) - 1);
  });

  it('棒の到着と、逃がし弁が閉じたときは、終わらない', () => {
    expect(['rod-arrived', 'relief-close', 'scheduled'].map((kind) => isMajor({ kind } as PlantEvent))).toEqual([false, false, false]);
    const { sections } = run(after10({ rod: 17 }), 600, [600]);
    expect(sections.map(({ state }) => at(state))).toEqual([10, 600]);
    expect(named(sections[1]?.events ?? [])).toEqual(['scheduled 10.00', 'rod-arrived 15.70']);
  });

  it('予定の操作は、直前で区間を終え、次の区間の初めに入れる', () => {
    const plant = plantWith([{ at: 0.5, set: { load: 95 } }, { at: 0.7, set: { pumpSpeed: 100 } }]);
    const { sections } = run(plant, 1, [1]);
    expect(sections.map(({ state }) => at(state))).toEqual([0.5, 0.7, 1]);
    expect(sections.map(({ state }) => state.applied)).toEqual([0, 1, 2]);
    expect(sections.map(({ state }) => state.controls.load)).toEqual([1, 0.95, 0.95]);
    expect(sections[1]?.events).toEqual([{ kind: 'scheduled', tick: 100, change: { load: 0.95 }, skipped: [] }]);
  });

  it('範囲の端にいれば、理由を返し、進まない。操作しても同じ（PHY-11）', () => {
    const { state, events } = run(after10({ load: 100 }, put('start.power', 10)), 100, [1]);
    expect(named(events)).toEqual(['scheduled 10.00', 'scram low-pressure 25.02', 'range-end empty 26.51']);
    expect(advance(idle, state, 600)).toEqual({ kind: 'at-end', reason: 'empty' });
    expect(advance(idle, { ...state, controls: { ...state.controls, load: 0 } }, 0.1)).toEqual({ kind: 'at-end', reason: 'empty' });
  });
});

describe('予定のスクラムと、スクラムの後の予定（STP-08、AD-21）', () => {
  it('予定の手動スクラムは、その区間では終わらず、目盛りまで進む', () => {
    const { sections } = run(after10({ scram: true }), 60, [60]);
    expect(sections.map(({ state }) => at(state))).toEqual([10, 60]);
    expect(named(sections[1]?.events ?? [])).toEqual(['scheduled 10.00', 'scram manual 10.00']);
    expect(sections[1]?.state.scram).toEqual({ reason: 'manual', tick: 2000 });
  });

  it('棒の反応度は、スクラムした時刻から数えて入る（PHY-06）', () => {
    const plant = after10({ scram: true });
    const { sections } = run(plant, 13, [0.1]);
    const rodsAt = (seconds: number): number => currentReactivity(plant, sections.find(({ state }) => state.tick === seconds * 200)?.state as State).rods;
    expect(rodsAt(10)).toBe(0);
    expect(rodsAt(11.6)).toBeCloseTo(-0.04526 * 0.7296, 9);
    expect(rodsAt(12.3)).toBeCloseTo(-0.04526, 9);
  });

  it('スクラムの後は、制御棒とスクラムだけを入れず、入れなかったことを書く。ほかの項目は入れる', () => {
    const plant = plantWith([{ at: 1, set: { scram: true } }, { at: 2, set: { rod: 50, pumpSpeed: 90 } }, { at: 3, set: { scram: true } }, { at: 4, set: { rod: 0 } }]);
    const { state, events } = run(plant, 5, [1]);
    expect(events.filter(({ kind }) => kind === 'scheduled').map((event) => 'skipped' in event && event.skipped)).toEqual([[], ['rod'], ['scram'], ['rod']]);
    expect(events.filter(({ kind }) => kind === 'scram')).toHaveLength(1);
    expect(state.controls).toMatchObject({ rod: 0.2, pumpSpeed: 0.9 });
    expect([state.applied, state.scram?.tick, state.rod]).toEqual([4, 200, 0.2]);
  });

  it('予定の操作で自動スクラムを入れ直し、すぐ働いたら、1 刻みで終わる', () => {
    const plant = plantWith([{ at: 1, set: { pump: false } }, { at: 5, set: { autoScram: true } }], put('start.autoScram', false));
    const { sections } = run(plant, 5.001, [600]);
    const last = sections.at(-1);
    expect(last?.state.tick).toBe(1001);
    expect(last?.events).toEqual([{ kind: 'scheduled', tick: 1000, change: { autoScram: true }, skipped: [] }, { kind: 'scram', tick: 1000, reason: 'low-flow' }]);
  });
});

describe('進め方によらない（ENG-02〜ENG-04）', () => {
  const cases: [string, Plant, number][] = [
    ['ポンプ停止', after10({ pump: false }), 660],
    ['負荷 30%（弁が何度も開閉する）', after10({ load: 30 }), 120],
    ['3 つの予定', plantWith([{ at: 0.3, set: { rod: 15 } }, { at: 5, set: { load: 90, pumpSpeed: 95 } }, { at: 61.5, set: { scram: true } }]), 120],
    ['10% から負荷 100%（範囲の端）', after10({ load: 100 }, put('start.power', 10)), 60],
  ];

  it.each(cases)('%s: 0.1 秒・1 秒・1 分と、混ぜた進め方で、状態と読み出す値がビットまで同じ、できごとが同じ', (_, plant, seconds) => {
    const base = run(plant, seconds, [0.1]);
    const made = base.sections.reduce((sum, { energy }) => sum + energy.fission + energy.decay, 0);
    for (const lengths of [[1], [60], [0.1, 60, 1, 1, 0.1]] as const) {
      const other = run(plant, seconds, lengths);
      expect(other.state).toStrictEqual(base.state);
      expect(inspect(plant, other.state)).toStrictEqual(inspect(plant, base.state));
      expect(other.events).toStrictEqual(base.events);
      // 収支は、足す順が違うので、ビットまでは同じにならない。上限は PHY-07 と同じで、実際に出た熱から決める
      for (const key of ['fission', 'decay', 'turbine', 'dump', 'fuel', 'water', 'steamSide'] as const) {
        const [a, b] = [base, other].map(({ sections }) => sections.reduce((sum, { energy }) => sum + energy[key], 0)) as [number, number];
        expect(Math.abs(a - b), key).toBeLessThan(Math.max(100, made * 1e-6));
      }
    }
  });

  it('同じ操作を 2 回行うと、ビットまで同じ', () => {
    expect(run(after10({ load: 30 }), 60, [1])).toStrictEqual(run(after10({ load: 30 }), 60, [1]));
  });

  it('返す値は中まで凍結してあり、1,000 区間進めても、前の状態は変わらない', () => {
    const plant = after10({ pump: false });
    const first = initialState(plant);
    expect(isDeepFrozen(first)).toBe(true);
    const { sections } = run(plant, 15, [0.1]);
    const kept = sections[105] as Advanced;
    const copy = structuredClone(kept);
    expect(sections.every((section) => isDeepFrozen(section))).toBe(true);
    run(plant, 115, [0.1], kept.state);
    expect(kept).toStrictEqual(copy);
    expect(first).toStrictEqual(initialState(plant));
  });
});

describe('エネルギーの収支（PHY-07、P10）', () => {
  it.each([
    ['定格', after10({ autoScram: true })],
    ['棒 17%', after10({ rod: 17 })],
    ['負荷 30%', after10({ load: 30 })],
    ['ポンプ停止', after10({ pump: false })],
    ['崩壊熱なし・ポンプ停止（0A-02）', after10({ pump: false }, put('core.decayHeat', false))],
    ['崩壊熱なし・負荷 0%', after10({ load: 0 }, put('core.decayHeat', false))],
  ])('%s: 10 分の区間を続けても、残りは、出た熱の 100 万分の 1 か 100 J 以下', (_, plant) => {
    for (const { energy } of run(plant, 3600, [600]).sections) {
      const produced = energy.fission + energy.decay;
      expect(Math.abs(energy.residual)).toBeLessThan(Math.max(100, produced * 1e-6));
      expect(energy.residual).toBeCloseTo(produced - energy.turbine - energy.dump - energy.fuel - energy.water - energy.steamSide, 0);
    }
  });

  it('定格の 1 分は、核分裂 167.8 GJ と崩壊熱 12.2 GJ を、すべてタービンが使う', () => {
    const { energy } = step(plantWith([]), initialState(plantWith([])), 60);
    expect(energy.fission / 1e9).toBeCloseTo(180 * 0.93229, 6);
    expect(energy.decay / 1e9).toBeCloseTo(180 * 0.06771, 6);
    expect(energy.turbine / 1e9).toBeCloseTo(180, 6);
    expect(energy.dump).toBe(0);
  });
});

describe('動きの全体（PHY-08〜PHY-10、付録 A.3）', () => {
  // 試作で確かめた、操作ごとのできごとと時刻（s）
  it.each([
    ['棒 50%', after10({ rod: 50 }), 100, ['scram low-pressure 45.94']],
    ['負荷 0%', after10({ load: 0 }), 100, ['relief-open 15.91', 'scram high-pressure 22.35', 'relief-close 24.60']],
    ['ポンプ停止', after10({ pump: false }), 100, ['scram low-flow 11.13']],
    ['ポンプの速さ 80%', after10({ pumpSpeed: 80 }), 100, ['scram low-flow 14.05']],
    ['棒 17%、係数 0', after10({ rod: 17 }, put('core.doppler', 0), put('core.moderator', 0)), 100, ['scram power 14.94']],
    ['50% から負荷 100%', after10({ load: 100 }, put('start.power', 50)), 100, ['scram low-pressure 42.08']],
  ])('%s', (_, plant, seconds, expected) => {
    expect(named(run(plant, seconds, [60]).events).slice(1)).toEqual(expected);
  });

  it.each([100, 75, 50, 25, 10])('出力 %d% の釣り合いは、600 秒後のずれが 10 億分の 1 以下で、できごとも無い（DEF-04）', (power) => {
    const plant = plantWith([], put('start.power', power));
    const start = initialState(plant);
    const { state, events } = run(plant, 600, [600]);
    expect(events).toEqual([]);
    for (const key of ['neutron', 'fuel', 'water', 'steamSide', 'flow', 'pressure', 'boilingPressure', 'load'] as const) expect(Math.abs(state[key] / start[key] - 1), key).toBeLessThan(1e-9);
    // 反応度の 3 つの内訳のずれは、どれも 0.001 pcm 以下（TST-02）
    for (const part of Object.values(currentReactivity(plant, state))) expect(Math.abs(part)).toBeLessThan(1e-8);
  });

  it('スクラムの 1 時間後まで、2 次側は 292 ℃ 付近、圧力は 15.5 MPa へ落ち着く（PHY-05・PHY-08）', () => {
    const { state } = run(after10({ scram: true }), 3610, [600]);
    expect(state.steamSide - 273.15).toBeGreaterThan(291);
    expect(state.steamSide - 273.15).toBeLessThan(293);
    expect(state.pressure / 1e6).toBeCloseTo(15.5, 2);
    expect(state.load).toBe(0);
  });
});
