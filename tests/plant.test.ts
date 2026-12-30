import { describe, expect, it } from 'vitest';
import { advance, inspect, initialState, parsePlant, type Plant, type State, withControls } from '../src/engine/pwr-only';
import { type PwrSampleId as SampleId, SAMPLE_IDS, SAMPLES } from '../src/samples';
import { createDrift } from '../src/ui/model/drift';
import { dashFor, drawingOf, flowsOf, frameFor, fuelColor, insertionFor, PITCH, SHAPES, waterColor } from '../src/ui/model/plant';
import { runTicks } from './run';

// 系統図の形（UI-03。設計書 5.7）

const sampleOf = (id: SampleId): Plant => {
  const result = parsePlant(SAMPLES[id]);
  if (!result.ok) throw new Error(id);
  return result.plant;
};
const steady = sampleOf('steady-1');
const pumpStop = sampleOf('pump-stop-1');
const celsius = (value: number): number => value + 273.15;

describe('制御棒の位置（UI-03、付録 D.1）', () => {
  it('反応度の割合から、棒の位置を逆に解く', () => {
    // 効き目の式 x − sin(2πx) / 2π を、手で計算した値
    for (const [x, share] of [[0, 0], [0.1, 0.1 - 0.5877852523 / 6.283185307], [0.25, 0.25 - 1 / 6.283185307], [0.5, 0.5], [0.75, 0.75 + 1 / 6.283185307], [1, 1]] as const) expect(insertionFor(share)).toBeCloseTo(x, 7);
    expect([insertionFor(-0.1), insertionFor(1.1)]).toEqual([0, 1]);
  });

  it('定格では、動かす棒は 20%、停止用の棒は全部抜けている', () => {
    expect(drawingOf(steady, initialState(steady))).toMatchObject({ rod: 0.2, shutdown: 0 });
  });

  it('スクラムの間、棒は戻らず、2.3 秒で全部入る。止まっていた位置から落ち始める', () => {
    const { tick, rod } = scrammed(steady);
    const positions: (readonly [seconds: number, rod: number, shutdown: number])[] = [];
    runFrom(steady, 3, (state) => {
      const drawing = drawingOf(steady, state);
      positions.push([(state.tick - tick) / steady.ticksPerSecond, drawing.rod, drawing.shutdown]);
    });
    positions.reduce((before, now) => {
      expect(now[1]).toBeGreaterThanOrEqual(before[1]);
      expect(now[2]).toBeGreaterThanOrEqual(before[2]);
      expect(now[1]).toBeCloseTo(rod + (1 - rod) * now[2], 12);
      return now;
    });
    const at = (seconds: number): readonly number[] => positions.find(([now]) => now >= seconds - 1e-9)!.slice(1);
    expect(at(2.3)).toEqual([1, 1]);
    expect(at(2.2)[1]).toBeLessThan(1);
    expect(at(0.2)[1]).toBeCloseTo(0.1, 1); // 初めの 0.2 秒に、約 10% 動いて見える
  });

  /** 1 秒の時点で、手動でスクラムした状態 */
  function scrammed(plant: Plant): State {
    const result = withControls(plant, initialState(plant), { scram: true });
    if (result.kind !== 'changed') throw new Error(result.kind);
    return result.state;
  }
  function runFrom(plant: Plant, seconds: number, watch: (state: State) => void): void {
    let state = scrammed(plant);
    watch(state);
    for (let i = 0; i < seconds * 10; i += 1) {
      const result = advance(plant, state, 0.1);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      ({ state } = result);
      watch(state);
    }
  }
});

