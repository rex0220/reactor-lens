// ヨウ素・キセノン・ホウ素の計算（PHY-12〜PHY-16・STP-12・STP-13。設計書 6.2〜6.5、AD-31〜AD-33）
import { describe, expect, it } from 'vitest';
import { advance, type Change, initialState, inspect, isMajor, type Plant, type PlantEvent, startSection, type State, stateAt, withControls } from '../src/engine/pwr-only';
import { rodShare } from '../src/engine/constants';
import { compilePlant, type Slow } from '../src/engine/definition/compile';
import { applyChange, currentReactivity, rangeEnd, rodsOut } from '../src/engine/state';
import { advanceSlow, balancedXenon, type SlowState, xenonRates } from '../src/engine/slow';
import { advanceTick } from '../src/engine/tick';
import { changed, type Json, plantOf, put, slowJson } from './helpers';

const HOUR = 3600;
const pcm = (reactivity: number): number => reactivity * 1e5;
/** `ticksPerSecond` を粗くした、計算する原子炉 */
const slowPlant = (boron = 800, change?: (json: Json) => void, ticksPerSecond = 200): Plant => compilePlant(plantOf(slowJson(boron, change)).definition, ticksPerSecond);
const slowOf = ({ slow }: Plant): Slow => slow as Slow;
const amounts = ({ slow }: State): SlowState => slow as SlowState;

const plant = slowPlant();
const start = initialState(plant);
function tick(state: State, on: Plant = plant) {
  const result = advanceTick(on, state);
  if (typeof result === 'string') throw new Error(result);
  return result;
}
const names = (events: readonly PlantEvent[]): string[] => events.map((event) => (event.kind === 'rods-out' ? `rods-out ${event.isEnough ? '+' : '-'}` : 'reason' in event ? `${event.kind} ${event.reason}` : event.kind));

/** 出力を決めて、3 つの量の式だけを進める。`each` に、刻みの終わりの秒と量を渡す */
function drift(on: Plant, from: SlowState, power: number, goal: number, hours: number, each: (seconds: number, now: SlowState, arrivedAt: number | null) => void = () => {}): SlowState {
  let now = from;
  const ticks = Math.round(hours * HOUR * on.ticksPerSecond);
  for (let i = 1; i <= ticks; i += 1) {
    const step = advanceSlow(slowOf(on), on.tickSeconds, now, power, goal);
    now = step.slow;
    each(i / on.ticksPerSecond, now, step.arrivedAt);
  }
  return now;
}

