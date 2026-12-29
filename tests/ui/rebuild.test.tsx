import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createSession, inspect, type Plant, type SectionLength, type SessionOptions, type State } from '../../src/engine/pwr-only';
import type { PwrSampleId as SampleId } from '../../src/samples';
import { plantOf, type Settings, STANDARD } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import { createComparer } from '../../src/ui/model/compare';
import { createPlayer } from '../../src/ui/model/player';
import { ComparePanel } from '../../src/ui/panels/ComparePanel';
import { button, checkbox, choose, history, isOff, meter, pass, press, region, settle, show, slide, slider } from './page';
import { frame, isBooked, setCalm, setCost } from './setup';
import type { Player } from '../pwr';

// 組み替え、標準と違う値、前と後（UI-10・UI-11、P18・P22。設計書 5.11）。画面の数を、エンジンから別に求めた値と比べる。

const APPLY = 'この値で、始めからやり直す';
const PICK = 'この記録を「前」にする';
const field = (name: string): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name });
const write = (name: string, written: string): void => void fireEvent.change(field(name), { target: { value: written } });
const note = (name: string): string => document.getElementById(field(name).getAttribute('aria-describedby')!)!.textContent;
const values = (): HTMLElement => region('詳しい値');
/** 標準と違う値の行。「名前 値（標準 …）戻すボタンの字」 */
const changes = (): string[] => [...region('標準と違う値').querySelectorAll('[data-change]')].map(({ textContent }) => textContent);
const HEADS = { doppler: 'ドップラーの係数', moderator: '減速材の係数' };
/** 表の、見出しと行 */
function table(): { readonly head: string[]; readonly rows: Record<string, string[]> } {
  const found = within(values()).getByRole('table');
  const cells = (row: Element): string[] => [...row.children].map(({ textContent }) => textContent);
  const [head, ...rows] = [...found.querySelectorAll('tr')].map(cells) as [string[], ...string[][]];
  return { head: head.slice(1), rows: Object.fromEntries(rows.map(([name, ...rest]) => [name, rest])) };
}
function begin(sample: SampleId, length = '1 分'): void {
  setCalm(true); // 途中を見せずに、すぐ着かせる
  show();
  choose(sample);
  press(length);
}
const go = (...names: readonly string[]): void => {
  for (const name of names) {
    press(name);
    settle();
  }
};
const step = (count: number): void => go(...Array.from({ length: count }, () => 'Step ▶'));
/** 係数を書き、組み替える */
function rebuild(changed: { readonly doppler?: string; readonly moderator?: string; readonly decay?: boolean }): void {
  press('組み替え');
  for (const key of ['doppler', 'moderator'] as const) if (changed[key] !== undefined) write(HEADS[key], changed[key]);
  if (changed.decay !== undefined && checkbox('崩壊熱を出す').checked !== changed.decay) fireEvent.click(checkbox('崩壊熱を出す'));
  go(APPLY);
}

