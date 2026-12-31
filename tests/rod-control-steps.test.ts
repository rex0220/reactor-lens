// 制御棒の自動の調整の、入り切り、端に着いたできごと、区間（STP-19・STP-20・ENG-04・PHY-34。設計書 9.5・9.6）
import { describe, expect, it } from 'vitest';
import { advance, type Change, createSession, type Glance, initialState, isMajor, type Plant, type PlantEvent, readRodControl, startSection, type State, withControls } from '../src/engine/pwr-only';
import { DELAYED_GROUPS, PRESSURE_LIMIT, rodShare } from '../src/engine/constants';
import { advanceTick } from '../src/engine/tick';
import { autoJson, autoSlowJson, flat, isDeepFrozen, type Json, planned, plantOf, put, randomNumbers, standard } from './helpers';
import { named, runTicks } from './run';

const plant = plantOf(autoJson());
const slowPlant = plantOf(autoSlowJson());
const start = initialState(plant);
function tick(state: State, on: Plant = plant): { state: State; events: readonly PlantEvent[] } {
  const result = advanceTick(on, state);
  if (typeof result === 'string') throw new Error(result);
  return result;
}
/** 操作を入れた後の状態 */
function operate(state: State, change: Change, on: Plant = plant): State {
  const result = withControls(on, state, change);
  if (result.kind !== 'changed') throw new Error(result.kind);
  return result.state;
}
const driven = (json: Json, seconds: number): { state: State; events: readonly PlantEvent[] } => runTicks(plantOf(json), seconds);

