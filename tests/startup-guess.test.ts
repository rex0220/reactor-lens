// 臨界の棒の位置の見込み（UI-27、AD-54。設計書 8.9、付録 G.3）。どの 2 点を使うか、立たないときのわけ。値の全部は startup-stories.test.ts で比べる
import { describe, expect, it } from 'vitest';
import type { Change, SectionLength } from '../src/engine/pwr-only';
import { tellStory, TEXTS } from '../src/text';
import { createPlayer } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import { plantOf, put, startupJson } from './helpers';
import type { Story } from './pwr';
import { kindsOf, settle, stage, topicOf } from './story-tools';

const plant = plantOf(startupJson());
/** 操作のたびに `seconds` 秒進めて、終わりの解説を返す */
function after(...moves: readonly (readonly [change: Change, seconds: number])[]) {
  const at = stage(plant);
  let story: Story = at.tell();
  let now = 0;
  for (const [change, seconds] of moves) {
    at.control(change);
    now += seconds;
    story = at.goTo(now);
  }
  return { at, story };
}
/** 使った 2 点の棒の位置と、見込み（%）。倍率は 3 桁 */
const guessed = (story: Story): unknown => {
  const { points, rod, isWarmed } = topicOf(story, 'guess');
  return { points: points.map((point) => [point.rod, Number(point.goal.toPrecision(3))]), rod: Number((rod * 100).toFixed(1)), isWarmed };
};
const why = (story: Story): string => topicOf(story, 'no-guess').why;

describe('臨界の見込み（UI-27）', () => {
  it('始めの点を使う。動かした後は、前に落ち着いた点。臨界の 42.6% に近づく（付録 G.3）', () => {
    const { at, story } = after([{ rod: 0.6 }, 300]);
    expect(guessed(story)).toEqual({ points: [[1, 1], [0.6, 1.9]], rod: 15.8, isWarmed: false });
    at.control({ rod: 0.54 });
    // 動いている間と、落ち着くまでは、書かない
    expect([at.step(1), at.goTo(320)].map(kindsOf)).toEqual([['neutrons'], ['neutrons']]);
    expect(guessed(at.goTo(600))).toEqual({ points: [[0.6, 1.9], [0.54, 2.87]], rod: 42.2, isWarmed: false });
    at.control({ rod: 0.5 });
    expect(guessed(at.goTo(900))).toEqual({ points: [[0.54, 2.87], [0.5, 4.44]], rod: 42.7, isWarmed: false });
  });

  it('近い 2 点（54% → 55.5%）でも、いまの倍率ではなく、釣り合う量を使うので、外れない（4RA-03。いまの倍率なら 40.1%）', () => {
    const { story } = after([{ rod: 0.54 }, 300], [{ rod: 0.555 }, 300]);
    expect(topicOf(story, 'neutrons').multiples.to).not.toBe(topicOf(story, 'guess').points[1].goal);
    expect(guessed(story)).toEqual({ points: [[0.54, 2.87], [0.555, 2.54]], rod: 42.5, isWarmed: false });
  });

  it('0% より小さければ、全部抜いても届かない、と書く', () => {
    const { story } = after([{ rod: 0.78 }, 300]);
    expect(topicOf(story, 'guess').rod).toBeLessThan(0);
    expect(tellStory(story, TEXTS.ja).topics.at(-1)).toContain('棒を全部抜いても届かない');
  });

  it('1.1 倍に足りない点は使わない。始めと比べても足りなければ、立たない', () => {
    const { at, story } = after([{ rod: 0.8 }, 300]);
    expect(why(story)).toBe('little');
    // 80% と 77% は近すぎるので、始めの点を使う
    at.control({ rod: 0.77 });
    expect(guessed(at.goTo(600))).toMatchObject({ points: [[1, 1], [0.77, expect.anything()]] });
  });

  it('水が冷えると、始めの点は使えない。その温度のまま、もう 1 点を作れば立つ', () => {
    const { at, story } = after([{ rod: 0.5 }, 600], [{ load: 0.01 }, 400], [{ load: 0 }, 600]);
    expect(why(story)).toBe('warmth');
    // 50.5% は 1.07 倍しか違わないので、まだ立たない
    at.control({ rod: 0.505 });
    expect(why(at.goTo(2200))).toBe('warmth');
    at.control({ rod: 0.52 });
    const told = at.goTo(2800);
    expect(guessed(told)).toMatchObject({ points: [[0.505, expect.anything()], [0.52, expect.anything()]], isWarmed: true });
    expect(tellStory(told, TEXTS.ja).topics.at(-1)).toContain('いまの水の温度で臨界になる棒の位置');
  });

  it('棒 100% のまま冷えたときの、立たないわけは、水の温度', () => {
    const { story } = after([{ load: 0.01 }, 200], [{ load: 0 }, 1200]);
    expect([topicOf(story, 'neutrons').heading.kind, why(story)]).toEqual(['settled', 'warmth']);
  });
});

