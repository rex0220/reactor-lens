import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { inspect, type Readings, readStartup } from '../../src/engine/pwr-only';
import type { SampleId } from '../../src/samples';
import { plantOf } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import { widthOf } from '../../src/ui/panels/chart';
import type { Player } from '../pwr';
import { go, play, swap, written } from '../share-tools';
import { button, choose, figure as plantFigure, history as records, meter, press, region, settle, show, slider } from './page';
import { setCalm } from './setup';
import { across, bars, mount, number, plantFor, pointsOf, readerOf, textsIn, values, wave } from './stage';

// 起動の 2 つの実験の画面（UI-24〜26・28。設計書 8.8）。画面の数と形を、再生の状態から、ここで別に求めた値と比べる

const { ja, en } = TEXTS;
const [APPROACH, CRITICAL] = ['startup-approach-1', 'startup-critical-1'] as const;
const now = ({ plant, shown }: Player): Readings => inspect(plant, shown.state);
const next = (times = 1): void => {
  for (let i = 0; i < times; i += 1) {
    press('次のできごとまで');
    settle();
  }
};
const step = (length: string): void => {
  press(length);
  press('Step ▶');
  settle();
};
const open = (sample: SampleId): void => {
  setCalm(true);
  show();
  choose(sample);
};
/** 共有 URL から開く */
const openShared = (sample: SampleId, player: Player): void => {
  history.replaceState(null, '', `#${written(sample, player)}`);
  setCalm(true);
  show();
};
/** 見える字だけ。読み上げの字を除く */
function visible(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const each of copy.querySelectorAll('.sr-only')) each.remove();
  return copy.textContent;
}
/** 計測の値と、見える添え書き */
const seen = (name: string): readonly [string, string] => {
  const value = within(region('計測')).getByText(name, { selector: 'dt' }).nextElementSibling!;
  return [value.textContent, visible(value.nextElementSibling!)];
};
const isPressed = (label: string): string[] => within(screen.getByRole('group', { name: label })).getAllByRole('button').filter((each) => each.getAttribute('aria-pressed') === 'true').map(({ textContent }) => textContent);
const choices = (label: string): string[] => within(screen.getByRole('group', { name: label })).getAllByRole('button').map(({ textContent }) => textContent);

describe('実験を選ぶ欄と、操作の欄（UI-24・STP-17）', () => {
  it('キセノンとホウ素の 3 つの後に、2 つある。負荷のつまみは 10% まで。ほかの実験に戻すと、110% まで', () => {
    open(APPROACH);
    const [pwr] = document.querySelectorAll('optgroup');
    expect([...pwr!.querySelectorAll('option')].slice(6, 9).map(({ textContent }) => textContent)).toEqual(['ホウ素を薄める', '臨界に近づける', '臨界を越える']);
    const load = (): unknown[] => [slider('負荷').min, slider('負荷').max, slider('負荷').step, slider('負荷').getAttribute('aria-valuetext')];
    expect([load(), slider('制御棒').getAttribute('aria-valuetext')]).toEqual([['0', '10', '1', '0%'], '100%']);
    choose('steady-1');
    expect(load()).toEqual(['0', '110', '1', '100%']);
  });

  it('「次のできごとまで」と「できごとで止める」の説明に、臨界を足す。臨界に届くと、本当に止まる（STP-18）', () => {
    open(CRITICAL);
    expect([button('次のできごとまで').title, document.querySelector('.controls')!.innerHTML.includes(ja.startup.notes.stopsAtEvents)]).toEqual([ja.startup.notes.nextEvent, true]);
    for (const note of Object.values(ja.startup.notes)) expect(note).toContain('臨界に届');
    next(2);
    expect(records()).toMatch(/^1 分 59\.0\d 秒、/);
    choose('steady-1');
    expect(button('次のできごとまで').title).toBe(ja.controls.nextEventNote);
  });
});

