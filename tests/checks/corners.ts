// 操作の上下限の組み合わせ（TST-02）。864 通りを、1 秒で操作して 10 分まで
import { plantOf, standard } from '../helpers';
import { endOf, isBroken, runTicks } from '../run';
import { totalReactivity } from '../../src/engine/kinetics';
import { currentReactivity } from '../../src/engine/state';
import { type Report, Tally } from './report';

const POWERS = [10, 50, 100];
const DOPPLERS = [0, -2.5, -5];
const MODERATORS = [0, -20, -40];
export const CORNERS = 32 * POWERS.length * DOPPLERS.length * MODERATORS.length;

export function checkCorners(indexes: Iterable<number>): Report {
  const tally = new Tally();
  for (const index of indexes) {
    const rest = Math.floor(index / 32);
    const json = standard();
    json.start.power = POWERS[rest % 3];
    json.core.doppler = DOPPLERS[Math.floor(rest / 3) % 3];
    json.core.moderator = MODERATORS[Math.floor(rest / 9)];
    json.schedule = [{ at: 1, set: { rod: index & 1 ? 100 : 0, load: index & 2 ? 110 : 0, pump: !(index & 4), pumpSpeed: index & 8 ? 110 : 50, autoScram: !(index & 16) } }];
    const plant = plantOf(json);
    let broken = 0;
    let highest = -Infinity;
    const { state, events } = runTicks(plant, 600, (now) => {
      if (isBroken(now)) broken += 1;
      if (now.tick % 20 === 0) highest = Math.max(highest, totalReactivity(currentReactivity(plant, now)));
    });
    const end = endOf(events);
    tally.checked += 1;
    tally.count(end ?? '最後まで');
    if (broken > 0) tally.failures.push(`${index}: おかしな値が ${broken} 刻み`);
    if (!end && state.tick !== 600 * plant.ticksPerSecond) tally.failures.push(`${index}: 途中で止まった`);
    tally.width('反応度の最大 pcm', highest * 1e5);
  }
  return tally;
}
