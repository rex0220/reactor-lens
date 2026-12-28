import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_HISTORY_LIMIT, inspect, type Readings, SECTION_LENGTHS } from '../src/engine';
import { moveThermal, thermalRates } from '../src/engine/thermal';
import { DECAY_GROUPS, DELAYED_GROUPS, PRESSURE_LIMIT, scramShare, TICKS_PER_SECOND, VOLUME_LIMIT } from '../src/engine/constants';
import { type SampleId, SAMPLES } from '../src/samples';
import { plantOf, type Settings, usualOf } from '../src/share/experiment';
import { FIGURES } from '../src/share/look';
import { LANGUAGES, type Language, TEXTS, tellStory } from '../src/text';
import * as f from '../src/text/format';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, type HelpTexts, README_URLS } from '../src/text/help';
import { createPlayer, type Player, SPEEDS } from '../src/ui/model/player';
import { rangeOf } from '../src/ui/model/plot';
import { createTeller } from '../src/ui/model/teller';
import { FAST_SAMPLE_IDS, TWELVE } from './helpers';
import { stepResponse } from './point-kinetics';

/**
 * 案内と README に書いた実験と、横軸の長さ。v1.0.0 の 4 つと、1 日まで。
 * キセノンとホウ素を計算する 3 つの実験と「2 日」は、案内を書き足すとき（設計書 6.13 の 5）に、ここも `SAMPLE_IDS` と `SPANS` の全部に戻す。
 */
const WRITTEN_IDS = FAST_SAMPLE_IDS;
const isWritten = (span: string): boolean => Number(span) <= 86_400;

// 使い方の案内の文と決まり（HLP-02・04、GEN-04〜07）と、README・LICENSE（REL-02）。docs/architecture.md 5.13。ダイアログは tests/ui/help.test.tsx。

const BOTH = Object.keys(LANGUAGES) as Language[];
const place = (name: string): string => fileURLToPath(new URL(`../${name}`, import.meta.url));

/** 文字だけを、鍵の道と組にして並べる。関数の文は、画面の名前ではないので入れない */
function stringsOf(value: unknown, path = ''): (readonly [path: string, text: string])[] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => stringsOf(inner, `${path}.${key}`));
}
const namesIn = (text: string): readonly string[] => helpParts(text).filter(({ kind }) => kind === 'name').map((part) => part.text);
const bare = (name: string): string => name.replace(/^[▶⏸■◀] | ▶$/g, '');

/** 画面の名前と、その鍵の道。記号は取る */
function screenNames(language: Language): ReadonlyMap<string, ReadonlySet<string>> {
  const names = new Map<string, Set<string>>();
  for (const [path, text] of stringsOf(TEXTS[language])) names.set(bare(text), (names.get(bare(text)) ?? new Set()).add(path));
  return names;
}
const NAMES: Readonly<Record<Language, ReadonlyMap<string, ReadonlySet<string>>>> = { ja: screenNames('ja'), en: screenNames('en') };

