// 起動の原子炉の読み出し。源と釣り合う量、落ち着いたか、10 倍になるまでの時間（PHY-26・PHY-28・TST-19。設計書 8.4、AD-52）
import { describe, expect, it } from 'vitest';
import { type Change, initialState, inspect, type Plant, readStartup, type StartupReadings, type State, withControls } from '../src/engine/pwr-only';
import { DELAYED_GROUPS, HOT_POWER } from '../src/engine/constants';
import { advanceTick } from '../src/engine/tick';
import { NOTABLE_STORE } from '../src/explain/digest';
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
  for (let left = 7200 * 200; !isDone(state); left -= 1) {
    const next = advanceTick(of, state);
    if (typeof next === 'string' || left === 0) throw new Error(`届かない: ${JSON.stringify(state)}`);
    ({ state } = next);
  }
  return state;
}
const until = (from: State, seconds: number, of: Plant = plant): State => go(from, ({ tick }) => tick >= seconds * 200, of);
const after = (state: State, seconds: number, of: Plant = plant): State => until(state, state.tick / 200 + seconds, of);
/** 「落ち着いた」になってから 10 分の間に、中性子がいちばん大きく動いた割合。`from` から `seconds` 秒の間の、当てはまった所を、初めと 10 秒おきに見る */
function moveAfterSettled(from: State, seconds: number, of: Plant = plant): { readonly told: number; readonly most: number } {
  const levels: { readonly neutron: number; readonly isSettled: boolean }[] = [];
  go(from, (now) => {
    if (now.tick % 20 === 0) levels.push({ neutron: now.neutron, isSettled: read(now, of).isSettled }); // 読み出しは重いので、0.1 秒おき
    return now.tick >= from.tick + seconds * 200;
  }, of);
  let [told, most] = [0, 0];
  // 途中で外れても、また当てはまった所から数え直す
  for (const [i, level] of levels.entries()) {
    if (!level.isSettled || (levels[i - 1]?.isSettled && i % 100 !== 0)) continue;
    told += 1;
    for (const later of levels.slice(i, i + 6000)) most = Math.max(most, Math.abs(later.neutron / level.neutron - 1));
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
      state = go(state, (now) => read(now).isSettled);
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
      const settled = go(arrived, (now) => read(now).isSettled);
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

describe('「落ち着いた」の後は、動かない（PHY-28、P84・P89・P91）', () => {
  /** 10 分の動きの、許す大きさ。いまの量との差 1% と、この先の 0.1% を合わせた 1.1% に、わずかな余裕を足す（設計書 8.12） */
  const LIMIT = 0.012;

  it('熱の差の大きさは、解説の「落ち着いている」と同じ', () => {
    // 2 次側の熱の差だけを変える。負荷 0.016% で 0.48 MW、0.017% で 0.51 MW。温度の係数は 0 にして、この先の動きは 0 にする
    const flat = plantOf(startupJson(put('core.doppler', 0), put('core.moderator', 0)));
    const start = initialState(flat);
    const loaded = (load: number): State => ({ ...start, load, controls: { ...start.controls, load } });
    expect([0.499, 0.501].map((mw) => read(loaded((mw * 1e6) / 3e9), flat).isSettled)).toEqual([true, false]);
    expect(NOTABLE_STORE).toBe(0.5e6);
  });

  /** 棒の位置で、源と釣り合い、熱の差も無い状態 */
  const balanced = (rod: number): State => {
    const neutron = read({ ...still, rod, controls: { ...still.controls, rod } }).goal! * still.neutron;
    return { ...still, neutron, precursors: Array<number>(6).fill(neutron), rod, controls: { ...still.controls, rod } };
  };

  /**
   * いまの熱の差で、この先、反応度が動く分の、大きいほう。差がならされた直後と、その 10 分後。
   * 製品の式は使わず、3 か所の温度の動きを、0.02 秒ずつ計算して求める。中性子の熱と、2 次側から取り出す熱は、いまのままとする
   */
  const movedBy = (of: Plant, state: State): number => {
    const { fuelCapacity, waterCapacity, steamSideCapacity, fuelResistance, steamResistance, filmShare, tubeShare } = of.heat;
    const { power, fuelToWater, waterToSteam, turbine, dump } = inspect(of, state);
    const slow = (share: number): number => 1 - share + share / state.flow ** 0.8;
    let [fuel, water, steam] = [0, 0, 0];
    const at: number[] = [];
    for (let step = 1; step <= 60_000; step += 1) {
      const [first, second] = [(fuel - water) / (fuelResistance * slow(filmShare)), (water - steam) / (steamResistance * slow(tubeShare))];
      fuel += ((power - fuelToWater - first) / fuelCapacity) * 0.02;
      water += ((fuelToWater - waterToSteam + first - second) / waterCapacity) * 0.02;
      steam += ((waterToSteam - turbine - dump + second) / steamSideCapacity) * 0.02;
      if (step % 30_000 === 0) at.push(of.reactivity.doppler * fuel + of.reactivity.moderator * water);
    }
    // ならされた後は、まっすぐ動く。10 分後と 20 分後の値から、初めへ延ばしたものが、ならされた直後
    const [once, twice] = at as [number, number];
    return Math.max(Math.abs(2 * once - twice), Math.abs(once));
  };

  it('この先の 10 分で釣り合う量が動く割合は、熱の差が、燃料・水・2 次側の間でならされた直後と、その 10 分後の、大きいほうで見る（P89・P92）', () => {
    const plants = [plant, ...[[-5, 0], [0, -40], [-1, -10]].map(([doppler, moderator]) => plantOf(startupJson(put('core.doppler', doppler), put('core.moderator', moderator))))];
    // 差は、燃料・水・2 次側の温度（K）と、負荷（W）と、流量で作る
    const shapes = [{ load: 1 }, { fuel: 1 }, { fuel: -1 }, { water: 1 }, { steamSide: 1 }, { steamSide: -1 }, { fuel: 1, water: -0.05 }, { fuel: 1, load: 0.4 }, { fuel: -1, flow: 0.3 }, { steamSide: 1, flow: 0.3 }] as const;
    const made = (of: Plant, rod: number, shape: { readonly fuel?: number; readonly water?: number; readonly steamSide?: number; readonly load?: number; readonly flow?: number }, heat: number): State => {
      const { fuel = 0, water = 0, steamSide = 0, load = 0, flow = 1 } = shape;
      const { fuelResistance, steamResistance } = of.heat;
      const from = initialState(of);
      const controls = { ...from.controls, rod, load: (load * heat) / 3e9 };
      const moved: State = { ...from, controls, rod, flow, load: controls.load, fuel: from.fuel + fuel * heat * fuelResistance, water: from.water + water * heat * steamResistance, steamSide: from.steamSide + steamSide * heat * steamResistance };
      const neutron = read(moved, of).goal! * still.neutron;
      return { ...moved, neutron, precursors: Array<number>(6).fill(neutron) };
    };
    const seen = [0, 0];
    for (const of of plants) for (const rod of [0.43, 0.44, 0.5, 0.9]) for (const shape of shapes) {
      // 熱の差の大きさ（W）を変えて、判定が替わる所を探す。0.5 MW を超えると、熱の差だけで落ち着いていないとする
      const isSettled = (heat: number): boolean => read(made(of, rod, shape, heat), of).isSettled;
      let [low, high] = [0, 0.45e6];
      expect([rod, shape, read(made(of, rod, shape, low), of).unsettled]).toEqual([rod, shape, null]);
      if (isSettled(high)) {
        expect(movedBy(of, made(of, rod, shape, high))).toBeLessThan(0.00102 * -rho(made(of, rod, shape, high), of));
        seen[0]! += 1;
        continue;
      }
      for (let i = 0; i < 30; i += 1) {
        const middle = (low + high) / 2;
        if (isSettled(middle)) low = middle;
        else high = middle;
      }
      const edge = made(of, rod, shape, low);
      expect(movedBy(of, edge) / -rho(edge, of) / 0.001, `${of.definition.core.doppler} ${rod} ${JSON.stringify(shape)}`).toBeCloseTo(1, 2);
      seen[1]! += 1;
    }
    expect(Math.min(...seen)).toBeGreaterThan(10);
  });

  it('燃料だけが 0.05 ℃ 温かい状態は、熱の差の合計が 0 でも、落ち着いたとしない（P92）', () => {
    const of = plantOf(startupJson(put('core.doppler', -5), put('core.moderator', 0)));
    const from = initialState(of);
    const warm: State = { ...from, rod: 0.4265, controls: { ...from.controls, rod: 0.4265 }, fuel: from.fuel + 0.05 };
    const neutron = read(warm, of).goal! * still.neutron;
    const state = { ...warm, neutron, precursors: Array<number>(6).fill(neutron) };
    const { isSettled, unsettled } = read(state, of);
    expect([isSettled, unsettled]).toEqual([false, 'heat']);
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
    const near = go(change(still, { rod: 0.5 }), (now) => read(now).isSettled);
    const loading = change(near, { load: 0.01 });
    expect(read(loading).isSettled).toBe(false); // 負荷は、まだ動いていない
    const cooling = after(loading, 120);
    const { goal, times, isSettled } = read(cooling);
    // 中性子は、増えていく釣り合う量の、すぐ後を追う
    expect([Math.abs(times / goal! - 1) < 0.01, isSettled]).toEqual([true, false]);
    // ごく小さい負荷（0.01%。0.3 MW）でも、臨界に近ければ、この先の 10 分で大きく動く
    const faint = after(change(go(change(still, { rod: 0.44 }), (now) => read(now).isSettled), { load: 0.0001 }), 60);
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
    const near = go(change(still, { rod: 0.5 }), (now) => read(now).isSettled);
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
