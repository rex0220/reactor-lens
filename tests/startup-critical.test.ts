// 起動の原子炉の、「臨界に届いた」というできごと（STP-18。設計書 8.5、AD-51）
import { describe, expect, it } from 'vitest';
import { advance, createSession, initialState, inspect, isMajor, type Plant, SECTION_LENGTHS, type State } from '../src/engine/pwr-only';
import { HOT_POWER } from '../src/engine/constants';
import { advanceTick } from '../src/engine/tick';
import { acting, plantOf, put, startupJson } from './helpers';
import { named, runTicks } from './run';

const plant = plantOf(startupJson());
const still = initialState(plant);
const reactivityOf = (of: Plant, state: State): number => inspect(of, state).reactivity.total;

describe('臨界に届いた（STP-18、設計書 8.5）', () => {
  const only = (kind: string, of: Plant, seconds: number): string[] => named(of, runTicks(of, seconds).events).filter((name) => name.startsWith(kind));
  /** `scale` 倍の出力にした状態。温度と棒はそのまま */
  const scaled = (state: State, neutron: number): State => ({ ...state, neutron, precursors: state.precursors.map((level) => (level * neutron) / state.neutron), decay: state.decay.map((level) => (level * neutron) / state.neutron) });
  const kindsAfter = (state: State, of = plant): string[] => {
    const result = advanceTick(of, state);
    if (typeof result === 'string') throw new Error(result);
    return result.events.map(({ kind }) => kind);
  };
  const story = acting([[10, { rod: 42 }]]);
  /** 臨界に届く、1 刻み前 */
  const eve = ((): State => {
    let last = initialState(story);
    runTicks(story, 119.06, (now) => void (last = now));
    return last;
  })();

  it('大きなできごと。区間はそこで終わり、「次のできごとまで」もそこで止まる。棒が着くのは、その後', () => {
    expect(isMajor({ kind: 'critical', tick: 0 })).toBe(true);
    const session = createSession(story);
    expect([session.nextEvent(), session.nextEvent()]).toEqual([{ kind: 'scheduled' }, { kind: 'event' }]);
    const { state, events } = session.current;
    expect(named(story, events)).toEqual(['scheduled 10.000', 'critical 119.060']);
    expect(state.tick).toBe(23_813);
    expect(state.rod * 100).toBeCloseTo(42.6, 2);
    expect([eve, state].map((each) => reactivityOf(story, each) >= 0)).toEqual([false, true]);
    // 時刻は、刻みの初めと終わりの反応度を、直線で結んで求める
    const [low, high] = [eve, state].map((each) => reactivityOf(story, each)) as [number, number];
    expect(events.at(-1)?.tick).toBeCloseTo(eve.tick + low / (low - high), 9);
    const { position } = session.current;
    session.nextEvent();
    expect(named(story, session.record(position + 1).events)).toEqual(['rod-arrived 120.200']);
  });

  it('どの長さで進めても、同じ所で終わる（ENG-04）', () => {
    const ends = SECTION_LENGTHS.map((length) => {
      let state = initialState(story);
      for (;;) {
        const result = advance(story, state, length);
        if (result.kind !== 'advanced') throw new Error(result.kind);
        ({ state } = result);
        if (result.events.some(isMajor)) return state;
      }
    });
    for (const end of ends) expect(end).toStrictEqual(ends[0]);
  });

  it('刻みの初めの核分裂の出力が 0.01% より小さいときだけ出す。終わりの出力では決めない（AD-51）', () => {
    const under = HOT_POWER * (1 - 1e-12);
    expect([kindsAfter(scaled(eve, under)), kindsAfter(scaled(eve, HOT_POWER))]).toEqual([['critical'], []]);
    // 遅発中性子がほとんど無いと、1 刻みで 0.01% を大きく下回る。初めが 0.01% 以上なら、反応度の符号が違っても、出ない
    const fading = (rod: number): State => ({ ...scaled(eve, HOT_POWER), rod, precursors: Array<number>(6).fill(1e-12) });
    for (const rod of [eve.rod, eve.rod - 1e-4]) {
      const next = advanceTick(plant, fading(rod));
      expect(typeof next !== 'string' && [next.state.neutron < HOT_POWER / 2, next.events]).toEqual([true, []]);
    }
    expect([eve.rod, eve.rod - 1e-4].map((rod) => reactivityOf(plant, fading(rod)) < 0)).toEqual([true, false]);
  });

  it('棒を戻して止め、もう一度抜けば、もう一度出る。まだ熱が出ていれば、出ない', () => {
    const again = acting([[10, { rod: 42 }], [200, { rod: 45 }], [400, { rod: 42 }]]);
    expect(only('critical', again, 600)).toHaveLength(2);
    const hot = acting([[10, { rod: 42 }], [3600, { rod: 43 }], [3601.5, { rod: 42 }]]);
    let crossed = 0;
    let last = initialState(hot);
    const { events } = runTicks(hot, 3700, (now) => {
      if (now.tick > 3602 * 200 && reactivityOf(hot, last) < 0 && reactivityOf(hot, now) >= 0) crossed += 1;
      last = now;
    });
    expect([events.filter(({ kind }) => kind === 'critical').length, crossed]).toEqual([1, 1]);
  });

  it('棒を動かさなくても、負荷をかけて水が冷えれば届く（P80・P81）', () => {
    const cooled = acting([[10, { rod: 44 }], [600, { load: 1 }]]);
    const { state, events } = runTicks(cooled, 1000);
    const [, , , reached] = events;
    expect(events.map(({ kind }) => kind)).toEqual(['scheduled', 'rod-arrived', 'scheduled', 'critical']);
    expect((reached!.tick / 200 - 600).toFixed(0)).toBe('353');
    expect([state.rod, state.water < still.water]).toEqual([0.44, true]);
  });

  it.each([
    ['負荷 5%・10%', [[10, { rod: 42 }], [3600, { load: 5 }], [5400, { load: 10 }]]],
    ['負荷 10% から 0% へ', [[10, { rod: 42 }], [3600, { load: 10 }], [5400, { load: 0 }]]],
    ['ポンプを切って入れる', [[10, { rod: 42 }], [3600, { pump: false, autoScram: false }], [4200, { pump: true }]]],
    ['42.5% に戻して 4 時間おき、負荷 1%', [[10, { rod: 42 }], [3600, { rod: 42.5 }], [18_000, { load: 1 }]]],
  ] as const)('標準の係数では、熱が出た後に 0 をまたいでも、出ない: %s（付録 G.2）', (_, schedule) => {
    const run = acting(schedule);
    let [crossed, lowest] = [0, 1];
    let last = initialState(run);
    let was = reactivityOf(run, last);
    const { events } = runTicks(run, schedule.at(-1)![0] + 1800, (now) => {
      const is = reactivityOf(run, now);
      if (now.tick > 3600 * 200) lowest = Math.min(lowest, now.neutron);
      if (was < 0 && is >= 0 && last.neutron >= HOT_POWER) crossed += 1;
      [last, was] = [now, is];
    });
    expect(events.filter(({ kind }) => kind === 'critical')).toHaveLength(1);
    expect(crossed).toBeGreaterThan(0);
    expect(lowest).toBeGreaterThan(4 * HOT_POWER);
  });

  it('係数をいちばん強くすると、42.5% では臨界の手前へ戻る。負荷をかけると、もう一度出る（4A-02）', () => {
    const run = acting([[10, { rod: 42.5 }], [28_800, { load: 1 }]], put('core.doppler', -5), put('core.moderator', -40));
    let most = 0;
    const { events } = runTicks(run, 28_900, ({ neutron }) => void (most = Math.max(most, neutron)));
    const found = events.filter(({ kind }) => kind === 'critical').map(({ tick }) => tick / 200);
    expect([found.length, most < HOT_POWER, (found[1]! - 28_800).toFixed(1)]).toEqual([2, true, '15.3']);
  });

  it('スクラムした後は、反応度が 0 以上になっても出さない', () => {
    // 燃料だけが熱い、外から作った状態。冷える速さが、棒の入り始めより大きいので、1 刻みで 0 をまたぐ
    const hot = (rod: number): State => ({ ...still, fuel: still.fuel + 400, rod, controls: { ...still.controls, rod } });
    let [out, into] = [0, 1];
    for (let i = 0; i < 60; i += 1) {
      const middle = (out + into) / 2;
      if (reactivityOf(plant, hot(middle)) > -0.2e-5) out = middle;
      else into = middle;
    }
    const made = hot(into);
    const scram = { reason: 'manual', tick: made.tick } as const;
    for (const state of [made, { ...made, scram }]) {
      const next = advanceTick(plant, state);
      if (typeof next === 'string') throw new Error(next);
      expect([reactivityOf(plant, state) < 0, reactivityOf(plant, next.state) >= 0]).toEqual([true, true]);
      expect(next.events.map(({ kind }) => kind)).toEqual(state.scram ? [] : ['critical']);
    }
  });

  it('同じ刻みで起きたことは、時刻の順に並べる。スクラムより後にはならない', () => {
    // 臨界に届いた、すぐ後に、棒が着く
    const reach = 0.005 / 190;
    expect(kindsAfter({ ...eve, controls: { ...eve.controls, rod: eve.rod - reach * 0.999 } })).toEqual(['critical', 'rod-arrived']);
    // 1 刻みの 9 割の所で、流量が下がってスクラムする。棒はそこで止まり、落ち始める
    const slowing = { ...eve, controls: { ...eve.controls, pump: false } };
    const next = advanceTick(plant, slowing);
    if (typeof next === 'string') throw new Error(next);
    const flow = 0.9 + 0.9 * (slowing.flow - next.state.flow) * (0.9 / slowing.flow) ** 2;
    const gaps = Array.from({ length: 200 }, (_, i) => eve.rod - reach + (i / 100) * reach).flatMap((rod) => {
      const result = advanceTick(plant, { ...slowing, flow, rod });
      if (typeof result === 'string') throw new Error(result);
      const [first, second, ...rest] = result.events;
      if (first?.kind !== 'critical' || second === undefined) return [];
      expect([second.kind, rest]).toEqual(['scram', []]);
      return [second.tick - first.tick];
    });
    // 刻みの初めと終わりを直線で結んだ時刻が、スクラムより後になる位置もある。そのときは、スクラムと同じ時刻にする
    expect([gaps.some((gap) => gap > 0.1), gaps.some((gap) => gap === 0), gaps.every((gap) => gap >= 0)]).toEqual([true, true, true]);
  });
});