describe('案内の文（HLP-04、GEN-04）', () => {
  it('日本語と英語で、鍵と、行と手順の数がそろう。空の文と、使わない言葉が無い', () => {
    const [ja, en] = BOTH.map((language) => stringsOf(HELP_TEXTS[language]));
    expect(en!.map(([path]) => path)).toEqual(ja!.map(([path]) => path));
    expect(ja!.length).toBeGreaterThan(200);
    for (const [path, text] of [...ja!, ...en!]) {
      expect(text.trim(), path).not.toBe('');
      expect(text, path).not.toMatch(/モデル|見本|初めて(?!開)|唯一|\bmodels?\b|\bsamples?\b/i);
    }
    for (const [path, text] of en!) expect(text, path).not.toMatch(/[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/);
  });

  it.each(BOTH)('%s: [名前] は、どれも画面の文字と一字ずつ同じ', (language) => {
    const names = stringsOf(HELP_TEXTS[language]).flatMap(([path, text]) => namesIn(text).map((name) => ({ path, name })));
    expect(names.length).toBeGreaterThan(120);
    expect(names.filter(({ name }) => !NAMES[language].has(name))).toEqual([]);
  });

  it('対になる文は、画面の同じ項目を、漏れなく指す', () => {
    const [ja, en] = BOTH.map((language) => stringsOf(HELP_TEXTS[language]).map(([path, text]) => ({ path, marks: namesIn(text).map((name) => ({ name, keys: NAMES[language].get(name)! })) })));
    type Mark = (typeof ja & object)[number]['marks'][number];
    const alone = (from: readonly Mark[], others: readonly Mark[]): readonly string[] => from.filter(({ keys }) => !others.some((other) => [...keys].some((key) => other.keys.has(key)))).map(({ name }) => name);
    expect(ja!.flatMap(({ path, marks }, i) => [...alone(marks, en![i]!.marks), ...alone(en![i]!.marks, marks)].map((name) => `${path}: ${name}`))).toEqual([]);
  });

  it('印は閉じていて、見出しと題には無い', () => {
    for (const language of BOTH) {
      const all = stringsOf(HELP_TEXTS[language]);
      expect(all.filter(([, text]) => helpParts(text).some(({ kind, text: part }) => kind === 'text' && /[[\]]/.test(part)))).toEqual([]);
      const plain = all.filter(([path]) => /^\.(?:open|title|close|tabList|tabs|readme|newTab)\b|\.heading$/.test(path));
      expect(plain.length).toBeGreaterThan(20);
      expect(plain.filter(([, text]) => helpParts(text).some(({ kind }) => kind !== 'text'))).toEqual([]);
    }
  });

  it('並べて描くときに見分ける文が、重ならない', () => {
    for (const language of BOTH) {
      const { start, screen, moving, words, about } = HELP_TEXTS[language];
      const lists: readonly (readonly string[])[] = [
        start.steps.map(([action]) => action),
        start.notes,
        ...[[start.experiments], screen, moving, words, about].flatMap((sections) => [sections.map(({ heading }) => heading), ...sections.map(({ rows }) => rows.map(([name]) => name))]),
      ];
      for (const list of lists) expect(new Set(list).size).toBe(list.length);
    }
  });

  it('文を、印で部品に分ける。閉じていない印と、HTML の形は、ただの文字', () => {
    expect(helpParts('まず [Step]、次に [Run]。')).toEqual([
      { kind: 'text', text: 'まず ' },
      { kind: 'name', text: 'Step' },
      { kind: 'text', text: '、次に ' },
      { kind: 'name', text: 'Run' },
      { kind: 'text', text: '。' },
    ]);
    expect(['[名前', '<b>&amp;</b>', ''].map(helpParts)).toEqual([[{ kind: 'text', text: '[名前' }], [{ kind: 'text', text: '<b>&amp;</b>' }], []]);
  });

  it('くわしい説明は、画面の言語の README', () => {
    expect(BOTH.map((language) => README_URLS[language].replace('https://github.com/rex0220/reactor-lens/blob/main/', ''))).toEqual(['README.ja.md', 'README.md']);
  });
});

describe('案内の中身（HLP-02）', () => {
  it('タブは 5 つ。すべての実験の見どころが、選ぶ欄と同じ順にある', () => {
    expect(HELP_TABS).toHaveLength(5);
    for (const language of BOTH) {
      const { rows } = HELP_TEXTS[language].start.experiments;
      expect(rows.map(([name]) => name)).toEqual(WRITTEN_IDS.map((id) => `[${TEXTS[language].samples[id]}]`));
      expect(rows.filter(([, , look]) => look === undefined)).toEqual([]);
    }
  });

  it('画面の欄と操作を、すべて説明している', () => {
    for (const language of BOTH) {
      const t = TEXTS[language];
      const told = (sections: readonly HelpSection[]): ReadonlySet<string> => new Set(sections.flatMap(({ rows }) => rows.flatMap(([name]) => namesIn(name))));
      const shown = [t.story.title, ...Object.values(t.figures.names), t.changes.title, t.meters.title, ...Object.values(t.tabs.names)];
      expect(shown.filter((name) => !told(HELP_TEXTS[language].screen).has(name))).toEqual([]);
      const c = t.controls;
      const controls = [c.run, c.pause, c.step, c.stepBack, c.nextEvent, c.reset, c.speed, c.stopsAtEvents, c.before, c.rod, c.load, c.pump, c.autoScram, c.scram, t.changes.restore, t.changes.restart, t.share.copy];
      expect(controls.map(bare).filter((name) => !told(HELP_TEXTS[language].moving).has(name))).toEqual([]);
      const jumps = HELP_TEXTS[language].moving.flatMap(({ rows }) => rows).find(([name]) => namesIn(name).includes(c.before))!;
      expect(Object.values(c.landmarks).map(([name]) => name!).filter((name) => !namesIn(jumps[1]).includes(name))).toEqual([]);
      // 計測の 6 つ
      const { power, electric, reactivity, fuel, pressure, margin } = t.meters;
      const meters = HELP_TEXTS[language].screen.flatMap(({ rows }) => rows).find(([name]) => name === `[${t.meters.title}]`)!;
      expect(namesIn(meters[1]).slice(0, 6)).toEqual([power, electric, reactivity, fuel, pressure, margin]);
    }
  });

  it('学習用であること、是非を論じないこと、計算しない大事なものが書いてある（GEN-06・07、要件 4 章）', () => {
    const all = (language: Language): string => stringsOf(HELP_TEXTS[language].about).map(([, text]) => text).join('\n');
    for (const word of ['実在の原子炉の安全性の評価や、運転には使えません', '原子力発電の是非は論じません', '炉心の平均だけ', '制御棒の自動の調整', 'キセノンとホウ素', '炉心の傷みや、放射性物質の動きは計算しません', '実機の値ではありません']) expect(all('ja')).toContain(word);
    for (const word of ['cannot be used to judge the safety of a real reactor, or to run one', 'does not argue for or against nuclear power', 'Only the averages', 'Automatic rod control', 'Xenon and boron', 'Damage to the core and the movement of radioactive material are not calculated', 'not values of a real plant']) expect(all('en')).toContain(word);
    expect(HELP_TEXTS.ja.start.intro).toContain('実在の原子炉の安全性の評価や運転には使えません');
    expect(HELP_TEXTS.en.start.intro).toContain('cannot be used to judge the safety of a real reactor, or to run one');
  });

  it('「長い目で出力を決めるもの」に、3 つの断りが添えてある（5.13）', () => {
    for (const word of ['タービンが使う熱に合うところ', '2 つの係数を 0 にすると、落ち着きません', '[2 次系の弁] が熱を逃がしているとき', '温度は変わったままになります']) expect(HELP_TEXTS.ja.start.experiments.note).toContain(word);
    for (const word of ['matches the heat the turbine uses', 'With both coefficients at 0, it does not settle', 'the [Dump valve] lets heat out', 'the temperature stays changed']) expect(HELP_TEXTS.en.start.experiments.note).toContain(word);
  });
});

/** 再生を、終わるまで動かす。`Run` は止まらないので使えない */
const settle = (player: Player): void => {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 100_000) throw new Error('終わらない');
    player.advance(0.05, () => true);
  }
};
const playerOf = (sample: SampleId, changes: Partial<Settings> = {}): Player => {
  const player = createPlayer(plantOf(sample, { ...usualOf(sample), ...changes }));
  player.setAnimated(false);
  return player;
};
const act = (player: Player, go: (player: Player) => void): Player => {
  go(player);
  settle(player);
  return player;
};
const secondsOf = ({ record }: Player): number => record.state.tick / TICKS_PER_SECOND;
/** 画面に出す時刻の、秒の数 */
const timeOf = (player: Player): string => f.clock(secondsOf(player), TEXTS.ja.time).replace(/ 秒$/, '');
const read = ({ plant, record }: Player): Readings => inspect(plant, record.state);
/** 画面に出す、熱出力の割合 */
const power = (player: Player): string => f.percent(read(player).power / player.plant.rated.power, 1);
/** 次の 1 時間の目盛りまで進める。逃がし弁が開くと途中で止まるので、着くまでくり返す */
const nextHour = (player: Player): Player => {
  const goal = (Math.floor(secondsOf(player) / 3600) + 1) * 3600;
  for (let count = 0; secondsOf(player) < goal; count += 1) {
    if (count > 1000) throw new Error('進まない');
    act(player, (now) => now.nextEvent());
  }
  expect(secondsOf(player)).toBe(goal);
  return player;
};
/** その時刻まで進めたときの、画面に出す値 */
const until = (player: Player, seconds: number): Player => {
  act(player, (now) => now.setLength(1));
  for (let count = 0; secondsOf(player) < seconds; count += 1) {
    if (count > seconds * 2) throw new Error('進まない');
    act(player, (now) => now.step());
  }
  expect(secondsOf(player)).toBe(seconds);
  return player;
};