describe('ヨウ素とキセノン（PHY-12・PHY-13）', () => {
  const coarse = slowPlant(800, undefined, 10);
  const slow = slowOf(coarse);
  const worthAt = (power: number): number => 2850 * balancedXenon(slow, power);

  it('釣り合ったときの効き目は、NRC の教材の図 2.1-12 の値と 5% 以内で合う', () => {
    for (const [percent, figure] of [[100, 2840], [80, 2740], [50, 2390], [20, 1500], [10, 920]] as const) expect(Math.abs(worthAt(percent / 100) / figure - 1), `${percent}%`).toBeLessThan(0.05);
    expect(worthAt(1)).toBeCloseTo(2850, 9);
  });

  it.each([[1, 5040], [0.8, 4260], [0.5, 3050]])('出力 %d から止めた後の最大も、図 2.1-14 の値 %d pcm と 5% 以内で合う', (power, figure) => {
    let [highest, at] = [0, 0];
    drift(coarse, { iodine: power, xenon: balancedXenon(slow, power), boron: 800 }, 0, 800, 12, (seconds, { xenon }) => {
      if (xenon > highest) [highest, at] = [xenon, seconds / HOUR];
    });
    expect(Math.abs((2850 * highest) / figure - 1)).toBeLessThan(0.05);
    if (power === 1) expect([at > 7, at < 9]).toEqual([true, true]);
  });

  it('出力 0 では、2 つの指数関数の和の答えと、12 桁まで合う', () => {
    const [li, lx] = [Math.LN2 / (6.6 * HOUR), Math.LN2 / (9.1 * HOUR)];
    const [i0, x0] = [1, 1];
    const gain = slow.xenonDecay + slow.burnup;
    const exact = (t: number): number => x0 * Math.exp(-lx * t) + ((gain * slow.iodineShare * i0) / (lx - li)) * (Math.exp(-li * t) - Math.exp(-lx * t));
    for (const hours of [1, 8, 40]) {
      const now = drift(coarse, { iodine: i0, xenon: x0, boron: 800 }, 0, 800, hours);
      expect(Math.abs(now.iodine / Math.exp(-li * hours * HOUR) - 1), `ヨウ素 ${hours} 時間`).toBeLessThan(1e-9);
      expect(Math.abs(now.xenon / exact(hours * HOUR) - 1), `キセノン ${hours} 時間`).toBeLessThan(1e-9);
    }
  });

  it('4 つの内訳の和が、量の変わる速さになる。定格で釣り合えば、増える分と減る分が等しい（UI-15）', () => {
    const calm = xenonRates(slow, slow.start, 1);
    expect(calm.fromIodine + calm.fromFission).toBeCloseTo(calm.absorbed + calm.decayed, 18);
    expect([calm.fromIodine / calm.fromFission, calm.absorbed / calm.decayed]).toEqual([expect.closeTo(5.9 / 0.3, 9), expect.closeTo(3.3, 12)]);
    const from: SlowState = { iodine: 0.8, xenon: 1.3, boron: 800 };
    let [before, sum] = [from, 0];
    const after = drift(coarse, from, 0.4, 800, 1, (_, now) => {
      const [a, b] = [before, now].map((each) => xenonRates(slow, each, 0.4)).map(({ fromIodine, fromFission, absorbed, decayed }) => fromIodine + fromFission - absorbed - decayed) as [number, number];
      sum += ((a + b) / 2) * coarse.tickSeconds;
      before = now;
    });
    expect(sum).toBeCloseTo(after.xenon - from.xenon, 10);
  });

  it('画面へ渡す値: 増減の内訳は、いまの出力から求める。区間の途中の値にも、3 つの量が付く（UI-14・UI-15）', () => {
    const dim: State = { ...start, neutron: 0.5, slow: { iodine: 0.8, xenon: 1.2, boron: 700 } };
    const { fromIodine, fromFission, absorbed, decayed } = inspect(plant, dim).slow!.rates;
    // 定格で釣り合ったときの、増える分の合計は、自然に減る分の 4.3 倍
    const natural = Math.LN2 / (9.1 * HOUR);
    expect([fromIodine, fromFission, absorbed, decayed].map((value) => value / natural)).toEqual([4.3 * (5.9 / 6.2) * 0.8, 4.3 * (0.3 / 6.2) * 0.5, 3.3 * 0.5 * 1.2, 1.2].map((value) => expect.closeTo(value, 9) as number));
    const seen: (SlowState | null)[] = [];
    const states: (SlowState | null)[] = [];
    startSection(plant, applyChange(start, { boron: 790 }), 0.1, { onTick: ({ slow: now }) => void seen.push(now), onState: ({ slow: now }) => void states.push(now) }).next();
    expect([seen.length, seen[0], seen.at(-1)]).toEqual([21, start.slow, states.at(-1)]);
    expect(seen.at(-1)!.boron).toBeLessThan(800);
  });

  it('刻みを 10 倍細かくしても、8 時間後の差は、割合で 10 億分の 1 以下（ENG-05）', () => {
    const fine = slowPlant(800, undefined, 100);
    const from: SlowState = { iodine: 1, xenon: 1, boron: 800 };
    const [a, b] = [drift(coarse, from, 0.3, 700, 8), drift(fine, from, 0.3, 700, 8)];
    for (const key of ['iodine', 'xenon', 'boron'] as const) expect(Math.abs(a[key] / b[key] - 1), key).toBeLessThan(1e-9);
  });
});

