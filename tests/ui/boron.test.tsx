import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { button, checkbox, choose, history, isOff, pass, press, region, settle, show, slide } from './page';
import { frame, isBooked, setCalm, setCost } from './setup';

// ホウ素の目標の数の欄（UI-16、設計書 6.8）。待ち時間と、計算の間に打った数は、tests/boron.test.ts でも試す。

const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'ホウ素の目標の濃度（ppm）' });
const LESS = 'ホウ素の目標を 10 ppm 下げる';
const MORE = 'ホウ素の目標を 10 ppm 上げる';
const WRONG = '1〜2,000 の整数を書いてください';
const type = (written: string): void => void fireEvent.change(field(), { target: { value: written } });
const key = (name: string, options: KeyboardEventInit = {}): void => void fireEvent.keyDown(field(), { key: name, ...options });
/** 欄の文字、誤りの印、範囲の知らせが出ているか */
const seen = (): readonly unknown[] => [field().value, field().getAttribute('aria-invalid'), region('操作').textContent.includes(WRONG)];
/** 実験を選び、止まったところから始める。操作は、履歴の件数で数える */
const start = (sample: Parameters<typeof choose>[0] = 'xenon-day-1'): void => {
  setCalm(true);
  show();
  choose(sample);
};

describe('ホウ素の欄（UI-16）', () => {
  it('計算する実験だけに出す。いまの濃度と目標を、並べて書く', () => {
    start('steady-1');
    expect([screen.queryByRole('textbox'), screen.queryByRole('group', { name: 'ホウ素' })]).toEqual([null, null]);
    choose('boron-dilute-1');
    const group = screen.getByRole('group', { name: 'ホウ素' });
    expect([group.textContent, field().value]).toEqual(['ホウ素 800.0 →−10+10ppm', '800']);
    press('1 分');
    press('Step ▶'); // 10 秒の、予定の操作の前で止まる
    settle();
    press('Step ▶');
    settle();
    press('Step ▶');
    settle();
    expect(field().value).toBe('790');
    expect(group.textContent).toMatch(/^ホウ素 79\d\.\d →/);
  });

  it('打って Enter を押すと、1 件の操作になる。続けて欄を離れても、増えない', () => {
    start();
    for (const written of ['7', '79', '790']) type(written);
    expect([history(), ...seen()]).toEqual(['0 秒、0 / 0', '790', 'false', false]);
    key('Enter');
    expect([history(), ...seen()]).toEqual(['0 秒、1 / 1', '790', 'false', false]);
    fireEvent.blur(field());
    settle();
    expect(history()).toBe('0 秒、1 / 1');
    expect(region('標準と違う値').textContent).toContain('ホウ素 790 ppm');
    // 1 つずつ戻せる
    press('ホウ素を戻す');
    expect([field().value, history()]).toEqual(['800', '0 秒、2 / 2']);
  });

  it('欄を離れると、0.3 秒後に決まる', () => {
    start();
    type('790');
    fireEvent.blur(field());
    pass(15); // 0.24 秒
    expect([history(), field().value]).toEqual(['0 秒、0 / 0', '790']);
    settle();
    expect([history(), field().value]).toEqual(['0 秒、1 / 1', '790']);
  });

  it('全角の数字は、半角に直して読む。変換を決める Enter と、変換をやめる Esc は数えない', () => {
    start();
    type('７９０');
    key('Enter', { isComposing: true });
    key('Escape', { isComposing: true });
    expect([history(), field().value]).toEqual(['0 秒、0 / 0', '７９０']);
    key('Enter');
    expect([history(), field().value]).toEqual(['0 秒、1 / 1', '790']);
  });

  it.each(['', '0', '2001', '790.5', '-5', '+5', '1e3', '1,500', '七百'])('「%s」は受け付けず、範囲を添える。Enter では何もせず、離れると、いまの目標に戻る', (written) => {
    start();
    type('790');
    type(written); // 先に打った「790」も、取り消す
    expect(seen()).toEqual([written, 'true', true]);
    expect(document.getElementById(field().getAttribute('aria-describedby')!)?.textContent).toBe(WRONG);
    key('Enter');
    expect([history(), ...seen()]).toEqual(['0 秒、0 / 0', written, 'true', true]);
    fireEvent.blur(field());
    settle();
    expect([history(), ...seen()]).toEqual(['0 秒、0 / 0', '800', 'false', false]);
  });

  it('範囲の端の 1 と 2,000 は、受け付ける。±10 は、範囲の端で止まる', () => {
    start('xenon-pit-1');
    expect(field().value).toBe('10');
    press(LESS);
    expect(field().value).toBe('1');
    settle();
    type('2000');
    key('Enter');
    press(MORE);
    settle();
    expect([field().value, history()]).toEqual(['2000', '0 秒、2 / 2']);
    press(LESS);
    press(LESS);
    press(MORE);
    expect(field().value).toBe('1990');
    settle();
    expect(history()).toBe('0 秒、3 / 3'); // 続けて押した分は、1 件にまとまる
  });

  it('打っている途中の数に、±10 を足し引きする。読めない数なら、いまの目標から', () => {
    start();
    type('750');
    press(LESS);
    expect(field().value).toBe('740');
    settle();
    type('');
    press(MORE);
    settle();
    expect([field().value, history()]).toEqual(['750', '0 秒、2 / 2']);
  });

  it('Esc で取り消す。続けて欄を離れても、決まらない', () => {
    start();
    for (const written of ['790', '']) {
      type(written);
      key('Escape');
      expect(seen()).toEqual(['800', 'false', false]);
      fireEvent.blur(field());
      settle();
    }
    expect(history()).toBe('0 秒、0 / 0');
  });

  it('打っている途中に Step を押せば、先に決まってから進む。Reset と、実験の切り替えと、組み替えなら、取り消す', () => {
    start();
    type('790');
    press('Step ▶');
    settle();
    expect([history(), field().value]).toEqual(['1 秒、2 / 2', '790']);
    type('780');
    press('Reset');
    settle();
    expect([history(), field().value]).toEqual(['0 秒、0 / 0', '800']);
    for (const written of ['780', '']) {
      type(written);
      choose('boron-dilute-1');
      settle();
      expect([history(), ...seen()]).toEqual(['0 秒、0 / 0', '800', 'false', false]);
    }
    type('780');
    press('組み替え');
    fireEvent.change(screen.getByRole('textbox', { name: 'ドップラーの係数' }), { target: { value: '-3' } });
    press('この値で、始めからやり直す');
    settle();
    expect([history(), field().value]).toEqual(['0 秒、0 / 0', '800']);
  });

  it('記録の目標が、ほかのことで変わったら、読めない数の代わりに、新しい目標を出す。読める数は、そのまま', () => {
    start('boron-dilute-1');
    press('▶ Run');
    type('');
    expect(seen()).toEqual(['', 'true', true]);
    for (let count = 0; field().value === '' && count < 2000; count += 1) frame();
    expect(seen()).toEqual(['790', 'false', false]); // 10 秒の、予定の操作
    choose('boron-dilute-1');
    press('▶ Run');
    type('700');
    for (let count = 0; !history().startsWith('12 秒') && count < 2000; count += 1) frame();
    expect(seen()).toEqual(['700', 'false', false]);
    key('Enter');
    expect(field().value).toBe('700');
  });

  it('スクラムの後も使える', () => {
    start('xenon-pit-1');
    press('スクラム');
    settle();
    press(MORE);
    settle();
    expect([field().value, history(), field().disabled]).toEqual(['20', '0 秒、2 / 2', false]);
    expect(checkbox('自動スクラム').checked).toBe(true);
  });

  it('計算が長くなると、欄もボタンも押せず、打っている途中の数は、いまの目標に戻る（2RB-05）', () => {
    start();
    press('10 分');
    setCost(6); // 計算が追いつかない機械
    press('Step ▶');
    type('79');
    expect(field().value).toBe('79');
    for (let count = 0; !field().disabled && count < 100; count += 1) frame();
    expect([field().disabled, field().value, isOff(LESS), isOff(MORE)]).toEqual([true, '800', true, true]);
    expect(button(LESS).title).toContain('計算の途中です');
    setCost(0);
    settle();
    expect([field().disabled, field().value, history().endsWith('1 / 1'), isBooked()]).toEqual([false, '800', true, false]);
  });

  it('つまみと重ねても、どちらも決まる', () => {
    start();
    slide(/^負荷/, 90);
    press(LESS);
    settle();
    expect([field().value, history()]).toEqual(['790', '0 秒、2 / 2']);
  });
});