/** 解説の文を、続けたもの */
const storyOf = (player: Player, language: Language): string => Object.values(tellStory(createTeller(player).story, TEXTS[language])).flat().join('');

/** 文に書いた事実。どれも、製品の計算から求める */
interface Facts {
  readonly rod: { readonly at: number; readonly risen: string; readonly peakAt: string; readonly peak: string; readonly presses: number; readonly end: number; readonly settled: string; readonly water: readonly [string, string] };
  readonly noFeedback: { readonly at: string; readonly power: string };
  readonly load: { readonly early: string; readonly settled: string; readonly dumped: string };
  readonly pump: { readonly after: string; readonly scramAt: string; readonly mark: number; readonly decay: string; readonly share: string; readonly flow: string };
}
let facts: Facts;
/** 確かめた言葉。文と組にする */
const told: Record<Language, (readonly [text: string, word: string])[]> = { ja: [], en: [] };
type Pick = (texts: HelpTexts) => string;
const expectWords = (pick: Pick, ja: readonly string[], en: readonly string[]): void => {
  for (const [language, words] of [['ja', ja], ['en', en]] as const) {
    const text = pick(HELP_TEXTS[language]);
    for (const word of words) {
      expect(text).toContain(word);
      told[language].push([text, word]);
    }
  }
};
const step = (index: number): Pick => (texts) => texts.start.steps[index]!.join('\n');
const look = (index: number): Pick => (texts) => texts.start.experiments.rows[index]!.join('\n');
const rowOf = (tab: Exclude<(typeof HELP_TABS)[number], 'start'>, section: number, row: number): Pick => (texts) => texts[tab][section]!.rows[row]!.join('\n');
const noteOf = (tab: Exclude<(typeof HELP_TABS)[number], 'start'>, section: number): Pick => (texts) => texts[tab][section]!.note!;

beforeAll(() => {
  // 制御棒を少し抜く。案内の手順の 2〜7 と同じに動かす
  const rod = playerOf('rod-out-1');
  const first = read(rod);
  act(rod, (now) => now.nextEvent());
  const at = secondsOf(rod);
  // 「ここまでは、どの値も変わりません」
  for (const [key, value] of Object.entries(first)) if (typeof value === 'number') expect(Math.abs((read(rod)[key as keyof Readings] as number) - value)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(value)));
  act(rod, (now) => now.step());
  const risen = power(rod);
  expect([secondsOf(rod), read(rod).reactivity.total > 0]).toEqual([at + 1, true]);
  let presses = 0;
  while (secondsOf(rod) < at + 6) {
    act(rod, (now) => now.step());
    presses += 1;
  }
  const end = secondsOf(rod);
  // 山は、解説に書く文から読む
  const story = storyOf(rod, 'ja');
  const [, peakAt, peak] = /途中（([\d.]+) 秒）で、熱出力は最大の ([\d.]+%) になりました/.exec(story)!;
  // 戻って、同じ所へ進むと、同じ値
  const again = rod.record;
  act(rod, (now) => now.stepBack());
  expect(secondsOf(rod)).toBe(end - 1);
  const parts = [read(rod).reactivity];
  act(rod, (now) => now.step());
  expect(rod.record).toBe(again);
  // 制御棒は右、2 つは左。合計は、押すたびに 0 へ近づく
  for (let count = 0; count < 3; count += 1) {
    parts.push(read(rod).reactivity);
    act(rod, (now) => now.step());
  }
  for (const { rods, doppler, moderator } of parts) expect([rods > 0, doppler < 0, moderator < 0]).toEqual([true, true, true]);
  for (let i = 1; i < parts.length; i += 1) expect(Math.abs(parts[i]!.total)).toBeLessThan(Math.abs(parts[i - 1]!.total));
  // 10 倍で、1 分を過ぎるまで。合計は、山のときの 1 割より小さい
  rod.setSpeed(10);
  rod.setAnimated(true);
  rod.run();
  while (secondsOf(rod) <= 60) rod.advance(1 / 60, () => true);
  act(rod, (now) => now.pause());
  const { rods, doppler, moderator, total } = read(rod).reactivity;
  expect([rods > 0, doppler < 0, moderator < 0, Math.abs(total) < Math.abs(parts[0]!.total) / 10]).toEqual([true, true, true, true]);
  // 10 分の `Step` で、ちょうど 10 分。横軸が 10 分の波形に、始めからが入る
  rod.setAnimated(false);
  rod.setLength(600);
  act(rod, (now) => now.step());
  expect([secondsOf(rod), rangeOf(rod.record.state.tick, 600 * TICKS_PER_SECOND)]).toEqual([600, [0, 600 * TICKS_PER_SECOND]]);

  // 2 つの係数を 0 にした後
  const noFeedback = playerOf('rod-out-1', { doppler: 0, moderator: 0 });
  act(noFeedback, (now) => now.nextEvent());
  expect(secondsOf(noFeedback)).toBe(at);
  act(noFeedback, (now) => now.nextEvent());
  const scram = noFeedback.record.state.scram!;
  expect(scram.reason).toBe('power');

  // 負荷を急に減らす
  const load = playerOf('load-drop-1');
  const early = power(until(load, 120));
  expect(load.record.state.rod).toBe(load.recordAt(0).state.rod);
  const settled = [1, 2].map(() => power(nextHour(load)));
  expect(settled[0]).toBe(settled[1]);
  const deep = playerOf('steady-1');
  act(deep, (now) => now.control({ load: 0.7 }));
  const dumped = [1, 2].map(() => power(nextHour(deep)));
  expect(dumped[0]).toBe(dumped[1]);
  // 弁が逃がしているぶんが、負荷より大きいぶんと同じ
  expect(f.percent(0.7 + read(deep).dump / deep.plant.rated.power, 1)).toBe(dumped[0]);

  // ポンプが止まる
  const pump = playerOf('pump-stop-1');
  act(act(pump, (now) => now.nextEvent()), (now) => now.nextEvent());
  expect(pump.record.state.scram!.reason).toBe('low-flow');
  const [scramSeconds, scramAt] = [secondsOf(pump), timeOf(pump)];
  act(pump, (now) => now.setLength(1));
  act(pump, (now) => now.step());
  const mark = secondsOf(pump);
  nextHour(pump);
  const hour = read(pump);
  expect(hour.neutron).toBeLessThan(1e-4);
  facts = {
    rod: { at, risen, peakAt: peakAt!, peak: peak!, presses, end, settled: power(rod), water: [f.celsius(first.water, 1), f.celsius(read(rod).water, 1)] },
    noFeedback: { at: timeOf(noFeedback), power: f.percent(noFeedback.plant.definition.trips.power / 100, 1) },
    load: { early, settled: settled[0]!, dumped: dumped[0]! },
    pump: { after: (scramSeconds - 10).toFixed(2), scramAt, mark, decay: f.megawatts(hour.decayPower), share: f.percent(hour.decayPower / pump.plant.rated.power, 1), flow: f.percent(hour.flow, 1) },
  };
}, 60_000);

