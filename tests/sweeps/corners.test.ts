import { expect, it } from 'vitest';
import { checkCorners, CORNERS } from '../checks/corners';
import { every } from '../checks/report';

it('操作の上下限の 864 通りから、7 つおきの 124 通りで、おかしな値が出ない（TST-02・ENG-07）', () => {
  expect(CORNERS).toBe(864);
  expect(checkCorners(every(7, CORNERS))).toMatchObject({ checked: 124, failures: [] });
});
