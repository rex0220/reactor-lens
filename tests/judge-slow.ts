import { type Glance, type HistoryRecord, inspect, type Plant, type PlantEvent, type State } from '../src/engine/pwr-only';
import type { Topic } from '../src/explain';
import type { Story } from './pwr';

// キセノンとホウ素の話題と、書く順を、すべての刻みの値と別に比べる（UI-15。設計書 6.9）。
// 製品の src/explain/slow.ts を使わずに、同じ決まりを、反応度は pcm で、別の式で書く。

const { format } = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false });
const digit = (value: number): number => Number(format(value));
const near = (a: number, b: number, gap: number): boolean => Math.abs(a - b) <= gap;
const FLOW = 5e-6;

export interface SlowCounts {
  readonly topics: Partial<Record<Topic['kind'], number>>;
  /** キセノンの動きが、区間といまで逆 */
  turns: number;
  /** 谷に入る・出る区間のうち、キセノンの反応度の動きが 1 pcm より小さいもの */
  quietCrossings: number;
  /** 臨界に戻ったうち、反応度が正になっただけのもの */
  faint: number;
  /** 打ち消し合いのうち、熱出力を幅で書いたもの、向きを分けて書いたもの、片方の係数だけのもの */
  readonly offsets: { band: number; split: number; single: number };
  /** 「落ち着いている」と書いた時刻から、10 分後までの水の動き（1 時間に換算した ℃）。測った数、操作で打ち切った数、終わりまでに測れなかった数、いちばん大きい値、初めて書いた時刻（秒） */
  readonly water: { measured: number; dropped: number; open: number; largest: number; since: number | null };
}
export const slowCounts = (): SlowCounts => ({ topics: {}, turns: 0, quietCrossings: 0, faint: 0, offsets: { band: 0, split: 0, single: 0 }, water: { measured: 0, dropped: 0, open: 0, largest: 0, since: null } });

/** キセノンの反応度の、いまの速さ（pcm/時）。増える分は、ヨウ素の量と出力の重み付きの和、減る分は、量に比例する */
export function rateOf(plant: Plant, { slow: amounts, neutron }: Pick<State, 'slow' | 'neutron'>): number {
  const { xenonDecay: decay, burnup, iodineShare: share, xenonWorth } = plant.slow!;
  const { iodine, xenon } = amounts!;
  return -((decay + burnup) * (share * iodine + (1 - share) * neutron) - (decay + burnup * neutron) * xenon) * xenonWorth * 1e5 * 3600;
}
/** 「落ち着いている」に足す 6 つの条件のうち、満たさないもの（6.9、P38） */
function unstill(plant: Plant, state: State): readonly string[] {
  const { fuelToWater, waterToSteam, reactivity } = inspect(plant, state);
  const strength = -(plant.reactivity.doppler + plant.reactivity.moderator) * 1e5; // pcm/K
  const rate = Math.abs(rateOf(plant, state));
  const rules = {
    'キセノンの速さ': rate < 1,
    '速さが動かす温度': rate / strength < 0.05,
    '水の温度の速さ': Math.abs(((fuelToWater - waterToSteam) * 3600) / plant.heat.waterCapacity) < 0.05,
    '残りの反応度': Math.abs(reactivity.total * 1e5) / strength < 0.005,
    'ヨウ素': Math.abs(state.slow!.iodine - state.neutron) < 0.005,
    'ホウ素': state.slow!.boron === state.controls.boron,
  };
  return Object.entries(rules).flatMap(([name, isMet]) => (isMet ? [] : [name]));
}

