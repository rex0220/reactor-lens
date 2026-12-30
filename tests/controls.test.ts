import { describe, expect, it } from 'vitest';
import { type Change, initialState, type State, withControls } from '../src/engine/pwr-only';
import { isDeepFrozen, plantOf, standard } from './helpers';

const plant = plantOf(standard());
const start = initialState(plant);
const scrammed = (withControls(plant, start, { scram: true }) as { state: State }).state;

describe('手の操作（STP-07・STP-08）', () => {
  it('操作の値だけが変わり、時間も、いまの位置も進まない', () => {
    const result = withControls(plant, start, { rod: 0.17, load: 0.9, pump: false, pumpSpeed: 0.8, autoScram: false });
    expect(result).toEqual({
      kind: 'changed',
      state: { ...start, controls: { rod: 0.17, load: 0.9, pump: false, pumpSpeed: 0.8, autoScram: false, boron: null } },
      change: { rod: 0.17, load: 0.9, pump: false, pumpSpeed: 0.8, autoScram: false },
    });
    expect(isDeepFrozen(result)).toBe(true);
    expect(start).toEqual(initialState(plant));
  });

  it('変わった項目だけを返す。どれも変わらなければ「変わらない」', () => {
    expect(withControls(plant, start, { rod: 0.2, load: 0.9 })).toMatchObject({ kind: 'changed', change: { load: 0.9 } });
    expect((withControls(plant, start, { rod: 0.2, load: 0.9 }) as { change: Change }).change).toEqual({ load: 0.9 });
    for (const change of [{}, { rod: 0.2 }, { pump: true, pumpSpeed: 1, load: 1, autoScram: true }, { load: undefined }]) expect(withControls(plant, start, change)).toEqual({ kind: 'unchanged' });
    expect(withControls(plant, start, { load: 0.9, pump: undefined })).toMatchObject({ state: { controls: { ...start.controls, load: 0.9 } } });
  });

  it('手動のスクラムは、その時刻から棒が落ちる。もう一度なら「変わらない」', () => {
    expect(withControls(plant, { ...start, tick: 300 }, { scram: true })).toMatchObject({ kind: 'changed', state: { scram: { reason: 'manual', tick: 300 }, controls: start.controls }, change: { scram: true } });
    expect(withControls(plant, scrammed, { scram: true })).toEqual({ kind: 'unchanged' });
  });

  it('スクラムの後に制御棒を含む変更は、値が同じでも、ほかの項目があっても、全体を受け付けない', () => {
    for (const change of [{ rod: 0.1 }, { rod: 0.2 }, { rod: 0.1, pump: false }]) expect(withControls(plant, scrammed, change)).toEqual({ kind: 'refused', reason: 'scrammed' });
    expect(withControls(plant, scrammed, { pump: false, load: 0.5 })).toMatchObject({ kind: 'changed', state: { scram: scrammed.scram, controls: { pump: false, load: 0.5, rod: 0.2 } } });
  });

  it('範囲は、定義の予定の操作と同じ。端の値を含む', () => {
    for (const change of [{ rod: 0 }, { rod: 1 }, { load: 0 }, { load: 1.1 }, { pumpSpeed: 0.5 }, { pumpSpeed: 1.1 }]) expect(withControls(plant, start, change).kind).toBe('changed');
    const zero = withControls(plant, start, { rod: -0 }) as { state: State };
    expect(Object.is(zero.state.controls.rod, 0)).toBe(true);
  });

  it.each([
    [{ rod: 1.001 }], [{ rod: -0.001 }], [{ load: 1.101 }], [{ load: -0.1 }], [{ pumpSpeed: 0.499 }], [{ pumpSpeed: 1.101 }], [{ rod: Number.NaN }], [{ load: Number.POSITIVE_INFINITY }],
    [{ rod: '0.1' }], [{ rod: null }], [{ pump: 1 }], [{ autoScram: 'true' }], [{ scram: false }], [{ scram: 1 }], [{ valve: true }], [{ toString: 1 }], [{ scram: true, rod: 0.1 }], [{ scram: true, pump: false }],
  ])('%j は例外にする', (change) => {
    expect(() => withControls(plant, start, change as Change)).toThrow(RangeError);
    expect(() => withControls(plant, scrammed, change as Change)).toThrow(RangeError);
  });
});
