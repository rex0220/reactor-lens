import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_HISTORY_LIMIT } from '../../src/engine/pwr-only';
import type { SampleId } from '../../src/samples';
import { LANGUAGES, type Language, TEXTS } from '../../src/text';
import * as help from '../../src/text/help';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, type HelpTab, README_URLS } from '../../src/text/help';
import { HelpDialog } from '../../src/ui/panels/HelpDialog';
import { background, button, checkbox, choose, dialog, dialogOrNull, history as records, meter, openHelp, pass, press, pressEscape, reason, region, settle, show, slide, slider } from './page';
import { deliverClose, frame, isBooked, setCost } from './setup';

// 使い方の案内のボタンとダイアログ（HLP-01〜04、docs/architecture.md 5.13）。文は tests/help.test.ts。

// 描き直した回数を数えるために、印を読む関数に見張りを付ける
vi.mock('../../src/text/help', async (original) => {
  const actual = await original<typeof help>();
  return { ...actual, helpParts: vi.fn(actual.helpParts) };
});

const BOTH = Object.keys(LANGUAGES) as Language[];
/** 案内の文の、印の付いた名前 */
const NAME = /\[[^[\]"]+\]/g;
const plain = (text: string): string => text.replace(/[[\]]/g, '');
const content = (): HTMLElement => within(dialog()).getByRole('tabpanel');
const tab = (id: HelpTab, language: Language = 'ja'): HTMLElement => within(dialog()).getByRole('tab', { name: HELP_TEXTS[language].tabs[id] });
const chosen = (): string => within(dialog()).getByRole('tab', { selected: true }).textContent;
function scrollTo(top: number): void {
  content().scrollTop = top;
  fireEvent.scroll(content());
}
/** 選んだタブと、送った量 */
const reading = (): readonly [string, number] => [chosen(), content().scrollTop];
/** 案内の「閉じる」のボタン。× と、下の「閉じる」 */
const closers = (): readonly HTMLElement[] => within(dialog()).getAllByRole('button', { name: '閉じる' });
const J = HELP_TEXTS.ja.tabs;

const RECT = new DOMRect(100, 50, 400, 300);
beforeEach(() => {
  vi.spyOn(HTMLDialogElement.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
  vi.spyOn(HTMLDialogElement.prototype, 'showModal');
});

/** 同じ名前のボタンの、`index` 番目を押す。波形を大きく見ていると、「1 分」などが 2 つある */
const pressAt = (name: string, index: number): void => void fireEvent.click(screen.getAllByRole('button', { name })[index]!);
const write = (name: string, value: string): void => void fireEvent.change(within(region(document.documentElement.lang === 'en' ? 'Details' : '詳しい値')).getByRole('textbox', { name }), { target: { value } });

describe('`?` のボタンと中身（HLP-01・02）', () => {
  it.each(BOTH)('%s: 題名の行の最後にあり、初めは閉じている。押すと、辞書の文が、漏れなく順に出る', (language) => {
    show();
    if (language === 'en') press('English');
    const texts = HELP_TEXTS[language];
    const mark = button(texts.open);
    expect([mark.textContent, mark.title, mark.getAttribute('aria-haspopup'), mark.closest('header') !== null, mark.nextElementSibling, mark.parentElement?.nextElementSibling]).toEqual(['?', texts.open, 'dialog', true, null, null]);
    expect(dialogOrNull()).toBeNull();

    openHelp(texts.open);
    // 後ろを操作できない開き方で、1 回だけ（StrictMode が、処理を 2 回行っても）
    expect(vi.mocked(HTMLDialogElement.prototype.showModal).mock.contexts).toEqual([dialog()]);
    expect(within(dialog()).getByRole('heading', { level: 2 }).id).toBe(dialog().getAttribute('aria-labelledby'));
    expect(within(dialog()).getAllByRole('tab').map(({ textContent }) => textContent)).toEqual(HELP_TABS.map((id) => texts.tabs[id]));
    expect(document.activeElement).toBe(tab('start', language));
    expect(within(dialog()).getByRole('tablist').getAttribute('aria-label')).toBe(texts.tabList);
    // 手順は、印を消しても並びとして読まれるように役割を書き、番号は二重に読ませない
    const steps = content().querySelector('ol')!;
    expect([steps.getAttribute('role'), [...steps.querySelectorAll('li > span')].map((each) => each.getAttribute('aria-hidden'))]).toEqual(['list', texts.start.steps.map(() => 'true')]);

    const told = (sections: readonly HelpSection[]): readonly string[] => sections.flatMap(({ heading, rows, note = '' }) => [heading, ...rows.flatMap(([name, text, look = '']) => [name, text, look]), note]);
    const { start } = texts;
    for (const id of HELP_TABS) {
      fireEvent.click(tab(id, language));
      const written = id === 'start' ? [start.intro, start.before, ...start.steps.flatMap(([action, result], i) => [`${i + 1}`, action, result]), ...start.notes, ...told([start.experiments.pwr, start.experiments.bwr])] : told(texts[id]);
      expect(content().textContent).toBe(written.map(plain).join(''));
      expect(content().textContent).not.toMatch(/[[\]]/);
    }
    // 印の付いた名前だけが、目立つ
    fireEvent.click(tab('screen', language));
    expect([...content().querySelectorAll('strong')].map(({ textContent }) => textContent)).toContain(TEXTS[language].meters.margin);
    const link = within(dialog()).getByRole('link');
    expect(link).toMatchObject({ href: README_URLS[language], target: '_blank', rel: 'noopener noreferrer', textContent: `${texts.readme} ${texts.newTab}` });
  });

  it.each(BOTH)('%s: 案内に書いた名前が、どれも、本当に画面に出る（HLP-04）', (language) => {
    // 仮の大きさの図は、部品の名前を省く。名前の入る大きさにする
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 600));
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly tell: () => void) {}
      observe = (): void => this.tell();
      disconnect(): void {}
    });
    const t = TEXTS[language];
    const seen = new Set<string>();
    const look = (): void => {
      for (const each of document.querySelectorAll('body *')) {
        for (const text of [each.textContent, each.getAttribute('aria-label') ?? '', each.getAttribute('label') ?? '', ...[...each.childNodes].map(({ textContent }) => textContent ?? '')]) seen.add(text.trim().replace(/^[▶⏸■◀] | ▶$|:$/g, ''));
      }
      // 系統図の中の名前は、「2 次系の弁 閉」のように、値と続けて書いてある
      for (const { textContent } of document.querySelectorAll('svg text')) seen.add(textContent.replace(/ \S+$/, ''));
    };
    show();
    if (language === 'en') press('English');
    look();
    for (const name of [t.figures.names.reactivity, t.figures.names.wave]) {
      press(name);
      pressAt(t.controls.step, 0);
      settle();
      look();
    }
    for (const name of Object.values(t.tabs.names)) {
      press(name);
      look();
    }
    press(t.controls.run);
    look();
    press(t.controls.pause);
    // 長くかかっている計算
    setCost(1);
    press(t.controls.nextEvent);
    pass(40);
    look();
    setCost(0);
    settle();
    // 標準と違う値。操作の値と、組み替えた値
    slide(new RegExp(`^${t.controls.load}`), 90);
    pass(40);
    settle();
    press(t.tabs.names.rebuild);
    write(t.settings.names.doppler, '0');
    look();
    press(t.rebuild.apply);
    look();
    const names = new Set(JSON.stringify(HELP_TEXTS[language]).match(NAME)!.map((name) => name.slice(1, -1)));
    expect(names.size).toBeGreaterThan(50);
    // 「戻す」は、操作の値を変えて、組み替える前に出る
    slide(new RegExp(`^${t.controls.load}`), 90);
    pass(40);
    settle();
    look();
    // キセノンとホウ素を計算する実験だけに出る名前
    choose('xenon-day-1');
    look();
    press(t.figures.names.reactivity);
    look();
    press(t.figures.names.wave);
    look();
    // 起動の実験だけに出る名前（HLP-07）
    choose('startup-approach-1');
    for (const name of Object.values(t.figures.names)) {
      press(name);
      look();
    }
    // 沸騰水型の実験だけに出る名前（HLP-06）
    choose('bwr-steady-1');
    for (const name of [...Object.values(t.figures.names), t.tabs.names.rebuild]) {
      press(name);
      look();
    }
    // 制御棒の自動の調整を計算する実験だけに出る名前。系統図の棒の下と、スイッチを切った後の「標準と違う値」も見る
    choose('auto-step-1');
    look();
    press(t.figures.names.plant);
    look();
    fireEvent.click(checkbox(t.controls.rodSwitch[1]!));
    settle();
    look();
    // 標準の値は、「（標準 自動）」のように、かっこの中に書いてある
    const shown = region(t.changes.title).textContent;
    for (const name of names) if (shown.includes(t.changes.standard(name))) seen.add(name);
    expect([...names].filter((name) => !seen.has(name))).toEqual([]);
  });
});

