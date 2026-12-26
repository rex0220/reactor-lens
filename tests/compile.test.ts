import { describe, expect, it } from 'vitest';
import type { Plant } from '../src/engine';
import { compilePlant } from '../src/engine/definition/compile';
import { fromMicroseconds, fromPcm, fromPercent, toCelsius, toKelvin } from '../src/engine/units';
import { changed, isDeepFrozen, plantOf, put, standard } from './helpers';

describe('単位の換算（ENG-06）', () => {
  it('比に直した値は、十進で書いた比と、最後の桁まで同じ', () => {
    expect([17, 90, 110, 118].map(fromPercent)).toEqual([0.17, 0.9, 1.1, 1.18]);
    expect([650, -2.5, -20, 4526].map(fromPcm)).toEqual([0.0065, -0.000025, -0.0002, 0.04526]);
    expect(fromMicroseconds(20)).toBe(0.00002);
  });

  it('℃ と K', () => {
    expect(toKelvin(0)).toBe(273.15);
    expect(toKelvin(-273.15)).toBe(0);
    expect(toCelsius(toKelvin(308))).toBeCloseTo(308, 10);
  });
});

describe('定義から SI 単位へ（ENG-06・DEF-04）', () => {
  const plant = plantOf(standard());

  it('標準の定義。手で換算した値と比べる', () => {
    const { definition, ...values } = plant;
    expect(definition.name).toBe('制御棒を少し抜く');
    expect(values).toEqual({
      ticksPerSecond: 200,
      rated: { power: 3e9, electric: 1e9, fuel: 923.15, water: 581.15, steamSide: 548.15, rise: 36, pressure: 15.5e6 },
      kinetics: {
        delayedFraction: 0.0065,
        generationTime: 2e-5,
        source: 1e-6,
        sourceBalance: expect.closeTo(-2e-11, 20) as number,
        decayGroups: expect.objectContaining({ length: 9 }) as Plant['kinetics']['decayGroups'],
        promptShare: expect.closeTo(0.93229, 12) as number,
      },
      reactivity: { doppler: -2.5e-5, moderator: -2e-4, rodWorth: 0.04, scramWorth: 0.04526, rodRate: 1 / 190 },
      heat: {
        fuelCapacity: 36e6,
        waterCapacity: 1.25e9,
        steamSideCapacity: 900e6,
        // 342 K と 33 K の差で、3,000 MW を伝える
        fuelResistance: expect.closeTo(1.14e-7, 18) as number,
        steamResistance: expect.closeTo(1.1e-8, 18) as number,
        filmShare: 0.05,
        tubeShare: 0.25,
      },
      flow: { coastdown: 10, buoyancy: 0.011 },
      pressurizer: { water: 24.6, steam: 21.4, expansion: 0.936, spray: 0.2, heater: 0.0152, reliefFlow: 0.49, reliefOpen: 16.2e6, reliefClose: expect.closeTo(16.06e6, 6) as number },
      secondary: { loadRate: 0.2, dumpFrom: 565.15, dumpSlope: 375e6, dumpMax: 3.6e9 },
      trips: { power: 1.18, highPressure: 16.55e6, lowPressure: 12.96e6, flow: 0.9 },
      fuelLimit: 1773.15,
      start: { power: 1, rod: 0.2, autoScram: true },
      schedule: [{ tick: 2000, change: { rod: 0.17 } }],
    });
  });

  it('崩壊熱を無しにすると、群が無くなり、熱はすべて、すぐに出る。定格の熱出力は変わらない（PHY-03）', () => {
    const { kinetics, rated } = plantOf(changed(put('core.decayHeat', false)));
    expect(kinetics.decayGroups).toEqual([]);
    expect(kinetics.promptShare).toBe(1);
    expect(rated.power).toBe(3e9);
  });

  it('中性子の源を釣り合わせる反応度は、始めの出力に反比例する（AD-13）', () => {
    const { kinetics, start } = plantOf(changed(put('start.power', 10)));
    expect(start.power).toBe(0.1);
    expect(kinetics.sourceBalance).toBeCloseTo(-2e-10, 20);
    // 源の働きと、ちょうど打ち消し合う: ρ·n / Λ + S = 0
    expect((kinetics.sourceBalance * start.power) / kinetics.generationTime + kinetics.source).toBeCloseTo(0, 18);
  });

  it('予定の操作は、時刻を刻みの数に、% を比に直す。書いていない項目は足さない', () => {
    const { schedule } = plantOf(changed(put('schedule', [
      { at: 0.1, set: { pump: false, autoScram: false } },
      { at: 0.3, set: { load: 110, pumpSpeed: 50 } },
      { at: 86_400, set: { scram: true } },
    ])));
    expect(schedule).toStrictEqual([
      { tick: 20, change: { pump: false, autoScram: false } },
      { tick: 60, change: { load: 1.1, pumpSpeed: 0.5 } },
      { tick: 17_280_000, change: { scram: true } },
    ]);
  });

  it('0.1 秒のすべての倍数が、ちょうど 20 刻みずつになる（AD-01・AD-15）', () => {
    for (let tenth = 1; tenth <= 864_000; tenth += 997) {
      const { schedule } = compilePlant({ ...plant.definition, schedule: [{ at: tenth / 10, set: { rod: 1 } }] });
      expect(schedule[0]?.tick).toBe(tenth * 20);
    }
  });

  it('刻みを変えても、変わるのは刻みの数だけ。10 の倍数でなければ断る（ENG-05）', () => {
    const fine = compilePlant(plant.definition, 1600);
    expect(fine).toEqual({ ...plant, ticksPerSecond: 1600, schedule: [{ tick: 16_000, change: { rod: 0.17 } }] });
    expect(isDeepFrozen(fine)).toBe(true);
    for (const wrong of [0, -200, 205, 0.5, Number.NaN]) expect(() => compilePlant(plant.definition, wrong), String(wrong)).toThrow(RangeError);
  });
});
