// 沸騰水型の定義の検査と、原子炉への換算（DEF-02・DEF-03・DEF-04・DEF-11・DEF-13・DEF-14、PHY-23。設計書 7.3）
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initialState, inspect, parsePlant } from '../../src/engine';
import { boilingPoint, rodShare } from '../../src/engine/constants';
import { compileBwr, shutdownReactivity } from '../../src/engine/definition/bwr-compile';
import type { BwrDefinition } from '../../src/engine/definition/bwr-types';
import { BWR_CONTROL_RANGES, BWR_SHAPE } from '../../src/engine/definition/bwr-ranges';
import { isDeepFrozen, type Json, keysIn, problems, put, slowItems } from '../helpers';
import { bwr, bwrJson, cornerOf, type Put, standard } from './helpers';

const broken = (...changes: readonly Put[]): string[] => problems(bwrJson(...changes));
const messageOf = (json: Json): string => {
  const result = parsePlant(json);
  return result.ok ? '' : result.diagnostics.map(({ message }) => message).join('\n');
};

describe('項目（DEF-11）', () => {
  it('標準の定義を読める。設計書 7.3 の例と同じ', () => {
    expect(problems(standard())).toEqual([]);
    const design = readFileSync(new URL('../../docs/architecture.md', import.meta.url), 'utf8');
    const examples = [...design.matchAll(/```json\n([\s\S]*?)```/g)].map(([, text]) => text as string).filter((text) => text.includes('"type": "bwr"'));
    expect(examples.map((text) => JSON.parse(text) as Json)).toEqual([standard()]);
  });

  it('項目が 1 つ無くても、1 つ多くても、場所を挙げて断る', () => {
    for (const [group, fields] of Object.entries(standard() as Record<string, unknown>)) {
      if (['format', 'version', 'type'].includes(group)) continue;
      expect(broken([group, undefined]), group).toEqual([`error ${group}`]);
      if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) continue;
      for (const key of Object.keys(fields)) expect(broken([`${group}.${key}`, undefined]), `${group}.${key}`).toEqual([`error ${group}.${key}`]);
      expect(broken([`${group}.extra`, 1])).toEqual([`error ${group}.extra`]);
      for (const value of [null, 1, 'x', [], true]) expect(broken([group, value]), `${group}: ${JSON.stringify(value)}`).toEqual([`error ${group}`]);
    }
  });

  it('加圧水型の項目と操作を書くと、知らない項目として断る', () => {
    for (const [path, value] of [['primary', {}], ['pressurizer', {}], ['secondary', {}], ['core.moderator', -20], ['core.filmShare', 0.05], ['rods.scramWorth', 4526], ['trips.flow', 90], ['trips.lowPressure', 12.96]] as const) expect(broken([path, value]), path).toEqual([`error ${path}`]);
    for (const [key, value] of [['pump', false], ['pumpSpeed', 100], ['load', 90], ['boron', 800]] as const) {
      const json = bwrJson(['schedule', [{ at: 1, set: { [key]: value } }]]);
      expect([problems(json), messageOf(json)], key).toEqual([[`error schedule[0].set.${key}`], '知らない項目です。']);
    }
  });

  it('加圧水型の定義に、沸騰水型の操作を書くと、断る', () => {
    const pwr = JSON.parse(/```json\n([\s\S]*?)```/.exec(readFileSync(new URL('../../docs/architecture.md', import.meta.url), 'utf8'))?.[1] ?? '') as Json;
    for (const [key, value] of [['flow', 60], ['valve', 95], ['valve', null]] as const) {
      const json = structuredClone(pwr);
      put('schedule', [{ at: 1, set: { [key]: value } }])(json);
      expect(problems(json), key).toEqual([`error schedule[0].set.${key}`]);
    }
  });

  it('キセノンとホウ素は、書き誤りではなく「未対応」と返す（Q27、DEF-08）', () => {
    const { xenon, boron } = slowItems() as { xenon: Json; boron: Json };
    expect(broken(['xenon', xenon], ['boron', boron])).toEqual(['unsupported xenon', 'unsupported boron']);
    expect(broken(['xenon', xenon])).toEqual(['unsupported xenon']);
    expect(broken(['boron', 1])).toEqual(['unsupported boron']);
    // ほかに書き誤りがあれば、それも知らせる
    expect(broken(['boron', boron], ['core.void', 101])).toEqual(['error core.void', 'unsupported boron']);
  });
});

