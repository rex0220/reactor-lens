// 加圧水型の定義の項目と、使える値の範囲（設計書 3.2・6.3）
import { AUTO_LOAD_RANGE, STARTUP_LOAD_LIMIT } from '../constants';
import { fromPercent } from '../units';
import { compilePlant, type Plant } from './compile';
import { between, only, type Range, type Ranges, type Shape } from './shape';
import type { PlantDefinition, RodControlDefinition, StartDefinition, StartupDefinition } from './types';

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
const SECONDARY: Ranges<Required<Omit<PlantDefinition['secondary'], 'loadRamp'>>> = {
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
const START: Ranges<StartDefinition> = { power: between(10, 100), rod: only(20) };
/** 操作の数の範囲（%） */
export const CONTROL_RANGES = { rod: between(0, 100), pumpSpeed: between(50, 110), load: between(0, 110) } as const;

/** その原子炉でかけられる負荷。定格を 1 とする（STP-17・STP-19）。検査と、外から来た状態と、つまみが、同じものを使う */
export const loadRangeOf = ({ rodControl, startup }: Plant): Range => rodControl?.load ?? { min: fromPercent(CONTROL_RANGES.load.min), max: startup?.loadMax ?? fromPercent(CONTROL_RANGES.load.max) };

type Groups = Shape<'pwr'>['groups'];
const groupsWith = (rods: Groups[number][1], trips: Groups[number][1], start: Groups[number][1], switches: readonly string[] = []): Groups => [
  ['core', CORE_RANGES, ['decayHeat']],
  ['rods', rods],
  ['primary', PRIMARY],
  ['pressurizer', PRESSURIZER],
  ['secondary', SECONDARY],
  ['trips', trips],
  ['start', start, [...switches, 'autoScram']],
];

export const PWR_SHAPE: Shape<'pwr'> = {
  groups: groupsWith(RODS, TRIPS, START),
  slow: { xenon: XENON, boron: BORON, goal: BORON_RANGE },
  controls: CONTROL_RANGES,
  switches: ['pump', 'autoScram'],
  compile: (definition) => compilePlant(definition as PlantDefinition),
};

/** 決まりの値は、どれも決めた値だけ（設計書 9.2） */
const ROD_CONTROL: Ranges<RodControlDefinition> = {
  start: only(0.83),
  stop: only(0.56),
  slowTo: only(1.67),
  fastFrom: only(2.78),
  slowest: only(8),
  fastest: only(72),
  gain: only(0.17),
  gainOver: only(0.83),
  knee: only(1),
  floor: only(50),
  lag: only(40),
};
/** 制御棒の自動の調整を計算する定義（DEF-17、AD-57）。起動でない加圧水型で、`rodControl` があれば、こちらで調べる */
export const PWR_AUTO_SHAPE: Shape<'pwr'> = {
  ...PWR_SHAPE,
  groups: [...groupsWith(RODS, TRIPS, { ...START, power: only(100) }, ['rodAuto']), ['rodControl', ROD_CONTROL]],
  instead: { 'secondary.loadRate': { key: 'loadRamp', range: only(5) } },
  controls: { ...CONTROL_RANGES, load: AUTO_LOAD_RANGE },
  nullable: ['rod'],
};

const STARTUP: Ranges<StartupDefinition> = { critical: only(42.6), rod: only(100) };
const NO_SLOW = { kind: 'unsupported', message: '起動の定義では、キセノンとホウ素を計算できません。' } as const;
/** 起動の定義（DEF-15、AD-48）。`start` に `critical` があれば、こちらで調べる */
export const PWR_STARTUP_SHAPE: Shape<'pwr'> = {
  ...PWR_SHAPE,
  // 臨界から数えた、スクラムの効き目（設計書 8.2）
  groups: groupsWith({ ...RODS, scramWorth: only(3302) }, { ...TRIPS, startupPower: only(25) }, STARTUP),
  slow: null,
  refused: { 'start.power': { kind: 'error', message: '"critical" と "power" は、どちらか片方だけを書いてください。' }, xenon: NO_SLOW, boron: NO_SLOW, rodControl: { kind: 'unsupported', message: '起動の定義では、制御棒の自動の調整を計算できません。' } },
  controls: { ...CONTROL_RANGES, load: between(0, STARTUP_LOAD_LIMIT) },
};
