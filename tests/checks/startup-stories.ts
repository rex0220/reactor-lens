// 起動の解説（UI-27）を、すべての刻みの値と別に比べる。決めた操作と、でたらめな原子炉と操作。設計書 8.12、付録 G.13
import { type Change, inspect, type Plant, SECTION_LENGTHS, type SectionLength } from '../../src/engine/pwr-only';
import { type Json, plantOf, put, randomNumbers, startupJson, TWELVE } from '../helpers';
import { quickly } from '../jump';
import { counts, type Counts, trace, type Traced } from '../judge';
import { checker, stage } from '../story-tools';
import { type Report, Tally } from './report';

type Acts = readonly (readonly [seconds: number, change: Change])[];
interface Case {
  readonly acts: Acts;
  /** 動かす長さ（s） */
  readonly seconds: number;
  readonly changes?: (json: Json) => void;
}
const FLAT = (json: Json): void => void Object.assign(json.core, { doppler: 0, moderator: 0 });
const CROSS = [10, { rod: 0.42 }] as const;
/** 熱が出るまでの操作。付録 G.13 の 12 通りと、実装の 4 で足したもの */
const COLD = {
  臨界に近づける: { acts: [[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], seconds: 910 },
  '臨界を越えて、43% に戻す': { acts: [CROSS, [125, { rod: 0.43 }]], seconds: 1200 },
  '臨界を越えて、戻して、また越える': { acts: [CROSS, [125, { rod: 0.43 }], [160, { rod: 0.42 }]], seconds: 400 },
  '冷やして戻し、棒を入れる': { acts: [[10, { rod: 0.5 }], [600, { load: 0.01 }], [1000, { load: 0 }], [1600, { rod: 0.505 }], [2400, { rod: 0.52 }]], seconds: 3000 },
  '冷やしながら、棒を入れる': { acts: [[10, { rod: 0.5 }], [300, { load: 0.01 }], [400, { rod: 0.55 }]], seconds: 700 },
  // 温度の分の違いは、2 点の反応度の差の 0.3%。見込みに使える
  '46% まで抜いて、わずかに冷やす': { acts: [[10, { rod: 0.5 }], [300, { rod: 0.46 }], [320, { load: 0.01 }], [323, { load: 0 }]], seconds: 900 },
  '冷えて、臨界に届く': { acts: [[10, { rod: 0.44 }], [600, { load: 0.01 }]], seconds: 1500 },
  臨界のすぐ手前: { acts: [[10, { rod: 0.426 }]], seconds: 3600 },
  'すぐ手前で、入れて戻す': { acts: [[10, { rod: 0.426 }], [900, { rod: 0.45 }], [905, { rod: 0.426 }]], seconds: 1200 },
  '係数 0 で、抜いて戻す': { acts: [CROSS, [200, { rod: 0.41 }], [215, { rod: 0.42 }]], seconds: 400, changes: FLAT },
  '係数 0 で、冷やして戻す': { acts: [[10, { load: 0.01 }], [200, { load: 0 }]], seconds: 600, changes: FLAT },
  '小さい出力で止める': { acts: [[10, { rod: 0.5 }], [300, { scram: true }]], seconds: 1200 },
  '近い 2 点（54% と 55.5%）': { acts: [[10, { rod: 0.54 }], [310, { rod: 0.555 }], [600, { rod: 0.542 }]], seconds: 900 },
  '78% から、少しずつ': { acts: [[10, { rod: 0.78 }], [310, { rod: 0.74 }]], seconds: 600 },
  // 流量が 90% を下回って、16.5 秒後にスクラムする。それまでは、釣り合う量のまま（P95）
  'ポンプの速さを 90% に下げる': { acts: [[10, { rod: 0.5 }], [400, { pumpSpeed: 0.9 }]], seconds: 480 },
  '入れて減る途中で、また抜く': { acts: [[10, { rod: 0.44 }], [600, { rod: 0.8 }], [660, { rod: 0.5 }]], seconds: 1000 },
} as const satisfies Record<string, Case>;
/** 熱が出た後まで進める操作 */
const HOT = {
  臨界を越える: { acts: [CROSS], seconds: 3660 },
  '熱が出た後の負荷 1・5・10%': { acts: [[10, { rod: 0.41 }], [1500, { load: 0.01 }], [2100, { load: 0.05 }], [2700, { load: 0.1 }]], seconds: 3600 },
  '熱が出た後に、60% まで入れる': { acts: [[10, { rod: 0.41 }], [2400, { rod: 0.6 }]], seconds: 5400 },
  // 崩壊熱が、タービンが使う熱の 10% を、上から下へまたぐ
  '熱が出た後、負荷 0.5% のまま 60% まで入れる': { acts: [[10, { rod: 0.41 }], [1500, { load: 0.005 }], [2100, { rod: 0.6 }]], seconds: 2800 },
  '係数 0 で、25% まで': { acts: [CROSS], seconds: 2700, changes: FLAT },
  'ドップラーだけ 0': { acts: [CROSS, [1800, { load: 0.02 }]], seconds: 2700, changes: put('core.doppler', 0) },
  '減速材だけ 0': { acts: [CROSS, [1800, { load: 0.02 }]], seconds: 2700, changes: put('core.moderator', 0) },
  ポンプを止める: { acts: [[10, { rod: 0.41 }], [1500, { pump: false }]], seconds: 2700, changes: put('start.autoScram', false) },
  '全部抜いて、そのまま': { acts: [[10, { rod: 0 }]], seconds: 600, changes: put('start.autoScram', false) },
  '熱が出た後に止める': { acts: [[10, { rod: 0.41 }], [1500, { load: 0.05 }], [1800, { scram: true }]], seconds: 3600 },
} as const satisfies Record<string, Case>;
const STARTUP_STORIES = { ...COLD, ...HOT };
export type StartupStoryName = keyof typeof STARTUP_STORIES;
export const COLD_STORIES = Object.keys(COLD) as (keyof typeof COLD)[];
export const HOT_STORIES = Object.keys(HOT) as (keyof typeof HOT)[];

const LENGTHS = [...SECTION_LENGTHS].reverse();
/** `length` より長くない、いちばん長い区間で、ちょうど `until` 秒までに収まるもの */
const fit = (now: number, until: number, length: number): SectionLength => LENGTHS.find((each) => each <= length && each <= until - now + 1e-6) ?? 0.1;

/** 数えたものを、`tally` に写す */
function write(tally: Tally, sum: Counts): void {
  tally.count('区間', sum.sections);
  tally.count('落ち着いている', sum.calm);
  for (const [name, amount] of Object.entries(sum.startup)) tally.count(name, amount);
}
/**
 * 1 つの操作の並びを、`length` の区間で動かして、すべての記録の解説を調べる。`Run` の間と同じように、続いた `joined` 件をまとめた解説も、操作をまたいで調べる
 */
function follow(plant: Plant, { acts, seconds }: Pick<Case, 'acts' | 'seconds'>, length: number, joined: number, sum: Counts, fail: (what: string) => void): void {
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
      at.control(next[1]);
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
/** 決めた操作 1 つを、`lengths` の区間で調べる。`until` を渡せば、その秒数まで */
export function checkStartupStory(name: StartupStoryName, lengths: readonly (readonly [length: number, joined: number])[], until?: number): Report {
  const tally = new Tally();
  const { acts, changes = () => {}, ...given }: Case = STARTUP_STORIES[name];
  const seconds = until ?? given.seconds;
  const plant = plantOf(startupJson(changes));
  for (const [length, joined] of lengths) {
    const sum = counts();
    follow(plant, { acts, seconds }, length, joined, sum, (what) => void tally.failures.push(`${name}: ${what}`));
    write(tally, sum);
  }
  tally.checked = 1;
  return tally;
}

/** でたらめな原子炉 `runs` 件に、でたらめな操作を入れて調べる。刻みは 0.1 秒 */
export function checkStartupStories(seed: number, runs: number): Report {
  const tally = new Tally();
  const sum = counts();
  const random = randomNumbers(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  for (let run = 0; run < runs; run += 1) {
    const plant = quickly(plantOf(startupJson((json) => {
      for (const [path, low, high] of TWELVE) put(path, low + (high - low) * random())(json);
      const isFlat = random() < 0.15;
      Object.assign(json.core, { doppler: isFlat ? 0 : pick([-2.5, -2.5, 0, -5 * random()]), moderator: isFlat ? 0 : pick([-20, -20, 0, -40 * random()]), decayHeat: random() < 0.7 });
      json.start.autoScram = random() < 0.6;
    })));
    const acts: [number, Change][] = [];
    let time = 0;
    for (let move = 0; move < 8; move += 1) {
      acts.push([time, pick<() => Change>([
        () => ({ rod: pick([0.36, 0.4, 0.41, 0.42, 0.425, 0.426, 0.43, 0.44, 0.46, 0.5]) }),
        () => ({ rod: pick([0.36 + 0.2 * random(), 0.4 + 0.1 * random(), random(), 1]) }),
        () => ({ rod: pick([0.42, 0.44, 0.5, 0.6]) }),
        () => ({ load: pick([0, 0, 0.0002, 0.01, 0.05, 0.1 * random()]) }),
        () => (random() < 0.3 ? { pump: random() < 0.6 } : { rod: 0.36 + 0.1 * random() }),
        () => (random() < 0.15 ? { scram: true as const } : { load: 0.01 }),
      ])()]);
      time += pick([1, 5, 30, 120, 600, 600, 1800, 3600]);
    }
    follow(plant, { acts, seconds: time }, pick([1, 10, 60, 600, 600]), pick([2, 5, 16]), sum, (what) => void tally.failures.push(`種 ${seed}・${run} 件目・${what}`));
    tally.checked += 1;
  }
  write(tally, sum);
  return tally;
}