describe('6 つの計測（UI-26）', () => {
  it('臨界に近づける: 始め、棒が着いたとき、落ち着いたとき。発電・燃料・圧力は、いままでの字', () => {
    open(APPROACH);
    expect([...region('計測').querySelectorAll('dt')].map(({ textContent }) => textContent)).toEqual(['熱出力', '発電', '反応度', '燃料の平均の温度', '1 次系の圧力', '中性子の倍率']);
    expect(['熱出力', '反応度', '中性子の倍率'].map(seen)).toEqual([
      ['2.32 W', '7.7×10⁻⁸%、核分裂 7.7×10⁻⁸%、崩壊熱 0.157 W'],
      ['−2,581.4 pcm', 'ほぼ落ち着いた'],
      ['1.00 倍', '釣り合う量は 1.00 倍'],
    ]);
    expect(['発電', '燃料の平均の温度', '1 次系の圧力'].map(meter)).toEqual([['0 MWe', '定格の 0.0%'], ['292 ℃', '1 次系の平均 291.7 ℃'], ['15.50 MPa', '定格 15.50 MPa']]);
    next();
    step('1 分');
    // 動いている間は、いまの増え方で 10 倍になるまでの時間
    expect(seen('反応度')[1]).toMatch(/^いまの増え方で、10 倍まで \d+ 分 \d+ 秒$/);
    next(); // 2 回目の予定の操作の直前
    expect(['反応度', '中性子の倍率'].map((name) => seen(name)[1])).toEqual(['ほぼ落ち着いた', '釣り合う量は 1.90 倍']);
    expect(seen('中性子の倍率')[0]).toBe('1.90 倍');
  });

  it('臨界を越える: 越えたら釣り合う量は無い。熱が出たら、始めを 1 とする。スクラムの後は、時間を書かない', () => {
    open(CRITICAL);
    next(2);
    expect(['反応度', '中性子の倍率'].map((name) => seen(name)[1])).toEqual([expect.stringMatching(/^いまの増え方で、10 倍まで \d+ 秒$/), '釣り合う量は無い']);
    expect(values()['源と釣り合う量']).toBe('無い');
    step('1 分');
    step('1 分');
    expect(seen('反応度')[1]).toMatch(/^いまの増え方で、10 倍まで 2 分 \d+ 秒$/);
    for (let i = 0; i < 6; i += 1) step('10 分');
    expect(['熱出力', '中性子の倍率'].map(seen)).toEqual([[expect.stringMatching(/^6\d\.\d MWt$/), expect.stringMatching(/^2\.\d%、核分裂 2\.\d%、崩壊熱 \d\.\d\d MWt$/)], [expect.stringMatching(/^2,8\d0 万倍$/), '始めを 1 とする']]);
    expect(values()['源と釣り合う量']).toBe('熱が出ている間は、出さない');
    press('スクラム');
    step('1 秒');
    expect([seen('反応度')[1], values()['いまの増え方で、10 倍になるまで']]).toEqual(['\u00a0', 'スクラムの後は、出さない']);
  });

  // 付録 B.21 の 4E-01。画面の操作では、ここまで小さくならない。値を書き換えた共有 URL で出る
  it('とても小さい出力は、主な値でも、10 の何乗かを、読み上げの字に替える（UI-26・UI-22）', () => {
    const text = swap(written(APPROACH, go(play(APPROACH, { decay: false }), 1)), 'now', 1, '1e-15');
    history.replaceState(null, '', `#${text.slice(0, text.indexOf('&last='))}`);
    setCalm(true);
    show();
    const heat = (language: 'ja' | 'en'): Element => within(region(TEXTS[language].meters.title)).getByText(TEXTS[language].meters.power, { selector: 'dt' }).nextElementSibling!;
    const spokenIn = (element: Element): string => [...element.querySelectorAll('.sr-only')].map((each) => each.textContent).join();
    expect([visible(heat('ja')), spokenIn(heat('ja'))]).toEqual(['3.00×10⁻⁶ W', '3.00×10 のマイナス 6 乗 W']);
    press('English');
    expect([visible(heat('en')), spokenIn(heat('en'))]).toEqual(['3.00×10⁻⁶ W', '3.00×10 to the minus 6 W']);
  });

  it('臨界のすぐ手前では、釣り合う量を書かない。英語の値は、数だけにする', () => {
    const player = play(APPROACH);
    go(player, 600, 600, 600, 600, 600); // 予定の操作が、すべて入った後
    player.control({ rod: 0.426001 });
    go(player, 600);
    const reading = readStartup(player.plant as never, player.record.state as never)!;
    expect([reading.stage, reading.goal]).toEqual(['below', null]);
    openShared(APPROACH, player);
    expect(seen('中性子の倍率')).toEqual([expect.stringMatching(/ 倍$|万倍$/), '臨界のすぐ手前']);
    expect(values()['源と釣り合う量']).toBe('臨界のすぐ手前');
    press('English');
    const value = within(region(en.meters.title)).getByText('Neutron multiple', { selector: 'dt' }).nextElementSibling!;
    expect([value.textContent, visible(value.nextElementSibling!)]).toEqual([expect.stringMatching(/^[\d,.]+$/), 'just below critical']);
    expect(region(en.tabs.title).textContent).toContain(`${value.textContent} times`);
  });

  it('「10⁻⁸」を含む字には、読み上げの字を付ける。含まなければ、字をそのまま出す', () => {
    open(APPROACH);
    const note = within(region('計測')).getByText('熱出力', { selector: 'dt' }).nextElementSibling!.nextElementSibling!;
    expect([note.querySelector('[aria-hidden=true]')!.textContent, note.querySelector('.sr-only')!.textContent]).toEqual(['7.7×10⁻⁸%、核分裂 7.7×10⁻⁸%、崩壊熱 0.157 W', '7.7×10 のマイナス 8 乗%、核分裂 7.7×10 のマイナス 8 乗%、崩壊熱 0.157 W']);
    choose('steady-1');
    expect([...region('計測').querySelectorAll('span.sr-only'), ...region('詳しい値').querySelectorAll('span.sr-only')]).toHaveLength(0);
  });
});

