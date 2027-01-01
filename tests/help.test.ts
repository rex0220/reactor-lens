import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { BORON_RANGE, createSession, DEFAULT_HISTORY_LIMIT, type PlantDefinition, type Readings, SECTION_LENGTHS, type State } from '../src/engine/pwr-only';
import { initialState, inspect } from '../src/engine';
import { DEPRESSURIZED, SAFETY_PRESSURE } from '../src/engine/bwr/constants';
import { SCRAM_TIME, travelIn } from '../src/engine/bwr/rods';
import { BWR_CONTROL_RANGES } from '../src/engine/definition/bwr-ranges';
import { compilePlant } from '../src/engine/definition/compile';
import { moveThermal, thermalRates } from '../src/engine/thermal';
import { DECAY_GROUPS, DELAYED_GROUPS, PRESSURE_LIMIT, scramShare, TICKS_PER_SECOND, VOLUME_LIMIT } from '../src/engine/constants';
import { type PwrSampleId as SampleId, SAMPLE_IDS, SAMPLES } from '../src/samples';
import { plantOf, type Settings, usualOf } from '../src/share/experiment';
import { FIGURES, firstLookOf, type Look, wavesOf } from '../src/share/look';
import { LANGUAGES, type Language, TEXTS, tellStory } from '../src/text';
import * as f from '../src/text/format';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, type HelpTexts, README_URLS } from '../src/text/help';
import { createPlayer, SPEEDS } from '../src/ui/model/player';
import { rangeOf } from '../src/ui/model/plot';
import { createTeller } from '../src/ui/model/teller';
import { type AutoFacts, autoFacts } from './auto-help-facts';
import { type BwrFacts, bwrFacts } from './bwr/help-facts';
import { TWELVE as BWR_TWELVE } from './bwr/helpers';
import { AUTO_SAMPLE_IDS, FAST_SAMPLE_IDS, SLOW_SAMPLE_IDS, type SlowSampleId, STARTUP_SAMPLE_IDS, TWELVE } from './helpers';
import { quickly } from './jump';
import { stepResponse } from './point-kinetics';
import type { Player } from './pwr';
import { type StartupFacts, startupFacts } from './startup-help-facts';

// 使い方の案内の文と決まり（HLP-02・04〜08、GEN-04〜07）と、README・LICENSE（REL-02）。docs/architecture.md 5.13・7.11・8.11・9.11。ダイアログは tests/ui/help.test.tsx。

