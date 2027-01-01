// 起動の解説の文（UI-05・UI-27、GEN-04。設計書 8.9）。話題をじかに渡して、増える・減る、温まる・冷える、わけの言い回しを、2 つの言語で固定する
import { describe, expect, it } from 'vitest';
import { initialState, inspect, type Readings } from '../src/engine/pwr-only';
import type { Change, Heading, Multiples, Reached, Shift, StartupTopic, Topic, Warmth } from '../src/explain';
import { tellStory, TEXTS } from '../src/text';
import { placesOf, watched } from './dictionary';
import { plantOf, startupJson } from './helpers';
import { readable } from './judge';
import type { Story } from './pwr';

const plant = plantOf(startupJson());
/** 使った文の場所と、それを覚える辞書 */
const SEEN = { ja: new Set<string>(), en: new Set<string>() };
const SPIES = (['ja', 'en'] as const).map((language) => ({ ...TEXTS[language], startup: { ...TEXTS[language].startup, story: watched(TEXTS[language].startup.story, SEEN[language]) } }));
/** 話題 1 つの、日本語と英語の文 */
function written(topic: Topic): readonly [ja: string, en: string] {
  const story: Story = { plant, headline: { kind: 'section', from: 0, to: 200, major: null }, topics: [topic], additions: [], others: [], omitted: 0 };
  readable(story);
  return SPIES.map((text) => tellStory(story, text).topics[0]!) as [string, string];
}
type Neutrons = Extract<StartupTopic, { kind: 'neutrons' }>;
type Growth = Extract<StartupTopic, { kind: 'growth' }>;
const NOW: Multiples = { from: null, to: 14.9, move: 0, turn: null };
const SETTLED: Heading = { kind: 'settled', goal: 14.9 };
const neutrons = (part: Partial<Neutrons>): Neutrons => ({ kind: 'neutrons', reached: null, multiples: NOW, shift: null, heading: SETTLED, ...part });
const growth = (part: Partial<Growth>): Growth => ({ kind: 'growth', reached: null, multiples: NOW, pace: null, average: null, shift: null, ...part });
/** `topic` の文のうち、`base` の文に足されたところ */
function added(topic: StartupTopic, base: StartupTopic): readonly string[] {
  const [whole, plain] = [written(topic), written(base)];
  return whole.map((line, i) => {
    const old = plain[i]!;
    const head = [...old].findIndex((letter, at) => line[at] !== letter);
    const from = head < 0 ? old.length : head;
    let tail = 0;
    while (tail < old.length - from && line.at(-1 - tail) === old.at(-1 - tail)) tail += 1;
    if (from + tail < old.length) throw new Error(`もとの文が残っていない: ${line}`);
    return line.slice(from, line.length - tail).trim();
  });
}
const PCM = 1e-5;
const change = (from: number, to: number): Change => [from * PCM, to * PCM];

it('止まっている始まり', () => {
  expect(written({ kind: 'stopped', reactivity: -2581.4 * PCM })).toMatchInlineSnapshot(`
    [
      "制御棒が全部入っていて、反応度は、臨界より 2,581.4 pcm 低い値です。中性子は、源が出す分と釣り合う量で落ち着いています。この量を、1 倍とします。",
      "All the control rods are in, and reactivity is 2,581.4 pcm below critical. The neutrons have settled where they balance the source. This level is taken as 1.",
    ]
  `);
});

