import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactorType } from '../../src/engine';
import { SAMPLE_IDS, type SampleId } from '../../src/samples';
import { LANGUAGES, type Language, tellStory, TEXTS } from '../../src/text';
import * as help from '../../src/text/help';
import { HELP_TABS, HELP_TEXTS, helpParts } from '../../src/text/help';
import { createPlayer } from '../../src/ui/model/player';
import { createTeller } from '../../src/ui/model/teller';
import { Panel } from '../../src/ui/panels/Panel';
import { quickly } from '../jump';
import { background, button, checkbox, choose, dialog, dialogOrNull, history as records, openHelp, pass, press, pressEscape, region, settle, show, slide } from './page';
import { setCost } from './setup';
import { across, mount, plantFor, pointsOf, readerOf, wave } from './stage';

// 見どころと、案内を開くボタン（UI-33・34、TST-26、docs/architecture.md 10.3〜10.5）。出す決まりと文は tests/guide.test.ts。

// 描き直した回数を数えるために、印を読む関数に見張りを付ける
vi.mock('../../src/text/help', async (original) => {
  const actual = await original<typeof help>();
  return { ...actual, helpParts: vi.fn(actual.helpParts) };
});

const ALL: readonly SampleId[] = [...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr];
const BOTH = Object.keys(LANGUAGES) as Language[];
const CASES = ALL.flatMap((id) => BOTH.map((language) => [id, language] as const));
const plain = (text: string): string => text.replace(/[[\]]/g, '');
const speak = (language: Language): void => press(LANGUAGES[language]);
const story = (): HTMLElement => region(TEXTS[document.documentElement.lang as Language].story.title);
const guide = (): HTMLElement | null => story().querySelector('[data-guide]');
/** 見どころのボタン。出ていなければ null */
const opener = (): HTMLButtonElement | null => story().querySelector('button');
/** 中だけを送る所 */
const pane = (): HTMLElement => story().querySelector('.scroll-pane')!;
const paragraphs = (): readonly string[] => [...story().querySelectorAll('p')].filter((p) => p.closest('[role=status]') === null).map(({ textContent }) => textContent);
const step = (): void => {
  press('Step ▶');
  settle();
};
/** 案内の、印の付いた行の実験 */
const marked = (): readonly (string | undefined)[] => [...dialog().querySelectorAll<HTMLElement>('[data-sample]')].filter(({ className }) => className.includes('shadow-')).map(({ dataset }) => dataset.sample);

