// 沸騰水型の解説の文（UI-05・UI-22、GEN-04。設計書 7.9）。話題をじかに渡して、増える・減る、上がる・下がる、わけの言い回しを、2 つの言語で固定する
import { describe, expect, it } from 'vitest';
import type { BwrPlace, BwrTopic, Story, VoidCause } from '../../src/explain';
import { tellStory, TEXTS } from '../../src/text';
import { readable } from '../judge';
import { bwr } from './helpers';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';

const plant = bwr();
/** 話題 1 つの、日本語と英語の文 */
function written(topic: BwrTopic, of: BwrPlant = plant): readonly string[] {
  const story: Story<'bwr'> = { plant: of, headline: { kind: 'section', from: 0, to: 200, major: null }, topics: [topic], additions: [], others: [], omitted: 0 };
  readable(story);
  return [TEXTS.ja, TEXTS.en].map((text) => tellStory(story, text).topics[0] as string);
}
type Voids = Extract<BwrTopic, { kind: 'voids' }>;
type Bubbles = NonNullable<Voids['bubbles']>;
const voids = (bubbles: Partial<Bubbles>): BwrTopic => ({ kind: 'voids', pressure: null, bubbles: { from: 0.35, to: 0.36, flow: [1, 0.8], reasons: [], reactivity: null, ...bubbles } });