describe('解説の欄（UI-05・UI-27）', () => {
  const lines = (): readonly (readonly [seen: string, read: string])[] =>
    [...region('解説').querySelectorAll('p')].filter((p) => p.closest('[role=status], [data-guide]') === null).map((p) => [visible(p), p.querySelector('.sr-only')?.textContent ?? p.textContent]);

  it('始まりは、予定の操作と、止まっていることと、案内。熱が出る前の「10⁻⁸」には、読み上げの字を付ける', () => {
    open(APPROACH);
    expect(lines().map(([seen]) => seen)[1]).toMatch(/^制御棒が全部入っていて、反応度は、臨界より 2,581\.4 pcm 低い値です。/);
    expect(lines().every(([seen, read]) => seen === read)).toBe(true);
    press('スクラム');
    step('1 秒');
    const [heat] = lines().filter(([seen]) => seen.includes('×10'));
    expect(heat).toMatchInlineSnapshot(`
      [
        "熱出力は 2.22 W（定格の 7.4×10⁻⁸%）です。内訳は、核分裂が 2.07 W、崩壊熱が 0.157 W です。",
        "熱出力は 2.22 W（定格の 7.4×10 のマイナス 8 乗%）です。内訳は、核分裂が 2.07 W、崩壊熱が 0.157 W です。",
      ]
    `);
  });
});

