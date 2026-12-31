import autoNight1 from './auto-night-1.json';
import autoStep1 from './auto-step-1.json';
import boronDilute1 from './boron-dilute-1.json';
import bwrFlow1 from './bwr-flow-1.json';
import bwrSteady1 from './bwr-steady-1.json';
import bwrValve1 from './bwr-valve-1.json';
import bwrVoid1 from './bwr-void-1.json';
import loadDrop1 from './load-drop-1.json';
import pumpStop1 from './pump-stop-1.json';
import rodOut1 from './rod-out-1.json';
import startupApproach1 from './startup-approach-1.json';
import startupCritical1 from './startup-critical-1.json';
import steady1 from './steady-1.json';
import xenonDay1 from './xenon-day-1.json';
import xenonPit1 from './xenon-pit-1.json';

/** 加圧水型の実験（設計書 3.8・6.7・8.7）。`xenon-` と `boron-` の 3 つは、キセノンとホウ素を計算する。`startup-` の 2 つは、止まっている状態から始める */
const PWR = {
  'steady-1': steady1,
  'rod-out-1': rodOut1,
  'load-drop-1': loadDrop1,
  'pump-stop-1': pumpStop1,
  'xenon-pit-1': xenonPit1,
  'xenon-day-1': xenonDay1,
  'boron-dilute-1': boronDilute1,
  'startup-approach-1': startupApproach1,
  'startup-critical-1': startupCritical1,
};
/** 沸騰水型の実験（設計書 7.7） */
const BWR = {
  'bwr-steady-1': bwrSteady1,
  'bwr-flow-1': bwrFlow1,
  'bwr-valve-1': bwrValve1,
  'bwr-void-1': bwrVoid1,
};
/** 実験。共有 URL に ID が入るので、公開した後は、ファイルの中身を変えない。直すときは `rod-out-2` のように足す（SHR-01） */
export const SAMPLES = Object.freeze({ ...PWR, ...BWR });
export type PwrSampleId = keyof typeof PWR;
export type BwrSampleId = keyof typeof BWR;
export type SampleId = PwrSampleId | BwrSampleId;
/** 実験の炉型 */
export type TypeOf<S extends SampleId> = S extends BwrSampleId ? 'bwr' : 'pwr';

const idsOf = <S extends string>(samples: Readonly<Record<S, unknown>>): readonly S[] => Object.freeze(Object.keys(samples) as S[]);
/** 炉型ごとの実験の ID。選ぶ欄は、この順に並べる（UI-17） */
export const SAMPLE_IDS = Object.freeze({ pwr: idsOf(PWR), bwr: idsOf(BWR) });
export const typeOf = <S extends SampleId>(sample: S): TypeOf<S> => (Object.hasOwn(BWR, sample) ? 'bwr' : 'pwr') as TypeOf<S>;
export const isSampleId = (value: string): value is SampleId => Object.hasOwn(SAMPLES, value);

/** 制御棒の自動の調整の 2 つの実験（設計書 9.7）。画面と共有 URL が自動の調整を扱うまで（9.13 の 3）、選べる実験の一覧とは分けておく */
export const AUTO_SAMPLES = Object.freeze({
  'auto-step-1': autoStep1,
  'auto-night-1': autoNight1,
});
export type AutoSampleId = keyof typeof AUTO_SAMPLES;
