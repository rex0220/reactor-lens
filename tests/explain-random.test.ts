import { expect, it } from 'vitest';
import { checkStories } from './checks/stories';

it('でたらめな原子炉と操作でも、キセノンとホウ素の解説が、すべての刻みの値と合う（UI-15）', () => {
  // ふだんは、分かれ目をひととおり通る 1 つの種だけ。32 の種は、長いテストで動かす
  const { checked, failures, counts, widths } = checkStories(6, 4);
  expect([checked, failures]).toEqual([4, []]);
  for (const kind of ['offset', 'xenon', 'xenon-pace', 'rods-out', 'back', 'calm', '向きが逆', '正になっただけ', '片方だけの打ち消し合い', '幅で書いた打ち消し合い']) expect([kind, counts[kind]! > 0]).toEqual([kind, true]);
  expect(widths['落ち着いたと書いた後の水の動き（1 時間に ℃）']![1]).toBeLessThan(0.1);
});