describe('起動の波形（UI-25）', () => {
  const lanes = (): Element[] => [...wave().querySelectorAll('[data-part=lane]')];
  /** 1 段の、目盛りの字 */
  const marks = (lane = 0): string[] => [...lanes()[lane]!.querySelectorAll('g > text')].map(({ textContent }) => textContent);
  const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  /** 目盛りの字を、10 の何乗かに戻す */
  const exponentOf = (label: string): number => Math.log10(label.startsWith('10⁻') ? Number(`1e-${Array.from(label.slice(3), (digit) => RAISED.indexOf(digit)).join('')}`) : Number(label.replaceAll(',', '')));
  /** 出力の段の、いちばん右の点を、値（%）に戻す */
  function last(): number {
    const lane = lanes()[0]!;
    const labels = [...lane.querySelectorAll('g > text')].map((label) => [number(label, 'y'), exponentOf(label.textContent)] as const);
    const shift = labels[0]![0] - pointsOf(lane.firstElementChild!.querySelector('path'))[0]![1]!;
    const [[lowY, low], [highY, high]] = [labels[0]!, labels.at(-1)!];
    const end = pointsOf(lane.querySelector('[data-line=level]')).at(-1)!;
    expect(end[0]).toBeCloseTo(across(wave().querySelector('[data-part=now]')), 0);
    return 10 ** (low + ((high - low) * (end[1]! + shift - lowY)) / (highY - lowY));
  }
  const big = (id: typeof APPROACH | typeof CRITICAL) => mount(plantFor(id), {}, { figure: 'wave' });

  it('組「起動」と 1 時間で始まる。縦の範囲は、見えている値に合わせ、下は 10⁻⁸%、2 桁より狭くしない', () => {
    const stage = big(APPROACH);
    expect([choices('波形に出す値'), isPressed('波形に出す値'), isPressed('横軸の長さ')]).toEqual([['起動', '出力と反応度', '温度と圧力'], ['起動'], ['1 時間']]);
    expect(lanes().map((lane) => [...lane.querySelectorAll('[data-line]')].map((line) => line.getAttribute('data-line')))).toEqual([['level'], ['reactivity']]);
    expect(marks()).toEqual(['10⁻⁸', '10⁻⁷', '10⁻⁶']);
    // 目盛りの字の欄は、スクラムの後の「−10,000」が入る幅
    expect(pointsOf(lanes()[0]!.querySelector('g > path'))[0]![0]).toBeCloseTo(widthOf('−10,000', number(wave(), 'font-size')) + 7, 6);
    for (let i = 0; i < 4; i += 1) stage.next();
    // 3 回抜いても 3.4×10⁻⁷% なので、範囲は替わらない
    expect(marks()).toEqual(['10⁻⁸', '10⁻⁷', '10⁻⁶']);
    expect(last() / (now(stage.player).neutron * 100)).toBeCloseTo(1, 1);
    expect(region('波形').textContent).toContain(ja.wave.level);
  });

  it('10 倍になるごとに、上の端が上がる。1 時間後には 10⁻⁸〜10%。臨界に届いた時刻に印を付け、読み上げにも入れる。「直前へ」には足さない', () => {
    const stage = big(CRITICAL);
    const tops: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      stage.step(60);
      const [low, high] = [exponentOf(marks()[0]!), pointsOf(lanes()[0]!.querySelector('[data-line=level]'))];
      expect([low, high.length > 0]).toEqual([-8, true]);
      const top = Math.max(Math.ceil(Math.log10(now(stage.player).neutron * 100) - 1e-9), -6);
      const all = lanes()[0]!.querySelectorAll('g > path').length - 2; // 目盛りの線と、値の線
      expect(all).toBe(top + 8);
      tops.push(top);
      expect(Math.abs(Math.log10(last() / (now(stage.player).neutron * 100)))).toBeLessThan(0.1);
    }
    expect([tops[0], tops.at(-1), new Set(tops).size]).toEqual([-6, 1, 8]);
    // 0 の線を目立たせるのは、反応度の段だけ。1% の線（10 の 0 乗）は、ほかの目盛りと同じ
    expect(lanes().map((lane) => lane.querySelectorAll('.stroke-faint').length)).toEqual([0, 1]);
    const names = [...wave().querySelectorAll('[data-part=mark-name]')].map(({ textContent }) => textContent).join();
    expect(names).toContain('臨界');
    expect(wave().getAttribute('aria-label')).toMatch(/^波形: 起動（1 時間）・臨界 1 分 59\.06 秒$/);
    expect(choices('直前へ')).toEqual(['スクラム', '逃がし弁', '範囲の端']);
  });

  it('スクラムの後の最小でも、下の端は 10⁻⁸% のまま。範囲の外に出た値は、目盛りに数えない', () => {
    const stage = big(CRITICAL);
    stage.next();
    stage.step(600, 600, 600);
    stage.run((p) => p.control({ scram: true }));
    stage.step(3600, 3600);
    expect(now(stage.player).neutron * 100).toBeGreaterThan(1e-8);
    expect(now(stage.player).neutron * 100).toBeLessThan(1e-6);
    expect(marks()[0]).toBe('10⁻⁸');
  });

  it('ドップラーを 0 にして棒を全部抜くと、100% を大きく超える。目盛りの字は、重ならない間隔で書き、割合と同じ境で字を替える', () => {
    const stage = mount(plantOf(CRITICAL, { doppler: 0, moderator: -20, decay: true, auto: false }), {}, { figure: 'wave' });
    stage.next();
    stage.step(1); // 予定の操作が入った後
    stage.run((p) => p.control({ rod: 0 }));
    for (let i = 0; i < 5 && inspect(stage.player.plant, stage.player.record.state).end === null; i += 1) stage.step(60);
    expect(inspect(stage.player.plant, stage.player.record.state).end).toBe('boiling');
    const all = marks();
    expect([all[0], all.every((label) => (exponentOf(label) >= -4) === !label.startsWith('10⁻'))]).toEqual(['10⁻⁸', true]);
    const [first, second] = all.map(exponentOf);
    expect(all.length).toBeGreaterThan(3); // 両端だけではない
    expect(all.map(exponentOf)).toEqual(all.map((_, i) => -8 + i * (second! - first!)));
    const places = [...lanes()[0]!.querySelectorAll('g > text')].map((label) => number(label, 'y'));
    for (let i = 1; i < places.length; i += 1) expect(places[i - 1]! - places[i]!).toBeGreaterThan(number(wave(), 'font-size') * 1.1);
    expect(lanes()[0]!.querySelectorAll('g > path')).toHaveLength(8 + 5 + 2); // 10⁻⁸〜100,000%
  });

  it('反応度の段は、いままでの決まりのまま。小さい図では、字を省く。ほかの 2 つの組も選べる', () => {
    const stage = big(CRITICAL);
    stage.step(60, 60);
    const toValue = readerOf(lanes()[1]!);
    const end = pointsOf(lanes()[1]!.querySelector('[data-line=reactivity]')).at(-1)!;
    expect(Math.abs(toValue(end[1]!) - now(stage.player).reactivity.total * 1e5)).toBeLessThan(20);
    for (const label of wave().querySelectorAll('[data-part=lane] g > text')) expect(number(label, 'x') - widthOf(label.textContent, number(wave(), 'font-size')), label.textContent).toBeGreaterThan(0);
    press('温度と圧力');
    expect(lanes()).toHaveLength(3);
    press('出力と反応度');
    expect(lanes()[0]!.querySelectorAll('[data-line]')).toHaveLength(3);
    press('起動');
    press('系統図');
    expect(wave().querySelectorAll('[data-part=lane] text')).toHaveLength(0);
  });
});

