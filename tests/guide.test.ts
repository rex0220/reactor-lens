import { describe, expect, it } from 'vitest';
import { loadRangeOf, type ReactorType, type SectionLength } from '../src/engine';
import { SAMPLE_IDS, type SampleId } from '../src/samples';
import { carriedFrom, plantOf, settingsOf, type Settings, usualOf } from '../src/share/experiment';
import { LANGUAGES, type Language, tellStory, TEXTS } from '../src/text';
import { helpParts } from '../src/text/help';
import { type Guide, guideOf } from '../src/ui/model/guide';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import { quickly } from './jump';
import { go, opened, play, settle, written } from './share-tools';

// 見どころ（UI-33、TST-26、docs/architecture.md 10.2・10.3）。出すかの決まりと、文と、文に書いた手順を調べる。画面は tests/ui/guide.test.tsx。

const ALL: readonly SampleId[] = [...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr];
const BOTH = Object.keys(LANGUAGES) as Language[];
const CASES = ALL.flatMap((id) => BOTH.map((language) => [id, language] as const));
/** 出ているか。先の記録があるときの頭の言葉なら `later` */
const seen = (player: Player, sample: SampleId): 'usual' | 'later' | null => {
  const guide: Guide | null = guideOf(player, sample);
  expect(guide === null || guide.sample === sample).toBe(true);
  return guide && (guide.hasLater ? 'later' : 'usual');
};
const start = (id: SampleId, settings: Partial<Settings> = {}): Player => play(id, settings) as unknown as Player;
const back = (player: Player): Player => {
  player.stepBack();
  settle(player);
  return player;
};

/** 手で変えられる操作と、元に戻す操作 */
function movesOf({ plant }: Player): readonly (readonly [name: string, move: (player: Player) => void, undo: (player: Player) => void])[] {
  const auto: ReturnType<typeof movesOf>[number] = ['自動スクラム', (p) => p.control({ autoScram: false }), (p) => p.control({ autoScram: true })];
  if (plant.type === 'bwr') {
    const { rod, flow } = (createPlayer(plant) as unknown as Player<'bwr'>).record.state.controls;
    return [
      ['制御棒', (p) => p.control({ rod: rod + 0.1 }), (p) => p.control({ rod })],
      ['流量', (p) => (p as unknown as Player<'bwr'>).control({ flow: 0.7 }), (p) => (p as unknown as Player<'bwr'>).control({ flow })],
      ['圧力の調整', (p) => p.regulate(false), (p) => p.regulate(true)],
      auto,
    ];
  }
  const pwr = (p: Player): Player<'pwr'> => p as unknown as Player<'pwr'>;
  const { controls } = pwr(createPlayer(plant) as unknown as Player).record.state;
  return [
    plant.rodControl === null ? ['制御棒', (p) => p.control({ rod: 0.3 }), (p) => p.control({ rod: controls.rod! })] : ['制御棒の自動の調整', (p) => p.automate(false), (p) => p.automate(true)],
    ['負荷', (p) => pwr(p).control({ load: loadRangeOf(pwr(p).plant).max * 0.9 }), (p) => pwr(p).control({ load: controls.load })],
    ['ポンプ', (p) => pwr(p).control({ pump: false }), (p) => pwr(p).control({ pump: true })],
    ...(plant.slow === null ? [] : [['ホウ素', (p: Player) => pwr(p).control({ boron: 500 }), (p: Player) => pwr(p).control({ boron: controls.boron! })] as const]),
    auto,
  ];
}

