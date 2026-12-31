import { describe, expect, it } from 'vitest';
import { type Controls, initialState, parsePlant } from '../src/engine/pwr-only';
import { type PwrSampleId as SampleId, SAMPLE_IDS, SAMPLES } from '../src/samples';
import { changesFrom, differing, plantOf, type Settings, settingsOf, STANDARD, standardControls, standardOf } from '../src/share/experiment';
import { AUTO_SAMPLE_IDS, isDeepFrozen, STARTUP_SAMPLE_IDS } from './helpers';

// 組み替える値と、標準と違う値（UI-10、DEF-05。設計書 5.11、AD-26）

describe('組み替え（UI-10）', () => {
  it('標準の値は、定格運転の始めの値', () => {
    expect(STANDARD.pwr).toEqual({ doppler: -2.5, moderator: -20, decay: true, auto: true });
    expect(standardControls(plantOf('steady-1'))).toEqual({ rod: 0.2, pump: true, pumpSpeed: 1, load: 1, autoScram: true, boron: null });
    // ホウ素の目標は、その実験の始めの濃度（6.8）
    expect(SAMPLE_IDS.pwr.map((id) => standardControls(plantOf(id)).boron)).toEqual([null, null, null, null, 10, 800, 800, null, null, null, 800]);
    // 自動の原子炉の標準は、棒をまかせている（DEF-18・9.8）
    for (const id of AUTO_SAMPLE_IDS) expect(standardControls(plantOf(id)).rod).toBeNull();
    // 起動では、棒を全部入れて、負荷が無い（DEF-15・8.8）
    for (const id of STARTUP_SAMPLE_IDS) expect(standardControls(plantOf(id))).toEqual({ rod: 1, pump: true, pumpSpeed: 1, load: 0, autoScram: true, boron: null });
  });

  it.each(SAMPLE_IDS.pwr)('%s: 値を渡さなければ、実験の定義のまま', (id) => {
    expect(parsePlant(SAMPLES[id])).toEqual({ ok: true, plant: plantOf(id) });
    expect(settingsOf(plantOf(id))).toEqual(standardOf(plantOf(id)));
  });

  it.each(SAMPLE_IDS.pwr)('%s: 組み替えた値だけが変わり、予定の操作もほかの値も同じ', (id) => {
    const isAuto = 'rodControl' in SAMPLES[id];
    const settings: Settings = { doppler: -1.25, moderator: 0, decay: false, auto: false, ...(isAuto ? { rodAuto: false } : {}) };
    const plant = plantOf(id, settings);
    // 形式・炉型・版は、検査した後の定義には残らない
    const { core, start, format: _f, type: _t, version: _v, ...others } = SAMPLES[id];
    expect(plant.definition).toEqual({ ...others, core: { ...core, doppler: -1.25, moderator: 0, decayHeat: false }, start: { ...start, autoScram: false, ...(isAuto ? { rodAuto: false } : {}) } });
    expect(settingsOf(plant)).toEqual(settings);
    expect(isDeepFrozen(settingsOf(plant))).toBe(true);
    expect(plant.schedule).toEqual(plantOf(id).schedule);
    // 制御棒・負荷・ポンプは、始めの値。引き継ぐのは、自動スクラムと、制御棒の自動の調整の、入り切りだけ（P18・P101）。切って始めると、棒は始めの位置
    expect(initialState(plant).controls).toEqual({ ...standardControls(plant), autoScram: false, ...(isAuto ? { rod: plant.start.rod } : {}) });
    // 崩壊熱の有無だけで、始めの出力は変わらない
    expect(initialState(plant).decay).toEqual([]);
  });

  it('範囲の外の値では、組み立てない（DEF-07）', () => {
    for (const wrong of [{ doppler: 0.1 }, { doppler: -5.1 }, { moderator: 1 }, { moderator: -40.5 }, { doppler: Number.NaN }]) expect(() => plantOf('steady-1', { ...STANDARD.pwr, ...wrong })).toThrow('検査を通りません');
  });
});

describe('標準と違う値（UI-10）', () => {
  const list = (settings: Partial<Settings>, controls: Partial<Controls> = {}, id: SampleId = 'steady-1'): string[] => {
    const plant = plantOf(id, { ...STANDARD.pwr, ...settings });
    return changesFrom(plant, { ...standardControls(plant), ...controls }).map(({ kind, key }) => `${kind} ${key}`);
  };
  it('組み替えた値、いまの操作の値の順に、違うものだけを挙げる', () => {
    expect(list({})).toEqual([]);
    expect(list({ decay: false, moderator: 0, doppler: 0 }, { pumpSpeed: 0.9, autoScram: false, load: 0.9, pump: false, rod: 0.17 })).toEqual(['setting doppler', 'setting moderator', 'setting decay', 'control rod', 'control load', 'control pump', 'control pumpSpeed', 'control autoScram']);
    expect(list({ moderator: -20.5 }, { load: 1.1 })).toEqual(['setting moderator', 'control load']);
  });
  it('ホウ素の目標は、始めの濃度と違うときだけ、ポンプの回転の次に挙げる（6.8）', () => {
    for (const [id, start, other] of [['xenon-pit-1', 10, 800], ['xenon-day-1', 800, 10]] as const) {
      expect(list({}, { boron: start }, id)).toEqual([]);
      expect(list({}, { boron: other, autoScram: false, pumpSpeed: 0.9 }, id)).toEqual(['control pumpSpeed', 'control boron', 'control autoScram']);
      expect(list({}, { boron: start + 1e-9 }, id)).toEqual(['control boron']);
    }
  });
  it('自動スクラムの始めの値は、いまの値が標準のときだけ挙げる。同じことを 2 つ並べない', () => {
    expect(list({ auto: false }, { autoScram: false })).toEqual(['control autoScram']);
    expect(list({ auto: false }, { autoScram: true })).toEqual(['setting auto']);
    expect(list({ auto: true }, { autoScram: false })).toEqual(['control autoScram']);
  });
  it('2 つの組み替えの、違うもの', () => {
    expect(differing(STANDARD.pwr, STANDARD.pwr)).toEqual([]);
    expect(differing({ doppler: 0, moderator: -1, decay: false, auto: false }, STANDARD.pwr)).toEqual(['doppler', 'moderator', 'decay', 'auto']);
    expect(differing(STANDARD.pwr, { ...STANDARD.pwr, auto: false })).toEqual(['auto']);
  });
});