describe('色と水面と印（UI-03）', () => {
  it('水は 275 ℃ の青から 345 ℃ の赤まで、燃料は 300 ℃ から 1,000 ℃ まで。外れた値は、端の色', () => {
    const [blue, middle, red] = ['rgb(47 120 184)', 'rgb(136 108 129)', 'rgb(224 96 74)'];
    expect([200, 275, 310, 345, 400].map((value) => waterColor(celsius(value)))).toEqual([blue, blue, middle, red, red]);
    expect([20, 300, 650, 1000, 1500].map((value) => fuelColor(celsius(value)))).toEqual([blue, blue, middle, red, red]);
  });

  it('加圧器の水面は、水と蒸気の体積の割合。流れは、定格を 1 とする', () => {
    const drawing = drawingOf(steady, initialState(steady));
    expect(drawing.level).toBeCloseTo(24.6 / (24.6 + 21.4), 12);
    expect(drawing.flows.primary).toBe(1);
    expect(drawing.flows.turbine).toBeCloseTo(1, 12);
    expect([drawing.hot, drawing.cold, drawing.steam, drawing.pressurizer]).toEqual([326, 290, 275, 344.7862694].map((value) => waterColor(celsius(value))));
    expect([drawing.flows.dump, drawing.isPumpOn, drawing.isReliefOpen, drawing.glow]).toEqual([0, true, false, 1]);
  });

  it.each(SAMPLE_IDS.pwr)('%s の 5 分間、どの刻みでも、図に描ける値になる', (id) => {
    const plant = sampleOf(id);
    let count = 0;
    runTicks(plant, 300, (state) => {
      if ((count += 1) % 20 !== 0) return;
      const { rod, shutdown, glow, level, flows, isReliefOpen } = drawingOf(plant, state);
      for (const share of [rod, shutdown, glow, level]) expect(share >= 0 && share <= 1).toBe(true);
      expect(isReliefOpen).toBe(state.reliefOpen);
      const { turbine, dump } = inspect(plant, state);
      expect(flows).toEqual({ primary: state.flow, turbine: turbine / 3e9, dump: dump / 3e9 });
      for (const flow of [flows.primary, flows.turbine, flows.dump, flows.turbine + flows.dump]) expect(dashFor(flow) >= 0 && dashFor(flow) < PITCH).toBe(true);
    });
    expect(count).toBe(300 * plant.ticksPerSecond);
  });

  it('印の長さは、少しでも流れていれば、流れに比例する。頭打ちにして、印どうしはつながらない（1D-02）', () => {
    for (const [flow, dash] of [[0, 0], [0.001, 0.021], [0.013, 0.273], [0.04, 0.84], [0.5, 10.5], [1, 21], [1.5, 31.5]] as const) expect(dashFor(flow)).toBeCloseTo(dash, 12);
    expect([2, 100].map(dashFor)).toEqual([36, 36]);
    expect(PITCH).toBeGreaterThan(36);
  });

  it('印は、図が時間を追って動いている間だけ、流れの速さで進む（1B-10）', () => {
    const { state } = runTicks(pumpStop, 30);
    const player = { plant: pumpStop, shown: { state }, isMoving: false };
    const drift = createDrift(player);
    drift.advance(1);
    expect(drift.offsets).toEqual({ primary: 0, turbine: 0, dump: 0 });
    player.isMoving = true;
    drift.advance(0.1);
    const flows = flowsOf(pumpStop, state);
    expect(drift.offsets.primary).toBeCloseTo(flows.primary * 9, 9);
    expect(drift.offsets.dump).toBeCloseTo(flows.dump * 9, 9);
    drift.advance(100);
    for (const offset of Object.values(drift.offsets)) expect(offset >= 0 && offset < PITCH).toBe(true);
  });
});

describe('図の並びと文字の大きさ（UI-03）', () => {
  it('横長の欄では左右に、縦長の欄では上下に並べ、どちらも欄に収める', () => {
    expect([[900, 400], [400, 600], [358, 296], [680, 600]].map(([width, height]) => frameFor({ width: width!, height: height! }, false).shape)).toEqual(['wide', 'tall', 'wide', 'tall']);
    for (let width = 100; width <= 1400; width += 50) {
      for (let height = 80; height <= 1000; height += 40) {
        const { shape, viewBox } = frameFor({ width, height }, false);
        const [, , w, h] = viewBox.split(' ').map(Number) as [number, number, number, number];
        expect(w / h).toBeCloseTo(width / height, 6);
        expect(w + 1e-9 >= SHAPES[shape].width && h + 1e-9 >= SHAPES[shape].height).toBe(true);
      }
    }
  });

  it('文字は、画面の上で 12 ピクセル以上。入らなければ、名前、数値の順に省く', () => {
    for (const [width, height, rootText] of [[900, 420, 16], [700, 560, 16], [340, 250, 16], [280, 200, 16], [700, 560, 32]] as const) {
      const { text, viewBox } = frameFor({ width, height }, false, rootText);
      const scale = width / Number(viewBox.split(' ')[2]);
      expect(text * scale).toBeGreaterThanOrEqual((12 * rootText) / 16 - 1e-9);
    }
    // 名前も数値も出す、数値だけ、何も出さない
    const kindOf = (width: number, height: number, isSmall: boolean, rootText = 16): string => {
      const { isShort, isBare } = frameFor({ width, height }, isSmall, rootText);
      return isBare ? '無し' : isShort ? '数値' : '名前と数値';
    };
    expect([kindOf(700, 560, false), kindOf(700, 560, true), kindOf(340, 250, false), kindOf(700, 560, false, 32), kindOf(340, 250, false, 32)]).toEqual(['名前と数値', '無し', '数値', '数値', '無し']);
  });
});