/** 「落ち着いている」と書いた時刻をすべて覚え、10 分後の水の温度と比べる。操作が入れば、測らない（2RB-02） */
export function waterWatch({ ticksPerSecond }: Plant, { water: sum }: SlowCounts): (states: readonly State[], state: State, isCalm: boolean, isOperated: boolean) => void {
  let waits: State[] = [];
  return (states, state, isCalm, isOperated) => {
    if (isOperated) [sum.dropped, waits] = [sum.dropped + waits.length, []];
    let head = 0;
    for (const { tick, water } of states) {
      for (; head < waits.length && tick >= waits[head]!.tick + 600 * ticksPerSecond; head += 1) {
        const moved = Math.abs(water - waits[head]!.water) * 6;
        if (moved >= 0.1) throw new Error(`落ち着いていると書いた後に、水が 1 時間に ${moved} ℃ の速さで動いた（${waits[head]!.tick}）`);
        sum.measured += 1;
        sum.largest = Math.max(sum.largest, moved);
      }
    }
    waits = waits.slice(head);
    if (isCalm) {
      waits.push(state);
      if (state.tick > 60 * ticksPerSecond) sum.since ??= state.tick / ticksPerSecond;
    }
    sum.open = waits.length;
  };
}

/** judge.ts で、記録と、すべての刻みの値から求めたこと */
interface Found {
  /** 先に書く話題 */
  readonly urgent: readonly Topic['kind'][];
  /** 運転中に、熱出力が動かず、直近 10 秒の反応度と熱の出入りも、ほとんど無い */
  readonly isSettled: boolean;
  /** 熱出力の段落の数 */
  readonly powers: 1 | 2;
}
/** 自動の調整の原子炉で、順を決めるのに使うこと（judge-auto.ts） */
export interface SlowRows {
  readonly isCalm: boolean;
  readonly xenon: readonly Topic['kind'][];
  readonly isOffset: boolean;
  /** スクラムの後の話題 */
  readonly stopped: readonly Topic['kind'][];
}
/** 区間の解説の、キセノンとホウ素にかかわる所を調べる。自動の調整の原子炉の、話題の順は、judge-auto.ts で調べる */
export function judgeSlow(plant: Plant, records: readonly HistoryRecord[], { topics }: Story, glances: readonly Glance[], { urgent, isSettled, powers }: Found, claim: (isTrue: boolean, what: string) => void, sum: SlowCounts): SlowRows {
  const { state } = records.at(-1) as HistoryRecord;
  const now = inspect(plant, state);
  const [first, last] = [glances[0] as Glance, glances.at(-1) as Glance];
  const change = (part: 'rods' | 'doppler' | 'moderator' | 'xenon' | 'boron'): number => (last.reactivity[part] - first.reactivity[part]) * 1e5;
  const isSame = (part: 'rods' | 'boron'): boolean => digit(first.reactivity[part] * 1e5) === digit(last.reactivity[part] * 1e5);
  const [xenon, rate] = [change('xenon'), rateOf(plant, state)];
  const total = now.reactivity.total * 1e5;
  const fission = plant.rated.power * plant.kinetics.promptShare * state.neutron;
  const shares = glances.map(({ power }) => (power / plant.rated.power) * 100);
  const [low, high] = [shares.reduce((a, b) => Math.min(a, b)), shares.reduce((a, b) => Math.max(a, b))];

  // どの行に当てはまるか
  const hasXenon = Math.abs(xenon) >= 1;
  const xenonKinds: Topic['kind'][] = hasXenon ? ['xenon'] : Math.abs(rate) >= 1 ? ['xenon-pace'] : [];
  const isDropped = state.scram !== null && (state.tick - state.scram.tick) / plant.ticksPerSecond >= 2.3;
  const isBack = isDropped && (digit(total) > 0 || (fission >= 0.001 * plant.rated.power && total >= -10));
  const isOffset = state.scram === null && high - low < 0.2 && hasXenon && [first, last].every(({ reactivity }) => Math.abs(reactivity.total * 1e5) < 0.1) && isSame('rods') && isSame('boron');
  // 棒を全部抜いたとき。棒の分だけを、始めの位置から全部抜いた値に替える
  const out = now.rodsOut - (now.reactivity.total - now.reactivity.rods);
  const signs = glances.map(({ reactivity }) => reactivity.total - reactivity.rods + out >= 0);
  const crossings = records.flatMap(({ events }) => events.filter((event): event is Extract<PlantEvent, { kind: 'rods-out' }> => event.kind === 'rods-out'));
  const turns = signs.flatMap((sign, i) => (i > 0 && sign !== signs[i - 1] && glances[i]!.tick > (state.scram?.tick ?? Infinity) + 1 ? [sign] : []));
  if (state.scram !== null && crossings.every(({ tick }) => tick > state.scram!.tick + 1)) claim(crossings.map(({ isEnough }) => isEnough).join() === turns.join(), `全部抜いたときの、0 のまたぎ方（${crossings.length} と ${turns.length}）`);

  // 書く順（6.9 の表）
  const stores = [now.power - now.fuelToWater, now.fuelToWater - now.waterToSteam, now.waterToSteam - now.turbine - now.dump];
  const unsettled: Topic['kind'][] = stores.some((heat) => Math.abs(heat) >= 0.5e6) ? ['unsettled'] : [];
  const isMoved = ([[plant.start.power * 100, (now.power / plant.rated.power) * 100], [plant.start.fuel - 273.15, now.fuel - 273.15], [plant.start.water - 273.15, now.water - 273.15]] as const).some(([a, b]) => digit(a) !== digit(b));
  const since: Topic['kind'][] = isMoved ? ['since'] : [];
  const power: Topic['kind'][] = powers === 2 ? ['power', 'power'] : ['power'];
  const isCalm = isSettled && unstill(plant, state).length === 0;
  const stopped = (): Topic['kind'][] => {
    if (isBack) return ['back', ...power, ...xenonKinds];
    if (crossings.length > 0) return ['rods-out', ...xenonKinds, 'heat'];
    return hasXenon ? ['xenon', 'rods-out', 'heat'] : ['heat', 'cooling', ...xenonKinds];
  };
  const usual = (): Topic['kind'][] => {
    if (state.scram !== null) return stopped();
    if (isOffset) return ['offset', 'xenon', ...since];
    return isCalm ? ['calm', ...since, ...xenonKinds] : [...power, ...unsettled, ...xenonKinds];
  };
  const kinds = topics.map(({ kind }) => kind);
  const wanted = [...urgent, ...usual()].slice(0, 3);
  if (plant.rodControl === null) claim(kinds.join() === wanted.join(), `話題の順（${wanted.join()} のはず。落ち着いた条件のうち、まだのもの: ${[...(isSettled ? [] : ['10 秒']), ...unstill(plant, state)].join()}）`);
  for (const kind of kinds) sum.topics[kind] = (sum.topics[kind] ?? 0) + 1;

  for (const topic of topics) {
    if (topic.kind === 'xenon') {
      const { from, to, flows, turn } = topic;
      claim(from === first.slow!.xenon && to === state.slow!.xenon && near(topic.change * 1e5, xenon, 1e-6), 'キセノンの前と後');
      // すべての刻みの値から求めた和と比べる。製品は、0.1 秒ごとに足す
      const { xenonDecay: decay, burnup, iodineShare: share } = plant.slow!;
      const mean = (read: (glance: Glance) => number): number => glances.reduce((all, glance, i) => all + (i === 0 ? 0 : ((read(glance) + read(glances[i - 1]!)) / 2) * (glance.tick - glances[i - 1]!.tick)), 0) / plant.ticksPerSecond;
      const wantedFlows = {
        fromIodine: (decay + burnup) * share * mean(({ slow }) => slow!.iodine),
        fromFission: (decay + burnup) * (1 - share) * mean(({ neutron }) => neutron),
        absorbed: burnup * mean(({ neutron, slow }) => neutron * slow!.xenon),
        decayed: decay * mean(({ slow }) => slow!.xenon),
      };
      // 許す差は、いちばん細かく書く桁（0.0001）の 20 分の 1。0.1 秒の刻みでは、キセノンの式そのものの誤差も入る
      for (const [name, value] of Object.entries(wantedFlows)) claim(near(flows[name as keyof typeof flows], value, FLOW), `内訳 ${name}（${flows[name as keyof typeof flows]} と ${value}）`);
      claim(near(flows.fromIodine + flows.fromFission - flows.absorbed - flows.decayed, to - from, FLOW), '内訳の和が、量の差と違う');
      claim((turn !== null) === (Math.abs(rate) >= 1 && rate * xenon < 0) && (turn === null || near(turn * 1e5, rate, 1e-6)), 'いまの向き');
      if (turn !== null) sum.turns += 1;
    }
    if (topic.kind === 'xenon-pace') {
      const { pace, main } = topic;
      claim(near(pace * 1e5, rate, 1e-6), 'キセノンの、いまの速さ');
      const rates = now.slow!.rates;
      // 反応度を減らしているなら、量は増えている
      const side = rate < 0 ? (['fromIodine', 'fromFission'] as const) : (['absorbed', 'decayed'] as const);
      claim(side.some((part) => part === main.part) && side.every((part) => rates[part] <= rates[main.part]) && near(main.rate, rates[main.part] * 3600, 1e-12), 'いちばん大きい内訳');
    }
    if (topic.kind === 'offset') {
      const { causes, power: band, water } = topic;
      const heats = { doppler: change('doppler'), moderator: change('moderator') };
      claim(near(topic.xenon * 1e5, xenon, 1e-6) && causes.every((cause) => near(cause.change * 1e5, heats[cause.part], 1e-6)), '打ち消し合いの値');
      claim((['doppler', 'moderator'] as const).every((part) => causes.some((cause) => cause.part === part) === (digit(heats[part]) !== 0)), '動いた係数だけを書く');
      // 書く 2 つの数の差が、0.2 pcm まで。動いた向きが、温度と合う
      claim(near(digit(xenon), -digit(causes.reduce((all, { change: each }) => all + each * 1e5, 0)), 0.2 + 1e-9), '打ち消し合いの残り');
      for (const cause of causes) claim(Math.sign(cause.change) === Math.sign(cause.part === 'doppler' ? first.fuel - last.fuel : first.water - last.water), '冷えたか、温まったか');
      claim(near(band[0] * 100, low, 1e-9) && near(band[1] * 100, high, 1e-9) && water[0] === first.water && water[1] === state.water, '熱出力の幅と、水の温度');
      if (digit(low) !== digit(high)) sum.offsets.band += 1;
      if (causes.length === 1) sum.offsets.single += 1;
      if (causes.length === 2 && causes[0]!.change * causes[1]!.change < 0) sum.offsets.split += 1;
    }
    if (topic.kind === 'rods-out') {
      claim(near(topic.reactivity, last.reactivity.total - last.reactivity.rods + out, 1e-12), '棒を全部抜いたときの値');
      claim(topic.crossing === (crossings.at(-1) ?? null), '0 をまたいだ時刻');
      claim(topic.crossing === null || topic.crossing.isEnough === topic.reactivity >= 0, 'またいだ向きと、いまの値');
      if (topic.crossing !== null && !hasXenon) sum.quietCrossings += 1;
    }
    if (topic.kind === 'back') {
      claim(near(topic.fission, fission, 1) && topic.isLasting === (fission >= 0.001 * plant.rated.power && total >= -10), '続いている核分裂');
      claim(topic.from === first.reactivity.total && topic.to === last.reactivity.total, '反応度の前と後');
      const raised = Object.entries(now.reactivity).filter(([part, value]) => part !== 'total' && digit(value * 1e5) > 0).sort(([, a], [, b]) => b - a).slice(0, 2);
      claim(JSON.stringify(topic.raised.map(({ part, reactivity }) => [part, reactivity])) === JSON.stringify(raised), '反応度を増やした内訳');
      if (!topic.isLasting) sum.faint += 1;
    }
  }
  return { isCalm, xenon: xenonKinds, isOffset, stopped: stopped() };
}
/** 止まった後の、熱出力の動きのわけ。核分裂の分が、崩壊熱の分より大きいときだけ、反応度で説明できる */
export const isLedByFission = (plant: Plant, from: Glance, to: Glance): boolean => {
  const fissionOf = ({ neutron }: Glance): number => plant.kinetics.promptShare * neutron * plant.rated.power;
  const [fission, decay] = [fissionOf(to) - fissionOf(from), to.power - fissionOf(to) - (from.power - fissionOf(from))];
  return Math.abs(fission) >= Math.abs(decay) && Math.sign(fission) === Math.sign(to.power - from.power);
};