describe('出すとき、出さないとき（UI-33、P123・P137）', () => {
  it.each(ALL)('%s: 始めの状態だけに出る。進めると消え、戻すと、先の記録があるときの頭の言葉で出る。Reset で、ふつうに戻る', (id) => {
    const player = start(id);
    expect(seen(player, id)).toBe('usual');
    go(player, 1);
    expect(seen(player, id)).toBeNull();
    expect(seen(back(player), id)).toBe('later');
    go(player, 1); // 先の記録をたどる
    player.seek(0);
    expect(seen(player, id)).toBe('later');
    player.reset();
    expect(seen(player, id)).toBe('usual');
    player.control({ scram: true });
    expect(seen(player, id)).toBeNull();
    expect(seen(back(player), id)).toBe('later');
  });

  it.each(ALL)('%s: どの操作を変えても消え、元の値に戻すと出る。先の記録が無いので、頭の言葉は、ふつうのまま', (id) => {
    const moves = movesOf(start(id));
    expect(moves.length).toBeGreaterThanOrEqual(4);
    for (const [name, move, undo] of moves) {
      const player = start(id);
      move(player);
      expect([name, player.latest, seen(player, id)]).toEqual([name, 1, null]);
      undo(player);
      expect([name, player.latest, seen(player, id)]).toEqual([name, 2, 'usual']);
      expect([name, seen(back(player), id), seen(back(player), id)]).toEqual([name, null, 'later']);
    }
  });

  it.each(ALL)('%s: 組み替えた原子炉では出ない。入り切りを引き継いでやり直したときも同じ', (id) => {
    const usual = usualOf(id);
    const others: readonly Partial<Settings>[] = Object.entries(usual).map(([key, value]) => ({ [key]: typeof value === 'boolean' ? !value : value === 0 ? 1 : 0 }));
    expect(others.length).toBeGreaterThanOrEqual(4);
    for (const other of others) expect([other, seen(start(id, other), id)]).toEqual([other, null]);
    const player = start(id);
    player.control({ autoScram: false });
    expect(seen(start(id, { ...settingsOf(player.plant), ...carriedFrom(player.plant, player.record.state.controls) }), id)).toBeNull();
    player.control({ autoScram: true });
    expect(seen(start(id, { ...settingsOf(player.plant), ...carriedFrom(player.plant, player.record.state.controls) }), id)).toBe('usual');
  });

  it.each(ALL)('%s: 共有 URL で開いても同じ。最後の桁が違っていても、始めの状態なら出る', (id) => {
    const player = start(id);
    const first = written(id, player);
    expect(seen(opened(first).player, id)).toBe('usual');
    // 始めの状態そのものを書いた URL。操作を変えて戻すと、状態が入る
    const [, move, undo] = movesOf(player)[1]!;
    move(player);
    undo(player);
    const second = written(id, player);
    expect(second).toContain('&now=');
    expect(seen(opened(second).player, id)).toBe('usual');
    // 別のブラウザーで計算した、最後の桁の違い
    const { plant, record } = player;
    for (const by of [1 + 2 ** -52, 1 - 2 ** -52]) {
      const other = createPlayer(plant, { opening: { state: { ...record.state, fuel: record.state.fuel * by } as typeof record.state, before: null } });
      expect(seen(other as unknown as Player, id)).toBe('usual');
    }
    const moved = createPlayer(plant, { opening: { state: { ...record.state, fuel: record.state.fuel * (1 + 1e-6) } as typeof record.state, before: null } });
    expect(seen(moved as unknown as Player, id)).toBeNull();
    // 1 区間進めた URL を開いて、1 つ戻る
    const later = opened(written(id, go(start(id), 1))).player;
    expect([seen(later, id), seen(back(later), id)]).toEqual([null, 'later']);
  });

  it('つまみをつかんでいる間は出たまま。離して、記録になると消える', () => {
    const player = start('steady-1');
    player.adjust('rod', 0.3, true);
    for (let count = 0; count < 100; count += 1) player.advance(1 / 60, () => true);
    expect([player.latest, seen(player, 'steady-1')]).toEqual([0, 'usual']);
    player.release('rod');
    expect([player.latest, seen(player, 'steady-1')]).toEqual([1, null]);
  });

  it('長い計算で「計算しています」が出ている間は消える。止めると、また出る', () => {
    const player = start('steady-1');
    player.setLength(600);
    player.step();
    let count = 0;
    for (; player.working === null && count < 1000; count += 1) {
      expect(seen(player, 'steady-1')).toBe('usual');
      player.advance(1 / 60, () => false);
    }
    expect([player.working !== null, player.subject.state.tick, seen(player, 'steady-1')]).toEqual([true, 0, null]);
    player.pause();
    expect([player.latest, player.working, seen(player, 'steady-1')]).toEqual([0, null, 'usual']);
  });

  it('`Run` では、初めの 1 件が記録になったときに消える', () => {
    const player = start('steady-1');
    player.run();
    expect(seen(player, 'steady-1')).toBe('usual');
    for (let count = 0; player.latest === 0 && count < 1000; count += 1) {
      expect(seen(player, 'steady-1')).toBe('usual');
      player.advance(1 / 60, () => true);
    }
    expect([player.latest > 0, seen(player, 'steady-1')]).toEqual([true, null]);
  });
});

