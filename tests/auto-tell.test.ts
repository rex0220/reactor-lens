// 制御棒の自動の調整の解説の文（UI-05・UI-31、GEN-04。設計書 9.9）。話題をじかに渡して、入れる・抜く、熱い・冷たい、多い・少ないの言い回しを、2 つの言語で固定する
import { describe, expect, it } from 'vitest';
import type { Addition, RodEnd, RodReactivity, RodRoute, RodTopic, Topic } from '../src/explain';
import { tellStory, TEXTS } from '../src/text';
import { placesOf, watched } from './dictionary';
import { autoJson, plantOf } from './helpers';
import { readable } from './judge';
import type { Story } from './pwr';

const plant = plantOf(autoJson());
/** 使った文の場所と、それを覚える辞書 */
const SEEN = { ja: new Set<string>(), en: new Set<string>() };
const SPIES = (['ja', 'en'] as const).map((language) => ({ ...TEXTS[language], rodStory: watched(TEXTS[language].rodStory, SEEN[language]) }));
/** 話題 1 つの、日本語と英語の文 */
function written(topic: Topic, additions: readonly Addition[] = []): readonly [ja: string, en: string] {
  const story: Story = { plant, headline: { kind: 'section', from: 0, to: 200, major: null }, topics: [topic], additions, others: [], omitted: 0 };
  readable(story);
  return SPIES.map((text) => tellStory(story, text).topics[0]!) as [string, string];
}
type Moved = Extract<RodTopic, { kind: 'rods-moved' }>;
type Limits = Extract<RodTopic, { kind: 'rods-limit' }>;
const PCM = 1e-5;
const second = (seconds: number): number => seconds * plant.ticksPerSecond;
const kelvin = (degrees: number): number => degrees + 273.15;
const WARMTH = { cause: 'warmth', at: { tick: second(14.1), error: 1.6, mismatch: 0.02, usual: 0.03 } } as const;
const COLD = { cause: 'warmth', at: { tick: second(272.5), error: -0.9, mismatch: 0.02, usual: 0.03 } } as const;
const MORE = { cause: 'mismatch', at: { tick: second(11), error: 0.3, mismatch: 0.0804, usual: 0.0016 } } as const;
const LESS = { cause: 'mismatch', at: { tick: second(22), error: 2.7, mismatch: 0.01, usual: 0.0645 } } as const;
const base: Moved = { kind: 'rods-moved', route: { kind: 'moved', side: 'in', from: 0.2, to: 0.236, turns: 0, range: null }, why: { side: 'in', causes: [] }, goal: null, limit: null, end: { kind: 'scrammed' }, reactivity: null };
/** 棒の動きの文のうち、渡した所だけ */
const only = (part: Partial<Moved>): readonly string[] => written({ ...base, ...part }).map((line, i) => (part.route === undefined ? line.slice(written(base)[i]!.length).trim() : line));

it('始まりの記録', () => {
  expect([written({ kind: 'rods-auto', goal: kelvin(308) }), written({ kind: 'rods-auto', goal: null })]).toMatchInlineSnapshot(`
    [
      [
        "制御棒の自動の調整が入っています。水の温度の目標は、いまの負荷では 308.0 ℃ です。水の温度と目標の差に、核分裂の出力と負荷の食い違いの分を足した大きさが、0.83 ℃ に届くと、制御棒を動かします。",
        "Automatic rod control is on. The target for the water temperature is 308.0 ℃ at the present load. The rods move when the water temperature minus the target, plus a part for the mismatch between fission power and load, reaches 0.83 ℃ in size.",
      ],
      [
        "制御棒の自動の調整は、切ってあります。制御棒は、手で動かします。",
        "Automatic rod control is off. You move the rods by hand.",
      ],
    ]
  `);
});

