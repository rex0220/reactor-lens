// 加圧水型の定義の項目と、使える値の範囲（設計書 3.2・6.3）
import { compilePlant } from './compile';
import { between, only, type Ranges, type Shape } from './shape';
import type { PlantDefinition } from './types';

/** 炉心の値の範囲。画面で組み替えられるのは、`doppler` と `moderator`（pcm/K） */
export const CORE_RANGES: Ranges<PlantDefinition['core']> = {
  power: only(3000),
  fuelTemperature: between(581.6, 718.4),
  fuelHeatCapacity: between(28.8, 43.2),
  filmShare: only(0.05),
  delayedFraction: only(650),
  generationTime: only(20),
  doppler: between(-5, 0),
  moderator: between(-40, 0),
  fuelLimit: only(1500),
};
const RODS: Ranges<PlantDefinition['rods']> = { worth: only(4000), strokeTime: only(190), scramWorth: only(4526) };
const PRIMARY: Ranges<PlantDefinition['primary']> = {
  inlet: only(290),
  outlet: only(326),
  heatCapacity: between(1000, 1500),
  expansion: between(0.7488, 1.1232),
  coastdown: between(8, 12),
  buoyancy: only(0.011),
};
const PRESSURIZER: Ranges<PlantDefinition['pressurizer']> = {
  pressure: only(15.5),
  water: only(24.6),
  steam: only(21.4),
  spray: between(0.16, 0.24),
  heater: only(0.0152),
  reliefFlow: between(0.392, 0.588),
  reliefOpen: only(16.2),
  reliefClose: only(16.06),
};
const SECONDARY: Ranges<PlantDefinition['secondary']> = {
  temperature: between(268.4, 281.6),
  heatCapacity: between(720, 1080),
  tubeShare: only(0.25),
  loadRate: only(20),
  dumpFrom: only(292),
  dumpSlope: between(300, 450),
  dumpMax: only(3600),
  electric: only(1000),
};
const XENON: Ranges<NonNullable<PlantDefinition['xenon']>> = { worth: only(2850), iodineHalfLife: only(6.6), xenonHalfLife: only(9.1), iodineYield: only(5.9), xenonYield: only(0.3), burnup: only(3.3) };
/** 選べるホウ素の濃度（ppm）。真水で薄めても 0 にはならないので、下の端は 1（AD-32） */
export const BORON_RANGE = between(1, 2000);
const BORON: Ranges<NonNullable<PlantDefinition['boron']>> = { worth: only(-8), start: BORON_RANGE, dilution: only(12), boration: only(3), supply: only(7000) };
const TRIPS: Ranges<PlantDefinition['trips']> = { power: only(118), highPressure: only(16.55), lowPressure: only(12.96), flow: only(90) };
const START: Ranges<PlantDefinition['start']> = { power: between(10, 100), rod: only(20) };
/** 操作の数の範囲（%） */
export const CONTROL_RANGES = { rod: between(0, 100), pumpSpeed: between(50, 110), load: between(0, 110) } as const;

export const PWR_SHAPE: Shape<'pwr'> = {
  groups: [
    ['core', CORE_RANGES, ['decayHeat']],
    ['rods', RODS],
    ['primary', PRIMARY],
    ['pressurizer', PRESSURIZER],
    ['secondary', SECONDARY],
    ['trips', TRIPS],
    ['start', START, ['autoScram']],
  ],
  slow: { xenon: XENON, boron: BORON, goal: BORON_RANGE },
  controls: CONTROL_RANGES,
  switches: ['pump', 'autoScram'],
  compile: (definition) => compilePlant(definition as PlantDefinition),
};