const DEFINITION = SAMPLES['steady-1'];
const count = (value: number): string => value.toLocaleString('en-US');
const { core, rods, primary, pressurizer, secondary, trips } = DEFINITION;
const EFFICIENCY = f.percent(secondary.electric / core.power, 1);
const WASTE = count(core.power - secondary.electric);

/** 文に書いた数の確かめ。最後に、確かめていない数が残らないことを見る */
const CHECKS: Readonly<Record<string, () => void>> = {
  '「はじめに」の手順（HLP-04）': () => {
    const { rod, noFeedback } = facts;
    const [heat, limit] = [`${count(core.power)} MWt`, noFeedback.power];
    expectWords(step(0), [`[熱出力] は ${heat}`, `${rod.at} 秒に入る予定の操作`], [`[Thermal power] is ${heat}`, `scheduled at ${rod.at} s`]);
    expectWords(step(1), [`${rod.at} 秒で止まります`], [`stops at ${rod.at} s`]);
    expectWords(step(2), ['[1 区間] の [1 秒]', `${rod.at + 1} 秒まで進みます`, `100.0% から ${rod.risen} に上がります`], ['[1 s] under [Section]', `goes on to ${rod.at + 1} s`, `from 100.0% to ${rod.risen}`]);
    expectWords(step(3), [`[Step] を ${rod.presses} 回`, `${rod.end} 秒まで進みます`, `途中の ${rod.peakAt} 秒に、最大の ${rod.peak} に`], [`[Step] ${rod.presses} more times`, `goes on to ${rod.end} s`, `at ${rod.peakAt} s, thermal power peaked at ${rod.peak}`]);
    expectWords(step(4), [`${rod.end - 1} 秒に戻ります`, `さっきの ${rod.end - 1} 秒と同じ`], [`goes back to ${rod.end - 1} s`, `as it was at ${rod.end - 1} s`]);
    expectWords(step(5), ['[速さ] の [10]', '1 分を過ぎたら', '左へ伸びる 2 つが', '[合計] は、0 の近くまで下がりました'], ['[10] under [Speed]', 'after 1 minute on the reactor clock', 'these two hold the power down', '[Total] has come down close to 0']);
    expect(rod.settled).toBe('100.0%');
    expectWords(step(6), ['[1 区間] の [10 分]', 'ちょうど 10 分まで', `熱出力は ${rod.settled} に戻り`, '横軸の [10 分]'], ['[10 min] under [Section]', 'exactly 10 minutes', `back at ${rod.settled}`, 'a time span of [10 min]']);
    expectWords(step(7), ['[減速材の係数] を 0 にして', '2 つの係数が出ます'], ['[Moderator coefficient] to 0', 'The two coefficients appear']);
    expectWords(step(8), ['を 2 回押します', `${noFeedback.at} 秒で止まります`, `核分裂の出力が ${limit} を超えて`], ['[Next event] twice', `stops at ${noFeedback.at} s`, `fission power went over ${limit}`]);
    expectWords(step(9), ['係数を 1 つずつ'], ['one at a time']);
  },
  '4 つの実験の見どころ': () => {
    const { rod, load, pump } = facts;
    const [all, electric] = [count(core.power), count(secondary.electric)];
    expect(WRITTEN_IDS).toHaveLength(4);
    expectWords((texts) => texts.start.experiments.heading, [`${WRITTEN_IDS.length} つの実験`], [`the ${WRITTEN_IDS.length} experiments`]);
    expect(DEFINITION.schedule).toEqual([]);
    expectWords(look(0), ['反応度は 0 のまま', `出る熱 ${all} MW のうち`, `電気になるのは ${electric} MW`, `残りの ${WASTE} MW`], ['reactivity stays at 0', `the ${all} MW of heat`, `${electric} MW becomes electricity`, `The other ${WASTE} MW`]);
    const [out, drop, stop] = [SAMPLES['rod-out-1'], SAMPLES['load-drop-1'], SAMPLES['pump-stop-1']];
    const [{ at, set }] = out.schedule as [{ at: number; set: { rod: number } }];
    expectWords(look(1), [`${at} 秒に`, `${out.start.rod}% から ${set.rod}% に`, `熱出力は ${rod.peak} まで上がりますが、${rod.settled} に戻ります`, `平均で ${rod.water[0]} から ${rod.water[1]} に`], [`At ${at} s`, `from ${out.start.rod}% to ${set.rod}%`, `rises to ${rod.peak}, but returns to ${rod.settled}`, `goes from ${rod.water[0]} to ${rod.water[1]}`]);
    const [{ at: dropAt, set: lowered }] = drop.schedule as [{ at: number; set: { load: number } }];
    expectWords(look(2), [`${dropAt} 秒に`, `100% から ${lowered.load}% に`, `始めから 2 分で ${load.early} まで下がり`, `やがて ${load.settled} で落ち着きます`], [`At ${dropAt} s`, `from 100% to ${lowered.load}%`, `falls to ${load.early} by 2 minutes from the start`, `settles at ${load.settled}`]);
    const stopAt = stop.schedule[0]!.at;
    expectWords(look(3), [`${stopAt} 秒に`, `${pump.after} 秒後に、流量が ${f.percent(trips.flow / 100, 1)} を下回って`, `1 時間後にまだ ${pump.decay} MW（定格の ${pump.share}）`, `定格の ${pump.flow} の流れ`], [`At ${stopAt} s`, `${pump.after} s later the flow goes under ${f.percent(trips.flow / 100, 1)}`, `an hour later decay heat still gives ${pump.decay} MW (${pump.share} of rated power)`, `${pump.flow} of the rated flow`]);
    expectWords((texts) => texts.start.experiments.note!, ['2 つの係数を 0 にすると', `70% に下げると、出力は ${load.dumped} です`], ['With both coefficients at 0', `at a load of 70%, power is ${load.dumped}`]);
  },
  '画面の見かたと、動かし方': () => {
    expectWords(rowOf('screen', 0, 2), ['0 から左右に', '[1 つ前の記録]'], ['left or right from 0']);
    const spans = (language: Language): readonly string[] => Object.entries(TEXTS[language].wave.spans).flatMap(([span, name]) => (isWritten(span) ? [`[${name}]`] : []));
    expectWords(rowOf('screen', 0, 3), [spans('ja').join('・')], [`${spans('en').slice(0, -1).join(', ')} or ${spans('en').at(-1)}`]);
    expectWords(noteOf('screen', 0), ['1 つ選びます', `ほかの ${FIGURES.length - 1} つは`], ['Choose one figure', 'The other two are shown small']);
    expect(FIGURES.length - 1).toBe(2);
    expectWords(rowOf('screen', 1, 3), ['0 や無しにすると'], ['Set one to 0']);
    expect(Object.keys(TEXTS.ja.compare.names)).toHaveLength(2);
    expectWords(rowOf('screen', 1, 4), ['比べ方は 2 通り'], ['There are 2 ways', 'the two reactors']);
    const { scramAt, mark } = facts.pump;
    expectWords(rowOf('moving', 0, 0), ['[1 区間]', `[1 秒] なら、${scramAt} 秒の次は ${mark} 秒`], ['[1 s]', `the step after ${scramAt} s ends at ${mark} s`]);
    expectWords(rowOf('moving', 0, 1), ['次の 1 時間の目盛り'], ['the next full hour']);
    const last = SPEEDS.at(-1)!;
    expectWords(rowOf('moving', 0, 3), [`実際の ${SPEEDS.map((speed) => `${speed} 倍`).join('、')}から`], [`${SPEEDS.slice(0, -1).join(', ')} or ${last} times real time`]);
    expectWords(noteOf('moving', 1), [`${count(DEFAULT_HISTORY_LIMIT)} 件`], [`latest ${count(DEFAULT_HISTORY_LIMIT)} records`]);
  },
  '原子炉のことば': () => {
    // 一定の値に保てば、やがて正は増え、負は減る。変わっている途中では、正のまま下がるところがある（P13・P25、1G-02）
    const lasting = [100, -100].map((pcm) => stepResponse(pcm / 1e5, core.delayedFraction / 1e5, 2e-5).lasting);
    const past = until(playerOf('rod-out-1'), 16);
    const [earlier, later] = [read(past), read(act(past, (now) => now.step()))];
    expect([lasting[0]! > 0, lasting[1]! < 0, later.reactivity.total > 0, later.power < earlier.power]).toEqual([true, true, true, true]);
    expectWords(rowOf('words', 0, 2), ['正の一定の値に保つと、出力はやがて増え続け', '負の一定の値に保つと、やがて減って', '変わっている途中では、正でも出力が下がる'], ['held at a constant positive value, power eventually keeps rising', 'held at a constant negative value, power eventually keeps falling', 'While reactivity is changing, power can fall even when reactivity is positive']);
    expectWords(rowOf('words', 0, 3), [`${1e5 / 1e4} 万分の 1`], [`1 pcm is one part in ${count(1e5)}`]);
    // 出るまでの遅れ（もとの寿命の平均）は、いちばん速い群が 1 秒足らず、いちばん遅い群が 1 分以上
    const lives = DELAYED_GROUPS.map(({ decay }) => 1 / decay);
    expect([Math.min(...lives) < 1, Math.max(...lives) > 60]).toEqual([true, true]);
    const share = `${core.delayedFraction / 1000}%`;
    expectWords(rowOf('words', 0, 4), ['1 秒足らずから 1 分以上', `全体の ${share}`], ['under 1 second to over 1 minute', `only ${share} of all neutrons`]);
    expectWords(rowOf('words', 0, 5), [`${core.delayedFraction} pcm に届いたとき`], [`reaches ${core.delayedFraction} pcm`]);
    const [doppler, moderator] = [core.doppler, core.moderator].map((value) => `−${-value} pcm`);
    expectWords(rowOf('words', 1, 3), ['1 ℃ 上がったとき', `ドップラーが ${doppler}、減速材が ${moderator}`], ['rises by 1 ℃', `${doppler} for Doppler and ${moderator} for the moderator`]);
    const [heat, electric] = [`${count(core.power)} MWt`, `${count(secondary.electric)} MWe`];
    expectWords(rowOf('words', 2, 0), [`熱出力が ${heat}、発電が ${electric}`], [`${heat} of thermal power and ${electric}`]);
    expectWords(rowOf('words', 2, 5), ['定格を 100% と'], ['The rated value is 100%']);
    const [open, close] = [pressurizer.reliefOpen, pressurizer.reliefClose].map((value) => `${value.toFixed(2)} MPa`);
    expectWords(rowOf('words', 2, 6), [`${open} に届くと`, `${close} まで下がると`], [`reaches ${open}`, `falls to ${close}`]);
    expectWords(rowOf('words', 2, 7), [`${secondary.dumpFrom} ℃ を超えると`], [`over ${secondary.dumpFrom} ℃`]);
    expectWords(rowOf('words', 2, 9), ['あと何 ℃'], []);
  },
  '計算していること': () => {
    // 案内の文は、v1.0.0 の実験の 3 つ。キセノンとホウ素の 2 つは、案内の文と一緒に足す（設計書 6.13 の 5）
    const { total: _, xenon: __, boron: ___, ...parts } = inspect(plantOf('steady-1'), playerOf('steady-1').record.state).reactivity;
    expectWords(rowOf('about', 1, 0), [`${Object.keys(parts).length} つの足し算`], [`The sum of ${Object.keys(parts).length} parts`]);
    expectWords(rowOf('about', 1, 1), ['炉心を 1 点とみなし', `${DELAYED_GROUPS.length} つの群`], ['treated as 1 point', `in ${DELAYED_GROUPS.length} groups`]);
    expectWords(rowOf('about', 1, 2), [`${DECAY_GROUPS.length} つの群`], [`${DECAY_GROUPS.length} groups`]);
    expectWords(rowOf('about', 1, 3), ['3 つの温度'], ['3 temperatures: the fuel, the primary water, and the secondary side']);
    expectWords(noteOf('about', 1), [`${1000 / TICKS_PER_SECOND} ミリ秒ずつ`], [`${1000 / TICKS_PER_SECOND} milliseconds at a time`]);
    expectWords(rowOf('about', 2, 5), [`熱の ${EFFICIENCY} が電気`], [`${EFFICIENCY} of the heat`]);
  },
  '計算の範囲の端': () => {
    const limit = `${count(core.fuelLimit)} ℃`;
    expectWords(rowOf('about', 3, 1), [f.pressure(PRESSURE_LIMIT)], [f.pressure(PRESSURE_LIMIT)]);
    expectWords(rowOf('about', 3, 2), [`残り ${VOLUME_LIMIT} m³`], [`Only ${VOLUME_LIMIT} m³`]);
    expectWords(rowOf('about', 3, 3), [`${core.delayedFraction} pcm に届いた`, '炉心を 1 点とみなす'], [`reaches ${core.delayedFraction} pcm`, 'the core as 1 point']);
    expectWords(rowOf('about', 3, 4), [limit], [limit]);
  },
  '出典のある値と、仮の値（GEN-05）': () => {
    expectWords(rowOf('about', 4, 0), [`${DELAYED_GROUPS.length} つの群`], [`the ${DELAYED_GROUPS.length} groups`]);
    // 表との差は、constants.test.ts で、1 日より先まで 2% 以内と確かめている
    expectWords(rowOf('about', 4, 1), ['1 日後まで、表との差は 2% より小さく'], ['Up to 1 day after shutdown, the difference from the table is under 2%']);
    const fall = 2.3;
    expect([scramShare(fall), scramShare(fall - 0.01) < 1]).toEqual([1, true]);
    expectWords(rowOf('about', 4, 2), [`平均の温度 ${core.fuelTemperature} ℃`, `${fall} 秒の落ち方`], [`temperature of ${core.fuelTemperature} ℃`, `its ${fall} s fall`]);
    expectWords(rowOf('about', 4, 3), [`${trips.highPressure} MPa と ${trips.lowPressure} MPa`, '出力 0 で待つとき'], [`at ${trips.highPressure} MPa and ${trips.lowPressure} MPa`, 'wait at 0 power']);
    expectWords(rowOf('about', 5, 0), [`割合 ${core.delayedFraction} pcm`, `係数 −${-core.moderator} pcm/K`, `効き目 ${count(rods.worth)} pcm`, `端から端まで ${rods.strokeTime} 秒`], [`neutrons, ${core.delayedFraction} pcm`, `coefficient, −${-core.moderator} pcm/K`, `an effect of ${count(rods.worth)} pcm`, `a speed of ${rods.strokeTime} s`]);
    // 高さは定義に無い。浮く力の割合を求めるときに決めた値で、設計書の付録 A.1 にある
    expect(readFileSync(place('docs/architecture.md'), 'utf8')).toContain('**仮の高さ** 10 m から');
    // 伝わる熱が無ければ、浮く力も無い。製品の計算では、浮く力のぶんだけ、半分になるまでが長い（1G-04）
    const pump = playerOf('pump-stop-1');
    const { plant } = pump;
    let falling = { fuel: 0, water: 0, steamSide: 0, flow: 1 };
    let ticks = 0;
    for (; falling.flow > 0.5; ticks += 1) falling = moveThermal(falling, thermalRates(plant, falling, { fuelToWater: 0, waterToSteam: 0, turbine: 0, dump: 0 }, 0, 0), plant.tickSeconds);
    const halving = Number((ticks * plant.tickSeconds).toFixed(1));
    act(pump, (now) => now.nextEvent());
    const stopping = secondsOf(pump);
    expect(until(pump, stopping + 1).record.state.controls.pump).toBe(false);
    expect([halving, read(until(pump, stopping + halving)).flow > 0.5]).toEqual([primary.coastdown, true]);
    expectWords(rowOf('about', 5, 1), [`熱容量 ${secondary.heatCapacity} MJ/K`, `浮く力が無いとして、ポンプを止めてから流量が半分になるまでの ${halving} 秒`, '高さ 10 m'], [`secondary side, ${secondary.heatCapacity} MJ/K`, `the ${halving} s for the flow to halve after the pump stops, without the lift of the warm water`, 'the height of 10 m']);
    const limits = [`${trips.power}%`, `${trips.flow}%`, `${count(core.fuelLimit)} ℃`] as const;
    expectWords(rowOf('about', 5, 4), [`出力 ${limits[0]} と流量 ${limits[1]}`, `上限 ${limits[2]}`], [`power of ${limits[0]} and at a flow of ${limits[1]}`, `limit of ${limits[2]}`]);
    const [[, low, high]] = TWELVE as [(typeof TWELVE)[number]];
    const change = `${Math.round((1 - low / core.fuelHeatCapacity) * 100)}%`;
    expect(high / core.fuelHeatCapacity).toBeCloseTo(1.2, 12);
    // 結末が変わらないことは、samples.test.ts と、`npm run test:full`（TST-03）で確かめている
    expectWords(noteOf('about', 5), [`など ${TWELVE.length} 個の値を、それぞれ ${change} 増減`, `${WRITTEN_IDS.length} つの実験の結末`], [`${TWELVE.length} values`, `raised or lowered by ${change}`, `the ${WRITTEN_IDS.length} experiments`]);
  },
};

