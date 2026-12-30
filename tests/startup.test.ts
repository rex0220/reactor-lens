// 起動の原子炉の、定義・始めの状態・スクラム・操作（DEF-15・PHY-27・PHY-29・PHY-30・STP-17。設計書 8.3〜8.5）
import { describe, expect, it } from 'vitest';
import { parsePlant as parseAny } from '../src/engine';
import { type Change, initialState, inspect, type Plant, readStartup, type State, withControls } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';
import { firstTrip, stageOf } from '../src/engine/state';
import { SAMPLES } from '../src/samples';
import { bwrJson } from './bwr/helpers';
import { acting, isDeepFrozen, type Json, plantOf, problems, put, slowItems, standard, startupJson, USUAL_SAMPLE_IDS } from './helpers';
import { endOf, named, runTicks } from './run';

const pcm = (reactivity: number): number => reactivity * 1e5;
const plant = plantOf(startupJson());
const still = initialState(plant);
const reactivityOf = (of: Plant, state: State): number => inspect(of, state).reactivity.total;
/** 設計書 8.4 の式から、別に書いたもの。位置（%）までに入った、制御棒の効き目の割合 */
const share = (percent: number): number => percent / 100 - Math.sin((2 * Math.PI * percent) / 100) / (2 * Math.PI);

describe('起動の定義（DEF-15、設計書 8.3）', () => {
  const broken = (...changes: ((json: Json) => void)[]): string[] => problems(startupJson(...changes));

  it('違うのは、棒・スクラムの条件・始め方の 3 つの組だけ。1 つでも欠けるか、いままでの値なら断る', () => {
    expect(broken()).toEqual([]);
    const only: [string, number][] = [['start.critical', 42.6], ['start.rod', 100], ['rods.scramWorth', 3302], ['trips.startupPower', 25], ['trips.power', 118]];
    for (const [path, value] of only) for (const wrong of [value * 1.0001, 0, String(value), null, undefined]) {
      // `critical` が無ければ、いままでの定義として調べる
      if (path === 'start.critical' && wrong === undefined) expect(broken(put(path, wrong))).toEqual(['error rods.scramWorth', 'error trips.startupPower', 'error start.power', 'error start.rod']);
      else expect(broken(put(path, wrong)), `${path}: ${String(wrong)}`).toEqual([`error ${path}`]);
    }
    for (const path of ['start.load', 'trips.startup', 'rods.critical', 'critical']) expect(broken(put(path, 1))).toEqual([`error ${path}`]);
    // いままでの定義に、出力の条件だけを書いても、知らない項目
    const usual = standard();
    usual.trips.startupPower = 25;
    expect(problems(usual)).toEqual(['error trips.startupPower']);
  });

  it('始めの出力も書いてあれば、エラー。キセノンとホウ素、沸騰水型は「未対応」（DEF-08）', () => {
    const messages = (json: unknown): readonly string[] => {
      const result = parseAny(json);
      return result.ok ? [] : result.diagnostics.map(({ kind, where, message }) => `${kind} ${where} ${message}`);
    };
    expect(messages(startupJson(put('start.power', 100)))).toEqual(['error start.power "critical" と "power" は、どちらか片方だけを書いてください。']);
    const { xenon, boron } = slowItems();
    const slow = (key: string): string => `unsupported ${key} 起動の定義では、キセノンとホウ素を計算できません。`;
    expect(messages(startupJson(put('xenon', xenon), put('boron', boron)))).toEqual([slow('xenon'), slow('boron')]);
    expect(messages(startupJson(put('boron', boron)))).toEqual([slow('boron')]);
    // 沸騰水型では、ほかの項目の意味も分からないので、ここでやめる
    const boiling = ['unsupported start.critical 沸騰水型では、起動を計算できません。'];
    expect([messages(startupJson(put('type', 'bwr'))), messages(bwrJson(['start.critical', 42.6]))]).toEqual([boiling, boiling]);
    expect(messages(bwrJson(['xenon', xenon]))).toEqual(['unsupported xenon 沸騰水型では、キセノンとホウ素を計算できません。']);
  });

  it('予定の操作の負荷は、10% まで（STP-17）。ホウ素は書けない', () => {
    const at = 'schedule[0].set';
    const planned = (set: object): string[] => broken(put('schedule', [{ at: 10, set }]));
    for (const set of [{ load: 0 }, { load: 10 }, { rod: 0, load: 5, pump: false, pumpSpeed: 50, autoScram: false }, { scram: true }]) expect(planned(set), JSON.stringify(set)).toEqual([]);
    for (const load of [10.1, 100, -0.1]) expect(planned({ load }), String(load)).toEqual([`error ${at}.load`]);
    expect(planned({ boron: 800 })).toEqual([`error ${at}.boron`]);
  });

  it('いままでの定義は、いままでどおりに読む。起動だけの値は `null` で、反応度の 0 は始めの位置（DEF-16）', () => {
    for (const id of USUAL_SAMPLE_IDS) {
      const usual = plantOf(SAMPLES[id]);
      expect([usual.startup, usual.trips.startupPower, usual.reactivity.zeroRod, usual.start.load]).toEqual([null, null, usual.start.rod, usual.start.power]);
      expect(readStartup(usual, initialState(usual))).toBeNull();
    }
  });
});