describe('反応度の図と、系統図（PHY-27・UI-24・UI-26）', () => {
  it('反応度の 0 は臨界、と書く。ほかの実験の説明は、いままでの字', () => {
    mount(plantFor(APPROACH), {}, { figure: 'reactivity' });
    expect(region('反応度').textContent).toContain('0 は臨界。制御棒は、始めの温度で臨界になる位置からの変化。');
    expect(region('反応度').textContent).not.toContain(ja.reactivity.note);
    expect(textsIn(bars())).toContain('−2,581.4');
  });

  it('核分裂と排熱を、小さい値の書き方で書く。名前を省く大きさの図では、1 桁の数字', () => {
    vi.stubGlobal('ResizeObserver', class {
      constructor(readonly tell: () => void) {}
      observe(): void {
        this.tell();
      }
      disconnect(): void {}
    });
    const size = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 640));
    open(APPROACH);
    expect(textsIn(plantFigure())).toEqual(expect.arrayContaining(['7.7×10⁻⁸%', '0 W', '2 次系の弁 閉']));
    cleanup();
    size.mockReturnValue(new DOMRect(0, 0, 420, 300));
    open(APPROACH);
    // 名前が無く、値だけの図
    expect(textsIn(plantFigure())).toEqual(expect.arrayContaining(['8×10⁻⁸%', '292 ℃']));
    expect(textsIn(plantFigure()).join()).not.toMatch(/燃料|7\.7/);
    cleanup();
    // いちばん狭い窓では、左の端に入らない
    size.mockReturnValue(new DOMRect(0, 0, 290, 201));
    open(APPROACH);
    expect(textsIn(plantFigure())).toEqual(expect.arrayContaining(['<1%', '292 ℃']));
    expect(textsIn(plantFigure()).join()).not.toContain('×');
  });
});

