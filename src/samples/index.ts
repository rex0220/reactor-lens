import boronDilute1 from './boron-dilute-1.json';
import loadDrop1 from './load-drop-1.json';
import pumpStop1 from './pump-stop-1.json';
import rodOut1 from './rod-out-1.json';
import steady1 from './steady-1.json';
import xenonDay1 from './xenon-day-1.json';
import xenonPit1 from './xenon-pit-1.json';

/**
 * 4 つの実験（設計書 3.8）。共有 URL に ID が入るので、公開した後は、ファイルの中身を変えない。
 * 直すときは `rod-out-2` のように足す（SHR-01）。
 */
export const SAMPLES = Object.freeze({
  'steady-1': steady1,
  'rod-out-1': rodOut1,
  'load-drop-1': loadDrop1,
  'pump-stop-1': pumpStop1,
});
export type SampleId = keyof typeof SAMPLES;
export const SAMPLE_IDS = Object.freeze(Object.keys(SAMPLES) as SampleId[]);
export const isSampleId = (value: string): value is SampleId => Object.hasOwn(SAMPLES, value);

/**
 * キセノンとホウ素を計算する 3 つの実験（設計書 6.7）。ID は、上の 4 つと同じく、公開した後は変えない。
 * 画面と共有 URL がこの 3 つを扱えるようになるまで、選べる一覧には入れない（6.13 の 3）。
 */
export const SLOW_SAMPLES = Object.freeze({
  'xenon-pit-1': xenonPit1,
  'xenon-day-1': xenonDay1,
  'boron-dilute-1': boronDilute1,
});
export type SlowSampleId = keyof typeof SLOW_SAMPLES;
export const SLOW_SAMPLE_IDS = Object.freeze(Object.keys(SLOW_SAMPLES) as SlowSampleId[]);