const BOTH = Object.keys(LANGUAGES) as Language[];
const TYPES = ['pwr', 'bwr'] as const;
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
        ...[TYPES.map((type) => start.experiments[type]), screen, moving, words, about].flatMap((sections) => [sections.map(({ heading }) => heading), ...sections.map(({ rows }) => rows.map(([name]) => name))]),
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
    for (const language of BOTH) for (const type of TYPES) {
      const { rows } = HELP_TEXTS[language].start.experiments[type];
      expect(rows.map(([name]) => name)).toEqual(SAMPLE_IDS[type].map((id) => `[${TEXTS[language].samples[id]}]`));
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
      const controls = [c.run, c.pause, c.step, c.stepBack, c.nextEvent, c.reset, c.speed, c.stopsAtEvents, c.before, c.rod, c.load, c.pump, c.autoScram, c.scram, t.bwr.controls.short.flow, t.bwr.controls.regulator, t.bwr.controls.short.valve, t.changes.restore, t.changes.restart, t.share.copy];
      expect(controls.map(bare).filter((name) => !told(HELP_TEXTS[language].moving).has(name))).toEqual([]);
      const jumps = HELP_TEXTS[language].moving.flatMap(({ rows }) => rows).find(([name]) => namesIn(name).includes(c.before))!;
      expect(Object.values(c.landmarks).map(([name]) => name!).filter((name) => !namesIn(jumps[1]).includes(name))).toEqual([]);
      // 計測の 6 つ。沸騰水型は、終わりの 2 つが違う（UI-20）
      const { power, electric, reactivity, fuel, pressure, margin } = t.meters;
      const meters = HELP_TEXTS[language].screen.flatMap(({ rows }) => rows).find(([name]) => name === `[${t.meters.title}]`)!;
      expect(namesIn(meters[1]).slice(0, 8)).toEqual([power, electric, reactivity, fuel, pressure, margin, t.bwr.meters.pressure, t.bwr.meters.void]);
      // 起動では、6 つ目が替わり、反応度の下に、10 倍になるまでの時間が出る（UI-26）
      expect(new Set(namesIn(meters[1]).slice(8, 11))).toEqual(new Set([margin, t.startup.meters.times, reactivity]));
      // 自動の調整を計算する実験でも、6 つ目が替わる（UI-30）
      expect(new Set(namesIn(meters[1]).slice(11, 13))).toEqual(new Set([margin, t.meters.water]));
    }
  });

  it('学習用であること、是非を論じないこと、計算しない大事なものが書いてある（GEN-06・07、要件 4 章）', () => {
    const all = (language: Language): string => stringsOf(HELP_TEXTS[language].about).map(([, text]) => text).join('\n');
    for (const word of ['実在の原子炉の安全性の評価や、運転には使えません', '原子力発電の是非は論じません', '炉心の平均だけ', 'ほかの実験での、制御棒の自動の調整', '加圧水型の 5 つの実験のキセノンとホウ素', '炉心の傷みや、放射性物質の動きは計算しません', '実機の値ではありません']) expect(all('ja')).toContain(word);
    for (const word of ['cannot be used to judge the safety of a real reactor, or to run one', 'does not argue for or against nuclear power', 'Only the averages', 'Automatic rod control in the other experiments', 'Xenon and boron in 5 PWR experiments', 'Damage to the core and the movement of radioactive material are not calculated', 'not values of a real plant']) expect(all('en')).toContain(word);
    expect(HELP_TEXTS.ja.start.intro).toContain('実在の原子炉の安全性の評価や運転には使えません');
    expect(HELP_TEXTS.en.start.intro).toContain('cannot be used to judge the safety of a real reactor, or to run one');
  });

  it('キセノンとホウ素の、ことばと、計算していないものが書いてある（HLP-05、PHY-16）', () => {
    const namesOf = (language: Language, tab: 'words' | 'about', section: number): readonly string[] => HELP_TEXTS[language][tab][section]!.rows.map(([name]) => name);
    expect(namesOf('ja', 'words', 2)).toEqual(['ヨウ素とキセノン', 'ヨウ素の谷', 'ホウ素', '棒を全部抜いたときの反応度']);
    expect(namesOf('en', 'words', 2)).toEqual(['Iodine and xenon', 'Iodine pit', 'Boron', 'Reactivity with all rods out']);
    expect(namesOf('ja', 'about', 2)).toEqual(expect.arrayContaining(['サマリウム', 'キセノンの片寄り', 'ホウ素の濃さと係数', 'ホウ素の混ざり方', '燃料の燃え進み']));
    expect(namesOf('en', 'about', 2)).toEqual(expect.arrayContaining(['Samarium', 'Xenon on one side of the core', 'Boron and the coefficients', 'How boron mixes', 'Fuel burnup']));
    expect(HELP_TEXTS.ja.words[2]!.rows[3]![1]).toContain('実際に全部抜いてよい、という意味ではありません');
    expect(HELP_TEXTS.en.words[2]!.rows[3]![1]).toContain('does not mean that pulling all of them out is acceptable');
    // 計算する実験と、しない実験の名前を、漏れなく並べる
    for (const language of BOTH) {
      const marked = (ids: readonly SampleId[]): readonly string[] => ids.map((id) => TEXTS[language].samples[id]);
      const [reactivity, others] = [HELP_TEXTS[language].about[1]!.rows[0]![1], HELP_TEXTS[language].about[2]!.rows[2]![1]];
      expect([namesIn(reactivity), [...new Set(namesIn(others))]]).toEqual([marked([...SLOW_SAMPLE_IDS, 'auto-night-1']), marked([...FAST_SAMPLE_IDS, 'auto-step-1'])]);
    }
  });

  it('「温度が変わったまま」は、キセノンを計算しない実験のことだと、先に断る。計算する実験では、始めより低くなることもある（2G-05）', () => {
    const [water, low] = [facts.day.start, facts.day.low].map(Number.parseFloat) as [number, number];
    expect(low).toBeLessThan(water);
    const [ja, en] = BOTH.map((language) => [HELP_TEXTS[language].start.experiments.pwr.note!, HELP_TEXTS[language].about[2]!.rows[1]![1], readFileSync(place(README_URLS[language].split('/').at(-1)!), 'utf8')]);
    for (const text of ja!) expect(text).toMatch(/キセノンを計算しない実験で[^。]*温度[はが][^。]*ままになります。キセノンも計算する実験では、そこから、何時間もかけて/);
    for (const text of en!) expect(text).toMatch(/in the experiments that do not calculate xenon, the temperature stays [^.]*\. In those that do, it then moves/i);
    for (const text of ja!.slice(1)) expect(text).toContain('始めより低くなることもあります');
    for (const text of en!.slice(1)) expect(text).toContain('can go below where it started');
  });

  it('沸騰水型の、ことばと、計算していないものが書いてある（HLP-06）', () => {
    const names = (language: Language, tab: 'words' | 'about', heading: RegExp): readonly string[] => HELP_TEXTS[language][tab].find((section) => heading.test(section.heading))!.rows.map(([name]) => name);
    expect(names('ja', 'words', /^沸騰水型/)).toEqual(['沸騰水型', '泡の割合', 'ボイド係数', '再循環の流量', '圧力の調整', '逃がし弁', '復水器への弁']);
    expect(names('en', 'words', /boiling/)).toEqual(['Boiling water reactor', 'Void fraction', 'Void coefficient', 'Recirculation flow', 'Pressure control', 'Relief valve', 'Bypass valve']);
    expect(names('ja', 'about', /^沸騰水型/)).toEqual(['水位と給水', '止めた後の冷やし方', '泡の場所による違い', 'ボイド係数の変わり方', '圧力の波', 'タービンの弁の急な閉まり', '流量が少ないときの、出力の揺れ']);
    expect(names('en', 'about', /boiling/)).toEqual(['Water level and feedwater', 'Cooling after shutdown', 'Voids from place to place', 'How the void coefficient changes', 'Pressure waves', 'A sudden closing of the turbine valve', 'Swings in power at low flow']);
    const all = (language: Language): string => stringsOf(HELP_TEXTS[language].about).map(([, text]) => text).join('\n');
    // 入る水の温度と、キセノンも。試験に合わせた値が、式の証拠にはならないことも
    for (const word of ['いつも同じ温度で入る', '炉心に入る水の温度の変化も、入れていません', '沸騰水型のキセノンとホウ素', '合っていることは、式が正しい証拠にはなりません']) expect(all('ja')).toContain(word);
    for (const word of ['always at the same temperature', 'The change in temperature of the water entering the core', 'Xenon and boron in the BWR', 'A good fit does not prove that the formulas are right']) expect(all('en')).toContain(word);
  });

  it('起動の、ことばと、計算していないものが書いてある。どの実験も定格から始まる、とは読めない（HLP-07）', () => {
    const names = (language: Language, tab: 'words' | 'about', heading: RegExp): readonly string[] => HELP_TEXTS[language][tab].find((section) => heading.test(section.heading))!.rows.map(([name]) => name);
    expect(names('ja', 'words', /^起動/)).toEqual(['起動', '中性子の源', '中性子の倍率', '10 倍になるまでの時間', '臨界になる棒の位置の見込み']);
    expect(names('en', 'words', /startup/)).toEqual(['Startup', 'Neutron source', 'Neutron multiple', 'Time to grow 10 times', 'Estimated rod position for criticality']);
    expect(names('ja', 'about', /^起動/)).toEqual(['室温からの昇温', '約 10% から定格までの上げ方', '沸騰水型の起動', 'ポンプの熱', '起動のときのキセノンとホウ素', '中性子の源の強さ', '停止用の棒', '止まった直後の再起動']);
    expect(names('en', 'about', /startup/)).toEqual(['Heating up from room temperature', 'From about 10% to rated power', 'Startup of a boiling water reactor', 'Heat from the pump', 'Xenon and boron during startup', 'Strength of the neutron source', 'Shutdown rods', 'Restarting soon after a scram']);
    // 計算では決まらない言い切りは、文のまま比べる
    const [notes, words, screen] = [(name: string) => rowOf('about', 3, name), (name: string) => rowOf('words', 0, name), (name: string, section = 0) => rowOf('screen', section, name)];
    const fixed: readonly (readonly [Pick, string, string])[] = [
      [look(7), '高温で止まっている原子炉から始まります', 'Starts from a reactor that is shut down but hot'],
      [look(8), '[臨界に近づける] と同じ状態から始まります', 'Starts from the same state as [Approach criticality]'],
      [notes('沸騰水型の起動'), '起動を計算するのは、加圧水型だけ', 'calculated for the pressurized water reactor only'],
      [notes('起動のときのキセノンとホウ素'), '崩壊熱とキセノンは無いとみなします', 'there is no decay heat and no xenon'],
      [notes('中性子の源の強さ'), 'いつも一定とします', 'It is always the same'],
      [notes('停止用の棒'), '起動の前に、抜いてあるとします', 'They are taken to be out before the startup'],
      [notes('止まった直後の再起動'), 'そこから起動し直すことは、扱いません', 'Starting up again from there is left out'],
      // 臨界でなくても、源と釣り合えば、増えも減りもしない。反応度が負でも、源と釣り合う量より少なければ、増える
      [words('臨界'), '中性子の源に頼らずに、増えも減りもしないで続く状態', 'neither grows nor shrinks, without help from a neutron source'],
      [words('臨界'), '臨界の手前でも、源があれば、中性子は、源と釣り合う量で落ち着きます。見分けるのは、反応度が 0 か、負かです', 'Below critical, if there is a source, the neutrons settle where they balance it. To tell which it is, see whether reactivity is 0 or negative'],
      [words('反応度'), '減っていく先は 0 ではなく、源と釣り合う量です。それより少なければ、負のままでも増えます', 'it falls to where it balances the source, not to 0. If it is lower than that, it rises even while reactivity is negative'],
      // 起動では、反応度の 0 は臨界で、始めではない（PHY-27）
      [screen('[反応度]'), '定格から始まる実験では、始めの釣り合いからの変化です。起動の実験では、0 が臨界なので、[合計] は負の値から始まります', 'In the experiments that start at rated power, they show the change from the starting balance. In the startup experiments, 0 is critical, so [Total] starts at a negative value'],
      [screen('[反応度]'), '始めの温度で臨界になる位置からの変化', 'the change from the position that is critical at the starting temperature'],
      // 臨界に届いたところで、止まる・区切る（STP-18）
      [rowOf('moving', 0, '[Step]'), '起動の実験では、臨界に届いたときにも区切ります', 'In the startup experiments, a step also ends when the reactor becomes critical'],
      [rowOf('moving', 0, '[次のできごとまで]'), '起動の実験では、臨界に届いたときにも止まります', 'In the startup experiments, it also stops when the reactor becomes critical'],
      [rowOf('moving', 0, '[できごとで止める]'), '起動の実験では、臨界に届いたときにも止まります', 'In the startup experiments, it also stops when the reactor becomes critical'],
    ];
    for (const [pick, ja, en] of fixed) expect([pick(HELP_TEXTS.ja), pick(HELP_TEXTS.en)]).toEqual([expect.stringContaining(ja), expect.stringContaining(en)]);
    // 「元の高さに戻る」のは、加圧水型のうち、定格から始まる実験だけ
    expect(HELP_TEXTS.ja.start.experiments.bwr.note).toContain('定格から始まる加圧水型の実験のように、元の高さには戻りません');
    expect(HELP_TEXTS.en.start.experiments.bwr.note).toContain('as it does in the pressurized water experiments that start at rated power');
  });

  it('自動の調整の、ことばと、計算していないものが書いてある（HLP-08）', () => {
    const names = (language: Language, tab: 'words' | 'about', heading: RegExp): readonly string[] => HELP_TEXTS[language][tab].find((section) => heading.test(section.heading))!.rows.map(([name]) => name);
    expect(names('ja', 'words', /^加圧水型/).slice(-4)).toEqual(['制御棒の自動の調整', '目標の温度', '食い違い', '動かさない幅']);
    expect(names('en', 'words', /^Terms for the pressurized/).slice(-4)).toEqual(['Automatic rod control', 'Target temperature', 'Mismatch', 'Dead band']);
    expect(names('ja', 'about', /^自動の調整で/)).toEqual(['ホウ素の自動の調整', '温度を測る遅れと、補う回路', '制御棒を入れてよい深さ', '上下の出力の偏り', '起動と沸騰水型での自動の調整']);
    expect(names('en', 'about', /automatic rod control/)).toEqual(['Automatic control of boron', 'The delay in measuring temperature', 'How deep the rods may go', 'Power at the top and bottom of the core', 'Startup and the boiling water reactor']);
    // 計算では決まらない言い切りは、文のまま比べる。向き（熱いと入れる、負荷が下がると目標も下がる、など）は、下の「案内に書いた数」で確かめている
    const row = rowOf;
    const fixed: readonly (readonly [Pick, string, string])[] = [
      [row('words', 4, '制御棒の自動の調整'), '1 次系の水の温度が目標に近づくように、制御棒を自動で入れたり抜いたりするしくみ', 'Moves the rods in and out on its own, to keep the temperature of the primary water close to the target. It is calculated in [Rods on automatic]'],
      [row('words', 4, '目標の温度'), '自動の調整が合わせようとする、1 次系の水の平均の温度', 'The mean temperature of the primary water that automatic control aims for'],
      [row('words', 4, '食い違い'), '核分裂の出力と、負荷の差。負荷を変えると、水の温度より先に、この差が変わります。自動の調整は、変わったばかりの分を温度に直して（食い違いの分）、水の温度と目標の差に足し、早めに制御棒を動かします', 'The gap between fission power and load. When the load changes, this gap changes before the water temperature does. Automatic control turns the part that has just changed into a temperature (the mismatch part), and adds it to the gap between the water temperature and the target, so that the rods start to move early'],
      [row('about', 1, '反応度'), '[夜に下げて、朝に戻す] では、キセノンとホウ素を足した', 'with xenon and boron added'],
      [row('about', 1, '制御棒の自動の調整（加圧水型）'), '目標の温度は、負荷で決まります。水の温度と目標の差と、食い違いの分の合計から、制御棒を動かす向きと速さを決めます', 'Calculated in [Rods on automatic] and [Overnight load dip]. The load sets the target temperature. The water temperature minus the target, plus the mismatch part, sets which way the rods move, and how fast'],
      [row('about', 2, 'ほかの実験での、制御棒の自動の調整'), '計算するのは、[自動で温度を合わせる] と [夜に下げて、朝に戻す] だけです', 'It is calculated only in [Rods on automatic] and [Overnight load dip]'],
      [row('about', 2, 'ほかの実験での、制御棒の自動の調整'), 'ほかの実験では合わせないので、キセノンを計算しない実験で負荷を下げると、温度が上がったままになります', 'In the other experiments, nothing does that. Among them, in the experiments that do not calculate xenon, the temperature stays high after the load drops'],
      [row('about', 2, '加圧水型の 5 つの実験のキセノンとホウ素'), '[自動で温度を合わせる] では、計算していません', 'They are not calculated in [Steady full power]'],
      [row('about', 2, '加圧水型の 5 つの実験のキセノンとホウ素'), 'その間の熱出力は、キセノンがあっても、ほとんど変わらないためです', 'What to look for in them happens within 1 hour (within 10 minutes in [Rods on automatic]), and xenon would hardly change the thermal power in that time'],
      [(texts) => texts.about[4]!.heading, '自動の調整で、計算していないこと', 'What is not calculated for automatic rod control'],
      [row('about', 4, 'ホウ素の自動の調整'), 'ここでは、ホウ素は、自動では変わりません', 'Here boron does not change automatically'],
      [row('about', 4, '温度を測る遅れと、補う回路'), 'それを補う回路があります。ここでは、どちらも入れず、いまの温度をそのまま使います', 'a circuit makes up for that delay. Neither is included here. The temperature at the moment is used as it is'],
      [row('about', 4, '制御棒を入れてよい深さ'), 'スクラムで効く分を残すために、制御棒をどこまで入れてよいかが、出力ごとに決めてあります。ここでは、その決まりを入れていません', 'how far the rods may go in is set for each power, so that enough is left for a scram. That rule is not included here'],
      [row('about', 4, '上下の出力の偏り'), '制御棒を途中まで入れると、炉心の上と下で、出力の高さが違ってきます。炉心の平均だけを計算するので、ここでは起きません', 'When the rods are part of the way in, power differs between the top and the bottom of the core. Only the averages over the core are calculated, so this does not happen here'],
      [row('about', 4, '起動と沸騰水型での自動の調整'), '定格から始まる加圧水型の', 'of the pressurized water reactor named above, which start at rated power'],
      [row('about', 7, '制御棒の自動の調整（加圧水型）'), '食い違いを温度に直す強さ、負荷の範囲と、負荷が', 'range of the load, and a load that changes'],
      [row('about', 8, 'タービンと 2 次系の弁（加圧水型）'), '負荷を変える速さ（[夜に下げて、朝に戻す] を除く）、2 次系の弁が逃がす熱の量', 'How fast the load changes, except in [Overnight load dip], and how much heat the dump valve lets out'],
      [row('about', 8, '制御棒の自動の調整（加圧水型）'), '目標の温度は、負荷が無いときの温度と、定格の温度を、まっすぐ結んで決めました', 'The target temperature was set as a straight line from the temperature with no load to the temperature at rated power'],
      // 解説・系統図・波形・計測・値
      [row('screen', 0, '[解説]'), '制御棒がどれだけ、なぜ動いたかと、水の温度が目標とどれだけ違うかを書きます', 'how far the rods moved and why, and how far the water temperature is from the target'],
      [row('screen', 0, '[系統図]'), '[自動] か [手動]', '[auto] or [manual] is written below the rod position, with an arrow while the rods move automatically'],
      [row('screen', 0, '[波形]'), '1 次系の水の温度と、目標の温度（破線）、制御棒の位置が出ます', 'the temperature of the primary water, the target temperature (a dashed line) and the rod position'],
      [row('screen', 0, '[波形]'), '自動で動く制御棒が端に着いた時刻と、棒を全部抜けば臨界に届くかが変わった時刻に', 'the moment automatic control has moved the rods all the way in or out, and the times when it changes whether the reactor could go critical with all rods out are marked'],
      [row('screen', 1, '[計測]'), 'その下に、いまの負荷での目標が出ます', 'and below it is the target at the present load'],
      [row('screen', 1, '[値]'), '目標の温度、温度と目標の差、食い違いの分、その合計、いまの負荷、自動の調整の決まりと、沸騰までの余裕', 'the target temperature, the temperature minus the target, the mismatch part, their sum, the load now, the rule of automatic control, and the margin to boiling'],
      // 進め方と、操作
      [row('moving', 0, '[Step]'), '自動で動く制御棒が端に着いたときにも区切ります', 'In the experiments that calculate automatic rod control, a step also ends when automatic control has moved the rods all the way in or out'],
      [row('moving', 0, '[次のできごとまで]'), '自動で動く制御棒が端に着いたときにも止まります', 'In the experiments that calculate automatic rod control, it also stops when automatic control has moved the rods all the way in or out'],
      [row('moving', 0, '[できごとで止める]'), '自動で動く制御棒が端に着いたときにも止まります', 'In the experiments that calculate automatic rod control, it also stops when automatic control has moved the rods all the way in or out'],
      [row('moving', 1, '[直前へ]'), '押したものが起きた区間の、すぐ前へ戻ります。[棒が端] は、自動の調整を計算する実験だけに出ます', 'Goes to the moment before the section in which [Scram], [Relief valve], [Range end] or [Rod end] happened, whichever you press. [Rod end] appears only in the experiments that calculate automatic rod control'],
      [row('moving', 2, '[制御棒]・[自動スクラム]'), '手で動かせます', 'In the experiments that calculate automatic rod control, [Rods] has a switch, [Auto]. While it is on, automatic control moves the rods, and the slider cannot be moved. Turn it off, and the rods stop where they are. From then on, you can move them by hand'],
      [row('moving', 2, '[負荷]・[ポンプ]'), '着くまでの間は、つまみの値の横に、いまの負荷が出ます', 'until it arrives, the load now is written next to the slider'],
      [(texts) => texts.about[8]!.note!, 'では、夜の間に、もう制御棒を抜ききる組み合わせがあります。それでも、朝に負荷を戻すと、制御棒が抜けたままになって負荷に届かなくなることは、どの組み合わせでも同じです', 'some combinations have the rods all the way out already during the night. Even so, in every combination, when the load goes back up in the morning, the rods stay all the way out for a while and the turbine cannot meet the load'],
      [(texts) => texts.start.experiments.pwr.note!, 'ほかの実験では、温度を合わせません', 'In the other experiments, nothing brings the temperature back'],
    ];
    for (const [pick, ja, en] of fixed) expect([pick(HELP_TEXTS.ja), pick(HELP_TEXTS.en)]).toEqual([expect.stringContaining(ja), expect.stringContaining(en)]);
    // 「計算していない」とだけ書いた所が残っていない。この 2 つの実験だけが計算する
    for (const language of BOTH) {
      const all = [...stringsOf(HELP_TEXTS[language]).map(([, text]) => text), readFileSync(place(README_URLS[language].split('/').at(-1)!), 'utf8')].join('\n');
      expect(all).not.toMatch(/制御棒を自動で動かすしくみ(?:を|は、)計算していません|(?:does not calculate automatic rod control|Automatic rod control is not calculated)/);
      const only = AUTO_SAMPLE_IDS.map((id) => TEXTS[language].samples[id]);
      const [note, row] = [HELP_TEXTS[language].start.experiments.pwr.note!, HELP_TEXTS[language].about[2]!.rows[1]![1]];
      for (const text of [note, row]) expect(namesIn(text).filter((name) => only.includes(name))).toEqual(only);
    }
  });

  it('画面の見どころが出るときと、案内を開くボタンのことが、案内と README にある。手順 1 に、画面の見どころとは手順が違うと書く（HLP-09、P136）', () => {
    for (const language of BOTH) {
      const { story, controls, guide } = TEXTS[language];
      const [, , look] = HELP_TEXTS[language].screen[0]!.rows.find(([name]) => namesIn(name)[0] === story.title)!;
      expect(namesIn(look!)).toEqual([controls.reset, guide.open]);
      expect(namesIn(HELP_TEXTS[language].start.steps[0]![1]).filter((name) => name === story.title)).toHaveLength(2);
      expect(readFileSync(place(language === 'ja' ? 'README.ja.md' : 'README.md'), 'utf8').split('\n').filter((line) => line.includes(`\`${guide.open}\``))).toEqual([expect.stringMatching(language === 'ja' ? /^- \*\*見どころから始める。/ : /^- \*\*Start with something to try\./)]);
    }
    const look = (texts: HelpTexts): string => texts.screen[0]!.rows[0]![2]!;
    for (const words of ['始めの状態で、値を変えていない間は', '進めるか、値を変えると消え、始めに戻ると、また出ます', '先の記録が残っているので、[Reset] を押してから']) expect(look(HELP_TEXTS.ja)).toContain(words);
    for (const words of ['while every value is unchanged', 'goes away when you move forward or change a value, and comes back when you return to the start', 'the later records are still there, so press [Reset]']) expect(look(HELP_TEXTS.en)).toContain(words);
    expect(HELP_TEXTS.ja.start.steps[0]![1]).toMatch(/画面の見どころも出ますが、ここでは、この案内の手順で進めます。$/);
    expect(HELP_TEXTS.en.start.steps[0]![1]).toMatch(/also begins with something to try on the screen, but here, follow the steps in this guide\.$/);
  });

  it('加圧水型だけの話と、沸騰水型だけの話は、どちらの型の話かが分かる（HLP-06、3B-11・3RB-06）', () => {
    expect(BOTH.map((language) => HELP_TEXTS[language].start.intro).map((intro) => [/加圧水型と沸騰水型|pressurized water reactor or a boiling water reactor/.test(intro)])).toEqual([[true], [true]]);
    // 片方の型にしか無い操作と、部品と、値
    const [ja, en] = BOTH.map((language) => {
      const { controls, bwr } = TEXTS[language];
      const rows = HELP_TEXTS[language].moving[2]!.rows;
      const textOf = (name: string): string => rows.find(([names]) => namesIn(names).includes(name))![1];
      return [[controls.load, controls.pump].map(textOf), [bwr.controls.short.flow, bwr.controls.regulator, bwr.controls.short.valve].map(textOf)];
    });
    for (const [texts, word] of [[ja![0]!, '加圧水型だけの操作'], [ja![1]!, '沸騰水型だけの操作'], [en![0]!, 'of the pressurized water reactor only'], [en![1]!, 'of the boiling water reactor only']] as const) for (const text of texts) expect(text).toContain(word);
    // 「長い目で見ると、出力は、タービンが使う熱に合う」は、加圧水型のこと。沸騰水型では、逆に、タービンが使う熱が出力に付いていく
    expect(HELP_TEXTS.ja.start.experiments.pwr.note).toMatch(/^加圧水型では、長い目で見ると/);
    expect(HELP_TEXTS.en.start.experiments.pwr.note).toMatch(/^In a pressurized water reactor, in the long run/);
    expect(HELP_TEXTS.ja.start.experiments.bwr.note).toMatch(/^沸騰水型では.*タービンが使う熱のほうが、出力に付いていきます/);
    expect(HELP_TEXTS.en.start.experiments.bwr.note).toMatch(/^In a boiling water reactor.*the heat the turbine uses follows the power/);
    // どちらの型で、何が違うか。計算では決まらないので、文のまま比べる
    const split: readonly (readonly [Pick, string, string])[] = [
      [rowOf('moving', 2, '[スクラム]'), '加圧水型では上から落とし、沸騰水型では下から入れます。', 'They drop from above in a pressurized water reactor, and go in from below in a boiling water reactor.'],
      [rowOf('moving', 2, '[スクラム]'), '沸騰水型では、弁も動かせません', 'In a boiling water reactor, the valve cannot be moved either'],
      [rowOf('moving', 2, '[流量]・[圧力の調整]・[弁]'), '先に [圧力の調整] を切ります', 'turn [Pressure control] off before you move it yourself'],
      [rowOf('screen', 0, '[系統図]'), '沸騰水型の炉心の丸は泡で、面積の合計が、泡の割合です', 'The circles in the core of a boiling water reactor are voids, and their total area is the void fraction'],
      [rowOf('screen', 0, '[反応度]'), '沸騰水型では、[減速材] の代わりに [泡] が並びます', 'A boiling water reactor has [Voids] in place of [Moderator]'],
      [rowOf('screen', 1, '[標準と違う値]'), '同じ型の [定格運転] の始めと違う値', '[Steady full power] of the same reactor type'],
      [rowOf('screen', 1, '[値]'), '加圧水型では、炉心の入口と出口の温度も、沸騰水型では、タービンの弁の開きと、いまのまま続いたときに落ち着く泡の割合も出ます', 'A pressurized water reactor also shows the core inlet and outlet temperatures. A boiling water reactor shows the opening of the turbine valve, and the void fraction it would settle at if things stayed as they are'],
      [rowOf('moving', 4, '読み直すと'), '加圧水型の [定格運転] の始めに戻ります', '[Steady full power] of the pressurized water reactor'],
      [rowOf('about', 2, '沸騰水型のキセノンとホウ素'), 'どれでも計算していません', 'They are not calculated in any'],
      [rowOf('about', 2, '沸騰水型のキセノンとホウ素'), '沸騰水型では、キセノンが増減すると、熱出力も変わる', 'In a boiling water reactor, thermal power changes when xenon does'],
      [rowOf('about', 2, '水と金属の細かいところ'), '沸騰水型でも、金属の熱容量と、ポンプの熱は、入れていません', 'For the boiling water reactor too, the heat stored in the metal and the heat from the pump are not included'],
      [rowOf('about', 5, '泡の場所による違い'), '炉心の上のほうほど多くなります', 'There are more voids toward the top of the core'],
      [rowOf('about', 6, '圧力（沸騰水型）'), '高いほうは、安全弁の働きを計算していないため、低いほうは、水と蒸気の性質を求める式が、それより低い圧力に合わせていないため', 'The safety valves are not calculated, and the formulas for water and steam were not fitted to lower pressures'],
      [noteOf('about', 8), '[圧力の調整を止める] では、圧力ではなく、核分裂の出力でスクラムする組み合わせがあります', 'In [Pressure control off], though, some combinations scram on fission power, not on pressure'],
    ];
    for (const [pick, ja, en] of split) expect([pick(HELP_TEXTS.ja), pick(HELP_TEXTS.en)]).toEqual([expect.stringContaining(ja), expect.stringContaining(en)]);
    // 範囲の端・出典・仮の値は、どちらの型にも使うもののほかは、型を書く
    for (const language of BOTH) {
      const about = HELP_TEXTS[language].about;
      const plain = about.slice(-3).flatMap(({ rows }) => rows.map(([name]) => name)).filter((name) => !/（(?:加圧|沸騰)水型）$|\((?:PWR|BWR)\)$/.test(name));
      expect(plain).toEqual(language === 'ja' ? ['即発臨界', '燃料の温度', '遅発中性子', '崩壊熱', 'ヨウ素とキセノン', 'ホウ素', '水と蒸気の性質', 'どちらの型にも使う値'] : ['Prompt critical', 'Fuel temperature', 'Delayed neutrons', 'Decay heat', 'Iodine and xenon', 'Boron', 'Properties of water and steam', 'For both reactor types']);
    }
  });

  it('「長い目で出力を決めるもの」に、3 つの断りと、キセノンのことが添えてある（5.13・6.11）', () => {
    for (const word of ['タービンが使う熱に合うところ', '2 つの係数を 0 にすると、落ち着きません', '[2 次系の弁] が熱を逃がしているとき', '温度は変わったままになります', '何時間もかけて、また動きます']) expect(HELP_TEXTS.ja.start.experiments.pwr.note).toContain(word);
    for (const word of ['matches the heat the turbine uses', 'With both coefficients at 0, it does not settle', 'the [Dump valve] lets heat out', 'the temperature stays changed', 'moves again, over many hours']) expect(HELP_TEXTS.en.start.experiments.pwr.note).toContain(word);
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

/** 何十時間も進めるので、刻みは 0.1 秒にする。製品の刻みと、書く桁まで同じになることは、TST-08 で確かめている */
const slowPlayerOf = (id: SlowSampleId): Player => {
  const player = createPlayer(quickly(plantOf(id)));
  player.setAnimated(false);
  return player;
};
const hoursOf = ({ plant, record }: Player): number => record.state.tick / plant.ticksPerSecond / 3600;
/** 整数の pcm。符号を付ける */
const wholePcm = (reactivity: number): string => `${reactivity < 0 ? '−' : '+'}${count(Math.round(Math.abs(reactivity) * 1e5))} pcm`;

/** 解説の文を、続けたもの */
const storyOf = (player: Player, language: Language): string => Object.values(tellStory(createTeller(player).story, TEXTS[language])).flat().join('');

/** 文に書いた事実。どれも、製品の計算から求める */
interface Facts {
  readonly rod: { readonly at: number; readonly risen: string; readonly peakAt: string; readonly peak: string; readonly presses: number; readonly end: number; readonly settled: string; readonly water: readonly [string, string] };
  readonly noFeedback: { readonly at: string; readonly power: string };
  readonly load: { readonly early: string; readonly settled: string; readonly dumped: string };
  /** 止めた後のキセノン。棒を全部抜いたときの反応度と、時刻（時間） */
  readonly pit: { readonly start: string; readonly top: string; readonly bottom: string; readonly bottomAt: number; readonly short: string; readonly enough: string };
  readonly day: { readonly start: string; readonly power: string; readonly early: string; readonly low: string; readonly late: string };
  readonly boron: { readonly arrival: string; readonly peak: string; readonly settled: string; readonly water: readonly [string, string] };
  readonly pump: { readonly after: string; readonly scramAt: string; readonly mark: number; readonly decay: string; readonly share: string; readonly flow: string };
}
let facts: Facts;
let bwr: BwrFacts;
let startup: StartupFacts;
let auto: AutoFacts;
/** 1 時間の、1 秒ごとの熱出力（定格を 1 とする）と、スクラム */
function hourWith(definition: PlantDefinition): { readonly powers: readonly number[]; readonly scram: State['scram'] } {
  const plant = compilePlant(definition, 10);
  const session = createSession(plant);
  const powers: number[] = [];
  while (powers.length < 3600) {
    session.step(1);
    powers.push(inspect(plant, session.current.state).power / plant.rated.power);
  }
  return { powers, scram: session.current.state.scram };
}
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
const look = (index: number, type: (typeof TYPES)[number] = 'pwr'): Pick => (texts) => texts.start.experiments[type].rows[index]!.join('\n');
/** 日本語の名前で選んだ行。英語では、同じ場所の行 */
const rowOf = (tab: Exclude<(typeof HELP_TABS)[number], 'start'>, section: number, name: string): Pick => {
  const row = HELP_TEXTS.ja[tab][section]!.rows.findIndex(([each]) => each === name);
  if (row < 0) throw new Error(`行が無い: ${name}`);
  return (texts) => texts[tab][section]!.rows[row]!.join('\n');
};
const noteOf = (tab: Exclude<(typeof HELP_TABS)[number], 'start'>, section: number): Pick => (texts) => texts[tab][section]!.note!;

beforeAll(() => {
  bwr = bwrFacts();
  startup = startupFacts();
  auto = autoFacts();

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

  // 止めた後のキセノン。案内のとおり、10 分の `Step` を 2 回押してから、1 時間ずつ進める
  const pit = slowPlayerOf('xenon-pit-1');
  expect(wavesOf(pit.plant)).toContain('slow');
  const pitStart = read(pit);
  act(pit, (now) => now.setLength(600));
  for (const minutes of [1 / 6, 10]) expect(hoursOf(act(pit, (now) => now.step())) * 60).toBeCloseTo(minutes, 9);
  expect([read(pit).fuel < pitStart.fuel, read(pit).water < pitStart.water]).toEqual([true, true]); // 冷えた
  // 止めると、中性子を吸って減る速さは、10 分後には、自然に壊れる速さの 1,000 分の 1 より小さい（2G-01）
  const slowOf = (player: Player): NonNullable<Readings['slow']> => read(player).slow!;
  expect(slowOf(pit).rates.absorbed).toBeLessThan(slowOf(pit).rates.decayed / 1000);
  act(pit, (now) => now.setLength(3600));
  const outs: { readonly at: number; readonly value: number }[] = [];
  const crossings: string[] = [];
  const xenons: { readonly at: number; readonly isGaining: boolean; readonly xenon: number; readonly iodine: number }[] = [];
  while (hoursOf(pit) < 16) {
    act(pit, (now) => now.step());
    outs.push({ at: hoursOf(pit), value: read(pit).rodsOut });
    const { rates, xenon, iodine } = slowOf(pit);
    xenons.push({ at: hoursOf(pit), isGaining: rates.fromIodine > rates.decayed, xenon, iodine });
    const crossed = pit.record.events.flatMap((event) => (event.kind === 'rods-out' ? [`${event.isEnough} ${(event.tick / 36_000).toFixed(1)}`] : []));
    // 1 時間の `Step` は、谷に入る・出るときだけ、目盛りの前で区切る（2G-03）
    expect(crossed.length).toBe(Number.isInteger(hoursOf(pit)) ? 0 : 1);
    crossings.push(...crossed);
  }
  // ヨウ素は初めから減るが、キセノンは、増えるぶんが壊れるぶんを下回るまで、何時間も増える（2G-01）
  const turn = xenons.findIndex(({ isGaining }) => !isGaining);
  expect(xenons[turn]!.at).toBeGreaterThan(5);
  for (let i = 1; i < xenons.length; i += 1) {
    expect(xenons[i]!.iodine).toBeLessThan(xenons[i - 1]!.iodine);
    if (i !== turn) expect([i, xenons[i]!.xenon > xenons[i - 1]!.xenon]).toEqual([i, i < turn]);
  }
  expect(crossings.map((each) => each.split(' ')[0])).toEqual(['false', 'true']);
  const bottom = outs.reduce((a, b) => (b.value < a.value ? b : a));
  const cooling = createSession(pit.plant);
  let top = 0;
  while (cooling.current.state.tick < 600 * 10) {
    cooling.step(1);
    top = Math.max(top, inspect(pit.plant, cooling.current.state).rodsOut);
  }

  // 負荷を下げて 1 日おく
  const waters = (moves: Readonly<Record<number, number>>): { readonly powers: readonly string[]; readonly early: number; readonly hourly: readonly number[] } => {
    const day = slowPlayerOf('xenon-day-1');
    // 案内のとおり、10 分の `Step` を 2 回押してから、1 時間ずつ進める（2G-02）
    act(day, (now) => now.setLength(600));
    for (const minutes of [1 / 6, 10]) expect(hoursOf(act(day, (now) => now.step())) * 60).toBeCloseTo(minutes, 9);
    const early = read(day).water;
    act(day, (now) => now.setLength(3600));
    const powers: string[] = [];
    const hourly: number[] = [];
    while (hoursOf(day) < 24) {
      act(day, (now) => now.step());
      powers.push(power(day));
      hourly.push(read(day).water);
      const boron = moves[hoursOf(day)];
      if (boron !== undefined) act(day, (now) => now.control({ boron }));
    }
    return { powers, early, hourly };
  };
  const day = waters({});
  expect(new Set(day.powers).size).toBe(1);
  const swing = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b));
  // ホウ素を 3 回動かすだけで、揺れは 3 分の 2 より小さくなる
  expect(swing(waters({ 1: 793, 8: 800, 16: 810 }).hourly)).toBeLessThan((swing(day.hourly) * 2) / 3);
  expect([Math.min(...day.hourly) > day.hourly[3]! - 0.05, day.hourly.at(-1)]).toEqual([true, Math.max(...day.hourly)]); // 底は 4 時間後あたり、1 日後がいちばん高い

  // ホウ素を薄める
  const boron = playerOf('boron-dilute-1');
  const boronStart = read(boron).water;
  act(boron, (now) => now.setLength(1));
  let [highest, arrived] = [0, NaN];
  while (secondsOf(boron) < 600) {
    act(boron, (now) => now.step());
    highest = Math.max(highest, read(boron).power / boron.plant.rated.power);
    for (const { kind, tick } of boron.record.events) if (kind === 'boron-arrived') arrived = tick / TICKS_PER_SECOND;
  }

  facts = {
    pit: { start: wholePcm(pitStart.rodsOut), top: wholePcm(top), bottom: wholePcm(bottom.value), bottomAt: bottom.at, short: crossings[0]!.split(' ')[1]!, enough: crossings[1]!.split(' ')[1]! },
    day: { start: f.celsius(read(slowPlayerOf('xenon-day-1')).water, 1), power: day.powers[0]!, early: f.celsius(day.early, 1), low: f.celsius(day.hourly[3]!, 1), late: f.celsius(day.hourly.at(-1)!, 1) },
    boron: { arrival: ((arrived - SAMPLES['boron-dilute-1'].schedule[0]!.at) / 60).toFixed(1), peak: f.percent(highest, 1), settled: power(boron), water: [f.celsius(boronStart, 1), f.celsius(read(boron).water, 1)] },
    rod: { at, risen, peakAt: peakAt!, peak: peak!, presses, end, settled: power(rod), water: [f.celsius(first.water, 1), f.celsius(read(rod).water, 1)] },
    noFeedback: { at: timeOf(noFeedback), power: f.percent(noFeedback.plant.definition.trips.power / 100, 1) },
    load: { early, settled: settled[0]!, dumped: dumped[0]! },
    pump: { after: (scramSeconds - 10).toFixed(2), scramAt, mark, decay: f.megawatts(hour.decayPower), share: f.percent(hour.decayPower / pump.plant.rated.power, 1), flow: f.percent(hour.flow, 1) },
  };
}, 300_000); // テスト 1 件の上限（vitest.config.ts）と同じ。何十時間も進めるので、遅い機械では時間がかかる

