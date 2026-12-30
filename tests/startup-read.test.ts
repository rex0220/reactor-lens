// 起動の原子炉の読み出し。源と釣り合う量、落ち着いたか、10 倍になるまでの時間（PHY-26・PHY-28・TST-19。設計書 8.4、AD-52）
import { describe, expect, it } from 'vitest';
import { type Change, initialState, inspect, type Plant, readStartup, type StartupReadings, type State, withControls } from '../src/engine/pwr-only';
import { DECAY_GROUPS, DELAYED_GROUPS, HOT_POWER } from '../src/engine/constants';
import { advanceTick } from '../src/engine/tick';
import { NOTABLE_STORE } from '../src/explain/digest';
import { laterOf, SETTLED_LIMIT } from './checks/startup-settled';
import { acting, plantOf, put, startupJson } from './helpers';
import { runTicks } from './run';
import { stepResponse } from './point-kinetics';

const plant = plantOf(startupJson());
const still = initialState(plant);
const read = (state: State, of: Plant = plant): StartupReadings => readStartup(of, state)!;
const rho = (state: State, of: Plant = plant): number => inspect(of, state).reactivity.total;
const change = (state: State, value: Change, of: Plant = plant): State => (withControls(of, state, value) as { state: State }).state;
/** `isDone` が真になるまで、1 刻みずつ進める */
function go(from: State, isDone: (state: State) => boolean, of: Plant = plant): State {
  let state = from;
  for (let left = 8000 * 200; !isDone(state); left -= 1) {
    const next = advanceTick(of, state);
    if (typeof next === 'string' || left === 0) throw new Error(`届かない: ${JSON.stringify(state)}`);
    ({ state } = next);
  }
  return state;
}
/** 落ち着くまで進める。読み出しは重いので、0.1 秒おきに見る */
const settle = (from: State): State => go(from, (now) => now.tick % 20 === 0 && read(now).isSettled);
const until = (from: State, seconds: number, of: Plant = plant): State => go(from, ({ tick }) => tick >= seconds * 200, of);
const after = (state: State, seconds: number, of: Plant = plant): State => until(state, state.tick / 200 + seconds, of);
/** 「落ち着いた」になってから 10 分の間に、中性子がいちばん大きく動いた割合。`from` から `seconds` 秒の間の、当てはまった所を、初めと 10 秒おきに見る */
function moveAfterSettled(from: State, seconds: number, of: Plant = plant): { readonly told: number; readonly most: number } {
  const levels: { readonly neutron: number; readonly isSettled: boolean }[] = [];
  const [last, ahead] = [seconds * 10, 6000];
  go(from, (now) => {
    if (now.tick % 20 !== 0) return false; // 読み出しは重いので、0.1 秒おき
    levels.push({ neutron: now.neutron, isSettled: levels.length <= last && read(now, of).isSettled });
    return levels.length > last + ahead;
  }, of);
  let [told, most] = [0, 0];
  // 途中で外れても、また当てはまった所から数え直す。どの所も、600 秒後まで見る（4S-03）
  for (const [i, level] of levels.slice(0, last + 1).entries()) {
    if (!level.isSettled || (levels[i - 1]?.isSettled && i % 100 !== 0)) continue;
    told += 1;
    const later10 = levels.slice(i, i + ahead + 1);
    expect(later10).toHaveLength(ahead + 1);
    for (const later of later10) most = Math.max(most, Math.abs(later.neutron / level.neutron - 1));
  }
  return { told, most };
}