it('倍率の動き。書いた数字で同じなら「のまま」、途中の山と谷には時刻を添える', () => {
  const at = (multiples: Partial<Multiples>): readonly string[] => written(growth({ multiples: { ...NOW, ...multiples } }));
  expect([
    at({}),
    at({ from: 14.9 }),
    at({ from: 1, to: 14.9, move: 1 }),
    at({ from: 28_398_000, to: 11_900, move: -1 }),
    at({ from: 15.8, to: 14.7, move: -1, turn: { kind: 'peak', tick: 126.5 * plant.ticksPerSecond, times: 16.2 } }),
    at({ from: 15.8, to: 16.7, move: 1, turn: { kind: 'trough', tick: 3725 * plant.ticksPerSecond, times: 14.6 } }),
  ]).toMatchInlineSnapshot(`
    [
      [
        "中性子は、始めの 14.9 倍です。",
        "The neutrons are at 14.9 times the start.",
      ],
      [
        "中性子は、始めの 14.9 倍のままです。",
        "The neutrons stay at 14.9 times the start.",
      ],
      [
        "中性子は、始めの 1.00 倍から 14.9 倍に増えました。",
        "The neutrons rose from 1.00 times the start to 14.9 times.",
      ],
      [
        "中性子は、始めの 2,840 万倍から 1.19 万倍に減りました。",
        "The neutrons fell from 28.4 million times the start to 11,900 times.",
      ],
      [
        "中性子は、始めの 15.8 倍から、いったん 16.2 倍まで増えて（2 分 6.5 秒）、14.7 倍になりました。",
        "The neutrons went from 15.8 times the start up to 16.2 times (2 min 6.5 s), and then to 14.7 times.",
      ],
      [
        "中性子は、始めの 15.8 倍から、いったん 14.6 倍まで減って（1 時間 2 分 5 秒）、16.7 倍になりました。",
        "The neutrons went from 15.8 times the start down to 14.6 times (1 h 2 min 5 s), and then to 16.7 times.",
      ],
    ]
  `);
});

it('臨界に届いたこと。わけは、制御棒か、水の温度か、書かない。反応度が負に戻ったときは、「釣り合う量が無い」と書かない', () => {
  const at = (part: Partial<Reached>): readonly string[] => added(growth({ reached: { tick: 119.06 * plant.ticksPerSecond, rod: 0.4256, times: 14.9, cause: 'rods', isBack: false, fallen: null, ...part } }), growth({}));
  expect([at({}), at({ cause: 'water' }), at({ cause: null }), at({ isBack: true }), at({ fallen: -608.33 * PCM })]).toMatchInlineSnapshot(`
    [
      [
        "1 分 59.06 秒に、制御棒を抜いて、臨界に届きました（棒 42.6%、始めの 14.9 倍）。ここから先は、釣り合う量がありません。",
        "At 1 min 59.06 s, the rods were pulled out and the reactor became critical (rods at 42.6%, 14.9 times the start). From here on, there is no level where the neutrons balance the source.",
      ],
      [
        "1 分 59.06 秒に、水が冷えて、臨界に届きました（棒 42.6%、始めの 14.9 倍）。ここから先は、釣り合う量がありません。",
        "At 1 min 59.06 s, the water cooled and the reactor became critical (rods at 42.6%, 14.9 times the start). From here on, there is no level where the neutrons balance the source.",
      ],
      [
        "1 分 59.06 秒に、臨界に届きました（棒 42.6%、始めの 14.9 倍）。ここから先は、釣り合う量がありません。",
        "At 1 min 59.06 s, the reactor became critical (rods at 42.6%, 14.9 times the start). From here on, there is no level where the neutrons balance the source.",
      ],
      [
        "1 分 59.06 秒に、制御棒を抜いて、臨界に届きました（棒 42.6%、始めの 14.9 倍）。その後、反応度が負に戻り、いまは臨界の手前です。",
        "At 1 min 59.06 s, the rods were pulled out and the reactor became critical (rods at 42.6%, 14.9 times the start). Reactivity then turned negative again, and the reactor is now below critical.",
      ],
      [
        "1 分 59.06 秒に、制御棒を抜いて、臨界に届きました（棒 42.6%、始めの 14.9 倍）。いまの反応度は −608.3 pcm です。",
        "At 1 min 59.06 s, the rods were pulled out and the reactor became critical (rods at 42.6%, 14.9 times the start). Reactivity is now −608.3 pcm.",
      ],
    ]
  `);
});

