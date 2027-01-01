// 制御棒の自動の調整の解説（UI-31）を、すべての刻みの値と別に比べる。決めた操作と、でたらめな原子炉と操作。設計書 9.12、付録 H.11
import type { Change, Plant, State } from '../../src/engine/pwr-only';
import { SAMPLES } from '../../src/samples';
import { autoJson, autoSlowJson, type AutoSampleId, flat, type Json, planned, plantOf, put, randomNumbers, TWELVE } from '../helpers';
import { quickly } from '../jump';
import { type Counts, counts } from '../judge';
import { type Acts, follow } from './follow';
import { type Report, Tally } from './report';

const H = 3600;
/** 自動の調整を切る。棒は、その場で止まる */
const cut = ({ rod }: State): Change => ({ rod });
const on: Change = { rod: null };
const sample = (id: AutoSampleId) => (): Plant => plantOf(SAMPLES[id]);
/** 何時間も進めるので、0.1 秒の刻み */
const quick = (id: AutoSampleId) => (): Plant => quickly(plantOf(SAMPLES[id]));
const made = (...changes: ((json: Json) => void)[]) => (): Plant => plantOf(autoJson(...changes));
const DROP = planned([10, { load: 90 }]);

interface Case {
  readonly plant: () => Plant;
  readonly acts: Acts;
  /** 動かす長さ（s） */
  readonly seconds: number;
  /** 区間の長さ（s）と、まとめて書く件数。`npm test` で動かす */
  readonly lengths: readonly (readonly [length: number, joined: number])[];
  /** 長いテストで足すもの */
  readonly more?: readonly (readonly [length: number, joined: number])[];
}
/** 1 秒の刻みから 1 時間までの区間が、どれかに入るようにする。製品の刻みの 2 つの実験は、1 秒・1 分・10 分・1 時間 */
const CASES = {
  '自動で温度を合わせる': { plant: sample('auto-step-1'), acts: [], seconds: 300, lengths: [[1, 10], [60, 3]], more: [[0.1, 7]] },
  '自動で温度を合わせる、1 時間': { plant: sample('auto-step-1'), acts: [], seconds: H, lengths: [[600, 2], [3600, 1]], more: [[60, 7]] },
  '負荷 99%。棒は動かない': { plant: made(planned([10, { load: 99 }])), acts: [], seconds: 420, lengths: [[1, 60]], more: [[60, 2]] },
  '動いている途中で切る': { plant: sample('auto-step-1'), acts: [[14, cut]], seconds: 120, lengths: [[1, 17]] },
  // 32 秒は、動いていて、合計が 0.83 ℃ より小さい。入れ直しても、すぐには動かない
  '動いている途中で切って、入れ直す': { plant: sample('auto-step-1'), acts: [[32, cut], [32, on]], seconds: 66, lengths: [[1, 11]] },
  '切ったまま、30 分後に入れる': { plant: sample('auto-step-1'), acts: [[5, cut], [1800, on]], seconds: 3000, lengths: [[60, 5]], more: [[1, 60], [600, 2]] },
  '手で動かして、戻す': { plant: sample('auto-step-1'), acts: [[20, { rod: 0.26 }], [40, on], [300, { rod: 0.2 }], [420, on]], seconds: 600, lengths: [[1, 30]], more: [[60, 3]] },
  '90% にして、100% に戻す': { plant: sample('auto-step-1'), acts: [[1200, { load: 1 }]], seconds: 2400, lengths: [[60, 10]], more: [[1, 60], [600, 2]] },
  '動いている途中で、ポンプが止まる': { plant: sample('auto-step-1'), acts: [[14, { pump: false }]], seconds: 60, lengths: [[1, 6]] },
  '動いている途中で、手でスクラムする': { plant: sample('auto-step-1'), acts: [[14, { scram: true }]], seconds: 60, lengths: [[1, 9]] },
  // 逃がし弁が開き、後で、熱が負荷に足りなくなる。1 分の区間を 18 件まとめると、「足りない」が段落に入らない
  '20% に下げて、100% に戻す': { plant: sample('auto-step-1'), acts: [[60, { load: 0.2 }], [600, { load: 1 }]], seconds: 1200, lengths: [[1, 91], [60, 18]], more: [[60, 20]] },
  '定格から 20% に下げて、スクラムする': { plant: made(), acts: [[20, { load: 0.2 }]], seconds: 120, lengths: [[1, 20]], more: [[60, 2]] },
  '係数 0': { plant: made(flat, DROP), acts: [], seconds: 900, lengths: [[1, 15], [60, 5]], more: [[600, 1]] },
  '係数 0 で、70% から 99% へ': { plant: made(flat, DROP), acts: [[20, { load: 0.7 }], [21, { load: 0.99 }]], seconds: 120, lengths: [[1, 8]] },
  // 入れた後の 1 秒は、出力が負荷より多く、水が目標より熱いのに、棒を抜く（付録 B.24 の 5A-03）
  '係数 0 で、70% から 99% へ戻す途中に入れる': { plant: made(flat, put('start.rodAuto', false)), acts: [[10, { load: 0.7 }], [20, { load: 0.99 }], [22, on]], seconds: 120, lengths: [[1, 8]] },
  '減速材の係数だけ 0': { plant: made(put('core.moderator', 0), DROP), acts: [], seconds: 600, lengths: [[1, 30]], more: [[60, 3]] },
  // 抜ききって、抜けたままになり、熱が足りなくなって、離れる。0.1 秒の刻み
  '夜に下げて、朝に戻す': { plant: quick('auto-night-1'), acts: [], seconds: 14 * H, lengths: [[60, 10], [600, 6]], more: [[1, 60], [3600, 3]] },
  '夜に下げて、朝に戻す、3 時間後に 740 ppm': { plant: quick('auto-night-1'), acts: [[3 * H, { boron: 740 }]], seconds: 12 * H, lengths: [[600, 6]], more: [[60, 10], [3600, 3]] },
  '夜に下げて、朝に戻す、手動': { plant: quick('auto-night-1'), acts: [[5, cut]], seconds: 10 * H, lengths: [[600, 6]], more: [[60, 10], [3600, 3]] },
  // 入れきって、沸騰の端に着く。水が無くなる端に着く下の操作と同じく、棒が端にいる間に、切って入れ直す（付録 B.26 の 5D-01）
  '1 ppm まで薄める': { plant: () => quickly(plantOf(autoSlowJson())), acts: [[10, { boron: 1 }], [27_660, cut], [27_660, on]], seconds: 10 * H, lengths: [[600, 6]], more: [[60, 10], [3600, 2]] },
  '2000 ppm まで濃くする': { plant: () => quickly(plantOf(autoSlowJson())), acts: [[10, { boron: 2000 }], [0.4 * H, cut], [0.4 * H, on]], seconds: 4 * H, lengths: [[60, 10]], more: [[600, 3]] },
  // 抜ききった後、負荷を下げて戻すと、もう 1 度抜ききる。全部をまとめた区間では、初めに着いたことは、できごとの行に出る
  '840 ppm まで濃くして、負荷を下げて戻す': { plant: () => quickly(plantOf(autoSlowJson())), acts: [[10, { boron: 840 }], [2 * H, { load: 0.8 }], [2.5 * H, { load: 1 }]], seconds: 11 * 1200, lengths: [[600, 30]], more: [[60, 10]] },
  // 54 時間後あたりから、落ち着く（付録 H.8）
  '夜に下げて、下げたまま': { plant: () => quickly(plantOf(autoSlowJson(planned([10, { load: 50 }])))), acts: [], seconds: 70 * H, lengths: [[3600, 4]], more: [[600, 6]] },
} as const satisfies Record<string, Case>;
export type AutoStoryName = keyof typeof CASES;
export const AUTO_STORIES = Object.keys(CASES) as AutoStoryName[];
/** 何時間も進めるもの。`npm test` では、ほかと別のファイルで動かす */
export const LONG_STORIES = AUTO_STORIES.filter((name) => CASES[name].seconds >= 4 * H);
/** 30 秒ほどかかるので、長いテストだけで動かす */
export const LONGEST_STORY = '夜に下げて、下げたまま' satisfies AutoStoryName;