describe('止まっている状態（DEF-15・PHY-26・PHY-27、設計書 8.4）', () => {
  it('反応度の 0 は臨界。棒の分は、始めの温度で臨界になる位置から数え、3 つの和が合計になる', () => {
    const { rods, doppler, moderator, xenon, boron, total } = inspect(plant, still).reactivity;
    expect([doppler + 0, moderator + 0, xenon, boron, total]).toEqual([0, 0, 0, 0, rods]); // −0 は 0 とみなす
    expect(pcm(total)).toBeCloseTo(4000 * (share(42.6) - share(100)), 8);
    expect(pcm(total)).toBeCloseTo(-2581.4, 1);
    // 棒を全部抜いたときの反応度も、同じ 0 から数える（PHY-16）
    expect(pcm(inspect(plant, still).rodsOut)).toBeCloseTo(4000 * share(42.6), 8);
    const moved = runTicks(acting([[1, { rod: 42, load: 5 }]]), 200).state;
    const parts = inspect(plant, moved).reactivity;
    expect(pcm(parts.rods)).toBeCloseTo(4000 * (share(42.6) - share(42)), 8);
    expect([Math.abs(pcm(parts.doppler)) > 1, Math.abs(pcm(parts.moderator)) > 1]).toEqual([true, true]);
    expect(parts.total).toBeCloseTo(parts.rods + parts.doppler + parts.moderator, 16);
  });

  it('源と釣り合う量から始まる。源は打ち消さない（AD-50）。温度と圧力は、負荷が無いときのもの。負荷は 0', () => {
    expect(plant.kinetics.sourceBalance).toBe(0);
    expect(still.neutron * 1e10).toBeCloseTo((1e-6 * 20e-6 * 1e10) / 0.025814484, 5);
    expect(still.neutron * 1e10).toBeCloseTo(7.748, 3);
    expect([still.precursors, still.decay]).toEqual([Array(6).fill(still.neutron), Array(9).fill(still.neutron)]);
    for (const temperature of [still.fuel, still.water, still.steamSide]) expect(temperature - 273.15).toBeCloseTo(291.7, 6);
    expect([still.pressure, still.rod, still.load, still.scram, still.reliefOpen]).toEqual([15.5e6, 1, 0, null, false]);
    expect(still.controls).toEqual({ rod: 1, pump: true, pumpSpeed: 1, load: 0, autoScram: true, boron: null });
    expect([isDeepFrozen(plant), plant.startup]).toEqual([true, { loadMax: 0.1 }]);
  });

  it('100 分おいても、中性子は 1,000 万分の 1 も動かない', () => {
    let far = 0;
    const { events } = runTicks(plant, 6000, ({ neutron }) => void (far = Math.max(far, Math.abs(neutron / still.neutron - 1))));
    expect(events).toEqual([]);
    expect(far).toBeLessThan(1e-7);
    expect(far).toBeGreaterThan(0);
  });

  it('係数と崩壊熱を変えても、始めの出力・温度・流量・圧力は同じ', () => {
    const { decay: _, ...expected } = still;
    for (const changes of [[put('core.doppler', 0), put('core.moderator', 0)], [put('core.doppler', -5), put('core.moderator', -40)], [put('core.decayHeat', false)]]) {
      const { decay, ...other } = initialState(plantOf(startupJson(...changes)));
      expect(other).toEqual(expected);
      expect([0, 9]).toContain(decay.length);
    }
  });
});