/** 設計書 7.3 の表。書いていない数は、標準の値だけ */
const FREE: readonly (readonly [path: string, low: number, high: number])[] = [
  ['core.void', -150, 100],
  ['core.doppler', -5, 0],
  ['core.fuelTemperature', 617.2, 782.8],
  ['core.fuelHeatCapacity', 45.6, 68.4],
  ['core.slip', 1.064, 1.596],
  ['core.voidDelay', 0.56, 0.84],
  ['core.voidCollapse', 1.04, 1.56],
  ['rods.worth', 8000, 12_000],
  ['vessel.water', 168, 252],
  ['vessel.steam', 224, 336],
  ['vessel.mixing', 0.8, 1.2],
  ['turbine.valveDelay', 0.24, 0.36],
  ['start.power', 10, 100],
];

describe('値の範囲（DEF-07・DEF-13・DEF-14）', () => {
  it.each(FREE)('%s は、%d から %d まで', (path, low, high) => {
    for (const value of [low, (low + high) / 2, high]) expect(broken([path, value]), String(value)).toEqual([]);
    const step = (high - low) * 1e-6;
    for (const value of [low - step, high + step, Number.NaN, Infinity, String(low), null]) expect(broken([path, value]), String(value)).toEqual([`error ${path}`]);
  });

  it('ほかの数は、標準の値だけ。表と、製品の範囲が、同じ項目を挙げている', () => {
    const json = standard() as Record<string, Record<string, unknown>>;
    const fixed: string[] = [];
    for (const [group, ranges] of BWR_SHAPE.groups) {
      for (const [key, { min, max }] of Object.entries(ranges)) {
        const path = `${group}.${key}`;
        const row = FREE.find(([name]) => name === path);
        expect([min, max], path).toEqual(row ? row.slice(1) : [json[group]?.[key], json[group]?.[key]]);
        if (!row) fixed.push(path);
      }
    }
    expect(fixed).toHaveLength(19);
    for (const path of fixed) {
      const [group, key] = keysIn(path) as [string, string];
      const value = json[group]?.[key] as number;
      expect(broken([path, value * 1.0001]), path).toEqual([`error ${path}`]);
    }
  });

  it('予定の操作。弁は、数か `null`。`null` は、ほかの項目では使えない（STP-15、AD-44）', () => {
    const set = (key: string, value: unknown): string[] => broken(['schedule', [{ at: 1, set: { [key]: value } }]]);
    for (const [key, low, high] of [['rod', 0, 100], ['flow', 60, 102], ['valve', 0, 110]] as const) {
      expect(BWR_CONTROL_RANGES[key]).toEqual({ min: low, max: high });
      for (const value of [low, high]) expect(set(key, value), `${key} ${value}`).toEqual([]);
      for (const value of [low - 0.01, high + 0.01, '80', undefined]) expect(set(key, value), `${key} ${String(value)}`).toEqual([`error schedule[0].set.${key}`]);
    }
    expect([set('valve', null), set('rod', null), set('flow', null), set('autoScram', null)]).toEqual([[], ['error schedule[0].set.rod'], ['error schedule[0].set.flow'], ['error schedule[0].set.autoScram']]);
    expect(messageOf(bwrJson(['schedule', [{ at: 1, set: { valve: 'auto' } }]]))).toBe('数か null にしてください。');
    expect(set('scram', true)).toEqual([]);
    expect(broken(['schedule', [{ at: 1, set: { scram: true, valve: null } }]])).toEqual(['error schedule[0].set']);
    expect(bwr(['schedule', [{ at: 1, set: { valve: null, flow: 60, rod: 14.5 } }, { at: 2.5, set: { valve: 95 } }]]).schedule).toEqual([{ tick: 200, change: { valve: null, flow: 0.6, rod: 0.145 } }, { tick: 500, change: { valve: 0.95 } }]);
  });
});