/** じかに計算した状態 */
function stateOf(sample: SampleId, settings: Partial<Settings>, ...lengths: readonly SectionLength[]): { readonly plant: Plant; readonly state: State } {
  const plant = plantOf(sample, { ...STANDARD.pwr, ...settings });
  const session = createSession(plant);
  for (const length of lengths) session.step(length);
  return { plant, state: session.current.state };
}
/** 表に書くはずの数。書き方の部品を使わずに求める */
function expected({ plant, state }: ReturnType<typeof stateOf>): Record<string, readonly [value: number, digits: number, isSigned?: true]> {
  const { power, electric, reactivity: rho, fuel, water, pressure, boilingMargin, flow } = inspect(plant, state);
  return {
    '熱出力（%）': [power / 30e6, 1],
    '発電（MWe）': [electric / 1e6, 0],
    '反応度: 制御棒（pcm）': [rho.rods * 1e5, 1, true],
    '反応度: ドップラー（pcm）': [rho.doppler * 1e5, 1, true],
    '反応度: 減速材（pcm）': [rho.moderator * 1e5, 1, true],
    '燃料の平均の温度（℃）': [fuel - 273.15, 1],
    '1 次系の平均の温度（℃）': [water - 273.15, 1],
    '1 次系の圧力（MPa）': [pressure / 1e6, 2],
    '沸騰までの余裕（℃）': [boilingMargin, 1],
    '1 次系の流量（%）': [flow * 100, 1],
  };
}
/** 「−1,234.5」を数にする */
const numberIn = (written: string): number => Number(written.replace('±', '').replace('−', '-').replaceAll(',', ''));
function verify(before: ReturnType<typeof stateOf>, after: ReturnType<typeof stateOf>): void {
  const { rows } = table();
  const [from, to] = [expected(before), expected(after)];
  for (const [name, [value, digits, isSigned]] of Object.entries(from)) {
    const written = rows[name]!;
    expect(written, name).toHaveLength(3);
    const [a, b, change] = written.map(numberIn) as [number, number, number];
    expect(Math.abs(a - value), name).toBeLessThanOrEqual(0.5000001 * 10 ** -digits);
    expect(Math.abs(b - to[name]![0]), name).toBeLessThanOrEqual(0.5000001 * 10 ** -digits);
    expect(change.toFixed(digits), name).toBe((b - a).toFixed(digits).replace(/^-(0(?:\.0+)?)$/, '$1'));
    for (const each of written) expect(each.split('.')[1]?.length ?? 0, name).toBe(digits);
    expect(written[2], name).toMatch(/^[+−±]/);
    if (isSigned) for (const each of written) expect(each, name).toMatch(/^[+−±]/);
  }
}