describe('圧力と泡（UI-22）', () => {
  it('圧力の向きと、わけと、逃がし弁', () => {
    const at = (from: number, to: number, isGaining: boolean | null, isRelieving = false) => written({ kind: 'voids', pressure: { from: from * 1e6, to: to * 1e6, isGaining, isRelieving }, bubbles: null });
    expect([at(7.03, 7.1, true), at(7.1, 7.03, false), at(7.8, 7.7, false, true), at(7.03, 7.1, null), at(7.1, 7.03, null)]).toMatchInlineSnapshot(`
      [
        [
          "炉心で出る蒸気が、弁から出ていく蒸気より多かったので、原子炉の圧力は 7.030 MPa から 7.100 MPa に上がりました。",
          "The core made more steam than went out through the turbine valve, so the reactor pressure rose from 7.030 MPa to 7.100 MPa.",
        ],
        [
          "炉心で出る蒸気が、弁から出ていく蒸気より少なかったので、原子炉の圧力は 7.100 MPa から 7.030 MPa に下がりました。",
          "The core made less steam than went out through the turbine valve, so the reactor pressure fell from 7.100 MPa to 7.030 MPa.",
        ],
        [
          "炉心で出る蒸気が、弁と逃がし弁から出ていく蒸気より少なかったので、原子炉の圧力は 7.800 MPa から 7.700 MPa に下がりました。",
          "The core made less steam than went out through the turbine valve and the relief valve, so the reactor pressure fell from 7.800 MPa to 7.700 MPa.",
        ],
        [
          "原子炉の圧力は 7.030 MPa から 7.100 MPa に上がりました。",
          "The reactor pressure rose from 7.030 MPa to 7.100 MPa.",
        ],
        [
          "原子炉の圧力は 7.100 MPa から 7.030 MPa に下がりました。",
          "The reactor pressure fell from 7.100 MPa to 7.030 MPa.",
        ],
      ]
    `);
  });

  it('わけの言い回し。量の向きと合わなければ、「動いた」と書く', () => {
    const clause = (cause: VoidCause, change: number, way: -1 | 0 | 1) => written(voids({ from: change > 0 ? 0.35 : 0.36, to: change > 0 ? 0.36 : 0.35, flow: way > 0 ? [0.8, 1] : [1, 0.8], reasons: [{ cause, change, way }] })).map((line) => line.replace(/^.*?[。.] ?(?=主に|This)/, ''));
    expect([clause('heat', 0.01, 1), clause('heat', -0.01, -1), clause('heat', 0.01, 0), clause('flow', 0.01, -1), clause('flow', -0.01, 1), clause('flow', 0.01, 0), clause('pressure', 0.01, -1), clause('pressure', -0.01, 1), clause('pressure', 0.01, 0), clause('late', 0.01, 0), clause('late', -0.01, 0)]).toMatchInlineSnapshot(`
      [
        [
          "主に、燃料から水に伝わる熱が増えたためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because more heat went from the fuel to the water (+1.00 points, rounded).",
        ],
        [
          "主に、燃料から水に伝わる熱が減ったためです（丸めた内訳で −1.00 ポイント）。",
          "This is mainly because less heat went from the fuel to the water (−1.00 points, rounded).",
        ],
        [
          "主に、燃料から水に伝わる熱が動いたためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because the heat from the fuel to the water changed (+1.00 points, rounded).",
        ],
        [
          "主に、再循環の流量が 100.0% から 80.0% に減ったためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because the recirculation flow fell from 100.0% to 80.0% (+1.00 points, rounded).",
        ],
        [
          "主に、再循環の流量が 80.0% から 100.0% に増えたためです（丸めた内訳で −1.00 ポイント）。",
          "This is mainly because the recirculation flow rose from 80.0% to 100.0% (−1.00 points, rounded).",
        ],
        [
          "主に、再循環の流量が動いたためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because the recirculation flow changed (+1.00 points, rounded).",
        ],
        [
          "主に、圧力が下がったためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because the pressure fell (+1.00 points, rounded).",
        ],
        [
          "主に、圧力が上がったためです（丸めた内訳で −1.00 ポイント）。",
          "This is mainly because the pressure rose (−1.00 points, rounded).",
        ],
        [
          "主に、圧力が動いたためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because the pressure changed (+1.00 points, rounded).",
        ],
        [
          "主に、少し前までの変化が遅れて出たためです（丸めた内訳で +1.00 ポイント）。",
          "This is mainly because earlier changes showed up late (+1.00 points, rounded).",
        ],
        [
          "主に、少し前までの変化が遅れて出たためです（丸めた内訳で −1.00 ポイント）。",
          "This is mainly because earlier changes showed up late (−1.00 points, rounded).",
        ],
      ]
    `);
  });

  it('同じ向きの 2 つ目と、逆向き', () => {
    const second = (cause: VoidCause, change: number, way: -1 | 0 | 1, isUp = true) => written(voids({ ...(isUp ? {} : { from: 0.36, to: 0.35 }), flow: way > 0 ? [0.8, 1] : [1, 0.8], reasons: [{ cause: 'late', change: isUp ? 0.02 : -0.02, way: 0 }, { cause, change, way }] })).map((line) => line.replace(/^.*?(ポイント）。|rounded\)\. )/, ''));
    expect([second('heat', 0.01, 1), second('heat', -0.01, -1), second('flow', 0.01, -1), second('flow', -0.01, 1, false), second('pressure', -0.01, 1), second('pressure', 0.01, -1, false), second('pressure', 0.01, 0)]).toMatchInlineSnapshot(`
      [
        [
          "燃料から水に伝わる熱が増えた分も、泡を増やしました（+1.00 ポイント）。",
          "The rise in heat from the fuel to the water also raised it (+1.00 points).",
        ],
        [
          "燃料から水に伝わる熱が減った分は、逆に、泡を減らしました（−1.00 ポイント）。",
          "The fall in heat from the fuel to the water lowered it instead (−1.00 points).",
        ],
        [
          "再循環の流量が 100.0% から 80.0% に減った分も、泡を増やしました（+1.00 ポイント）。",
          "The fall in recirculation flow from 100.0% to 80.0% also raised it (+1.00 points).",
        ],
        [
          "再循環の流量が 80.0% から 100.0% に増えた分も、泡を減らしました（−1.00 ポイント）。",
          "The rise in recirculation flow from 80.0% to 100.0% also lowered it (−1.00 points).",
        ],
        [
          "圧力が上がった分は、逆に、泡を減らしました（−1.00 ポイント）。",
          "The rise in pressure lowered it instead (−1.00 points).",
        ],
        [
          "圧力が下がった分は、逆に、泡を増やしました（+1.00 ポイント）。",
          "The fall in pressure raised it instead (+1.00 points).",
        ],
        [
          "圧力が動いた分も、泡を増やしました（+1.00 ポイント）。",
          "The change in pressure also raised it (+1.00 points).",
        ],
      ]
    `);
  });

  it('泡の増減と、反応度の増減は、別々に書く（3B-02）', () => {
    const effect = (to: number, reactivity: Bubbles['reactivity']) => written(voids({ to, reactivity }));
    expect([effect(0.36, -100e-5), effect(0.34, 100e-5), effect(0.36, 100e-5), effect(0.34, -100e-5), effect(0.36, 'none'), effect(0.36, null)]).toMatchInlineSnapshot(`
      [
        [
          "泡の割合は 35.00% から 36.00% に増えました。泡が増えた分は、反応度を 100.0 pcm 減らしました。",
          "The void fraction rose from 35.00% to 36.00%. More voids lowered reactivity by 100.0 pcm.",
        ],
        [
          "泡の割合は 35.00% から 34.00% に減りました。泡が減った分は、反応度を 100.0 pcm 増やしました。",
          "The void fraction fell from 35.00% to 34.00%. Fewer voids raised reactivity by 100.0 pcm.",
        ],
        [
          "泡の割合は 35.00% から 36.00% に増えました。泡が増えた分は、反応度を 100.0 pcm 増やしました。",
          "The void fraction rose from 35.00% to 36.00%. More voids raised reactivity by 100.0 pcm.",
        ],
        [
          "泡の割合は 35.00% から 34.00% に減りました。泡が減った分は、反応度を 100.0 pcm 減らしました。",
          "The void fraction fell from 35.00% to 34.00%. Fewer voids lowered reactivity by 100.0 pcm.",
        ],
        [
          "泡の割合は 35.00% から 36.00% に増えました。ボイド係数が 0 なので、泡の割合の変化は、反応度に影響しません。",
          "The void fraction rose from 35.00% to 36.00%. The void coefficient is 0, so changes in the void fraction do not affect reactivity.",
        ],
        [
          "泡の割合は 35.00% から 36.00% に増えました。",
          "The void fraction rose from 35.00% to 36.00%.",
        ],
      ]
    `);
  });
});

