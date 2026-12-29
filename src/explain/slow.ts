import type { Plant, PlantEvent, Readings, State, XenonRates } from '../engine/pwr-only';
import { type Digest as AnyDigest, written } from './digest';
import { type Part, PARTS } from './leg';
import type { Topic, XenonPart } from './topics';

type Digest = AnyDigest<'pwr'>;

// キセノンとホウ素の話題（docs/architecture.md 6.9）。計算しない原子炉では、どれも空か null を返す。

const PCM = 1e-5;
const SECONDS_PER_HOUR = 3600;
const pcm = (reactivity: number): number => written(reactivity / PCM);

/** キセノンの話題を書く大きさ。区間の差と、1 時間あたりの速さ */
const NOTABLE_XENON = 1 * PCM;
/** 打ち消し合いの条件。熱出力の幅（定格を 1 とする）と、前と後の反応度の合計の大きさ */
const OFFSET = { power: 0.002, reactivity: 0.1 * PCM } as const;
/** 臨界に戻ったとみなす、反応度の下の端。核分裂の熱が目に付くとき */
const BACK = -10 * PCM;
/** 始めから反応度を増やした内訳を、書く数 */
const RAISED = 2;

type SlowReadings = NonNullable<Readings['slow']>;
/** キセノンの量の、いまの速さ（1/s） */
const xenonRate = ({ rates }: SlowReadings): number => rates.fromIodine + rates.fromFission - rates.absorbed - rates.decayed;
/** キセノンの反応度の、いまの速さ（1 時間あたり）。区間の平均は、山や谷をまたぐと逆の向きになるので、使わない（2B-02） */
const paceOf = (worth: number, slow: SlowReadings): number => -worth * xenonRate(slow) * SECONDS_PER_HOUR;

/**
 * 「落ち着いている」に足す 6 つの条件（AD-36、P38）。計算しない原子炉では、いつも真。
 * 温度は、反応度を、ドップラーと減速材の係数の和で割ったもの。割り算にしないので、係数が 0 なら、いつも偽
 */
const STILL = { pace: 1 * PCM, warming: 0.05, offset: 0.005, iodine: 0.005 } as const;
export function isStill({ slow: plant, reactivity: { doppler, moderator }, heat }: Plant, { controls }: State, readings: Readings): boolean {
  const { slow, neutron, fuelToWater, waterToSteam, reactivity } = readings;
  if (plant === null || slow === null) return true;
  const pace = Math.abs(paceOf(plant.xenonWorth, slow));
  const strength = Math.abs(doppler + moderator);
  const warming = Math.abs((fuelToWater - waterToSteam) / heat.waterCapacity) * SECONDS_PER_HOUR;
  return (
    pace < STILL.pace &&
    pace < STILL.warming * strength &&
    warming < STILL.warming &&
    Math.abs(reactivity.total) < STILL.offset * strength &&
    Math.abs(slow.iodine - neutron) < STILL.iodine &&
    slow.boron === controls.boron
  );
}

/** 向きが `way` の内訳のうち、いちばん大きいもの */
function mainRate(rates: XenonRates, way: number): { readonly part: XenonPart; readonly rate: number } {
  const [a, b] = way > 0 ? (['fromIodine', 'fromFission'] as const) : (['absorbed', 'decayed'] as const);
  const part = rates[a] >= rates[b] ? a : b;
  return { part, rate: rates[part] * SECONDS_PER_HOUR };
}
/** 区間のキセノンの動きか、小さければ、いまの速さ。どちらも小さければ、書かない */
export function xenonTopics({ slow: plant }: Plant, { slow }: Readings, digest: Digest | null): readonly Topic[] {
  if (plant === null || slow === null) return [];
  const pace = paceOf(plant.xenonWorth, slow);
  const isMoving = Math.abs(pace) >= NOTABLE_XENON;
  if (digest !== null && digest.flows !== null && digest.first.slow !== null) {
    const change = digest.last.reactivity.xenon - digest.first.reactivity.xenon;
    if (Math.abs(change) >= NOTABLE_XENON) return [{ kind: 'xenon', from: digest.first.slow.xenon, to: slow.xenon, change, flows: digest.flows, turn: isMoving && pace * change < 0 ? pace : null }];
  }
  return isMoving ? [{ kind: 'xenon-pace', pace, main: mainRate(slow.rates, -pace) }] : [];
}

/** 運転中に、キセノンの動きを、温度の動きが打ち消した区間（2B-01）。ホウ素か棒も動いていれば、当てはまらない */
export function offsetTopics({ slow, rated }: Plant, { first, last, all }: Digest): readonly Topic[] {
  if (slow === null) return [];
  const changeOf = (part: Part): number => last.reactivity[part] - first.reactivity[part];
  const isSame = (part: Part): boolean => pcm(first.reactivity[part]) === pcm(last.reactivity[part]);
  const xenon = changeOf('xenon');
  const isLevel = all.high - all.low < OFFSET.power * rated.power && [first, last].every(({ reactivity: { total } }) => Math.abs(total) < OFFSET.reactivity);
  if (!isLevel || Math.abs(xenon) < NOTABLE_XENON || !isSame('rods') || !isSame('boron')) return [];
  const causes = (['doppler', 'moderator'] as const).map((part) => ({ part, change: changeOf(part) })).filter(({ change }) => pcm(change) !== 0);
  return [{ kind: 'offset', xenon, causes, power: [all.low / rated.power, all.high / rated.power], water: [first.water, last.water] }];
}

/** 棒を全部抜いたときの反応度。`crossing` は、区間で 0 をまたいだできごと */
export const rodsOutTopic = ({ rodsOut }: Readings, crossing: Extract<PlantEvent, { kind: 'rods-out' }> | null): Topic => ({ kind: 'rods-out', reactivity: rodsOut, crossing });

/** スクラムの後に、臨界に戻った。`notable` は、目に付く核分裂の熱（W）。いまの状態だけで決まり、前の記録が無ければ、前の反応度は書かない（2RB-04） */
export function backTopics({ slow }: Plant, { dropped, power, decayPower, reactivity }: Readings, digest: Digest | null, notable: number): readonly Topic[] {
  if (slow === null || dropped === null || dropped < 1) return [];
  const fission = power - decayPower;
  const isLasting = fission >= notable && reactivity.total >= BACK;
  if (!isLasting && pcm(reactivity.total) <= 0) return [];
  const raised = PARTS.map((part) => ({ part, reactivity: reactivity[part] }))
    .filter((one) => pcm(one.reactivity) > 0)
    .sort((a, b) => b.reactivity - a.reactivity)
    .slice(0, RAISED);
  return [{ kind: 'back', isLasting, fission, from: digest === null ? null : digest.first.reactivity.total, to: reactivity.total, raised }];
}