describe('組み替え（UI-10）', () => {
  it('欄の名前、いまの値、単位、範囲、やり直すことの説明', () => {
    begin('rod-out-1');
    press('組み替え');
    expect([field(HEADS.doppler).value, field(HEADS.moderator).value, checkbox('崩壊熱を出す').checked]).toEqual(['−2.5', '−20', true]);
    expect([note(HEADS.doppler), note(HEADS.moderator)]).toEqual(['−5〜0', '−40〜0']);
    expect(values().textContent).toContain('押すまでは、何も変わりません。やり直すと、操作で変えた値は、始めの値に戻ります。自動スクラムは、いまの入り切りを引き継ぎます。');
    expect(values().textContent.match(/pcm\/K/g)).toHaveLength(2);
    expect(isOff(APPLY)).toBe(true);
  });

  it('書いても、押すまでは何も変わらない。押すと、始めからやり直す', () => {
    begin('rod-out-1');
    step(3);
    const [before, power] = [history(), meter('熱出力')];
    press('組み替え');
    write(HEADS.doppler, '0');
    write(HEADS.moderator, '-10.5');
    fireEvent.click(checkbox('崩壊熱を出す'));
    expect([history(), meter('熱出力'), changes()]).toEqual([before, power, ['制御棒 17%（標準 20%） 戻す']]);
    press(APPLY);
    expect(history()).toBe('0 秒、0 / 0');
    expect(changes()).toEqual(['ドップラーの係数 0 pcm/K（標準 −2.5 pcm/K） 戻して始めから', '減速材の係数 −10.5 pcm/K（標準 −20 pcm/K） 戻して始めから', '崩壊熱 無し（標準 有り） 戻して始めから']);
    // 欄には、当てはめた値が残る。もう変わっていないので、押せない
    expect([field(HEADS.doppler).value, field(HEADS.moderator).value, checkbox('崩壊熱を出す').checked, isOff(APPLY)]).toEqual(['0', '−10.5', false, true]);
    expect(meter('熱出力')[1]).toBe('100.0%、核分裂 100.0%、崩壊熱 0 MWt');
    // 予定の操作は、同じ時刻に入る。値は、じかに計算したものと同じ
    step(1);
    expect(history()).toBe('10 秒、1 / 1');
    step(1);
    const { plant, state } = stateOf('rod-out-1', { doppler: 0, moderator: -10.5, decay: false }, 60, 60);
    expect(numberIn(meter('熱出力')[0].replace(' MWt', ''))).toBe(Math.round(inspect(plant, state).power / 1e6));
  });

  it('範囲の外と、数でないものは、わけを出して、押せない', () => {
    begin('steady-1');
    press('組み替え');
    for (const wrong of ['', '1', '-5.1', 'abc', '-2,5']) {
      write(HEADS.doppler, wrong);
      expect([field(HEADS.doppler).getAttribute('aria-invalid'), note(HEADS.doppler), isOff(APPLY)]).toEqual(['true', '−5 から 0 までの数にしてください', true]);
    }
    // ほかの欄が正しくても、押せない。Enter でも送らない
    write(HEADS.moderator, '-10');
    expect(isOff(APPLY)).toBe(true);
    fireEvent.submit(field(HEADS.doppler).form!);
    expect(changes()).toEqual([]);
    write(HEADS.doppler, 'ー２．５');
    expect([field(HEADS.doppler).getAttribute('aria-invalid'), isOff(APPLY)]).toEqual(['false', false]);
    // Enter は、押すのと同じ
    expect(button(APPLY).getAttribute('type')).toBe('submit');
    expect(field(HEADS.doppler).maxLength).toBe(12);
    fireEvent.submit(field(HEADS.doppler).form!);
    expect(changes()).toEqual(['減速材の係数 −10 pcm/K（標準 −20 pcm/K） 戻して始めから']);
  });

  it('書きかけは、欄や言語を替えても、Run の間も残る。実験を選び直すと消える', () => {
    begin('steady-1');
    press('組み替え');
    write(HEADS.doppler, '-1.');
    fireEvent.click(checkbox('崩壊熱を出す'));
    press('値');
    press('▶ Run');
    pass(30);
    press('English');
    press('Rebuild');
    expect([field('Doppler coefficient').value, checkbox('Produce decay heat').checked]).toEqual(['-1.', false]);
    press('⏸ Pause');
    press('日本語');
    expect(changes()).toEqual([]);
    choose('rod-out-1');
    expect([field(HEADS.doppler).value, checkbox('崩壊熱を出す').checked]).toEqual(['−2.5', true]);
  });

  it('自動スクラムの、いまの入り切りだけを引き継ぐ（P18）。Reset でも同じ', () => {
    begin('steady-1');
    slide(/^制御棒/, 25);
    settle();
    slide(/^負荷/, 90);
    settle();
    slide('ポンプの回転', 95);
    settle();
    fireEvent.click(checkbox('ポンプ'));
    fireEvent.click(checkbox('自動スクラム'));
    expect(changes()).toEqual(['制御棒 25%（標準 20%） 戻す', '負荷 90%（標準 100%） 戻す', 'ポンプ 切（標準 入） 戻す', 'ポンプの回転 95%（標準 100%） 戻す', '自動スクラム 切（標準 入） 戻す']);
    rebuild({ doppler: '0' });
    const now = ['ドップラーの係数 0 pcm/K（標準 −2.5 pcm/K） 戻して始めから', '自動スクラム 切（標準 入） 戻す'];
    expect(changes()).toEqual(now);
    expect([slider(/^制御棒/).value, slider(/^負荷/).value, checkbox('ポンプ').checked, slider('ポンプの回転').value, checkbox('自動スクラム').checked]).toEqual(['20', '100', true, '100', false]);
    // 入れ直すと、始めの値だけが違うと書く
    fireEvent.click(checkbox('自動スクラム'));
    expect(changes()).toEqual([now[0], '自動スクラムの始めの値 切（標準 入） 戻して始めから']);
    press('Reset');
    expect(changes()).toEqual(now);
    fireEvent.click(checkbox('自動スクラム'));
    press('自動スクラムの始めの値を戻して始めから');
    expect([changes(), history()]).toEqual([[now[0]], '0 秒、0 / 0']);
    press('Reset');
    expect(checkbox('自動スクラム').checked).toBe(true);
  });

  it('決まっていないつまみの値は、取り消す。Run は終える（5.5）', () => {
    begin('steady-1');
    press('組み替え');
    write(HEADS.doppler, '-1');
    press('▶ Run');
    pass(20);
    slide(/^負荷/, 80);
    press(APPLY);
    settle();
    expect([history(), slider(/^負荷/).value, button('▶ Run').textContent]).toEqual(['0 秒、0 / 0', '100', '▶ Run']);
    pass(60);
    expect(history()).toBe('0 秒、0 / 0');
  });

  it('速さ・1 区間の長さ・できごとで止めるか・見え方は、組み替えても替わらない', () => {
    begin('steady-1', '10 分');
    press('100');
    fireEvent.click(checkbox('できごとで止める'));
    press('反応度');
    rebuild({ moderator: '0' });
    expect(['10 分', '100', '反応度', '組み替え'].map((name) => button(name).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'true']);
    expect(checkbox('できごとで止める').checked).toBe(false);
  });

  it('長い計算の間は、組み替えも、戻すことも、「前」を選ぶこともできない（5.5）', () => {
    begin('steady-1');
    slide(/^負荷/, 95);
    settle();
    press('組み替え');
    write(HEADS.doppler, '-1');
    setCost(5);
    press('次のできごとまで');
    pass(40);
    expect(button('■ 止める')).toBeDefined();
    expect([isOff(APPLY), isOff('負荷を戻す')]).toEqual([true, true]);
    fireEvent.click(button('負荷を戻す'));
    fireEvent.submit(field(HEADS.doppler).form!);
    expect(changes()).toEqual(['負荷 95%（標準 100%） 戻す']);
    press('前と後');
    expect(isOff(PICK)).toBe(true);
    setCost(0);
    press('■ 止める');
    expect([isOff(PICK), isOff('負荷を戻す')]).toEqual([false, false]);
  });
  it('計算が長くなる前に押せば、計算が終わってから組み替える。その後に押したことは、新しい原子炉に入れない（P24・1E-04）', () => {
    begin('steady-1', '10 分');
    press('組み替え');
    write(HEADS.doppler, '-1');
    setCost(20);
    press('Step ▶');
    frame();
    expect([isOff(APPLY), isBooked()]).toEqual([false, true]);
    press(APPLY);
    fireEvent.click(checkbox('ポンプ'));
    press('Step ▶');
    expect([changes(), history()]).toEqual([[], '0 秒、0 / 0']);
    setCost(0);
    settle();
    expect([changes(), history(), checkbox('ポンプ').checked]).toEqual([['ドップラーの係数 −1 pcm/K（標準 −2.5 pcm/K） 戻して始めから'], '0 秒、0 / 0', true]);
    // 組み替える前は、計算し終えた 10 分まで動いている
    step(1);
    press('前と後');
    settle();
    expect(table().head).toEqual(['前 10 分 0 秒', '後 10 分 0 秒', '差']);
    // 後に押したことは、組み替える前の原子炉にも入れない。入れると、「途中で操作を変えた」と書く
    expect([...values().querySelectorAll('p')].map(({ textContent }) => textContent)).toEqual([]);
  });
  it('押せないときは、わけを、重ねると出る説明に付ける（1E-07）', () => {
    begin('steady-1');
    press('組み替え');
    const why = (name: string): readonly unknown[] => [isOff(name), button(name).title];
    const locked = '計算の途中です。終わるまで待つか、「止める」を押してください。';
    const [same, outside] = ['いまの原子炉と同じ値です。どれかを変えると、押せます。', '数でないか、範囲の外の値があります。'];
    expect(why(APPLY)).toEqual([true, same]);
    write(HEADS.moderator, 'x');
    expect(why(APPLY)).toEqual([true, outside]);
    write(HEADS.moderator, '-10');
    expect(why(APPLY)).toEqual([false, '']);
    slide(/^負荷/, 95);
    settle();
    setCost(20);
    press('次のできごとまで');
    pass(20);
    for (const name of [APPLY, '負荷を戻す']) expect(why(name)).toEqual([true, locked]);
    press('前と後');
    expect(why(PICK)).toEqual([true, locked]);
    press('■ 止める');
    expect(why('負荷を戻す')).toEqual([false, '']);
  });
});