describe('原子炉への換算（ENG-06・DEF-04）', () => {
  it('手で換算した値と比べる', () => {
    const plant = bwr(['schedule', standard().schedule]);
    const { rated, reactivity, bubbles, vessel, turbine } = plant;
    expect(isDeepFrozen(plant)).toBe(true);
    expect([plant.type, plant.slow, plant.ticksPerSecond, plant.tickSeconds, plant.flowRate, plant.trips]).toEqual(['bwr', null, 200, 0.005, 0.01, { power: 1.18, highPressure: 7.29e6 }]);
    expect(rated).toEqual({ power: 3e9, electric: 1e9, pressure: 7.03e6 });
    const close = (value: number, expected: number): void => expect(Math.abs(value / expected - 1)).toBeLessThan(1e-12);
    close(reactivity.doppler, -1.8e-5);
    close(reactivity.void, -0.1); // 1% で −100 pcm = −0.001
    close(reactivity.rodWorth, 0.1);
    close(reactivity.rodRate, 1 / 190);
    expect(bubbles).toEqual({ exitQuality: 0.129, slip: 1.33, delay: 0.7, collapse: 1.3 / 1e6 });
    close(vessel.fuelCapacity, 57e6);
    close(vessel.steamCapacity, 2458.4); // 280 m³ × 8.78 MJ/(m³·MPa)
    close(vessel.waterCapacity, 10_794); // 210 t × 51.4 MJ/(t·MPa)
    close(vessel.mixing, 2458.4);
    close(vessel.reliefFlow, 2.04e9);
    // 700 ℃ と、7.03 MPa の沸点（286.12 ℃）の差で、3,000 MW が流れる
    expect(vessel.fuelResistance * 3e9).toBeCloseTo(700 - 286.12, 1);
    close(turbine.closed, 6.823e6);
    close(turbine.band, 0.207e6);
    expect(turbine).toMatchObject({ valveDelay: 0.3, valveRate: 0.0025, valveMax: 1.1, bypass: 7.5e8 });
    expect(plant.kinetics.generationTime).toBeCloseTo(45e-6, 12);
    expect(plant.schedule).toEqual([{ tick: 2000, change: { flow: 0.6 } }]);
  });

  it('始めは、釣り合っている。どの始めの出力でも、弁・圧力・燃料・泡の式が成り立つ（PHY-17・PHY-19・PHY-20）', () => {
    for (const power of [100, 75, 50, 25, 10]) {
      const plant = bwr(['start.power', power]);
      const state = initialState(plant);
      const share = power / 100;
      expect(isDeepFrozen(state)).toBe(true);
      expect(state.pressure / 1e6).toBeCloseTo(6.823 + 0.207 * state.valve, 9); // 圧力の調整の目標
      expect((state.valve * state.pressure) / 7.03e6).toBeCloseTo(share, 12); // 弁を通る蒸気
      expect(state).toMatchObject({ type: 'bwr', tick: 0, neutron: share, flow: 1, rod: 0.15, scram: null, slow: null, applied: 0, boilingPressure: state.pressure, controls: { rod: 0.15, flow: 1, valve: null, autoScram: true } });
      const readings = inspect(plant, state);
      expect(readings.fuelToWater / 3e9).toBeCloseTo(share, 12);
      expect(readings.void).toBe(readings.balancedVoid);
      expect(readings.reactivity).toEqual({ rods: 0, doppler: -0, void: -0, total: 0 });
      expect([readings.electric / 1e9, readings.exitQuality]).toEqual([expect.closeTo(share, 12), expect.closeTo(0.129 * share, 12)]);
    }
    const state = initialState(bwr());
    expect([state.valve, state.pressure / 1e6, state.void]).toEqual([expect.closeTo(1, 12), expect.closeTo(7.03, 12), expect.closeTo(0.354, 3)]);
  });

  it('1 秒の刻みの数は、10 の倍数だけ', () => {
    const { definition } = bwr();
    for (const count of [0, -10, 15, 200.5]) expect(() => compileBwr(definition, count)).toThrow(RangeError);
    expect(compileBwr(definition, 1600).tickSeconds).toBe(1 / 1600);
  });
});