describe('ホウ素の濃度（PHY-14、AD-32）', () => {
  const coarse = slowPlant(800, undefined, 10);
  const amount = (boron: number): SlowState => ({ iodine: 1, xenon: 1, boron });

  it('薄める速さは濃度に比例し、濃くする速さは 7,000 ppm との差に比例する。式の答えと合う', () => {
    expect(drift(coarse, amount(800), 1, 1, 5).boron).toBeCloseTo(800 * Math.exp(-0.12 * 5), 7);
    expect(drift(coarse, amount(800), 1, 2000, 5).boron).toBeCloseTo(7000 - 6200 * Math.exp(-0.03 * 5), 7);
  });

  it.each([[800, 790, Math.log(800 / 790) / 0.12], [10, 1, Math.log(10) / 0.12], [2000, 1, Math.log(2000) / 0.12], [800, 810, Math.log(6200 / 6190) / 0.03], [1, 2000, Math.log(6999 / 5000) / 0.03]])('%d から %d ppm へ、ちょうど着く。時刻も式の答えと合う', (from, goal, hours) => {
    const arrivals: number[] = [];
    const end = drift(coarse, amount(from), 1, goal, Math.ceil(hours * 100) / 100 + 0.01, (seconds, { boron }, arrivedAt) => {
      expect(boron >= Math.min(from, goal) && boron <= Math.max(from, goal)).toBe(true);
      if (arrivedAt !== null) arrivals.push(seconds - (1 - arrivedAt) * coarse.tickSeconds);
    });
    expect([end.boron, arrivals.length]).toEqual([goal, 1]);
    expect(Math.abs((arrivals[0] as number) - hours * HOUR)).toBeLessThan(1e-3);
  });

  it('途中で目標を反対側へ変えると、向きが替わる。同じ濃度を目標にすれば、動かず、着いたことにもならない', () => {
    const half = drift(coarse, amount(800), 1, 700, 0.5);
    expect(half.boron).toBeLessThan(800);
    const seen: (number | null)[] = [];
    const back = drift(coarse, half, 1, 800, 1, (_, { boron }, arrivedAt) => void (boron < half.boron ? seen.push(-1) : arrivedAt !== null && seen.push(boron)));
    expect([back.boron, seen]).toEqual([800, [800]]);
    expect(advanceSlow(slowOf(coarse), 0.1, half, 1, half.boron)).toEqual({ slow: expect.objectContaining({ boron: half.boron }) as SlowState, arrivedAt: null });
  });

  it('着いた時刻を、できごとにする。区間は終わらない（STP-12）', () => {
    const goal = 800 * Math.exp((-0.12 * 0.3) / HOUR); // 0.3 秒後に着く濃度
    const changedState = applyChange(start, { boron: goal });
    const result = advance(plant, changedState, 1);
    if (result.kind !== 'advanced') throw new Error(result.kind);
    expect([names(result.events), result.state.tick, amounts(result.state).boron]).toEqual([['boron-arrived'], 200, goal]);
    expect((result.events[0] as PlantEvent).tick).toBeCloseTo(60, 4);
    expect(isMajor(result.events[0] as PlantEvent)).toBe(false);
  });
});

describe('始め方と、計算しない実験（DEF-09・DEF-10）', () => {
  it('始めの出力で釣り合った量と、定義の濃度から始まる', () => {
    expect([start.slow, start.controls.boron]).toEqual([{ iodine: 1, xenon: 1, boron: 800 }, 800]);
    const half = initialState(slowPlant(10, put('start.power', 50)));
    expect(amounts(half)).toEqual({ iodine: 0.5, xenon: expect.closeTo((4.3 * 0.5) / (1 + 3.3 * 0.5), 12) as number, boron: 10 });
  });

  it('計算しない実験では、量も目標も `null` のまま。反応度の 2 つは 0', () => {
    const fast = plantOf(changed(put('schedule', [])));
    const state = tick(initialState(fast), fast).state;
    const { reactivity, slow } = inspect(fast, state);
    expect([fast.slow, state.slow, state.controls.boron, slow, reactivity.xenon, reactivity.boron]).toEqual([null, null, null, null, 0, 0]);
    expect(() => withControls(fast, state, { boron: 800 })).toThrow(RangeError);
  });
});