describe('標準と違う値（UI-10）', () => {
  it('無ければ「なし」と書く', () => {
    begin('steady-1');
    expect(region('標準と違う値').textContent).toBe('標準と違う値: なし');
    press('English');
    expect(region('Changed values').textContent).toBe('Changed values: none');
  });

  it('予定の操作で変わったものも出す。戻すと、1 件の操作になる', () => {
    begin('rod-out-1');
    step(1);
    expect(changes()).toEqual([]);
    step(1);
    expect(changes()).toEqual(['制御棒 17%（標準 20%） 戻す']);
    press('制御棒を戻す');
    expect([changes(), history(), slider(/^制御棒/).value]).toEqual([[], '1 分 0 秒、3 / 3', '20']);
    expect(document.activeElement).toBe(region('標準と違う値'));
    press('履歴');
    expect(values().textContent).toContain('操作: 制御棒 17% → 20%');
  });

  it('組み替えた値は 1 つずつ戻せて、ほかの組み替えと書きかけは残る', () => {
    begin('rod-out-1');
    rebuild({ doppler: '-1', moderator: '0', decay: false });
    write(HEADS.doppler, '-3');
    write(HEADS.moderator, '-4');
    step(2);
    press('減速材の係数を戻して始めから');
    expect([changes(), history()]).toEqual([['ドップラーの係数 −1 pcm/K（標準 −2.5 pcm/K） 戻して始めから', '崩壊熱 無し（標準 有り） 戻して始めから'], '0 秒、0 / 0']);
    expect([field(HEADS.doppler).value, field(HEADS.moderator).value]).toEqual(['-3', '−20']);
    press('崩壊熱を戻して始めから');
    press('ドップラーの係数を戻して始めから');
    expect([changes(), field(HEADS.doppler).value, checkbox('崩壊熱を出す').checked]).toEqual([[], '−2.5', true]);
    expect(document.activeElement).toBe(region('標準と違う値'));
  });

  it('スクラムの後の制御棒は、わけを添えて、戻せない。負荷は戻せる', () => {
    begin('rod-out-1');
    step(2);
    slide(/^負荷/, 90);
    settle();
    press('スクラム');
    settle();
    expect([isOff('制御棒を戻す'), button('制御棒を戻す').title, isOff('負荷を戻す'), button('負荷を戻す').title]).toEqual([true, 'スクラムした後は、動かせません。Step Back で戻るか、Reset でやり直してください。', false, '']);
    const before = history();
    fireEvent.click(button('制御棒を戻す'));
    expect(history()).toBe(before);
    press('負荷を戻す');
    expect(changes()).toEqual(['制御棒 17%（標準 20%） 戻す']);
  });
});

