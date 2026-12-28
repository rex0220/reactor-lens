import { describe, expect, it } from 'vitest';
import type { SectionLength } from '../src/engine/pwr-only';
import type { SlowSampleId } from './helpers';
import { quick, walk } from './story-tools';

// 止めた後のキセノンと、ホウ素を薄める実験の解説を、すべての刻みの値と別に比べる（UI-15・GEN-04。設計書 6.9、付録 E.6）。
// 2 つ目からの長さは、初めの長さの記録をまとめて書いたもの（`Run` の間と同じ）

const HOUR = 3600;
type Lengths = readonly [SectionLength, ...SectionLength[]];
type Row = readonly [id: SlowSampleId, lengths: Lengths, end: number, skip: number, told: readonly object[]];
const ROWS: readonly Row[] = [
  ['xenon-pit-1', [60, 600, 3600], 24 * HOUR, 0, [
    { sections: 1443, xenon: 1254, 'rods-out': 1254, cooling: 188, 'xenon-pace': 185 },
    { sections: 144, xenon: 143, 'rods-out': 143, cooling: 1 },
    { sections: 24, xenon: 24, 'rods-out': 24, heat: 23 },
  ]],
  ['xenon-pit-1', [3600], 5 * HOUR, 0, [{ sections: 7, xenon: 6, 'rods-out': 6, heat: 5 }]],
  ['xenon-pit-1', [1, 60], 1800, 0, [{ sections: 1800, 'xenon-pace': 1789, cooling: 1790 }, { sections: 30, xenon: 30, 'rods-out': 30 }]],
  ['boron-dilute-1', [60, 600, 3600], 4 * HOUR, 0, [{ calm: 230 + 1, water: { since: 660 } }, { calm: 23, since: 23, water: { since: 1200 } }, { calm: 3, water: { since: 7200 } }]],
  ['boron-dilute-1', [1, 60], 1800, 0, [{ calm: 1143 + 10, 'xenon-pace': 410, water: { since: 658, measured: 543 } }, { calm: 20 }]],
  ['boron-dilute-1', [600], HOUR, 0, [{ sections: 7, calm: 5 + 1, water: { since: 1200 } }]],
];
describe('止めた後のキセノンと、ホウ素を薄める実験の解説（UI-15）', () => {
  it.each(ROWS)('%s を %j 秒ずつ、%d 秒まで', (id, lengths, end, skip, told) => {
    expect(walk(quick(id), lengths, end, skip)).toMatchObject(told);
  });
});
