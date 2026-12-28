import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inspect, type Readings } from '../../src/engine/pwr-only';
import { TEXTS } from '../../src/text';
import type { Player } from '../../src/ui/model/player';
import { widthOf } from '../../src/ui/panels/chart';
import { choose, history as records, isOff, press, region, settle, show } from './page';
import { go, play, written } from '../share-tools';
import { setCalm } from './setup';
import { across, bars, mount, number, plantFor, pointsOf, readerOf, text, textsIn, values, wave } from './stage';

// キセノンとホウ素を計算する実験の、図・値・前と後（UI-13・14、設計書 6.8）。
// 画面の数と形を、再生の状態から、ここで別に求めた値と比べる。

const NO_SLOW = 'この実験では、キセノンとホウ素を計算していません。';
const PARTS = ['rods', 'doppler', 'moderator', 'xenon', 'boron', 'total', 'rodsOut'] as const;
const now = ({ plant, shown }: Player): Readings => inspect(plant, shown.state);
const pcmOf = ({ reactivity, rodsOut }: Readings, part: (typeof PARTS)[number]): number => (part === 'rodsOut' ? rodsOut : reactivity[part]) * 1e5;
/** 符号の付いた数。書いた桁で 0 なら ± */
const signed = (value: number, digits: number): string => {
  const near = Number(value.toFixed(digits));
  return `${near === 0 ? '±' : near > 0 ? '+' : '−'}${Math.abs(near).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
/** 図の数。10,000 pcm 以上なら、小数を書かない（P39） */
const inFigure = (value: number): string => signed(value, Math.abs(Number(value.toFixed(1))) >= 10_000 ? 0 : 1);

/** 図の、右端の目盛りの字から、目盛りの幅（pcm）を読み、7 本の棒を状態の値と比べる */
function checkBars(player: Player): number {
  const svg = bars();
  const grid = [...svg.querySelectorAll('g > path')].filter((path) => /^M[\d.]+ [\d.]+V/.test(path.getAttribute('d')!) && path.getAttribute('stroke-dasharray') === null).slice(0, 5).map(across);
  const [first, zero, last] = [grid[0]!, grid[2]!, grid[4]!];
  expect(last - zero).toBeCloseTo(zero - first, 6);
  const width = Number(textsIn(svg)[4]!.replace(/[+,]/g, ''));
  const readings = now(player);
  PARTS.forEach((part, i) => {
    const value = pcmOf(readings, part);
    const bar = svg.querySelector(`[data-part=${part}]`)!;
    const long = Math.abs(value) < 0.05 ? 0 : Math.max(((last - zero) * Math.abs(value)) / width, 1);
    // 「全部抜くと」は、枠だけ。枠の太さの半分だけ、内側に描く。枠の太さの 2 倍より短ければ、塗る（2E-01）
    const frame = part === 'rodsOut' && long >= 2.5 ? 1.25 : 0;
    expect([bar.getAttribute('fill') === 'none', bar.getAttribute('stroke') !== null], part).toEqual(frame > 0 ? [true, true] : [false, false]);
    expect(number(bar, 'width'), part).toBeCloseTo(long - frame, 4);
    // 書いた数が 0 でなければ、必ず見える
    expect(number(bar, 'width') > 0, part).toBe(!inFigure(value).startsWith('±'));
    // 0 の側の端は、0 の線の上にある。1 ピクセルに伸ばした棒でも（2E-03）
    expect(value > 0 ? number(bar, 'x') - frame / 2 : number(bar, 'x') + long - frame / 2, part).toBeCloseTo(zero, 4);
    // 名前と数は、上から決まった順に並ぶ
    expect(svg.getAttribute('aria-label')!.split(': ')[1]!.split('、')[i]).toBe(`${text.reactivity.parts[part]} ${inFigure(value)}`);
    expect(textsIn(svg).slice(-14).slice(i * 2, i * 2 + 2)).toEqual([text.reactivity.parts[part], inFigure(value)]);
  });
  // 合計の上と下に、線を引く
  const rules = [...svg.querySelectorAll('[data-part=rule]')].map((path) => pointsOf(path)[0]![1]!);
  const heights = PARTS.map((part) => number(svg.querySelector(`[data-part=${part}]`), 'y'));
  expect(rules).toHaveLength(2);
  expect([heights[4]! < rules[0]!, rules[0]! < heights[5]!, heights[5]! < rules[1]!, rules[1]! < heights[6]!]).toEqual([true, true, true, true]);
  return width;
}

describe('7 行の反応度の内訳（UI-13）', () => {
  it('計算しない実験は 4 行のままで、計算していないことを、図の下と値の欄に書く', () => {
    mount(plantFor('steady-1'), {}, { figure: 'reactivity' });
    expect([...bars().querySelectorAll('rect')].map((bar) => bar.getAttribute('data-part'))).toEqual(['rods', 'doppler', 'moderator', 'total']);
    expect(bars().querySelectorAll('[data-part=rule]')).toHaveLength(1);
    expect(region('反応度').textContent).toContain(NO_SLOW);
    expect(region('詳しい値').textContent).toContain(NO_SLOW);
    expect(Object.keys(values()).filter((name) => /キセノン|ヨウ素|ホウ素|全部抜いた/.test(name))).toEqual([]);
  });

  it('止めた後のキセノン: 始め、スクラムの後、谷に入る、出る、2,000 ppm まで濃くした後で、7 本の棒・目盛りの幅・数が、状態と合う', () => {
    const stage = mount(plantFor('xenon-pit-1'), {}, { figure: 'reactivity', span: 172_800 });
    expect(region('反応度').textContent).toContain(text.reactivity.rodsOut);
    expect(region('反応度').textContent).not.toContain(NO_SLOW);
    const widths = [checkBars(stage.player)];
    stage.next(); // 予定の操作の前
    stage.step(60);
    widths.push(checkBars(stage.player));
    stage.next(); // 臨界に届かなくなる
    expect(pcmOf(now(stage.player), 'rodsOut')).toBeCloseTo(0, 1);
    widths.push(checkBars(stage.player));
    // 谷に入ってすぐは、棒が枠の太さより短い（2E-01）
    for (const [length, count] of [[1, 1], [60, 2], [600, 1]] as const) for (let i = 0; i < count; i += 1) {
      stage.step(length);
      expect(pcmOf(now(stage.player), 'rodsOut')).toBeLessThan(0);
      checkBars(stage.player);
    }
    stage.step(3600);
    expect(pcmOf(now(stage.player), 'rodsOut')).toBeLessThan(-50);
    widths.push(checkBars(stage.player));
    stage.run((p) => p.control({ boron: 2000 }));
    for (let hour = 0; hour < 5; hour += 1) stage.step(3600);
    expect(pcmOf(now(stage.player), 'total')).toBeLessThan(-10_000);
    expect(textsIn(bars())).toContain(inFigure(pcmOf(now(stage.player), 'total')));
    expect(textsIn(bars()).join()).not.toMatch(/[\d,]{6,}\.\d/); // 図では、5 桁の数に小数を書かない
    widths.push(checkBars(stage.player));
    // 始めの幅は、「全部抜くと」の +195 pcm で決まる。3 つ目と 4 つ目の間に、1 ピクセルまで縮んだ棒も調べてある
    expect(widths).toEqual([200, 5000, 5000, 10_000, 20_000]);
    // 値の欄では、小数 1 桁まで書く
    expect(values()['棒を全部抜いたときの反応度']).toBe(`${signed(pcmOf(now(stage.player), 'rodsOut'), 1)} pcm`);
  });
});

describe('キセノンの波形（UI-14）', () => {
  const choices = (label: string): string[] => within(screen.getByRole('group', { name: label })).getAllByRole('button').map(({ textContent }) => textContent);
  const names = (part: string): string[] => [...wave().querySelectorAll(`[data-part=${part}]`)].map(({ textContent }) => textContent);

  it('ヨウ素とキセノンの量を上の段に、棒を全部抜いたときの反応度を下の段に描く。臨界に届くかどうかが変わった時刻に、向きで分けた印を付ける', () => {
    const stage = mount(plantFor('xenon-pit-1'), {}, { figure: 'wave', wave: 'slow', span: 172_800 });
    expect(choices('波形に出す値')).toEqual(['出力と反応度', '温度と圧力', 'キセノン']);
    for (let i = 0; i < 3; i += 1) stage.next();
    expect(stage.player.record.events.at(-1)).toMatchObject({ kind: 'rods-out', isEnough: false });
    stage.next();
    expect(stage.player.record.events.at(-1)).toMatchObject({ kind: 'rods-out', isEnough: true });
    stage.step(3600);

    const lanes = [...wave().querySelectorAll('[data-part=lane]')];
    expect(lanes.map((lane) => [...lane.querySelectorAll('[data-line]')].map((line) => line.getAttribute('data-line')))).toEqual([['iodine', 'xenon'], ['rodsOut']]);
    expect(names('lane-name')).toEqual(['定格で釣り合った量を 1 とする', '棒を全部抜いたときの反応度（pcm）']);
    const { slow, rodsOut } = now(stage.player);
    const want = { iodine: slow!.iodine, xenon: slow!.xenon, rodsOut: rodsOut * 1e5 };
    lanes.forEach((lane, i) => {
      const toValue = readerOf(lane);
      for (const key of [['iodine', 'xenon'], ['rodsOut']][i]! as (keyof typeof want)[]) {
        const end = pointsOf(lane.querySelector(`[data-line=${key}]`)).at(-1)!;
        expect(end[0]).toBeCloseTo(across(wave().querySelector('[data-part=now]')), 0);
        expect(Math.abs(toValue(end[1]!) - want[key]), key).toBeLessThan(Math.abs(toValue(0) - toValue(1)) * 0.1);
      }
    });
    // 0 の線は濃い
    expect([...lanes[1]!.querySelectorAll('path')].filter((path) => path.getAttribute('class') === 'stroke-faint')).toHaveLength(1);
    expect(names('mark-name').join()).toContain('臨界に届かない');
    expect(names('mark-name').join()).toContain('臨界に届く');
    // 目盛りの間隔が 1 時間以上なら、「6 時間」と書く
    for (const time of names('time')) expect(time).toMatch(/^\d+ 時間$/);
    // 読み上げにも、向きと時刻を入れる
    const label = wave().getAttribute('aria-label')!;
    expect(label).toMatch(/^波形: キセノン（2 日）・臨界に届かない 2 時間 \d+ 分 [\d.]+ 秒・臨界に届く 15 時間 \d+ 分 [\d.]+ 秒$/);
    for (const key of ['iodine', 'xenon', 'rodsOut'] as const) expect(region('波形').textContent).toContain(text.wave.quantities[key]);
  });

  it('スクラムの後の「出力と反応度」でも、縦の目盛りの「−10,000」が、左にはみ出さない', () => {
    const stage = mount(plantFor('xenon-pit-1'), {}, { figure: 'wave', span: 86_400 });
    stage.next();
    stage.run((p) => p.control({ boron: 2000 }));
    stage.step(3600, 3600, 3600, 3600, 3600);
    const labels = [...wave().querySelectorAll('[data-part=lane] g > text')];
    expect(labels.map(({ textContent }) => textContent)).toContain('−10,000');
    for (const label of labels) expect(number(label, 'x') - widthOf(label.textContent, number(wave(), 'font-size')), label.textContent).toBeGreaterThan(0);
  });

  it('縦の範囲のいちばん狭い幅は、量が 0.2、反応度が 200 pcm。わずかな変化を、大きな山に見せない', () => {
    const stage = mount(plantFor('xenon-day-1'), {}, { figure: 'wave', wave: 'slow' });
    stage.step(1);
    const spans = [...wave().querySelectorAll('[data-part=lane]')].map((lane) => {
      const marks = [...lane.querySelectorAll('g > text')].map(({ textContent }) => Number(textContent.replace('−', '-').replace(/,/g, '')));
      return Math.max(...marks) - Math.min(...marks);
    });
    expect(spans[0]).toBeGreaterThanOrEqual(0.2);
    expect(spans[0]).toBeLessThan(0.5);
    expect(spans[1]).toBeGreaterThanOrEqual(200);
    expect(spans[1]).toBeLessThan(500);
  });

  it('ホウ素が着いたことには、印を付けない', () => {
    const stage = mount(plantFor('boron-dilute-1'), {}, { figure: 'wave', wave: 'slow', span: 600 });
    stage.next();
    stage.step(600);
    expect(stage.player.notes.map(({ what }) => what.kind)).toEqual(['scheduled', 'boron-arrived']);
    expect(names('mark-name')).toEqual(['操作']);
    press('履歴');
    expect(region('詳しい値').textContent).toContain('ホウ素が目標の濃度に着いた');
  });

  it('計算しない実験に替えると、「出力と反応度」に戻る。計算する実験どうしなら、そのまま（6.8）', () => {
    show();
    choose('xenon-pit-1');
    press('波形');
    press('キセノン');
    press('2 日');
    choose('xenon-day-1');
    expect(wave().getAttribute('aria-label')).toBe('波形: キセノン（2 日）');
    choose('steady-1');
    expect([wave().getAttribute('aria-label'), choices('波形に出す値')]).toEqual(['波形: 出力と反応度（2 日）', ['出力と反応度', '温度と圧力']]);
    press('温度と圧力');
    choose('xenon-pit-1');
    expect(wave().getAttribute('aria-label')).toBe('波形: 温度と圧力（2 日）');
  });
});

describe('値の欄と、前と後（6.8）', () => {
  it('量、1 時間あたりの増減の内訳、濃度と目標が、状態から別に換算した値と同じ', () => {
    const stage = mount(plantFor('xenon-day-1'));
    stage.next();
    stage.step(3600);
    stage.run((p) => p.control({ boron: 1500 }));
    stage.step(60);
    const { state } = stage.player.shown;
    const { iodine, xenon, boron } = state.slow!;
    // 定格で釣り合った量を 1 とした、増減の式（PHY-13）。半減期と収率は、定義の値
    const x = stage.player.plant.definition.xenon!;
    const decay = Math.LN2 / x.xenonHalfLife;
    const burn = decay * x.burnup; // 定格で中性子を吸って減る速さは、自然に減る速さの何倍か（6.4）
    const share = x.iodineYield / (x.iodineYield + x.xenonYield);
    const found = values();
    expect(found).toMatchObject({ 'ヨウ素の量': iodine.toFixed(3), 'キセノンの量': xenon.toFixed(3), 'ホウ素の濃度': `${boron.toFixed(1)} ppm`, 'ホウ素の目標': '1,500 ppm' });
    const rates = now(stage.player).slow!.rates;
    expect([found['ヨウ素から'], found['核分裂から直接'], found['中性子を吸って'], found['自然に壊れて']]).toEqual([rates.fromIodine, rates.fromFission, -rates.absorbed, -rates.decayed].map((rate) => signed(rate * 3600, 3)));
    // 別に求めた大きさとも合う
    expect(Number(found['自然に壊れて']!.replace('−', '-'))).toBeCloseTo(-decay * xenon, 3);
    expect(Number(found['中性子を吸って']!.replace('−', '-'))).toBeCloseTo(-burn * state.neutron * xenon, 3);
    expect(Number(found['ヨウ素から']!.replace('+', ''))).toBeCloseTo((decay + burn) * share * iodine, 3);
    // 4 つを足すと、量の動く速さになる
    expect(Number(found['核分裂から直接']!.replace('+', ''))).toBeCloseTo((decay + burn) * (1 - share) * state.neutron, 3);
  });

  /** 前と後の表の、名前と 3 つの数 */
  const table = (): Readonly<Record<string, readonly string[]>> => Object.fromEntries([...region('詳しい値').querySelectorAll('tbody tr')].map((row) => [row.querySelector('th')!.textContent, [...row.querySelectorAll('td')].map(({ textContent }) => textContent)]));
  const ROWS = ['反応度: キセノン（pcm）', '反応度: ホウ素（pcm）', '棒を全部抜いたとき（pcm）'];
  it('前と後に 3 行を足す。計算しない実験には出さない', () => {
    setCalm(true);
    show();
    press('前と後');
    choose('load-drop-1');
    press('次のできごとまで');
    settle();
    press('1 分');
    press('Step ▶');
    settle();
    expect(ROWS.filter((name) => name in table())).toEqual([]);
    choose('boron-dilute-1');
    press('次のできごとまで');
    settle();
    press('10 分');
    press('Step ▶');
    settle();
    const rows = table();
    expect(Object.keys(rows).slice(2, 8)).toEqual(['反応度: 制御棒（pcm）', '反応度: ドップラー（pcm）', '反応度: 減速材（pcm）', ...ROWS]);
    expect(rows['反応度: ホウ素（pcm）']).toEqual(['±0.0', '+80.0', '+80.0']);
    const [before, after, change] = rows['棒を全部抜いたとき（pcm）']!.map((each) => Number(each.replace('−', '-').replace(/[+±,]/g, '')));
    expect(after! - before!).toBeCloseTo(change!, 9);
  });
});

describe('できごとの説明と、止まったわけ（P31）', () => {
  it('計算する実験では、24 時間の目盛りと、臨界に届くかどうかの変わり目を書く。計算しない実験は、いままでのまま', () => {
    setCalm(true);
    show();
    const notes = (): readonly unknown[] => [screen.getByRole('button', { name: '次のできごとまで' }).title, screen.getByRole('checkbox', { name: 'できごとで止める' }).closest('label')!.title];
    const { nextEventNote, stopsAtEventsNote, slowNotes } = TEXTS.ja.controls;
    expect(notes()).toEqual([nextEventNote, stopsAtEventsNote]);
    press('次のできごとまで');
    settle();
    expect(within(region('解説')).getByRole('status').textContent).toBe('1 時間の目盛りまで、大きなできごとは起きませんでした。');
    choose('boron-dilute-1');
    expect(notes()).toEqual([slowNotes.nextEvent, slowNotes.stopsAtEvents]);
    expect(isOff('次のできごとまで')).toBe(false);
  });

  it('24 時間の目盛りの前の共有 URL を開くと、同じ波形・濃度・目標で開き、「次のできごとまで」は 24 時間で止まる（SHR-01）', () => {
    // 動かした状態の時刻だけを、23 時間 50 分に書き換える
    const player = go(play('boron-dilute-1'), 60, 1);
    player.control({ boron: 799.5 });
    const whole = written('boron-dilute-1', player, { figure: 'wave', wave: 'slow', span: 172_800, tab: 'values' });
    const tick = (23 * 60 + 50) * 60 * player.plant.ticksPerSecond;
    history.replaceState(null, '', `/#${whole.replace(/&last=[^&]*/, '').replace(/now=\d+/, `now=${tick}`)}`);
    setCalm(true);
    show();
    expect([screen.queryByRole('alert'), records()]).toEqual([null, '23 時間 50 分 0 秒、0 / 0']);
    expect(wave().getAttribute('aria-label')).toBe('波形: キセノン（2 日）');
    expect(values()).toMatchObject({ 'ホウ素の濃度': '800 ppm', 'ホウ素の目標': '799.5 ppm' });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /ホウ素/ }).value).toBe('799.5');
    // 開いてすぐの反応度の図も、7 行と、「全部抜くと」で決まる幅になる
    press('反応度');
    expect([bars().querySelectorAll('rect').length, textsIn(bars()).slice(0, 5)]).toEqual([7, ['−200', '−100', '0', '+100', '+200']]);
    press('次のできごとまで');
    settle();
    expect(within(region('解説')).getByRole('status').textContent).toBe('24 時間の目盛りまで、大きなできごとは起きませんでした。');
    expect(records()).toBe('24 時間 0 分 0 秒、1 / 1');
  });
});