const DEFINITION = SAMPLES['steady-1'];
const BWR = SAMPLES['bwr-steady-1'];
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
  '実験の見どころ': () => {
    const { rod, load, pump, pit, day, boron } = facts;
    const [all, electric] = [count(core.power), count(secondary.electric)];
    expect([...FAST_SAMPLE_IDS, ...SLOW_SAMPLE_IDS, ...STARTUP_SAMPLE_IDS, ...AUTO_SAMPLE_IDS]).toEqual(SAMPLE_IDS.pwr);
    expectWords((texts) => texts.start.experiments.pwr.heading, [`加圧水型の ${SAMPLE_IDS.pwr.length} の実験`], [`the ${SAMPLE_IDS.pwr.length} pressurized water experiments`]);
    expect(DEFINITION.schedule).toEqual([]);
    expectWords(look(0), ['反応度は 0 のまま', `出る熱 ${all} MW のうち`, `電気になるのは ${electric} MW`, `残りの ${WASTE} MW`], ['reactivity stays at 0', `the ${all} MW of heat`, `${electric} MW becomes electricity`, `The other ${WASTE} MW`]);
    const [out, drop, stop] = [SAMPLES['rod-out-1'], SAMPLES['load-drop-1'], SAMPLES['pump-stop-1']];
    const [{ at, set }] = out.schedule as [{ at: number; set: { rod: number } }];
    expectWords(look(1), [`${at} 秒に`, `${out.start.rod}% から ${set.rod}% に`, `熱出力は ${rod.peak} まで上がりますが、${rod.settled} に戻ります`, `平均で ${rod.water[0]} から ${rod.water[1]} に`], [`At ${at} s`, `from ${out.start.rod}% to ${set.rod}%`, `rises to ${rod.peak}, but returns to ${rod.settled}`, `goes from ${rod.water[0]} to ${rod.water[1]}`]);
    const [{ at: dropAt, set: lowered }] = drop.schedule as [{ at: number; set: { load: number } }];
    expectWords(look(2), [`${dropAt} 秒に`, `100% から ${lowered.load}% に`, `始めから 2 分で ${load.early} まで下がり`, `やがて ${load.settled} で落ち着きます`], [`At ${dropAt} s`, `from 100% to ${lowered.load}%`, `falls to ${load.early} by 2 minutes from the start`, `settles at ${load.settled}`]);
    const stopAt = stop.schedule[0]!.at;
    expectWords(look(3), [`${stopAt} 秒に`, `${pump.after} 秒後に、流量が ${f.percent(trips.flow / 100, 1)} を下回って`, `1 時間後にまだ ${pump.decay} MW（定格の ${pump.share}）`, `定格の ${pump.flow} の流れ`], [`At ${stopAt} s`, `${pump.after} s later the flow goes under ${f.percent(trips.flow / 100, 1)}`, `an hour later decay heat still gives ${pump.decay} MW (${pump.share} of rated power)`, `${pump.flow} of the rated flow`]);
    const [shut, lower, dilute] = [SAMPLES['xenon-pit-1'].schedule[0]!, SAMPLES['xenon-day-1'].schedule[0]!, SAMPLES['boron-dilute-1'].schedule[0]!];
    expect([shut.set, lower.set, dilute.set]).toEqual([{ scram: true }, drop.schedule[0]!.set, { boron: 790 }]);
    expectWords(look(4), [`${shut.at} 秒に`, '横軸の [10 分]', '[1 区間] の [10 分] で [Step] を 2 回', '[1 区間] の [1 時間]', '横軸の [2 日]', `始めの ${pit.start} から`, `いったん ${pit.top} まで`, `${pit.short} 時間後に 0 を下回り`, `底は ${pit.bottomAt} 時間後の ${pit.bottom} です`, `${pit.enough} 時間後に、また届く`], [`At ${shut.at} s`, 'a time span of [10 min]', '[Step] twice with [10 min] under [Section]', '[1 h] under [Section]', 'a time span of [2 days]', `from ${pit.start} at the start to ${pit.top}`, `At ${pit.short} hours that value goes under 0`, `The bottom is ${pit.bottom}, at ${pit.bottomAt} hours`, `again from ${pit.enough} hours`]);
    expectWords(look(5), [`${lower.at} 秒に`, '100% から 90% に', '[1 区間] の [10 分] で [Step] を 2 回押し、その後は、[1 時間] に替えて', `1 時間後から ${day.power} のまま`, `10 分後の ${day.early} から`, `4 時間後の ${day.low} に下がり`, `1 日後には ${day.late} まで`], [`At ${lower.at} s`, 'from 100% to 90%', 'Press [Step] twice with [10 min] under [Section]. After that, change to [1 h]', `stays at ${day.power} from 1 hour on`, `from ${day.early} at 10 minutes`, `to ${day.low} at 4 hours`, `to ${day.late} by 1 day`]);
    expect(SAMPLES['boron-dilute-1'].boron!.start).toBe(800);
    expectWords(look(6), [`${dilute.at} 秒に`, '800 ppm から 790 ppm に', `${boron.arrival} 分かけて`, `いちばん高いところでも ${boron.peak} で`, `10 分後には ${boron.settled} に戻って`, `平均で ${boron.water[0]} から ${boron.water[1]} に`], [`At ${dilute.at} s`, 'from 800 ppm to 790 ppm', `after ${boron.arrival} minutes`, `Even at its highest, thermal power is ${boron.peak}`, `at 10 minutes it is back at ${boron.settled}`, `goes from ${boron.water[0]} to ${boron.water[1]}`]);
    expectWords((texts) => texts.start.experiments.pwr.note!, ['2 つの係数を 0 にすると', `[定格運転] で、負荷を 70% に下げると、出力は ${load.dumped} です`], ['With both coefficients at 0', `at a load of 70% in [Steady full power], power is ${load.dumped}`]);
  },
  '自動の調整の実験の見どころ（HLP-08）': () => {
    const { step: day, night } = auto;
    expect([day.load, day.power, facts.load.settled]).toEqual([`${SAMPLES['load-drop-1'].schedule[0]!.set.load}%`, facts.load.settled, day.off.power]);
    expect(SAMPLES['auto-step-1'].schedule).toEqual(SAMPLES['load-drop-1'].schedule);
    // 目標の近くに落ち着く。切ると、離れたまま
    const gapOf = (water: string): number => Math.abs(Number.parseFloat(water) - Number.parseFloat(day.goal));
    expect([gapOf(day.water) < 0.83, gapOf(day.off.water) > 5]).toEqual([true, true]);
    expect([day.off.isHotter, day.flat.low > 87, day.flat.high < 93, day.flat.free]).toEqual([true, true, true, '100.0%']);
    expectWords(
      look(9),
      [`${day.at} 秒に、負荷を 100% から ${day.load} に下げます`, '[1 区間] の [10 分] で [Step] を 2 回押すと、10 分まで', `熱出力は、[負荷を急に減らす] と同じ ${day.power} で落ち着きます。違うのは、1 次系の水の温度です。制御棒が ${day.rods[0]} から ${day.rods[1]} まで入り、水は、目標の ${day.goal} に近い ${day.water}`, 'また 10 分まで進めます', `今度の水は、${day.off.water} に上がったまま`, '[自動] を入れ直し、[ドップラーの係数] と [減速材の係数] を 0 にしてやり直すと、出力は、落ち着かずに揺れ続けます', `${day.load} の近くにとどまります`],
      [`At ${day.at} s, the turbine load goes from 100% to ${day.load}`, 'Press [Step] 2 times with [10 min] under [Section] to go on to 10 minutes', `thermal power settles at ${day.power}, the same as in [Sudden load drop]. What differs is the temperature of the primary water`, `go in from ${day.rods[0]} to ${day.rods[1]}, and the water comes to ${day.water}, close to the target of ${day.goal}`, 'To see what happens without automatic control, turn [Auto] off', 'go on to 10 minutes again', `the water now stays up at ${day.off.water}`, 'Then turn [Auto] on again, and restart with [Doppler coefficient] and [Moderator coefficient] at 0', `keep it close to ${day.load}`],
    );
    // 抜けていくのは、キセノンが増えるため。また入るのは、減るため
    const { ways } = night;
    expectWords(
      look(10),
      [`${night.at} 秒に、負荷を ${night.loads[0]} へ下げ始め、${night.hours} 時間後に、${night.loads[1]} へ戻し始めます。負荷は、1 分に ${night.rate} ずつ変わります`, `[次のできごとまで] を ${night.presses} 回押すと、負荷を下げる直前、戻す直前、制御棒を抜ききったところ、24 時間後で`, `始めから 10 分で ${night.early} まで入ります`, `${ways.isRising ? '増える' : '減る'}キセノンに合わせて抜けていき、6 時間後には ${night.six} です`, `負荷を戻し始めると、${night.limitMinutes} 分ほどで抜ききり、反応度を、それより上げられなくなります`, `1 次系の水は、目標より ${night.gap} ℃ 低くなります。水が${ways.isShortWhenCold ? '冷える' : '温まる'}と、タービンが使える熱も減るので、${night.lack.minutes} 分の間、負荷に届きません。足りないのは、多いときで、定格の ${night.lack.most} です`, `キセノンが${ways.isFalling ? '減る' : '増える'}と、制御棒は、また入っていきます`, '[1 区間] の [1 時間] で 3 時間後まで進めて', `[ホウ素] を ${night.boron.ppm} ppm に`, `[自動] を切って、始めからやり直すと、水は、${night.off.low} から ${night.off.high} の間で`],
      [`At ${night.at} s, the load starts to go down to ${night.loads[0]}, and at ${night.hours} hours it starts to go back up to ${night.loads[1]}. It changes by ${night.rate} per minute`, `Press [Next event] ${night.presses} times. It stops just before the load goes down, just before it goes back up, when the rods are all the way out, and at 24 hours`, `by 10 minutes from the start, the rods have gone in to ${night.early}`, `they come out as xenon ${ways.isRising ? 'builds up' : 'falls'}, and at 6 hours they are at ${night.six}`, `When the load goes back up, the rods are all the way out in about ${night.limitMinutes} minutes, and cannot raise reactivity any further. The primary water falls ${night.gap} ℃ below the target. When the water is ${ways.isShortWhenCold ? 'colder' : 'hotter'}, there is less heat for the turbine to use, so for ${night.lack.minutes} minutes it cannot meet the load. At most, it is short by ${night.lack.most} of rated power`, `As the xenon ${ways.isFalling ? 'falls' : 'builds up'}, the rods go in again`, 'go on to 3 hours with [1 h] under [Section]', `set [Boron] to ${night.boron.ppm} ppm`, `If you turn [Auto] off and restart, the water moves between ${night.off.low} and ${night.off.high}`],
    );
    expect(night.boron).toEqual({ ppm: 740, isAllOut: false, isShort: false });
    for (const [pick, ja, en] of [
      [look(9), '[負荷を急に減らす] と同じ操作ですが、制御棒の自動の調整が入っています', 'The operation is the same as in [Sudden load drop], but automatic rod control is on'],
      [look(9), '[自動] を切り、[組み替え] の [この値で、始めからやり直す] を押して', 'turn [Auto] off, press [Restart with these values] under [Rebuild]'],
      [look(9), '[前と後] の [組み替えの前と後]', '[Before and after rebuilding] under [Compare]'],
      [look(9), '落ち着かずに揺れ続けます', 'keeps swinging and does not settle'],
      [look(10), 'キセノンとホウ素も計算する実験で、制御棒の自動の調整が入っています', 'calculates xenon and boron too, and automatic rod control is on'],
      [look(10), '抜ききらず、負荷に届きます', 'do not come all the way out, and the turbine meets the load'],
      [(texts: HelpTexts) => texts.start.experiments.pwr.note!, '制御棒を自動で動かして、温度を合わせるのは、[自動で温度を合わせる] と [夜に下げて、朝に戻す] だけです', 'the rods do that automatically only in [Rods on automatic] and [Overnight load dip]'],
    ] as const) expectWords(pick, [ja], [en]);
  },
  '自動の調整の、画面の見かたと、ことば（HLP-08）': () => {
    const { rule, night } = auto;
    const calculated = ['自動の調整を計算する実験では', 'In the experiments that calculate automatic rod control'] as const;
    // 選ぶと、波形の組と横軸が替わる（9.8）
    const [short, long] = AUTO_SAMPLE_IDS.map((id) => firstLookOf(plantOf(id)));
    expect([short!.wave, long!.wave]).toEqual(['rods', 'rods']);
    const spanOf = (language: Language, look: Look): string => `[${TEXTS[language].wave.spans[look.span]}]`;
    expectWords(rowOf('screen', 0, '[波形]'), [calculated[0], '目標の温度（破線）', `[自動で温度を合わせる] では ${spanOf('ja', short!)}、[夜に下げて、朝に戻す] では ${spanOf('ja', long!)}`], [calculated[1], 'the target temperature (a dashed line)', `${spanOf('en', short!)} in [Rods on automatic] and ${spanOf('en', long!)} in [Overnight load dip]`]);
    for (const name of ['[解説]', '[系統図]']) expectWords(rowOf('screen', 0, name), [calculated[0]], [calculated[1]]);
    for (const name of ['[標準と違う値]', '[計測]']) expectWords(rowOf('screen', 1, name), [calculated[0]], [calculated[1]]);
    for (const name of ['[Step]', '[次のできごとまで]', '[できごとで止める]']) expectWords(rowOf('moving', 0, name), ['自動の調整を計算する実験では、自動で動く制御棒が端に着いたときにも'], ['automatic control has moved the rods all the way in or out']);
    expectWords(rowOf('moving', 2, '[制御棒]・[自動スクラム]'), ['入れてある間は、自動の調整が動かすので、つまみは動かせません。切ると、制御棒はその場で止まり'], ['While it is on, automatic control moves the rods, and the slider cannot be moved. Turn it off, and the rods stop where they are']);
    expectWords(rowOf('moving', 2, '[負荷]・[ポンプ]'), [`[負荷] は ${rule.load.min}% から ${rule.load.max}% までです`, `1 分に ${night.rate} ずつ変わり`], [`[Load] goes from ${rule.load.min}% to ${rule.load.max}%`, `changes by ${night.rate} per minute`]);
    expectWords(rowOf('moving', 2, '[組み替え]'), ['[自動スクラム] と、制御棒の [自動] だけは、いまの入り切りを引き継ぎます'], ['Only [Auto scram], and [Auto] for the rods, keep their current settings']);
    const { ways } = rule;
    // 負荷を下げると、目標も下がる
    const [empty, full] = rule.goals.map(Number.parseFloat) as [number, number];
    expect(empty).toBeLessThan(full);
    expect(ways).toEqual({ isInWhenHot: true, isOutWhenCold: true, isGapFirst: true, isFasterWhenLarge: true, isStill: true, isAgainst: { usually: false, swinging: true, dropped: true } });
    expect([night.ways.isAgainst, night.ways.isShortInMorning]).toEqual([false, true]);
    expectWords(rowOf('words', 4, '制御棒の自動の調整'), ['水が目標より熱いと、ふつうは入れ、冷たいと抜きます。ただし、向きを決めるのは、水の温度と目標の差に、食い違いの分を足した合計です。負荷を大きく変えたときや、出力が揺れているときは、逆に動くこともあります', '抜ききると、自動の調整では、それより反応度を上げられません'], ['The rods usually go in when the water is hotter than the target, and out when it is colder. What decides, though, is a sum: the water temperature minus the target, plus the mismatch part. After a large change in load, or while power is swinging, they can move the other way. When they are all the way out, automatic control cannot raise reactivity any further']);
    expectWords(rowOf('words', 4, '目標の温度'), [`負荷が 0% なら ${rule.goals[0]}、100% なら ${rule.goals[1]} で、間は、まっすぐ結びます。負荷を下げると、目標も下がります`], [`It is ${rule.goals[0]} at 0% load, ${rule.goals[1]} at 100%, and on a straight line in between. When the load goes down, the target goes down too`]);
    expectWords(rowOf('words', 4, '食い違い'), ['水の温度より先に、この差が変わります'], ['this gap changes before the water temperature does']);
    expectWords(rowOf('words', 4, '動かさない幅'), [`水の温度と目標の差に、食い違いの分を足した大きさが、${rule.start} に届くまでは、制御棒を動かしません`, `動かし始めたら、${rule.stop} を下回るまで続けます。そのため、落ち着いた温度は、目標とぴったり同じになるとは限りません`], [`The rods do not move until the water temperature minus the target, plus the mismatch part, reaches ${rule.start} in size`, `When they have started, they go on until it falls below ${rule.stop}. So the temperature does not always settle exactly at the target`]);
    // この計算について
    expectWords(rowOf('about', 1, '制御棒の自動の調整（加圧水型）'), ['合計が大きいときは、速く動かします'], ['When the sum is large, they move fast']);
    expectWords(rowOf('about', 4, '起動と沸騰水型での自動の調整'), [`定格から始まる加圧水型の、${AUTO_SAMPLE_IDS.length} つの実験だけ`], [`only in the ${AUTO_SAMPLE_IDS.length} experiments of the pressurized water reactor`]);
    const [slowest, fastest] = rule.steps;
    expectWords(rowOf('about', 7, '制御棒の自動の調整（加圧水型）'), [`動かし始める ${rule.start} と止める ${rule.stop}`, `1 分に ${slowest} 歩と ${fastest} 歩`, `負荷が 1 分に ${night.rate} ずつ変わること`], [`The ${rule.start} at which the rods start and the ${rule.stop} at which they stop`, `(${slowest} and ${fastest} steps per minute)`, `changes by ${night.rate} per minute`]);
    expectWords(rowOf('about', 8, '制御棒の自動の調整（加圧水型）'), [`1 分に ${fastest} 歩の速さを、端から端まで ${rule.stroke} 秒`], [`${fastest} steps per minute, was taken to be ${rule.stroke} s from end to end`]);
  },
  '起動の実験の見どころ（HLP-07）': () => {
    const { approach, critical } = startup;
    const [first, second, third] = approach.schedule as [(typeof approach.schedule)[number], (typeof approach.schedule)[number], (typeof approach.schedule)[number]];
    const [a, b, c] = approach.multiples as [string, string, string];
    const [wide, near, close] = approach.guesses as [string, string, string];
    expect([approach.schedule.length, approach.multiples.length, approach.guesses.length]).toEqual([3, 3, 3]);
    // 1 回目だけが大きく外れ、後の 2 回は、1 ポイントより近い
    const misses = approach.guesses.map((guess) => Math.abs(Number.parseFloat(guess) - Number.parseFloat(approach.critical)));
    expect([misses[0]! > 20, misses[1]! < 1, misses[2]! < 1, misses[2]! < misses[1]!]).toEqual([true, true, true, true]);
    expectWords(
      look(7),
      [`制御棒を、${first.at} 秒に ${first.rod}、${second.at} 秒に ${second.rod}、${third.at} 秒に ${third.rod} まで、3 回に分けて抜きます`, `[次のできごとまで] を ${approach.presses} 回押すと、3 回の操作の直前と、最後に落ち着いたところ`, '抜くたびに増えて、また落ち着きます', `${a}、${b}、${c}です`, `1 回目は ${wide} で、大きく外れます。2 回目は ${near}、3 回目は ${close} で、本当の位置の ${approach.critical} に近づきます`],
      [`The rods come out in 3 stages: to ${first.rod} at ${first.at} s, to ${second.rod} at ${second.at} s and to ${third.rod} at ${third.at} s`, `[Next event] ${approach.presses} times. It stops just before each of the 3 operations, and then where everything has settled`, 'the neutrons rise, and then settle again', `is ${[a, b, c].map((each) => each.replace(' 倍', '')).join(', ').replace(/, ([^,]+)$/, ' and $1')}`, `The first estimate is ${wide}, which is far off. The next ones are ${near} and ${close}, close to the true position of ${approach.critical}`],
    );
    const { early, multiple, power, loads, free } = critical;
    const [low, high] = loads as [(typeof loads)[number], (typeof loads)[number]];
    expectWords(
      look(8),
      [`${critical.at} 秒に、制御棒を ${critical.rod} まで、続けて抜きます。臨界になる ${approach.critical} を、わずかに越えた位置です`, `[1 区間] の [10 分] で [Step] を ${critical.presses} 回押すと、1 時間後まで`, `始めから ${critical.reachedMinutes} 分ほどで、臨界に届きます`, `約 ${critical.minutes} 分ごとに 10 倍になります`, `20 分後の熱出力は、定格の ${early} しかなく、温度も反応度も、ほとんど変わりません`, `燃料と水が${critical.isWarmer ? '温まり' : '冷え'}、反応度が${critical.isLower ? '下がります' : '上がります'}`, `1 時間後には、始めの ${multiple.ja}、定格の ${power} で、ほぼ落ち着きます`, `[負荷] を ${low.load} にすると ${low.power}、${high.load} にすると ${high.power} で落ち着きます`, `約 ${free.minutes} 分で、核分裂の出力が ${free.limit} を超えて`],
      [`At ${critical.at} s, the rods start to come out to ${critical.rod} without a stop. That is slightly past ${approach.critical}, where the reactor becomes critical`, `Press [Step] ${critical.presses} times with [10 min] under [Section] to go on to 1 hour`, `critical about ${critical.reachedMinutes} minutes from the start`, `10 times about every ${critical.minutes} minutes`, `thermal power at 20 minutes is only ${early} of rated power, and the temperatures and reactivity hardly change`, `the fuel and the water ${critical.isWarmer ? 'warm up' : 'cool'}, and reactivity ${critical.isLower ? 'falls' : 'rises'}`, `At 1 hour, power has almost settled, at ${multiple.en} the start, or ${power} of rated power`, `settles at ${low.power} with [Load] at ${low.load}, and at ${high.power} with [Load] at ${high.load}`, `After about ${free.minutes} minutes, fission power goes over ${free.limit}`],
    );
    expectWords(look(7), [`制御棒は全部${approach.ways.isAllIn ? '入って' : '抜けて'}いて`], [`All the control rods are ${approach.ways.isAllIn ? 'in' : 'out'}`]);
    expectWords(look(8), [`増えるのが${critical.free.isRising ? '止まらず' : '止まり'}`], [critical.free.isRising ? 'nothing stops the rise' : 'the rise stops']);
    // 臨界の位置より深く抜いている
    expect(Number.parseFloat(critical.rod)).toBeLessThan(Number.parseFloat(approach.critical));
    for (const [pick, ja, en] of [
      [look(8), '[ドップラーの係数] と [減速材の係数] を 0 にして', '[Doppler coefficient] and [Moderator coefficient] at 0'],
      [(texts: HelpTexts) => texts.start.experiments.pwr.note!, `起動の ${STARTUP_SAMPLE_IDS.length} つの実験では、熱がほとんど出ていない間は、これが当てはまりません`, `In the ${STARTUP_SAMPLE_IDS.length} startup experiments, this does not hold while hardly any heat is made`],
    ] as const) expectWords(pick, [ja], [en]);
  },
  '起動の、画面の見かたと、ことば（HLP-07）': () => {
    const { approach } = startup;
    const { start, look: view } = approach;
    // 起動の実験を選ぶと、波形の組と横軸が替わる（P79）
    expect([view.wave, TEXTS.ja.wave.names[view.wave], TEXTS.en.wave.names[view.wave], view.span]).toEqual(['level', '起動', 'Startup', 3600]);
    expectWords(rowOf('screen', 0, '[波形]'), ['1 目盛りごとに 10 倍になる縦軸', `この組と [${TEXTS.ja.wave.spans[view.span]}] に替わります`], ['each line is 10 times the one below', `changes to this and to [${TEXTS.en.wave.spans[view.span]}]`]);
    expectWords(rowOf('screen', 0, '[反応度]'), ['0 が臨界なので'], ['0 is critical']);
    expectWords(rowOf('screen', 1, '[標準と違う値]'), [`起動の始めの [制御棒] ${start.rod}、[負荷] ${start.load} と比べます`], [`which are ${start.rod} for [Rods] and ${start.load} for [Load]`]);
    expect(start.share).toContain('10⁻⁸');
    expectWords(rowOf('screen', 1, '[計測]'), ['10 倍になるまでの時間', start.share, `10⁻⁸ は、${1e8 / 1e8} 億分の 1`], ['the time to grow 10 times', start.share, `10⁻⁸ is one part in ${1e8 / 1e6} million`]);
    expectWords(rowOf('screen', 1, '[値]'), ['10 倍になるまでの時間'], ['the time to grow 10 times']);
    expectWords(rowOf('moving', 2, '[負荷]・[ポンプ]'), [`[負荷] は ${approach.loadMax} までです`, `水が冷えていきます。冷えて縮み、加圧器の水が残り ${VOLUME_LIMIT} m³ まで減ると`, '計算はそこで終わります'], [`[Load] goes up to ${approach.loadMax} only`, `It shrinks as it cools, and when only ${VOLUME_LIMIT} m³ of water is left in the pressurizer, the calculation ends`]);
    expectWords(rowOf('words', 0, '臨界'), ['反応度が 0 か、負か'], ['without help from a neutron source', 'whether reactivity is 0 or negative']);
    expectWords(rowOf('words', 0, '反応度'), ['減っていく先は 0 ではなく'], ['not to 0']);
    // 落ち着くまでの長さと、反比例は、startup-help-facts.ts で確かめている
    expectWords(rowOf('words', 5, '中性子の源'), ['中性子は 0 になりません', '臨界に近いほど、その量は多くなり、落ち着くまでに長くかかります'], ['never fall to 0', 'The closer to critical, the higher that level is, and the longer they take to settle']);
    expectWords(rowOf('words', 5, '中性子の倍率'), ['始めの何倍か。始めの量を 1 倍', '反応度の大きさが半分になると、落ち着く量は 2 倍'], ['The level at the start is 1', 'the size of reactivity falls by half, the level where they settle becomes 2 times as high']);
    expectWords(rowOf('words', 5, '10 倍になるまでの時間'), ['10 倍になるまでの時間', '10 倍になるまでにかかる時間', 'ほぼ同じ時間ごとに 10 倍'], ['Time to grow 10 times', 'take to grow 10 times', 'grow 10 times in almost the same time']);
    // 見込みは、倍率の逆数を直線で結んで、0 になる位置（AD-54。startup-guess.test.ts）
    expectWords(rowOf('words', 5, '臨界になる棒の位置の見込み'), ['落ち着いた 2 つの点から', '1 を、源と釣り合うときの倍率で割った値', '2 つの点を結ぶ直線を延ばして、0 になる棒の位置'], ['from 2 points', '1 divided by the multiple at which they balance the source', 'drawn through the 2 points and beyond', 'at which it would be 0']);
    const { ways } = approach;
    expectWords(rowOf('words', 5, '臨界になる棒の位置の見込み'), [`臨界に近づくほど、0 ${ways.isInverseNearer ? 'に近づきます' : 'から離れます'}`, '臨界から遠いほど、見込みは外れやすくなります'], [`gets ${ways.isInverseNearer ? 'closer and closer to' : 'farther and farther from'} 0 toward critical`, 'the farther from critical, the less reliable the estimate']);
    expectWords(rowOf('words', 5, '10 倍になるまでの時間'), ['反応度が同じ間は、出力がどれだけ小さくても'], ['however small the power is, as long as reactivity stays the same']);
    expectWords(rowOf('moving', 2, '[負荷]・[ポンプ]'), [`出る熱より${ways.isLoadMore ? '多く' : '少な'}の熱を使うので、水が冷えて`], [`the water cools, because the turbine uses ${ways.isLoadMore ? 'more' : 'less'} heat than the core makes`]);
    expectWords(rowOf('about', 3, '停止用の棒'), [ways.isShutdownIn ? 'スクラムすると、この棒も入ります' : 'スクラムしても、この棒は入りません'], [ways.isShutdownIn ? 'In a scram, they go in too' : 'In a scram, they stay out']);
    expectWords(rowOf('about', 3, '止まった直後の再起動'), [`スクラムした後は、制御棒を動かせ${ways.isRodRefused ? 'ない' : 'る'}ので`], [`The rods ${ways.isRodRefused ? 'cannot' : 'can'} be moved after a scram`]);
    // 始めから、熱が出始めるまで（startup-help-facts.ts で、水が 0.001 ℃ も動かないことを確かめている）
    expectWords(rowOf('about', 3, 'ポンプの熱'), ['熱が出始めるまで、水の温度はほとんど動きません'], ['the water temperature hardly moves until heat begins to come out']);
    // 熱が出始めるまで（`hot` の前）の解説だけに、倍率と見込みが出る（startup-tell.test.ts）
    expectWords(rowOf('screen', 0, '[解説]'), ['起動の実験では、熱が出始めるまでは、中性子が始めの何倍になったか'], ['In the startup experiments, until heat begins to come out, it tells you how many times the start']);
    // この計算について
    expectWords(rowOf('about', 1, '起動（加圧水型）'), ['反応度の 0 を臨界に置く'], ['The 0 of reactivity is placed at critical']);
    expectWords(rowOf('about', 1, '起動（加圧水型）'), [`起動の ${STARTUP_SAMPLE_IDS.length} つの実験`, '反応度の 0 を臨界に', `始めの反応度は ${start.reactivity} pcm`], [`In the ${STARTUP_SAMPLE_IDS.length} startup experiments`, 'The 0 of reactivity', `at the start is ${start.reactivity} pcm`]);
    expect(new Set(start.temperature).size).toBe(1);
    expectWords(rowOf('about', 3, '室温からの昇温'), [`温度は ${start.temperature[0]}、圧力は ${start.pressure}`], [`the temperature is ${start.temperature[0]} and the pressure is ${start.pressure}`]);
    expectWords(rowOf('about', 3, '約 10% から定格までの上げ方'), [`約 ${approach.loadMax} から`, `負荷は ${approach.loadMax} まで`], [`From about ${approach.loadMax}`, `The load goes up to ${approach.loadMax} only`]);
    expectWords(rowOf('about', 3, 'ポンプの熱'), ['負荷が 0 なら'], ['with a load of 0']);
  },
  '沸騰水型の実験の見どころ（HLP-06）': () => {
    const { flow, valve, positive } = bwr;
    const [steady, lowered, closed, pulled] = SAMPLE_IDS.bwr.map((id) => SAMPLES[id]) as [typeof BWR, typeof BWR, typeof BWR, typeof BWR];
    expectWords((texts) => texts.start.experiments.bwr.heading, [`沸騰水型の ${SAMPLE_IDS.bwr.length} つの実験`], [`the ${SAMPLE_IDS.bwr.length} boiling water experiments`]);
    expect(steady.schedule).toEqual([]);
    expectWords(look(0, 'bwr'), [`炉心の中の ${bwr.void} は、泡`, '泡も圧力も動かず、反応度は 0 のまま'], [`${bwr.void} of the core is steam bubbles`, 'the voids and the pressure do not move, and reactivity stays at 0']);
    expect([lowered, closed, pulled].map(({ schedule }) => schedule)).toEqual([[{ at: 10, set: { flow: 60 } }], [{ at: 10, set: { valve: 95 } }], [{ at: 10, set: { rod: 14.5 } }]]);
    expect([steady.core.void, pulled.core.void, pulled.start.rod]).toEqual([-100, 100, 15]);
    expectWords(look(1, 'bwr'), ['10 秒に', `100% から 60% まで、${flow.seconds} 秒かけて`, `熱出力は ${flow.low} まで下がり、${flow.settled} で落ち着き`, `燃料は ${flow.fuel[0]} から ${flow.fuel[1]} に冷え`, `泡の割合は ${flow.void[0]} から ${flow.void[1]} に増えた`, '[合計] は 0 に戻ります'], ['At 10 s', `from 100% to 60% over ${flow.seconds} s`, `falls to ${flow.low}, and settles at ${flow.settled}`, `cools from ${flow.fuel[0]} to ${flow.fuel[1]}`, `goes from ${flow.void[0]} to ${flow.void[1]}`, '[Total] returns to 0']);
    expectWords(look(2, 'bwr'), ['10 秒に', 'タービンの弁を、95% まで', `熱出力は、スクラムの少し前に ${valve.top} まで上がり`, `操作から ${valve.after} 秒後に、圧力が ${valve.limit} を超えて`], ['At 10 s', 'closes slowly to 95%', `thermal power rises, to ${valve.top} shortly before the scram`, `goes over ${valve.limit} and the reactor scrams, ${valve.after} s after the operation`]);
    expectWords(
      look(3, 'bwr'),
      ['標準の値は −100 pcm/%', '+100 pcm/% にした', '10 秒に', '15% から 14.5% に', `${positive.after} 秒後に、核分裂の出力が ${positive.limit} を超えて`, '[ボイド係数] を −100 に戻すと', `熱出力は ${positive.negative.top} までしか上がらず、${positive.negative.settled} で落ち着き`, '+10 にすると、燃料が温まって反応度を下げる働きのほうが強く', `${positive.small} で落ち着き`],
      ['the standard value is −100 pcm/%', 'with +100 pcm/%', 'At 10 s', 'from 15% to 14.5%', `${positive.after} s later, fission power goes over ${positive.limit}`, '[Void coefficient] back to −100', `no higher than ${positive.negative.top}, and settles at ${positive.negative.settled}`, 'At +10, the warming fuel lowers reactivity by more than the voids raise it', `settles at ${positive.small}`],
    );
  },
  '沸騰水型の、増えると減るの向き（HLP-06）': () => {
    const { slower, faster, closed, held, pulled, positive } = bwr.ways;
    const pick = (isUp: boolean, up: string, down: string): string => (isUp ? up : down);
    const more = (isUp: boolean): string => pick(isUp, 'more', 'fewer');
    // 見どころ
    expectWords(look(1, 'bwr'), [`流れが減ると、泡が${pick(slower.void, '増えて', '減って')}、反応度が${pick(slower.reactivity, '上がる', '下がる')}ため`], [`With less flow there are ${more(slower.void)} voids, and reactivity ${pick(slower.reactivity, 'rises', 'falls')}`]);
    expectWords(
      look(2, 'bwr'),
      [`出ていけない蒸気が圧力を${pick(closed.pressure, '上げ', '下げ')}、泡が${pick(closed.void, '増え', 'つぶれて減り')}、反応度が${pick(closed.reactivity, '上がる', '下がる')}ため`, `使われない熱が出力を${pick(Number.parseFloat(facts.load.settled) > 100, '上げました', '下げました')}。沸騰水型では逆になる`],
      [`The steam that cannot leave ${pick(closed.pressure, 'raises', 'lowers')} the pressure, the voids ${pick(closed.void, 'grow', 'shrink')}, and reactivity goes ${pick(closed.reactivity, 'up', 'down')}`, `the unused heat ${pick(Number.parseFloat(facts.load.settled) > 100, 'raised', 'lowered')} the power. Here it does the opposite`],
    );
    expect(closed.power).toBe(true);
    expect([positive.power, positive.void, positive.reactivity]).toEqual([true, true, true]);
    expectWords(look(3, 'bwr'), [`ふつうの沸騰水型では${pick(BWR.core.void > 0, '正', '負')}で`, '出力が上がると泡が増え、増えた泡が、出力をさらに上げます', '正なら必ず上がり続けるわけではありません'], [`In ordinary boiling water reactors [Void coefficient] is ${pick(BWR.core.void > 0, 'positive', 'negative')}`, 'more power makes more voids, and more voids raise the power further', 'A positive value does not always mean that power keeps rising']);
    // 棒を抜いた後も、流量を下げた後も、元の高さには戻らない（値は help-facts.ts）。加圧水型では戻る
    expect(facts.rod.settled).toBe('100.0%');
    expectWords((texts) => texts.start.experiments.bwr.note!, ['[ボイド係数] が標準の負の値なら、制御棒を抜いたり、流量を変えたりすると、出力は、始めと違う高さで落ち着きます。定格から始まる加圧水型の実験のように、元の高さには戻りません'], ['With [Void coefficient] at its standard negative value, when you pull the rods or change the flow, power settles at a different level from the start. It does not return to where it was, as it does in the pressurized water experiments that start at rated power']);
    // ことば。棒を抜いて出力が上がったとき、流量を上げたとき、圧力が上がったとき
    expect([pulled.power, pulled.pressure]).toEqual([true, true]);
    expect(faster.void).toBe(closed.void);
    expectWords(rowOf('words', 6, '泡の割合'), [`出力が上がると${pick(pulled.void, '増え', '減り')}、流量か圧力が上がると${pick(faster.void, '増えます', '減ります')}`], [`goes ${pick(pulled.void, 'up', 'down')} when the power goes up, and ${pick(faster.void, 'up', 'down')} when the flow or the pressure goes up`]);
    expectWords(rowOf('words', 6, 'ボイド係数'), [`負なので、泡が増えると反応度が${pick(pulled.reactivity, '上がります', '下がります')}`], [`It is negative, so more voids mean ${pick(pulled.reactivity, 'more', 'less')} reactivity`]);
    // 係数が正なら、反応度と出力の向きが、逆になる。だから、文には「負なら」と書く（3G-01）
    const { reversed } = bwr.ways;
    expect([reversed.slower.void, reversed.closed.void, reversed.closed.pressure]).toEqual([slower.void, closed.void, closed.pressure]);
    expect([reversed.slower.reactivity, reversed.slower.power, reversed.closed.reactivity, reversed.closed.power]).toEqual([!slower.reactivity, !slower.power, !closed.reactivity, !closed.power]);
    expectWords(
      rowOf('words', 6, '再循環の流量'),
      [`増やすと泡が${pick(faster.void, '増え、減らすと減り', '減り、減らすと増え')}ます。ボイド係数が負なら、増やすと反応度が${pick(faster.reactivity, '上がり、減らすと下がる', '下がり、減らすと上がる')}`],
      [`More flow means ${more(faster.void)} voids, and less flow means ${pick(slower.void, 'more', 'fewer')}. With a negative void coefficient, reactivity goes ${pick(faster.reactivity, 'up', 'down')} with more flow and ${pick(slower.reactivity, 'up', 'down')} with less`],
    );
    expectWords(
      rowOf('words', 6, '圧力の調整'),
      [`圧力が上がるとタービンの弁を${pick(pulled.valve, '開き、下がると絞って', '絞り、下がると開いて')}`, `ボイド係数が負のときは、これが無いと、圧力が上がったときに、泡が${pick(held.void, '増えて', '減って')}出力が${pick(held.power, '上がり', '下がり')}、圧力がさらに${pick(held.pressure, '上がります', '下がります')}`],
      [`${pick(pulled.valve, 'Opens', 'Closes')} the turbine valve when the pressure rises, and ${pick(pulled.valve, 'closes', 'opens')} it when the pressure falls`, `With a negative void coefficient and without this control, a rise in pressure means ${more(held.void)} voids and ${pick(held.power, 'more', 'less')} power, and the pressure ${pick(held.pressure, 'rises', 'falls')} further`],
    );
    expectWords(rowOf('words', 6, '復水器への弁'), [`スクラムの後、蒸気が定格の ${bwr.bypass} を下回っている間、蒸気はタービンを通らず、この弁を通る`, 'その間、発電は 0 です'], [`after a scram, while the steam is under ${bwr.bypass} of the rated amount, it goes through this valve and not through the turbine`, 'During that time, no electricity is made']);
    expectWords(rowOf('words', 1, '減速材の効果'), ['加圧水型では、水が温まると薄くなります', '沸騰水型では、泡が増えると薄くなります'], ['In a pressurized water reactor, the water thins out when it warms', 'In a boiling water reactor, it thins out when there are more voids']);
    expectWords(rowOf('about', 1, '熱と圧力（沸騰水型）'), [`弁から出ていく蒸気より多いと${pick(closed.pressure, '上がります', '下がります')}`, '弁の開きと、圧力に比例します'], [`The pressure ${pick(closed.pressure, 'rises', 'falls')} when the core makes more steam than the valves let out`, 'proportional to its opening and to the pressure']);
    expectWords(rowOf('about', 1, '泡（沸騰水型）'), ['熱と流量の変化には、少し遅れて付いていきます'], ['It follows the heat and the flow with a short delay']);
  },
  '画面の見かたと、動かし方': () => {
    expectWords(rowOf('screen', 0, '[反応度]'), ['0 から左右に', '[1 つ前の記録]'], ['left or right from 0']);
    const spans = (language: Language): readonly string[] => Object.values(TEXTS[language].wave.spans).map((name) => `[${name}]`);
    expectWords(rowOf('screen', 0, '[波形]'), [spans('ja').join('・')], [`${spans('en').slice(0, -1).join(', ')} or ${spans('en').at(-1)}`]);
    expectWords(noteOf('screen', 0), ['1 つ選びます', `ほかの ${FIGURES.length - 1} つは`], ['Choose one figure', 'The other two are shown small']);
    expect(FIGURES.length - 1).toBe(2);
    expectWords(rowOf('screen', 1, '[計測]'), ['沸騰水型では、終わりの 2 つが'], ['For a boiling water reactor, the last two are']);
    expectWords(rowOf('screen', 1, '[組み替え]'), ['0 や無しにすると'], ['Set one to 0']);
    expect(Object.keys(TEXTS.ja.compare.names)).toHaveLength(2);
    expectWords(rowOf('screen', 1, '[前と後]'), ['比べ方は 2 通り'], ['There are 2 ways', 'the two reactors']);
    const { scramAt, mark } = facts.pump;
    // 谷に入る・出るときに区切ることは、谷の実験を進めながら確かめている（2G-03）
    expectWords(rowOf('moving', 0, '[Step]'), ['[1 区間]', `[1 秒] なら、${scramAt} 秒の次は ${mark} 秒`, '棒を全部抜けば臨界に届くかが変わったときにも区切ります'], ['[1 s]', `the step after ${scramAt} s ends at ${mark} s`, 'a step also ends when it changes whether the reactor could go critical with all rods out']);
    // 止まる目盛りは、session.test.ts と slow-session.test.ts で確かめている（STP-03・STP-11）
    expectWords(rowOf('moving', 0, '[次のできごとまで]'), ['次の 1 時間の目盛り', '次の 24 時間の目盛り'], ['the next full hour', 'the next full 24 hours']);
    const last = SPEEDS.at(-1)!;
    expectWords(rowOf('moving', 0, '[速さ]'), [`実際の ${SPEEDS.map((speed) => `${speed} 倍`).join('、')}から`], [`${SPEEDS.slice(0, -1).join(', ')} or ${last} times real time`]);
    const [least, most] = [BORON_RANGE.min, count(BORON_RANGE.max)];
    // ボタン 1 回の幅は、画面のテスト（tests/ui/boron.test.tsx）で確かめている
    expectWords(rowOf('moving', 2, '[ホウ素]'), [`${least} から ${most} までの整数`, '10 ずつ変える'], [`a whole number from ${least} to ${most}`, 'change it by 10']);
    // 沸騰水型の操作の範囲と、動く速さ（STP-15、PHY-21）。弁は、スクラムした後は動かせない（tests/bwr/session.test.ts）
    const { flow } = BWR_CONTROL_RANGES;
    expect([BWR.recirculation.rate, flow.min, flow.max]).toEqual([1, 60, 102]);
    expectWords(rowOf('moving', 2, '[流量]・[圧力の調整]・[弁]'), ['60% から 102% まで', '1 秒に 1% ずつ'], ['from 60% to 102%', 'by 1% each second']);
    expectWords(noteOf('moving', 1), [`${count(DEFAULT_HISTORY_LIMIT)} 件`], [`latest ${count(DEFAULT_HISTORY_LIMIT)} records`]);
  },
  '原子炉のことば': () => {
    // 一定の値に保てば、やがて正は増え、負は減る。変わっている途中では、正のまま下がるところがある（P13・P25、1G-02）
    const lasting = [100, -100].map((pcm) => stepResponse(pcm / 1e5, core.delayedFraction / 1e5, 2e-5).lasting);
    const past = until(playerOf('rod-out-1'), 16);
    const [earlier, later] = [read(past), read(act(past, (now) => now.step()))];
    expect([lasting[0]! > 0, lasting[1]! < 0, later.reactivity.total > 0, later.power < earlier.power]).toEqual([true, true, true, true]);
    expectWords(rowOf('words', 0, '反応度'), ['正の一定の値に保つと、出力はやがて増え続け', '負の一定の値に保つと、やがて減って', '変わっている途中では、正でも出力が下がる'], ['held at a constant positive value, power eventually keeps rising', 'held at a constant negative value, power eventually keeps falling', 'While reactivity is changing, power can fall even when reactivity is positive']);
    expectWords(rowOf('words', 0, 'pcm'), [`${1e5 / 1e4} 万分の 1`], [`1 pcm is one part in ${count(1e5)}`]);
    // 出るまでの遅れ（もとの寿命の平均）は、いちばん速い群が 1 秒足らず、いちばん遅い群が 1 分以上
    const lives = DELAYED_GROUPS.map(({ decay }) => 1 / decay);
    expect([Math.min(...lives) < 1, Math.max(...lives) > 60]).toEqual([true, true]);
    const share = `${core.delayedFraction / 1000}%`;
    expectWords(rowOf('words', 0, '遅発中性子'), ['1 秒足らずから 1 分以上', `全体の ${share}`], ['under 1 second to over 1 minute', `only ${share} of all neutrons`]);
    expectWords(rowOf('words', 0, '即発臨界'), [`${core.delayedFraction} pcm に届いたとき`], [`reaches ${core.delayedFraction} pcm`]);
    const [doppler, moderator] = [core.doppler, core.moderator].map((value) => `−${-value} pcm`);
    expectWords(rowOf('words', 1, '係数'), ['1 ℃ 上がったとき', `加圧水型の標準の値は、ドップラーが ${doppler}、減速材が ${moderator}`, `沸騰水型では、ドップラーが −${-BWR.core.doppler} pcm`], ['rises by 1 ℃', `${doppler} for Doppler and ${moderator} for the moderator`, `The boiling water reactor has −${-BWR.core.doppler} pcm for Doppler`]);
    const { xenon, boron } = SAMPLES['xenon-pit-1'];
    expectWords(rowOf('words', 2, 'ヨウ素とキセノン'), [`半分になるまでに ${xenon!.iodineHalfLife} 時間`, `（${xenon!.xenonHalfLife} 時間で半分）`], [`${xenon!.iodineHalfLife} hours to fall by half`, `by half in ${xenon!.xenonHalfLife} hours`]);
    // わけは、谷の実験を進めながら確かめている（2G-01）
    expectWords(rowOf('words', 2, 'ヨウ素の谷'), ['中性子を吸って減ることがほとんど無くなる一方で、残っているヨウ素から増え続け', '増えるぶんより、自然に壊れるぶんのほうが多くなると、キセノンは減り始め'], ['hardly any xenon is used up', 'goes on making more', 'xenon decays faster than it is made, the xenon starts to fall']);
    expectWords(rowOf('words', 2, 'ホウ素'), [`${1e6 / 1e4} 万分の 1`, `1 ppm 薄めると、反応度は ${-boron!.worth} pcm 上がり`], [`1 ppm is one part in ${count(1e6)}`, `by 1 ppm raises reactivity by ${-boron!.worth} pcm`]);
    const [heat, electric] = [`${count(core.power)} MWt`, `${count(secondary.electric)} MWe`];
    expect([BWR.core.power, BWR.turbine.electric]).toEqual([core.power, secondary.electric]); // どちらの型も同じ
    expectWords(rowOf('words', 3, '定格'), [`熱出力が ${heat}、発電が ${electric}`], ['for both reactor types', `${heat} of thermal power and ${electric}`]);
    expectWords(rowOf('words', 4, '負荷'), ['定格を 100% と'], ['The rated value is 100%']);
    const [open, close] = [pressurizer.reliefOpen, pressurizer.reliefClose].map((value) => `${value.toFixed(2)} MPa`);
    expectWords(rowOf('words', 4, '加圧器・逃がし弁'), [`${open} に届くと`, `${close} まで下がると`], [`reaches ${open}`, `falls to ${close}`]);
    expectWords(rowOf('words', 4, '2 次系の弁'), [`${secondary.dumpFrom} ℃ を超えると`], [`over ${secondary.dumpFrom} ℃`]);
    expectWords(rowOf('words', 4, '沸騰までの余裕'), ['あと何 ℃'], []);
    expectWords(rowOf('words', 6, '泡の割合'), [`定格では ${bwr.void} です`], [`At rated power it is ${bwr.void}`]);
    expectWords(rowOf('words', 6, 'ボイド係数'), ['1 ポイント増えたとき', `標準の値は −${-BWR.core.void} pcm で`], ['rises by 1 percentage point', `The standard value is −${-BWR.core.void} pcm`]);
    const [begins, full] = [BWR.vessel.reliefOpen, BWR.vessel.reliefFull].map((value) => `${value.toFixed(2)} MPa`);
    expectWords(rowOf('words', 6, '逃がし弁'), [`${begins} を超えると開き始め、${full} で全開`], [`goes over ${begins}, and is fully open at ${full}`]);
  },
  '計算していること': () => {
    /** 内訳のうち、その実験で動くもの */
    const partsOf = (id: SampleId): number => {
      const { total: _, xenon, boron, ...parts } = inspect(plantOf(id), playerOf(id).record.state).reactivity;
      return Object.keys(parts).length + (plantOf(id).slow === null ? 0 : [xenon, boron].length);
    };
    expect([FAST_SAMPLE_IDS, SLOW_SAMPLE_IDS, STARTUP_SAMPLE_IDS, ['auto-step-1'], ['auto-night-1']].map((ids) => [...new Set((ids as readonly SampleId[]).map(partsOf))])).toEqual([[3], [5], [3], [3], [5]]);
    expectWords(rowOf('about', 1, '反応度'), ['加圧水型では、制御棒、ドップラー、減速材の、3 つの足し算', '5 つの足し算', '沸騰水型では、制御棒、ドップラー、泡の、3 つの足し算'], ['the sum of 3 parts: the rods, Doppler and the moderator', 'the sum of 5 parts', 'the sum of 3 parts: the rods, Doppler and the voids']);
    expect(Object.keys(inspect(plantOf('bwr-steady-1'), initialState(plantOf('bwr-steady-1'))).reactivity)).toEqual(['rods', 'doppler', 'void', 'total']);
    expectWords(rowOf('about', 1, '核分裂の出力'), ['炉心を 1 点とみなし', `${DELAYED_GROUPS.length} つの群`], ['treated as 1 point', `in ${DELAYED_GROUPS.length} groups`]);
    expectWords(rowOf('about', 1, '崩壊熱'), [`${DECAY_GROUPS.length} つの群`], [`${DECAY_GROUPS.length} groups`]);
    expectWords(rowOf('about', 1, '熱（加圧水型）'), ['3 つの温度'], ['3 temperatures: the fuel, the primary water, and the secondary side']);
    expectWords(noteOf('about', 1), [`${1000 / TICKS_PER_SECOND} ミリ秒ずつ`], [`${1000 / TICKS_PER_SECOND} milliseconds at a time`]);
    // キセノンとホウ素を足しても、1 時間までの熱出力は、1 秒ごとに比べて定格の 0.2% と違わず、スクラムも同じ
    // 「自動で温度を合わせる」は、10 分まで。その先では、キセノンに合わせて制御棒が動き、定格の 1% まで違う
    const spans = [...FAST_SAMPLE_IDS.map((id) => [id, 3600] as const), ['auto-step-1', 600] as const];
    expect(spans).toHaveLength(5);
    const { xenon, boron } = SAMPLES['xenon-day-1'];
    for (const [id, seconds] of spans) {
      const [without, added] = [hourWith(SAMPLES[id]), hourWith({ ...SAMPLES[id], xenon: xenon!, boron: boron! })];
      expect(Math.max(...added.powers.slice(0, seconds).map((each, i) => Math.abs(each - without.powers[i]!))), id).toBeLessThan(0.002);
      expect([id, added.scram?.reason]).toEqual([id, without.scram?.reason]);
      expect(added.scram?.tick ?? 0).toBeCloseTo(without.scram?.tick ?? 0, 6);
    }
    expectWords(rowOf('about', 2, '加圧水型の 5 つの実験のキセノンとホウ素'), ['加圧水型の 5 つの実験', '見どころは 1 時間まで（[自動で温度を合わせる] では 10 分まで）に'], ['in 5 PWR experiments', 'within 1 hour (within 10 minutes in [Rods on automatic])']);
    // 沸騰水型の見どころを、10 分までの計算から求めている（bwr/help-facts.ts）
    expectWords(rowOf('about', 2, '沸騰水型のキセノンとホウ素'), [`${SAMPLE_IDS.bwr.length} つの実験の、どれでも`, '始めから 10 分までに'], [`any of the ${SAMPLE_IDS.bwr.length} experiments`, 'within 10 minutes of the start']);
    expectWords(rowOf('about', 5, '流量が少ないときの、出力の揺れ'), ['流量は 60% より下げられません'], ['the flow cannot go below 60%']);
    expectWords(rowOf('about', 2, '発電の効率'), [`熱の ${EFFICIENCY} が電気`], [`${EFFICIENCY} of the heat`]);
  },
  '計算の範囲の端': () => {
    const limit = `${count(core.fuelLimit)} ℃`;
    expectWords(rowOf('about', 6, '圧力（加圧水型）'), [f.pressure(PRESSURE_LIMIT)], [f.pressure(PRESSURE_LIMIT)]);
    expectWords(rowOf('about', 6, '加圧器（加圧水型）'), [`残り ${VOLUME_LIMIT} m³`], [`Only ${VOLUME_LIMIT} m³`]);
    expectWords(rowOf('about', 6, '即発臨界'), [`${core.delayedFraction} pcm に届いた`, '炉心を 1 点とみなす'], [`reaches ${core.delayedFraction} pcm`, 'the core as 1 point']);
    expectWords(rowOf('about', 6, '燃料の温度'), [limit], [limit]);
    expect([BWR.core.delayedFraction, BWR.core.fuelLimit]).toEqual([core.delayedFraction, core.fuelLimit]); // どちらの型も同じ
    const [safety, lowest] = [SAFETY_PRESSURE, DEPRESSURIZED].map((value) => f.pressure(value));
    expectWords(rowOf('about', 6, '圧力（沸騰水型）'), [`安全弁の開く ${safety} に届いたときと、${lowest} まで下がったとき`], [`reaches ${safety}, where the safety valves open, or falls to ${lowest}`]);
  },
  '出典のある値と、仮の値（GEN-05）': () => {
    expectWords(rowOf('about', 7, '遅発中性子'), [`${DELAYED_GROUPS.length} つの群`], [`the ${DELAYED_GROUPS.length} groups`]);
    // 表との差は、constants.test.ts で、1 日より先まで 2% 以内と確かめている
    expectWords(rowOf('about', 7, '崩壊熱'), ['1 日後まで、表との差は 2% より小さく'], ['Up to 1 day after shutdown, the difference from the table is under 2%']);
    const fall = 2.3;
    expect([scramShare(fall), scramShare(fall - 0.01) < 1]).toEqual([1, true]);
    expectWords(rowOf('about', 7, '原子炉のつくり（加圧水型）'), [`平均の温度 ${core.fuelTemperature} ℃`, `${fall} 秒の落ち方`], [`temperature of ${core.fuelTemperature} ℃`, `its ${fall} s fall`]);
    expectWords(rowOf('about', 7, '圧力と温度の設定（加圧水型）'), [`${trips.highPressure} MPa と ${trips.lowPressure} MPa`, '出力 0 で待つとき'], [`at ${trips.highPressure} MPa and ${trips.lowPressure} MPa`, 'wait at 0 power']);
    expect(SAMPLES['startup-critical-1'].trips.startupPower).toBe(25);
    expectWords(rowOf('about', 7, '圧力と温度の設定（加圧水型）'), ['核分裂の出力 25% の自動スクラム'], ['scram at a fission power of 25%']);
    const { xenon, boron } = SAMPLES['xenon-pit-1'];
    for (const id of SLOW_SAMPLE_IDS) expect([id, SAMPLES[id].xenon, { ...SAMPLES[id].boron, start: 0 }]).toEqual([id, xenon, { ...boron, start: 0 }]);
    expectWords(rowOf('about', 7, 'ヨウ素とキセノン'), [`効き目 ${count(xenon!.worth)} pcm`], [`effect of ${count(xenon!.worth)} pcm`]);
    expectWords(rowOf('about', 7, 'ホウ素'), [`1 ppm あたり −${-boron!.worth} pcm`, `1 時間に ${boron!.dilution}%`, `${count(boron!.supply)} ppm の水`, `が ${boron!.boration}% で`], [`−${-boron!.worth} pcm for each ppm`, `at ${boron!.dilution}% per hour`, `at ${boron!.boration}% per hour`, `water of ${count(boron!.supply)} ppm`]);
    // 沸騰水型の、出典のある値
    const { core: boiling, vessel, turbine, trips: limitsOfBwr } = BWR;
    expect([travelIn(SCRAM_TIME), travelIn(SCRAM_TIME - 0.01) < 1, Math.round(SCRAM_TIME * 100)]).toEqual([1, true, 308]);
    expectWords(rowOf('about', 7, '原子炉のつくり（沸騰水型）'), [`平均の温度 ${boiling.fuelTemperature} ℃`, `スクラムの ${SCRAM_TIME} 秒の動き`], [`temperature of ${boiling.fuelTemperature} ℃`, `in the ${SCRAM_TIME} s of a scram`]);
    expectWords(rowOf('about', 7, '係数と設定（沸騰水型）'), [`−${-boiling.doppler} pcm/K`, `ボイド係数 −${-boiling.void} pcm/%`, `定格の圧力 ${vessel.pressure} MPa`, `核分裂の出力 ${limitsOfBwr.power}% と圧力 ${limitsOfBwr.highPressure} MPa`], [`−${-boiling.doppler} pcm/K`, `void coefficient of −${-boiling.void} pcm/%`, `rated pressure of ${vessel.pressure} MPa`, `fission power of ${limitsOfBwr.power}% and at ${limitsOfBwr.highPressure} MPa`]);
    // 仮の値
    expect([rods.strokeTime, BWR.turbine.electric / BWR.core.power]).toEqual([BWR.rods.strokeTime, secondary.electric / core.power]);
    expectWords(rowOf('about', 8, 'どちらの型にも使う値'), [`割合 ${core.delayedFraction} pcm`, `端から端まで ${rods.strokeTime} 秒`, `上限 ${count(core.fuelLimit)} ℃`], ['For both reactor types', `neutrons, ${core.delayedFraction} pcm`, `${rods.strokeTime} s from end to end`, `limit of ${count(core.fuelLimit)} ℃`]);
    expectWords(rowOf('about', 8, '反応度（加圧水型）'), [`係数 −${-core.moderator} pcm/K`, `効き目 ${count(rods.worth)} pcm`], [`coefficient, −${-core.moderator} pcm/K`, `rods, ${count(rods.worth)} pcm`]);
    expectWords(rowOf('about', 8, '泡（沸騰水型）'), [`速さの比 ${boiling.slip} は`, `時間の ${boiling.voidDelay} 秒`], [`steam and water, ${boiling.slip}, was`, `delay of the voids, ${boiling.voidDelay} s`]);
    expectWords(
      rowOf('about', 8, '蒸気と弁（沸騰水型）'),
      [`体積 ${vessel.steam} m³`, `そろうまでの ${vessel.mixing} 秒`, `弁の遅れ ${turbine.valveDelay} 秒と、開きの上の端 ${turbine.valveMax}%`, `弁の 1 秒に ${turbine.valveRate}% と、流量の 1 秒に ${BWR.recirculation.rate}% の速さ`],
      [`volume of steam, ${vessel.steam} m³`, `the ${vessel.mixing} s for the steam and the water`, `valve delay of ${turbine.valveDelay} s and its largest opening of ${turbine.valveMax}%`, `by hand, ${turbine.valveRate}% per second, and of the flow, ${BWR.recirculation.rate}% per second`],
    );
    expectWords(rowOf('about', 8, '制御棒（沸騰水型）'), [`効き目 ${count(BWR.rods.worth)} pcm`], [`rods, ${count(BWR.rods.worth)} pcm`]);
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
    expectWords(rowOf('about', 8, '熱と流量（加圧水型）'), [`熱容量 ${secondary.heatCapacity} MJ/K`, `浮く力が無いとして、ポンプを止めてから流量が半分になるまでの ${halving} 秒`, '高さ 10 m'], [`secondary side, ${secondary.heatCapacity} MJ/K`, `the ${halving} s for the flow to halve after the pump stops, without the lift of the warm water`, 'the height of 10 m']);
    expectWords(rowOf('about', 8, 'スクラムの条件（加圧水型）'), [`出力 ${trips.power}% と、流量 ${trips.flow}%`], [`power of ${trips.power}%, and a flow of ${trips.flow}%`]);
    const { approach } = startup;
    expect([1 / approach.source, Number.parseFloat(approach.calculated).toFixed(1)]).toEqual([1e6, approach.critical.replace('%', '')]);
    expectWords(rowOf('about', 8, '起動（加圧水型）'), ['1 秒に、定格の中性子の 100 万分の 1', `効き目は、${approach.shutdownRods} pcm`, `棒の位置 ${approach.critical} は、ほかの値から計算した ${approach.calculated} を丸めた`], [`one part in ${count(1 / approach.source)} of the neutrons at rated power`, `shutdown rods is ${approach.shutdownRods} pcm`, `at the starting temperature, ${approach.critical}, was rounded from ${approach.calculated}`]);
    const [[, low, high]] = TWELVE as [(typeof TWELVE)[number]];
    const change = `${Math.round((1 - low / core.fuelHeatCapacity) * 100)}%`;
    expect(high / core.fuelHeatCapacity).toBeCloseTo(1.2, 12);
    const [, [heatPath, lowest, highest]] = BWR_TWELVE as unknown as readonly [unknown, (typeof BWR_TWELVE)[number]];
    expect([heatPath, lowest / boiling.fuelHeatCapacity, highest / boiling.fuelHeatCapacity, BWR_TWELVE.length]).toEqual(['core.fuelHeatCapacity', expect.closeTo(0.8, 12), expect.closeTo(1.2, 12), TWELVE.length]);
    // 結末は、samples.test.ts・bwr/outcomes.test.ts と、`npm run test:full`（TST-03・TST-07・TST-12）で確かめている。
    // 「圧力の調整を止める」は、核分裂の出力でスクラムする組があり（P56）、「正のボイド係数」の +100 は増減しない（P50）
    expectWords(
      noteOf('about', 8),
      [`など ${TWELVE.length} 個の値を、それぞれ ${change} 増減`, `加圧水型の ${SAMPLE_IDS.pwr.length} の実験では、結末は変わりません`, `負荷を 10% まで上げると、加圧器の水が残り ${VOLUME_LIMIT} m³ まで減って、途中で終わる組み合わせがあります`, `沸騰水型の ${SAMPLE_IDS.bwr.length} つの実験でも、落ち着くか、スクラムするかは変わりません`, 'ボイド係数の +100 は増減していません'],
      [`${TWELVE.length} values`, `raised or lowered by ${change}`, `In the ${SAMPLE_IDS.pwr.length} pressurized water experiments, the outcomes stay the same`, `raise the load to 10%, though, some combinations end on the way, when only ${VOLUME_LIMIT} m³ of water is left in the pressurizer`, `the ${SAMPLE_IDS.bwr.length} boiling water experiments, whether the reactor settles or scrams stays the same`, 'the void coefficient of +100 was not raised or lowered'],
    );
  },
};

