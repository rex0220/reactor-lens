// 沸騰水型の 4 つの実験（要件 12.5、設計書 7.7）。標準の値での結果
import { describe, expect, it } from 'vitest';
import { advance, initialState, inspect } from '../../src/engine';
import type { State } from '../../src/engine/bwr/state';
import type { PlantEvent } from '../../src/engine/bwr/tick';
import { type BwrSampleId, SAMPLE_IDS, SAMPLES, typeOf } from '../../src/samples';
import { bwrCaseJson, observeBwr } from '../checks/bwr-outcomes';
import { type Json, put } from '../helpers';
import { bwrOf, named, type Put, runTicks, standard } from './helpers';

/** 実験を `seconds` 秒まで動かす。`changes` は、書き換える項目 */
function observe(id: BwrSampleId, seconds: number, ...changes: readonly Put[]) {
  const json: Json = structuredClone(SAMPLES[id]);
  for (const [path, value] of changes) put(path, value)(json);
  const plant = bwrOf(json);
  const [top, bottom] = [{ neutron: 0, at: 0 }, { neutron: Infinity, at: 0 }];
  const { state, events } = runTicks(plant, seconds, (now) => {
    const at = now.tick / 200 - 10;
    if (!now.scram && now.neutron > top.neutron) Object.assign(top, { neutron: now.neutron, at });
    if (!now.scram && now.neutron < bottom.neutron) Object.assign(bottom, { neutron: now.neutron, at });
  });
  const end = inspect(plant, state);
  const { rods, doppler, void: bubbles } = end.reactivity;
  return { plant, state, end, top, bottom, events: named(events), pcm: [rods, doppler, bubbles].map((part) => Math.round(part * 1e5)) };
}
/** 核分裂の出力・熱出力・泡の割合（%）、燃料（℃）、圧力（MPa）を、書く桁に丸める */
const shown = ({ neutron, power, void: bubbles, fuel, pressure }: ReturnType<typeof inspect<'bwr'>>): number[] =>
  [neutron * 100, power / 3e7, bubbles * 100].map((value) => Number(value.toFixed(1))).concat(Math.round(fuel - 273.15), Number((pressure / 1e6).toFixed(2)));

describe('沸騰水型の 4 つの実験（要件 12.5、設計書 7.7。標準の値）', () => {
  it('標準の値と違うのは、名前、予定の操作、「正のボイド係数」の係数だけ。選べる実験の一覧では、加圧水型の後に並ぶ（UI-17）', () => {
    const all = SAMPLE_IDS.bwr.map((id) => {
      const { name, schedule, core, ...rest } = SAMPLES[id];
      const { name: _, schedule: __, core: values, ...expected } = standard();
      expect(rest).toEqual(expected);
      expect(core).toEqual({ ...values, void: core.void });
      return [id, name, core.void, schedule];
    });
    expect(all).toEqual([
      ['bwr-steady-1', '沸騰水型の定格運転', -100, []],
      ['bwr-flow-1', '再循環の流量を下げる', -100, [{ at: 10, set: { flow: 60 } }]],
      ['bwr-valve-1', '圧力の調整を止める', -100, [{ at: 10, set: { valve: 95 } }]],
      ['bwr-void-1', '正のボイド係数', 100, [{ at: 10, set: { rod: 14.5 } }]],
    ]);
    expect(Object.keys(SAMPLES)).toEqual([...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr]);
    for (const type of ['pwr', 'bwr'] as const) expect(SAMPLE_IDS[type].map((id) => [typeOf(id), SAMPLES[id].type])).toEqual(SAMPLE_IDS[type].map(() => [type, type]));
  });

  it('定格運転: 600 秒後も、ビットまで変わらない', () => {
    const { plant, state, end, events } = observe('bwr-steady-1', 600);
    expect(events).toEqual([]);
    expect(state).toStrictEqual({ ...initialState(plant), tick: 120_000 });
    expect(shown(end)).toEqual([100, 100, 35.4, 700, 7.03]);
    expect(end.electric / 1e6).toBeCloseTo(1000, 6);
  });

  it('再循環の流量を下げる: 出力は底まで下がってから少し戻り、棒を動かさないのに 67% で落ち着く', () => {
    const { end, bottom, events, pcm } = observe('bwr-flow-1', 600);
    expect(events).toEqual(['scheduled 10.000', 'flow-arrived 50.000']);
    expect([bottom.neutron * 100, bottom.at]).toEqual([expect.closeTo(61.8, 1), expect.closeTo(40.3, 1)]);
    expect(shown(end)).toEqual([67, 67.7, 37.9, 566, 6.96]);
    expect(pcm).toEqual([0, 242, -242]);
  });

  it('圧力の調整を止める: 圧力が上がって泡が減り、出力が上がって、圧力高でスクラムする', () => {
    const { top, events } = observe('bwr-valve-1', 60);
    expect(events).toEqual(['scheduled 10.000', 'valve-arrived 30.000', 'scram high-pressure 32.378']);
    expect(top.neutron * 100).toBeCloseTo(109.4, 1);
    const { state, kinds } = observeBwr('圧力の調整を止める', bwrCaseJson('圧力の調整を止める', null));
    expect(kinds).toBe('scheduled・valve-arrived・scram high-pressure');
    expect(state.void * 100).toBeCloseTo(34.8, 1); // 始めは 35.4
  });

  it('正のボイド係数: 棒を 0.5% 抜いただけで、出力高でスクラムする。係数を −100 に戻すと落ち着き、+10 でも落ち着く', () => {
    const { events } = observe('bwr-void-1', 60);
    expect(events).toEqual(['scheduled 10.000', 'rod-arrived 10.950', 'scram power 18.845']);
    const [minus, small] = [-100, 10].map((value) => observe('bwr-void-1', 600, ['core.void', value])) as [ReturnType<typeof observe>, ReturnType<typeof observe>];
    for (const { events: seen } of [minus, small]) expect(seen).toEqual(['scheduled 10.000', 'rod-arrived 10.950']);
    expect([minus.top.neutron, minus.state.neutron, small.top.neutron, small.state.neutron].map((value) => Number((value * 100).toFixed(1)))).toEqual([103.5, 100.8, 103.8, 103.5]);
    // 棒の 0.5% は、約 +20 pcm
    expect(minus.pcm[0]).toBe(20);
  });

  it.each(SAMPLE_IDS.bwr)('%s: 1 刻みずつ進めるテストの道具は、advance() と同じ状態とできごとになる', (id) => {
    const plant = bwrOf(SAMPLES[id]);
    let state: State = initialState(plant);
    const events: PlantEvent[] = [];
    while (state.tick < 120 * 200) {
      const result = advance(plant, state, 60);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      ({ state } = result);
      events.push(...result.events);
    }
    const ticks = runTicks(plant, 120);
    expect(ticks.state).toStrictEqual(state);
    expect(ticks.events).toStrictEqual(events);
  });
});