describe('源と釣り合う量（PHY-26）', () => {
  it('始めは、釣り合う量そのもの。1 倍で、落ち着いている', () => {
    expect(read(still)).toEqual({ stage: 'below', times: 1, goal: expect.closeTo(1, 12) as number, isSettled: true, unsettled: null, tenfold: 'settled' });
    expect(Object.isFrozen(read(still))).toBe(true);
  });

  it('抜くときも戻すときも、落ち着いた倍率は、反応度の比から求めた値と 1% 以内（TST-19）', () => {
    const under = rho(still);
    let state = still;
    const seen: string[] = [];
    for (const rod of [0.9, 0.8, 0.7, 0.6, 0.54, 0.5, 0.46, 0.44, 0.46, 0.5, 0.6, 0.8, 1]) {
      state = change(state, { rod });
      const before = read(state).times;
      // 目標に着くまでは、落ち着いたとしない
      expect(read(state)).toMatchObject({ isSettled: false });
      state = settle(state);
      const { times, goal } = read(state);
      expect(state.rod).toBe(rod);
      expect(goal).toBeCloseTo(under / rho(state), 9);
      expect(Math.abs(times / (under / rho(state)) - 1), `${rod}`).toBeLessThan(0.01);
      // 抜けば下から、戻せば上から近づく
      expect(Math.sign(goal! - times)).toBe(Math.sign(goal! - before));
      seen.push(goal!.toFixed(2));
    }
    expect(seen.slice(3, 6)).toEqual(['1.90', '2.87', '4.44']); // 設計書 8.7
  });

  it('「臨界に近づける」の操作。臨界に近いほど、落ち着くまで長くかかる（設計書 8.7）', () => {
    let state = after(still, 10);
    const waits = [0.6, 0.54, 0.5].map((rod, i) => {
      const arrived = go(change(state, { rod }), (now) => now.rod === rod);
      const settled = settle(arrived);
      state = until(settled, 310 + 300 * i);
      return [((settled.tick - arrived.tick) / 200).toFixed(0), read(state).times.toFixed(4)];
    });
    expect(waits).toEqual([['58', '1.9032'], ['75', '2.8681'], ['107', '4.4368']]);
  });

  it('臨界を越えた後と、熱が出ている間と、熱が出るほど臨界に近い間は、釣り合う量が無い', () => {
    const run = acting([[10, { rod: 42 }]]);
    const rising = runTicks(run, 300).state;
    expect(read(rising, run)).toMatchObject({ stage: 'rising', goal: null, isSettled: false });
    const hot = runTicks(run, 3600).state;
    expect(read(hot, run)).toMatchObject({ stage: 'hot', goal: null, isSettled: false });
    expect(read(hot, run).times / 2.8e7).toBeCloseTo(1, 1);
    expect(HOT_POWER).toBe(0.0001);
    // 出力の境は 0.01%。すぐ下では反応度の符号で決め、ちょうどからは `hot`
    const at = (neutron: number, rod: number) => read({ ...still, neutron, rod }).stage;
    expect([at(HOT_POWER * (1 - 1e-12), 0.43), at(HOT_POWER * (1 - 1e-12), 0.42), at(HOT_POWER, 0.43), at(HOT_POWER, 0.42)]).toEqual(['below', 'rising', 'hot', 'hot']);
    expect([at(1e-9, 0.426), at(1e-9, 0.426 + 1e-9)]).toEqual(['rising', 'below']); // ちょうど 0 は、臨界に届いている
    // 源と釣り合う量が 0.01% になるのは、−0.02 pcm
    const goals = [0.0201e-5, 0.0199e-5].map((away) => read(near(-away)).goal);
    expect([goals[0]! * still.neutron < HOT_POWER, goals[1]]).toEqual([true, null]);
  });
  /** 反応度がちょうど `target` になる、棒の位置の状態 */
  function near(target: number): State {
    let [out, into] = [0.4, 0.5];
    for (let i = 0; i < 60; i += 1) {
      const middle = (out + into) / 2;
      if (rho({ ...still, rod: middle }) > target) out = middle;
      else into = middle;
    }
    return { ...still, rod: into };
  }
});