/** 計算や決まりと関わらない、数の入った言い回し。題の印の中の名前と、文書の名前も入る */
const USUAL: Readonly<Record<Language, RegExp>> = {
  ja: /[12] 次[系側]|1 つ前の記録|1 つ前|1 つずつ|1 つだけ|\[1 区間\]|\[この値で、始めからやり直す\]|一覧|一定|一気に|一瞬|一度|一回り|半減期|倍率|何倍|LA-11534-T|ウラン 235|ANS-5\.1（1973）|DOC\(99\)8|DOC\(2001\)1|IAPWS-IF97/g,
  en: /from the first screen|Once (?:they settle|heat begins)|each second|another experiment first|before this one|one at a time|the one just before|works once|at once|\btwo (?:buttons|reactors)|comes first|warms first|Set one to|Press one to|it is the button|run one|Use this one|Both are products|half-lives|on one side|Here both stay|both in ppm|LA-11534-T|uranium-235|ANS-5\.1 \(1973\)|DOC\(99\)8|DOC\(2001\)1|IAPWS-IF97/gi,
};
const NUMBER: Readonly<Record<Language, RegExp>> = {
  ja: /[0-9]|[一二三四五六七八九十半倍]/,
  en: /[0-9]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|half|halve|once|twice|both)\b/i,
};
/** 確かめた言葉と、実験の名前（画面と同じことは、別に確かめている）を除いた残り */
const restOf = (language: Language, text: string, words: readonly string[]): string => [...words, ...Object.values(TEXTS[language].samples)].reduce((now, word) => now.replaceAll(word, ''), text).replace(USUAL[language], '');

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

  it('リポジトリの中へのリンクと、その言語の写真 6 枚が、実際にある', () => {
    for (const language of BOTH) {
      const inside = links(readme(language)).filter((link) => !link.startsWith('https:'));
      expect(inside.filter((link) => !existsSync(place(link)))).toEqual([]);
      expect(inside.filter((link) => link.startsWith('docs/images/'))).toEqual(['peak', 'settled', 'pit', 'startup', 'night', 'bwr'].map((name) => `docs/images/${name}-${language}.png`));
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
      // 実験の一覧は、炉型で分ける（7.11）
      const [, ...lists] = sectionOf(language, 2).split(/^### /m);
      expect(lists).toHaveLength(TYPES.length);
      for (const [i, type] of TYPES.entries()) {
        const rows = lists[i]!.split('\n').filter((line) => /^\| (?!実験 |Experiment )/.test(line));
        expect(rows.map((line) => line.split(' | ')[0]!.slice(2))).toEqual(SAMPLE_IDS[type].map((id) => TEXTS[language].samples[id]));
      }
      const names = [...text.matchAll(/`([^`/]+)`/g)].map(([, name]) => name!).filter((name) => name !== '?');
      expect(names.length).toBeGreaterThan(5);
      expect(names.filter((name) => !NAMES[language].has(name))).toEqual([]);
      expect([...text.matchAll(/「([^」]+)」|“([^”]+)”/g)].map(([, ja, en]) => ja ?? en)).toEqual([HELP_TEXTS[language].tabs.about]);
      expect(text).not.toMatch(/モデル|見本|初めて|唯一|\bmodels?\b|\bsamples?\b|for the first time|the only\b/i);
    }
  });

  it('対になる行は、画面の同じ項目を指す', () => {
    // 画面に無い名前は、上のテストが見つける。同じ文字の項目が 2 つ以上あることがあるので、鍵の道が 1 つでも重なればよい。1 行の中の順は、言語で違ってよい
    const keysOf = (language: Language, line: string): readonly (readonly string[])[] => [...line.matchAll(/`([^`]+)`/g)].map(([, name]) => [...(NAMES[language].get(name!) ?? [])]).filter((keys) => keys.length > 0);
    const [ja, en] = BOTH.map((language) => readme(language).replaceAll(/```[\s\S]*?```/g, '').split('\n').filter((line) => line !== '').map((line) => keysOf(language, line)));
    expect(ja!.length).toBe(en!.length);
    const apart = ja!.flatMap((names, i) => (names.length === en![i]!.length && names.every((keys) => en![i]!.some((others) => keys.some((key) => others.includes(key)))) && en![i]!.every((keys) => names.some((others) => keys.some((key) => others.includes(key)))) ? [] : [[i, names, en![i]]]));
    expect(apart).toEqual([]);
    expect(ja!.flat().length).toBeGreaterThan(5);
  });

  it('書いた数は、計算と決まりから求めた値と同じで、確かめていない数が無い', () => {
    const { rod, load, pump, pit, day, boron } = facts;
    const [all, electric, limit, records] = [count(core.power), count(secondary.electric), `${count(core.fuelLimit)} ℃`, count(DEFAULT_HISTORY_LIMIT)];
    const { flow, valve, positive } = bwr;
    const { approach, critical } = startup;
    const [multiples, guesses] = [approach.multiples, approach.guesses];
    /** 定格から始まる、起動と自動の調整のほかも入れた、加圧水型の実験の数と、キセノンを計算する・しない、加圧水型の実験の数 */
    const [rated, slow, plain] = [SAMPLE_IDS.pwr.length - STARTUP_SAMPLE_IDS.length, SLOW_SAMPLE_IDS.length + 1, FAST_SAMPLE_IDS.length + STARTUP_SAMPLE_IDS.length + 1];
    const { step: day1, night } = auto;
    expect([FIGURES.length, SAMPLE_IDS.pwr.length, SLOW_SAMPLE_IDS.length, rated, slow, plain, STARTUP_SAMPLE_IDS.length, AUTO_SAMPLE_IDS.length, SAMPLE_IDS.bwr.length, approach.schedule.length]).toEqual([3, 11, 3, 9, 4, 7, 2, 2, 4, 3]);
    expect(slow + plain).toBe(SAMPLE_IDS.pwr.length);
    // 沸騰水型の操作の値は、案内の見どころと同じに、「沸騰水型の実験の見どころ」で確かめている
    const lowest = f.pressure(DEPRESSURIZED);
    // 表の並びも、終わりの 2 つが自動の調整の実験、その前の 2 つが起動の実験で、その前の 3 つと、いちばん終わりの 1 つが、キセノンとホウ素を計算する実験
    expect(SAMPLE_IDS.pwr.slice(FAST_SAMPLE_IDS.length)).toEqual([...SLOW_SAMPLE_IDS, ...STARTUP_SAMPLE_IDS, ...AUTO_SAMPLE_IDS]);
    expect(SAMPLE_IDS.pwr.filter((id) => plantOf(id).slow !== null)).toEqual([...SLOW_SAMPLE_IDS, SAMPLE_IDS.pwr.at(-1)]);
    for (const id of ['load-drop-1', 'xenon-day-1'] as const) expect(SAMPLES[id].schedule[0]!.set.load).toBe(90);
    expect([SAMPLES['boron-dilute-1'].boron!.start, SAMPLES['boron-dilute-1'].schedule[0]!.set.boron]).toEqual([800, 790]);
    const lengths = (language: Language): readonly string[] => SECTION_LENGTHS.map((length) => TEXTS[language].controls.lengths[length]);
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [
        `選んだ長さ（${lengths('ja').join('、')}）`, `実際の ${SPEEDS[0]} 倍から ${SPEEDS.at(-1)} 倍`, `新しいほうから ${records} 件`, `${FIGURES.length} つの図`, `### 加圧水型の ${SAMPLE_IDS.pwr.length} の実験`, `### 沸騰水型の ${SAMPLE_IDS.bwr.length} つの実験`,
        `少し抜いて ${rod.end - rod.at} 秒後の画面`, `熱出力が ${rod.peak} で山`, '始めから 10 分の画面', '100% に戻るまで',
        `出る熱 ${all} MW と`, '反応度は 0 のまま', `電気になるのは ${electric} MW で、残りの ${WASTE} MW`, `熱出力は ${rod.peak} まで上がる`, `${rod.settled} に戻る`, '負荷を 90% に下げると', `熱出力も ${load.settled} まで`, `${pump.after} 秒後にスクラム`, `1 時間後にまだ ${pump.decay} MW の崩壊熱`,
        '炉心は 1 点と', `タービンが使う熱の ${EFFICIENCY}`, `スクラムの後、蒸気が定格の ${bwr.bypass} を下回っている間は、タービンを通さずに復水器へ流し、発電を 0 とします`, `反応度が ${core.delayedFraction} pcm に`, `平均の温度が ${limit}`, `遅発中性子の ${DELAYED_GROUPS.length} つの群`, `崩壊熱の ${DECAY_GROUPS.length} つの群`, '出力 0 で待つとき', 'Node.js 22.12 以上（23 と 25 を除く）',
        'キセノンとホウ素を計算する実験では、その 2 つも', `${pit.short} 時間後には、制御棒を全部抜いても`, `また届くようになるのは、${pit.enough} 時間後`, '負荷を 90% に下げた後', `熱出力は ${day.power} のまま`, `4 時間後の ${day.low} から 1 日後の ${day.late} まで`, `${boron.arrival} 分かけて 800 ppm から 790 ppm に`, `熱出力は ${boron.settled} に戻る`, `起動の前に並ぶ ${SLOW_SAMPLE_IDS.length} つと、いちばん終わりの 1 つ`, `計算するのは、加圧水型の ${slow} つの実験だけ`, `加圧水型のほかの ${plain} つと、沸騰水型の ${SAMPLE_IDS.bwr.length} つでは`, 'キセノンの、24 時間の画面', '反応度が 0 を下回ってから',
        `炉心の ${bwr.void} は泡`, '100% から 60% に減らす', `泡が${bwr.ways.slower.void ? '増えて' : '減って'}反応度が${bwr.ways.slower.reactivity ? '上がる' : '下がる'}。制御棒を動かさない`, `圧力が${bwr.ways.closed.pressure ? '上がって' : '下がって'}泡が${bwr.ways.closed.void ? '増え' : '減り'}、熱出力は`, `泡が増えると反応度が${bwr.ways.positive.reactivity ? '上がる' : '下がる'}、仮の原子炉`, `熱出力は ${flow.settled} で落ち着く`, '弁を 95% まで絞る', '熱出力は、逆に上がる', `いちばん高いのは、その少し前の ${valve.top}`, `${valve.after} 秒後に、圧力が高すぎて`, '15% から 14.5% に', `${positive.after} 秒後にスクラム`, `${positive.negative.settled} で落ち着く`, `圧力が ${lowest} まで下がった`,
        '1 目盛りごとに 10 倍になる縦軸で', `終わりの ${AUTO_SAMPLE_IDS.length} つは、制御棒を自動で動かす実験、その前の ${STARTUP_SAMPLE_IDS.length} つは、起動の実験`, `ほかの ${rated} つは、定格で`, `加圧水型の終わりの ${AUTO_SAMPLE_IDS.length} つの実験だけ`, `制御棒を ${approach.schedule.length} 回に分けて抜く`, `始めの ${multiples.join('、')}になる`, `${guesses.join('、')} と、本当の位置の ${approach.critical} に近づく`, `約 ${critical.minutes} 分ごとに 10 倍になる`, `20 分後の熱出力は、まだ定格の ${critical.early}`, `燃料と水が${critical.isWarmer ? '温まって' : '冷えて'}反応度が${critical.isLower ? '下がり' : '上がり'}、1 時間後に、定格の ${critical.power} で`,
        '始めから 1 時間の画面', '1 目盛りごとに 10 倍になる縦軸の上', `定格の ${critical.power} で平らに`, `反応度の合計が 0 をわずかに越えてから、ほぼ 0 まで${critical.isLower ? '下がる' : '上がる'}`, `約 ${approach.loadMax} の出力に`, '負荷が 0 なら', '核分裂の出力 25% の自動スクラム',
        `制御棒が、自動で ${day1.rods[0]} から ${day1.rods[1]} まで入る`, `目標の ${day1.goal} に近い ${day1.water} で落ち着く`, `熱出力は同じ ${day1.power} でも、水は ${day1.off.water} に上がったまま`,
        `負荷を ${night.loads[0]} に下げ、${night.hours} 時間後に ${night.loads[1]} に戻す。夜の間に、${night.ways.isRising ? '増える' : '減る'}キセノンに合わせて制御棒が抜けていく`, `水は目標より ${night.gap} ℃ 低くなり、タービンが使える熱は、${night.lack.minutes} 分の間、負荷に届かない`, '夜に下げて、朝に戻す実験の、24 時間の画面', `1 分に ${night.rate} の変わり方`,
        '付録 A.1（加圧水型）、7.2（沸騰水型）、8.2（起動）、9.2（制御棒の自動の調整）',
      ],
      en: [
        `the length you choose (${lengths('en').slice(0, -1).join(', ')} or ${lengths('en').at(-1)})`, `at ${SPEEDS[0]} to ${SPEEDS.at(-1)} times real time`, `last ${records} records`, 'Compare three figures', 'Eleven experiments with a pressurized', 'Four experiments with a boiling',
        `The screen ${rod.end - rod.at} seconds after`, `peaked at ${rod.peak}`, 'Pull the rods a little, at 10 minutes', 'returning to 100%',
        `The ${all} MW of heat`, 'reactivity stays at 0', `${electric} MW becomes electricity, and the other ${WASTE} MW`, `rises to ${rod.peak}`, `power returns to ${rod.settled}`, 'goes down to 90%', `falls to ${load.settled} too`, `scrams ${pump.after} s later`, `after 1 hour decay heat still gives ${pump.decay} MW`,
        'The core is treated as 1 point', `set to ${EFFICIENCY} of the heat`, `after a scram, while the steam is under ${bwr.bypass} of the rated amount, it goes to the condenser and not through the turbine, and the output is 0`, `reactivity reaches ${core.delayedFraction} pcm`, `temperature reaches ${limit}`, `the ${DELAYED_GROUPS.length} groups of delayed neutrons`, `The ${DECAY_GROUPS.length} groups of decay heat`, 'waits at 0 power', 'Node.js 22.12 or later, except 23 and 25',
        'calculate xenon and boron, those two have bars', `From ${pit.short} hours to ${pit.enough} hours, the reactor could not go critical`, `stays at ${day.power}`, `from ${day.low} at 4 hours to ${day.late} at 1 day`, `from 800 ppm to 790 ppm over ${boron.arrival} minutes`, `returns to ${boron.settled}. What`, 'The three just before the startup experiments, and the very last one, calculate xenon and boron', 'calculated in four experiments only', 'not calculated in its other seven, or in the four with the boiling', 'Xenon after shutdown, at 24 hours', 'going under 0 and coming back',
        `${bwr.void} of the core is voids`, 'from 100% to 60%', `there are ${bwr.ways.slower.void ? 'more' : 'fewer'} voids and reactivity ${bwr.ways.slower.reactivity ? 'rises' : 'falls'}. The rods do not move`, `the pressure ${bwr.ways.closed.pressure ? 'rises' : 'falls'}, the voids ${bwr.ways.closed.void ? 'grow' : 'shrink'}, and thermal power goes up instead`, 'Thermal power is highest shortly before that', `more voids ${bwr.ways.positive.reactivity ? 'raise' : 'lower'} reactivity`, `settles at ${flow.settled}`, 'closes to 95%', `at ${valve.top}`, `high pressure ${valve.after} s after`, 'from 15% to 14.5%', `scrams ${positive.after} s later`, `settles at ${positive.negative.settled}`, `falls to ${lowest}`,
        'each line is 10 times the one below.', 'The last two move the rods automatically, and the two before them are the startup experiments', 'The other nine start from a reactor running at rated power', 'only in the last two experiments with the pressurized water reactor', `the rods come out in ${approach.schedule.length} stages`, `at ${multiples.map((each) => each.replace(' 倍', '')).join(', ').replace(/, ([^,]+)$/, ' and $1')} times the start`, `from ${guesses[0]} to ${guesses[1]} and ${guesses[2]}, close to the true position of ${approach.critical}`, `10 times about every ${critical.minutes} minutes`, `thermal power at 20 minutes is still ${critical.early} of rated power`, `the fuel and the water ${critical.isWarmer ? 'warm up' : 'cool'}, reactivity ${critical.isLower ? 'falls' : 'rises'}, and at 1 hour power has almost settled at ${critical.power}`,
        'Pass criticality, at 1 hour', 'each line is 10 times the one below and then', `levels off at ${critical.power} of rated power`, `goes slightly over 0 and then ${critical.isLower ? 'falls back' : 'rises'} to nearly 0`, `a power of about ${approach.loadMax}`, 'with a load of 0', 'scram at a fission power of 25%',
        `the rods go in on their own, from ${day1.rods[0]} to ${day1.rods[1]}, and the primary water settles at ${day1.water}, close to the target of ${day1.goal}`, `thermal power is the same ${day1.power}, but the water stays up at ${day1.off.water}`,
        `The load goes down to ${night.loads[0]}, and back up to ${night.loads[1]} after ${night.hours} hours. During the night, the rods come out as xenon ${night.ways.isRising ? 'builds up' : 'falls'}`, `The water falls ${night.gap} ℃ below the target, and for ${night.lack.minutes} minutes the turbine cannot meet the load`, 'Overnight load dip, at 24 hours', `changes by ${night.rate} per minute`,
        'appendix A.1 (pressurized water), section 7.2 (boiling water), section 8.2 (startup) and section 9.2 (automatic rod control)',
      ],
    };
    /** 数と関わらない言い回しと、題名や文書の名前 */
    const usual: Readonly<Record<Language, RegExp>> = {
      ja: /Z80|1 命令ずつ|1 ビートずつ|1 つ戻れます|表 E-I|DOC\(2001\)1|(?:1\.[27]|2\.1|3\.2|4\.1|7\.3|8\.1|10\.2|12\.2) 節|4 章|付録 2|値の一つ一つ|一覧|何倍/g,
      en: /Z80|one (?:instruction|beat) at a time|first steps|one by one|(?:press|`) (?=`Step Back` once)|`Step Back` once|appendix 2|DOC\(2001\)1|section (?:1\.[27]|2\.1|3\.2|4\.1|7\.3|8\.1|10\.2|12\.2)|chapter 4|both in Japanese/g,
    };
    for (const language of BOTH) {
      const text = readme(language).replaceAll(/```[\s\S]*?```/g, '').replaceAll(/\]\([^)\s]+(?:\([^)]*\))?[^)\s]*\)|<https:[^>]+>/g, ']');
      for (const word of words[language]) expect(text, word).toContain(word);
      const left = text.split('\n').map((line) => restOf(language, line, words[language]).replace(usual[language], '')).filter((line) => NUMBER[language].test(line));
      expect(left).toEqual([]);
    }
  });

  it('仮の値があることと、計算しない大事なものを書く（GEN-05・HLP-02）', () => {
    for (const word of ['桁を合わせた**仮の値**', '実在の原子炉を再現したものではありません', '制御棒を自動で動かすのは、加圧水型の終わりの 2 つの実験だけです', '制御棒の自動の調整には、ホウ素の自動の調整、温度を測る遅れと、それを補う回路、制御棒を入れてよい深さの決まり、制御棒の位置による炉心の上下の出力の偏りを、入れていません', 'キセノンとホウ素を計算するのは、加圧水型の 4 つの実験だけです', '原子炉の水位、炉心の中の場所による泡の違い、圧力の波が伝わる時間、炉心に入る水の温度の変化、泡の割合や燃料の燃え進みによるボイド係数の変化は、計算していません', '急な閉まりと、流量が少ないときの出力の揺れは、扱いません', '式が正しい証拠にはなりません', 'サマリウム、キセノンが炉心の片側に寄る動き、入れたホウ素が混ざるまでの遅れ、燃料の燃え進みは、入れていません', 'ホウ素の濃さによらず同じ', '炉心の傷みや、放射性物質の動きは計算しません', '見やすくした模式です', '室温からの昇温、そこから定格までの上げ方、止まった直後の再起動、沸騰水型の起動は、扱いません', '中性子の源の強さは仮の値で、いつも一定とします', '停止用の棒は、起動の前に抜いてあるとします', 'ポンプの熱を入れていないので']) expect(sectionOf('ja', 3)).toContain(word);
    for (const word of ['**placeholder values** of the right size', 'does not reproduce a real reactor', 'The rods move automatically only in the last two experiments with the pressurized water reactor', 'does not include automatic control of boron, the delay in measuring the temperature and the circuit that makes up for it, the rule for how deep the rods may go, or the difference in power between the top and the bottom of the core', 'Xenon and boron are calculated in four experiments only', 'the water level, the differences in voids from place to place in the core, the time pressure waves take to travel, the change in temperature of the water entering the core, and the change of the void coefficient with the void fraction and fuel burnup are not calculated', 'A sudden closing of the turbine valve, and swings in power at low flow, are left out', 'does not prove that the formulas are right', 'Samarium, which absorbs neutrons as xenon does, xenon building up on one side of the core, the delay before added boron mixes in, and fuel burnup are not included', 'the same at any concentration of boron', 'damage to the core or the movement of radioactive material, is not calculated', 'schematic', 'Heating up from room temperature, going on from there to rated power, restarting soon after a scram, and the startup of a boiling water reactor are left out', 'The strength of the neutron source is a placeholder value, and is always the same', 'The shutdown rods are taken to be out before the startup', 'The heat from the pump is not included, so']) expect(sectionOf('en', 3)).toContain(word);
    // 起動の実験の、向きと条件。向きは、案内の見どころと同じに、「起動の実験の見どころ」と startup-help-facts.ts で確かめている（HLP-07）
    for (const [section, words] of [[1, ['起動の実験では、熱が出始めるまでは、中性子が始めの何倍になったか']], [2, ['中性子は、抜くたびに増えて、また落ち着き', '温度と圧力は高いまま、長く止まっていた原子炉から', '燃料と水が温まって反応度が下がり、100.0% に戻る']], [3, ['負荷が 0 なら、熱が出始めるまで、水は温まりません']]] as const) for (const word of words) expect(sectionOf('ja', section)).toContain(word);
    for (const [section, words] of [[1, ['In the startup experiments, until heat begins to come out, it tells you how many times the start']], [2, ['Each time, the neutrons rise and then settle again', 'shut down for a long time, with the temperature and the pressure still high', 'the fuel and the water warm up, reactivity falls, and power returns to 100.0%']], [3, ['with a load of 0, the water does not warm up until heat begins to come out']]] as const) for (const word of words) expect(sectionOf('en', section)).toContain(word);
    // 自動の調整の実験の、向きと言い切り。向きは、案内と同じに、「自動の調整の実験の見どころ」と auto-help-facts.ts で確かめている（HLP-08）
    for (const [section, words] of [
      [1, ['制御棒の自動の調整を計算する実験では、制御棒がどれだけ、なぜ動いたかを書きます', '自動の調整を計算する実験の波形では、水の温度と目標、制御棒の位置を並べます', '制御棒が自動で動く実験では、自動の調整を切って、手で動かすこともできます', '自動で動く制御棒が端に着いた、という区間の、すぐ前に']],
      [2, ['1 次系の水は、目標の', '自動の調整を切ってやり直すと', '朝に戻すと抜ききってしまう', 'キセノンとホウ素も計算するのは', '1 次系の水の温度が、負荷に合わせて動く目標を追い、朝だけ大きく下へ離れる波形と、制御棒が夜の間に抜けていき、朝に抜ききってから、また入る波形', '自動の調整が制御棒を動かさないわけの解説、系統図、キセノンとホウ素も並ぶ反応度の内訳']],
      [3, ['ほかの実験では合わせないので、キセノンを計算しない実験で負荷を下げると、温度が上がったままになります', 'つでは計算していないので、長く進めるほど、本物とは違ってきます']],
      [4, ['動かし始める差と止める差、速さの比、食い違いの効き方、負荷の範囲と']],
    ] as const) for (const word of words) expect(sectionOf('ja', section)).toContain(word);
    for (const [section, words] of [
      [1, ['In the experiments that calculate automatic rod control, it tells you how far the rods moved, and why', 'In the experiments that calculate automatic rod control, it shows the water temperature, its target and the rod position', 'In the experiments where the rods move automatically, you can turn that off and move them by hand', 'the record right before the section in which the reactor scrammed', 'automatic control moved the rods all the way in or out']],
      [2, ['When the load goes down to 90%, the rods go in on their own', 'Start again with automatic control off', 'so in the morning they are soon all the way out', 'The startup experiments start from a reactor', 'the waveforms of the primary water temperature, which follows a target that moves with the load and falls far below it only in the morning, and of the rods, which come out during the night, are all the way out in the morning, and then go in again; on the right, an explanation of why automatic control is not moving the rods, the plant, the parts of reactivity with xenon and boron']],
      [3, ['In the other experiments, nothing does that. Among them, in the experiments that do not calculate xenon, the temperature stays high after the load drops', 'or in the four with the boiling water reactor, so the longer you go on, the more those differ from a real reactor']],
      [4, ['For automatic rod control: the differences at which the rods start and stop, the ratio of their speeds, how strongly the mismatch counts, the range of the load, and a load that changes', 'is in appendix A.1']],
    ] as const) for (const word of words) expect(sectionOf('en', section)).toContain(word);
    // どちらの型の話か
    for (const word of ['加圧水型では、タービンの負荷とポンプを、沸騰水型では、再循環の流量とタービンの弁を変えられます']) expect(sectionOf('ja', 1)).toContain(word);
    for (const word of ['In the pressurized water reactor, change the turbine load and the pump. In the boiling water reactor, change the recirculation flow and the turbine valve']) expect(sectionOf('en', 1)).toContain(word);
    for (const word of ['沸騰水型では、圧力が 6.00 MPa まで下がったときにも終わります', '金属の熱容量とポンプの熱は、どちらの型にも入れていません', '加圧水型の、落ちている途中の制御棒の位置と、沸騰水型の、水面の高さと、上ほど大きい泡も、模式です']) expect(sectionOf('ja', 3)).toContain(word);
    for (const word of ['For the boiling water reactor, it also ends when the pressure falls to 6.00 MPa', 'The heat stored in the metal and the heat from the pump are not included for either type', 'So are the positions of falling rods in the pressurized water reactor, and the water surface and the larger bubbles near the top in the boiling water reactor']) expect(sectionOf('en', 3)).toContain(word);
    // 出典のリンクは、値の表に 15。加圧水型と両方の型が 9 つ、沸騰水型が 4 つ（7.2）、起動が 1 つ（8.2）、自動の調整が 1 つ（9.2）
    const sources = links(sectionOf('ja', 4)).filter((link) => link.startsWith('https:'));
    expect(new Set(sources).size).toBe(15);
    for (const name of ['LA-11534-T', 'ANS-5.1', 'NEA/NSC/DOC(99)8', 'NEA/NSC/DOC(2001)1', 'NRC', 'IAPWS-IF97']) for (const language of BOTH) for (const text of [sectionOf(language, 4), stringsOf(HELP_TEXTS[language].about[7]).join()]) expect(text).toContain(name);
  });

  it('Node.js の版と、ライセンス', () => {
    const { engines, license } = JSON.parse(readFileSync(place('package.json'), 'utf8')) as { engines: { node: string }; license: string };
    expect([engines.node, license]).toEqual(['^22.12.0 || ^24.0.0 || >=26.0.0', 'MIT']);
    expect(readFileSync(place('LICENSE'), 'utf8')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 rex0220\n/);
  });
});
