import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_TICK } from '../../src/engine/pwr-only';
import type { SampleId } from '../../src/samples';
import { plantOf, type Settings, usualOf } from '../../src/share/experiment';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer, LONG_SECONDS, type Player } from '../../src/ui/model/player';
import { button, checkbox, choose, history as records, isOff, meter, pass, press, region, settle, show, slide, slider } from './page';
import { frame, isBooked, setCalm, setCost } from './setup';

// 共有 URL の画面（SHR-01〜05、STP-10。設計書 5.12）。クリップボードは、ここで作ったものに替える。本物は Chrome で見る。

const COPY = 'URL をコピー';
const { share: T, compare: C } = TEXTS.ja;

/** コピーしたもの。`answer` で、コピーのでき方を替える */
const copied: string[] = [];
let answer: () => Promise<void>;
const setClipboard = (value: unknown): void => void Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
beforeEach(() => {
  copied.length = 0;
  answer = () => Promise.resolve();
  setClipboard({
    writeText: (text: string): Promise<void> => {
      copied.push(text);
      return answer();
    },
  });
});

/** 動かした記録の、`#` の後ろの文字 */
function textFor(sample: SampleId, move: (player: Player) => void, look: Look = FIRST_LOOK, settings: Partial<Settings> = {}): string {
  const player = createPlayer(plantOf(sample, { ...usualOf(sample), ...settings }));
  player.setAnimated(false);
  move(player);
  return textOf({ sample, player, look })!;
}
/** 1 区間を `count` 回進める */
const steps = (count: number, length: 1 | 60 = 1) => (player: Player): void => {
  for (let i = 0; i < count; i += 1) {
    player.setLength(length);
    player.step();
    while (player.isBusy) player.advance(1 / 64, () => true);
  }
};
/** `#` の後ろに書いて、ページを開く */
function showAt(text: string): void {
  history.replaceState(null, '', `/#${text}`);
  show();
}
/** 開いた後に、`#` の後ろを替える */
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
const copy = async (): Promise<void> => {
  press(COPY);
  await act(async () => {});
};
/** 知らせ。無ければ null */
const notice = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
const status = (): string => within(screen.getByRole('banner')).getByRole('status').textContent;
const heading = (): string => within(region('解説')).getByRole('heading').textContent;
const isPressed = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
/** 組の中で、押してあるボタンの字。波形を大きく見ると、同じ字のボタンがほかの組にもある */
const chosen = (group: string): string | null => within(screen.getByRole('group', { name: group })).getByRole('button', { pressed: true }).textContent;
const sample = (): string => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).value;
const values = (): string => region('詳しい値').textContent;
const wave = (): string => region(screen.getAllByRole('region').map((each) => each.getAttribute('aria-label')!).find((name) => name.startsWith('波形'))!).textContent;
const field = (name: string): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name });
const DOPPLER = 'ドップラーの係数';
/** 係数を書き換えて、始めからやり直す */
function rebuild(doppler: string): void {
  press('組み替え');
  fireEvent.change(field(DOPPLER), { target: { value: doppler } });
  press('この値で、始めからやり直す');
  settle();
}