describe('操作の前と、いま（UI-11）', () => {
  const kind = (): string => values().querySelector('p')!.textContent;
  it('予定の操作の直前の記録と、いまの記録を、時刻を添えて並べる', () => {
    begin('rod-out-1');
    press('前と後');
    expect([kind(), table().head]).toEqual(['「前」は、始まりの記録です。', ['前 0 秒', 'いま 0 秒', '差']]);
    step(1);
    expect([kind(), table().head]).toEqual(['「前」は、予定の操作が入る直前の記録です。', ['前 10 秒', 'いま 10 秒', '差']]);
    step(2);
    expect(table().head).toEqual(['前 10 秒', 'いま 2 分 0 秒', '差']);
    expect(Object.keys(table().rows)).toEqual(Object.keys(expected(stateOf('rod-out-1', {}))));
    verify(stateOf('rod-out-1', {}, 60), stateOf('rod-out-1', {}, 60, 60, 60));
    expect(table().rows['1 次系の平均の温度（℃）']).toEqual(['308.0', '311.2', '+3.2']);
    go('◀ Step Back');
    expect(table().head[1]).toBe('いま 1 分 0 秒');
    verify(stateOf('rod-out-1', {}, 60), stateOf('rod-out-1', {}, 60, 60));
  });

  it('「この記録を『前』にする」で選ぶ。実験を選び直すと、元の決め方に戻る', () => {
    begin('pump-stop-1');
    press('前と後');
    step(2);
    press(PICK);
    expect([kind(), table().head[0]]).toEqual(['「前」は、選んだ記録です。', '前 11.13 秒']);
    step(1);
    verify(stateOf('pump-stop-1', {}, 60, 60), stateOf('pump-stop-1', {}, 60, 60, 60));
    choose('steady-1');
    expect(kind()).toBe('「前」は、始まりの記録です。');
  });

  it('Run の間は、1 秒に 1 回だけ書き換える。止めれば、いまの記録になる', () => {
    begin('steady-1');
    press('前と後');
    press('▶ Run');
    const seen = new Set<string>();
    for (let count = 0; count < 200; count += 1) {
      frame();
      seen.add(table().head[1]!);
    }
    expect([...seen]).toEqual(['いま 0 秒', 'いま 11 秒', 'いま 21 秒', 'いま 31 秒']);
    press('⏸ Pause');
    expect(table().head[1]).toBe(`いま ${history().split('、')[0]}`);
  });

  it('欄を閉じている間に戻ってから Run しても、前に見た表は出ない', () => {
    begin('steady-1');
    step(3);
    press('前と後');
    expect(table().head[1]).toBe('いま 3 分 0 秒');
    press('値');
    go('◀ Step Back', '◀ Step Back');
    press('▶ Run');
    frame();
    press('前と後');
    // 残っている記録があるので、初めの 1 件は、すぐ次の記録になる
    expect([history(), table().head[1]]).toEqual(['2 分 0 秒、2 / 3', 'いま 2 分 0 秒']);
  });
});