describe('停止の余裕（PHY-23、P62）', () => {
  /** 手で書いた式。棒が全部入った分、燃料が 6.0 MPa の沸点まで冷えた分、泡が全部つぶれた分（pcm） */
  const bound = (...changes: readonly Put[]): number => {
    const json = bwrJson(...changes) as Record<string, Record<string, number>>;
    const start = initialState(compileBwr(json as unknown as BwrDefinition)); // 検査を通さずに作る
    const rods = -(json.rods?.worth ?? 0) * (1 - rodShare(0.15));
    const doppler = (json.core?.doppler ?? 0) * (boilingPoint(6e6) - start.fuel);
    return rods + doppler + Math.max(0, -(json.core?.void ?? 0) * start.void * 100);
  };

  it('式の値が、手で書いた式と、設計書 7.3 の数に合う', () => {
    const cases: [number, ...Put[]][] = [
      [-5479],
      [-2349, ['core.void', -150], ['core.doppler', -5]],
      [572, ['rods.worth', 8000], ['core.void', -150], ['core.doppler', -5], ['core.fuelTemperature', 782.8], ['core.slip', 1.064]],
      [-5294, ['rods.worth', 8000], ['core.void', 25], ['core.doppler', -5], ['core.fuelTemperature', 782.8], ['core.slip', 1.064]],
    ];
    for (const [expected, ...changes] of cases) {
      const value = shutdownReactivity(compileBwr(bwrJson(...changes))) * 1e5;
      expect(Math.abs(value - bound(...changes)), JSON.stringify(changes)).toBeLessThan(1e-6);
      expect(Math.abs(value - expected), JSON.stringify(changes)).toBeLessThan(1);
    }
  });

  it('臨界に戻る組を断る（付録 F.5）。場所は `rods.worth` で、値と、止まり続けられないことを書く', () => {
    const json = bwrJson(['rods.worth', 8000], ['core.void', -150], ['core.doppler', -5], ['core.fuelTemperature', 782.8], ['core.slip', 1.064], ['core.decayHeat', false]);
    expect(problems(json)).toEqual(['error rods.worth']);
    expect(messageOf(json)).toMatch(/止まり続けられません.*最大 57\d\.\d pcm.*-500 pcm 以下/);
    // ほかの誤りがあれば、そちらだけを知らせる
    put('core.slip', 1)(json);
    expect(problems(json)).toEqual(['error core.slip']);
  });

  it('−500 pcm の、すぐ手前は通し、すぐ先は断る', () => {
    const changes = (worth: number): Put[] => [['rods.worth', worth], ['core.void', -150], ['core.doppler', -5], ['core.fuelTemperature', 782.8], ['core.slip', 1.064]];
    let [low, high] = [8000, 12_000]; // 断る値と、通る値
    expect([broken(...changes(low)), broken(...changes(high))]).toEqual([['error rods.worth'], []]);
    for (let i = 0; i < 40; i += 1) {
      const middle = (low + high) / 2;
      if (broken(...changes(middle)).length > 0) low = middle;
      else high = middle;
    }
    expect([low, high].map((worth) => bound(...changes(worth)))).toEqual([expect.closeTo(-500, 6), expect.closeTo(-500, 6)]);
    expect(high - low).toBeLessThan(1e-6);
  });

  it('画面で選べる係数の四隅と、±20% の 4,096 通りは、断らない', () => {
    for (const bubbles of [-150, 100]) for (const doppler of [-5, 0]) for (const power of [10, 100]) for (const isOn of [true, false]) expect(broken(['core.void', bubbles], ['core.doppler', doppler], ['start.power', power], ['core.decayHeat', isOn])).toEqual([]);
    let highest = -Infinity;
    for (let index = 0; index < 4096; index += 1) {
      const result = parsePlant(bwrJson(...cornerOf(index)));
      if (!result.ok || result.plant.type !== 'bwr') throw new Error(`${index}: 断った`);
      highest = Math.max(highest, shutdownReactivity(result.plant) * 1e5);
    }
    expect(highest).toBeCloseTo(-2042, -1);
  });
});
