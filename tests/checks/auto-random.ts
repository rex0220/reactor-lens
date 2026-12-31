// 自動の調整の、でたらめな原子炉と操作（TST-23・ENG-07・PHY-34）と、必ず含めると決めた操作。設計書 9.12
import { type Change, initialState, type Plant, type PlantEvent, readRodControl, type State, withControls } from '../../src/engine/pwr-only';
import { compilePlant } from '../../src/engine/definition/compile';
import { type RangeEnd, rangeEnd } from '../../src/engine/state';
import { autoJson, autoSlowJson, flat, type Json, plantOf, put, randomNumbers, TWELVE } from '../helpers';
import { endOf, isBroken, stepper } from '../run';
import { isPassed, LENGTHS, SLOW_LENGTHS, walkSection } from './random';
import { type Report, Tally } from './report';

const HOUR = 3600;
/** できごとの種類と、着いた端か、わけ */
export const kindsOf = (event: PlantEvent): string => [event.kind, ...('end' in event ? [event.end] : []), ...('reason' in event ? [event.reason] : [])].join(' ');
const isLimit = (event: PlantEvent): event is Extract<PlantEvent, { kind: 'rod-limit' }> => event.kind === 'rod-limit';

/** すべての刻みの状態を、1 刻み前のものと一緒に渡すと、棒の動き方を調べる。同じことは、1 度だけ知らせる */
function watchRods({ reactivity, ticksPerSecond }: Plant, fail: (what: string) => void) {
  const reach = reactivity.rodRate / ticksPerSecond; // 1 刻みに動ける長さ
  const told = new Set<string>();
  const seen = { usual: 0, speed: 0, neutron: 0 };
  const reached = { out: 0, in: 0 };
  let [turns, last] = [0, 0];
  const check = (isGood: boolean, what: string): void => {
    if (isGood || told.has(what)) return;
    told.add(what);
    fail(what);
  };
  /** 時間が進まない間も成り立つこと */
  const still = ({ rod, rodControl, controls, scram }: State): void => {
    check(rod >= 0 && rod <= 1, '棒が、0〜100% の外にある');
    check((controls.rod === null && scram === null) || rodControl!.way === 0, '手動か、スクラムの後なのに、向きが残っている');
  };
  return {
    still,
    see: (now: State, before: State): void => {
      still(now);
      const moved = now.rod - before.rod;
      const { way, usual } = now.rodControl!;
      // 手で動かすときは、残りが 10⁻⁶ まで多くても、着いたとする（付録 B.3 の 0C-01）。自動の調整では、丸めの分だけ
      check(Math.abs(moved) <= reach * (1 + (before.controls.rod === null ? 1e-9 : 1e-6)), '棒が、いちばん速い速さより速い');
      check(before.scram === null || moved === 0, 'スクラムの後に、棒が動いた');
      if (before.controls.rod === null && !before.scram) {
        // スクラムした刻みは、棒が動いてから、向きを忘れる
        check(now.scram !== null || Math.sign(moved) === way || moved === 0, '棒が、向きと逆に動いた');
        // エンジンのできごとを使わずに、着いた回数を数える（STP-20）
        if (moved !== 0 && (now.rod === 0 || now.rod === 1)) reached[now.rod === 0 ? 'out' : 'in'] += 1;
      }
      if (way !== 0 && way !== last) {
        if (last !== 0) turns += 1;
        last = way;
      }
      seen.usual = Math.max(seen.usual, Math.abs(usual));
      seen.speed = Math.max(seen.speed, Math.abs(moved) / reach);
      seen.neutron = Math.max(seen.neutron, now.neutron);
    },
    reached,
    turns: () => turns,
    write: (tally: Tally, prefix = ''): void => {
      tally.width(`${prefix}ならした食い違いの最大`, seen.usual);
      tally.width(`${prefix}棒の速さの最大（いちばん速い速さに対する割合）`, seen.speed);
      tally.width(`${prefix}核分裂の出力の最大 倍`, seen.neutron);
    },
  };
}
/** 読み出しの数が、どれも有限で、足りない大きさが負にならないか */
function isReadable(plant: Plant, state: State): boolean {
  const { goal, mismatch, usual, error, lead, total, rate, lack } = readRodControl(plant, state)!;
  return [goal, mismatch, usual, error, lead, total, rate].every(Number.isFinite) && rate >= 0 && lack >= 0 && lack < Infinity;
}

/**
 * 1 つの種で、`runs` 件の原子炉を、それぞれ 20 区間まで動かす。半分は、キセノンとホウ素も計算する。`hasHours` なら、そこに 1 時間の区間も混ぜる。
 * 0.1 秒の刻みでは、逃がし弁が開いている間に、圧力が、閉じる圧力より下まで一気に落ちるので、いつも製品の刻みで計算する
 */
