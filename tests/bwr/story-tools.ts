// 沸騰水型の解説のテストで使う道具（UI-05・UI-22）
import { type ChangeOf, type HistoryRecord, inspect, type SectionLength, type StateOf } from '../../src/engine';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';
import { type BwrTopic, type Digest, explain, joinDigests, type Story as AnyStory } from '../../src/explain';
import { tellStory, TEXTS } from '../../src/text';
import { createPlayer } from '../../src/ui/model/player';
import { createTeller } from '../../src/ui/model/teller';
import { causesOf, type VoidShares } from '../../src/explain/voids';
import { type BwrCounts, bwrCounts, judgeBwr, type Mark, replay, type Replayed } from './judge';

export type Story = AnyStory<'bwr'>;
type Rec = HistoryRecord<'bwr'>;

/** 止まっている画面と同じ組み合わせ */
export function stage(plant: BwrPlant, from?: StateOf<'bwr'>) {
  const player = createPlayer<'bwr'>(plant, from === undefined ? {} : { opening: { state: from } });
  player.setAnimated(false);
  const teller = createTeller<'bwr'>(player);
  const tell = (): Story => {
    while (player.isBusy) player.advance(1, () => true);
    teller.advance(0);
    return teller.story;
  };
  const seconds = (): number => player.record.state.tick / plant.ticksPerSecond;
  return {
    player,
    tell,
    seconds,
    step(length: SectionLength): Story {
      player.setLength(length);
      player.step();
      return tell();
    },
    control(change: ChangeOf<'bwr'>): Story {
      player.control(change);
      return tell();
    },
    next(): Story {
      player.nextEvent();
      return tell();
    },
    /** `goal` 秒まで、1 分・1 秒・0.1 秒ずつ進める */
    goTo(goal: number): Story {
      while (seconds() < goal - 1e-9) {
        const rest = goal - seconds();
        this.step(([60, 1, 0.1] as const).find((length) => Math.abs(seconds() / length - Math.round(seconds() / length)) < 1e-9 && length <= rest + 1e-9) ?? 0.1);
      }
      return tell();
    },
  };
}
export type Stage = ReturnType<typeof stage>;
export const kindsOf = (story: Story): string[] => story.topics.map(({ kind }) => kind);
export const topicOf = <K extends BwrTopic['kind']>(story: Story, kind: K): Extract<BwrTopic, { kind: K }> => {
  const found = story.topics.find((topic): topic is Extract<BwrTopic, { kind: K }> => topic.kind === kind);
  if (found === undefined) throw new Error(`${kind} がありません（${kindsOf(story).join()}）`);
  return found;
};
/** 段落の文 */
export const linesOf = (story: Story, language: 'ja' | 'en' = 'ja'): readonly string[] => tellStory(story, TEXTS[language]).topics;