/** 計算や決まりと関わらない、数の入った言い回し。題の印の中の名前と、文書の名前も入る */
const USUAL: Readonly<Record<Language, RegExp>> = {
  ja: /[12] 次[系側]|1 つ前の記録|1 つ前|1 つずつ|1 つだけ|\[1 区間\]|\[この値で、始めからやり直す\]|一覧|一定|一気に|一瞬|一度|一回り|LA-11534-T|ウラン 235|ANS-5\.1（1973）|DOC\(99\)8|IAPWS-IF97/g,
  en: /from the first screen|another experiment first|before this one|one at a time|the one just before|works once|at once|\btwo (?:buttons|reactors)|comes first|warms first|Set one to|Press one to|it is the button|run one|Use this one|LA-11534-T|uranium-235|ANS-5\.1 \(1973\)|DOC\(99\)8|IAPWS-IF97/gi,
};
const NUMBER: Readonly<Record<Language, RegExp>> = {
  ja: /[0-9]|[一二三四五六七八九十半倍]/,
  en: /[0-9]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|half|halve|once|twice|both)\b/i,
};
const restOf = (language: Language, text: string, words: readonly string[]): string => words.reduce((now, word) => now.replaceAll(word, ''), text).replace(USUAL[language], '');

describe('案内に書いた数（HLP-04）', () => {
  /** 済んだ確かめ。1 つだけ選んで動かしても、最後の確かめが成り立つようにする */
  const done = new Set<string>();
  const run = (name: string): void => {
    if (!done.has(name)) CHECKS[name]!();
    done.add(name);
  };
  it.each(Object.keys(CHECKS))('%s は、計算と決まりから求めた値と同じ', run);

  it('確かめていない数と、数の言葉が、文に残っていない', () => {
    Object.keys(CHECKS).forEach(run);
    for (const language of BOTH) {
      const left = stringsOf(HELP_TEXTS[language]).flatMap(([path, text]) => {
        const rest = restOf(language, text, told[language].filter(([whole]) => whole.includes(text)).map(([, word]) => word));
        return NUMBER[language].test(rest) ? [`${path}: ${rest}`] : [];
      });
      expect(left).toEqual([]);
    }
  });
});