describe('値・前と後・履歴・標準と違う値（UI-26・UI-28）', () => {
  it('値の欄: 起動の 5 つの値と、起動の出力高の条件。小さい熱は、W で書く', () => {
    open(APPROACH);
    const all = values();
    expect(['中性子の倍率', '源と釣り合う量', 'いまの増え方で、10 倍になるまで', '反応度と、遅発中性子の割合', '始めの温度で臨界になる棒の位置'].map((name) => all[name])).toEqual(['1.00 倍', '1.00 倍', 'ほぼ落ち着いた', '650 pcm の −3.971 倍', '42.6%']);
    expect([all['燃料から水へ'], all['タービンが使う熱'], all['1 次系の流量']]).toEqual(['2.32 W', '0 W', '99.4%']);
    const told = region('詳しい値').textContent;
    expect(told).toContain('自動スクラムの条件: 核分裂の出力が 25% を超える。');
    expect(told).toContain('25% は、起動のときの条件です（定格で動かすときは 118%）。');
    choose('steady-1');
    expect(region('詳しい値').textContent).not.toContain('起動');
  });

  it('値の欄: 熱の収支は、小さければ kJ か J で、桁をそろえる', () => {
    open(APPROACH);
    next();
    step('1 秒');
    const heats = Object.values(values()).filter((value) => value.endsWith('J'));
    expect(heats.length).toBeGreaterThan(5);
    for (const heat of heats) expect(heat).toMatch(/^[+−±][\d,]+\.\d\d J$/);
    for (let i = 0; i < 4; i += 1) step('10 分');
    for (const heat of Object.values(values()).filter((value) => value.endsWith('J'))) expect(heat).toMatch(/^[+−±][\d,]+\.\d\d kJ$/);
  });

  it('前と後: 先頭に、熱出力と中性子の倍率。小さい値の書き方で、差も同じ書き方', () => {
    open(CRITICAL);
    next(2);
    for (let i = 0; i < 6; i += 1) step('10 分');
    press('前と後');
    const rows = [...region('詳しい値').querySelectorAll('tbody tr')].map((row) => [...row.children].map(visible));
    expect(rows.slice(0, 3)).toEqual([
      ['熱出力（%）', '7.7×10⁻⁸', expect.stringMatching(/^2\.\d$/), expect.stringMatching(/^\+2\.\d$/)],
      ['中性子の倍率（倍）', '1.00', expect.stringMatching(/^2,8\d0 万$/), expect.stringMatching(/^\+2,8\d0 万$/)],
      ['発電（MWe）', '0', '0', '±0'],
    ]);
    expect(rows.map(([name]) => name).filter((name) => /キセノン|ホウ素/.test(name!))).toEqual([]);
    choose('rod-out-1');
    expect([...region('詳しい値').querySelectorAll('tbody th')].map(({ textContent }) => textContent).filter((name) => name.includes('倍率'))).toEqual([]);
  });

  it('組み替えの前と後: 熱出力とその最大も、小さい値の書き方。同じ時刻の値なので、熱が出る前は、前と後が同じ', () => {
    open(APPROACH);
    step('1 分');
    press('組み替え');
    fireEvent.change(screen.getByRole('textbox', { name: 'ドップラーの係数' }), { target: { value: '-1' } });
    press('この値で、始めからやり直す');
    settle();
    step('1 分');
    press('前と後');
    settle();
    const rows = Object.fromEntries([...region('詳しい値').querySelectorAll('tbody tr')].map((row) => [...row.children].map(visible)).map(([name, ...rest]) => [name, rest]));
    expect(rows['ドップラーの係数（pcm/K）']).toEqual(['−2.5', '−1', '']);
    for (const name of ['熱出力（%）', '熱出力の最大（%）', '中性子の倍率（倍）']) expect([name, rows[name]]).toEqual([name, [expect.stringMatching(/^\d\.\d+(×10⁻⁸)?$/), rows[name]![0], '±0']]);
    expect(rows['熱出力の最大（%）']![0]).toContain('×10⁻');
  });

  it('標準と違う値の、操作の相手は、起動の始めの値（棒 100%、負荷 0%）', () => {
    open(CRITICAL);
    expect(region('標準と違う値').textContent).toBe('標準と違う値: なし');
    next(2);
    step('1 分');
    expect(region('標準と違う値').textContent).toContain('制御棒 42%（標準 100%）');
    press('履歴');
    expect(region('詳しい値').textContent).toContain('臨界');
  });
});

