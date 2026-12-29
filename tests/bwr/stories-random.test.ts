// でたらめな沸騰水型の原子炉と操作で、解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-05・UI-22。設計書 7.12）
import { expect, it } from 'vitest';
import { checkBwrStories } from '../checks/bwr-stories';

it('でたらめな原子炉と操作でも、解説が、すべての刻みの値と合う', () => {
  // ふだんは、話題と、泡の 4 つのわけを、ひととおり通る 1 つの種だけ。40 の種は、長いテストで動かす
  const { checked, failures, counts, widths } = checkBwrStories(4, 2);
  expect([checked, failures]).toEqual([2, []]);
  for (const kind of ['power', 'voids', 'unsettled', 'calm', 'since', 'scram', 'heat', 'steam', 'わけ heat', 'わけ flow', 'わけ pressure', 'わけ late']) expect([kind, counts[kind]! > 0]).toEqual([kind, true]);
  expect(widths['内訳の合計と、泡の差（ポイント）']![1]).toBeLessThan(0.001);
});