/** 文字だけを並べる。関数の文は、画面の名前ではないので入れない */
const stringsOf = (value: unknown): readonly string[] => (typeof value === 'string' ? [value] : typeof value === 'object' && value !== null ? Object.values(value).flatMap(stringsOf) : []);
const namesIn = (text: string): readonly string[] => helpParts(text).filter(({ kind }) => kind === 'name').map((part) => part.text);
const textsOf = (language: Language): readonly string[] => {
  const { head, headLater, folded, rows } = TEXTS[language].guide;
  return [head, headLater, folded, ...Object.values(rows)];
};

describe('文（UI-33、P133・P138）', () => {
  it('15 の実験のすべてに、2 つの言語である。行の順は、実験を選ぶ欄と同じ。使わない言葉と、3 つ目の文が無い', () => {
    for (const language of BOTH) {
      const { rows } = TEXTS[language].guide;
      expect(Object.keys(rows)).toEqual(ALL);
      for (const text of Object.values(rows)) expect([text, text.match(language === 'ja' ? /。/g : /\.(?= |$)/g)?.length]).toEqual([text, 2]);
      for (const text of textsOf(language)) expect(text).not.toMatch(/モデル|見本|初めて|唯一|\bmodels?\b|\bsamples?\b/i);
    }
  });

  it.each(BOTH)('%s: 文の中の名前は、画面の名前と一字ずつ同じ（HLP-04 と同じ）', (language) => {
    const names = new Set(stringsOf({ ...TEXTS[language], guide: null }).map((name) => name.replace(/^[▶⏸■◀] | ▶$/g, '')));
    const used = textsOf(language).flatMap(namesIn);
    expect(new Set(used).size).toBe(19);
    expect(used.filter((name) => !names.has(name))).toEqual([]);
  });

  it.each(CASES)('%s %s: 結末の数値を書かない。あるのは、押す回数と、スクラムからの「約 1 時間」だけ（6-1-05）', (id, language) => {
    const text = helpParts(TEXTS[language].guide.rows[id]).filter(({ kind }) => kind === 'text').map((part) => part.text).join('');
    const rest = text.replace(/(?:1 次系|[234] 回(?:押|目)|スクラムから約 1 時間|\b[34] times\b)/g, '');
    expect(rest).not.toMatch(/\d/);
    expect(rest.match(/\b(?:one|two|three|four|five|hours?|minutes?|half|percent)\b/gi) ?? []).toEqual(id === 'pump-stop-1' && language === 'en' ? ['hour'] : []);
  });
});

/** 文に書いた手順: 何を、何回押すか。`length` は、選ぶ 1 区間の長さ（秒） */
interface Steps {
  readonly press: 'step' | 'next';
  readonly count: number;
  readonly length: SectionLength | null;
}
const WORDS: Readonly<Record<string, number>> = { twice: 2, '3 times': 3, '4 times': 4 };
/** 文から、手順を読み取る。操作を選ぶ 2 つの定格運転と、「くり返し」は、回数を 1 とする */
function stepsIn(id: SampleId, language: Language): Steps {
  const text = TEXTS[language].guide.rows[id];
  const { lengths } = TEXTS[language].controls;
  const chosen = language === 'ja' ? /\[1 区間\] で \[(.+?)\] を選び、/.exec(text)?.[1] : /Choose \[(.+?)\] under \[Section\] and /.exec(text)?.[1];
  const length = chosen === undefined ? null : (Number(Object.entries(lengths).find(([, name]) => name === chosen)![0]) as SectionLength);
  const found = language === 'ja' ? /\[(Step|次のできごとまで)\] を(?: (\d) 回|くり返し)?\s*押/.exec(text) : /(?:press|pressing) \[(Step|Next event)\](?: (twice|\d times))?/i.exec(text);
  const [, name, times] = found!;
  return { press: name === 'Step' ? 'step' : 'next', count: times === undefined ? 1 : language === 'ja' ? Number(times) : WORDS[times]!, length };
}
/** 手順のとおりに進め、止まった時刻（秒）を並べる */
function follow(player: Player, { press, count, length }: Steps, repeat = count): readonly number[] {
  if (length !== null) player.setLength(length);
  return Array.from({ length: repeat }, () => {
    if (press === 'step') player.step();
    else player.nextEvent();
    settle(player);
    return player.record.state.tick / player.plant.ticksPerSecond;
  });
}
function told(player: Player, language: Language): string {
  const { headline, topics, events } = tellStory(createTeller<ReactorType>(player).story, TEXTS[language]);
  return [headline, ...topics, events ?? ''].join('\n');
}

