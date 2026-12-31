// 沸騰水型の定義の項目と、使える値の範囲（DEF-13・DEF-14。設計書 7.3）
import { type BwrPlant, compileBwr, shutdownReactivity } from './bwr-compile';
import type { BwrDefinition } from './bwr-types';
import { between, only, type Ranges, type Shape } from './shape';

/** 炉心の値の範囲。画面で組み替えられるのは、`doppler`（pcm/K）と `void`（pcm/%） */
export const BWR_CORE_RANGES: Ranges<BwrDefinition['core']> = {
  power: only(3000),
  fuelTemperature: between(617.2, 782.8),
  fuelHeatCapacity: between(45.6, 68.4),
  delayedFraction: only(650),
  generationTime: only(45),
  doppler: between(-5, 0),
  void: between(-150, 100),
  exitQuality: only(12.9),
  slip: between(1.064, 1.596),
  voidDelay: between(0.56, 0.84),
  voidCollapse: between(1.04, 1.56),
  fuelLimit: only(1500),
};
const RODS: Ranges<BwrDefinition['rods']> = { worth: between(8000, 12_000), strokeTime: only(190) };
const VESSEL: Ranges<BwrDefinition['vessel']> = {
  pressure: only(7.03),
  water: between(168, 252),
  steam: between(224, 336),
  mixing: between(0.8, 1.2),
  reliefFlow: only(68),
  reliefOpen: only(7.72),
  reliefFull: only(7.86),
};
const RECIRCULATION: Ranges<BwrDefinition['recirculation']> = { rate: only(1) };
const TURBINE: Ranges<BwrDefinition['turbine']> = {
  band: only(0.207),
  valveDelay: between(0.24, 0.36),
  valveRate: only(0.25),
  valveMax: only(110),
  bypass: only(25),
  electric: only(1000),
};
const TRIPS: Ranges<BwrDefinition['trips']> = { power: only(118), highPressure: only(7.29) };
const START: Ranges<BwrDefinition['start']> = { power: between(10, 100), rod: only(15) };
/** 操作の数の範囲（%） */
export const BWR_CONTROL_RANGES = { rod: between(0, 100), flow: between(60, 102), valve: between(0, 110) } as const;

/** スクラムの後に、止まり続けるための余裕（pcm）。棒が全部入った後の反応度は、これ以下でなければならない（P62） */
const SHUTDOWN_LIMIT = -500;

const NO_SLOW = { kind: 'unsupported', message: '沸騰水型では、キセノンとホウ素を計算できません。' } as const;

export const BWR_SHAPE: Shape<'bwr'> = {
  groups: [
    ['core', BWR_CORE_RANGES, ['decayHeat']],
    ['rods', RODS],
    ['vessel', VESSEL],
    ['recirculation', RECIRCULATION],
    ['turbine', TURBINE],
    ['trips', TRIPS],
    ['start', START, ['autoScram']],
  ],
  slow: null,
  refused: { xenon: NO_SLOW, boron: NO_SLOW, rodControl: { kind: 'unsupported', message: '沸騰水型では、制御棒の自動の調整を計算できません。' } },
  controls: BWR_CONTROL_RANGES,
  nullable: ['valve'],
  switches: ['autoScram'],
  compile: (definition) => compileBwr(definition as BwrDefinition),
  review(plant: BwrPlant) {
    const pcm = shutdownReactivity(plant) * 100_000;
    if (pcm <= SHUTDOWN_LIMIT) return null;
    return { kind: 'error', where: 'rods.worth', message: `この組み合わせでは、スクラムしても止まり続けられません。棒を全部入れた後の反応度が、最大 ${pcm.toFixed(1)} pcm になります。${SHUTDOWN_LIMIT} pcm 以下になる組み合わせにしてください。` };
  },
};