describe('見どころ（UI-33）', () => {
  it.each(CASES)('%s %s: 実験を選ぶと、解説の初めに出る。次が予定の操作、その後が、いままでの残りの文', (id, language) => {
    show();
    speak(language);
    choose(id);
    const { guide: t, story: s } = TEXTS[language];
    const needsMore = /\[(?:1 区間|制御棒|負荷|ポンプ|流量|Section|Rods|Load|Pump|Flow)\]/.test(t.rows[id]);
    const first = plain(t.head + t.rows[id] + (needsMore ? TEXTS[language].gap + t.folded : ''));
    const { story: told } = createTeller<ReactorType>(createPlayer<ReactorType>(plantFor(id)));
    const { headline, topics, events } = tellStory(told, TEXTS[language]);
    const at = told.topics.findIndex(({ kind }) => kind === 'planned');
    expect(at >= 0).toBe(!id.endsWith('steady-1'));
    expect(paragraphs()).toEqual([first, ...(at < 0 ? [] : [topics[at]]), ...topics.filter((_, i) => i !== at)]);
    expect([events, within(story()).getByRole('heading').textContent, s.title]).toEqual([null, headline, story().getAttribute('aria-label')]);
    // 画面の名前だけが、目立つ
    const names = helpParts(t.rows[id] + (needsMore ? t.folded : '')).filter(({ kind }) => kind === 'name').map(({ text }) => text);
    expect([...guide()!.querySelectorAll('strong')].map(({ textContent }) => textContent)).toEqual(names);
    // 読み上げでは知らせない（10.3）
    expect(guide()!.closest('[role=status], [aria-live]')).toBeNull();
  });

  it('操作の場所の 1 文は、狭い窓だけに出す。書いてある操作が、その窓で、本当にたたまれる（P133・P137）', () => {
    show();
    for (const id of ALL) {
      choose(id);
      const more = guide()!.querySelector('.md\\:hidden');
      // つまみの名前には「制御棒 20%」のように値が続くので、初めの字で比べる
      const isFolded = (name: string): boolean => [...region('操作').querySelectorAll('.max-md\\:hidden *')].some((each) => each.childNodes[0]?.nodeType === Node.TEXT_NODE && each.textContent.startsWith(name));
      const names = helpParts(TEXTS.ja.guide.rows[id]).filter(({ kind }) => kind === 'name').map(({ text }) => text);
      expect([id, more !== null]).toEqual([id, names.some(isFolded)]);
      step();
      press('◀ Step Back');
      expect([id, guide()!.textContent]).toEqual([id, plain(`${TEXTS.ja.guide.headLater}${TEXTS.ja.guide.rows[id]}${TEXTS.ja.guide.folded}`)]);
      expect(isFolded('Reset')).toBe(true);
      press('Reset');
      expect([id, guide()!.textContent.startsWith('見どころ: ')]).toEqual([id, true]);
    }
  });

  it('言語・図・1 区間・速さ・値の欄を変えても、出たまま。進めると消え、解説の並びは、話題の順に戻る', () => {
    show();
    choose('rod-out-1');
    for (const name of ['English', '日本語', '波形', '10 分', '100', '組み替え', '値']) {
      fireEvent.click(screen.getAllByRole('button', { name })[0]!);
      expect([name, guide() !== null, opener() !== null]).toEqual([name, true, true]);
    }
    step();
    expect([guide(), opener()]).toEqual([null, null]);
    slide(/^履歴/, 0);
    expect(guide()!.textContent).toMatch(/^見どころ（Reset の後で）: /);
    press('Reset');
    expect(guide()!.textContent).toMatch(/^見どころ: /);
  });

  it('操作を変えると消え、戻すと出る。そのときの解説には、予定の操作の文が無く、並びも、いままでのまま（P139）', () => {
    show();
    choose('rod-out-1');
    fireEvent.click(checkbox('自動スクラム'));
    expect(guide()).toBeNull();
    fireEvent.click(checkbox('自動スクラム'));
    expect(guide()!.textContent).toMatch(/^見どころ: /);
    expect(paragraphs().slice(1)).toEqual(['操作: 自動スクラム 切 → 入。', '時間は進んでいないので、反応度は変わりません。'].map((text, i) => (i === 0 ? text : expect.any(String))));
  });

  it('組み替えて、やり直すと出ない。引き継いだ自動スクラムの「切」だけが残っていても出ない。全部を戻すと出る。予定の操作は、いままでの所に書く（P139）', () => {
    const { topics } = tellStory(createTeller<ReactorType>(createPlayer<ReactorType>(plantFor('rod-out-1'))).story, TEXTS.ja);
    const at = topics.findIndex((each) => each.startsWith('10 秒に、予定の操作が入ります'));
    expect(at).toBeGreaterThan(0);
    const expectNone = (): void => expect([records(), guide(), opener(), paragraphs().indexOf(topics[at]!)]).toEqual(['0 秒、0 / 0', null, null, at]);
    show();
    choose('rod-out-1');
    press('組み替え');
    fireEvent.change(screen.getByRole('textbox', { name: 'ドップラーの係数' }), { target: { value: '0' } });
    fireEvent.click(checkbox('自動スクラム'));
    press('この値で、始めからやり直す');
    expectNone();
    press('ドップラーの係数を戻して始めから');
    expectNone();
    fireEvent.click(checkbox('自動スクラム'));
    expect(guide()).toBeNull();
    press('自動スクラムの始めの値を戻して始めから');
    expect([records(), guide()?.dataset.guide, paragraphs().indexOf(topics[at]!)]).toEqual(['0 秒、0 / 0', 'rod-out-1', 1]);
  });

  it('長い計算の間は消え、止めると、また出る', () => {
    show();
    press('10 分');
    setCost(20);
    press('Step ▶');
    pass(4);
    expect([paragraphs()[0]!.startsWith('計算しています'), guide(), opener()]).toEqual([true, null, null]);
    press('■ 止める');
    settle();
    expect([guide() !== null, records()]).toEqual([true, '0 秒、0 / 0']);
  });

  it('見どころが出たとき、消えたとき、別の実験に替わったときに、欄の中を先頭へ戻す。ほかでは、送った所のまま（10.4）', () => {
    show();
    choose('rod-out-1');
    const after = (go: () => void): number => {
      pane().scrollTop = 40;
      go();
      return pane().scrollTop;
    };
    expect(after(() => choose('load-drop-1'))).toBe(0);
    expect(after(() => press('10 分'))).toBe(40);
    expect(after(() => press('English'))).toBe(40);
    expect(after(() => press('日本語'))).toBe(40);
    expect(after(step)).toBe(0);
    expect(after(step)).toBe(40);
    expect(after(() => slide(/^履歴/, 0))).toBe(0);
    expect(after(() => press('Reset'))).toBe(40); // 頭の言葉だけが替わる
  });

  it('見出しの右に置くものが無ければ、欄の枠は、いままでと同じ', () => {
    const { container } = render(<><Panel title="あ" isStrong area="story">中身</Panel><Panel title="い" action={<button type="button">右</button>}>中身</Panel></>);
    const [usual, added] = [...container.children];
    expect([...usual!.children].map(({ tagName }) => tagName)).toEqual(['H2', 'DIV']);
    expect([...added!.children[0]!.children].map(({ tagName }) => tagName)).toEqual(['H2', 'BUTTON']);
  });

  it('「夜に下げて、朝に戻す」は、波形の組と横軸を変えてあっても、文のとおりに選ぶと、1 日の自動の調整の波形になる（6-1-02）', () => {
    show();
    choose('auto-night-1');
    press('波形');
    press('出力と反応度');
    fireEvent.click(within(region('波形')).getByRole('button', { name: '1 分' }));
    press('系統図');
    expect(guide()).not.toBeNull();
    const names = helpParts(TEXTS.ja.guide.rows['auto-night-1']).filter(({ kind }) => kind === 'name').map(({ text }) => text);
    expect(names).toEqual(['次のできごとまで', '波形', '自動の調整', '1 日']);
    for (const name of names.slice(1)) press(name);
    const figure = region('波形');
    expect(within(figure).getByRole('img').getAttribute('aria-label')).toContain('自動の調整（1 日）');
  });

  it('「夜に下げて、朝に戻す」を、文のとおりに 4 回進めて選ぶと、水の温度と棒の位置が、24 時間ぶん出て、夜と朝に動いている（6-2-04）', () => {
    const plant = quickly(plantFor('auto-night-1'));
    const stage = mount(plant, {}, { wave: 'power', span: 60 });
    const row = TEXTS.ja.guide.rows['auto-night-1'];
    for (let i = 0; i < Number(/(\d) 回/.exec(row)![1]); i += 1) stage.next();
    for (const { text } of helpParts(row).filter(({ kind }) => kind === 'name').slice(1)) press(text);
    /** 時刻（時間）ごとの、水の温度（℃）と、制御棒の挿入（%）。付録 H.1 の表の値 */
    const wanted = [[0, 308, 20], [10 / 60, 300.71, 33.08], [6, 299.49, 16.15], [8.15, 292.5, 0], [16, 308.62, 29.1], [24, 307.25, 26.31]] as const;
    for (const [key, at] of [['water', 1], ['rod', 2]] as const) {
      const line = wave().querySelector(`[data-line=${key}]`)!;
      const lane = line.closest('[data-part=lane]')!;
      const [left, right] = /^M([\d.]+) .*H([\d.]+)$/.exec(lane.querySelector('path')!.getAttribute('d')!)!.slice(1).map(Number) as [number, number];
      const points = pointsOf(line) as [x: number, y: number][];
      const places = points.map(([x]) => x);
      // 欄の左の端（始め）から、右の端（24 時間後の、いま）まで、途切れずにつながる
      for (const [place, edge] of [[places[0]!, left], [places.at(-1)!, right], [across(wave().querySelector('[data-part=now]')), right]] as const) expect(place).toBeCloseTo(edge, 1);
      expect(Math.max(...places.slice(1).map((x, i) => x - places[i]!))).toBeLessThan((right - left) / 100);
      const toValue = readerOf(lane);
      for (const row of wanted) {
        const place = left + ((right - left) * row[0]) / 24;
        const nearest = points.reduce((a, b) => (Math.abs(b[0] - place) < Math.abs(a[0] - place) ? b : a));
        expect(Math.abs(toValue(nearest[1]) - row[at]), `${key} ${row[0]} 時間: ${toValue(nearest[1])}`).toBeLessThan(1);
      }
    }
    expect(stage.player.shown.state.tick).toBe(24 * 3600 * plant.ticksPerSecond);
  });
});

