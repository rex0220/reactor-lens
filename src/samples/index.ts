import loadDrop1 from './load-drop-1.json';
import pumpStop1 from './pump-stop-1.json';
import rodOut1 from './rod-out-1.json';
import steady1 from './steady-1.json';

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