/** 数えたものを、`tally` に写す */
function write(tally: Tally, sum: Counts): void {
  tally.count('区間', sum.sections);
  tally.count('落ち着いている', sum.calm);
  for (const [name, amount] of Object.entries(sum.auto)) tally.count(name, amount);
}
/** 決めた操作 1 つを調べる。`isWhole` なら、長いテストで足す長さも */
export function checkAutoStory(name: AutoStoryName, isWhole = false): Report {
  const tally = new Tally();
  const { plant: make, acts, seconds, lengths, more = [] }: Case = CASES[name];
  const plant = make();
  for (const [length, joined] of isWhole ? [...lengths, ...more] : lengths) {
    const sum = counts();
    follow(plant, { acts, seconds }, length, joined, sum, (what) => void tally.failures.push(`${name}: ${what}`));
    write(tally, sum);
  }
  tally.checked = 1;
  return tally;
}

/** でたらめな原子炉 `runs` 件に、でたらめな操作を入れて調べる。刻みは 0.1 秒。半分は、キセノンとホウ素も計算する */
export function checkAutoStories(seed: number, runs: number): Report {
  const tally = new Tally();
  const sum = counts();
  const random = randomNumbers(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  for (let run = 0; run < runs; run += 1) {
    const isSlow = run % 2 === 1;
    const plant = quickly(plantOf((isSlow ? autoSlowJson : autoJson)((json) => {
      for (const [path, low, high] of TWELVE) put(path, low + (high - low) * random())(json);
      const isFlat = random() < 0.15;
      Object.assign(json.core, { doppler: isFlat ? 0 : pick([-2.5, -2.5, 0, -5 * random()]), moderator: isFlat ? 0 : pick([-20, -20, 0, -40 * random()]), decayHeat: random() < 0.7 });
      Object.assign(json.start, { autoScram: random() < 0.6, rodAuto: random() < 0.85 });
      if (isSlow) json.boron.start = pick([800, 800, 100, 2000]);
    })));
    const acts: [number, Acts[number][1]][] = [];
    let time = 0;
    for (let move = 0; move < 8; move += 1) {
      acts.push([time, pick<() => Acts[number][1]>([
        () => ({ load: pick([0.5, 0.7, 0.9, 0.99, 1]) }),
        () => ({ load: 0.15 + 0.85 * random() }),
        () => on,
        () => on,
        () => cut,
        () => ({ rod: pick([0, 0.1, 0.2, 0.25, 0.4 * random()]) }),
        () => (random() < 0.2 ? { pump: random() < 0.5 } : random() < 0.15 ? { scram: true as const } : on),
        () => (isSlow ? { boron: pick([1, 740, 790, 2000]) } : { load: 1 }),
      ])()]);
      time += pick([1, 5, 30, 120, 600, 1800, ...(isSlow ? [3 * H, 8 * H] : [1800])]);
    }
    follow(plant, { acts, seconds: time }, pick(isSlow ? [1, 60, 600, 600] : [1, 1, 1, 60, 600]), pick([2, 5, 16]), sum, (what) => void tally.failures.push(`種 ${seed}・${run} 件目・${what}`));
    tally.checked += 1;
  }
  write(tally, sum);
  return tally;
}