/** 何時間も先まで進む実験。0.1 秒の刻みで進める。製品の刻みで止まる時刻との違いは、1 分まで */
const LONG: readonly SampleId[] = ['xenon-pit-1', 'xenon-day-1', 'auto-night-1'];
/** 手順を試す再生 */
function readyFor(id: SampleId): Player {
  if (!LONG.includes(id)) return start(id);
  const player = createPlayer(quickly(plantOf(id as 'xenon-pit-1'))) as unknown as Player;
  player.setAnimated(false);
  return player;
}
/** 手順のとおりに進めて、止まる時刻（秒。製品の刻みで計算した値）と、そのときの解説に出るもの（日本語・英語）。値は、案内と README に書いた結末と同じ */
const ENDS: Partial<Readonly<Record<SampleId, readonly [stops: readonly number[], ja: readonly string[], en: readonly string[]]>>> = {
  'rod-out-1': [[10, 600], ['最大の 108.6%', '100.0% に下がりました'], ['108.6%', '100.0%']],
  'load-drop-1': [[10, 600], ['負荷 100% → 90%', '90.0%'], ['90.0%']],
  'pump-stop-1': [[10, 11.13, 3600], ['崩壊熱が 40 MW', 'いまの熱の行き先は'], ['40 MW', 'heat']],
  'xenon-pit-1': [[10, 600, 10_191.355, 56_635.075], ['全部抜けば、臨界に届くようになりました'], ['can now make the reactor critical']],
  'boron-dilute-1': [[10, 600], ['100.0%', '1 次系の水が'], ['100.0%', 'primary water']],
  'startup-approach-1': [[10, 310, 610, 3600], ['始めの 4.44 倍', '42.7% という見込み'], ['4.44', '42.7%']],
  'startup-critical-1': [[10, 119.065, 3600], ['2.2%'], ['2.2%']],
  'auto-step-1': [[10, 600], ['20.0% から 23.6% まで入れました', '目標'], ['from 20.0% to 23.6%', 'target']],
  'auto-night-1': [[10, 28_800, 29_016.61, 86_400], ['熱出力は 100.0%'], ['100.0%']],
  'bwr-flow-1': [[10, 600], ['泡の割合は 35.45% から', '67.7%'], ['35.45%', '67.7%']],
  'bwr-valve-1': [[10, 32.38], ['原子炉の圧力は 7.030 MPa から 7.290 MPa に上がりました', '泡の割合は 35.45% から 34.82% に減りました'], ['7.290 MPa', '34.82%']],
  'bwr-void-1': [[10, 18.85], ['泡の割合は 35.45% から 36.24% に増えました', '118.0%'], ['36.24%', '118.0%']],
};

