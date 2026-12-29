// 沸騰水型の系統図の形（UI-18。設計書 7.8、P63、付録 F.10）
import { describe, expect, it } from 'vitest';
import { initialState, inspect, type StateOf } from '../../src/engine';
import { plantOf } from '../../src/share/experiment';
import { BWR_CORE, bubblesFor, bwrDrawingOf, bwrFlowsOf } from '../../src/ui/model/bwr-plant';
import { createDrift } from '../../src/ui/model/drift';
import { PITCH } from '../../src/ui/model/plant';
import { bwr, runTicks } from './helpers';

type State = StateOf<'bwr'>;
const steady = bwr();
const start = initialState(steady) as State;
const AREA = BWR_CORE.width * BWR_CORE.height;
/** 面積の合計 ÷ 炉心の面積 */
const covered = (share: number): number => bubblesFor(share).reduce((sum, { r }) => sum + Math.PI * r * r, 0) / AREA;
/** 升が一杯になる、泡の割合 */
const FULL = (Math.PI / 4) * 0.98;

describe('泡の丸（P63）', () => {
  it('面積の合計 ÷ 炉心の面積が、泡の割合になる。76.97% から先は、そこで止まる', () => {
    expect(FULL).toBeCloseTo(0.7697, 4);
    for (let share = 0; share <= 0.769; share += 0.001) expect(Math.abs(covered(share) - share)).toBeLessThan(0.0002);
    for (const share of [0.77, 0.8, 0.9, 1]) expect([share, bubblesFor(share)]).toEqual([share, bubblesFor(0.95)]);
    expect(Math.abs(covered(1) - FULL)).toBeLessThan(0.0002);
    expect(bubblesFor(0).every(({ r }) => r === 0)).toBe(true);
  });

  it('いつも 100 個で、中心は動きすぎず、重ならず、炉心からはみ出さない', () => {
    for (let share = 0; share <= 1; share += 0.01) {
      const bubbles = bubblesFor(share);
      expect(bubbles).toHaveLength(100);
      bubbles.forEach(({ x, y, r }, i) => {
        const [left, top] = [x - BWR_CORE.left, y - BWR_CORE.top];
        // 丸めのぶんだけは、許す
        expect(Math.min(left - r, top - r, BWR_CORE.width - left - r, BWR_CORE.height - top - r)).toBeGreaterThan(-0.011);
        for (const other of bubbles.slice(i + 1)) if (Math.hypot(other.x - x, other.y - y) < other.r + r - 0.011) throw new Error(`${share}: 丸が重なる`);
      });
    }
  });

  it('上の段ほど大きい。泡がふえれば、どの丸も小さくならない', () => {
    let before = bubblesFor(0);
    for (let share = 0.01; share <= 0.77; share += 0.01) {
      const bubbles = bubblesFor(share);
      for (let i = 10; i < 100; i += 1) expect(bubbles[i]!.r).toBeLessThanOrEqual(bubbles[i - 10]!.r);
      bubbles.forEach(({ r }, i) => expect(r).toBeGreaterThanOrEqual(before[i]!.r));
      before = bubbles;
    }
    // 定格では、いちばん上の段の面積が、いちばん下の段の 4 倍
    const rated = bubblesFor(0.35446);
    expect((rated[0]!.r / rated[99]!.r) ** 2).toBeCloseTo(4, 2);
  });
});

describe('図に描く値（UI-18）', () => {
  it('定格では、棒は 15%、泡は 35.4%、逃がし弁と復水器への弁は閉じている。弁は、最大（110%）に対する割合だけ空く', () => {
    const drawing = bwrDrawingOf(steady, start);
    expect(drawing).toMatchObject({ rod: 0.15, valve: 1, isFixed: false, relief: 0, flows: { recirculation: 1, bypass: 0, relief: 0 } });
    expect(drawing.gap).toBeCloseTo(1 / 1.1, 12);
    expect(drawing.flows.turbine).toBeCloseTo(1, 12);
    expect(drawing.bubbles).toEqual(bubblesFor(inspect(steady, start).void));
  });

  it('流れの印は、タービン・復水器・逃がし弁へ行く熱を、定格の熱出力で割ったもの', () => {
    let isBypassed = false;
    let isRelieved = false;
    for (const plant of [plantOf('bwr-valve-1'), bwr(['start.autoScram', false], ['schedule', [{ at: 0.5, set: { valve: 80 } }]])]) {
      runTicks(plant as typeof steady, 60, (state) => {
        const flows = bwrFlowsOf(plant, state as State);
        const now = inspect(plant, state as State);
        expect([flows.recirculation, flows.turbine * 3e9, flows.bypass * 3e9, flows.relief * 3e9]).toEqual([state.flow, expect.closeTo(now.turbine, 3), expect.closeTo(now.bypass, 3), expect.closeTo(now.relief, 3)]);
        isBypassed ||= flows.bypass > 0;
        isRelieved ||= flows.relief > 0;
        for (const value of Object.values(flows)) expect(Number.isFinite(value) && value >= 0).toBe(true);
      });
    }
    expect([isBypassed, isRelieved]).toEqual([true, true]);
  });

  it('逃がし弁の開きは、圧力だけで決まる。蒸気の量ではない（3B-09）', () => {
    // 7.72 MPa で開き始め、7.86 MPa で全部開く
    const at = (pressure: number, void_ = start.void): number => bwrDrawingOf(steady, { ...start, pressure: pressure * 1e6, void: void_ }).relief;
    expect([at(7.03), at(7.72), at(7.86), at(8.5)]).toEqual([0, 0, 1, 1]);
    expect(at(7.79)).toBeCloseTo(0.5, 9);
    // 全部開いて流れる熱は、定格の熱出力の 68% で、開きの 100% とは違う
    expect(bwrFlowsOf(steady, { ...start, pressure: 7.86e6 }).relief).toBeCloseTo(0.68, 6);
  });

  it('手で決めた開きなら、固定。1.1 倍より開いていても、すき間は 1 まで', () => {
    const held = { ...start, valve: 1.1, controls: { ...start.controls, valve: 1.1 } };
    expect(bwrDrawingOf(steady, held)).toMatchObject({ valve: 1.1, gap: 1, isFixed: true });
    expect(bwrDrawingOf(steady, { ...held, valve: 0 })).toMatchObject({ gap: 0, isFixed: true });
  });
});

describe('流れの印のずれ（1B-10）', () => {
  it('図が時間を追って動いている間だけ、流れの速さで進む。炉型ごとの流れの名前を持つ', () => {
    const state = { ...start, flow: 0.6 };
    const player = { plant: steady, shown: { state }, isMoving: false };
    const drift = createDrift<'bwr'>(player);
    drift.advance(1);
    expect(drift.offsets).toEqual({ recirculation: 0, turbine: 0, bypass: 0, relief: 0 });
    player.isMoving = true;
    drift.advance(0.1);
    expect(drift.offsets.recirculation).toBeCloseTo(0.6 * 9, 9);
    expect(drift.offsets.turbine).toBeCloseTo(9, 9);
    expect(drift.offsets.bypass).toBe(0);
    drift.advance(100);
    for (const offset of Object.values(drift.offsets)) expect(offset >= 0 && offset < PITCH).toBe(true);
  });
});