describe('入り切り（STP-19、AD-56・AD-58）', () => {
  it('入れて始めるか、切って始めるか。どちらも、始めの棒は動かない', () => {
    const off = plantOf(autoJson(put('start.rodAuto', false)));
    expect([start.controls.rod, initialState(off).controls.rod, start.rod, initialState(off).rod]).toEqual([null, 0.2, 0.2, 0.2]);
    expect([start.rodControl, initialState(off).rodControl, initialState(plantOf(standard())).rodControl]).toEqual([{ usual: 0, way: 0 }, { usual: 0, way: 0 }, null]);
    expect(isDeepFrozen(start)).toBe(true);
    for (const of of [plant, off]) {
      const end = runTicks(of, 60, (state) => {
        if (state.rod !== 0.2) throw new Error('動いた');
      });
      expect([end.events, end.state.rodControl?.way]).toEqual([[], 0]);
    }
  });

  it('負荷を 90% に下げると、棒を入れて、水の温度を目標に合わせる。切っておけば、棒は動かず、水が熱くなる', () => {
    const drop = planned([10, { load: 90 }]);
    const [on, off] = [driven(autoJson(drop), 600).state, driven(autoJson(drop, put('start.rodAuto', false)), 600).state];
    expect([on.rod > 0.23, off.rod, on.neutron.toFixed(2), off.neutron.toFixed(2)]).toEqual([true, 0.2, '0.90', '0.90']);
    const [near, far] = [plant, plantOf(autoJson(put('start.rodAuto', false)))].map((of, i) => readRodControl(of, [on, off][i]!)!.error) as [number, number];
    expect([Math.abs(near) < 0.83, far > 3]).toEqual([true, true]);
  });

  /** 棒を入れている途中の状態 */
  const moving = driven(autoJson(planned([10, { load: 90 }])), 20).state;

  it('切ると、その場で止まり、「棒が着いた」は出ない。ならした食い違いは残る。入れ直すと、いまの位置から動かす', () => {
    expect([moving.rodControl?.way, moving.rod > 0.2]).toEqual([1, true]);
    const off = operate(moving, { rod: moving.rod });
    expect(off.rodControl).toEqual({ usual: moving.rodControl?.usual, way: 0 });
    let state = off;
    for (let i = 0; i < 2000; i += 1) {
      const next = tick(state);
      ({ state } = next);
      expect([next.events, state.rod, state.rodControl?.way]).toEqual([[], moving.rod, 0]);
    }
    const on = operate(state, { rod: null });
    expect([on.controls.rod, on.rod, on.rodControl]).toEqual([null, moving.rod, state.rodControl]);
    const { way, rate } = readRodControl(plant, on)!;
    expect([way, tick(on).state.rod - on.rod]).toEqual([1, expect.closeTo(rate / 200, 15)]);
    // もう入っているときは、何も変わらない
    expect(withControls(plant, on, { rod: null }).kind).toBe('unchanged');
  });

  it('自動の間に、数を入れると、切って、そこへ動かす。着いていない目標の途中で入れれば、その場から、自動で動かす', () => {
    const off = operate(moving, { rod: moving.rod + 0.02 });
    expect(off.rodControl?.way).toBe(0);
    let state = off;
    const events: PlantEvent[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const next = tick(state);
      ({ state } = next);
      events.push(...next.events);
    }
    expect([state.rod, events.map(({ kind }) => kind), (events[0]!.tick - moving.tick) / 200]).toEqual([off.controls.rod, ['rod-arrived'], expect.closeTo(0.02 * 190, 6)]);
    const half = tick(tick(off).state).state;
    const on = operate(half, { rod: null });
    const { way, rate } = readRodControl(plant, on)!;
    expect(tick(on).state.rod - half.rod).toBeCloseTo((way * rate) / 200, 15);
  });

  it('手でスクラムすると、棒はその場で止まり、向きは 0 に戻る。その後は、`null` も数も断る', () => {
    const scrammed = operate(moving, { scram: true });
    expect([scrammed.controls.rod, scrammed.rod, scrammed.rodControl]).toEqual([null, moving.rod, { usual: moving.rodControl?.usual, way: 0 }]);
    const manual = operate(operate(moving, { rod: 0.5 }), { scram: true });
    for (const state of [scrammed, manual]) {
      expect(([{ rod: null }, { rod: 0.3 }, { rod: null, load: 0.5 }] as const).map((change) => withControls(plant, state, change))).toEqual(Array(3).fill({ kind: 'refused', reason: 'scrammed' }));
      let now = state;
      for (let i = 0; i < 1000; i += 1) {
        ({ state: now } = tick(now));
        expect([now.rod, now.rodControl?.way]).toEqual([moving.rod, 0]);
      }
      expect(now.load).toBe(0);
    }
  });

  it('自動でスクラムした刻みでは、その時刻まで動き、向きは 0 に戻る', () => {
    // 流量が 90% を下回るところ。ポンプは止まっている
    const falling: State = { ...moving, flow: 0.9001, controls: { ...moving.controls, pump: false } };
    const { state, events } = tick(falling);
    const [scram] = events;
    expect([events.length, scram?.kind, state.rodControl?.way, falling.rodControl?.way]).toEqual([1, 'scram', 0, 1]);
    const at = scram!.tick - falling.tick;
    expect([at > 0.05, at < 0.95]).toEqual([true, true]);
    expect((state.rod - falling.rod) / (tick({ ...falling, controls: { ...falling.controls, autoScram: false } }).state.rod - falling.rod)).toBeCloseTo(at, 9);
  });

  it('手動の間も、食い違いを追いかけるので、入れ直した瞬間は、温度の差だけで動き出す', () => {
    const off = plantOf(autoJson(planned([10, { load: 90 }]), put('start.rodAuto', false)));
    const { state } = runTicks(off, 1800);
    const read = readRodControl(off, operate(state, { rod: null }, off))!;
    expect([Math.abs(read.lead) < 1e-3, read.error > 5, read.way]).toEqual([true, true, 1]);
  });

  it('予定の操作でも、切って動かし、入れられる。スクラムの後は、入れない', () => {
    const run = plantOf(autoJson(planned([10, { rod: 22 }], [20, { rod: null }], [30, { scram: true }], [40, { rod: null }], [50, { rod: 30, load: 50 }])));
    const states: State[] = [];
    const { state, events } = runTicks(run, 60, (each) => void (each.tick % 200 === 0 && states.push(each)));
    expect([states[17]!.rod, states[17]!.controls.rod, states[20]!.controls.rod, state.controls.rod, state.controls.load]).toEqual([0.22, 0.22, null, null, 0.5]);
    expect(named(run, events)).toEqual(['scheduled 10.000', 'rod-arrived 13.800', 'scheduled 20.000', 'scheduled 30.000', 'scram manual 30.000', 'scheduled 40.000', 'scheduled 50.000']);
    expect(events.flatMap((event) => (event.kind === 'scheduled' ? [event.skipped] : []))).toEqual([[], [], [], ['rod'], ['rod']]);
  });

  it('もう入っているときに、予定の操作で `null` を書いても、動かしている向きを忘れない', () => {
    // 合計が、動き出す境より小さく、止まる境より大きい所。向きを忘れると、ここで止まってしまう
    const drop = [10, { load: 90 }] as const;
    let at = 0;
    runTicks(plantOf(autoJson(planned(drop))), 600, (state) => {
      const read = readRodControl(plant, state)!;
      if (state.tick % 20 === 0 && read.way === 1 && read.total < 0.7) at = state.tick;
      return at === 0;
    });
    expect(at).toBeGreaterThan(2000);
    const statesOf = (...schedule: readonly (readonly [number, object])[]): readonly State[] => {
      const states: State[] = [];
      runTicks(plantOf(autoJson(planned(...schedule))), at / 200 + 1, (state) => void states.push({ ...state, applied: 0 }));
      return states;
    };
    expect(statesOf(drop, [at / 200, { rod: null }])).toStrictEqual(statesOf(drop));
  });

  it('自動の調整を計算しない原子炉では、`null` を例外にする。負荷は、15〜100% だけ', () => {
    const usual = plantOf(standard());
    expect(() => withControls(usual, initialState(usual), { rod: null })).toThrow('自動の調整を計算しない実験では、制御棒を自動にできません');
    for (const load of [0.1499, 0, 1.001, 1.1]) expect(() => withControls(plant, start, { load })).toThrow(RangeError);
    expect([0.15, 0.99].map((load) => operate(start, { load }).controls.load)).toEqual([0.15, 0.99]);
    for (const rod of [-0.01, 1.01, '自動', undefined] as Json[]) if (rod !== undefined) expect(() => withControls(plant, start, { rod })).toThrow(RangeError);
  });

  it('1 刻みごとに見る値に、読み出しと同じものが入る', () => {
    const glances: Glance[] = [];
    const states: State[] = [];
    startSection(plant, moving, 1, { onTick: (glance) => glances.push(glance) }).next();
    for (let state = moving; states.length < glances.length; ({ state } = tick(state))) states.push(state);
    expect(glances.map(({ rodControl }) => rodControl)).toEqual(states.map((state) => readRodControl(plant, state)));
  });
});