describe('組み替えの前と後（UI-11）', () => {
  const notes = (): string[] => [...values().querySelectorAll('p')].map(({ textContent }) => textContent);
  it('組み替えると、この比べ方になる。動かしていない原子炉は、相手にしない', () => {
    begin('rod-out-1');
    press('前と後');
    expect(button('操作の前と、いま').getAttribute('aria-pressed')).toBe('true');
    rebuild({ doppler: '-1' });
    press('前と後');
    expect(button('組み替えの前と後').getAttribute('aria-pressed')).toBe('true');
    expect(notes()).toEqual(['組み替えると、組み替える前の原子炉と、同じ時刻の値を並べます。組み替える前に、比べたい時刻まで動かしてください。']);
    expect(screen.queryByRole('button', { name: PICK })).toBeNull();
    choose('rod-out-1');
    expect(button('操作の前と、いま').getAttribute('aria-pressed')).toBe('true');
    press('組み替えの前と後');
    expect(notes()).toHaveLength(1);
  });

  it('同じ時刻の値と、変えた値、最大、スクラム、範囲の端を並べる', () => {
    begin('rod-out-1');
    step(3);
    rebuild({ doppler: '0', moderator: '0' });
    step(2);
    press('前と後');
    // 組み替える前は、途中の時刻まで計算し直す。できるまでは、途中だと書く（1E-03）
    expect(notes()).toEqual(['計算しています。']);
    settle();
    const after = stateOf('rod-out-1', { doppler: 0, moderator: 0 }, 60, 60);
    expect(after.state.scram?.reason).toBe('power');
    expect(after.state.tick).toBe(14.945 * 200); // 時刻は、100 分の 1 秒に丸めて書く
    const { head, rows } = table();
    expect(head).toEqual(['前 14.95 秒', '後 14.95 秒', '差']);
    expect(Object.keys(rows)).toEqual(['ドップラーの係数（pcm/K）', '減速材の係数（pcm/K）', '熱出力（%）', '熱出力の最大（%）', 'スクラム', '計算の範囲の端', ...Object.keys(expected(after)).slice(1)]);
    expect([rows['ドップラーの係数（pcm/K）'], rows['減速材の係数（pcm/K）'], rows['計算の範囲の端']]).toEqual([['−2.5', '0', ''], ['−20', '0', ''], ['届いていない', '届いていない', '']]);
    expect(rows['スクラム']).toEqual(['していない', `${(after.state.scram!.tick / 200).toFixed(2)} 秒（核分裂の出力が高すぎる）`, '']);
    // 前の 14.95 秒は、記録の途中の時刻
    const { plant } = after;
    const session = createSession(plantOf('rod-out-1'));
    session.step(60);
    while (session.current.state.tick < after.state.tick - 20) session.step(0.1);
    let highest = 0;
    let state = session.current.state;
    session.startStep(0.1, { onTick: ({ tick, power }) => void (tick <= after.state.tick && (highest = Math.max(highest, power))), onState: (now) => void (now.tick === after.state.tick && ({ state } = { state: now })) }).next();
    expect(state.tick).toBe(after.state.tick);
    verify({ plant: session.plant, state }, after);
    expect(rows['熱出力の最大（%）']!.map(numberIn)).toEqual([Math.round(highest / 3e6) / 10, Math.round(inspect(plant, after.state).power / 3e6) / 10, expect.any(Number)]);
    expect(notes()).toEqual([]);
  });

  it('組み替える前を短くしか動かしていないとき、手で操作したとき、崩壊熱と自動スクラムを変えたとき', () => {
    begin('steady-1');
    step(1);
    fireEvent.click(checkbox('自動スクラム'));
    rebuild({ decay: false });
    step(3);
    press('前と後');
    expect(notes()).toEqual(['組み替える前は、1 分 0 秒までしか動かしていないので、その時刻で比べています。', '途中で操作を変えたので、条件が違います。']);
    expect([table().head[0], table().rows['崩壊熱'], table().rows['自動スクラムの始めの値']]).toEqual(['前 1 分 0 秒', ['有り', '無し', ''], ['入', '切', '']]);
    expect(table().rows['熱出力の最大（%）']).toEqual(['100.0', '100.0', '±0.0']);
  });

  it('続けて組み替えて元に戻しても、動かした原子炉が「前」に残る。変えた値が無ければ、そう書く', () => {
    begin('steady-1');
    step(2);
    rebuild({ doppler: '-1' });
    rebuild({ moderator: '0' });
    press('ドップラーの係数を戻して始めから');
    step(1);
    press('前と後');
    expect(Object.keys(table().rows)[0]).toBe('減速材の係数（pcm/K）');
    go('◀ Step Back');
    press('減速材の係数を戻して始めから');
    // 今度は、動かした原子炉（減速材 0）が「前」になる
    expect(table().rows['減速材の係数（pcm/K）']).toEqual(['0', '−20', '']);
    rebuild({ moderator: '0' });
    press('前と後');
    expect(table().rows['変えた値']).toEqual(['なし', 'なし', '']);
  });

  it('範囲の端に届いたら、わけを書く', () => {
    begin('steady-1');
    fireEvent.click(checkbox('自動スクラム'));
    rebuild({ doppler: '0', moderator: '0' });
    slide(/^制御棒/, 0);
    settle();
    press('履歴');
    // 逃がし弁が開いた後に、範囲の端に届く
    for (let count = 0; count < 5 && !values().textContent.includes('計算の範囲の端'); count += 1) go('次のできごとまで');
    const [, ended] = /計算の範囲の端: ([^（]+)$/.exec(values().textContent)!;
    expect(ended).toBe('1 次系の圧力が、上限に届いた');
    rebuild({ doppler: '-2.5' });
    go('次のできごとまで', '前と後');
    const { rows } = table();
    expect(rows['計算の範囲の端']).toEqual([ended, '届いていない', '']);
    expect(notes()).toHaveLength(2);
  });

  it('英語でも、同じ数を並べ、日本語が残らない', () => {
    begin('rod-out-1');
    step(3);
    rebuild({ doppler: '0', moderator: '0', decay: false });
    step(2);
    go('前と後');
    const digits = (): (readonly string[])[] => Object.values(table().rows).map((row) => row.map((each) => each.replace(/[^\d.,+−±]/g, '')));
    const ja = digits();
    press('English');
    const rows = [...within(region('Details')).getByRole('table').querySelectorAll('tbody tr')].map((row) => [...row.children].slice(1).map(({ textContent }) => textContent.replace(/[^\d.,+−±]/g, '')));
    expect(rows).toEqual(ja);
    expect(document.body.textContent.replace('日本語', '')).not.toMatch(/[ぁ-んァ-ヶ一-龠。、]/);
  });
});