describe('案内を開くボタン（UI-34、HLP-03）', () => {
  /** 閉じ方の 4 つ */
  const CLOSERS: readonly (readonly [name: string, close: () => void])[] = [
    ['Esc', pressEscape],
    ['×', () => fireEvent.click(within(dialog()).getAllByRole('button', { name: HELP_TEXTS[document.documentElement.lang as Language].close })[0]!)],
    ['閉じる', () => fireEvent.click(within(dialog()).getAllByRole('button', { name: HELP_TEXTS[document.documentElement.lang as Language].close })[1]!)],
    ['外を押す', () => {
      vi.spyOn(HTMLDialogElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 400, 300));
      const at = { clientX: 10, clientY: 10, isPrimary: true };
      fireEvent.pointerDown(dialog(), at);
      fireEvent.pointerUp(dialog(), at);
      fireEvent.click(dialog(), at);
    }],
  ];

  it.each(CASES)('%s %s: その実験の行が開き、印とフォーカスがある。閉じると、押したボタンに戻る。状態と履歴は変わらない', (id, language) => {
    show();
    speak(language);
    choose(id);
    const from = opener()!;
    const { guide: t, samples } = TEXTS[language];
    expect([from.textContent, from.getAttribute('aria-label'), from.getAttribute('aria-haspopup')]).toEqual([t.open, `${t.open}: ${samples[id]}`, 'dialog']);
    const before = background();
    for (const [name, close] of CLOSERS) {
      fireEvent.click(from);
      expect(within(dialog()).getByRole('tab', { selected: true }).textContent).toBe(HELP_TEXTS[language].tabs.start);
      expect([name, marked()]).toEqual([name, [id]]);
      const focused = document.activeElement!;
      expect([focused.tagName, focused.textContent, focused.closest<HTMLElement>('[data-sample]')?.dataset.sample]).toEqual(['DT', samples[id], id]);
      close();
      expect([name, dialogOrNull(), document.activeElement === from, background() === before]).toEqual([name, null, true, true]);
    }
    speak('ja');
    expect(records()).toBe('0 秒、0 / 0');
  });

  it('行を、中身の上の端まで送る。タブを替えると、印が消えて、頭から始まる。次に `?` で開くと、読んでいた所から始まる', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, this.getAttribute('data-sample') === 'bwr-void-1' ? 900 : 120, 300, 40);
    });
    show();
    choose('bwr-void-1');
    fireEvent.click(opener()!);
    const content = (): HTMLElement => within(dialog()).getByRole('tabpanel');
    expect([content().scrollTop, marked()]).toEqual([780, ['bwr-void-1']]);
    fireEvent.click(within(dialog()).getByRole('tab', { name: HELP_TEXTS.ja.tabs.screen }));
    expect(content().scrollTop).toBe(0);
    fireEvent.click(within(dialog()).getByRole('tab', { name: HELP_TEXTS.ja.tabs.start }));
    expect([content().scrollTop, marked()]).toEqual([0, []]);
    pressEscape();

    fireEvent.click(opener()!);
    content().scrollTop = 500;
    pressEscape();
    openHelp();
    expect([content().scrollTop, marked(), document.activeElement?.getAttribute('role')]).toEqual([500, [], 'tab']);
    // ほかのタブで閉じた後でも、ボタンからは「はじめに」で開く
    fireEvent.click(within(dialog()).getByRole('tab', { name: HELP_TEXTS.ja.tabs.screen }));
    pressEscape();
    expect(document.activeElement).toBe(button('使い方'));
    fireEvent.click(opener()!);
    expect([within(dialog()).getByRole('tab', { selected: true }).textContent, content().scrollTop, marked()]).toEqual([HELP_TEXTS.ja.tabs.start, 780, ['bwr-void-1']]);
  });

  it('`?` で開いたときは、前に別のボタンで開いていても、`?` に戻る', () => {
    show();
    fireEvent.click(opener()!);
    pressEscape();
    openHelp();
    expect(marked()).toEqual([]);
    pressEscape();
    expect(document.activeElement).toBe(button('使い方'));
  });

  it('開いている間に見どころが消えたら、閉じたときのフォーカスは `?` へ移る。`Run` の間、案内を描き直さない', () => {
    show();
    press('▶ Run');
    fireEvent.click(opener()!);
    expect(marked()).toEqual(['steady-1']);
    pass(20);
    expect(guide()).toBeNull();
    vi.mocked(helpParts).mockClear();
    pass(60);
    expect([vi.mocked(helpParts).mock.calls.length, records() !== '0 秒、0 / 0', marked()]).toEqual([0, true, ['steady-1']]);
    pressEscape();
    expect(document.activeElement).toBe(button('使い方'));
    press('⏸ Pause');
  });

  it('実験の行のほかには、フォーカスを受ける所を足さない', () => {
    show();
    openHelp();
    // Tab キーでは止まらない（10.5）
    expect([...dialog().querySelectorAll<HTMLElement>('dt[tabindex]')].map((each) => [each.parentElement!.dataset.sample, each.tabIndex])).toEqual(ALL.map((id) => [id, -1]));
    for (const id of HELP_TABS.slice(1)) {
      fireEvent.click(within(dialog()).getByRole('tab', { name: HELP_TEXTS.ja.tabs[id] }));
      expect([id, dialog().querySelectorAll('dt[tabindex], [data-sample]')]).toEqual([id, expect.objectContaining({ length: 0 })]);
    }
  });
});