describe('端に着いたできごと（STP-20、設計書 9.5）', () => {
  const quiet = { ...start.controls, autoScram: false };
  /** 端の近くで、いちばん速く動かしている状態。水だけを、目標から離す */
  const near = (rod: number, error: number, others: Partial<State> = {}): State => ({ ...start, rod, water: start.water + error, rodControl: { usual: 0, way: error > 0 ? 1 : -1 }, controls: quiet, ...others });
  /** 1 刻みで、いちばん速く動く長さ */
  const reach = readRodControl(plant, near(0.5, 4))!.rate * plant.tickSeconds;
  /** 水の温度を、目標から `error` だけ離し、食い違いは、変わっていないことにする */
  const aside = (state: State, error: number): State => ({ ...state, water: start.water + error, rodControl: { usual: state.neutron - state.load, way: state.rodControl!.way } });
  const limits = (events: readonly PlantEvent[]): readonly unknown[] => events.flatMap((event) => (event.kind === 'rod-limit' ? [[event.end, event.tick]] : []));

  it('刻みの中で、着いた時刻に出す。棒は、0〜100% の外に出ない', () => {
    for (const share of [0.001, 0.25, 0.5, 0.999, 1]) {
      const [out, into] = [tick(near(reach * share, -4)), tick(near(1 - reach * share, 4))];
      expect([out.state.rod, into.state.rod]).toEqual([0, 1]);
      expect([limits(out.events), limits(into.events)]).toEqual([[['out', expect.closeTo(share, 6)]], [['in', expect.closeTo(share, 6)]]]);
    }
    expect([limits(tick(near(reach * 1.001, -4)).events), limits(tick(near(1 - reach * 1.001, 4)).events)]).toEqual([[], []]);
  });

  it('割り算の丸めで、刻みの終わりより後にならない', () => {
    let over = 0;
    for (let k = 0; k <= 50; k += 1) {
      const error = 1.7 + k * 0.02;
      const move = readRodControl(plant, near(0.5, error))!.rate * plant.tickSeconds;
      for (let i = -4; i <= 4; i += 1) {
        const rod = 1 - move + i * 2 ** -53;
        const { state, events } = tick(near(rod, error));
        expect(limits(events)).toHaveLength(state.rod === 1 ? 1 : 0);
        if (state.rod !== 1) continue;
        expect(events[0]!.tick).toBeLessThanOrEqual(1);
        // 残りが、1 刻みに動く長さより長いのに、足し算の丸めで、端に着いた
        if ((1 - rod) / move > 1) over += 1;
      }
    }
    expect(over).toBeGreaterThan(5);
  });

  it('着いたままの間は、出さない。離れて、また着けば、出す', () => {
    let state = near(reach * 0.5, -4);
    const seen: PlantEvent[] = [];
    const go = (count: number): void => {
      for (let i = 0; i < count; i += 1) {
        const next = tick(aside(state, error));
        ({ state } = next);
        seen.push(...next.events);
      }
    };
    let error = -4;
    go(50);
    expect([limits(seen).length, state.rod, state.rodControl?.way, readRodControl(plant, aside(state, -4))?.stuck]).toEqual([1, 0, -1, 'out']);
    error = 4;
    go(20);
    expect([limits(seen).length, state.rod > 0]).toEqual([1, true]);
    error = -4;
    go(50);
    expect([limits(seen).length, state.rod]).toEqual([2, 0]);
  });

  it('手で端に置いたときは、「棒が着いた」だけ。端で入れ直して、その先へ動かそうとしても、出さない', () => {
    const manual = near(reach * 0.5, -4, { controls: { ...quiet, rod: 0 }, rodControl: { usual: 0, way: 0 } });
    const { state, events } = tick(manual);
    expect([events.map(({ kind }) => kind), state.rod]).toEqual([['rod-arrived'], 0]);
    const on = operate(aside(state, -4), { rod: null });
    const next = tick(on);
    expect([readRodControl(plant, on)?.stuck, next.events, next.state.rod, next.state.rodControl?.way]).toEqual(['out', [], 0, -1]);
  });

  it('スクラムした刻みでは、棒が動くのは、その時刻まで。端に着けば、スクラムの前に並べる', () => {
    const falling = { flow: 0.9001, controls: { ...start.controls, pump: false } };
    const probe = tick(near(0.5, 4, falling));
    const at = probe.events.find(({ kind }) => kind === 'scram')!.tick;
    expect([at > 0.05, at < 0.95]).toEqual([true, true]);
    const kinds = (share: number): readonly string[] => tick(near(1 - reach * share, 4, falling)).events.map(({ kind }) => kind);
    expect([kinds(at * 0.999), kinds(at * 1.001)]).toEqual([['rod-limit', 'scram'], ['scram']]);
    // 着く時刻が、スクラムの時刻と、丸めの差しか違わない所
    let both = 0;
    for (let i = -200; i <= 200; i += 1) {
      const { events, state } = tick(near(1 - reach * at + i * 2 ** -53, 4, falling));
      expect(state.scram?.tick).toBe(events.at(-1)!.tick);
      if (events.length === 1) continue;
      both += 1;
      expect([events.map(({ kind }) => kind), events[0]!.tick <= events[1]!.tick, state.rod]).toEqual([['rod-limit', 'scram'], true, 1]);
    }
    expect(both).toBeGreaterThan(0);
  });

  it('同じ時刻なら、範囲の端より前に並べる', () => {
    // 1 刻みでちょうど着く。圧力は、初めから、範囲の端より高い
    const high = { pressure: PRESSURE_LIMIT + 1e4, boilingPressure: PRESSURE_LIMIT, reliefOpen: true };
    const { events } = tick(near(reach, -4, high));
    expect(events).toEqual([{ kind: 'rod-limit', tick: 1, end: 'out' }, { kind: 'range-end', tick: 1, reason: 'pressure' }]);
  });

  it('大きなできごとなので、区間は、そこで終わる。「次のできごとまで」も、そこで止まる', () => {
    expect(isMajor({ kind: 'rod-limit', tick: 0, end: 'out' })).toBe(true);
    // ホウ素を濃くし続けると、棒を抜いて補い、数分で抜ききる
    const session = createSession(slowPlant);
    session.control({ boron: 2000 });
    expect(session.nextEvent()).toEqual({ kind: 'event' });
    const { state, events } = session.current;
    expect([events.map(({ kind }) => kind), state.rod, state.tick]).toEqual([['rod-limit'], 0, Math.ceil(events[0]!.tick)]);
    expect([state.tick / 200 > 300, state.tick / 200 < 900]).toEqual([true, true]);
    // 着いたままなので、続けて進めても、もう出ない
    session.step(600);
    expect([session.current.events, session.current.state.rod, readRodControl(slowPlant, session.current.state)?.stuck]).toEqual([[], 0, 'out']);
  });

  it('ホウ素を薄め続けると、入れきる。その後も薄まれば、`in` のまま。ホウ素の目標は、自動の調整では動かない（PHY-33）', () => {
    // 棒を 99% まで入れて、ホウ素で釣り合わせた状態から始める
    const boron = 800 - (4000 * (rodShare(0.99) - rodShare(0.2))) / 8;
    const first = initialState(slowPlant);
    const deep: State = { ...first, rod: 0.99, slow: { ...first.slow!, boron }, controls: { ...first.controls, boron: 1 } };
    const session = createSession(slowPlant, { opening: { state: deep } });
    expect(session.nextEvent()).toEqual({ kind: 'event' });
    expect([session.current.state.rod, session.current.events.map(({ kind }) => kind)]).toEqual([1, ['rod-limit']]);
    session.step(60);
    expect([readRodControl(slowPlant, session.current.state)?.stuck, session.current.state.controls.boron]).toEqual(['in', 1]);
  });
});