it('向かう先', () => {
  const at = (heading: Heading): readonly string[] => written(neutrons({ heading })).map((line, i) => line.slice(written(growth({}))[i]!.length).trim());
  expect([
    at(SETTLED),
    at({ kind: 'moving', goal: 2.7 }),
    at({ kind: 'away', goal: 84.9, way: 'up', isToward: true }),
    at({ kind: 'away', goal: 8.49, way: 'down', isToward: true }),
    at({ kind: 'away', goal: 84.9, way: 'down', isToward: false }),
    at({ kind: 'away', goal: 8.49, way: 'up', isToward: false }),
    at({ kind: 'away', goal: 8.49, way: null, isToward: false }),
    at({ kind: 'heat', goal: 15, isWarming: false, isFlat: false }),
    at({ kind: 'heat', goal: 15, isWarming: true, isFlat: false }),
    at({ kind: 'heat', goal: 15, isWarming: false, isFlat: true }),
    at({ kind: 'heat', goal: 15, isWarming: true, isFlat: true }),
    at({ kind: 'passing', goal: 15, way: 'up' }),
    at({ kind: 'passing', goal: 15, way: 'down' }),
    at({ kind: 'passing', goal: 15, way: null }),
    at({ kind: 'tripping', goal: 15 }),
    at({ kind: 'edge', isMoving: true, way: 'up' }),
    at({ kind: 'edge', isMoving: false, way: 'up' }),
    at({ kind: 'edge', isMoving: false, way: 'down' }),
    at({ kind: 'edge', isMoving: false, way: null }),
  ]).toMatchInlineSnapshot(`
    [
      [
        "ほぼ落ち着いています。源と釣り合う 14.9 倍との差は、1% より小さい値です。",
        "They have almost settled: less than 1% from 14.9 times, where they balance the source.",
      ],
      [
        "棒が動いているので、源と釣り合う量も動いています（いまは 2.70 倍）。",
        "The rods are moving, so the level that balances the source is moving too (2.70 times now).",
      ],
      [
        "いまは増えていて、源と釣り合う 84.9 倍へ向かっています。",
        "They are rising now, toward the balance with the source at 84.9 times.",
      ],
      [
        "いまは減っていて、源と釣り合う 8.49 倍へ向かっています。",
        "They are falling now, toward the balance with the source at 8.49 times.",
      ],
      [
        "いまは減っていますが、源と釣り合うのは 84.9 倍です。",
        "They are falling now, but the balance with the source is at 84.9 times.",
      ],
      [
        "いまは増えていますが、源と釣り合うのは 8.49 倍です。",
        "They are rising now, but the balance with the source is at 8.49 times.",
      ],
      [
        "源と釣り合うのは、8.49 倍です。",
        "The balance with the source is at 8.49 times.",
      ],
      [
        "源と釣り合う、いまの量（15.0 倍）の近くです。ただし、この先、水が冷えていき、その量も動きます。",
        "They are close to the present balance with the source (15.0 times). But the water is going to cool, so that level will move too.",
      ],
      [
        "源と釣り合う、いまの量（15.0 倍）の近くです。ただし、この先、水が温まっていき、その量も動きます。",
        "They are close to the present balance with the source (15.0 times). But the water is going to warm up, so that level will move too.",
      ],
      [
        "源と釣り合う、いまの量（15.0 倍）の近くです。この先、水が冷えていきますが、温度の係数がどちらも 0 なので、その量は変わりません。",
        "They are close to the present balance with the source (15.0 times). The water is going to cool, but both temperature coefficients are 0, so that level will stay.",
      ],
      [
        "源と釣り合う、いまの量（15.0 倍）の近くです。この先、水が温まっていきますが、温度の係数がどちらも 0 なので、その量は変わりません。",
        "They are close to the present balance with the source (15.0 times). The water is going to warm up, but both temperature coefficients are 0, so that level will stay.",
      ],
      [
        "いまは増えていて、源と釣り合う 15.0 倍の近くを通っています。まだ、落ち着いていません。",
        "They are rising and passing near 15.0 times, where they would balance the source. They have not settled yet.",
      ],
      [
        "いまは減っていて、源と釣り合う 15.0 倍の近くを通っています。まだ、落ち着いていません。",
        "They are falling and passing near 15.0 times, where they would balance the source. They have not settled yet.",
      ],
      [
        "源と釣り合う 15.0 倍の近くを通っています。まだ、落ち着いていません。",
        "They are passing near 15.0 times, where they would balance the source. They have not settled yet.",
      ],
      [
        "源と釣り合う、いまの量（15.0 倍）の近くです。ただし、いまの操作のままでは、10 分以内に自動スクラムが働きます。",
        "They are close to the present balance with the source (15.0 times). But if the controls stay as they are, the automatic scram will act within 10 minutes.",
      ],
      [
        "臨界のすぐ手前です。棒は、まだ動いています。",
        "The reactor is just below critical. The rods are still moving.",
      ],
      [
        "臨界のすぐ手前です。源の分だけ、増え続けます。",
        "The reactor is just below critical. The neutrons keep rising by what the source adds.",
      ],
      [
        "臨界のすぐ手前です。いまは、減っています。",
        "The reactor is just below critical. The neutrons are falling now.",
      ],
      [
        "臨界のすぐ手前です。",
        "The reactor is just below critical.",
      ],
    ]
  `);
});