describe('書いたとおりに押せて、見る所が出る（TST-26）', () => {
  it('手順は、2 つの言語で同じ。調べていない実験が無い', () => {
    for (const id of ALL) expect([id, stepsIn(id, 'en')]).toEqual([id, stepsIn(id, 'ja')]);
    expect([...Object.keys(ENDS), 'steady-1', 'xenon-day-1', 'bwr-steady-1'].sort()).toEqual([...ALL].sort());
  });

  it.each(Object.entries(ENDS))('%s: 書いた回数で、結末に届く。戻したとき、操作を変えて戻したとき、URL で開いたときも、頭の言葉のとおりにすれば同じ（6-1-01）', (key, [stops, ja, en]) => {
    const id = key as SampleId;
    const steps = stepsIn(id, 'ja');
    expect(steps.count).toBe(stops.length);
    const check = (name: string, player: Player): void => {
      const head = seen(player, id);
      expect([name, head]).toEqual([name, head === 'later' ? 'later' : 'usual']);
      if (head === 'later') player.reset();
      const times = follow(player, steps);
      for (const [i, time] of times.entries()) expect(Math.abs(time - stops[i]!), `${name} ${i + 1} 回目 ${time}`).toBeLessThan(LONG.includes(id) ? 60 : 0.006);
      for (const [language, parts] of [['ja', ja], ['en', en]] as const) for (const part of parts) expect(told(player, language)).toContain(part);
    };
    check('選んだ', readyFor(id));
    // 長い実験は、選んだときだけ進める。ほかの場合は、進め始める所が、選んだときと、ビットまで同じことを見る
    const isLong = LONG.includes(id);
    const again = go(start(id), 1);
    const text = written(id, again);
    const cases: readonly (readonly [string, Player])[] = [
      ['戻した', back(again)],
      ['操作を変えて戻した', ((player) => (movesOf(player)[1]![1](player), movesOf(player)[1]![2](player), player))(start(id))],
      ['URL で開いて戻した', back(opened(text).player)],
      ['できごとで止めない', ((player) => (player.setStopsAtEvents(false), player))(start(id))],
    ];
    for (const [name, player] of cases) {
      if (!isLong) {
        check(name, player);
        continue;
      }
      expect([name, seen(player, id)]).not.toEqual([name, null]);
      if (seen(player, id) === 'later') player.reset();
      expect([player.record.state, player.latest - player.record.position]).toEqual([start(id).record.state, 0]);
    }
  }, 60_000);

  it('「スクラムから約 1 時間」「2 回目でスクラム」「2 回目で臨界」は、計算のとおり（6-1-06）', () => {
    const pump = start('pump-stop-1');
    const scrams = [10, 11.13].map(() => (follow(pump, stepsIn('pump-stop-1', 'ja'), 1), pump.record.state.scram !== null));
    expect(scrams).toEqual([false, true]);
    const at = pump.record.state.tick;
    follow(pump, stepsIn('pump-stop-1', 'ja'), 1);
    const hours = (pump.record.state.tick - at) / pump.plant.ticksPerSecond / 3600;
    expect([Math.round(hours * 100) / 100, TEXTS.ja.guide.rows['pump-stop-1'].includes('スクラムから約 1 時間'), TEXTS.en.guide.rows['pump-stop-1'].includes('about an hour after the scram')]).toEqual([1, true, true]);
    const critical = start('startup-critical-1');
    const kinds = [0, 1].map(() => (follow(critical, stepsIn('startup-critical-1', 'ja'), 1), critical.record.events.map(({ kind }) => kind)));
    expect([kinds[0]!.includes('critical'), kinds[1]!.includes('critical')]).toEqual([false, true]);
  });

  it('「負荷を下げて 1 日おく」は、くり返し押すと、熱出力は 90.0% のまま、水の温度が動き続ける', () => {
    const player = readyFor('xenon-day-1');
    const steps = stepsIn('xenon-day-1', 'ja');
    expect(steps).toEqual({ press: 'step', count: 1, length: 3600 });
    follow(player, steps, 2); // 予定の操作の直前と、ちょうど 1 時間
    const waters: number[] = [];
    for (let hour = 2; hour <= 12; hour += 1) {
      follow(player, steps);
      expect(told(player, 'ja')).toMatch(/90\.0%/);
      waters.push((player.record.state as Player<'pwr'>['record']['state']).water);
    }
    // 1 時間ごとに 0.05 ℃ より大きく動く区間が、続いている
    const moved = waters.slice(1).filter((water, i) => Math.abs(water - waters[i]!) > 0.05);
    expect(moved.length).toBeGreaterThanOrEqual(8);
  }, 60_000);

  it('2 つの定格運転は、文に書いた操作のどれを動かしても、書いた値が動く', () => {
    const ends = (id: SampleId): readonly (readonly [string, string])[] => movesOf(start(id)).filter(([name]) => ['制御棒', '負荷', 'ポンプ', '流量'].includes(name)).map(([name, move]) => {
      const player = start(id);
      move(player);
      follow(player, stepsIn(id, 'ja'));
      return [name, told(player, 'ja')] as const;
    });
    const pwr = ends('steady-1');
    expect(pwr.map(([name]) => name)).toEqual(['制御棒', '負荷', 'ポンプ']);
    for (const [, story] of pwr) expect(story).toMatch(/熱出力|核分裂の出力/);
    const bwr = ends('bwr-steady-1');
    expect(bwr.map(([name]) => name)).toEqual(['制御棒', '流量']);
    for (const [, story] of bwr) expect([story.includes('泡の割合'), story.includes('熱出力')]).toEqual([true, true]);
  }, 60_000);
});