describe('棒の動き', () => {
  it('位置の書き方', () => {
    const at = (route: RodRoute): readonly string[] => only({ route });
    expect([
      at({ kind: 'moved', side: 'in', from: 0.2, to: 0.236, turns: 0, range: null }),
      at({ kind: 'moved', side: 'out', from: 0.18, to: 0, turns: 0, range: null }),
      at({ kind: 'moved', side: 'in', from: 0.202, to: 0.199, turns: 6, range: [0.198, 0.203] }),
      at({ kind: 'moved', side: 'in', from: 0.6, to: 0.654, turns: 1, range: null }),
      at({ kind: 'turned', side: 'in', from: 0.2, turn: 0.245, to: 0.242 }),
      at({ kind: 'turned', side: 'out', from: 0.2, turn: 0.15, to: 0.3 }),
      at({ kind: 'slight', side: 'in', rod: 0.2358 }),
      at({ kind: 'slight', side: 'out', rod: 0.2358 }),
      at({ kind: 'returned', rod: 0.2, turns: 2, range: [0.198, 0.203] }),
      at({ kind: 'returned', rod: 0.2, turns: 1, range: null }),
      at({ kind: 'amounts', in: 0.022, out: 0, turns: 0 }),
      at({ kind: 'amounts', in: 0.022, out: 0.0312, turns: 3 }),
      at({ kind: 'amounts', in: 0, out: 0.0001, turns: 0 }),
    ]).toMatchInlineSnapshot(`
      [
        [
          "自動の調整が、制御棒を 20.0% から 23.6% まで入れました。",
          "Automatic control moved the rods in from 20.0% to 23.6%.",
        ],
        [
          "自動の調整が、制御棒を 18.0% から 0.0% まで抜きました。",
          "Automatic control moved the rods out from 18.0% to 0.0%.",
        ],
        [
          "自動の調整が、制御棒を 20.2% から 19.9% に動かしました。途中で、向きを 6 回変えています。この間、19.8% から 20.3% の間を動いています。",
          "Automatic control moved the rods from 20.2% to 19.9%, and changed direction 6 times on the way. They moved between 19.8% and 20.3%.",
        ],
        [
          "自動の調整が、制御棒を 60.0% から 65.4% に動かしました。途中で、向きを 1 回変えています。",
          "Automatic control moved the rods from 60.0% to 65.4%, and changed direction 1 time on the way.",
        ],
        [
          "自動の調整が、制御棒を 20.0% から 24.5% まで入れた後、24.2% まで抜きました。",
          "Automatic control moved the rods in from 20.0% to 24.5%, and then back out to 24.2%.",
        ],
        [
          "自動の調整が、制御棒を 20.0% から 15.0% まで抜いた後、30.0% まで入れました。",
          "Automatic control moved the rods out from 20.0% to 15.0%, and then back in to 30.0%.",
        ],
        [
          "自動の調整が、制御棒をわずかに入れました（23.6%）。",
          "Automatic control moved the rods in very slightly (23.6%).",
        ],
        [
          "自動の調整が、制御棒をわずかに抜きました（23.6%）。",
          "Automatic control moved the rods out very slightly (23.6%).",
        ],
        [
          "自動の調整は、向きを 2 回変えて、制御棒を同じ位置（20.0%）に戻しました。この間、19.8% から 20.3% の間を動いています。",
          "Automatic control changed direction 2 times and brought the rods back to the same position (20.0%). They moved between 19.8% and 20.3%.",
        ],
        [
          "自動の調整は、向きを 1 回変えて、制御棒を同じ位置（20.0%）に戻しました。",
          "Automatic control changed direction 1 time and brought the rods back to the same position (20.0%).",
        ],
        [
          "自動の調整は、制御棒を 2.2 ポイント入れました。",
          "Automatic control moved the rods in by 2.2 points.",
        ],
        [
          "自動の調整は、制御棒を 2.2 ポイント入れ、3.1 ポイント抜きました（途中で、向きを 3 回変えました）。",
          "Automatic control moved the rods in by 2.2 points and out by 3.1 points (it changed direction 3 times).",
        ],
        [
          "自動の調整は、制御棒をわずかに抜きました。",
          "Automatic control moved the rods very slightly out.",
        ],
      ]
    `);
  });

  it('わけと、目標の動き', () => {
    expect([
      only({ why: { side: 'in', causes: [WARMTH] } }),
      only({ why: { side: 'out', causes: [COLD] } }),
      only({ why: { side: 'in', causes: [MORE] } }),
      only({ why: { side: 'out', causes: [LESS] } }),
      only({ why: { side: 'in', causes: [WARMTH, MORE] } }),
      only({ why: { side: 'out', causes: [LESS, COLD] } }),
      only({ goal: [kelvin(308), kelvin(306.4)] }),
      only({ goal: [kelvin(299.9), kelvin(302.8)] }),
    ]).toMatchInlineSnapshot(`
      [
        [
          "入れたのは、おもに、水が目標より 1.6 ℃ 熱かったためです（14.1 秒）。",
          "They went in mainly because the water was 1.6 ℃ above the target at 14.1 s.",
        ],
        [
          "抜いたのは、おもに、水が目標より 0.9 ℃ 冷たかったためです（4 分 32.5 秒）。",
          "They went out mainly because the water was 0.9 ℃ below the target at 4 min 32.5 s.",
        ],
        [
          "入れたのは、おもに、核分裂の出力と負荷の差（+8.0 ポイント）が、少し前までをならした差（+0.2 ポイント）より、出力の多いほうにあったためです（11 秒）。",
          "They went in mainly because fission power minus load (+8.0 points) was above its recent average (+0.2 points) at 11 s.",
        ],
        [
          "抜いたのは、おもに、核分裂の出力と負荷の差（+1.0 ポイント）が、少し前までをならした差（+6.5 ポイント）より、出力の少ないほうにあったためです（22 秒）。",
          "They went out mainly because fission power minus load (+1.0 points) was below its recent average (+6.5 points) at 22 s.",
        ],
        [
          "入れたのは、水が目標より 1.6 ℃ 熱かったこと（14.1 秒）と、核分裂の出力と負荷の差（+8.0 ポイント）が、少し前までをならした差（+0.2 ポイント）より、出力の多いほうにあったこと（11 秒）のためです。",
          "They went in because the water was 1.6 ℃ above the target at 14.1 s, and because fission power minus load (+8.0 points) was above its recent average (+0.2 points) at 11 s.",
        ],
        [
          "抜いたのは、核分裂の出力と負荷の差（+1.0 ポイント）が、少し前までをならした差（+6.5 ポイント）より、出力の少ないほうにあったこと（22 秒）と、水が目標より 0.9 ℃ 冷たかったこと（4 分 32.5 秒）のためです。",
          "They went out because fission power minus load (+1.0 points) was below its recent average (+6.5 points) at 22 s, and because the water was 0.9 ℃ below the target at 4 min 32.5 s.",
        ],
        [
          "負荷に合わせて、目標は 308.0 ℃ から 306.4 ℃ に下がりました。",
          "The target followed the load down from 308.0 ℃ to 306.4 ℃.",
        ],
        [
          "負荷に合わせて、目標は 299.9 ℃ から 302.8 ℃ に上がりました。",
          "The target followed the load up from 299.9 ℃ to 302.8 ℃.",
        ],
      ]
    `);
  });

  it('終わりのようす', () => {
    const at = (end: RodEnd, limit: Moved['limit'] = null): readonly string[] => only({ end, limit });
    const arrived = (end: 'in' | 'out') => ({ kind: 'rod-limit', tick: second(28_996.61), end }) as const;
    expect([
      at({ kind: 'manual' }),
      at({ kind: 'stuck', side: 'out' }),
      at({ kind: 'stuck', side: 'out' }, arrived('out')),
      at({ kind: 'stuck', side: 'in' }, arrived('in')),
      // 抜ききった後に、入れきった所で終わった
      at({ kind: 'stuck', side: 'in' }, arrived('out')),
      at({ kind: 'moving', side: 'in' }),
      at({ kind: 'moving', side: 'out' }),
      at({ kind: 'starting', side: 'in' }),
      at({ kind: 'starting', side: 'out' }),
      at({ kind: 'limit', side: 'out' }, arrived('out')),
      at({ kind: 'limit', side: 'in' }),
      at({ kind: 'cut' }),
      at({ kind: 'below', total: 0.5, isNear: false }),
      at({ kind: 'below', total: -0.829, isNear: true }),
      at({ kind: 'below', total: 0.1, isNear: false }, arrived('out')),
      at({ kind: 'scrammed' }, arrived('in')),
    ]).toMatchInlineSnapshot(`
      [
        [
          "その後、自動の調整を切りました。",
          "Automatic control was then turned off.",
        ],
        [
          "いまは抜ききった所にあり、その先へは動けません。",
          "The rods are now all the way out and cannot go any further.",
        ],
        [
          "8 時間 3 分 16.61 秒に抜ききり、そこで止まりました。",
          "At 8 h 3 min 16.61 s, they were all the way out and stopped there.",
        ],
        [
          "8 時間 3 分 16.61 秒に入れきり、そこで止まりました。",
          "At 8 h 3 min 16.61 s, they were all the way in and stopped there.",
        ],
        [
          "8 時間 3 分 16.61 秒に、制御棒を抜ききりました。いまは入れきった所にあり、その先へは動けません。",
          "At 8 h 3 min 16.61 s, the rods were all the way out. The rods are now all the way in and cannot go any further.",
        ],
        [
          "いまも入れています。",
          "They are still going in.",
        ],
        [
          "いまも抜いています。",
          "They are still going out.",
        ],
        [
          "いまは、入れ始めるところです。",
          "They are now about to start going in.",
        ],
        [
          "いまは、抜き始めるところです。",
          "They are now about to start going out.",
        ],
        [
          "8 時間 3 分 16.61 秒に抜ききった所で止まりました。",
          "They stopped when they were all the way out (8 h 3 min 16.61 s).",
        ],
        [
          "入れきった所で止まりました。",
          "They stopped when they were all the way in.",
        ],
        [
          "動かしている途中で、自動の調整を切りました。入れ直した後は、まだ動かしていません。",
          "Automatic control was turned off while it was moving the rods. Since it was turned on again, it has not moved them.",
        ],
        [
          "温度と目標の差と、食い違いの分の合計が、大きさで 0.56 ℃ を下回った所で止まりました。いまの合計は +0.50 ℃ で、大きさが、動かし始める 0.83 ℃ に届いていません。",
          "They stopped when the temperature gap plus the mismatch part fell below 0.56 ℃ in size. That sum is now +0.50 ℃, short of the 0.83 ℃ in size that starts the rods.",
        ],
        [
          "温度と目標の差と、食い違いの分の合計が、大きさで 0.56 ℃ を下回った所で止まりました。いまの合計は −0.83 ℃ で、大きさが、動かし始める 0.83 ℃ の、すぐ手前です。",
          "They stopped when the temperature gap plus the mismatch part fell below 0.56 ℃ in size. That sum is now −0.83 ℃, just short of the 0.83 ℃ in size that starts the rods.",
        ],
        [
          "8 時間 3 分 16.61 秒に、制御棒を抜ききりました。温度と目標の差と、食い違いの分の合計が、大きさで 0.56 ℃ を下回った所で止まりました。いまの合計は +0.10 ℃ で、大きさが、動かし始める 0.83 ℃ に届いていません。",
          "At 8 h 3 min 16.61 s, the rods were all the way out. They stopped when the temperature gap plus the mismatch part fell below 0.56 ℃ in size. That sum is now +0.10 ℃, short of the 0.83 ℃ in size that starts the rods.",
        ],
        [
          "8 時間 3 分 16.61 秒に、制御棒を入れきりました。",
          "At 8 h 3 min 16.61 s, the rods were all the way in.",
        ],
      ]
    `);
  });

  it('反応度', () => {
    const at = (part: Partial<RodReactivity>): readonly string[] => only({ reactivity: { how: 'net', rods: -61.9 * PCM, listed: [{ part: 'doppler', change: 54.4 * PCM }, { part: 'moderator', change: -1.1 * PCM }], rest: null, total: -8.8 * PCM, against: null, isMixed: false, ...part } });
    expect([
      at({}),
      at({ isMixed: true }),
      at({ rest: 0.6 * PCM }),
      at({ how: 'cancelled', listed: [{ part: 'xenon', change: 59.8 * PCM }, { part: 'boron', change: 2.1 * PCM }], rest: -0.3 * PCM, total: 0.01 * PCM }),
      at({ listed: [{ part: 'xenon', change: 50 * PCM }], total: -11.9 * PCM, against: 'xenon' }),
      at({ listed: [{ part: 'boron', change: 50 * PCM }], total: -11.9 * PCM, against: 'boron' }),
      at({ how: 'alone', listed: [], total: -61.9 * PCM }),
      at({ how: 'alone', listed: [], total: -61.9 * PCM, isMixed: true }),
      at({ how: 'mostly', rods: -0.9 * PCM, listed: [], total: -0.8 * PCM }),
      at({ how: 'mostly', rods: -0.9 * PCM, listed: [], total: -0.8 * PCM, isMixed: true }),
    ]).toMatchInlineSnapshot(`
      [
        [
          "反応度は、制御棒 −61.9、ドップラー +54.4、減速材 −1.1 pcm で、差し引き −8.8 pcm 動きました。",
          "In reactivity, the rods −61.9, Doppler +54.4, the moderator −1.1 pcm add up to −8.8 pcm.",
        ],
        [
          "反応度は、制御棒 −61.9（手で動かした分も含みます）、ドップラー +54.4、減速材 −1.1 pcm で、差し引き −8.8 pcm 動きました。",
          "In reactivity, the rods −61.9 (including moves by hand), Doppler +54.4, the moderator −1.1 pcm add up to −8.8 pcm.",
        ],
        [
          "反応度は、制御棒 −61.9、ドップラー +54.4、減速材 −1.1、ほかに +0.6 pcm で、差し引き −8.8 pcm 動きました。",
          "In reactivity, the rods −61.9, Doppler +54.4, the moderator −1.1, others +0.6 pcm add up to −8.8 pcm.",
        ],
        [
          "反応度は、制御棒 −61.9、キセノン +59.8、ホウ素 +2.1、ほかに −0.3 pcm が打ち消し合い、合わせて ±0.0 pcm でした。",
          "In reactivity, the rods −61.9, xenon +59.8, boron +2.1, others −0.3 pcm cancel out and come to ±0.0 pcm.",
        ],
        [
          "反応度は、制御棒 −61.9、キセノン +50.0 pcm で、差し引き −11.9 pcm 動きました。キセノンと制御棒の分は、打ち消し合う向きです。",
          "In reactivity, the rods −61.9, xenon +50.0 pcm add up to −11.9 pcm. Xenon and the rods act in opposite directions.",
        ],
        [
          "反応度は、制御棒 −61.9、ホウ素 +50.0 pcm で、差し引き −11.9 pcm 動きました。ホウ素と制御棒の分は、打ち消し合う向きです。",
          "In reactivity, the rods −61.9, boron +50.0 pcm add up to −11.9 pcm. Boron and the rods act in opposite directions.",
        ],
        [
          "反応度も、制御棒の分だけ、−61.9 pcm 動きました。",
          "Reactivity moved by −61.9 pcm too, all from the rods.",
        ],
        [
          "反応度も、制御棒の分（手で動かした分も含みます）だけ、−61.9 pcm 動きました。",
          "Reactivity moved by −61.9 pcm too, all from the rods (including moves by hand).",
        ],
        [
          "反応度は、おもに制御棒の分（−0.9 pcm）で、差し引き −0.8 pcm 動きました。",
          "Mainly because of the rods (−0.9 pcm), reactivity moved by −0.8 pcm.",
        ],
        [
          "反応度は、おもに制御棒の分（−0.9 pcm。手で動かした分も含みます）で、差し引き −0.8 pcm 動きました。",
          "Mainly because of the rods (−0.9 pcm, including moves by hand), reactivity moved by −0.8 pcm.",
        ],
      ]
    `);
  });
});