describe('「落ち着いた」の後は、動かない（PHY-28、P84・P89・P91・P94・P95）', () => {
  const LIMIT = SETTLED_LIMIT;

  it('熱の差の大きさは、解説の「落ち着いている」と同じ', () => {
    // 2 次側の熱の差だけを変える。負荷 0.016% で 0.48 MW、0.017% で 0.51 MW。温度の係数は 0 にして、この先の動きは 0 にする
    const flat = plantOf(startupJson(put('core.doppler', 0), put('core.moderator', 0)));
    const start = initialState(flat);
    const loaded = (load: number): State => ({ ...start, load, controls: { ...start.controls, load } });
    expect([0.499, 0.501].map((mw) => read(loaded((mw * 1e6) / 3e9), flat).isSettled)).toEqual([true, false]);
    // 負荷を変えたその瞬間は、熱の差はまだ無く、係数が 0 なら反応度も動かない。それでも、落ち着いたとはしない
    expect(read({ ...start, controls: { ...start.controls, load: 0.01 } }, flat)).toMatchObject({ isSettled: false, unsettled: 'cooling' });
    expect(NOTABLE_STORE).toBe(0.5e6);
  });

  /** 棒の位置で、源と釣り合い、熱の差も無い状態 */
  const balanced = (rod: number): State => {
    const neutron = read({ ...still, rod, controls: { ...still.controls, rod } }).goal! * still.neutron;
    return { ...still, neutron, precursors: Array<number>(6).fill(neutron), rod, controls: { ...still.controls, rod } };
  };

  /**
   * いまの操作のまま、10 分の間に、温度のせいで反応度が動く分と、水の温度が動く分の、いちばん大きい値。
   * 製品の進め方は使わず、設計書 3.3 の式を書き直して、0.02 秒ずつ計算する。中性子の量は、いまのままとする
   */
  const movedBy = (of: Plant, state: State): { readonly most: number; readonly warmed: number } => {
    const { heat, secondary, rated, kinetics, flow: pipe, reactivity } = of;
    const { neutron, controls } = state;
    const step = 0.02;
    let { fuel, water, steamSide, flow } = state;
    let [most, warmed] = [0, 0];
    for (let seconds = step; seconds < 600 + step / 2; seconds += step) {
      const decay = kinetics.decayGroups.reduce((sum, { share, timeConstant }, i) => sum + share * (neutron + (state.decay[i]! - neutron) * Math.exp(-seconds / timeConstant)), 0);
      const slow = (share: number): number => 1 - share + share / flow ** 0.8;
      const first = (fuel - water) / (heat.fuelResistance * slow(heat.filmShare));
      const second = (water - steamSide) / (heat.steamResistance * slow(heat.tubeShare));
      const dump = Math.min(secondary.dumpMax, Math.max(0, (steamSide - secondary.dumpFrom) * secondary.dumpSlope));
      const push = controls.pump ? controls.pumpSpeed ** 2 * (1 - pipe.buoyancy) : 0;
      flow += ((push + (pipe.buoyancy * first) / rated.power / flow - flow ** 2) / pipe.coastdown) * step;
      fuel += ((rated.power * (kinetics.promptShare * neutron + decay) - first) / heat.fuelCapacity) * step;
      water += ((first - second) / heat.waterCapacity) * step;
      const toGo = state.load - controls.load; // 負荷は、決まった速さで目標へ動く
      const load = controls.load + Math.sign(toGo) * Math.max(0, Math.abs(toGo) - secondary.loadRate * (seconds - step / 2));
      steamSide += ((second - rated.power * load - dump) / heat.steamSideCapacity) * step;
      most = Math.max(most, Math.abs(reactivity.doppler * (fuel - state.fuel) + reactivity.moderator * (water - state.water)));
      if (Math.abs(water - state.water) > Math.abs(warmed)) warmed = water - state.water;
    }
    return { most, warmed };
  };

  interface Shape {
    readonly fuel?: number;
    readonly water?: number;
    readonly steamSide?: number;
    readonly load?: number;
    readonly flow?: number;
    /** 9 つの群の崩壊熱。合計を 1 とする。温度は、この熱が燃料から 2 次側へ流れて釣り合う値にする */
    readonly decay?: readonly number[];
    /** その熱を、2 次系の弁から逃がす。無ければ、タービンが使う */
    readonly isDumped?: boolean;
    readonly pump?: boolean;
  }
  /** 源と釣り合っていて、熱の差（W）が、`shape` の形で `size` だけある状態 */
  const made = (of: Plant, rod: number, { fuel = 0, water = 0, steamSide = 0, load = 0, flow = 1, decay, isDumped = false, pump = true }: Shape, size: number): State => {
    const { fuelResistance, steamResistance } = of.heat;
    const { secondary, rated, kinetics } = of;
    const from = initialState(of);
    const made = decay ? size : 0;
    // 流量が少ない形もあるので、自動スクラムは切っておく
    const controls = { ...from.controls, autoScram: false, rod, pump, load: (load * size + (isDumped ? 0 : made)) / rated.power };
    // 2 次系の弁を使わなければ、水の温度は始めのまま。使えば、弁が開く温度より少し上
    const base = isDumped ? secondary.dumpFrom + made / secondary.dumpSlope : from.steamSide - made * steamResistance;
    const moved: State = {
      ...from, controls, rod, flow, load: controls.load,
      fuel: base + (from.fuel - from.steamSide) + (made + fuel * size) * fuelResistance + made * steamResistance,
      water: base + (from.water - from.steamSide) + (made + water * size) * steamResistance,
      steamSide: base + steamSide * size * steamResistance,
      ...(decay && { decay: decay.map((part, i) => (part * size) / rated.power / kinetics.decayGroups[i]!.share) }),
    };
    const neutron = read(moved, of).goal! * still.neutron;
    return { ...moved, neutron, precursors: Array<number>(6).fill(neutron) };
  };
  const plants = [plant, ...[[-5, 0], [0, -40], [-1, -10]].map(([doppler, moderator]) => plantOf(startupJson(put('core.doppler', doppler), put('core.moderator', moderator))))];
  /** 崩壊熱の、1 つの群だけ。長い群ほど、ゆっくり減る */
  const only = (group: number): readonly number[] => DECAY_GROUPS.map((_, i) => (i === group ? 1 : 0));
  const even = DECAY_GROUPS.map(() => 1 / DECAY_GROUPS.length);

  it('判定の境は、いまの操作のまま 10 分先まで計算した、反応度の動きの、いちばん大きい値が、いまの反応度の 0.1% になる所（P89・P92・P94）', () => {
    // 差は、燃料・水・2 次側の温度と、負荷と、流量と、崩壊熱の減り方で作る
    const shapes: readonly Shape[] = [
      { load: 1 }, { fuel: 1 }, { fuel: -1 }, { water: 1 }, { steamSide: 1 }, { steamSide: -1 }, { fuel: 1, water: -0.05 }, { fuel: 1, load: 0.4 }, { fuel: -1, flow: 0.3 }, { steamSide: 1, flow: 0.3 },
      { decay: only(1) }, { decay: only(3) }, { decay: only(5) }, { decay: even }, { decay: even, load: -0.1 }, { decay: even, fuel: 0.1 }, { decay: even, isDumped: true }, { decay: only(2), isDumped: true, pump: false },
    ];
    const seen = [0, 0];
    for (const of of plants) for (const rod of [0.43, 0.44, 0.5, 0.9]) for (const shape of shapes) {
      // 差の大きさ（W）を変えて、判定が替わる所を探す。0.5 MW を超えると、熱の差だけで落ち着いていないとする
      const stateAt = (size: number): State => made(of, rod, shape, size);
      const isSettled = (size: number): boolean => read(stateAt(size), of).isSettled;
      const name = `${of.definition.core.doppler} ${rod} ${JSON.stringify(shape)}`;
      let [low, high] = [0, 0.45e6];
      expect([name, read(stateAt(low), of).unsettled]).toEqual([name, null]);
      if (isSettled(high)) {
        expect(movedBy(of, stateAt(high)).most / -rho(stateAt(high), of), name).toBeLessThan(0.00102);
        seen[0]! += 1;
        continue;
      }
      for (let i = 0; i < 14; i += 1) {
        const middle = (low + high) / 2;
        if (isSettled(middle)) low = middle;
        else high = middle;
      }
      const edge = stateAt(low);
      expect(Math.abs(movedBy(of, edge).most / -rho(edge, of) / 0.001 - 1), name).toBeLessThan(0.02);
      seen[1]! += 1;
    }
    expect(Math.min(...seen)).toBeGreaterThan(20);
  });

  it.each([[0.01, 2.05], [0.001, 1.05]])('いまの熱が釣り合っていても、崩壊熱が減って冷えていくなら、落ち着いたとしない: 負荷 %d（P94）', (load, least) => {
    // 9 つの群の量がそろった状態。値を書き換えた共有 URL でだけ起きる（付録 B.22 の 4F-01）
    const state = made(plant, 0.45, { decay: DECAY_GROUPS.map(({ share }) => share / DECAY_GROUPS.reduce((sum, group) => sum + group.share, 0)) }, load * 3e9);
    const { power, fuelToWater, waterToSteam, turbine } = inspect(plant, state);
    for (const flow of [fuelToWater, waterToSteam, turbine]) expect(Math.abs(flow - power)).toBeLessThan(1000);
    expect(read(state)).toMatchObject({ isSettled: false, unsettled: 'cooling' });
    expect(after(state, 600).neutron / state.neutron).toBeGreaterThan(least);
  });

  it('崩壊熱が減っていても、2 次系の弁が逃がしている間は、弁が閉まっていくだけなので、落ち着いている（P94）', () => {
    // 熱が出た後に棒を戻すと、この形になる。水の温度は、ほとんど動かない
    const state = made(plant, 0.5, { decay: only(3), isDumped: true }, 1e6);
    expect(read(state)).toMatchObject({ isSettled: true, unsettled: null });
    const later = after(state, 600);
    expect(inspect(plant, later).decayPower / inspect(plant, state).decayPower).toBeLessThan(0.4);
    expect([Math.abs(later.neutron / state.neutron - 1) < LIMIT, state.water - later.water < 0.05]).toEqual([true, true]);
  });

  it('落ち着いていないわけの、水の向きは、この先、本当に動く向き（P94）', () => {
    const fuelOnly = plants[1]!; // 減速材の係数が 0
    const cases: readonly (readonly [name: string, rod: number, shape: Shape, size: number, way: 'warming' | 'cooling', of?: Plant])[] = [
      ['負荷', 0.5, { load: 1 }, 20e6, 'cooling'],
      ['負荷が無く、崩壊熱が残る', 0.5, { decay: even, load: -1 }, 5e6, 'warming'],
      ['崩壊熱が減る', 0.45, { decay: even }, 10e6, 'cooling'],
      // いまは燃料からの熱で水が温まっているが、すぐに崩壊熱が減って、冷えていく
      ['いまの熱の差と逆', 0.45, { decay: only(2), water: -0.02 }, 10e6, 'cooling'],
      ['燃料だけが温かい', 0.43, { fuel: 1 }, 0.4e6, 'warming'],
      ['2 次側だけが冷たい', 0.43, { steamSide: -1 }, 0.4e6, 'cooling'],
      // 1 秒もたたずに、燃料の温度だけで 0.1% に届く。そのときの水の動きは、まだ、ごくわずか
      ['燃料がすぐに冷え、水は後から冷える', 0.43, { decay: only(0) }, 5e6, 'cooling', fuelOnly],
    ];
    for (const [name, rod, shape, size, way, of = plant] of cases) {
      const state = made(of, rod, shape, size);
      expect([name, read(state, of).unsettled]).toEqual([name, way]);
      // 製品の刻みで 10 分進めて、水の温度がいちばん大きく動いた所の向き
      let warmed = 0;
      go(state, ({ water, tick }) => {
        if (Math.abs(water - state.water) > Math.abs(warmed)) warmed = water - state.water;
        return tick >= state.tick + 600 * 200;
      }, of);
      expect([name, warmed > 0 ? 'warming' : 'cooling', movedBy(of, state).warmed > 0 ? 'warming' : 'cooling']).toEqual([name, way, way]);
    }
    const reversed = inspect(plant, made(plant, 0.45, { decay: only(2), water: -0.02 }, 10e6));
    expect(reversed.fuelToWater - reversed.waterToSteam).toBeGreaterThan(0.1e6);
  });

  it('水の向きには、負荷が目標に着くまでに使う熱も入る（4S-02）', () => {
    // 10% から 0% まで 0.5 秒。その間に 75 MJ を使うので、2 次側に 36 MJ 余っていても、水は冷える。値を書き換えた共有 URL でだけ起きる
    const state: State = { ...still, load: 0.1, controls: { ...still.controls, load: 0 }, steamSide: still.steamSide + 0.04 };
    expect(read(state)).toMatchObject({ isSettled: false, unsettled: 'cooling' });
    expect([laterOf(plant, state).warmed, movedBy(plant, state).warmed]).toEqual([expect.closeTo(-0.0178, 4), expect.closeTo(-0.0178, 3)]);
    // 使う熱より多く余っていれば、温まる
    const warmer = { ...state, steamSide: still.steamSide + 0.12 };
    expect([read(warmer).unsettled, laterOf(plant, warmer).warmed > 0]).toEqual(['warming', true]);
  });

  describe('いまの操作のままで、10 分以内に自動スクラムが働くなら、落ち着いたとしない（P95）', () => {
    const near = settle(change(still, { rod: 0.5 }));

    it.each<[string, Change, number, number | null]>([
      ['ポンプを止める', { pump: false }, 1, 1.056],
      ['ポンプの速さ 90%', { pumpSpeed: 0.9 }, 0, 16.459],
      ['ポンプの速さ 91%', { pumpSpeed: 0.91 }, 0, null],
      ['ポンプの速さ 50%', { pumpSpeed: 0.5 }, 0, 1.5],
    ])('%s', (_, act, wait, scram) => {
      const from = change(near, act);
      const state = after(from, wait);
      const later = laterOf(plant, state);
      expect(later.scram + wait).toBeCloseTo(scram ?? Infinity, 1);
      expect(read(state)).toMatchObject(scram === null ? { isSettled: true, unsettled: null, tenfold: 'settled' } : { isSettled: false, unsettled: 'tripping' });
      // スクラムしなければ、流量が変わっても、釣り合う量は動かない。自動スクラムを切っても同じ
      const off = change(state, { autoScram: false });
      expect([read(off).isSettled, laterOf(plant, off).most < LIMIT]).toEqual([true, true]);
      // 入れ直すと、流量が 90% より少なければ、すぐに働く
      const back = change(after(off, 30), { autoScram: true });
      expect([read(back).unsettled, laterOf(plant, back).scram]).toEqual(scram === null ? [null, Infinity] : ['tripping', 0]);
    });

    it('圧力が、条件を越えているか、10 分以内に越えるとき', () => {
      const at = (pressure: number, boilingPressure: number, reliefOpen: boolean, water = 0): State => ({ ...near, pressure: pressure * 1e6, boilingPressure: boilingPressure * 1e6, reliefOpen, water: near.water + water });
      const cases: readonly (readonly [State, 'tripping' | null])[] = [
        [at(16.6, 16.6, true), 'tripping'],
        [at(16.5, 16.5, true), null], // 逃がし弁が開いているので、下がるだけ
        [at(16.5499, 16.5499, true, -0.004), null], // 水が温まって膨らむ分より、逃がし弁から出る分のほうが多い
        [at(12.95, 12.95, false), 'tripping'],
        [at(12.97, 12.97, false), null], // ヒーターが、圧力を上げていく
        // 水が、2 次側の温度まで冷える間に、蒸気の圧力が下がる。ヒーターは、まだ水を沸かせない
        [at(12.9605, 11, false, 0.004), 'tripping'],
        [at(12.9602, 12.95, false, 0.002), null], // すぐにヒーターが沸かし始めて、下がる分を埋める
      ];
      for (const [state, why] of cases) {
        const { scram } = laterOf(plant, state);
        expect([state.pressure, read(state).unsettled, scram < 600]).toEqual([state.pressure, why, why !== null]);
      }
    });

    it('温度が動くか、釣り合う量を通り過ぎる途中なら、そちらを先に書く', () => {
      const slow = { ...near, controls: { ...near.controls, pumpSpeed: 0.9 } };
      expect(read(slow).unsettled).toBe('tripping');
      expect(read(change(slow, { load: 0.01 })).unsettled).toBe('cooling');
      expect(read({ ...slow, precursors: slow.precursors.map((level, i) => (i === 0 ? level * 3 : level)) }).unsettled).toBe('passing');
    });
  });

  it('燃料だけが 0.05 ℃ 温かい状態は、熱の差の合計が 0 でも、落ち着いたとしない（P92）', () => {
    const of = plantOf(startupJson(put('core.doppler', -5), put('core.moderator', 0)));
    const from = initialState(of);
    const warm: State = { ...from, rod: 0.4265, controls: { ...from.controls, rod: 0.4265 }, fuel: from.fuel + 0.05 };
    const neutron = read(warm, of).goal! * still.neutron;
    const state = { ...warm, neutron, precursors: Array<number>(6).fill(neutron) };
    const { isSettled, unsettled } = read(state, of);
    expect([isSettled, unsettled]).toEqual([false, 'warming']); // 燃料の熱が、水へ移る
    // 燃料が冷えて、10 分で 1.5% 増える
    expect(after(state, 600, of).neutron / neutron).toBeGreaterThan(1.015);
  });

  it('6 つの群のどれかが、釣り合う量から離れていれば、落ち着いたとしない（P91）', () => {
    const state = balanced(0.45);
    const shifted = (group: number, times: number, from = state): State => ({ ...from, precursors: from.precursors.map((level, i) => (i === group ? level * times : level)) });
    for (const [times, isSettled] of [[3, false], [0.5, false], [1.001, true]] as const) expect(DELAYED_GROUPS.map((_, group) => read(shifted(group, times)).isSettled), `${times}`).toEqual(Array(6).fill(isSettled));
    // いちばん速い群だけが離れた状態は、外から来たときだけ。次の 1 刻みで、中性子が跳ぶ（付録 B.21 の 4C-03）
    for (const [times, least] of [[3, 1.016], [10, 1.07], [1000, 9]] as const) {
      const wrong = shifted(5, times, still);
      expect([read(still).isSettled, read(wrong).isSettled]).toEqual([true, false]);
      const next = advanceTick(plant, wrong) as { readonly state: State };
      expect(next.state.neutron / wrong.neutron, `${times}`).toBeGreaterThan(least);
    }
  });

  it('負荷が動いている間と、かけたまま冷え続けている間は、落ち着いたとしない', () => {
    const near = settle(change(still, { rod: 0.5 }));
    const loading = change(near, { load: 0.01 });
    expect(read(loading).isSettled).toBe(false); // 負荷は、まだ動いていない
    const cooling = after(loading, 120);
    const { goal, times, isSettled } = read(cooling);
    // 中性子は、増えていく釣り合う量の、すぐ後を追う
    expect([Math.abs(times / goal! - 1) < 0.01, isSettled]).toEqual([true, false]);
    // ごく小さい負荷（0.01%。0.3 MW）でも、臨界に近ければ、この先の 10 分で大きく動く
    const faint = after(change(settle(change(still, { rod: 0.44 })), { load: 0.0001 }), 60);
    expect([Math.abs(read(faint).times / read(faint).goal! - 1) < 0.01, read(faint).isSettled]).toEqual([true, false]);
    expect(after(faint, 600).neutron / faint.neutron).toBeGreaterThan(1.015);
  });

  it.each([
    ['臨界から遠い所で、負荷 0.01% をかけたまま', [[10, { rod: 90 }], [400, { load: 0.01 }]], 3000],
    ['抜いて、負荷 1% をかけて戻す', [[10, { rod: 50 }], [400, { load: 1 }], [700, { load: 0 }]], 5000],
    ['熱が出た後に、棒を戻す', [[10, { rod: 42 }], [2400, { rod: 50 }]], 7200],
  ] as const)('10 分の間、操作をしなければ、倍率は 1.1% ほどまでしか動かない: %s', (_, schedule, seconds) => {
    const run = acting(schedule);
    const last = schedule.at(-1)![0];
    const { told, most } = moveAfterSettled(runTicks(run, last + 0.005).state, seconds, run);
    expect(told).toBeGreaterThan(0);
    expect(most).toBeLessThan(LIMIT);
  });

  // 棒を深く入れて減っている間に、また抜くと、中性子は、釣り合う量を通り過ぎてから戻る（付録 G.3）
  it.each([
    [0.42, 0.7, 500, 0.43],
    [0.42, 0.7, 700, 0.46],
    [0.42, 1, 700, 0.5],
    [0.42, 0.55, 700, 0.45],
  ])('釣り合う量を通り過ぎる途中では、落ち着いたとしない: 棒 %d から %d へ、%d 秒後に %d（P91）', (from, low, wait, back) => {
    const deep = after(change(after(change(after(still, 10), { rod: from }), 1490), { rod: low }), wait);
    const pulled = change(deep, { rod: back });
    const { told, most } = moveAfterSettled(pulled, 1900);
    expect(told).toBeGreaterThan(0);
    expect(most).toBeLessThan(LIMIT);
    // 差が 1% より小さいのに、遅発中性子が前の量に合ったままの刻みが、途中にある
    let passed = false;
    go(pulled, (now) => {
      const { goal, times, isSettled } = read(now);
      passed ||= goal !== null && now.rod === back && Math.abs(times / goal - 1) < 0.01 && !isSettled;
      return passed || now.tick > pulled.tick + 1300 * 200;
    });
    expect(passed).toBe(true);
  });
});

