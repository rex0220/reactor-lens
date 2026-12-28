import boronDilute1 from './boron-dilute-1.json';
import bwrFlow1 from './bwr-flow-1.json';
import bwrSteady1 from './bwr-steady-1.json';
import bwrValve1 from './bwr-valve-1.json';
import bwrVoid1 from './bwr-void-1.json';
import loadDrop1 from './load-drop-1.json';
import pumpStop1 from './pump-stop-1.json';
import rodOut1 from './rod-out-1.json';
import steady1 from './steady-1.json';
import xenonDay1 from './xenon-day-1.json';
import xenonPit1 from './xenon-pit-1.json';

/**
 * 実験（設計書 3.8・6.7）。後の 3 つは、キセノンとホウ素を計算する。
 * 共有 URL に ID が入るので、公開した後は、ファイルの中身を変えない。直すときは `rod-out-2` のように足す（SHR-01）。
 */
export const SAMPLES = Object.freeze({
  'steady-1': steady1,
  'rod-out-1': rodOut1,
  'load-drop-1': loadDrop1,
  'pump-stop-1': pumpStop1,
  'xenon-pit-1': xenonPit1,
  'xenon-day-1': xenonDay1,
  'boron-dilute-1': boronDilute1,
});
export type SampleId = keyof typeof SAMPLES;
export const SAMPLE_IDS = Object.freeze(Object.keys(SAMPLES) as SampleId[]);
export const isSampleId = (value: string): value is SampleId => Object.hasOwn(SAMPLES, value);

/** 沸騰水型の 4 つの実験（設計書 7.7）。画面と共有 URL が沸騰水型を扱うまで（7.13 の 3）、選べる実験の一覧とは分けておく */
export const BWR_SAMPLES = Object.freeze({
  'bwr-steady-1': bwrSteady1,
  'bwr-flow-1': bwrFlow1,
  'bwr-valve-1': bwrValve1,
  'bwr-void-1': bwrVoid1,
});
export type BwrSampleId = keyof typeof BWR_SAMPLES;
export const BWR_SAMPLE_IDS = Object.freeze(Object.keys(BWR_SAMPLES) as BwrSampleId[]);