describe('熱出力の動き', () => {
  type Power = Extract<BwrTopic, { kind: 'power' }>;
  const leg = (part: 'void' | 'doppler', change: number): Power['leg'] => ({ reason: 'sign', move: 1, power: [1, 1.05], reactivity: [0, 5e-5], mover: { part, change, from: part === 'void' ? 0.3545 : 973.15, to: part === 'void' ? 0.3512 : 963.15 } });
  const extreme = { kind: 'peak', tick: 100, power: 1.05 } as const;
  /** 圧力と泡の話題と並べたときの、熱出力の文 */
  const told = (topics: readonly BwrTopic[]) => {
    const story: Story<'bwr'> = { plant, headline: { kind: 'section', from: 0, to: 200, major: null }, topics, additions: [], others: [], omitted: 0 };
    readable(story);
    return [TEXTS.ja, TEXTS.en].map((text) => tellStory(story, text).topics.filter((_, i) => topics[i]!.kind === 'power'));
  };
  it('泡がいちばん動かしたら、泡の割合の前と後を書く。「圧力と泡」に書いた区間の全体なら、繰り返さない', () => {
    const whole = (part: 'void' | 'doppler'): BwrTopic => ({ kind: 'power', leg: leg(part, 5e-5), extreme: null, half: null });
    const halves: readonly BwrTopic[] = [{ kind: 'power', leg: leg('void', 5e-5), extreme, half: 'before' }];
    expect([told([whole('void')]), told([voids({}), whole('void')]), told([voids({}), whole('doppler')]), told([...halves, voids({})])]).toMatchInlineSnapshot(`
      [
        [
          [
            "反応度が正（±0.0 → +5.0 pcm）なので、熱出力は 100.0% から 105.0% に上がりました。反応度を増やしたのは、主に泡（+5.0 pcm）です。泡の割合が 35.45% から 35.12% に減りました。",
          ],
          [
            "Reactivity is positive (±0.0 → +5.0 pcm), so thermal power rose from 100.0% to 105.0%. What raised reactivity was mainly the voids (+5.0 pcm). The void fraction fell from 35.45% to 35.12%.",
          ],
        ],
        [
          [
            "反応度が正（±0.0 → +5.0 pcm）なので、熱出力は 100.0% から 105.0% に上がりました。反応度を増やしたのは、主に泡（+5.0 pcm）です。",
          ],
          [
            "Reactivity is positive (±0.0 → +5.0 pcm), so thermal power rose from 100.0% to 105.0%. What raised reactivity was mainly the voids (+5.0 pcm).",
          ],
        ],
        [
          [
            "反応度が正（±0.0 → +5.0 pcm）なので、熱出力は 100.0% から 105.0% に上がりました。反応度を増やしたのは、主にドップラー（+5.0 pcm）です。燃料が 700.0 ℃ から 690.0 ℃ に冷えました。",
          ],
          [
            "Reactivity is positive (±0.0 → +5.0 pcm), so thermal power rose from 100.0% to 105.0%. What raised reactivity was mainly Doppler (+5.0 pcm). The fuel cooled from 700.0 ℃ to 690.0 ℃.",
          ],
        ],
        [
          [
            "途中（0.5 秒）で、熱出力は最大の 105.0% になりました。そこまでは、反応度が正（±0.0 → +5.0 pcm）なので、熱出力は 100.0% から 105.0% に上がりました。反応度を増やしたのは、主に泡（+5.0 pcm）です。泡の割合が 35.45% から 35.12% に減りました。",
          ],
          [
            "On the way (0.5 s), thermal power peaked at 105.0%. Before that: Reactivity is positive (±0.0 → +5.0 pcm), so thermal power rose from 100.0% to 105.0%. What raised reactivity was mainly the voids (+5.0 pcm). The void fraction fell from 35.45% to 35.12%.",
          ],
        ],
      ]
    `);
  });
});