it('もう動かせないことと、足りないこと', () => {
  const at = (stuck: Partial<NonNullable<Limits['stuck']>> | null, lack: Limits['lack'] = null): readonly string[] =>
    written({ kind: 'rods-limit', stuck: stuck && { side: 'out', error: -15.2, water: kelvin(292.8), parts: [], ...stuck }, lack });
  const most = { size: 0.086, tick: second(29_400), now: 0.046, isNow: false };
  expect([
    at({}),
    at({ parts: [{ part: 'moderator', reactivity: 305 * PCM }, { part: 'xenon', reactivity: -607.4 * PCM }, { part: 'boron', reactivity: 480 * PCM }] }),
    at({ side: 'in', error: 2, water: kelvin(310), parts: [{ part: 'moderator', reactivity: -40 * PCM }, { part: 'xenon', reactivity: 12 * PCM }, { part: 'boron', reactivity: -3 * PCM }] }),
    at({ error: -0.04 }),
    at(null, most),
    at(null, { ...most, isNow: true, now: most.size }),
    at(null, { ...most, isNow: null, now: most.size }),
    at(null, { ...most, now: 0.0001 }),
    at({}, most),
  ]).toMatchInlineSnapshot(`
    [
      [
        "制御棒は抜ききっていて、これ以上は、反応度を足せません。水は、目標より 15.2 ℃ 低い 292.8 ℃ です。",
        "The rods are all the way out, so they cannot add any more reactivity. The water is 15.2 ℃ below the target, at 292.8 ℃.",
      ],
      [
        "制御棒は抜ききっていて、これ以上は、反応度を足せません。水は、目標より 15.2 ℃ 低い 292.8 ℃ です。始めと比べて、反応度を、水が冷えた分（減速材）が 305.0 pcm 増やし、キセノンが 607.4 pcm 減らし、ホウ素が 480.0 pcm 増やしています。",
        "The rods are all the way out, so they cannot add any more reactivity. The water is 15.2 ℃ below the target, at 292.8 ℃. Since the start, cooler water (moderator) has raised reactivity by 305.0 pcm, xenon has lowered reactivity by 607.4 pcm and boron has raised reactivity by 480.0 pcm.",
      ],
      [
        "制御棒は入れきっていて、これ以上は、反応度を引けません。水は、目標より 2.0 ℃ 高い 310.0 ℃ です。始めと比べて、反応度を、水が温まった分（減速材）が 40.0 pcm 減らし、キセノンが 12.0 pcm 増やし、ホウ素が 3.0 pcm 減らしています。",
        "The rods are all the way in, so they cannot take away any more reactivity. The water is 2.0 ℃ above the target, at 310.0 ℃. Since the start, warmer water (moderator) has lowered reactivity by 40.0 pcm, xenon has raised reactivity by 12.0 pcm and boron has lowered reactivity by 3.0 pcm.",
      ],
      [
        "制御棒は抜ききっていて、これ以上は、反応度を足せません。水は、目標とほぼ同じ 292.8 ℃ です。",
        "The rods are all the way out, so they cannot add any more reactivity. The water is at 292.8 ℃, almost on target.",
      ],
      [
        "蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届きません。足りないのは、最大で定格の 8.6%（8 時間 10 分 0 秒）、いまは 4.6% です。",
        "The steam pressure is lower, and even with the turbine valve fully open, the heat the turbine can use does not reach the load. The shortfall was 8.6% of rated power at its largest (8 h 10 min 0 s), and is 4.6% now.",
      ],
      [
        "蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届きません。足りないのは、いまが最大で、定格の 8.6% です。",
        "The steam pressure is lower, and even with the turbine valve fully open, the heat the turbine can use does not reach the load. The shortfall is at its largest now, 8.6% of rated power.",
      ],
      [
        "蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届きません。足りないのは、いま、定格の 8.6% です。",
        "The steam pressure is lower, and even with the turbine valve fully open, the heat the turbine can use does not reach the load. The shortfall is now 8.6% of rated power.",
      ],
      [
        "蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届きませんでした。足りないのは、最大で定格の 8.6%（8 時間 10 分 0 秒）でした。いまは、足りています。",
        "The steam pressure is lower, and even with the turbine valve fully open, the heat the turbine can use did not reach the load. The shortfall was 8.6% of rated power at its largest (8 h 10 min 0 s). There is no shortfall now.",
      ],
      [
        "制御棒は抜ききっていて、これ以上は、反応度を足せません。水は、目標より 15.2 ℃ 低い 292.8 ℃ です。蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届きません。足りないのは、最大で定格の 8.6%（8 時間 10 分 0 秒）、いまは 4.6% です。",
        "The rods are all the way out, so they cannot add any more reactivity. The water is 15.2 ℃ below the target, at 292.8 ℃. The steam pressure is lower, and even with the turbine valve fully open, the heat the turbine can use does not reach the load. The shortfall was 8.6% of rated power at its largest (8 h 10 min 0 s), and is 4.6% now.",
      ],
    ]
  `);
});

