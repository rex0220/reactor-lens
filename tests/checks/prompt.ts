// 出力がほぼ 0 になってから棒を抜き、反応度が 650 pcm に届く例を探す（TST-02・PHY-11、付録 A.7、P14）
import { totalReactivity } from '../../src/engine/kinetics';
import { currentReactivity } from '../../src/engine/state';
import { type Json, plantOf, put, randomNumbers, standard, TWELVE } from '../helpers';
import { endOf, isBroken, runTicks } from '../run';
import { type Report, Tally } from './report';

const FIXED = 576;
export const PROMPT_TRIALS = FIXED + 800;
/** 決めた組み合わせのうち、650 pcm に届くもの。全部を調べて見つけた（付録 C.5） */
export const REACHING = [39, 134, 181, 183, 327, 422, 469, 471, 535, 566];

/** 1 秒で棒を入れて負荷を下げ、`wait` 秒待って棒を全部抜き、`gap` 秒後に負荷を戻す */
interface Trial {
  readonly json: Json;
  readonly wait: number;
}

/** 決めた組み合わせ。番号を、選ぶものの数で順に割って決める */
function fixedTrial(index: number): Trial {
  let rest = index;
  const pick = <T>(values: readonly T[]): T => {
    const value = values[rest % values.length] as T;
    rest = Math.floor(rest / values.length);
    return value;
  };
  const json = standard();
  const [gap, wait, back, load, rod] = [pick([0, 30]), pick([900, 3600]), pick([0, 110]), pick([0, 0.1]), pick([40, 60])];
  [json.core.doppler, json.core.moderator] = pick([[-2.5, -20], [-2.5, -40], [-5, -40]]);
  json.start = { power: pick([20, 60, 100]), rod: 20, autoScram: pick([true, false]) };
  json.schedule = [{ at: 1, set: { rod, load: load * json.start.power } }, ...(gap ? [{ at: 1 + wait, set: { rod: 0 } }, { at: 1 + wait + gap, set: { load: back } }] : [{ at: 1 + wait, set: { rod: 0, load: back } }])];
  return { json, wait };
}

/** でたらめな例。3 割は標準の値で、残りは、書ける範囲から値も選ぶ */
function randomTrial(seed: number): Trial {
  const random = randomNumbers(seed);
  const between = (low: number, high: number): number => low + (high - low) * random();
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  const json = standard();
  json.start = { power: between(10, 100), rod: 20, autoScram: random() < 0.5 };
  const wait = Math.round(between(300, 3600));
  if (random() >= 0.3) {
    for (const [path, low, high] of TWELVE) put(path, between(low, high))(json);
    json.core.doppler = pick([0, -2.5, -5]);
    json.core.moderator = pick([0, -20, -40]);
    json.core.decayHeat = pick([false, true]);
  }
  json.schedule = [
    { at: 1, set: { rod: between(30, 100), load: pick([0, 0, 5]) } },
    { at: 1 + wait, set: { rod: 0 } },
    { at: 1 + wait + Math.round(between(5, 60)), set: { load: pick([0, 50, 110]) } },
  ];
  return { json, wait };
}

export function checkPrompt(indexes: Iterable<number>): Report {
  const tally = new Tally();
  for (const index of indexes) {
    const { json, wait } = index < FIXED ? fixedTrial(index) : randomTrial(index - FIXED + 1);
    const plant = plantOf(json);
    let [broken, highest, reached] = [0, -Infinity, -1];
    const { state, events } = runTicks(plant, 1 + wait + 150, (now) => {
      if (isBroken(now)) broken += 1;
      const total = totalReactivity(currentReactivity(plant, now));
      highest = Math.max(highest, total);
      if (reached < 0 && total >= plant.kinetics.delayedFraction) reached = now.tick;
    });
    const end = endOf(events);
    const over = (highest - plant.kinetics.delayedFraction) * 1e5;
    tally.checked += 1;
    tally.width('反応度の最大 pcm', highest * 1e5);
    if (broken > 0) tally.failures.push(`${index}: おかしな値が ${broken} 刻み`);
    // 届いたら、その刻みで終わる。届かなければ、`prompt` では終わらない
    if ((reached >= 0) !== (end === 'prompt') || (reached >= 0 && reached !== state.tick)) tally.failures.push(`${index}: 届いたのは ${reached} 刻み、終わりは ${state.tick} 刻み（${end}）`);
    if (reached < 0) continue;
    if (over > 1) tally.failures.push(`${index}: 行き過ぎ ${over} pcm`);
    tally.count(`届いた（自動スクラム${json.start.autoScram ? 'あり' : 'なし'}）`);
    tally.count(`届いた番号 ${index}`);
    tally.width('行き過ぎ pcm', over);
    tally.width('届いたときの核分裂の出力 %', state.neutron * 100);
    tally.width('届いたときの燃料 ℃', state.fuel - 273.15);
  }
  return tally;
}