describe('ほかの話題', () => {
  it('範囲の端', () => {
    expect((['prompt', 'fuel', 'pressure', 'depressurized'] as const).map((reason) => written({ kind: 'end', reason, pressure: reason === 'pressure' ? 8.62e6 : 5.9e6 }))).toMatchInlineSnapshot(`
      [
        [
          "反応度が、即発臨界の 650 pcm に届きました。その先の出力の跳ね上がりは、炉心を 1 点とみなすこの計算では見せられないので、ここで終わります。",
          "Reactivity reached prompt critical, 650 pcm. Beyond this, power would jump, and a model that treats the core as one point cannot show that. The calculation ends here.",
        ],
        [
          "燃料の平均の温度が、上限に決めた 1,500 ℃ に届きました。その先の燃料の様子は計算しないので、ここで終わります。",
          "The mean fuel temperature reached the limit set here, 1,500 ℃. What happens to the fuel beyond it is not calculated. The calculation ends here.",
        ],
        [
          "原子炉の圧力が 8.620 MPa になり、安全弁が開く圧力に届きました。安全弁の働きは計算していないので、ここで終わります。",
          "The reactor pressure reached 8.620 MPa, high enough to open the safety valves. They are not calculated, so the calculation ends here.",
        ],
        [
          "原子炉の圧力が 5.900 MPa まで下がりました。水と蒸気の性質の式を確かめた範囲から外れるので、ここで終わります。",
          "The reactor pressure fell to 5.900 MPa. The formulas for water and steam were not checked this low, so the calculation ends here.",
        ],
      ]
    `);
  });
  it('スクラム。条件と同じ数字になるなら、値を書かない', () => {
    const scram = (reason: 'power' | 'high-pressure' | 'manual', value: number | null, rod = 0.15, isScheduled = false) => written({ kind: 'scram', reason, isScheduled, value, rod, stage: rod === 1 ? 'entered' : rod === 0.15 ? 'waiting' : 'entering' });
    expect([scram('power', 1.183), scram('power', 1.18, 1), scram('high-pressure', 7.2914e6), scram('high-pressure', 7.29e6, 0.4), scram('manual', null), scram('manual', null, 0.9999, true)]).toMatchInlineSnapshot(`
      [
        [
          "核分裂の出力（118.3%）が 118.0% を超えたので、自動スクラムが働きました。これから、全部の制御棒が、下から入ります。いまの位置は、挿入 15.0% です。",
          "Fission power (118.3%) went over 118.0%, and the automatic scram acted. All the control rods are about to go in from below. They are 15.0% in now.",
        ],
        [
          "核分裂の出力が 118.0% を超えたので、自動スクラムが働きました。全部の制御棒が、下から入り切りました。",
          "Fission power went over 118.0%, and the automatic scram acted. All the control rods have gone all the way in from below.",
        ],
        [
          "原子炉の圧力（7.291 MPa）が 7.290 MPa を超えたので、自動スクラムが働きました。これから、全部の制御棒が、下から入ります。いまの位置は、挿入 15.0% です。",
          "The reactor pressure (7.291 MPa) went over 7.290 MPa, and the automatic scram acted. All the control rods are about to go in from below. They are 15.0% in now.",
        ],
        [
          "原子炉の圧力が 7.290 MPa を超えたので、自動スクラムが働きました。全部の制御棒が、下から入っている途中です。いまの位置は、挿入 40.0% です。",
          "The reactor pressure went over 7.290 MPa, and the automatic scram acted. All the control rods are on their way in from below. They are 40.0% in now.",
        ],
        [
          "手動でスクラムしました。これから、全部の制御棒が、下から入ります。いまの位置は、挿入 15.0% です。",
          "You scrammed the reactor by hand. All the control rods are about to go in from below. They are 15.0% in now.",
        ],
        [
          "予定の操作で、スクラムしました。全部の制御棒が、下から入っている途中です。いまの位置は、挿入 100.0% です。",
          "A scheduled operation scrammed the reactor. All the control rods are on their way in from below. They are 100.0% in now.",
        ],
      ]
    `);
  });
  it('逃がし弁', () => {
    const relief = (opened: number, closed: number, isOpen: boolean) => written({ kind: 'relief', opened, closed, isOpen });
    expect([relief(1, 0, true), relief(0, 1, false), relief(1, 1, false), relief(1, 1, true), relief(2, 1, true), relief(2, 2, false)]).toMatchInlineSnapshot(`
      [
        [
          "原子炉の圧力が 7.720 MPa を超えて、逃がし弁が開き始めました。圧力が高いほど大きく開き、7.720 MPa まで下がると閉じます。",
          "The reactor pressure went over 7.720 MPa and the relief valve started to open. It opens wider as the pressure rises, and closes when it falls to 7.720 MPa.",
        ],
        [
          "原子炉の圧力が 7.720 MPa まで下がって、逃がし弁が閉じました。",
          "The reactor pressure fell to 7.720 MPa and the relief valve closed.",
        ],
        [
          "原子炉の圧力が 7.720 MPa を超えて逃がし弁が開き、7.720 MPa まで下がって閉じました。",
          "The reactor pressure went over 7.720 MPa and the relief valve opened. It closed when the pressure fell to 7.720 MPa.",
        ],
        [
          "逃がし弁はいったん閉じましたが、原子炉の圧力がまた 7.720 MPa を超えて、開き始めました。",
          "The relief valve closed, but the reactor pressure went over 7.720 MPa again and it started to open.",
        ],
        [
          "逃がし弁が 2 回開きました。原子炉の圧力が 7.720 MPa を超えると開き始め、圧力が高いほど大きく開きます。いまは開いています。",
          "The relief valve opened 2 times. It starts to open when the reactor pressure goes over 7.720 MPa, and opens wider as the pressure rises. It is open now.",
        ],
        [
          "逃がし弁が 2 回開きました。原子炉の圧力が 7.720 MPa を超えると開き始め、圧力が高いほど大きく開きます。いまは閉じています。",
          "The relief valve opened 2 times. It starts to open when the reactor pressure goes over 7.720 MPa, and opens wider as the pressure rises. It is closed now.",
        ],
      ]
    `);
  });
  it('スクラムの後の、蒸気の行き先', () => {
    const steam = (route: 'turbine' | 'bypass' | 'closed', valve: number, destinations: readonly (readonly [BwrPlace, number])[], isFaint = false) => written({ kind: 'steam', route, valve, isFaint, destinations: destinations.map(([place, heat]) => ({ place, heat: heat * 1e6 })) });
    expect([
      steam('turbine', 0.8, [['turbine', 2400], ['fuel', -900], ['steam', -30]]),
      steam('bypass', 0.05, [['bypass', 150], ['relief', 40], ['water', 20], ['steam', 10], ['fuel', 5]]),
      steam('closed', 0, [['water', 2.3]], true),
      steam('closed', 0, [], true),
    ]).toMatchInlineSnapshot(`
      [
        [
          "弁の開きは 80.0% で、蒸気は、まだタービンへ流れています。いまの熱の行き先は、タービン 2,400 MW です。燃料にたまっていた熱が 900 MW、原子炉の蒸気にたまっていた熱が 30 MW 出ています。",
          "The turbine valve is 80.0% open, and steam still goes to the turbine. Heat now goes to the turbine (2,400 MW). Stored heat is coming out of the fuel (900 MW) and the reactor steam (30 MW).",
        ],
        [
          "弁の開きは 5.0% で、蒸気は、タービンを通さずに、復水器へ流しています。いまの熱の行き先は、復水器 150 MW、逃がし弁 40 MW、原子炉の水にたまる 20 MW、原子炉の蒸気にたまる 10 MW、燃料にたまる 5 MW です。",
          "The valve is 5.0% open, and steam goes to the condenser without passing through the turbine. Heat now goes to the condenser (150 MW), the relief valve (40 MW), storage in the reactor water (20 MW), storage in the reactor steam (10 MW) and storage in the fuel (5 MW).",
        ],
        [
          "弁の開きは 0.0% で、蒸気は、ほとんど出ていっていません。いまの熱の行き先は、原子炉の水にたまる 2.3 MW です。",
          "The valve is 0.0% open, and hardly any steam goes out. Heat now goes to storage in the reactor water (2.3 MW).",
        ],
        [
          "弁の開きは 0.0% で、蒸気は、ほとんど出ていっていません。熱の動きは、ごくわずか（0.1 MW 未満）です。",
          "The valve is 0.0% open, and hardly any steam goes out. Hardly any heat is moving (under 0.1 MW).",
        ],
      ]
    `);
  });
  it('まだ落ち着いていない所と、操作だけの記録', () => {
    expect([written({ kind: 'unsettled', place: 'steam', rate: 1.5e6 }), written({ kind: 'unsettled', place: 'water', rate: -1.5e6 }), written({ kind: 'pending', what: ['rods', 'flow', 'valve'] }), written({ kind: 'held', valve: 0.98765 })]).toMatchInlineSnapshot(`
      [
        [
          "まだ落ち着いていません。原子炉の蒸気に、毎秒 1.5 MJ の熱がたまっています。",
          "It is not steady yet. Heat is building up in the reactor steam at 1.5 MJ per second.",
        ],
        [
          "まだ落ち着いていません。原子炉の水にたまっていた熱が、毎秒 1.5 MJ ずつ減っています。",
          "It is not steady yet. The heat stored in the reactor water is falling at 1.5 MJ per second.",
        ],
        [
          "時間は進んでいないので、棒の位置と反応度と、再循環の流量と、タービンの弁の開きは、まだ変わっていません。",
          "No time has passed, so the rod position and the reactivity and the recirculation flow and the turbine valve opening have not changed yet.",
        ],
        [
          "タービンの弁を、いまの開き（98.77%）で止めました。",
          "The turbine valve stays where it is now (98.77% open).",
        ],
      ]
    `);
  });
  it('見どころ', () => {
    const since = (lesson: 'flow' | 'rods' | null, void_: number) => written({ kind: 'since', differences: [{ key: 'power', from: 1, to: 0.7 }], reactivity: { rods: 0, doppler: -void_, void: void_, total: 0 }, lesson });
    expect([since('flow', -1e-3), since('flow', 1e-3), since('rods', -1e-3), since(null, 0)]).toMatchInlineSnapshot(`
      [
        [
          "制御棒は始めと同じ位置のまま、再循環の流量で、熱出力が変わりました。泡が減らした反応度を、燃料が冷えて打ち消しています。始めと比べて、熱出力は 100.0% から 70.0% に変わりました。反応度は、制御棒 ±0.0、ドップラー +100.0、泡 −100.0 pcm が打ち消し合っています。",
          "The rods are where they were at the start, yet the recirculation flow has changed thermal power. The voids lowered reactivity, and cooler fuel cancels that out. Since the start, thermal power went from 100.0% to 70.0%. Reactivity cancels out: Rods ±0.0, Doppler +100.0, Voids −100.0 pcm.",
        ],
        [
          "制御棒は始めと同じ位置のまま、再循環の流量で、熱出力が変わりました。泡が増やした反応度を、燃料が温まって打ち消しています。始めと比べて、熱出力は 100.0% から 70.0% に変わりました。反応度は、制御棒 ±0.0、ドップラー −100.0、泡 +100.0 pcm が打ち消し合っています。",
          "The rods are where they were at the start, yet the recirculation flow has changed thermal power. The voids raised reactivity, and warmer fuel cancels that out. Since the start, thermal power went from 100.0% to 70.0%. Reactivity cancels out: Rods ±0.0, Doppler −100.0, Voids +100.0 pcm.",
        ],
        [
          "始めと違うのは、制御棒の位置だけです。加圧水型と違い、タービンの弁が圧力に合わせて動くので、熱出力は、始めの大きさに戻りきりません。始めと比べて、熱出力は 100.0% から 70.0% に変わりました。反応度は、制御棒 ±0.0、ドップラー +100.0、泡 −100.0 pcm が打ち消し合っています。",
          "Only the rod position differs from the start. Unlike in a pressurized water reactor, the turbine valve follows the pressure, so thermal power does not come all the way back to where it started. Since the start, thermal power went from 100.0% to 70.0%. Reactivity cancels out: Rods ±0.0, Doppler +100.0, Voids −100.0 pcm.",
        ],
        [
          "始めと比べて、熱出力は 100.0% から 70.0% に変わりました。",
          "Since the start, thermal power went from 100.0% to 70.0%.",
        ],
      ]
    `);
  });
});
