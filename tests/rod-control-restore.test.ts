// 自動の調整の原子炉の、外から来た状態と、直前の記録とのつながり（SHR-01・SHR-02・SHR-04・SHR-09。設計書 9.6、AD-37・AD-61）
import { describe, expect, it } from 'vitest';
import { advance, type Change, createSession, initialState, type Plant, restoreState, type State, withControls } from '../src/engine/pwr-only';
import { rodShare } from '../src/engine/constants';
import { autoJson, autoSlowJson, flat, type Json, planned, plantOf, put, randomNumbers, shifted, standard } from './helpers';

const plant = plantOf(autoJson());
const start = initialState(plant);
/** URL を通したのと同じく、文字にして読み戻した値 */
const sent = (state: State): Json => {
  const json: Json = JSON.parse(JSON.stringify(state));
  delete json.applied;
  return json;
};
const pass = (state: Json, of: Plant = plant): boolean => restoreState(of, state) !== null;
const isDropped = (of: Plant, before: State, state: State): boolean => createSession(of, { opening: { state, before } }).droppedBefore;
const next = (of: Plant, from: State, length: 0.1 | 1 | 60 | 600 | 3600 = 0.1): State => {
  const result = advance(of, from, length);
  if (result.kind !== 'advanced') throw new Error(result.kind);
  return result.state;
};
/** 負荷を下げて、棒を入れている途中 */
const moving = next(plantOf(autoJson(planned([10, { load: 90 }]))), next(plantOf(autoJson(planned([10, { load: 90 }]))), start, 60), 1);
const inserting: State = { ...moving, applied: 0 };