describe('README と LICENSE（REL-02、GEN-04〜07）', () => {
  const README: Readonly<Record<Language, string>> = { ja: 'README.ja.md', en: 'README.md' };
  const readme = (language: Language): string => readFileSync(place(README[language]), 'utf8');
  const links = (text: string): readonly string[] => [...text.matchAll(/\]\(([^)\s]+(?:\([^)]*\))?[^)\s]*)\)|<(https:[^>]+)>/g)].map(([, inline, plain]) => (inline ?? plain)!);
  /** 文の組み立て。見出しの深さ、引用、箇条書き、表の行、写真が、同じ順に並ぶ */
  const shapeOf = (text: string): readonly string[] => text.split('\n').flatMap((line) => /^(?:#+|-|>|\||!)(?= |\[|-)/.exec(line)?.[0] ?? []);
  const sectionOf = (language: Language, index: number): string => readme(language).split(/^## /m)[index]!;

  it('2 つの言語で、組み立てと、リンクの先がそろう', () => {
    expect(shapeOf(readme('ja'))).toEqual(shapeOf(readme('en')));
    expect(shapeOf(readme('en')).length).toBeGreaterThan(40);
    const shared = (language: Language): readonly string[] => links(readme(language)).filter((link) => !/^README|^docs\/images\//.test(link));
    expect(shared('ja')).toEqual(shared('en'));
    expect(shared('en')).toContain('https://rex0220.github.io/reactor-lens/');
    expect(BOTH.map((language) => links(readme(language)).filter((link) => link.startsWith('README')))).toEqual([['README.md'], ['README.ja.md']]);
  });

  it('リポジトリの中へのリンクと、その言語の写真 2 枚が、実際にある', () => {
    for (const language of BOTH) {
      const inside = links(readme(language)).filter((link) => !link.startsWith('https:'));
      expect(inside.filter((link) => !existsSync(place(link)))).toEqual([]);
      expect(inside.filter((link) => link.startsWith('docs/images/'))).toEqual(['peak', 'settled'].map((name) => `docs/images/${name}-${language}.png`));
    }
  });

  it('学習用であることを、初めの段落のすぐ後に書く。是非を論じないことも書く（GEN-06・07）', () => {
    for (const [language, words] of [['ja', ['実際に起きた事故は扱いません', '原子力発電の是非は論じず']], ['en', ['accidents that have happened', 'does not argue for or against nuclear power']]] as const) {
      const blocks = readme(language).split('\n\n');
      expect([blocks[0], blocks[2]!.startsWith('Reactor Lens'), blocks[3]!.startsWith('> **')]).toEqual(['# Reactor Lens', true, true]);
      expect(blocks[3]!.replaceAll('**', '')).toContain(HELP_TEXTS[language].about[0]!.rows[0]![1]);
      for (const word of words) expect(blocks[3]).toContain(word);
    }
  });

  it('実験と、画面の名前は、画面の文字と同じ。使わない言葉が無い', () => {
    for (const language of BOTH) {
      const text = readme(language).replaceAll(/```[\s\S]*?```/g, '').replaceAll(/`src\/[a-z]+\/`/g, '').replaceAll('src/samples/', '');
      const rows = sectionOf(language, 2).split('\n').filter((line) => /^\| (?!実験 |Experiment )/.test(line));
      expect(rows.map((line) => line.split(' | ')[0]!.slice(2))).toEqual(WRITTEN_IDS.map((id) => TEXTS[language].samples[id]));
      const names = [...text.matchAll(/`([^`/]+)`/g)].map(([, name]) => name!).filter((name) => name !== '?');
      expect(names.length).toBeGreaterThan(5);
      expect(names.filter((name) => !NAMES[language].has(name))).toEqual([]);
      expect([...text.matchAll(/「([^」]+)」|“([^”]+)”/g)].map(([, ja, en]) => ja ?? en)).toEqual([HELP_TEXTS[language].tabs.about]);
      expect(text).not.toMatch(/モデル|見本|初めて|唯一|\bmodels?\b|\bsamples?\b|for the first time|the only\b/i);
    }
  });

  it('書いた数は、計算と決まりから求めた値と同じで、確かめていない数が無い', () => {
    const { rod, load, pump } = facts;
    const [all, electric, limit, records] = [count(core.power), count(secondary.electric), `${count(core.fuelLimit)} ℃`, count(DEFAULT_HISTORY_LIMIT)];
    expect([FIGURES.length, WRITTEN_IDS.length]).toEqual([3, 4]);
    expect(SAMPLES['load-drop-1'].schedule[0]!.set.load).toBe(90);
    const lengths = (language: Language): readonly string[] => SECTION_LENGTHS.map((length) => TEXTS[language].controls.lengths[length]);
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [
        `選んだ長さ（${lengths('ja').join('、')}）`, `実際の ${SPEEDS[0]} 倍から ${SPEEDS.at(-1)} 倍`, `新しいほうから ${records} 件`, `${FIGURES.length} つの図`, `${WRITTEN_IDS.length} つの実験`,
        `少し抜いて ${rod.end - rod.at} 秒後の画面`, `熱出力が ${rod.peak} で山`, '始めから 10 分の画面', '100% に戻るまで',
        `出る熱 ${all} MW と`, '反応度は 0 のまま', `電気になるのは ${electric} MW で、残りの ${WASTE} MW`, `熱出力は ${rod.peak} まで上がる`, `${rod.settled} に戻る`, '負荷を 90% に下げると', `熱出力も ${load.settled} まで`, `${pump.after} 秒後にスクラム`, `1 時間後にまだ ${pump.decay} MW の崩壊熱`,
        '炉心は 1 点と', `タービンが使う熱の ${EFFICIENCY}`, `反応度が ${core.delayedFraction} pcm に`, `平均の温度が ${limit}`, `遅発中性子の ${DELAYED_GROUPS.length} つの群`, `崩壊熱の ${DECAY_GROUPS.length} つの群`, '出力 0 で待つとき', 'Node.js 22.12 以上（23 と 25 を除く）',
      ],
      en: [
        `the length you choose (${lengths('en').slice(0, -1).join(', ')} or ${lengths('en').at(-1)})`, `at ${SPEEDS[0]} to ${SPEEDS.at(-1)} times real time`, `last ${records} records`, 'Compare three figures', 'Four experiments',
        `The screen ${rod.end - rod.at} seconds after`, `peaked at ${rod.peak}`, 'The same experiment at 10 minutes', 'returning to 100%',
        `The ${all} MW of heat`, 'reactivity stays at 0', `${electric} MW becomes electricity, and the other ${WASTE} MW`, `rises to ${rod.peak}`, `power returns to ${rod.settled}`, 'goes down to 90%', `falls to ${load.settled} too`, `scrams ${pump.after} s later`, `after 1 hour decay heat still gives ${pump.decay} MW`,
        'The core is treated as 1 point', `set to ${EFFICIENCY} of the heat`, `reactivity reaches ${core.delayedFraction} pcm`, `temperature reaches ${limit}`, `the ${DELAYED_GROUPS.length} groups of delayed neutrons`, `The ${DECAY_GROUPS.length} groups of decay heat`, 'waits at 0 power', 'Node.js 22.12 or later, except 23 and 25',
      ],
    };
    /** 数と関わらない言い回しと、題名や文書の名前 */
    const usual: Readonly<Record<Language, RegExp>> = {
      ja: /Z80|1 命令ずつ|1 ビートずつ|1 つ戻れます|表 E-I|10\.2 節|1\.2 節|付録 2|付録 A\.1|値の一つ一つ|一覧/g,
      en: /Z80|one (?:instruction|beat) at a time|first steps|one by one|(?:press|`) (?=`Step Back` once)|`Step Back` once|appendix 2|appendix A\.1|section (?:10|1)\.2|both in Japanese/g,
    };
    for (const language of BOTH) {
      const text = readme(language).replaceAll(/```[\s\S]*?```/g, '').replaceAll(/\]\([^)\s]+(?:\([^)]*\))?[^)\s]*\)|<https:[^>]+>/g, ']');
      for (const word of words[language]) expect(text, word).toContain(word);
      const left = text.split('\n').map((line) => restOf(language, line, words[language]).replace(usual[language], '')).filter((line) => NUMBER[language].test(line));
      expect(left).toEqual([]);
    }
  });

  it('仮の値があることと、計算しない大事なものを書く（GEN-05・HLP-02）', () => {
    for (const word of ['桁を合わせた**仮の値**', '実在の原子炉を再現したものではありません', '制御棒を自動で動かすしくみは、計算していません', 'キセノンとホウ素は、入れていません', '炉心の傷みや、放射性物質の動きは計算しません', '見やすくした模式です']) expect(sectionOf('ja', 3)).toContain(word);
    for (const word of ['**placeholder values** of the right size', 'does not reproduce a real reactor', 'Automatic rod control is not calculated', 'Xenon and boron are not included', 'damage to the core or the movement of radioactive material, is not calculated', 'schematic']) expect(sectionOf('en', 3)).toContain(word);
    // 出典のリンクは、値の表に 6 つ
    const sources = links(sectionOf('ja', 4)).filter((link) => link.startsWith('https:'));
    expect(new Set(sources).size).toBe(6);
    for (const name of ['LA-11534-T', 'ANS-5.1', 'NEA/NSC/DOC(99)8', 'NRC', 'IAPWS-IF97']) for (const language of BOTH) for (const text of [sectionOf(language, 4), stringsOf(HELP_TEXTS[language].about[4]).join()]) expect(text).toContain(name);
  });

  it('Node.js の版と、ライセンス', () => {
    const { engines, license } = JSON.parse(readFileSync(place('package.json'), 'utf8')) as { engines: { node: string }; license: string };
    expect([engines.node, license]).toEqual(['^22.12.0 || ^24.0.0 || >=26.0.0', 'MIT']);
    expect(readFileSync(place('LICENSE'), 'utf8')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 rex0220\n/);
  });
});