describe('閉じる（HLP-03）', () => {
  type Point = readonly [x: number, y: number];
  const OUTSIDE: Point = [RECT.left - 10, 200];
  const INSIDE: Point = [300, 200];
  const at = ([x]: Point): Element => (x < RECT.left ? dialog() : content());
  /** 押して、離す。クリックは、押した所と離した所の、両方を含む要素に届く。captured は、指とペン: 離した出来事が、押した所の要素に届く */
  const drag = (from: Point, to: Point, captured = false, isPrimary = true): void => {
    const [down, up] = [at(from), at(to)];
    fireEvent.pointerDown(down, { isPrimary, clientX: from[0], clientY: from[1] });
    fireEvent.pointerUp(captured ? down : up, { isPrimary, clientX: to[0], clientY: to[1] });
    fireEvent.click(down === up ? down : dialog(), { clientX: to[0], clientY: to[1] });
  };
  const ways: readonly (readonly [string, () => void])[] = [
    ['×', () => fireEvent.click(closers()[0]!)],
    ['「閉じる」', () => fireEvent.click(closers()[1]!)],
    ['案内の外を押すこと', () => drag(OUTSIDE, OUTSIDE)],
    ['Esc', pressEscape],
    [
      'cancel の無い閉じ方',
      () => {
        dialog().close();
        deliverClose();
      },
    ],
  ];

  it.each(ways)('%s で閉じ、`?` にフォーカスが戻る。もう一度開ける', (_, close) => {
    show();
    openHelp();
    expect(closers().map(({ textContent }) => textContent)).toEqual(['×', '閉じる']);
    // 開いている間、後ろにはフォーカスを移せない。閉じてから、画面を送らずに戻す
    const mark = button('使い方');
    const seen: boolean[] = [];
    mark.addEventListener('focus', () => seen.push(dialogOrNull()?.open === true));
    const focus = vi.spyOn(mark, 'focus');
    for (let count = 0; count < 2; count += 1) {
      close();
      expect(dialogOrNull()).toBeNull();
      expect(document.activeElement).toBe(button('使い方'));
      expect(openHelp().open).toBe(true);
      deliverClose(); // 前のダイアログの close が後から届いても、いまの案内は開いたまま
      expect(dialogOrNull()).not.toBeNull();
    }
    expect([seen, focus.mock.calls]).toEqual([[false, false], [[{ preventScroll: true }], [{ preventScroll: true }]]]);
  });

  it('中で押して外で離しても、外で押して中で離しても、中のクリックでも、閉じない（指でも）', () => {
    show();
    const element = openHelp();
    for (const captured of [false, true]) {
      for (const [from, to] of [[INSIDE, OUTSIDE], [OUTSIDE, INSIDE], [INSIDE, INSIDE]] as const) drag(from, to, captured);
      expect([captured, element.open, dialogOrNull()]).toEqual([captured, true, element]);
    }
    // 中を押している間に、2 本目の指が外に触れても、初めの指だけで決める
    fireEvent.pointerDown(content(), { isPrimary: true, clientX: INSIDE[0], clientY: INSIDE[1] });
    drag(OUTSIDE, OUTSIDE, false, false);
    expect(dialogOrNull()).toBe(element);
    // クリックにならない押し方（右のボタンなど）を外でした後に、キーでタブを選んでも、閉じない
    fireEvent.pointerDown(element, { isPrimary: true, button: 2, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.pointerUp(element, { isPrimary: true, button: 2, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.click(tab('about'), { detail: 0 });
    expect([dialogOrNull(), chosen()]).toEqual([element, J.about]);
    // 外を押している間に、2 本目の指が中に触れても、初めの指だけで決める
    fireEvent.pointerDown(element, { isPrimary: true, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.pointerDown(content(), { isPrimary: false, clientX: INSIDE[0], clientY: INSIDE[1] });
    fireEvent.pointerUp(content(), { isPrimary: false, clientX: INSIDE[0], clientY: INSIDE[1] });
    fireEvent.pointerUp(element, { isPrimary: true, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.click(element);
    expect(dialogOrNull()).toBeNull();
    openHelp();
    drag(OUTSIDE, OUTSIDE, true);
    expect(dialogOrNull()).toBeNull();
  });

  it('上・下・左・右のどの外側でも閉じる。四角の端の中では閉じない', () => {
    show();
    openHelp();
    const click = (x: number, y: number): void => {
      fireEvent.pointerDown(dialog(), { isPrimary: true, clientX: x, clientY: y });
      fireEvent.pointerUp(dialog(), { isPrimary: true, clientX: x, clientY: y });
      fireEvent.click(dialog());
    };
    for (const [x, y] of [[100, 50], [499, 349]] as const) click(x, y);
    expect(dialogOrNull()).not.toBeNull();
    for (const [x, y] of [[99, 200], [500, 200], [300, 49], [300, 350]] as const) {
      click(x, y);
      expect([x, y, dialogOrNull()]).toEqual([x, y, null]);
      openHelp();
    }
  });

  it('閉じた知らせは 1 回だけ。送った直後で、scroll がまだ届いていなくても、いまの位置を渡す', () => {
    const onClose = vi.fn();
    render(<StrictMode><HelpDialog language="ja" start={{ tab: 'about', top: 30 }} sample={null} onClose={onClose} /></StrictMode>);
    expect(reading()).toEqual([J.about, 30]);
    content().scrollTop = 194;
    pressEscape();
    deliverClose();
    expect(onClose.mock.calls).toEqual([[{ tab: 'about', top: 194 }]]);
  });
});

describe('タブと、読んでいた位置（HLP-03）', () => {
  it('← → Home End で替わり、フォーカスも移る。ほかのキーと一緒なら、何もしない', () => {
    show();
    openHelp();
    const names = HELP_TABS.map((id) => J[id]);
    for (const [key, index] of [['ArrowLeft', 4], ['ArrowRight', 0], ['ArrowRight', 1], ['End', 4], ['ArrowLeft', 3], ['Home', 0]] as const) {
      expect([key, fireEvent.keyDown(document.activeElement!, { key })]).toEqual([key, false]);
      expect([key, chosen(), document.activeElement?.textContent]).toEqual([key, names[index], names[index]]);
      expect(within(dialog()).getAllByRole('tab').map(({ tabIndex }) => tabIndex)).toEqual(names.map((_, i) => (i === index ? 0 : -1)));
      const current = tab(HELP_TABS[index]!);
      expect([content().getAttribute('aria-labelledby'), current.getAttribute('aria-controls'), content().tabIndex]).toEqual([current.id, content().id, 0]);
    }
    for (const more of [{ ctrlKey: true }, { altKey: true }, { shiftKey: true }, { metaKey: true }, { key: 'ArrowDown' }]) expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight', ...more })).toBe(true);
    expect(chosen()).toBe(names[0]);
    // クリックではフォーカスが移らないブラウザーでも、続けてキーで替えられる
    fireEvent.click(tab('moving'));
    expect(document.activeElement).toBe(tab('moving'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(chosen()).toBe(J.words);
  });

  it('閉じて開くと、同じタブの同じ位置。タブか言語を替えると頭から', () => {
    show();
    openHelp();
    fireEvent.click(tab('words'));
    scrollTo(120);
    for (let count = 0; count < 2; count += 1) {
      pressEscape();
      openHelp();
      expect(reading()).toEqual([J.words, 120]);
      expect(document.activeElement).toBe(tab('words'));
    }
    fireEvent.click(tab('words')); // 同じタブを押しても、動かない
    expect(reading()).toEqual([J.words, 120]);
    fireEvent.click(tab('about'));
    expect(reading()).toEqual([J.about, 0]);
    // 替えたすぐ後に、cancel の無い閉じ方をしても、前のタブの位置を覚えない
    dialog().close();
    deliverClose();
    openHelp();
    expect(reading()).toEqual([J.about, 0]);
    scrollTo(90);
    pressEscape();
    press('English');
    openHelp('Help');
    expect(reading()).toEqual([HELP_TEXTS.en.tabs.about, 0]);
    pressEscape();
    press('日本語');
    openHelp();
    expect(reading()).toEqual([J.about, 0]);
  });

  it('cancel の無い閉じ方でも、送っていた位置を覚える', () => {
    show();
    openHelp();
    scrollTo(90);
    fireEvent.click(tab('start')); // 同じタブを押しても、忘れない
    const panel = content();
    dialog().close();
    panel.scrollTop = 0; // 閉じた後は 0 と読める。送ったことの知らせが、その後に届いても、忘れない
    fireEvent.scroll(panel);
    deliverClose();
    openHelp();
    expect(reading()).toEqual([J.start, 90]);
  });
});

describe('原子炉の状態・動き・履歴を変えない（HLP-03）', () => {
  /** 案内を開き、読み、閉じ、また開いて閉じる。何回目の描画の前にするか */
  const using: Readonly<Record<number, () => void>> = {
    3: () => void openHelp(),
    5: () => fireEvent.click(tab('moving')),
    7: () => scrollTo(70),
    9: () => void fireEvent.keyDown(document.activeElement!, { key: 'End' }),
    14: pressEscape,
    15: deliverClose,
    18: () => void openHelp(),
    24: () => fireEvent.click(closers()[1]!),
  };
  interface Scene {
    /** 案内を使う前の操作 */
    readonly before: () => void;
    /** 使った後の操作。1 つごとに、画面を比べる */
    readonly after: readonly (() => void)[];
    /** 案内を使い終わっても、まだ動いているか */
    readonly moving?: boolean;
    readonly cost?: number;
    /** 30 回の描画の間に、少なくともいくつの違う画面が出るか。省けば 4 */
    readonly least?: number;
  }
  const pushed = (name: string) => (): void => {
    press(name);
    settle();
  };
  const scenes: Readonly<Record<string, Scene>> = {
    '止まって、過去の位置にいる': {
      before: () => {
        for (let count = 0; count < 4; count += 1) press('Step ▶');
        settle();
        slide(/^負荷/, 90);
        settle();
        press('Step ▶');
        slide(/^履歴/, 2);
      },
      after: ['◀ Step Back', 'Step ▶', 'Step ▶', '次のできごとまで'].map(pushed),
    },
    Run: { moving: true, before: () => press('▶ Run'), after: [pushed('⏸ Pause'), pushed('◀ Step Back')] },
    '`Step` の図が追いつく途中': { before: () => press('Step ▶'), after: [pushed('◀ Step Back')] },
    '長い計算の途中': { moving: true, cost: 1, least: 3, before: () => press('次のできごとまで'), after: [pushed('■ 止める')] },
    // キーで動かしてから 0.3 秒以内に開く。フォーカスが離れても、記録にする時は変わらない
    'Run の間に、つまみをキーで動かしたすぐ後': {
      moving: true,
      before: () => {
        press('▶ Run');
        pass(20);
        slider(/^負荷/).focus();
        slide(/^負荷/, 80);
      },
      after: [pushed('⏸ Pause'), pushed('◀ Step Back')],
    },
    '止まったまま、つまみをキーで動かしたすぐ後': {
      before: () => {
        press('Step ▶');
        settle();
        slider(/^負荷/).focus();
        slide(/^負荷/, 80);
      },
      after: [pushed('◀ Step Back')],
    },
  };
  const play = ({ before, after, moving = false, cost = 0 }: Scene, helped: boolean): readonly string[] => {
    show();
    setCost(cost);
    before();
    const seen: string[] = [background()];
    for (let count = 0; count < 30; count += 1) {
      if (helped) using[count]?.();
      frame();
      seen.push(background());
    }
    expect([dialogOrNull(), isBooked()]).toEqual([null, moving]);
    for (const operate of after) {
      operate();
      seen.push(background(), records());
    }
    cleanup();
    return seen;
  };

  it.each(Object.entries(scenes))('%s: 案内を使っても、使わないときと、どの描画でも同じ画面になる', (_, scene) => {
    const [without, withHelp] = [play(scene, false), play(scene, true)];
    expect(new Set(without).size).toBeGreaterThanOrEqual(scene.least ?? 4);
    expect(withHelp).toEqual(without);
  });

  it('`Run` の間、後ろは描き直され、案内は描き直されない', () => {
    show();
    press('▶ Run');
    openHelp();
    frame();
    const drawn = vi.mocked(helpParts);
    drawn.mockClear();
    const before = background();
    pass(30);
    expect(background()).not.toBe(before);
    expect(drawn).not.toHaveBeenCalled();
    fireEvent.click(tab('about'));
    expect(drawn).toHaveBeenCalled();
  });

  it('開いたまま、アドレスの `#` の後ろが替わると、後ろの画面だけが替わる', () => {
    show();
    openHelp();
    fireEvent.click(tab('screen'));
    scrollTo(80);
    window.history.replaceState(null, '', '/#v=1&e=pump-stop-1');
    fireEvent(window, new Event('hashchange'));
    expect(region('解説').textContent).toContain('ポンプ 入 → 切');
    expect([dialog().open, ...reading()]).toEqual([true, J.screen, 80]);
  });
});

describe('手順（HLP-04）', () => {
  const rodOut: SampleId = 'rod-out-1';
  const starts: Readonly<Record<string, (language: Language) => void>> = {
    開いたばかり: () => {},
    '組み替えて動かし、図・速さ・1 区間の長さも変えた後に、ほかの実験を選んだ': (language) => {
      const t = TEXTS[language];
      choose(rodOut);
      press(t.tabs.names.rebuild);
      write(t.settings.names.moderator, '-3');
      press(t.rebuild.apply);
      press(t.controls.lengths[60]);
      press(t.controls.speeds[1000]);
      press(t.figures.names.wave);
      press(t.controls.nextEvent);
      settle();
      choose('steady-1');
    },
    '波形で「温度と圧力」と、横軸の「1 分」を選んだ後に、ほかの実験を選んだ': (language) => {
      const t = TEXTS[language];
      press(t.figures.names.wave);
      press(t.wave.names.heat);
      pressAt(t.wave.spans[60], 1);
      choose('load-drop-1');
    },
    '共有 URL から開き、ほかの実験を選んだ': () => {
      window.history.replaceState(null, '', '/#v=1&e=rod-out-1&set=doppler:0&fig=wave&tab=history&len=600');
      fireEvent(window, new Event('hashchange'));
      choose('pump-stop-1');
    },
  };
  const cases = BOTH.flatMap((language) => Object.entries(starts).map(([name, reach]) => [language, name, reach] as const));

  it.each(cases)('%s、%s: 書いたとおりに押すと、書いたとおりになる', (language, _, reach) => {
    const T = TEXTS[language];
    const { start } = HELP_TEXTS[language];
    show();
    if (language === 'en') press('English');
    reach(language);

    const story = (): string => region(T.story.title).textContent;
    const power = (): string => within(region(T.meters.title)).getByText(T.meters.power, { selector: 'dt' }).nextElementSibling!.textContent;
    const time = (): string => document.querySelector('.figure .font-mono')!.textContent;
    const second = (count: number): string => `${count} ${T.time.second}`;
    const go = (name: string, count = 1): void => {
      for (let i = 0; i < count; i += 1) {
        press(name);
        settle();
      }
    };
    /** 手順 n の文に、書いてある */
    const says = (n: number, ...words: readonly string[]): void => {
      for (const word of words) expect(start.steps[n - 1]!.join(' '), `手順 ${n}`).toContain(word);
    };

    choose(rodOut);
    expect([time(), power(), story().includes(second(10))]).toEqual([second(0), '3,000 MWt', true]);
    says(1, power(), second(10));

    go(T.controls.nextEvent);
    expect([time(), within(region(T.story.title)).getByRole('status').textContent, power()]).toEqual([second(10), T.stops.scheduled, '3,000 MWt']);
    says(2, time());

    pressAt(T.controls.lengths[1], 0);
    go(T.controls.step);
    says(3, time(), '100.0%', '102.1%');
    expect(story()).toMatch(/100\.0%.*102\.1%/);

    go(T.controls.step, 5);
    says(4, time(), language === 'ja' ? '5 回' : '5 more times', `15.7 ${T.time.second}`, '108.6%');
    expect([time(), story().includes(T.story.extreme.peak(`15.7 ${T.time.second}`, '108.6%'))]).toEqual([second(16), true]);

    go(T.controls.stepBack);
    expect(time()).toBe(second(15));
    says(5, time());

    press(T.figures.names.reactivity);
    press(T.controls.speeds[10]);
    /** 棒の右に書いてある数。符号が、棒の向き */
    const bars = (): readonly number[] => [...document.querySelectorAll('.figure svg text.tabular-nums')].map(({ textContent }) => Number(textContent.replace('−', '-').replace('±', '')));
    const [, , , first] = bars();
    press(T.controls.run);
    for (let i = 0; !/^1 (?:分|min)/.test(time()); i += 1) {
      if (i > 1000) throw new Error(`1 分に着かない: ${time()}`);
      pass(1);
    }
    go(T.controls.pause);
    const [rods, doppler, moderator, total] = bars();
    expect([first! > 25, rods! > 0, doppler! < 0, moderator! < 0, Math.abs(total!) < first! / 10]).toEqual([true, true, true, true, true]);

    pressAt(T.controls.lengths[600], 0);
    go(T.controls.step);
    expect([time(), power(), story().includes('100.0%')]).toEqual([language === 'ja' ? '10 分 0 秒' : '10 min 0 s', '3,000 MWt', true]);
    // 前に「温度と圧力」や、ほかの長さを選んでいても、始めから 10 分までの出力の線が出る。山も、制御棒を動かした印も入る（1G-01）
    press(T.figures.names.wave);
    says(7, `[${T.wave.names.power}]`, `[${T.wave.spans[600]}]`);
    press(T.wave.names.power);
    pressAt(T.wave.spans[600], 1); // 1 つ目は、1 区間の「10 分」
    const drawing = document.querySelector('.figure svg')!;
    expect(drawing.getAttribute('aria-label')).toBe(T.wave.heading(T.wave.names.power, T.wave.spans[600]));
    const spots = [...drawing.querySelector('[data-line="power"]')!.getAttribute('d')!.matchAll(/([\d.]+) ([\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
    const [left, right] = [spots[0]!.x, spots.at(-1)!.x];
    /** 図の横の位置を、時刻（秒）にする */
    const secondsAt = (x: number): number => ((x - left) / (right - left)) * 600;
    const peak = spots.reduce((one, other) => (other.y < one.y ? other : one));
    const marks = [...drawing.querySelectorAll('[data-part="mark"]')].map((each) => secondsAt(Number(/M([\d.]+)/.exec(each.getAttribute('d')!)![1])));
    // 線の座標は小数 1 桁なので、時刻は 0.3 秒ほどずれる
    expect([Math.abs(secondsAt(peak.x) - 15.7) < 0.3, marks.length, Math.abs(marks[0]! - 10) < 1]).toEqual([true, 1, true]);
    expect([...drawing.querySelectorAll('[data-part="time"]')].map(({ textContent }) => textContent)).toEqual(expect.arrayContaining(['0:00', '10:00']));

    press(T.tabs.names.rebuild);
    for (const key of ['doppler', 'moderator'] as const) write(T.settings.names[key], '0');
    press(T.rebuild.apply);
    settle();
    const changes = region(T.changes.title);
    expect([...changes.querySelectorAll('[data-change]')].map((each) => each.getAttribute('data-change'))).toEqual(['doppler', 'moderator']);

    go(T.controls.nextEvent, language === 'ja' ? Number(/を (\d) 回/.exec(start.steps[8]![0])![1]) : 2);
    says(9, time(), '118.0%');
    expect([time(), story().includes('118.0%'), story().includes(T.events.scrams.power)]).toEqual([`14.95 ${T.time.second}`, true, true]);

    press(T.tabs.names.compare);
    settle();
    expect(button(T.compare.names.rebuild).getAttribute('aria-pressed')).toBe('true');
    // 組み替える前は、していない。後は、止まった記録の、すぐ前の時刻
    const [before, after] = [...[...region(T.tabs.title).querySelectorAll('tr')].find(({ children }) => children[0]?.textContent === T.compare.scram.name)!.children].slice(1).map(({ textContent }) => textContent);
    expect([before, after]).toEqual([T.compare.scram.none, T.compare.scram.at(`14.94 ${T.time.second}`, T.events.scrams.power)]);
    press(T.changes.action(T.changes.restart, T.settings.names.doppler));
    settle();
    expect([...changes.querySelectorAll('[data-change]')].map((each) => each.getAttribute('data-change'))).toEqual(['moderator']);
  });
});

describe('「動かし方」に書いたこと（HLP-04）', () => {
  it('「読み直すと」: URL を開いて、選び直していなければ残り、選び直すと消える', () => {
    window.history.replaceState(null, '', '/#v=1&e=pump-stop-1&len=60');
    show();
    expect(location.hash).toContain('pump-stop-1');
    press('Step ▶');
    settle();
    press('Reset');
    expect(location.hash).toContain('pump-stop-1');
    choose('load-drop-1');
    expect(location.hash).toBe('');
  });

  it('`Reset` は、組み替えた値を残し、履歴を消す。「自動スクラム」は、組み替えても引き継ぐ', () => {
    show();
    press('組み替え');
    write('減速材の係数', '-3');
    fireEvent.click(checkbox('自動スクラム'));
    press('Step ▶');
    settle();
    press(TEXTS.ja.rebuild.apply);
    expect([checkbox('自動スクラム').checked, records()]).toEqual([false, '0 秒、0 / 0']);
    press('Step ▶');
    settle();
    press('Reset');
    expect([region('標準と違う値').textContent.includes('減速材の係数 −3 pcm/K'), records(), reason()]).toEqual([true, '0 秒、0 / 0', '']);
    expect(meter('反応度')[0]).toBe('±0.0 pcm');
    expect(DEFAULT_HISTORY_LIMIT).toBe(20_000);
  });
});