describe('反応度の動き', () => {
  const at = (shift: Shift): readonly string[] => added(growth({ shift }), growth({}));

  it('動かない、棒だけ、棒を戻した、途中だけ', () => {
    expect([
      at({ kind: 'same', total: 22.5 * PCM, isCold: true }),
      at({ kind: 'same', total: 22.5 * PCM, isCold: false }),
      at({ kind: 'rods', isOut: true, total: change(-2581.4, -170.3), warmth: 0 }),
      at({ kind: 'rods', isOut: false, total: change(22.5, -30.4), warmth: 1.4 * PCM }),
      // 棒の分は動いたが、合計は、書いた桁で同じ
      at({ kind: 'rods', isOut: true, total: change(22.46, 22.5), warmth: 0 }),
      // 温度の分が、書いた桁より下で動いて、合計が逆に動いた
      at({ kind: 'rods', isOut: true, total: change(22.6, 22.5), warmth: 0 }),
      at({ kind: 'rods', isOut: false, total: change(22.5, 22.6), warmth: 0 }),
      at({ kind: 'returned', isOut: true, rod: 0.41, farthest: 80.1 * PCM, total: 22.5 * PCM }),
      at({ kind: 'returned', isOut: false, rod: 0.45, farthest: -160.2 * PCM, total: -1.2 * PCM }),
      at({ kind: 'wandered', low: 22.4 * PCM, high: 22.6 * PCM, total: 22.5 * PCM }),
    ]).toMatchInlineSnapshot(`
      [
        [
          "熱がまだほとんど出ていないので、反応度は +22.5 pcm のまま、変わりません。",
          "Hardly any heat has come out yet, so reactivity stays at +22.5 pcm.",
        ],
        [
          "反応度は +22.5 pcm のまま、変わりません。",
          "Reactivity stays at +22.5 pcm.",
        ],
        [
          "制御棒を抜いたので、反応度は −2,581.4 から −170.3 pcm に上がりました。温度の分は、まだほとんどありません。",
          "The rods moved out, so reactivity rose from −2,581.4 to −170.3 pcm. Temperature has hardly changed it yet.",
        ],
        [
          "制御棒を入れたので、反応度は +22.5 から −30.4 pcm に下がりました。温度の分は +1.4 pcm のままです。",
          "The rods moved in, so reactivity fell from +22.5 to −30.4 pcm. The part from temperature stays at +1.4 pcm.",
        ],
        [
          "制御棒を抜きましたが、反応度は +22.5 pcm のままです。温度の分は、まだほとんどありません。",
          "The rods moved out, but reactivity stays at +22.5 pcm. Temperature has hardly changed it yet.",
        ],
        [
          "制御棒を抜きましたが、反応度は +22.6 から +22.5 pcm に下がりました。温度の分は、まだほとんどありません。",
          "The rods moved out, but reactivity fell from +22.6 to +22.5 pcm. Temperature has hardly changed it yet.",
        ],
        [
          "制御棒を入れましたが、反応度は +22.5 から +22.6 pcm に上がりました。温度の分は、まだほとんどありません。",
          "The rods moved in, but reactivity rose from +22.5 to +22.6 pcm. Temperature has hardly changed it yet.",
        ],
        [
          "制御棒を 41.0% まで抜いて、戻しました。反応度は、途中で +80.1 pcm まで上がり、いまは +22.5 pcm です。",
          "The rods went out to 41.0% and came back. Reactivity went up to +80.1 pcm on the way, and is +22.5 pcm now.",
        ],
        [
          "制御棒を 45.0% まで入れて、戻しました。反応度は、途中で −160.2 pcm まで下がり、いまは −1.2 pcm です。",
          "The rods went in to 45.0% and came back. Reactivity went down to −160.2 pcm on the way, and is −1.2 pcm now.",
        ],
        [
          "反応度は、途中で +22.4 と +22.6 pcm の間を動いて、いまは +22.5 pcm です。",
          "Reactivity moved between +22.4 and +22.6 pcm on the way, and is +22.5 pcm now.",
        ],
      ]
    `);
  });

  it('温まったか、冷えたか。燃料と水の向きは、別々に見る', () => {
    const warmed = (fuel: number, water: number, ways: readonly [-1 | 0 | 1, -1 | 0 | 1], part: Partial<Extract<Shift, { kind: 'warmed' }>> = {}): readonly string[] =>
      at({ kind: 'warmed', total: change(22.5, 14.1), warmth: { fuel, water, doppler: -5.2 * PCM, moderator: -3.2 * PCM }, ways, isSlight: false, isLoaded: false, ...part });
    expect([
      warmed(8.6, 1.2, [1, 1]),
      warmed(-3.1, -3.2, [-1, -1], { total: change(-30.4, 12.7), isLoaded: true }),
      warmed(8.6, 1.2, [1, 0]),
      warmed(8.6, 1.2, [0, -1]),
      warmed(8.6, 1.2, [-1, 1]),
      // 書いた桁で動いていない。向きは、丸める前の値で決める（4D-01）
      warmed(0.02, 0.01, [1, 1], { isSlight: true }),
      warmed(-0.02, -0.01, [-1, -1], { isSlight: true, total: change(22.5, 22.5) }),
      warmed(0.02, -0.03, [1, -1], { isSlight: true }),
      warmed(-0.02, 0, [-1, 0], { isSlight: true }),
    ]).toMatchInlineSnapshot(`
      [
        [
          "燃料と水が温まりました。始めとの温度の差は、燃料が +8.6 ℃、水が +1.2 ℃ です。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel and the water warmed. Compared with the start, the fuel is at +8.6 ℃ and the water at +1.2 ℃. Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "燃料と水が冷えました。始めとの温度の差は、燃料が −3.1 ℃、水が −3.2 ℃ です。反応度は −30.4 から +12.7 pcm に上がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。熱がほとんど出ていないので、かけた負荷の分だけ、冷えていきます。",
          "The fuel and the water cooled. Compared with the start, the fuel is at −3.1 ℃ and the water at −3.2 ℃. Reactivity rose from −30.4 to +12.7 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm. Hardly any heat is coming out, so the reactor cools by as much heat as the load takes.",
        ],
        [
          "燃料が温まりました。始めとの温度の差は、燃料が +8.6 ℃、水が +1.2 ℃ です。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel warmed. Compared with the start, the fuel is at +8.6 ℃ and the water at +1.2 ℃. Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "水が冷えました。始めとの温度の差は、燃料が +8.6 ℃、水が +1.2 ℃ です。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The water cooled. Compared with the start, the fuel is at +8.6 ℃ and the water at +1.2 ℃. Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "燃料が冷え、水が温まりました。始めとの温度の差は、燃料が +8.6 ℃、水が +1.2 ℃ です。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel cooled, and the water warmed. Compared with the start, the fuel is at +8.6 ℃ and the water at +1.2 ℃. Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "燃料と水が、わずかに（0.1 ℃ より小さく）温まりました。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel and the water warmed very slightly (under 0.1 ℃). Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "燃料と水が、わずかに（0.1 ℃ より小さく）冷えました。反応度は +22.5 pcm のままです。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel and the water cooled very slightly (under 0.1 ℃). Reactivity stays at +22.5 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "どちらもわずかに（0.1 ℃ より小さく）、燃料が温まり、水が冷えました。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel warmed, and the water cooled, both very slightly (under 0.1 ℃). Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
        [
          "燃料が、わずかに（0.1 ℃ より小さく）冷えました。反応度は +22.5 から +14.1 pcm に下がりました。温度の分は、ドップラー −5.2、減速材 −3.2 pcm です。",
          "The fuel cooled very slightly (under 0.1 ℃). Reactivity fell from +22.5 to +14.1 pcm. The parts from temperature: Doppler −5.2, moderator −3.2 pcm.",
        ],
      ]
    `);
  });

  it('棒の分と温度の分の両方。打ち消し合えば、そう書く', () => {
    const both = (rods: Change, warmth: Change, total: Change, isLoaded = false): readonly string[] => at({ kind: 'both', rods, warmth, total, isLoaded });
    expect([both(change(2559, 2700.4), change(0, -118.2), change(-22.4, 0.8)), both(change(2559, 2577.2), change(0, -18.2), change(-22.4, -22.4)), both(change(2559, 2577.2), change(0, 18.2), change(-22.4, 14), true)]).toMatchInlineSnapshot(`
      [
        [
          "反応度の、制御棒の分は +2,559.0 から +2,700.4、温度の分は ±0.0 から −118.2 pcm に動きました。合わせて、反応度は −22.4 から +0.8 pcm に上がりました。",
          "In reactivity, the part from the rods went from +2,559.0 to +2,700.4, and the part from temperature from ±0.0 to −118.2 pcm. Together, reactivity rose from −22.4 to +0.8 pcm.",
        ],
        [
          "反応度の、制御棒の分は +2,559.0 から +2,577.2、温度の分は ±0.0 から −18.2 pcm に動きました。打ち消し合って、反応度は −22.4 pcm のままです。",
          "In reactivity, the part from the rods went from +2,559.0 to +2,577.2, and the part from temperature from ±0.0 to −18.2 pcm. They cancel out, and reactivity stays at −22.4 pcm.",
        ],
        [
          "反応度の、制御棒の分は +2,559.0 から +2,577.2、温度の分は ±0.0 から +18.2 pcm に動きました。合わせて、反応度は −22.4 から +14.0 pcm に上がりました。熱がほとんど出ていないので、かけた負荷の分だけ、冷えていきます。",
          "In reactivity, the part from the rods went from +2,559.0 to +2,577.2, and the part from temperature from ±0.0 to +18.2 pcm. Together, reactivity rose from −22.4 to +14.0 pcm. Hardly any heat is coming out, so the reactor cools by as much heat as the load takes.",
        ],
      ]
    `);
  });
});