describe('区間（ENG-04・PHY-34、AD-59）', () => {
  /** 決まった操作で、`length` 秒の区間を続けて、1 時間進める。大きなできごとで切れても、続ける */
  const hourBy = (of: Plant, length: 1 | 60 | 3600, from: State = initialState(of)): { state: State; events: readonly PlantEvent[] } => {
    let state = from;
    const events: PlantEvent[] = [];
    while (state.tick < from.tick + 3600 * 200) {
      const result = advance(of, state, length);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      ({ state } = result);
      events.push(...result.events);
    }
    return { state, events };
  };
  const cases: Record<string, Json> = {
    '負荷を急に下げる': autoJson(planned([10, { load: 90 }])),
    '係数がどちらも 0': autoJson(planned([10, { load: 90 }]), flat),
    '入り切りと手の操作': autoJson(planned([10, { load: 60 }], [100, { rod: 40 }], [400, { rod: null }], [900, { load: 100 }], [2000, { scram: true }])),
    'キセノンを計算し、棒を抜ききる': autoSlowJson(planned([10, { boron: 860 }])),
  };

  it.each(Object.entries(cases))('%s: 1 時間を、1 回で進めても、短い区間を続けても、ビットまで同じ', (name, json) => {
    const of = plantOf(json);
    const whole = hourBy(of, 3600);
    for (const length of [1, 60] as const) expect(hourBy(of, length)).toStrictEqual(whole);
    if (name === 'キセノンを計算し、棒を抜ききる') expect(whole.events.map(({ kind }) => kind)).toContain('rod-limit');
  });

  it('エネルギーの収支の残りは、いままでと同じ大きさ（PHY-07）', () => {
    for (const json of Object.values(cases)) {
      const session = createSession(plantOf(json));
      for (let i = 0; i < 8; i += 1) {
        session.step(600);
        const { energy } = session.current;
        expect(Math.abs(energy!.residual)).toBeLessThan(Math.max(100, (energy!.fission + energy!.decay) * 1e-6));
      }
    }
  });

  it('でたらめな操作でも、棒は、いちばん速い速さを超えず、向きと逆に動かず、端の外に出ない', () => {
    const random = randomNumbers(8);
    let [moved, stopped] = [0, 0];
    for (let run = 0; run < 12; run += 1) {
      const of = plantOf((run % 2 ? autoSlowJson : autoJson)(...(run % 3 === 0 ? [flat] : [])));
      let state = initialState(of);
      for (let i = 0; i < 20_000; i += 1) {
        if (i % 1500 === 700) {
          const changes: readonly Change[] = [{ rod: null }, { rod: state.rod }, { rod: random() }, { load: 0.15 + random() * 0.85 }, { rod: null, load: random() < 0.5 ? 0.15 : 1 }, { autoScram: random() < 0.3 }];
          const result = withControls(of, state, i > 18_000 ? { scram: true } : changes[Math.floor(random() * changes.length)]!);
          if (result.kind === 'changed') ({ state } = result);
        }
        const { state: next, events } = tick(state, of);
        const shift = next.rod - state.rod;
        if (!(Math.abs(shift) <= reachOf(of) * (1 + 1e-9)) || next.rod < 0 || next.rod > 1) throw new Error(`速さか範囲: ${state.rod} → ${next.rod}`);
        if (state.controls.rod === null) {
          const { way, isAuto } = readRodControl(of, state)!;
          if (Math.sign(shift) !== way && !(shift === 0 && next.scram)) throw new Error(`向き ${way}、動き ${shift}`);
          if (isAuto && shift !== 0) moved += 1;
          if (!isAuto) stopped += 1;
        }
        state = next;
        if (events.some(({ kind }) => kind === 'range-end')) break;
      }
    }
    expect([moved > 5000, stopped > 1000]).toEqual([true, true]);
  });
  const reachOf = (of: Plant): number => of.reactivity.rodRate / 200;

  it('崩壊熱や遅発中性子の群の数は、いままでと同じ（DEF-18）', () => {
    expect([start.precursors.length, start.decay.length, Object.keys(start).sort()]).toEqual([DELAYED_GROUPS.length, 9, Object.keys(initialState(plantOf(standard()))).sort()]);
  });
});