describe('記録が残っていないとき（P22、1RA-06）', () => {
  /** 上限を小さくした原子炉を、画面を使わずに動かす。残す記録が 20,000 件では、テストで捨てさせるのに時間がかかるため */
  function moved(options: SessionOptions, ...lengths: readonly SectionLength[]): Player {
    const player = createPlayer(plantOf('rod-out-1'), options);
    player.setAnimated(false);
    for (const length of lengths) {
      player.setLength(length);
      player.step();
      while (player.isBusy) player.advance(1, () => true);
    }
    return player;
  }
  const paint = (player: Player, earlier: Player | null, language: 'ja' | 'en' = 'ja'): HTMLElement => {
    const panel = <ComparePanel player={player} comparer={createComparer(player, earlier)} act={(change) => change(player)} comparison={earlier === null ? 'operation' : 'rebuild'} compare={() => {}} text={TEXTS[language]} />;
    return render(panel).container;
  };
  const headsOf = (panel: HTMLElement): string[] => [...panel.querySelectorAll('tbody th')].map(({ textContent }) => textContent);

  it('一部だけ重なるときは、熱出力の最大に、いつからかを書く', () => {
    const [earlier, player] = [moved({ limit: 2 }, 1, 1, 1, 1), moved({}, 1, 1, 1, 1)];
    expect(headsOf(paint(player, earlier))).toContain('熱出力の最大（%、3 秒から）');
    expect(headsOf(paint(player, moved({}, 1, 1, 1, 1)))).toContain('熱出力の最大（%）');
  });
  it('重ならなければ、わけと、履歴の上限を書き、表を出さない', () => {
    const [earlier, player] = [moved({ limit: 2 }, 1, 1, 1, 1), moved({}, 1)];
    const panel = paint(player, earlier);
    expect([panel.querySelector('table'), panel.querySelector('p')!.textContent]).toEqual([null, '3 秒より前の記録が残っていないので、比べられません。履歴に残るのは、新しい 20,000 件までです。']);
    expect(paint(player, earlier, 'en').querySelector('p')!.textContent).toMatch(/^[ -~]*3 s[ -~]*20,000[ -~]*$/);
  });
  it('予定の操作より後から始まる履歴には「前」が無いと書き、選べば出る', () => {
    const state = moved({}, 60, 1, 1).record.state;
    const player = moved({ opening: { state, before: null } });
    const panel = paint(player, null);
    expect([panel.querySelector('table'), panel.querySelector('p')!.textContent]).toEqual([null, 'この履歴には、操作の前の記録がありません。「この記録を『前』にする」を押すと、いまの記録を「前」にして、その後と比べられます。']);
    fireEvent.click(within(panel).getByRole('button', { name: PICK }));
    expect(paint(player, null).querySelector('p')!.textContent).toBe('「前」は、選んだ記録です。');
  });
});