describe('見え方の引き継ぎ（UI-25、P79）', () => {
  it.each([
    ['起動から、起動へ', APPROACH, CRITICAL, ['温度と圧力'], ['10 分'], ['温度と圧力'], ['10 分']],
    ['起動から、ほかへ', APPROACH, 'steady-1', ['温度と圧力'], ['10 分'], ['出力と反応度'], ['1 分']],
    ['ほかから、起動へ', 'steady-1', CRITICAL, ['温度と圧力'], ['10 分'], ['起動'], ['1 時間']],
    ['ほかから、ほかへ', 'steady-1', 'rod-out-1', ['温度と圧力'], ['10 分'], ['温度と圧力'], ['10 分']],
  ] as const)('%s: 波形の組と横軸の長さ。図・欄・1 区間の長さは、いつも保つ', (_, from, to, [chosen], [span], kept, long) => {
    open(from);
    press('波形');
    press(chosen);
    fireEvent.click(within(screen.getByRole('group', { name: '横軸の長さ' })).getByRole('button', { name: span }));
    press('前と後');
    fireEvent.click(within(screen.getByRole('group', { name: '1 区間' })).getByRole('button', { name: '1 分' }));
    choose(to);
    expect([isPressed('波形に出す値'), isPressed('横軸の長さ'), isPressed('1 区間')]).toEqual([kept, long, ['1 分']]);
    expect(region('波形')).toBeTruthy();
    expect(button('前と後').getAttribute('aria-pressed') ?? button('前と後').getAttribute('aria-selected')).toBe('true');
  });

  it('共有 URL から開くと、途中の状態が、同じ画面になる（SHR-01）', () => {
    const player = go(play(CRITICAL), 60, 60, 60);
    openShared(CRITICAL, player);
    expect(seen('中性子の倍率')[1]).toBe('釣り合う量は無い');
    press('波形');
    expect([isPressed('波形に出す値'), isPressed('横軸の長さ')]).toEqual([['起動'], ['1 時間']]);
    press('English');
    expect(screen.getByRole<HTMLSelectElement>('combobox').selectedOptions[0]!.textContent).toBe(en.samples[CRITICAL]);
  });
});
