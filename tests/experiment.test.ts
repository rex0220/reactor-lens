import { describe, expect, it } from 'vitest';
import { type Controls, initialState, parsePlant } from '../src/engine';
import { SAMPLE_IDS, SAMPLES } from '../src/samples';
import { changesFrom, differing, plantOf, type Settings, settingsOf, STANDARD, STANDARD_CONTROLS } from '../src/share/experiment';
import { isDeepFrozen } from './helpers';

// 組み替える値と、標準と違う値（UI-10、DEF-05。設計書 5.11、AD-26）

describe('組み替え（UI-10）', () => {
  it('標準の値は、定格運転の始めの値', () => {
    expect(STANDARD).toEqual({ doppler: -2.5, moderator: -20, decay: true, auto: true });
    expect(STANDARD_CONTROLS).toEqual({ rod: 0.2, pump: true, pumpSpeed: 1, load: 1, autoScram: true, boron: null });
  });

  it.each(SAMPLE_IDS)('%s: 値を渡さなければ、実験の定義のまま', (id) => {
    expect(parsePlant(SAMPLES[id])).toEqual({ ok: true, plant: plantOf(id) });
    expect(settingsOf(plantOf(id).definition)).toEqual(STANDARD);
  });

  it.each(SAMPLE_IDS)('%s: 組み替えた値だけが変わり、予定の操作もほかの値も同じ', (id) => {
    const settings: Settings = { doppler: -1.25, moderator: 0, decay: false, auto: false };
    const plant = plantOf(id, settings);
    // 形式・炉型・版は、検査した後の定義には残らない
    const { core, start, format: _f, type: _t, version: _v, ...others } = SAMPLES[id];
    expect(plant.definition).toEqual({ ...others, core: { ...core, doppler: -1.25, moderator: 0, decayHeat: false }, start: { ...start, autoScram: false } });
    expect(settingsOf(plant.definition)).toEqual(settings);
    expect(isDeepFrozen(settingsOf(plant.definition))).toBe(true);
    expect(plant.schedule).toEqual(plantOf(id).schedule);
    // 制御棒・負荷・ポンプは、始めの値。引き継ぐのは、自動スクラムだけ（P18）
    expect(initialState(plant).controls).toEqual({ ...STANDARD_CONTROLS, autoScram: false });
    // 崩壊熱の有無だけで、始めの出力は変わらない
    expect(initialState(plant).decay).toEqual([]);
  });

  it('範囲の外の値では、組み立てない（DEF-07）', () => {
    for (const wrong of [{ doppler: 0.1 }, { doppler: -5.1 }, { moderator: 1 }, { moderator: -40.5 }, { doppler: Number.NaN }]) expect(() => plantOf('steady-1', { ...STANDARD, ...wrong })).toThrow('検査を通りません');
  });
});

describe('標準と違う値（UI-10）', () => {
  const list = (settings: Partial<Settings>, controls: Partial<Controls> = {}): string[] => changesFrom({ ...STANDARD, ...settings }, { ...STANDARD_CONTROLS, ...controls }).map(({ kind, key }) => `${kind} ${key}`);
  it('組み替えた値、いまの操作の値の順に、違うものだけを挙げる', () => {
    expect(list({})).toEqual([]);
    expect(list({ decay: false, moderator: 0, doppler: 0 }, { pumpSpeed: 0.9, autoScram: false, load: 0.9, pump: false, rod: 0.17 })).toEqual(['setting doppler', 'setting moderator', 'setting decay', 'control rod', 'control load', 'control pump', 'control pumpSpeed', 'control autoScram']);
    expect(list({ moderator: -20.5 }, { load: 1.1 })).toEqual(['setting moderator', 'control load']);
  });
  it('自動スクラムの始めの値は、いまの値が標準のときだけ挙げる。同じことを 2 つ並べない', () => {
    expect(list({ auto: false }, { autoScram: false })).toEqual(['control autoScram']);
    expect(list({ auto: false }, { autoScram: true })).toEqual(['setting auto']);
    expect(list({ auto: true }, { autoScram: false })).toEqual(['control autoScram']);
  });
  it('2 つの組み替えの、違うもの', () => {
    expect(differing(STANDARD, STANDARD)).toEqual([]);
    expect(differing({ doppler: 0, moderator: -1, decay: false, auto: false }, STANDARD)).toEqual(['doppler', 'moderator', 'decay', 'auto']);
    expect(differing(STANDARD, { ...STANDARD, auto: false })).toEqual(['auto']);
  });
});