it('動かないわけと、これから動かすこと。切った棒', () => {
  const at = (part: Partial<Extract<RodTopic, { kind: 'rods-still' }>>): readonly string[] => written({ kind: 'rods-still', state: 'short', side: 'in', error: 0.3, lead: null, total: 0.3, ...part });
  expect([
    at({}),
    at({ error: 0.99, lead: -0.18, total: 0.81 }),
    at({ state: 'near', error: -0.829, total: -0.829 }),
    at({ state: 'reached', error: 0.95, total: 0.95 }),
    at({ state: 'reached', side: 'out', error: -10.16, lead: 2.33, total: -7.83 }),
    at({ state: 'going', error: 0.6, total: 0.6 }),
    at({ state: 'going', side: 'out', error: -0.6, total: -0.6 }),
    written({ kind: 'rods-held', rod: 0.2358 }),
  ]).toMatchInlineSnapshot(`
    [
      [
        "温度と目標の差は +0.30 ℃ です。大きさが、動かし始める 0.83 ℃ に届いていないので、自動の調整は、制御棒を動かしません。",
        "The temperature minus the target is +0.30 ℃. Its size has not reached 0.83 ℃, so automatic control does not move the rods.",
      ],
      [
        "温度と目標の差 +0.99 ℃ と、食い違いの分 −0.18 ℃ の合計は +0.81 ℃ です。大きさが、動かし始める 0.83 ℃ に届いていないので、自動の調整は、制御棒を動かしません。",
        "The temperature minus the target, +0.99 ℃, and the mismatch part, −0.18 ℃, add up to +0.81 ℃. Its size has not reached 0.83 ℃, so automatic control does not move the rods.",
      ],
      [
        "温度と目標の差は −0.83 ℃ です。大きさが、動かし始める 0.83 ℃ の、すぐ手前なので、自動の調整は、制御棒をまだ動かしません。",
        "The temperature minus the target is −0.83 ℃. Its size is just short of 0.83 ℃, so automatic control does not move the rods yet.",
      ],
      [
        "温度と目標の差は +0.95 ℃ です。大きさが、動かし始める 0.83 ℃ に届いたので、自動の調整は、これから制御棒を入れます。",
        "The temperature minus the target is +0.95 ℃. Its size has reached 0.83 ℃, so automatic control is about to move the rods in.",
      ],
      [
        "温度と目標の差 −10.16 ℃ と、食い違いの分 +2.33 ℃ の合計は −7.83 ℃ です。大きさが、動かし始める 0.83 ℃ に届いたので、自動の調整は、これから制御棒を抜きます。",
        "The temperature minus the target, −10.16 ℃, and the mismatch part, +2.33 ℃, add up to −7.83 ℃. Its size has reached 0.83 ℃, so automatic control is about to move the rods out.",
      ],
      [
        "温度と目標の差は +0.60 ℃ です。自動の調整は、大きさが 0.56 ℃ を下回るまで、制御棒を入れ続けます。",
        "The temperature minus the target is +0.60 ℃. Automatic control keeps moving the rods in until its size falls below 0.56 ℃.",
      ],
      [
        "温度と目標の差は −0.60 ℃ です。自動の調整は、大きさが 0.56 ℃ を下回るまで、制御棒を抜き続けます。",
        "The temperature minus the target is −0.60 ℃. Automatic control keeps moving the rods out until its size falls below 0.56 ℃.",
      ],
      [
        "自動の調整を切ったので、制御棒は、いまの 23.6% で止まります。この後は、手で動かせます。",
        "Automatic control is off now, so the rods stop where they are, at 23.6%. From here on, you can move them by hand.",
      ],
    ]
  `);
});