describe('共有 URL を開く（SHR-01〜04、STP-10）', () => {
  it('同じ実験・状態・見え方・1 区間の長さで、止まって開く。1 件戻れて、Reset は定義の初めに戻る', () => {
    const text = textFor('pump-stop-1', (player) => {
      steps(10)(player);
      player.nextEvent();
      while (player.isBusy) player.advance(1 / 64, () => true);
      player.setLength(60);
    }, { figure: 'wave', wave: 'heat', span: 600, tab: 'history' });
    showAt(text);
    expect([sample(), records(), isBooked(), notice(), location.hash]).toEqual(['pump-stop-1', '11.13 秒、1 / 1', false, null, `#${text}`]);
    expect(['1 区間', '大きく見る図', '詳しい値', '波形に出す値', '横軸の長さ'].map(chosen)).toEqual(['1 分', '波形', '履歴', '温度と圧力', '10 分']);
    // その瞬間に起きたこと。1 つ前の区間も、熱の収支も出る（SHR-04）
    expect(heading()).toContain('スクラム');
    expect(values()).toContain('スクラム');
    press('値');
    expect(values()).toContain('この区間の熱の収支（10 秒 → 11.13 秒）');
    expect(values()).not.toContain(TEXTS.ja.values.openedBalance);
    press('◀ Step Back');
    settle();
    expect([records(), heading(), isOff('◀ Step Back')]).toEqual(['10 秒、0 / 1', '共有 URL で開いた状態（10 秒）', true]);
    expect(values()).toContain(TEXTS.ja.values.openedBalance);
    press('Reset');
    expect([records(), heading(), sample(), chosen('1 区間')]).toEqual(['0 秒、0 / 0', '始まり（0 秒）', 'pump-stop-1', '1 分']);
  });

  it('短い URL は、その実験の初めを開く。何も書かれていなければ、定格運転', () => {
    showAt('v=1&e=rod-out-1&len=60');
    expect([sample(), records(), heading(), isPressed('1 分')]).toEqual(['rod-out-1', '0 秒、0 / 0', '始まり（0 秒）', true]);
    goTo('');
    expect([sample(), records(), notice(), isPressed('1 秒')]).toEqual(['steady-1', '0 秒、0 / 0', null, true]);
  });

  it('波形の、記録の無い所のわけを書く。始まりからの URL と、横軸の外なら書かない（1B-07）', () => {
    showAt(textFor('steady-1', steps(3), { ...FIRST_LOOK, figure: 'wave' }));
    expect(wave()).toContain('共有 URL で開いたので、2 秒より前の記録はありません。');
    press('English');
    expect(region('Waveform').textContent).toContain('Opened from a shared URL, so there are no records before 2 s.');
    press('日本語');
    press('Reset');
    expect(wave()).not.toContain('共有 URL');
    goTo(textFor('steady-1', steps(1), { ...FIRST_LOOK, figure: 'wave' }));
    expect(wave()).not.toContain('共有 URL');
    // 左の端が、いちばん古い記録と同じ時刻なら、空白は無い
    goTo(textFor('steady-1', steps(3, 60), { ...FIRST_LOOK, figure: 'wave' }));
    expect(wave()).not.toContain('共有 URL');
    goTo(textFor('steady-1', steps(3, 60), { ...FIRST_LOOK, figure: 'wave', span: 600 }));
    expect(wave()).toContain('共有 URL で開いたので、2 分 0 秒より前の記録はありません。');
  });

  it('「操作の前と、いま」の「前」は、開いたいちばん古い記録。予定の操作の後からなら無い', () => {
    showAt(textFor('steady-1', steps(3), { ...FIRST_LOOK, tab: 'compare' }));
    expect(values()).toContain('「前」は、共有 URL で開いた、いちばん古い記録です。');
    expect([...within(region('詳しい値')).getByRole('table').querySelectorAll('thead th')].map(({ textContent }) => textContent)).toEqual(['値', '前 2 秒', 'いま 3 秒', '差']);
    goTo(textFor('rod-out-1', steps(12), { ...FIRST_LOOK, tab: 'compare' }));
    expect(values()).toContain(C.noBefore);
    goTo(textFor('steady-1', steps(1), { ...FIRST_LOOK, tab: 'compare' }));
    expect(values()).toContain('「前」は、始まりの記録です。');
  });

  it('組み替えの前と後には、共有 URL で途中から開いたことと、比べられるのはその時刻からだということを書く', () => {
    setCalm(true);
    showAt(textFor('steady-1', (player) => {
      player.control({ load: 0.95 }); // 前に操作したことは、URL からは分からない
      steps(3)(player);
    }));
    press('Step ▶');
    settle();
    rebuild('-1');
    press('前と後');
    expect(values()).toContain('組み替える前は、共有 URL で 2 秒の状態から開いたので、それより前の時刻では比べられません。');
    expect(values()).not.toContain('20,000');
    for (let i = 0; i < 3; i += 1) {
      press('Step ▶');
      settle();
    }
    expect(values()).toContain('組み替える前は、共有 URL で 2 秒の状態から開きました。それより前に操作を変えていたかは、分かりません。');
    expect(within(region('詳しい値')).getByRole('table').textContent).toContain('2 秒から');
    press('English');
    expect(region('Details').textContent).toContain('The earlier reactor was opened from a shared URL at 2 s.');
  });

  it('組み替えた値と操作の値も開く。標準と違う値に出る', () => {
    showAt(textFor('steady-1', (player) => {
      player.control({ load: 0.9 });
      steps(1)(player);
    }, FIRST_LOOK, { doppler: -1, decay: false }));
    const changes = region('標準と違う値').textContent;
    for (const each of [DOPPLER, '崩壊熱', '負荷']) expect(changes).toContain(each);
    expect(slider(/^負荷/).value).toBe('90');
  });

  it('`Run` の間・計算の間に開くと、それを終えて、止まって開く。速さ・言語・「できごとで止める」は残り、「前」・書きかけ・つまみの値は消える', () => {
    const text = textFor('load-drop-1', steps(3));
    show();
    press('100');
    fireEvent.click(checkbox('できごとで止める'));
    press('▶ Run');
    pass(5);
    press('⏸ Pause');
    rebuild('-1');
    press('組み替え');
    fireEvent.change(field(DOPPLER), { target: { value: '-2' } });
    press('▶ Run');
    pass(5);
    slide(/^負荷/, 80); // 0.3 秒たつ前に開く
    goTo(text);
    expect([sample(), records(), isPressed('100'), checkbox('できごとで止める').checked, slider(/^負荷/).value]).toEqual(['load-drop-1', '3 秒、1 / 1', true, false, '100']);
    settle();
    pass(40);
    expect([records(), button('▶ Run').textContent, isPressed('値')]).toEqual(['3 秒、1 / 1', '▶ Run', true]);
    press('組み替え');
    expect(field(DOPPLER).value).toBe('−2.5');
    press('前と後');
    press(C.names.rebuild);
    expect(values()).toContain(C.noEarlier);

    press('10 分');
    setCost(20);
    press('Step ▶');
    for (let i = 0; !isOff(COPY); i += 1) {
      if (i > 100) throw new Error('長い計算になりません');
      frame();
    }
    goTo('v=1&e=rod-out-1');
    setCost(0);
    settle();
    expect([sample(), records(), isOff(COPY)]).toEqual(['rod-out-1', '0 秒、0 / 0', false]);
  });

  it('初めから読めなければ、定格運転を出して知らせる。後から読めなければ、画面はそのまま（SHR-02）', () => {
    showAt('v=1&e=steady-9');
    expect([sample(), records(), notice()]).toEqual(['steady-1', '0 秒、0 / 0', `${T.problems['unknown-sample']}${T.instead.start}`]);
    choose('rod-out-1');
    expect([notice(), location.hash]).toEqual([null, '']);
    press('▶ Run');
    pass(10);
    const before = records();
    expect(before).not.toBe('0 秒、0 / 0');
    const moved = textFor('steady-1', steps(1));
    for (const [text, problem] of [['v=9', 'newer'], ['v=1&e=steady-1&set=doppler:100', 'out-of-range'], ['v=1&e=steady-1&fig', 'unreadable'], [moved.replace('&now=200,', '&now=-200,'), 'impossible']] as const) {
      goTo(text);
      expect([sample(), records(), notice()]).toEqual(['rod-out-1', before, `${T.problems[problem]}${T.instead.same}`]);
    }
    expect(isBooked()).toBe(true); // Run は続く
    press('English');
    expect(notice()).toBe(`${TEXTS.en.share.problems.impossible} ${TEXTS.en.share.instead.same}`);
    press('Close');
    expect([notice(), document.activeElement]).toEqual([null, button('Copy URL')]);
  });

  it('直前の記録がつながらなければ、いまの状態だけを開いて知らせる。読める URL を開き直すと、知らせは消える', () => {
    const text = textFor('steady-1', steps(3));
    showAt(text.replace('&last=400,', '&last=399,'));
    expect([records(), notice()]).toEqual(['3 秒、0 / 0', T.dropped]);
    goTo(text);
    expect([records(), notice()]).toEqual(['3 秒、1 / 1', null]);
  });

  it('実験を選び直す・組み替えると、アドレスの `#` の後ろを消す。ほかの操作では消さない。見え方と 1 区間の長さは残る', () => {
    const text = textFor('steady-1', (player) => {
      steps(3)(player);
      player.setLength(60);
    }, { figure: 'reactivity', wave: 'heat', span: 600, tab: 'compare' });
    showAt(text);
    const { length } = history;
    for (const name of ['Step ▶', '◀ Step Back', '次のできごとまで', 'Reset', 'English', '日本語']) {
      press(name);
      settle();
    }
    expect(location.hash).toBe(`#${text}`);
    const kept = (): readonly boolean[] => ['反応度', '前と後', '1 分'].map(isPressed);
    choose('rod-out-1');
    expect([location.hash, location.href.endsWith('/'), history.length, ...kept()]).toEqual(['', true, length, true, true, true]);
    expect(region('波形: 温度と圧力（10 分）')).toBeDefined();
    goTo(text);
    rebuild('-1');
    press('前と後');
    expect([location.hash, ...kept()]).toEqual(['', true, true, true]);
    // `#` より前は、変えない
    history.replaceState(null, '', `/reactor-lens/?from=note#${text}`);
    choose('steady-1');
    expect(location.href).toBe(`${location.origin}/reactor-lens/?from=note`);
  });
});