describe('反応度（PHY-15・PHY-16）', () => {
  /** スクラムしてから `seconds` 秒後の、量を選んだ状態 */
  const scrammed = (seconds: number, slow: Partial<SlowState> = {}, others: Partial<State> = {}): State => ({ ...start, tick: seconds * 200, scram: { reason: 'manual', tick: 0 }, slow: { ...amounts(start), ...slow }, ...others });

  it('5 つの足し算。キセノンとホウ素も、始めからの変化で表す', () => {
    const state: State = { ...start, rod: 0.17, fuel: start.fuel + 10, water: start.water - 2, slow: { iodine: 1, xenon: 1.1, boron: 790 } };
    const { reactivity: parts } = inspect(plant, state);
    expect([pcm(parts.xenon), pcm(parts.boron), pcm(parts.doppler), pcm(parts.moderator)]).toEqual([-285, 80, -25, 40].map((value) => expect.closeTo(value, 9) as number));
    expect(pcm(parts.total)).toBeCloseTo(pcm(parts.rods) - 285 + 80 - 25 + 40, 9);
    expect(pcm(inspect(plant, start).reactivity.total)).toBe(0);
    // 定格でない出力から始めても、始めの量を 0 とする
    const half = slowPlant(10, put('start.power', 50));
    const { reactivity } = inspect(half, initialState(half));
    expect([reactivity.xenon, reactivity.boron, reactivity.total].map(Math.abs)).toEqual([0, 0, 0]);
  });

  it('棒を全部抜いたときの反応度: 運転中、スクラムの途中、落ち切った後。手で計算した値と合う', () => {
    const all = 4000 * rodShare(0.2); // 始めに入っている 20% ぶん
    expect(all).toBeCloseTo(194.54, 2);
    expect(pcm(inspect(plant, start).rodsOut)).toBeCloseTo(all, 9);
    const slow = { xenon: 1.5, boron: 750 };
    const others = { fuel: start.fuel - 300, water: start.water - 15 };
    const wanted = all - 1425 + 400 + 750 + 300;
    for (const seconds of [0, 1.6, 100]) expect(pcm(inspect(plant, scrammed(seconds, slow, others)).rodsOut), `${seconds} 秒`).toBeCloseTo(wanted, 9);
    // 落ち切れば、合計との差は、スクラムの 4,526 pcm と、抜いた 194.5 pcm
    const { reactivity, rodsOut: out } = inspect(plant, scrammed(100, slow, others));
    expect(pcm(out - reactivity.total)).toBeCloseTo(4526 + all, 9);
    // 計算しない実験でも、同じ式で返す
    const fast = plantOf(changed(put('schedule', [])));
    expect(pcm(inspect(fast, initialState(fast)).rodsOut)).toBeCloseTo(all, 9);
  });

  it('即発臨界の判断に、キセノンとホウ素も入る。濃くしただけで、届いたとは言わない（PHY-11）', () => {
    const at = (slow: Partial<SlowState>, rods = 0.2): State => ({ ...start, rod: rods, slow: { ...amounts(start), ...slow } });
    expect([rangeEnd(plant, at({ boron: 719 })), rangeEnd(plant, at({ boron: 718 })), rangeEnd(plant, at({ boron: 718, xenon: 1.01 }))]).toEqual([null, 'prompt', null]);
    expect([rangeEnd(plant, at({ boron: 2000 }, 0)), rangeEnd(plant, at({ xenon: 2 }, 0))]).toEqual([null, null]);
  });

  it('中性子を解くとき、刻みの初めのキセノンとホウ素の値を使う（AD-31）', () => {
    const more = tick({ ...start, slow: { ...amounts(start), boron: 799 } }).state.neutron;
    expect(more).toBeGreaterThan(tick(start).state.neutron);
    // 目標だけを変えた刻みでは、まだ同じ
    expect(tick(applyChange(start, { boron: 1 })).state.neutron).toBe(tick(start).state.neutron);
  });

  describe('スクラムの後に 0 をまたぐ（STP-13、AD-33）', () => {
    /** 温度の動きに隠れないように、温度の係数を 0 にした原子炉 */
    const flat = slowPlant(800, (json) => [put('core.doppler', 0), put('core.moderator', 0)].forEach((change) => change(json)));
    /** 棒を全部抜いたときの反応度が、`target` pcm になるキセノンの量 */
    const xenonFor = (target: number, state: State): number => amounts(state).xenon + (pcm(rodsOut(flat, currentReactivity(flat, state))) - target) / 2850;
    const near = (target: number, slow: Partial<SlowState>, controls: Change = {}): State => {
      const state = applyChange(scrammed(20_000, slow, { neutron: 1e-6, fuel: start.fuel - 330, water: start.water - 16, load: 0 }), controls);
      return { ...state, slow: { ...amounts(state), xenon: xenonFor(target, state) } };
    };

    it('負になれば「届かなくなった」、0 以上になれば「届くようになった」。時刻は直線で求め、区間を終える', () => {
      // ヨウ素が多ければキセノンが増え、無ければ減る
      for (const [state, isEnough] of [[near(0.001, { iodine: 1 }), false], [near(-0.001, { iodine: 1e-6 }), true]] as const) {
        const result = advance(flat, state, 60);
        if (result.kind !== 'advanced') throw new Error(result.kind);
        const event = result.events.at(-1) as PlantEvent;
        expect([event.kind, 'isEnough' in event && event.isEnough, isMajor(event)]).toEqual(['rods-out', isEnough, true]);
        expect([event.tick > result.state.tick - 1, event.tick <= result.state.tick, result.state.tick < state.tick + 12_000]).toEqual([true, true, true]);
        const last = result.state.tick - 1;
        const [before, after] = [last === state.tick ? state : stateAt(flat, state, last), result.state].map((each) => inspect(flat, each).rodsOut) as [number, number];
        expect(event.tick - last).toBeCloseTo(before / (before - after), 9);
        expect(inspect(flat, result.state).rodsOut >= 0).toBe(isEnough);
        // 続きの刻みで、同じできごとは起きない
        expect(names(tick(result.state, flat).events)).toEqual([]);
      }
    });

    it('ちょうど 0 は「届く」とみなす', () => {
      // 始めから棒を全部抜いてあり、係数も 0 なら、始めの量のままで、ちょうど 0 になる。始めの位置は 20% に決まっているので（DEF-05）、検査は通さない
      const out = compilePlant({ ...flat.definition, start: { ...flat.definition.start, rod: 0 } }, 200);
      const at = (iodine: number): State => ({ ...applyChange(initialState(out), { scram: true }), neutron: 1e-6, slow: { ...amounts(initialState(out)), iodine } });
      expect(inspect(out, at(1)).rodsOut).toBe(0);
      expect([1, 1e-6].map((iodine) => names(tick(at(iodine), out).events))).toEqual([['rods-out -'], []]);
    });

    it('スクラムしていなければ、またいでも起きない', () => {
      const running: State = { ...start, slow: { ...amounts(start), iodine: 9, xenon: xenonFor(1e-4, start) } };
      const after = tick(running, flat);
      expect([inspect(flat, running).rodsOut > 0, inspect(flat, after.state).rodsOut < 0, names(after.events)]).toEqual([true, true, []]);
    });

    it('同じ刻みで、ホウ素が着くことと重なれば、時刻の順に並べる', () => {
      const goal = 800 + 6200 * (1 - Math.exp((-0.03 * 0.0025) / HOUR)); // 半分の時刻に着く
      const both = near(5e-5, { iodine: 1e-6 }, { boron: goal });
      const { events } = tick(both, flat);
      expect(names(events).sort()).toEqual(['boron-arrived', 'rods-out -']);
      expect((events[0] as PlantEvent).tick).toBeLessThanOrEqual((events[1] as PlantEvent).tick);
    });
  });
});