it('増え方。10 倍までの時間か、出さないわけか、熱が出始めるまでの平均', () => {
  const at = (part: Partial<Growth>): readonly string[] => added(growth(part), growth({}));
  expect([at({ pace: 280.4 }), at({ pace: 0.4 }), at({ pace: 14_040 }), at({ pace: 'slow' }), at({ pace: 'falling' }), at({ pace: 'settled' }), at({ pace: null }), at({ average: { seconds: 1156, times: 11_900 } })]).toMatchInlineSnapshot(`
    [
      [
        "いまの増え方で、10 倍まで 4 分 40 秒です。",
        "At this pace, they grow 10 times in 4 min 40 s.",
      ],
      [
        "いまの増え方で、10 倍まで 1 秒未満です。",
        "At this pace, they grow 10 times in under 1 s.",
      ],
      [
        "いまの増え方で、10 倍まで 3.9 時間です。",
        "At this pace, they grow 10 times in 3.9 h.",
      ],
      [
        "いまの増え方は、ごくわずかです。",
        "They are rising very slowly now.",
      ],
      [
        "いまは、増えていません。",
        "They are not rising now.",
      ],
      [
        "ほぼ落ち着いています。",
        "They have almost settled.",
      ],
      [
        "",
        "",
      ],
      [
        "熱が出始めるまでの 19 分 16 秒で、1.19 万倍になりました。平均すると、4 分 44 秒ごとに 10 倍です。",
        "In the 19 min 16 s before heat began to come out, they grew to 11,900 times what they were. On average, that is 10 times every 4 min 44 s.",
      ],
    ]
  `);
});