export function checkAutoRandom(seed: number, runs: number, { hasHours = true } = {}): Report {
  const tally = new Tally();
  const random = randomNumbers(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  for (let run = 0; run < runs; run += 1) {
    const isSlow = run % 2 === 1;
    // 負荷が 1 分に 5% で変わる定義と、1 秒に 20% で変わる定義
    const json: Json = isSlow && random() < 0.5 ? autoSlowJson() : autoJson();
    if (isSlow) Object.assign(json, { ...autoSlowJson(), secondary: json.secondary });
    // 半分は端の値。2 つの係数は、範囲の全部から選び直す
    for (const [path, low, high] of TWELVE) put(path, random() < 0.5 ? pick([low, high]) : low + (high - low) * random())(json);
    const isFlat = random() < 0.25;
    put('core.doppler', isFlat ? 0 : pick([-2.5, -5, 0, -5 * random()]))(json);
    put('core.moderator', isFlat ? 0 : pick([-20, -40, 0, -40 * random()]))(json);
    json.core.decayHeat = random() < 0.7;
    json.start.autoScram = random() < 0.5;
    json.start.rodAuto = random() < 0.7;
    if (isSlow) json.boron.start = pick([1, 800, 800, 2000, 1 + 1999 * random()]);
    const plant = plantOf(json);
    let state = initialState(plant);
    let end: string | undefined;
    const fail = (what: string): void => void tally.failures.push(`種 ${seed}・${run} 件目・${state.tick} 刻み: ${what}`);
    const watch = watchRods(plant, fail);
    const limits = { out: 0, in: 0 };
    for (let section = 0; section < 20 && !end; section += 1) {
      for (let i = 0; i < 2; i += 1) {
        const change: Change = pick([
          () => ({ rod: null }),
          () => ({ rod: null }),
          // 自動の調整を切る。棒は、その場で止まる
          () => ({ rod: state.rod }),
          () => ({ rod: pick([0, 0.1, 0.2, 0.24, 1, random()]) }),
          () => ({ load: pick([0.15, 1]) }),
          () => ({ load: 0.15 + 0.85 * random() }),
          () => ({ autoScram: random() < 0.5 }),
          // 流量が 90% を下回ると、すぐにスクラムして、ほかの動きを見られない。だから、少なめにする
          () => (random() < 0.3 ? { pump: random() < 0.5 } : { pumpSpeed: pick([random() < 0.3 ? 0.5 : 0.95, 1, 1.1]) }),
          () => (random() < 0.1 ? { scram: true as const } : { rod: null }),
          ...(isSlow ? [() => ({ boron: pick([1, 740, 2000, 1 + 1999 * random()]) }), () => ({ boron: pick([1, 2000]) })] : []),
        ])();
        const result = withControls(plant, state, change);
        if (result.kind === 'changed') ({ state } = result);
        watch.still(state);
      }
      const result = walkSection(plant, state, pick(isSlow && hasHours ? SLOW_LENGTHS : LENGTHS), tally, fail, watch.see);
      if (result === null) break;
      ({ state } = result);
      for (const event of result.events.filter(isLimit)) {
        limits[event.end] += 1;
        // 区間は、着いた刻みで終わる。時刻は、その刻みの中にある
        if (!(event.tick >= state.tick - 1 && event.tick <= state.tick)) fail(`端に着いた時刻 ${event.tick}`);
      }
      end = endOf(result.events);
      if (!isPassed(plant, state)) fail('外へ出して、読み戻せない');
      if (!isReadable(plant, state)) fail(`読み出し ${JSON.stringify(readRodControl(plant, state))}`);
    }
    const { reached } = watch;
    if (limits.out !== reached.out || limits.in !== reached.in) fail(`抜ききった・入れきった回数 ${limits.out}・${limits.in} / ${reached.out}・${reached.in}`);
    tally.count('（抜ききった）', reached.out);
    tally.count('（入れきった）', reached.in);
    tally.count('（向きを変えた）', watch.turns());
    watch.write(tally);
    tally.width('時間', state.tick / plant.ticksPerSecond / HOUR);
    tally.checked += 1;
    tally.count(end ?? (state.scram ? `スクラム ${state.scram.reason}` : '最後まで'));
  }
  return tally;
}

/** 手の操作。関数なら、そのときの状態から決める */
type Hand = Change | ((state: State) => Change);
interface Must {
  readonly name: string;
  readonly json: Json;
  /** 秒と、操作 */
  readonly hands: readonly (readonly [at: number, hand: Hand])[];
  /** 動かす長さ（s） */
  readonly seconds: number;
  /** 抜ききった回数と、入れきった回数 */
  readonly limits: readonly [outs: number, ins: number];
  /** スクラムのわけと、範囲の端。無ければ `null` */
  readonly scram: string | null;
  readonly end: RangeEnd | null;
  /** スクラムの後なので、断られた操作の数 */
  readonly refused?: number;
}
/** 自動の調整を切る。棒は、その場で止まる */
const cut = ({ rod }: State): Change => ({ rod });
/** `from` 秒から `step` 秒おきに、`times` 回、操作を順に繰り返す */
const repeated = (from: number, step: number, times: number, hands: readonly Hand[]): [number, Hand][] => Array.from({ length: times }, (_, i) => [from + i * step, hands[i % hands.length] as Hand]);
const unguarded = put('start.autoScram', false);
/** 負荷を、10 分おきに、端から端へ */
const SWINGS = repeated(10, 600, 6, [{ load: 0.15 }, { load: 1 }]);
/** 必ず含めると決めた操作（要件 TST-23、設計書 9.12）。初めの 2 つは、何時間も進める */
export const AUTO_MUSTS: readonly Must[] = [
  { name: '薄めて入れきり、濃くして抜ききる', json: autoSlowJson(), hands: [[0, { load: 0.5, boron: 1 }], [8 * HOUR, { boron: 2000 }]], seconds: 16 * HOUR, limits: [1, 1], scram: null, end: 'empty' },
  { name: '定格のまま、いちばん薄める', json: autoSlowJson(), hands: [[0, { boron: 1 }]], seconds: 10 * HOUR, limits: [0, 1], scram: null, end: 'boiling' },
  { name: '何度も入り切りする', json: autoJson(), hands: [[5, { load: 0.8 }], ...repeated(6, 7, 500, [cut, { rod: null }, { load: 1 }, { rod: 0.15 }, { rod: null }, { load: 0.8 }, cut, { rod: 0.3 }, { rod: null }])], seconds: HOUR, limits: [0, 0], scram: null, end: null },
  { name: '係数 0・負荷を端から端へ', json: autoJson(flat), hands: SWINGS, seconds: HOUR, limits: [0, 0], scram: 'low-pressure', end: null },
  { name: '係数 0・負荷を端から端へ・自動スクラムなし', json: autoJson(flat, unguarded), hands: SWINGS, seconds: HOUR, limits: [0, 0], scram: null, end: 'empty' },
  { name: '負荷を端から端へ・自動スクラムなし', json: autoJson(unguarded), hands: SWINGS, seconds: HOUR, limits: [0, 0], scram: null, end: null },
  { name: '動いている途中でスクラムし、入れ直す', json: autoJson(), hands: [[10, { load: 0.5 }], [12, { scram: true }], [12, { rod: null }], [60, { rod: 0.5 }], [600, { rod: null }], [1200, { load: 1 }]], seconds: HOUR, limits: [0, 0], scram: 'manual', end: null, refused: 3 },
];

/** `indexes` の操作を、すべての刻みで調べながら動かす */
export function checkAutoMusts(indexes: Iterable<number>, ticksPerSecond = 200): Report {
  const tally = new Tally();
  for (const index of indexes) {
    const { name, json, hands, seconds, limits, scram, end, refused = 0 } = AUTO_MUSTS[index] as Must;
    const plant = compilePlant(plantOf(json).definition, ticksPerSecond);
    const next = stepper(plant);
    const fail = (what: string): void => void tally.failures.push(`${name}: ${what}`);
    const watch = watchRods(plant, fail);
    const events: PlantEvent[] = [];
    let state = initialState(plant);
    let [broken, done, denied] = [0, 0, 0];
    while (state.tick < seconds * ticksPerSecond && !endOf(events)) {
      for (; hands[done]?.[0] === state.tick / ticksPerSecond; done += 1) {
        const hand = hands[done]![1];
        const result = withControls(plant, state, typeof hand === 'function' ? hand(state) : hand);
        if (result.kind === 'changed') ({ state } = result);
        else if (result.kind === 'refused') denied += 1;
        watch.still(state);
      }
      const before = state;
      const result = next(state);
      ({ state } = result);
      events.push(...result.events);
      if (isBroken(state)) broken += 1;
      watch.see(state, before);
    }
    const kinds = events.map(kindsOf);
    const reached = rangeEnd(plant, state);
    tally.checked += 1;
    tally.count(`${name}: ${kinds.filter((kind) => !kind.startsWith('relief')).join('・') || '弁のほかは、できごと無し'}`);
    if (broken > 0) fail(`おかしな値が ${broken} 刻み`);
    if (reached !== end) fail(`終わり方 ${reached}（${state.tick / ticksPerSecond} 秒）`);
    if (!reached && (state.tick !== seconds * ticksPerSecond || done !== hands.length)) fail('途中で止まった');
    if (denied !== refused) fail(`断られた操作 ${denied}`);
    if ((state.scram?.reason ?? null) !== scram) fail(`スクラム ${state.scram?.reason}`);
    const counted = ['rod-limit out', 'rod-limit in'].map((side) => kinds.filter((kind) => kind === side).length);
    if (counted.join() !== limits.join() || [watch.reached.out, watch.reached.in].join() !== limits.join()) fail(`抜ききった・入れきった回数 ${counted.join('・')} / ${watch.reached.out}・${watch.reached.in}`);
    if (!isPassed(plant, state)) fail('外へ出して、読み戻せない');
    if (!isReadable(plant, state)) fail(`読み出し ${JSON.stringify(readRodControl(plant, state))}`);
    tally.width(`${name} 終わり 秒`, state.tick / ticksPerSecond);
    tally.width(`${name} 向きを変えた 回`, watch.turns());
    watch.write(tally, `${name} `);
  }
  return tally;
}
