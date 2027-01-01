// 操作の並びを動かして、どの記録の解説も、すべての刻みの値と比べる（UI-27・UI-31。設計書 8.12・9.12）
import { type Change, inspect, type Plant, SECTION_LENGTHS, type SectionLength, type State } from '../../src/engine/pwr-only';
import { type Counts, trace, type Traced } from '../judge';
import { checker, checkHand, stage } from '../story-tools';

/** 秒と、操作。関数なら、そのときの状態から決める */
export type Acts = readonly (readonly [seconds: number, hand: Change | ((state: State) => Change)])[];

const LENGTHS = [...SECTION_LENGTHS].reverse();
/** `length` より長くない、いちばん長い区間で、ちょうど `until` 秒までに収まるもの */
const fit = (now: number, until: number, length: number): SectionLength => LENGTHS.find((each) => each <= length && each <= until - now + 1e-6) ?? 0.1;

/**
 * 1 つの操作の並びを、`length` の区間で動かして、すべての記録の解説を調べる。操作だけの記録は、自動の調整を計算する原子炉だけ。`Run` の間と同じように、続いた `joined` 件をまとめた解説も、操作をまたいで調べる
 */
export function follow(plant: Plant, { acts, seconds }: { readonly acts: Acts; readonly seconds: number }, length: number, joined: number, sum: Counts, fail: (what: string) => void): void {
  const at = stage(plant);
  const { player } = at;
  const [check, checkJoined] = [checker(sum), checker(sum)];
  const queue = [...acts];
  const now = (): number => player.record.state.tick / plant.ticksPerSecond;
  let from = player.record.position;
  /** `from` の後の、すべての刻みの値。2 度計算しないため、まとめて調べるときにも使う */
  let parts: Traced[] = [];
  const guard = (what: () => void): void => {
    try {
      what();
    } catch (error) {
      fail(`${length} 秒ずつ、${player.record.state.tick} 刻み: ${(error as Error).message}`);
    }
  };
  while (now() < seconds - 1e-6 && inspect(plant, player.record.state).end === null) {
    const [next] = queue;
    if (next !== undefined && next[0] <= now() + 1e-6) {
      const [, hand] = next;
      const { position } = player.record;
      at.control(typeof hand === 'function' ? hand(player.record.state) : hand);
      // 断られた操作は、記録にならない
      if (player.record.position > position) guard(() => checkHand(at, sum));
      queue.shift();
      continue;
    }
    const old = player.record;
    at.step(fit(now(), Math.min(next?.[0] ?? Infinity, seconds), length));
    if (player.record === old) {
      // 0.1 秒の刻みだと、範囲の端（650 pcm）の手前の約 615 pcm で、中性子の式が解けなくなる。製品の刻みでは起きないので、ほかの理由で進まなければ失敗にする
      const { stop } = player;
      if (stop?.kind === 'cannot-compute' && stop.reason === 'neutron' && plant.ticksPerSecond === 10) sum.startup['粗い刻みで解けない'] = (sum.startup['粗い刻みで解けない'] ?? 0) + 1;
      else fail(`${length} 秒ずつ、${old.state.tick} 刻み: 進まない ${JSON.stringify(stop)}`);
      break;
    }
    const part = trace(plant, old, [player.record]);
    parts.push(part);
    guard(() => check(at, old.position, part));
    if (player.record.position - from < joined) continue;
    guard(() => checkJoined(at, from, { glances: parts.flatMap(({ glances }) => glances), states: parts.flatMap(({ states }) => states) }));
    from = player.record.position;
    parts = [];
  }
}