describe('ホウ素の操作（STP-12）', () => {
  it('範囲は 1〜2,000 ppm。変わらなければ「変わらない」', () => {
    for (const boron of [1, 799.5, 2000]) expect(withControls(plant, start, { boron })).toMatchObject({ kind: 'changed', change: { boron }, state: { controls: { boron }, slow: start.slow } });
    expect(withControls(plant, start, { boron: 800 })).toEqual({ kind: 'unchanged' });
    for (const boron of [0, 0.99, 2000.5, Number.NaN, Infinity, '800', null, true]) expect(() => withControls(plant, start, { boron } as Change), String(boron)).toThrow(RangeError);
  });

  it('スクラムの後も受け付ける。制御棒は、一緒でも断る（STP-08・STP-14）', () => {
    const { state } = withControls(plant, start, { scram: true }) as { state: State };
    expect(withControls(plant, state, { boron: 1 })).toMatchObject({ kind: 'changed', state: { controls: { boron: 1 } } });
    expect(withControls(plant, state, { boron: 1, rod: 0 })).toEqual({ kind: 'refused', reason: 'scrammed' });
  });

  it('予定の操作でも、スクラムの後に入る', () => {
    const planned = plantOf(slowJson(800, put('schedule', [{ at: 0.1, set: { scram: true } }, { at: 0.2, set: { boron: 700, rod: 0 } }])));
    let state = initialState(planned);
    const seen: PlantEvent[] = [];
    for (let i = 0; i < 3; i += 1) {
      const result = advance(planned, state, 0.1);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      ({ state } = result);
      seen.push(...result.events);
    }
    expect(seen).toEqual([
      { kind: 'scheduled', tick: 20, change: { scram: true }, skipped: [] },
      { kind: 'scram', tick: 20, reason: 'manual' },
      { kind: 'scheduled', tick: 40, change: { boron: 700, rod: 0 }, skipped: ['rod'] },
    ]);
    expect([state.controls.boron, state.controls.rod, amounts(state).boron < 800]).toEqual([700, 0.2, true]);
  });
});