it('段落の終わりに添える文', () => {
  const at = (addition: Addition): readonly string[] => written({ kind: 'guide' }, [addition]).map((line, i) => line.slice(written({ kind: 'guide' })[i]!.length).trim());
  expect([
    at({ at: 0, kind: 'load', goal: 0.5, load: 0.958, seconds: 550 }),
    at({ at: 0, kind: 'load', goal: 1, load: 0.681, seconds: 383.38 }),
    at({ at: 0, kind: 'lack', size: 0.086, now: 0.046 }),
    at({ at: 0, kind: 'lack', size: 0.086, now: 0.0001 }),
  ]).toMatchInlineSnapshot(`
    [
      [
        "負荷は 50% へ下がる途中で、いま 95.8% です（着くまで 9 分 10 秒）。",
        "The load is on its way down to 50% and is at 95.8% now (9 min 10 s to go).",
      ],
      [
        "負荷は 100% へ上がる途中で、いま 68.1% です（着くまで 6 分 23.4 秒）。",
        "The load is on its way up to 100% and is at 68.1% now (6 min 23.4 s to go).",
      ],
      [
        "タービンが使える熱は、負荷に足りません（最大で、定格の 8.6%）。",
        "The heat the turbine can use does not reach the load (short by up to 8.6% of rated power).",
      ],
      [
        "タービンが使える熱は、負荷に足りませんでした（最大で、定格の 8.6%）。",
        "The heat the turbine can use did not reach the load (short by up to 8.6% of rated power).",
      ],
    ]
  `);
});