it('臨界の見込み。使った 2 点、位置、外れやすいわけ。立たないときは、そのわけ', () => {
  const guess = (rod: number, isWarmed: boolean): readonly string[] => written({ kind: 'guess', points: [{ rod: 1, goal: 1, warmth: 0 }, { rod: 0.505, goal: 4.44, warmth: 0 }], rod, isWarmed });
  expect([guess(0.443, false), guess(0.443, true), guess(-0.02, false), written({ kind: 'no-guess', why: 'warmth' }), written({ kind: 'no-guess', why: 'little' })]).toMatchInlineSnapshot(`
    [
      [
        "源と釣り合う量は、棒 100% で 1.00 倍、50.5% で 4.44 倍です。この 2 点から、臨界になる棒の位置は、44.3% という見込みになります。棒の効き目は、位置によって違います。臨界から遠いほど、見込みは外れやすくなります。",
        "The balance with the source is at 1.00 times with the rods at 100%, and at 4.44 times at 50.5%. From these two points, the reactor would become critical with the rods at about 44.3%. How strongly the rods act depends on where they are, so the farther from critical, the less reliable this estimate is.",
      ],
      [
        "源と釣り合う量は、棒 100% で 1.00 倍、50.5% で 4.44 倍です。この 2 点から、いまの水の温度で臨界になる棒の位置は、44.3% という見込みになります。棒の効き目は、位置によって違います。臨界から遠いほど、見込みは外れやすくなります。",
        "The balance with the source is at 1.00 times with the rods at 100%, and at 4.44 times at 50.5%. From these two points, the reactor would become critical with the rods at about 44.3%, at the present water temperature. How strongly the rods act depends on where they are, so the farther from critical, the less reliable this estimate is.",
      ],
      [
        "源と釣り合う量は、棒 100% で 1.00 倍、50.5% で 4.44 倍です。この 2 点からは、棒を全部抜いても届かない、という見込みになります。棒の効き目は、位置によって違います。臨界から遠いほど、見込みは外れやすくなります。",
        "The balance with the source is at 1.00 times with the rods at 100%, and at 4.44 times at 50.5%. From these two points, it would not become critical even with all the rods out. How strongly the rods act depends on where they are, so the farther from critical, the less reliable this estimate is.",
      ],
      [
        "水の温度が始めと違うので、臨界になる棒の位置の見込みは立ちません。この温度のまま、倍率が 1.1 倍以上変わる所まで棒を動かして落ち着かせると、立ちます。",
        "The water temperature differs from the start, so the critical rod position cannot be estimated. It can be, once the neutrons settle at another rod position where the multiple differs by 1.1 times or more, at this same temperature.",
      ],
      [
        "まだほとんど増えていないので、臨界になる棒の位置の見込みは立ちません。",
        "The neutrons have hardly risen yet, so the critical rod position cannot be estimated.",
      ],
    ]
  `);
});

