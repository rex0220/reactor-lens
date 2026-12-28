import { describe, expect, it } from 'vitest';
import type { SectionLength } from '../src/engine/pwr-only';
import type { SlowSampleId } from './helpers';
import { quick, walk } from './story-tools';

// 負荷を下げて 1 日おく実験の解説を、すべての刻みの値と別に比べる（UI-15・GEN-04。設計書 6.9、付録 E.6）。
// 2 つ目からの長さは、初めの長さの記録をまとめて書いたもの（`Run` の間と同じ）

const HOUR = 3600;
type Lengths = readonly [SectionLength, ...SectionLength[]];
type Row = readonly [id: SlowSampleId, lengths: Lengths, end: number, skip: number, told: readonly object[]];
const ROWS: readonly Row[] = [
  ['xenon-day-1', [60, 600, 3600], 40 * HOUR, 0, [
    // 初めの「落ち着いている」は、操作の前の 10 秒
    { sections: 2401, offset: 14, calm: 199 + 1, 'xenon-pace': 2162, water: { since: 132_120, measured: 189 } },
    { sections: 240, offset: 101, calm: 20, 'xenon-pace': 116, offsets: { band: 1, split: 0, single: 0 }, water: { since: 132_600, measured: 19 } },
    // 36〜37 時間の区間は、落ち着く条件も満たすが、キセノンが 1 pcm 以上動いたので、打ち消し合いを書く
    { sections: 40, offset: 35, calm: 3, power: 3, water: { since: 136_800, measured: 2 } },
  ]],
  ['xenon-day-1', [1, 60], 1800, 0, [{ sections: 1800, calm: 10, 'xenon-pace': 1788 }, { sections: 30, offset: 14, xenon: 18 }]],
  ['xenon-day-1', [1], 36.8 * HOUR, 36.5 * HOUR, [{ sections: 1080, calm: 414, 'xenon-pace': 666, water: { since: 132_067 } }]],
];
describe('負荷を下げて 1 日おく実験の解説（UI-15）', () => {
  it.each(ROWS)('%s を %j 秒ずつ、%d 秒まで', (id, lengths, end, skip, told) => {
    expect(walk(quick(id), lengths, end, skip)).toMatchObject(told);
  });
});