describe('コピーする URL（SHR-05、1F-01）', () => {
  /** v1.0.0 の一覧のうち、いちばん長い URL */
  const longest = readFileSync('tests/urls/v1.0.0-arm64.txt', 'utf8').trimEnd().split('\n').slice(1).map((line) => line.split('\t')[0]!).reduce((one, other) => (other.length > one.length ? other : one));

  const queries = { '`?` が無い': '', '`?from=note` を付けた': '?from=note', '`?` の後ろが 900 文字を超える': `?from=${'x'.repeat(900)}` };
  it.each(Object.entries(queries))('%s URL で開いても、`?` の後ろは付けない。公開する場所の URL が、2,000 文字に収まる', async (_, query) => {
    history.replaceState(null, '', `/reactor-lens/${query}#${longest}`);
    show();
    await copy();
    expect(copied).toEqual([`${location.origin}/reactor-lens/#${longest}`]);
    expect(`https://rex0220.github.io/reactor-lens/#${longest}`.length).toBeLessThan(2000);
    // 開いているアドレスは、変えない
    expect([location.search, location.hash]).toEqual([query, `#${longest}`]);
  });
});

describe('アドレスの見張り', () => {
  it('画面を消したら、見張るのをやめる', () => {
    const [added, removed] = [vi.spyOn(window, 'addEventListener'), vi.spyOn(window, 'removeEventListener')];
    show();
    cleanup();
    const listeners = (spy: typeof added | typeof removed): unknown[] => spy.mock.calls.filter(([type]) => type === 'hashchange').map(([, listener]) => listener);
    expect(listeners(added).length).toBeGreaterThan(0);
    expect(listeners(removed)).toEqual(listeners(added));
  });
});