it('温まった分。係数が 0 なら、反応度は動かないと書く', () => {
  const at = (warmth: Partial<Warmth>, isFlat = false): readonly string[] => written({ kind: 'warmth', warmth: { fuel: 0, water: 0, doppler: 0, moderator: 0, ...warmth }, rods: 2603.9 * PCM, total: 22.5 * PCM, isFlat });
  expect([at({ fuel: 8.6, water: 1.2, doppler: -21.5 * PCM, moderator: -24 * PCM }), at({ fuel: 0.04, water: -0.04 }), at({ fuel: 8.6, water: 1.2 }, true)]).toMatchInlineSnapshot(`
    [
      [
        "始めとの温度の差は、燃料が +8.6 ℃、水が +1.2 ℃ です。反応度は、制御棒 +2,603.9、ドップラー −21.5、減速材 −24.0 で、合わせて +22.5 pcm です。",
        "Compared with the start, the fuel is at +8.6 ℃ and the water at +1.2 ℃. Reactivity: rods +2,603.9, Doppler −21.5, moderator −24.0, which add up to +22.5 pcm.",
      ],
      [
        "始めとの温度の差は、まだ 0.1 ℃ より小さいままです。反応度は、制御棒 +2,603.9、ドップラー ±0.0、減速材 ±0.0 で、合わせて +22.5 pcm です。",
        "The temperatures are still less than 0.1 ℃ from the start. Reactivity: rods +2,603.9, Doppler ±0.0, moderator ±0.0, which add up to +22.5 pcm.",
      ],
      [
        "始めとの温度の差は、燃料が +8.6 ℃、水が +1.2 ℃ です。温度の係数がどちらも 0 なので、温度が変わっても、反応度は動きません（+22.5 pcm）。",
        "Compared with the start, the fuel is at +8.6 ℃ and the water at +1.2 ℃. Both temperature coefficients are 0, so the temperature does not change reactivity (+22.5 pcm).",
      ],
    ]
  `);
});