describe('10 倍になるまでの時間（PHY-28、AD-52）', () => {
  it.each([[42.33, 20.3], [42, 45.2], [41.4, 90], [40.2, 178.2], [38, 334.3]])('棒 %d%%（+%d pcm）: 逆時間方程式の答えと 1% 以内。1 秒間の増え方とも同じ（TST-19）', (rod, pcm) => {
    const run = acting([[10, { rod }]]);
    const state = go(change(after(still, 10), { rod: rod / 100 }), ({ neutron }) => neutron >= 1e-5, run);
    const reactivity = rho(state);
    expect(reactivity * 1e5).toBeCloseTo(pcm, 1);
    const tenfold = read(state).tenfold as number;
    const { lasting } = stepResponse(reactivity, 0.0065, 20e-6);
    expect(Math.abs(tenfold / (Math.LN10 / lasting) - 1)).toBeLessThan(0.01);
    const second = after(state, 1).neutron / state.neutron;
    expect(Math.abs(tenfold / (Math.LN10 / Math.log(second)) - 1)).toBeLessThan(0.0005);
  });

  it('「臨界を越える」の途中の値（設計書 8.7・付録 G.4）', () => {
    const run = acting([[10, { rod: 42 }]]);
    let state = runTicks(run, 121.2).state; // 棒が着いた 1 秒後
    expect((read(state, run).tenfold as number).toFixed(0)).toBe('39');
    state = after(state, 59, run);
    expect((read(state, run).tenfold as number).toFixed(0)).toBe('164');
    state = go(state, ({ tick }) => tick >= 1200 * 200, run);
    expect((read(state, run).tenfold as number).toFixed(0)).toBe('359');
    expect([(rho(state, run) * 1e5).toFixed(1), (state.neutron * 100).toFixed(4)]).toEqual(['44.9', '0.0062']);
  });

  it('出さないわけは、上から順に、スクラムした後（null）、落ち着いた、増えていない、1 日より長い', () => {
    const near = settle(change(still, { rod: 0.5 }));
    expect(read(near).tenfold).toBe('settled'); // まだ、わずかに増えている
    expect(advanceTick(plant, near)).toMatchObject({ state: { neutron: expect.toSatisfy((neutron: number) => neutron > near.neutron) as number } });
    const back = after(change(near, { rod: 0.6 }), 10);
    expect(read(back)).toMatchObject({ isSettled: false, tenfold: 'falling' });
    // 落ち着いた原子炉に、ごく小さい熱の差があると、ごくわずかに増え続ける
    const run = acting([[10, { rod: 42 }]]);
    const calm = runTicks(run, 3600).state;
    const { stage, tenfold } = read(calm, run);
    expect([stage, tenfold]).toEqual(['hot', 'slow']);
    // スクラムした刻みでは、まだ増えている
    const fast = acting([[10, { rod: 0 }]]);
    const tripped = runTicks(fast, 136.66).state;
    const next = advanceTick(fast, tripped);
    expect([tripped.scram?.reason, typeof next !== 'string' && next.state.neutron > tripped.neutron]).toEqual(['startup-power', true]);
    expect(read(tripped, fast)).toMatchObject({ stage: 'hot', isSettled: false, tenfold: null });
    const manual = change(near, { scram: true });
    expect(read(manual)).toMatchObject({ isSettled: false, tenfold: null });
  });

  it('増える速さが有限にならない、極端に小さい出力では、`null`（4B-01）', () => {
    const tiny = { ...still, neutron: 5e-324 };
    const { tenfold, times, isSettled } = read(tiny);
    expect([tenfold, times >= 0, isSettled]).toEqual([null, true, false]);
  });

  it('1 刻み先が計算できなければ、`null`', () => {
    // 遅発中性子がほとんど無いのに、棒が深く入っている
    const starved = { ...still, neutron: 1, precursors: Array<number>(DELAYED_GROUPS.length).fill(1e-20) };
    expect(advanceTick(plant, starved)).toBe('neutron');
    expect(read(starved)).toMatchObject({ stage: 'hot', tenfold: null });
  });
});