/** 解説を、すべての刻みの値と比べながら進める */
export function follower({ player, tell }: Stage, sums: readonly BwrCounts[] = [bwrCounts()]) {
  const { plant } = player;
  const marked = plant.ticksPerSecond / 10;
  /** 「落ち着いている」の条件が、いつから続いているか。始まりは釣り合っているので、ずっと前から */
  let since: number | null = player.record.cause.kind === 'initial' ? -Infinity : null;
  /** 落ち着いていると書いた時刻と、そのときの熱出力（定格の %）。60 秒後まで見る */
  let calms: { readonly tick: number; readonly power: number }[] = [];
  const powerOf = (state: StateOf<'bwr'>): number => (inspect<'bwr'>(plant, state).power / plant.rated.power) * 100;
  /** 解説が使う内訳の合計は、泡の割合の差と、0.001 ポイントまで合う（UI-22） */
  const add = ({ first, last, voids }: Digest<'bwr'>, sum: BwrCounts): void => {
    const total = Object.values(causesOf(voids as VoidShares)).reduce((all, share) => all + share);
    sum.total = Math.max(sum.total, Math.abs(total - (last.void - first.void)) * 100);
    if (sum.total >= 0.001) throw new Error(`内訳の合計が、泡の割合の差と ${sum.total} ポイント違う（${last.tick} 刻み）`);
  };
  const see = ({ tick, isQuiet }: Mark): void => void (since = isQuiet ? (since ?? tick) : null);
  return {
    /** 操作の記録を足した後に呼ぶ */
    operate(): void {
      since = null;
      calms = [];
    },
    /** いまの記録の区間を調べる。`length` は、その区間の長さ。計算し直した値を返す */
    check(length: SectionLength): Replayed {
      const { record } = player;
      const before = player.recordAt(record.position - 1);
      const part = replay(plant, before, record, length === 0.1 ? 1 : marked);
      if (record.events.some(({ kind }) => kind === 'scheduled')) this.operate();
      part.marks.forEach(see);
      const [sum] = sums as [BwrCounts];
      add(player.digestOf(record) as Digest<'bwr'>, sum);
      const isCalm = judgeBwr(plant, before, [record], tell(), [part], since, sum);
      for (const { glance } of part.moments) {
        if (glance.tick % marked !== 0 || calms.length === 0) continue;
        calms = calms.filter(({ tick }) => glance.tick - tick <= 60 * plant.ticksPerSecond);
        for (const { power } of calms) sum.drift = Math.max(sum.drift, Math.abs((glance.power / plant.rated.power) * 100 - power));
      }
      if (sum.drift >= 0.05) throw new Error(`落ち着いていると書いた後に、熱出力が ${sum.drift}% 動いた（${record.state.tick} 刻み）`);
      if (isCalm && record.state.tick - (calms.at(-1)?.tick ?? -Infinity) >= plant.ticksPerSecond) calms.push({ tick: record.state.tick, power: powerOf(record.state) });
      return part;
    },
    /** `from` の次からいまの記録までを、まとめて書いて調べる。`Run` の間と同じ（`joinDigests`） */
    checkJoined(from: number, parts: readonly Replayed[], sum: BwrCounts): void {
      const records = Array.from({ length: player.record.position - from }, (_, i) => player.recordAt(from + 1 + i)) as [Rec, ...Rec[]];
      const before = player.recordAt(from);
      const digest = records.map((record) => player.digestOf(record) as Digest<'bwr'>).reduce((all, one) => joinDigests<'bwr'>(all, one));
      add(digest, sum);
      judgeBwr(plant, before, records, explain<'bwr'>({ plant, before, records, digest }), parts, since, sum);
    },
  };
}

/**
 * `lengths` の初めの長さの区間で `end` 秒か範囲の端まで進めて、どの区間も調べる。残りの長さの分は、その間の記録をまとめて書いて調べる。計算が 1 回で済む。
 * まとめる区切りは、その長さの目盛り、大きなできごと、予定の操作（1 件の区間と同じ）
 */
export function walk(plant: BwrPlant, lengths: readonly [SectionLength, ...number[]], end: number): readonly BwrCounts[] {
  const at = stage(plant);
  const { player } = at;
  const sums = lengths.map(() => bwrCounts());
  const follow = follower(at, sums);
  const groups = lengths.slice(1).map((length, i) => ({ length, sum: sums[i + 1] as BwrCounts, from: player.record.position, parts: [] as Replayed[] }));
  while (at.seconds() < end && inspect<'bwr'>(plant, player.record.state).end === null) {
    at.step(lengths[0]);
    const part = follow.check(lengths[0]);
    const { state, events } = player.record;
    const isCut = events.some(({ kind }) => ['scram', 'relief-open', 'range-end'].includes(kind)) || plant.schedule[state.applied]?.tick === state.tick;
    for (const group of groups) {
      group.parts.push(part);
      if (!isCut && Math.abs(at.seconds() / group.length - Math.round(at.seconds() / group.length)) > 1e-9) continue;
      follow.checkJoined(group.from, group.parts, group.sum);
      group.from = player.record.position;
      group.parts = [];
    }
  }
  return sums;
}