it('落ち着いている。使っていない行き先は書かない。小さい熱は、kW で書く', () => {
  const calm = (part: Partial<Readings>): readonly string[] => {
    const readings = { ...inspect(plant, initialState(plant)), ...part };
    return written({ kind: 'calm', readings, share: readings.power / plant.rated.power });
  };
  expect([calm({ power: 191.4e6, turbine: 0, dump: 191.6e6, electric: 0 }), calm({ power: 194e6, turbine: 30e6, dump: 164e6, electric: 10e6 }), calm({ power: 30e6, turbine: 30e6, dump: 0, electric: 10e6 }), calm({ power: 612e3, turbine: 600e3, dump: 12e3, electric: 200e3 })]).toMatchInlineSnapshot(`
    [
      [
        "落ち着いています。熱出力は 6.4%、反応度は −2,581.4 pcm です。出る熱の 191 MW と、2 次系の弁が逃がす熱の 192 MW が、釣り合っています。",
        "The reactor is steady. Thermal power is 6.4% and reactivity is −2,581.4 pcm. The heat made, 191 MW, balances the heat the dump valve lets out, 192 MW.",
      ],
      [
        "落ち着いています。熱出力は 6.5%、反応度は −2,581.4 pcm です。出る熱の 194 MW と、出ていく熱（タービン 30.0 MW、2 次系の弁 164 MW）が、釣り合っています。そのうち 10.0 MW が電気に、184 MW が捨てる熱になります。",
        "The reactor is steady. Thermal power is 6.5% and reactivity is −2,581.4 pcm. The heat made, 194 MW, balances the heat going out (turbine 30.0 MW, dump valve 164 MW). Of that, 10.0 MW becomes electricity and 184 MW is waste heat.",
      ],
      [
        "落ち着いています。熱出力は 1.0%、反応度は −2,581.4 pcm です。出る熱の 30.0 MW と、タービンが使う熱の 30.0 MW が、釣り合っています。そのうち 10.0 MW が電気に、20.0 MW が捨てる熱になります。",
        "The reactor is steady. Thermal power is 1.0% and reactivity is −2,581.4 pcm. The heat made, 30.0 MW, balances the heat the turbine uses, 30.0 MW. Of that, 10.0 MW becomes electricity and 20.0 MW is waste heat.",
      ],
      [
        "落ち着いています。熱出力は 0.020%、反応度は −2,581.4 pcm です。出る熱の 612 kW と、出ていく熱（タービン 600 kW、2 次系の弁 12.0 kW）が、釣り合っています。そのうち 200 kW が電気に、412 kW が捨てる熱になります。",
        "The reactor is steady. Thermal power is 0.020% and reactivity is −2,581.4 pcm. The heat made, 612 kW, balances the heat going out (turbine 600 kW, dump valve 12.0 kW). Of that, 200 kW becomes electricity and 412 kW is waste heat.",
      ],
    ]
  `);
});

it('起動の解説の辞書の、どの文も、上の例で 1 度は使う。使わない文は無い（GEN-04）', () => {
  for (const language of ['ja', 'en'] as const) expect([...SEEN[language]].sort()).toEqual(placesOf(TEXTS[language].startup.story).sort());
});