describe('「URL をコピー」（SHR-01・SHR-03）', () => {
  const last = (): string => copied.at(-1)!.split('#')[1]!;

  it('いまの記録と見え方の URL をコピーする。同じページで開くと、同じになる', async () => {
    showAt('v=1&e=load-drop-1');
    setCalm(true);
    for (let i = 0; i < 4; i += 1) {
      press('Step ▶');
      settle();
    }
    press('反応度');
    press('履歴');
    press('1 分');
    const seen = [records(), meter('熱出力'), meter('1 次系の圧力')];
    await copy();
    expect(copied).toEqual([`${location.origin}/#${textFor('load-drop-1', (player) => {
      steps(4)(player);
      player.setLength(60);
    }, { ...FIRST_LOOK, figure: 'reactivity', tab: 'history' })}`]);
    expect([status(), notice(), location.hash]).toEqual([T.copied, null, '#v=1&e=load-drop-1']);
    goTo('');
    expect(['系統図', '値', '1 秒'].map(isPressed)).toEqual([true, true, true]); // 見え方も初めに戻る
    goTo(last());
    expect([records(), meter('熱出力'), meter('1 次系の圧力')]).toEqual(['4 秒、1 / 1', ...seen.slice(1)]);
    expect(['反応度', '履歴', '1 分'].map(isPressed)).toEqual([true, true, true]);
  });

  it('`Step` の途中を見せていれば、いまの記録を出してからコピーする（1A-05）', async () => {
    show();
    press('Step ▶');
    pass(3);
    expect(isBooked()).toBe(true);
    await copy();
    expect([records(), last()]).toEqual(['1 秒、1 / 1', textFor('steady-1', steps(1))]);
    settle();
    expect(copied).toHaveLength(1);
  });

  it('`Run` を続けたまま、つまみの値を先に記録にして、いまの記録の URL を作る（5.5）', async () => {
    show();
    press('▶ Run');
    pass(5);
    slide(/^負荷/, 80);
    expect(records()).toBe('1 秒、1 / 1');
    await copy();
    expect([records(), button('⏸ Pause').textContent]).toEqual(['1 秒、2 / 2', '⏸ Pause']);
    expect(last()).toBe(textFor('steady-1', (player) => {
      steps(1)(player);
      player.control({ load: 0.8 });
    }));
    pass(60);
    expect(records()).not.toBe('1 秒、2 / 2');
  });

  it('計算を始めてすぐに押せば、終わってから、終わった記録の URL をコピーする。見え方と長さは、押したときのもの。長くなれば押せない（P24）', async () => {
    show();
    press('10 分');
    setCost(20);
    press('Step ▶');
    frame();
    await copy();
    expect(copied).toEqual([]);
    press('反応度');
    press('1 秒');
    setCost(0);
    settle();
    await act(async () => {});
    const player = textFor('steady-1', (each) => {
      each.setLength(600);
      each.step();
      while (each.isBusy) each.advance(1 / 64, () => true);
    });
    expect([last(), copied.length, status()]).toEqual([player, 1, T.copied]);

    press('10 分');
    setCost(20);
    press('Step ▶');
    frame();
    await copy();
    press('Reset'); // 待っているコピーも捨てる
    setCost(0);
    settle();
    await act(async () => {});
    expect(copied).toHaveLength(1);

    setCost(20);
    press('Step ▶');
    for (let spent = 0; !isOff(COPY); spent += 0.016) {
      if (spent > LONG_SECONDS * 4) throw new Error('長い計算になりません');
      frame();
    }
    expect(button(COPY).title).toBe(TEXTS.ja.controls.locked);
    fireEvent.click(button(COPY));
    setCost(0);
    settle();
    await act(async () => {});
    expect([copied.length, isOff(COPY)]).toEqual([1, false]);
  });

  it('「コピーしました」は 5 秒で消える。もう一度押すと、そこから 5 秒。ボタンの名前は、いつも同じ', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const wait = (milliseconds: number): void => act(() => void vi.advanceTimersByTime(milliseconds));
    try {
      show();
      expect(status()).toBe('');
      await copy();
      wait(4900);
      expect([status(), button(COPY).textContent]).toEqual([T.copied, `${COPY}${T.copied}`]);
      await copy();
      wait(4900);
      expect(status()).toBe(T.copied);
      wait(200);
      expect(status()).toBe('');
      expect(button(COPY)).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('自動でコピーできなければ、URL の欄を出し、選んでおく。次にコピーできたら消える', async () => {
    show();
    press('Step ▶');
    settle();
    answer = () => Promise.reject(new Error('許されていない'));
    await copy();
    const address = field(T.address);
    expect([notice(), address.value, address.readOnly, status()]).toEqual([T.manual, copied[0], true, '']);
    expect([document.activeElement, address.selectionStart, address.selectionEnd]).toEqual([address, 0, address.value.length]);
    // 欄に戻ったときも、全部を選ぶ
    button(COPY).focus();
    address.setSelectionRange(3, 3);
    act(() => address.focus());
    expect([address.selectionStart, address.selectionEnd]).toEqual([0, address.value.length]);
    button(COPY).focus();
    await copy();
    expect(document.activeElement).toBe(address); // 同じ URL でも、もう一度選ぶ
    answer = () => Promise.resolve();
    await copy();
    expect([notice(), status()]).toEqual([null, T.copied]);
    // https でないページには、クリップボードが無い
    setClipboard(undefined);
    await copy();
    expect([notice(), status()]).toEqual([T.manual, '']);
  });

  it('続けて押したときは、最後に押したものの結果だけを出す', async () => {
    show();
    const waiting: { readonly done: () => void; readonly fail: () => void }[] = [];
    answer = () => new Promise((done, fail) => waiting.push({ done, fail: () => fail(new Error()) }));
    press(COPY);
    press(COPY);
    await act(async () => waiting[1]!.done());
    expect([status(), notice()]).toEqual([T.copied, null]);
    await act(async () => waiting[0]!.fail());
    expect([status(), notice()]).toEqual([T.copied, null]);
  });

  describe('コピーの許しを待つ間に', () => {
    let waiting: { readonly done: () => void; readonly fail: () => void };
    beforeEach(() => {
      answer = () => new Promise((done, fail) => (waiting = { done, fail: () => fail(new Error()) }));
    });
    const shown = (): readonly unknown[] => [notice(), status(), screen.queryByRole('textbox', { name: T.address })];
    const moves: Readonly<Record<string, () => void>> = {
      実験を選び直す: () => choose('rod-out-1'),
      同じ実験を選び直す: () => choose('steady-1'),
      組み替える: () => rebuild('-1'),
      'URL を開く': () => goTo('v=1&e=load-drop-1'),
      '開けない URL にする': () => goTo('v=9'),
      '`#` の後ろを消す': () => goTo(''),
    };
    const cases = Object.keys(moves).flatMap((name) => (['done', 'fail'] as const).map((end) => [name, end] as const));

    it.each(cases)('%sと、前のコピーの結果（%s）は、どこにも出ない', async (name, end) => {
      showAt('v=1&e=pump-stop-1');
      if (name === '同じ実験を選び直す') choose('rod-out-1');
      press(COPY);
      moves[name]!();
      const before = shown();
      expect(before[0]).toBe(name === '開けない URL にする' ? `${T.problems.newer}${T.instead.same}` : null);
      await act(async () => waiting[end]());
      expect(shown()).toEqual(before);
      // 次のコピーは、ふつうに働く
      press(COPY);
      await act(async () => waiting.done());
      expect(shown()).toEqual([null, T.copied, null]);
    });

    it('進めただけなら、押したときの URL の結果を出す', async () => {
      show();
      press(COPY);
      press('Step ▶');
      settle();
      await act(async () => waiting.fail());
      expect([notice(), field(T.address).value]).toEqual([T.manual, copied[0]]);
      expect(copied[0]).toMatch(/#v=1&e=steady-1$/);
    });
  });

  it('知らせを閉じると、フォーカスは「URL をコピー」へ。計算の間で押せなくても、同じ', async () => {
    show();
    answer = () => Promise.reject(new Error('許されていない'));
    await copy();
    press('閉じる');
    expect([notice(), document.activeElement]).toEqual([null, button(COPY)]);
    await copy();
    press('10 分');
    setCost(20);
    press('Step ▶');
    for (let i = 0; !isOff(COPY); i += 1) {
      if (i > 100) throw new Error('長い計算になりません');
      frame();
    }
    press('閉じる');
    expect([notice(), document.activeElement, isOff(COPY)]).toEqual([null, button(COPY), true]);
    setCost(0);
    settle();
  });

  it('URL にできない状態は、そう知らせる（SHR-02）', async () => {
    const [start, near] = [textFor('steady-1', steps(1)), LAST_TICK - 100];
    showAt(start.slice(0, start.indexOf('&last=')).replace('&now=200,', `&now=${near},`));
    press('Step ▶'); // ちょうど上限
    settle();
    expect(notice()).toBeNull();
    await copy();
    expect(status()).toBe(T.copied);
    press('Step ▶');
    settle();
    await copy();
    expect([notice(), status(), copied.length]).toEqual([T.beyond, '', 1]);
    press('閉じる');
    expect(notice()).toBeNull();
  });
});