describe('外から来た状態（SHR-02、設計書 9.6）', () => {
  it('入り切り・手の操作・スクラム・端に着いた所を含む記録が、ビットまで同じに受け渡せて、直前の記録とつながる（SHR-01・SHR-04）', () => {
    const seen = { auto: 0, manual: 0, moving: 0, scrammed: 0, limit: 0, control: 0 };
    for (const seed of [1, 2, 3, 4]) {
      const random = randomNumbers(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
      const isSlow = seed % 2 === 0;
      const of = plantOf((isSlow ? autoSlowJson : autoJson)(put('start.autoScram', seed < 3), ...(seed === 3 ? [flat] : [])));
      const session = createSession(of);
      if (isSlow) session.control({ boron: 2000 });
      for (let i = 0; i < 120; i += 1) {
        const before = session.current.state;
        const { rod } = before;
        if (i > 20 && random() < 0.35) {
          const change = pick<Change>([{ rod: null }, { rod: null }, { rod }, { rod: Math.round(random() * 200) / 200 }, { load: 0.15 + Math.round(random() * 85) / 100 }, { load: 0.9 }, ...(i > 100 ? [{ scram: true } as const] : [])]);
          if (session.control(change).kind !== 'changed') continue;
        } else if (session.step(i <= 20 ? 60 : pick([0.1, 1, 1, 60]))) break;
        const { state, events, energy, cause } = session.current;
        const [read, earlier] = [restoreState(of, sent(state)), restoreState(of, sent(before))];
        if (JSON.stringify(read) !== JSON.stringify(state)) expect(read).toStrictEqual(state);
        const opened = createSession(of, { opening: { state: read!, before: earlier } });
        expect([opened.droppedBefore, opened.current.events, opened.current.energy, opened.current.cause]).toEqual([false, events, energy, cause]);
        seen[state.scram ? 'scrammed' : state.controls.rod === null ? 'auto' : 'manual'] += 1;
        if (state.rodControl?.way !== 0) seen.moving += 1;
        if (cause.kind === 'control') seen.control += 1;
        if (events.some(({ kind }) => kind === 'rod-limit')) seen.limit += 1;
      }
    }
    expect(Object.entries(seen).filter(([, count]) => count === 0)).toEqual([]);
  });

  it('棒が動いている途中で、手でスクラムし、時間を進めずに受け渡せる（5A-04）', () => {
    const result = withControls(plant, inserting, { scram: true });
    if (result.kind !== 'changed') throw new Error(result.kind);
    expect([inserting.rodControl?.way, restoreState(plant, sent(result.state))?.rodControl?.way]).toEqual([1, 0]);
    expect(isDropped(plant, inserting, result.state)).toBe(false);
    const session = createSession(plant, { opening: { state: result.state, before: inserting } });
    expect([session.stepBack(), session.current.state]).toEqual([true, inserting]);
  });

  it('`rodControl` は、無いか、値が外れていれば断る', () => {
    const { usual, way } = inserting.rodControl!;
    expect(pass(sent(inserting))).toBe(true);
    for (const rodControl of [undefined, null, 0, [], {}, { usual }, { way }, { usual: null, way }, { usual: '0', way }, { usual: Number.NaN, way }, { usual, way: 0.5 }, { usual, way: 2 }, { usual, way: '1' }, { usual, way: true }, { usual, way: null }]) expect(pass({ ...sent(inserting), rodControl }), JSON.stringify(rodControl)).toBe(false);
    expect([-10, 10, -10.01, 10.01, Infinity].map((value) => pass({ ...sent(inserting), rodControl: { usual: value, way } }))).toEqual([true, true, false, false, false]);
    expect(([-1, 0, 1] as const).map((value) => pass({ ...sent(inserting), rodControl: { usual, way: value } }))).toEqual([true, true, true]);
    // 自動の調整を計算しない原子炉にあれば、断る
    const usualPlant = plantOf(standard());
    expect([null, undefined, { usual: 0, way: 0 }].map((rodControl) => pass({ ...sent(initialState(usualPlant)), rodControl }, usualPlant))).toEqual([true, true, false]);
  });

  it('動かす向きを持てるのは、自動の調整が動かしている間だけ', () => {
    const manual = { ...sent(inserting), controls: { ...inserting.controls, rod: 0.3 } };
    const scrammed = { ...sent(inserting), scram: { reason: 'manual', tick: inserting.tick } };
    for (const state of [manual, scrammed]) expect(([-1, 0, 1] as const).map((way) => pass({ ...state, rodControl: { usual: 0, way } }))).toEqual([false, true, false]);
  });

  it('制御棒の目標は、`null` か 0〜100%。負荷の目標は 15〜100%。いまの負荷は、スクラムの後だけ、15% より低くてよい', () => {
    const goal = (rod: unknown): boolean => pass({ ...sent(start), controls: { ...start.controls, rod } });
    expect([null, 0, 1, 0.5, -0.01, 1.01, undefined, '', 'auto', false].map(goal)).toEqual([true, true, true, true, false, false, false, false, false, false]);
    const usual = plantOf(standard());
    expect(pass({ ...sent(initialState(usual)), controls: { ...initialState(usual).controls, rod: null } }, usual)).toBe(false);
    const demand = (load: number): boolean => pass({ ...sent(start), controls: { ...start.controls, load } });
    expect([0.15, 1, 0.149, 1.001, 0].map(demand)).toEqual([true, true, false, false, false]);
    const now = (load: number, scram: unknown = null): boolean => pass({ ...sent(start), load, tick: 100, scram });
    expect([0.15, 1, 0.149, 1.001, 0].map((load) => now(load))).toEqual([true, true, false, false, false]);
    expect([0.15, 1, 0.149, 1.001, 0, -0.01].map((load) => now(load, { reason: 'manual', tick: 100 }))).toEqual([true, true, true, false, true, false]);
  });
});

describe('直前の記録とのつながり（SHR-04、AD-37・AD-61）', () => {
  it('ならした食い違いは、10⁻⁹ まで。動かす向きは、同じでなければ、つながらない', () => {
    const state = next(plant, inserting);
    const { usual, way } = state.rodControl!;
    const lost = (rodControl: State['rodControl']): boolean => isDropped(plant, inserting, { ...state, rodControl });
    expect([0, 0.9e-9, -0.9e-9, 1.1e-9, -1.1e-9].map((by) => lost({ usual: usual + by, way }))).toEqual([false, false, false, true, true]);
    expect([lost({ usual, way: 0 }), lost({ usual, way: -1 })]).toEqual([true, true]);
    // 操作は計算をしないので、差を許さない
    const off = withControls(plant, inserting, { rod: inserting.rod });
    if (off.kind !== 'changed') throw new Error(off.kind);
    expect([isDropped(plant, inserting, off.state), isDropped(plant, inserting, { ...off.state, rodControl: { usual: off.state.rodControl!.usual + 1e-12, way: 0 } })]).toEqual([false, true]);
  });

  it('温度に許す差は、自動の調整の原子炉だけ 10⁻⁶ ℃。ほかは 10⁻⁸ ℃ のまま（P110）', () => {
    const usual = plantOf(standard());
    const lost = (of: Plant, key: 'fuel' | 'water' | 'steamSide', by: number): boolean => {
      const before = initialState(of);
      const state = next(of, before, 1);
      return isDropped(of, before, { ...state, [key]: state[key] + by });
    };
    for (const key of ['fuel', 'water', 'steamSide'] as const) {
      expect([0.9e-6, -0.9e-6, 1.1e-6, -1.1e-6].map((by) => lost(plant, key, by)), key).toEqual([false, false, true, true]);
      expect([0.9e-8, -0.9e-8, 1.1e-8, -1.1e-8].map((by) => lost(usual, key, by)), key).toEqual([false, false, true, true]);
    }
  });

  it('係数がどちらも 0 の、1 時間の区間も、`Math.exp` の最後の桁が違うブラウザーで、つながる（P110）', () => {
    const make = (): Plant => plantOf(autoJson(planned([10, { load: 90 }]), flat));
    const before = next(make(), initialState(make()), 60); // 予定の操作の時刻で切れる
    const state = next(make(), before, 3600);
    expect([before.tick, state.tick]).toEqual([2000, 720_000]);
    let worst = 0;
    for (const by of [-4, 4]) {
      shifted(by, () => {
        const other = make();
        expect(isDropped(other, before, state), String(by)).toBe(false);
        if (by === 4) worst = Math.abs(next(other, before, 3600).water - state.water);
      });
    }
    expect(worst).toBeGreaterThan(1e-8); // いままでの許す差では、つながらない場面を見ている
  });

  it('端に着いた瞬間の境。すぐ手前へずらした記録も、逆も、つながらない', () => {
    // 係数はどちらも 0。棒の分はホウ素で打ち消すので、水が目標から離れていても、出力は動かない
    const of = plantOf(autoSlowJson(flat));
    for (const [end, error] of [[0, -4], [1, 4]] as const) {
      const inside = (gap: number): number => (end === 0 ? gap : 1 - gap);
      const at = (gap: number): State => {
        const first = initialState(of);
        const boron = 800 - (4000 * (rodShare(inside(gap)) - rodShare(0.2))) / 8;
        return { ...first, tick: 2000, rod: inside(gap), water: first.water + error, rodControl: { usual: 0, way: end === 0 ? -1 : 1 }, slow: { ...first.slow!, boron }, controls: { ...first.controls, boron } };
      };
      /** 0.1 秒で、端に着く。その直後と、着く直前の区間 */
      const before = at(0.0005);
      const arrived = next(of, before, 1);
      expect([arrived.rod, arrived.tick - before.tick < 200]).toEqual([end, true]);
      expect(isDropped(of, before, arrived)).toBe(false);
      expect(isDropped(of, before, { ...arrived, rod: inside(5e-10) })).toBe(true);
      // 着かずに終わる区間。端までは、許す差の中
      const swept = Math.abs(next(of, at(0.3)).rod - inside(0.3));
      const short = at(swept + 5e-10);
      const almost = next(of, short);
      expect([almost.rod !== end, Math.abs(almost.rod - end) < 1e-9]).toEqual([true, true]);
      expect([isDropped(of, short, almost), isDropped(of, short, { ...almost, rod: end })]).toEqual([false, true]);
    }
  });

  it('手動の間は、「棒が着いたか」を、いままでどおり境にする', () => {
    const goal = 0.2 + 20.5 / (190 * 200);
    const manual: State = { ...start, tick: 2000, controls: { ...start.controls, rod: goal } };
    const state = next(plant, manual);
    expect(isDropped(plant, manual, state)).toBe(false);
    const close: State = { ...manual, controls: { ...manual.controls, rod: state.rod + 5e-10 } };
    const almost = next(plant, close);
    expect([almost.rod === close.controls.rod, isDropped(plant, close, almost), isDropped(plant, close, { ...almost, rod: close.controls.rod! })]).toEqual([false, false, true]);
  });
});