describe('スクラムと、範囲の端（PHY-29・PHY-30）', () => {
  it('核分裂の出力が 25% を超えたら働く。ちょうどでは働かない。118% も同時に超えていれば、わけは起動の条件', () => {
    const watched = (neutron: number) => ({ neutron, pressure: 15.5e6, flow: 1 });
    expect(firstTrip(plant, watched(0.2), watched(0.25))).toBeNull();
    expect(firstTrip(plant, watched(0.2), watched(0.3))).toEqual({ reason: 'startup-power', at: expect.closeTo(0.5, 12) as number });
    expect(firstTrip(plant, watched(1.3), watched(1.3))).toEqual({ reason: 'startup-power', at: 0 });
    // いままでの原子炉では、25% では働かず、118% のわけも変わらない
    const usual = plantOf(standard());
    expect(firstTrip(usual, watched(0.2), watched(0.3))).toBeNull();
    expect(firstTrip(usual, watched(1.3), watched(1.3))).toEqual({ reason: 'power', at: 0 });
  });

  it('係数がどちらも 0 なら、熱が出ても止まらず、25% でスクラムする。棒が落ちきると、臨界から 3,302 pcm 低い', () => {
    const run = acting([[10, { rod: 42 }]], put('core.doppler', 0), put('core.moderator', 0));
    let before = still;
    let peak = 0;
    const { state, events } = runTicks(run, 2520, (now) => {
      if (now.scram === null) before = now;
      peak = Math.max(peak, now.neutron);
    });
    expect(named(run, events)).toEqual(['scheduled 10.000', 'critical 119.060', 'rod-arrived 120.200', 'scram startup-power 2479.766']);
    expect(before.neutron).toBeLessThanOrEqual(0.25);
    expect(peak).toBeGreaterThan(0.25);
    expect(peak).toBeLessThan(0.26);
    expect(pcm(reactivityOf(run, state))).toBeCloseTo(-3302, 9);
    // スクラムの後は、段が戻っても、「臨界に届いた」は出ない
    expect(stageOf(run, runTicks(run, 5000).state)).toBe('below');
  });

  it('即発臨界の端は、臨界から数えて 650 pcm', () => {
    const run = acting([[10, { rod: 0, autoScram: false }]], put('core.doppler', 0), put('core.moderator', 0));
    let [before, last] = [still, still];
    const { events } = runTicks(run, 200, (now) => void ([before, last] = [last, now]));
    expect(endOf(events)).toBe('prompt');
    expect([pcm(reactivityOf(run, before)) < 650, pcm(reactivityOf(run, last)) >= 650]).toEqual([true, true]);
  });
});

describe('操作（STP-17、AD-53）', () => {
  const change = (value: Change) => withControls(plant, still, value);

  it('負荷は 10% まで。超えたら例外にする。いままでの原子炉では、110% まで', () => {
    expect([change({ load: 0.1 }).kind, change({ load: 0 }).kind, change({ load: 0.05, rod: 0.42 }).kind]).toEqual(['changed', 'unchanged', 'changed']);
    for (const load of [0.1001, 0.101, 1, 1.1, -0.01]) expect(() => change({ load }), String(load)).toThrow(RangeError);
    const usual = plantOf(standard());
    expect(withControls(usual, initialState(usual), { load: 1.1 }).kind).toBe('changed');
  });

  it('ほかの操作は、いままでと同じ。ホウ素は変えられない。スクラムの後は、棒を断る（STP-08）', () => {
    for (const value of [{ rod: 0 }, { pump: false }, { pumpSpeed: 0.5 }, { autoScram: false }, { scram: true }] as const) expect(change(value).kind, JSON.stringify(value)).toBe('changed');
    expect(() => change({ boron: 800 })).toThrow(RangeError);
    const { state } = change({ scram: true }) as { state: State };
    expect(withControls(plant, state, { rod: 0.42 })).toEqual({ kind: 'refused', reason: 'scrammed' });
  });

  it('原子炉と状態の炉型が違えば、例外にする', () => {
    expect(() => withControls({ ...plant, type: 'bwr' } as never, still as never, { rod: 0 } as never)).toThrow(TypeError);
  });
});

it('刻みを変えても、始めの状態と、できごとの時刻は変わらない（ENG-05）', () => {
  const { definition } = acting([[10, { rod: 42 }]]);
  const [usual, fine] = [200, 1600].map((ticks) => compilePlant(definition, ticks)) as [Plant, Plant];
  expect(initialState(fine)).toEqual(initialState(usual));
  const [a, b] = [usual, fine].map((each) => runTicks(each, 130).events.map(({ tick }) => tick / each.ticksPerSecond)) as [number[], number[]];
  expect(a).toHaveLength(3);
  for (const [i, tick] of a.entries()) expect(Math.abs(tick - b[i]!)).toBeLessThan(0.001);
});