describe('続く段落', () => {
  type Power = Extract<Topic, { kind: 'power' }>;
  const powerOf = (part: 'rods' | 'doppler', isHalf = false): Power => ({
    kind: 'power',
    leg: { reason: 'sign', move: -1, power: [1, 0.95], reactivity: [0, -5 * PCM], mover: { part, change: -9 * PCM, from: part === 'rods' ? 0.2 : 973.15, to: part === 'rods' ? 0.236 : 983.15 } },
    ...(isHalf ? { extreme: { kind: 'trough', tick: second(20), power: 0.95 }, half: 'before' } : { extreme: null, half: null }),
  });
  const told = (topics: readonly Topic[], additions: readonly Addition[] = []): readonly (readonly string[])[] => {
    const story: Story = { plant, headline: { kind: 'section', from: 0, to: 200, major: null }, topics, additions, others: [], omitted: 0 };
    return [TEXTS.ja, TEXTS.en].map((text) => tellStory(story, text).topics);
  };
  it('「棒の動き」に書いた区間の全体なら、熱出力の段落で、棒の位置を繰り返さない。山か谷で分けた半分と、ほかのわけでは、書く（9.9）', () => {
    const WORDS = [/制御棒が 20\.0% から 23\.6% に|燃料が 700\.0 ℃ から 710\.0 ℃ に/, /from 20\.0% to 23\.6%|from 700\.0 ℃ to 710\.0 ℃/];
    const isWritten = (topics: readonly Topic[]): readonly boolean[] => told(topics).map((all, i) => WORDS[i]!.test(all.at(-1)!));
    expect([isWritten([powerOf('rods')]), isWritten([base, powerOf('rods')]), isWritten([base, powerOf('doppler')]), isWritten([base, powerOf('rods', true)])]).toEqual([[true, true], [false, false], [true, true], [true, true]]);
  });

  it('添える文は、決めた段落だけの終わりに付く', () => {
    const [plain, added] = [told([base, powerOf('rods'), base]), told([base, powerOf('rods'), base], [{ at: 1, kind: 'load', goal: 0.5, load: 0.958, seconds: 550 }, { at: 2, kind: 'lack', size: 0.086, now: 0 }])];
    expect(added.map((all, i) => all.map((line, n) => line.slice(plain[i]![n]!.length).trim()))).toEqual([
      ['', '負荷は 50% へ下がる途中で、いま 95.8% です（着くまで 9 分 10 秒）。', 'タービンが使える熱は、負荷に足りませんでした（最大で、定格の 8.6%）。'],
      ['', 'The load is on its way down to 50% and is at 95.8% now (9 min 10 s to go).', 'The heat the turbine can use did not reach the load (short by up to 8.6% of rated power).'],
    ]);
  });
});

it('自動の調整の解説の、どの文も 1 度は使う。使わない文は無い', () => {
  for (const language of ['ja', 'en'] as const) expect([...SEEN[language]].sort()).toEqual(placesOf(TEXTS[language].rodStory).sort());
});