const texts = (story: Story): readonly string[] => tellStory(story, TEXTS.ja).topics;
describe('前の記録が分からないとき', () => {
  /** `length` の区間を続けて進めて、残す記録を `limit` 件にする */
  const kept = (limit: number, moves: readonly (readonly [rod: number, sections: number])[], length: SectionLength) => {
    const player = createPlayer(plant, { limit });
    player.setAnimated(false);
    const teller = createTeller(player);
    const step = (): void => {
      player.step();
      settle(player);
      teller.advance(0);
    };
    player.setLength(length);
    for (const [rod, sections] of moves) {
      player.control({ rod });
      for (let i = 0; i < sections; i += 1) step();
    }
    return { player, teller, step };
  };

  it('落ち着いた点の記録が捨てられていれば、始めの点を使う', () => {
    const moves = [[0.54, 6], [0.5, 10]] as const;
    expect([100, 5].map((limit) => guessed(kept(limit, moves, 60).teller.story))).toEqual([
      { points: [[0.54, 2.87], [0.5, 4.44]], rod: 42.7, isWarmed: false },
      { points: [[1, 1], [0.5, 4.44]], rod: 35.5, isWarmed: false },
    ]);
  });

  it('残っている、いちばん古い記録と、共有 URL で開いた状態は、いまの値だけを書く。見込みは、始めの点から', () => {
    const { player, teller } = kept(5, [[0.5, 12]], 60);
    player.seek(player.oldest);
    settle(player);
    teller.advance(0);
    const oldest = texts(teller.story);
    const opened = texts(stage(plant, player.recordAt(player.oldest).state).tell());
    expect(oldest).toEqual(opened);
    expect(oldest).toMatchInlineSnapshot(`
      [
        "中性子は、始めの 4.44 倍です。ほぼ落ち着いています。源と釣り合う 4.44 倍との差は、1% より小さい値です。",
        "源と釣り合う量は、棒 100% で 1.00 倍、50% で 4.44 倍です。この 2 点から、臨界になる棒の位置は、35.5% という見込みになります。棒の効き目は、位置によって違います。臨界から遠いほど、見込みは外れやすくなります。",
      ]
    `);
  });

  it('臨界を越えた後と、熱が出た後に開いたとき', () => {
    const at = (seconds: number): readonly string[] => texts(stage(plant, after([{ rod: 0.42 }, seconds]).at.player.record.state).tell());
    expect([at(600), at(1800)]).toMatchInlineSnapshot(`
      [
        [
          "中性子は、始めの 1,700 倍です。いまの増え方で、10 倍まで 5 分 44 秒です。",
        ],
        [
          "熱出力は 0.21%、反応度は +35.0 pcm です。",
          "始めとの温度の差は、燃料が +1.1 ℃、水が +0.4 ℃ です。反応度は、制御棒 +45.2、ドップラー −2.7、減速材 −7.5 で、合わせて +35.0 pcm です。",
        ],
      ]
    `);
  });
});

describe('熱が出始めた区間と、落ち着いた後（UI-27）', () => {
  it('10 倍に足りないまま熱が出始めた 1 秒の区間では、平均ではなく、いまの増え方を書く。長い区間でも、増え方の話題は出る', () => {
    const crossing = plantOf(startupJson(put('schedule', [{ at: 10, set: { rod: 42 } }])));
    /** 熱が出始めた区間の解説 */
    const started = (length: SectionLength): Story => {
      const at = stage(crossing);
      for (let count = 0; count < 5000; count += 1) {
        const before = at.player.record.state.neutron;
        const story = at.step(length);
        if (before < 1e-4 && at.player.record.state.neutron >= 1e-4) return story;
      }
      throw new Error('熱が出ない');
    };
    // 熱が出始めるのは 1,275 秒。1 分の区間では 10 倍にならず、10 分の区間（20 分から）では、その前の 75 秒しか入らない
    const all = ([1, 60, 600, 3600] as const).map((length) => topicOf(started(length), 'growth'));
    expect(all.map(({ average }) => average && Math.round(average.seconds))).toEqual([null, null, null, 1156]);
    expect(all.map(({ pace }) => pace)).toEqual([expect.any(Number), expect.any(Number), expect.anything(), expect.anything()]);
    // 10 倍の、すぐ下とすぐ上。1,000 秒からと、900 秒から、1 時間まで
    const from = (start: number): number | null => {
      const { at } = after([{ rod: 0.42 }, start]);
      return topicOf(at.step(3600), 'growth').average?.times ?? null;
    };
    expect([from(1000), from(900)]).toEqual([null, expect.closeTo(11, 0)]);
  });

  it('落ち着いた後の釣り合いは、使っていない行き先を書かない。負荷 0・1・2・5%（P86）', () => {
    const balance = (load: number): string => {
      const { story } = after([{ rod: 0.41 }, 1500], [{ load }, 1500]);
      expect(kindsOf(story)).toEqual(['calm', 'warmth']);
      return /出る熱の.*?釣り合っています。/.exec(texts(story)[0]!)![0];
    };
    expect([0, 0.01, 0.02, 0.05].map(balance)).toMatchInlineSnapshot(`
      [
        "出る熱の 191 MW と、2 次系の弁が逃がす熱の 191 MW が、釣り合っています。",
        "出る熱の 194 MW と、出ていく熱（タービン 30.0 MW、2 次系の弁 164 MW）が、釣り合っています。",
        "出る熱の 197 MW と、出ていく熱（タービン 60.0 MW、2 次系の弁 137 MW）が、釣り合っています。",
        "出る熱の 206 MW と、出ていく熱（タービン 150 MW、2 次系の弁 55.7 MW）が、釣り合っています。",
      ]
    `);
  });
});
