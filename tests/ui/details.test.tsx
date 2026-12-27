import { act, render, screen, within } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { inspect, type Plant, type SectionLength, type SessionOptions } from '../../src/engine';
import { SAMPLES } from '../../src/samples';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import type { ExperimentHandle } from '../../src/ui/hooks/use-experiment';
import { type PlayerHandle, usePlayer } from '../../src/ui/hooks/use-player';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { ControlPanel } from '../../src/ui/panels/ControlPanel';
import { FigurePanel, MiniFigures } from '../../src/ui/panels/Figures';
import { ReactivityFigure } from '../../src/ui/panels/ReactivityFigure';
import { ValuesPanel } from '../../src/ui/panels/ValuesPanel';
import { changed, plantOf } from '../helpers';
import { button, isOff, press, region, settle } from './page';
import { frame, setCalm } from './setup';

// 反応度の内訳・波形・値・履歴・「直前へ」（UI-04・UI-06〜09、GEN-02。設計書 5.8・5.10）。
// 画面の数と形を、再生の状態から、ここで別に求めた値と比べる。

const text = TEXTS.ja;
/** 組み替えと共有 URL は、ここでは使わない（rebuild.test.tsx と share.test.tsx で試す） */
const UNUSED = (): void => undefined;
const EXPERIMENT: ExperimentHandle = { sample: 'steady-1', drafts: {}, comparison: 'operation', look: FIRST_LOOK, notice: null, write: UNUSED, compare: UNUSED, see: UNUSED, choose: UNUSED, rebuild: UNUSED, closeNotice: UNUSED, copy: UNUSED };
/** 部品を並べ、再生を外から動かせるようにする */
function mount(plant: Plant, options: SessionOptions = {}, first: Partial<Look> = {}) {
  let handle!: PlayerHandle;
  function Stage(): ReactNode {
    const [player] = useState(() => createPlayer(plant, options));
    handle = usePlayer(player);
    const [look, setLook] = useState<Look>({ ...FIRST_LOOK, ...first });
    const see = (changes: Partial<Look>): void => setLook((now) => ({ ...now, ...changes }));
    return (
      <>
        <ControlPanel {...handle} text={text} />
        <FigurePanel handle={handle} look={look} onLook={see} text={text} />
        <MiniFigures handle={handle} look={look} text={text} />
        <ValuesPanel handle={handle} experiment={EXPERIMENT} tab={look.tab} onTab={(tab) => see({ tab })} text={text} />
      </>
    );
  }
  setCalm(true); // 途中を見せずに、すぐ着かせる
  render(<Stage />);
  const run = (change: (player: Player) => void): void => {
    act(() => handle.act(change));
    settle();
  };
  return {
    get player() {
      return handle.player;
    },
    run,
    step: (...lengths: readonly SectionLength[]): void => {
      for (const length of lengths) run((p) => (p.setLength(length), p.step()));
    },
    next: (): void => run((p) => p.nextEvent()),
  };
}
const plantFor = (id: keyof typeof SAMPLES): Plant => plantOf(SAMPLES[id]);
const figure = (name: RegExp): SVGSVGElement => screen.getByRole('img', { name }) as unknown as SVGSVGElement;
const bars = (): SVGSVGElement => figure(/^反応度の内訳/);
const wave = (): SVGSVGElement => figure(/^波形/);
const textsIn = (parent: Element): string[] => [...parent.querySelectorAll('text')].map(({ textContent }) => textContent);
const number = (element: Element | null, name: string): number => Number(element?.getAttribute(name) ?? NaN);
/** `d` の、すべての点 */
const pointsOf = (path: Element | null): number[][] => [...(path?.getAttribute('d') ?? '').matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
/** 縦の線の横の位置 */
const across = (path: Element | null): number => pointsOf(path)[0]?.[0] ?? NaN;
/** 画面の書き方の数を、数に戻す */
const read = (written: string): number => Number(written.replace(/[,+±]/g, '').replace('−', '-').replace(/[^\d.-].*$/, ''));
const PARTS = ['rods', 'doppler', 'moderator', 'total'] as const;

describe('反応度の内訳（UI-04・GEN-02）', () => {
  /** 棒を、状態から求めた値と比べる。目盛りの幅（pcm）を返す */
  function check(player: Player): number {
    const svg = bars();
    const { reactivity } = inspect(player.plant, player.shown.state);
    const lines = [...svg.querySelectorAll('g > path')].filter((path) => /^M[\d.]+ [\d.]+V/.test(path.getAttribute('d') ?? '') && path.closest('[data-part=prompt]') === null && path.getAttribute('stroke-dasharray') === null).map(across);
    const [first, zero, last] = [lines[0]!, lines[2]!, lines[4]!];
    expect(last - zero).toBeCloseTo(zero - first, 6); // 0 が中心
    const reach = player.record.position === 0 ? 0 : Math.max(...PARTS.map((part) => Math.abs(reactivity[part]))) * 1e5;
    // 目盛りの幅は、いちばん長い棒の長さから割り戻す
    const longest = PARTS.reduce((a, b) => (Math.abs(reactivity[a]) >= Math.abs(reactivity[b]) ? a : b));
    const width = reach < 1 ? 10 : (Math.abs(reactivity[longest]) * 1e5 * (last - zero)) / number(svg.querySelector(`[data-part=${longest}]`), 'width');
    for (const part of PARTS) {
      const value = reactivity[part] * 1e5;
      const bar = svg.querySelector(`[data-part=${part}]`)!;
      if (Math.abs(value) < 0.05) {
        expect(number(bar, 'width')).toBe(0);
        continue;
      }
      // 1 ピクセルより短い棒は、1 ピクセルにして見せる
      expect(number(bar, 'width')).toBeCloseTo(Math.max(((last - zero) * Math.abs(value)) / width, 1), 4);
      expect(value > 0 ? number(bar, 'x') : number(bar, 'x') + ((last - zero) * Math.abs(value)) / width).toBeCloseTo(zero, 4);
    }
    // 数は、小さい図にも書く。書いた桁で 0 なら ±0.0
    const written = textsIn(svg);
    for (const part of PARTS) {
      const value = (reactivity[part] * 1e5).toFixed(1);
      const want = Number(value) === 0 ? '±0.0' : `${Number(value) > 0 ? '+' : '−'}${Math.abs(Number(value)).toLocaleString('en-US', { minimumFractionDigits: 1 })}`;
      expect(written).toContain(want);
      expect(svg.getAttribute('aria-label')).toContain(`${text.reactivity.parts[part]} ${want}`);
    }
    expect(textsIn(document.body).join()).not.toMatch(/−0(\.0*)?(?![\d.])/);
    return width;
  }

  it('棒の長さと向き、数が、状態から求めた値と同じ。大きい図でも、小さい図でも', () => {
    for (const figure of ['reactivity', 'plant'] as const)
      for (const id of ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1'] as const) {
        const stage = mount(plantFor(id), {}, { figure });
        check(stage.player);
        stage.next();
        for (const length of [1, 1, 60, 600] as const) {
          stage.step(length);
          expect([10, 20, 50, 100, 200, 500, 1000, 2000, 5000]).toContain(Math.round(check(stage.player) * 100) / 100);
        }
        document.body.replaceChildren();
      }
  });

  it('文字は、ページの文字の 0.75 倍より小さくしない。文字を大きくした狭い窓の大きい図だけは、幅に合わせて縮める', () => {
    const plant = plantFor('steady-1');
    const fontOf = (width: number, rootText: number, isSmall: boolean): number => {
      const handle = { player: createPlayer(plant), watch: () => () => undefined } as unknown as PlayerHandle;
      const { container, unmount } = render(<ReactivityFigure handle={handle} span={60} size={{ width, height: 150, rootText }} isSmall={isSmall} text={text} />);
      const sizes = [container.querySelector('svg')!, ...container.querySelectorAll('text[font-size]')].map((element) => number(element, 'font-size'));
      unmount();
      return Math.min(...sizes);
    };
    // 幅 768 の窓の小さい図は 160 ピクセル、幅 320 の窓の大きい図は 290 ピクセルほど
    for (const width of [160, 240, 420]) for (const rootText of [16, 32]) expect(fontOf(width, rootText, true)).toBe(rootText * 0.75);
    for (const width of [290, 420, 1000]) expect(fontOf(width, 16, false)).toBe(12);
    expect(fontOf(1000, 32, false)).toBe(24);
    expect(fontOf(290, 32, false)).toBeCloseTo(290 / 14, 9);
  });

  it('目盛りの幅は、波形に出ている範囲の最大で決め、横軸の長さを替えると変わる', () => {
    const stage = mount(plantFor('pump-stop-1'), {}, { figure: 'reactivity' });
    stage.next();
    expect(textsIn(bars()).slice(0, 5)).toEqual(['−10', '−5', '0', '+5', '+10']);
    stage.step(1, 1, 60);
    expect(textsIn(bars()).slice(0, 5)).toEqual(['−5,000', '−2,500', '0', '+2,500', '+5,000']);
    document.body.replaceChildren();

    // 棒を抜いて戻すと、いまの値は小さくなる。目盛りは、大きく動いた区間が範囲から出るまで変わらない
    const other = mount(plantFor('steady-1'), {}, { figure: 'reactivity' });
    other.run((p) => p.control({ rod: 0.18 }));
    other.step(1, 1, 1, 1);
    other.run((p) => p.control({ rod: 0.2 }));
    other.step(60);
    const widest = (): string => textsIn(bars())[4]!;
    expect([widest(), Math.abs(inspect(other.player.plant, other.player.record.state).reactivity.doppler * 1e5) < 5]).toEqual(['+100', true]); // 抜いたときの最大は 50.6 pcm
    other.step(600);
    expect(widest()).toBe('+10');
    press('波形');
    act(() => within(screen.getByRole('group', { name: '横軸の長さ' })).getAllByRole('button')[2]!.click());
    press('反応度');
    expect(widest()).toBe('+100');
  });

  it('大きい図では、1 つ前の記録の値に印を付ける。いちばん古い記録には無い。小さい図にも無い', () => {
    const stage = mount(plantFor('rod-out-1'), {}, { figure: 'reactivity' });
    expect(bars().querySelector('[data-part=rods-before]')).toBeNull();
    stage.next();
    stage.step(1, 1, 1);
    const { player } = stage;
    const before = inspect(player.plant, player.recordAt(player.record.position - 1).state).reactivity;
    const zero = number(bars().querySelector('[data-part=rods]'), 'x');
    const scale = number(bars().querySelector('[data-part=rods]'), 'width') / inspect(player.plant, player.record.state).reactivity.rods;
    for (const part of PARTS) expect(across(bars().querySelector(`[data-part=${part}-before]`)), part).toBeCloseTo(zero + before[part] * scale, 4);
    press('系統図');
    expect(bars().querySelector('[data-part=rods-before]')).toBeNull();
  });

  it('目盛りの幅が ±1,000 pcm 以上なら、650 pcm に「即発臨界」の線を引く', () => {
    const stage = mount(plantFor('pump-stop-1'), {}, { figure: 'reactivity' });
    expect(bars().querySelector('[data-part=prompt]')).toBeNull();
    stage.next();
    stage.next();
    stage.step(1, 1, 60);
    const prompt = bars().querySelector('[data-part=prompt]')!;
    expect(prompt.textContent).toBe('即発臨界 650');
    const rods = bars().querySelector('[data-part=rods]')!;
    const zero = number(rods, 'x') + number(rods, 'width');
    expect(across(prompt.querySelector('path')) - zero).toBeCloseTo((number(rods, 'width') * 650) / 4526, 1);
  });
});

/** 1 段の、縦の目盛りの字と場所から、画面の場所を値に戻す */
function readerOf(lane: Element): (y: number) => number {
  const marks = [...lane.querySelectorAll('g > text')].map((label) => [number(label, 'y'), read(label.textContent)] as const);
  const [[lowY, low], [highY, high]] = [marks[0]!, marks.at(-1)!];
  // 字の場所は、線より少し下。段の中では同じだけずれる
  const shift = lowY - pointsOf(lane.firstElementChild!.querySelector('path'))[0]![1]!;
  return (y) => low + ((high - low) * (y + shift - lowY)) / (highY - lowY);
}

describe('波形（UI-06）', () => {
  const VALUES = {
    power: (p: Player) => inspect(p.plant, p.shown.state).power / 3e7,
    neutron: (p: Player) => p.shown.state.neutron * 100,
    electric: (p: Player) => inspect(p.plant, p.shown.state).electric / 1e7,
    reactivity: (p: Player) => inspect(p.plant, p.shown.state).reactivity.total * 1e5,
    fuel: (p: Player) => p.shown.state.fuel - 273.15,
    water: (p: Player) => p.shown.state.water - 273.15,
    pressure: (p: Player) => p.shown.state.pressure / 1e6,
  } as const;

  it.each([
    ['power', [['power', 'neutron', 'electric'], ['reactivity']], ['定格を 100 とする（%）', '反応度の合計（pcm）']],
    ['heat', [['fuel'], ['water'], ['pressure']], ['燃料の平均の温度（℃）', '1 次系の平均の温度（℃）', '1 次系の圧力（MPa）']],
  ] as const)('%s: 同じ単位のものだけを 1 段に入れ、線の終わりが、いまの時刻と値を指す', (group, lanes, names) => {
    const stage = mount(plantFor('load-drop-1'), {}, { figure: 'wave', wave: group });
    stage.next();
    stage.step(1, 60, 60, 0.1);
    const shown = [...wave().querySelectorAll('[data-part=lane]')];
    expect(shown.map((lane) => [...lane.querySelectorAll('[data-line]')].map((line) => line.getAttribute('data-line')).sort())).toEqual(lanes.map((keys) => [...keys].sort()));
    expect([...wave().querySelectorAll('[data-part=lane-name]')].map(({ textContent }) => textContent)).toEqual(names);
    const now = across(wave().querySelector('[data-part=now]'));
    shown.forEach((lane, i) => {
      const toValue = readerOf(lane);
      for (const key of lanes[i]!) {
        const end = pointsOf(lane.querySelector(`[data-line=${key}]`)).at(-1)!;
        expect(end[0]).toBeCloseTo(now, 0);
        const height = Math.abs(toValue(0) - toValue(1)); // 1 ピクセルの値
        expect(Math.abs(toValue(end[1]!) - VALUES[key](stage.player)), key).toBeLessThan(height * 0.1);
      }
    });
    // 線の名前を、図の下に書く
    for (const key of lanes.flat()) expect(region('波形').textContent).toContain(text.wave.quantities[key]);
  });

  it('横軸は 1 分から始まり、組と長さを選べる。小さい図も同じ組と長さで、字を書かない。履歴は変わらない', () => {
    const stage = mount(plantFor('rod-out-1'), {}, { figure: 'wave' });
    stage.next();
    stage.step(1, 1);
    const { record } = stage.player;
    const times = (): string[] => [...wave().querySelectorAll('[data-part=time]')].map(({ textContent }) => textContent);
    const choices = (label: string): HTMLElement[] => within(screen.getByRole('group', { name: label })).getAllByRole('button');
    expect([times()[0], times().at(-1)]).toEqual(['0:00', '1:00']);
    expect(choices('横軸の長さ').map(({ textContent }) => textContent)).toEqual(['1 分', '10 分', '1 時間', '1 日']);
    for (const [i, last] of [[1, '10:00'], [2, '1:00:00'], [3, '24:00:00']] as const) {
      act(() => choices('横軸の長さ')[i]!.click());
      expect(times().at(-1)).toBe(last);
    }
    press('温度と圧力');
    expect(wave().getAttribute('aria-label')).toBe('波形: 温度と圧力（1 日）');
    press('系統図');
    expect([wave().getAttribute('aria-label'), textsIn(wave())]).toEqual(['波形: 温度と圧力（1 日）', []]);
    expect(screen.queryByRole('group', { name: '横軸の長さ' })).toBeNull();
    expect(stage.player.record).toBe(record);
  });

  it('横軸の長さを越えたら、いまの時刻が右の端に来る', () => {
    const stage = mount(plantFor('steady-1'), {}, { figure: 'wave' });
    const places = (): number[] => [across(wave().querySelector('[data-part=now]')), ...pointsOf(wave().querySelector('[data-line=power]')).map(([x]) => x!)];
    const left = places()[0]!;
    stage.step(1);
    const second = places()[0]! - left;
    stage.step(60);
    const right = places()[0]!;
    expect(right - left).toBeCloseTo(second * 60, 6);
    stage.step(60, 1);
    expect([places()[0], places()[1]]).toEqual([right, Math.round(left * 10) / 10]);
  });

  const markPlaces = (): number[] => [...wave().querySelectorAll('[data-part=mark]')].map(across);
  const markNames = (): string[] => [...wave().querySelectorAll('[data-part=mark-name]')].map(({ textContent }) => textContent);
  it('操作とスクラムの時刻に、印と名前を付ける。まだ起きていない側の記録では、同じ時刻でも付けない', () => {
    const stage = mount(plantFor('pump-stop-1'), {}, { figure: 'wave' });
    stage.next(); // 10 秒。操作は、まだ入っていない
    expect(markPlaces()).toEqual([]);
    const ten = across(wave().querySelector('[data-part=now]'));
    stage.next();
    expect(stage.player.record.state.scram?.reason).toBe('low-flow');
    const scrammed = across(wave().querySelector('[data-part=now]'));
    expect(markPlaces()).toEqual([Math.round(ten), Math.round(scrammed)]);
    expect(markNames()).toEqual(['操作・スクラム']);
    stage.run((p) => p.stepBack());
    expect(markPlaces()).toEqual([]);
    stage.run((p) => p.step());
    stage.step(60, 60);
    stage.run((p) => p.control({ load: 0.5 }));
    expect(markNames()).toEqual(['操作']); // 初めの 2 つは、左へ出ていった
    press('系統図');
    expect([markPlaces().length, markNames()]).toEqual([1, []]);
  });

  it('上限で捨てた記録の所は空白にして、わけを書く。横軸の外なら書かない（1B-07）', () => {
    const stage = mount(plantFor('rod-out-1'), { limit: 5 }, { figure: 'wave' });
    stage.next();
    stage.step(1, 1, 1);
    expect(region('波形').textContent).not.toContain('捨てられました');
    stage.step(1, 1);
    const { player } = stage;
    expect([player.oldest, player.recordAt(player.oldest).state.tick]).toEqual([2, 2200]);
    expect(region('波形').textContent).toContain('11 秒より前の記録は、上限で捨てられました。');
    const [left, now] = [across(wave().querySelector('[data-part=lane]')!.firstElementChild!.querySelector('path')), across(wave().querySelector('[data-part=now]'))];
    for (const line of wave().querySelectorAll('[data-line]')) {
      const places = pointsOf(line).map(([x]) => x!);
      expect(places[0]).toBeCloseTo(left + ((now - left) * 11) / 15, 0);
      expect(places.at(-1)).toBeCloseTo(now, 0);
    }
    stage.step(60, 60, 60, 60, 60);
    expect(player.oldest).toBe(7);
    expect(region('波形').textContent).not.toContain('捨てられました');
  });

  it('崩壊熱の説明は、崩壊熱を無しにしたときは書かない（1B-01）', () => {
    const note = '崩壊熱が残るので、熱出力は同じ割合では下がらない';
    mount(plantFor('steady-1'), {}, { figure: 'wave' });
    expect(region('波形').textContent).toContain(note);
    document.body.replaceChildren();
    mount(plantOf(changed((json) => (json.core.decayHeat = false))), {}, { figure: 'wave' });
    expect(region('波形').textContent).not.toContain('崩壊熱');
  });

  it('途中を見せている間、線は、いま見せている時刻まで伸びる', () => {
    const stage = mount(plantFor('rod-out-1'), {}, { figure: 'wave' });
    stage.next();
    setCalm(false);
    const places: number[] = [];
    act(() => button('Step ▶').click());
    while (stage.player.isBusy) {
      frame();
      const now = across(wave().querySelector('[data-part=now]'));
      expect(pointsOf(wave().querySelector('[data-line=power]')).at(-1)![0]).toBeCloseTo(now, 0);
      places.push(now);
    }
    expect(places.length).toBeGreaterThan(5);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(new Set(places).size).toBeGreaterThan(5);
  });
});

/** 値の欄の、名前と値 */
const values = (): Readonly<Record<string, string>> => Object.fromEntries([...region('詳しい値').querySelectorAll('dt')].map((name) => [name.textContent, name.nextElementSibling!.textContent]));

describe('値の欄（UI-08・5.10）', () => {
  it('この瞬間の値が、状態から別に換算した値と同じ', () => {
    for (const id of ['steady-1', 'load-drop-1', 'pump-stop-1'] as const) {
      const stage = mount(plantFor(id));
      stage.next();
      stage.next();
      stage.step(1, 60);
      const { plant, shown } = stage.player;
      const { state } = shown;
      const r = inspect(plant, state);
      const grouped = (value: number, n: number): string => (Number(Math.abs(value).toFixed(n)) === 0 ? 0 : value).toLocaleString('en-US', { minimumFractionDigits: n, maximumFractionDigits: n });
      expect(values()).toMatchObject({
        '燃料から水へ': `${grouped(r.fuelToWater / 1e6, 0)} MW`,
        '水から 2 次側へ': `${grouped(r.waterToSteam / 1e6, 0)} MW`,
        'タービンが使う熱': `${grouped(r.turbine / 1e6, 0)} MW`,
        '2 次系の弁から': `${grouped(r.dump / 1e6, 0)} MW`,
        '捨てる熱': `${grouped((r.turbine * (2 / 3) + r.dump) / 1e6, 0)} MW`,
        '効率（決めた値）': '33.3%',
        '炉心の入口': `${grouped(r.inlet - 273.15, 1)} ℃`,
        '炉心の出口': `${grouped(r.outlet - 273.15, 1)} ℃`,
        '2 次側の温度': `${grouped(state.steamSide - 273.15, 1)} ℃`,
        '1 次系の流量': `${grouped(state.flow * 100, 1)}%`,
        '加圧器の水': `${grouped(r.pressurizerWater, 1)} m³`,
      });
      document.body.replaceChildren();
    }
  });

  it('区間の熱の収支が、記録の値と同じ。書いた数を足すと、残りになる', () => {
    const stage = mount(plantFor('load-drop-1'));
    stage.next();
    for (const [length, digits] of [[0.1, 1], [1, 1], [600, 0]] as const) {
      stage.step(length);
      const { energy } = stage.player.record;
      const shown = values();
      const names = { fission: '核分裂で出た熱', decay: '崩壊熱', turbine: 'タービンが使った熱', dump: '2 次系の弁から逃げた熱', fuel: '燃料にたまった熱', water: '1 次系の水にたまった熱', steamSide: '2 次側にたまった熱', residual: '残り（計算の誤差）' } as const;
      for (const [key, name] of Object.entries(names) as [keyof typeof names, string][]) {
        const sign = key === 'turbine' || key === 'dump' ? -1 : 1;
        expect(shown[name], name).toMatch(/^([+−][\d,.]+|±0(\.0+)?) MJ$/);
        expect(Math.abs(read(shown[name]!) - (sign * energy![key]) / 1e6), name).toBeLessThanOrEqual(0.5 * 10 ** -digits + 1e-9);
      }
      const of = (key: keyof typeof names): number => read(shown[names[key]]!);
      expect(Math.abs(of('fission') + of('decay') + of('turbine') + of('dump') - of('fuel') - of('water') - of('steamSide') - of('residual'))).toBeLessThanOrEqual(4 * 10 ** -digits + 1e-9);
    }
    expect(region('詳しい値').textContent).toContain('この区間の熱の収支（11 秒 → 10 分 0 秒）');
  });

  it('始まりの状態、操作の記録、いちばん古い記録には、収支が無いわけを書く', () => {
    const stage = mount(plantFor('steady-1'), { limit: 3 });
    const none = '熱の収支がありません';
    expect(region('詳しい値').textContent).toContain(none);
    stage.step(1);
    expect(region('詳しい値').textContent).not.toContain(none);
    stage.run((p) => p.control({ load: 0.9 }));
    expect(region('詳しい値').textContent).toContain(none);
    stage.step(1, 1, 1);
    stage.run((p) => p.seek(p.oldest));
    expect(region('詳しい値').textContent).toContain('この記録より前は、上限で捨てられました。');
  });

  it('自動スクラムの条件を、定義の値で書く。切ってあれば、そう書く（PHY-10）', () => {
    const stage = mount(plantFor('steady-1'));
    expect(region('詳しい値').textContent).toContain('核分裂の出力が 118% を超える。1 次系の圧力が 16.55 MPa を超えるか、12.96 MPa を下回る。流量が 90% を下回る。');
    expect(region('詳しい値').textContent).not.toContain('切ってあります');
    stage.run((p) => p.control({ autoScram: false }));
    expect(region('詳しい値').textContent).toContain('いまは、自動スクラムを切ってあります。');
  });
});

describe('履歴の欄と、「直前へ」（UI-08・UI-09）', () => {
  const items = (): string[] => within(region('詳しい値')).queryAllByRole('listitem').map(({ textContent }) => textContent);

  it('まだ入っていない予定の操作を、終わりに書く。入ったら、できごとになる（Q11）', () => {
    const stage = mount(plantFor('rod-out-1'), {}, { tab: 'history' });
    expect(region('詳しい値').textContent).toContain('残っている記録に、できごとはありません。');
    expect(items()).toEqual(['10 秒制御棒 20% → 17% の予定']);
    stage.next();
    expect(items()).toEqual(['10 秒制御棒 20% → 17% の予定']); // 着いただけでは、入らない
    stage.step(1);
    expect(items()).toEqual(['10 秒予定の操作: 制御棒 20% → 17%']);
    stage.step(60);
    expect(items()).toEqual(['10 秒予定の操作: 制御棒 20% → 17%', '15.7 秒制御棒が目標に着いた（17%）']);
    // 戻っても、残っている記録のできごとは消えない
    stage.run((p) => p.seek(0));
    expect(items()).toHaveLength(2);
  });

  it('手の操作とスクラムは、そのときの値を添えて並べる。押すと、その記録へ移る', () => {
    const stage = mount(plantFor('pump-stop-1'), {}, { tab: 'history' });
    stage.step(1);
    stage.run((p) => p.control({ load: 0.95 }));
    stage.next();
    stage.next();
    stage.step(1);
    expect(items()).toEqual(['1 秒操作: 負荷 100% → 95%', '10 秒予定の操作: ポンプ 入 → 切', '11.13 秒スクラム: 流量が低すぎる（流量 90.0%）']);
    const pressed = (i: number): HTMLElement => within(region('詳しい値')).getAllByRole('listitem')[i]!.querySelector('button')!;
    for (const [i, tick] of [[2, 2226], [0, 200], [1, 2226]] as const) {
      act(() => pressed(i).click());
      expect(stage.player.record.state.tick).toBe(tick);
      expect(pressed(i).getAttribute('aria-current')).toBe('true');
    }
    expect(stage.player.latest).toBe(5);
  });

  it('スクラムの後に来る予定の制御棒は、入らないと書く（STP-08）', () => {
    const plant = plantOf(changed((json) => (json.schedule = [{ at: 10, set: { rod: 17, load: 50 } }, { at: 20, set: { load: 40 } }])));
    const stage = mount(plant, {}, { tab: 'history' });
    expect(items()).toEqual(['10 秒制御棒 20% → 17%、負荷 100% → 50% の予定', '20 秒負荷 50% → 40% の予定']);
    stage.run((p) => p.control({ scram: true }));
    expect(items()).toEqual(['0 秒スクラム: 手動', '10 秒制御棒 17%、負荷 100% → 50% の予定（スクラムの後なので、制御棒は入りません）', '20 秒負荷 50% → 40% の予定']);
    stage.next();
    stage.step(1);
    expect(items()[1]).toBe('10 秒予定の操作: 制御棒 17%、負荷 100% → 50%（スクラムの後なので、制御棒は入れていません）');
  });

  it('できごとが多いときは、新しい 200 件を出し、古いものはボタンで足す', () => {
    const stage = mount(plantFor('steady-1'), {}, { tab: 'history' });
    act(() => {
      for (let count = 0; count < 430; count += 1) stage.player.control({ load: (500 - count) / 1000 });
    });
    stage.run((p) => p.setSpeed(1));
    expect(items()).toHaveLength(200);
    expect([items()[0], items().at(-1)]).toEqual(['0 秒操作: 負荷 27.1% → 27%', '0 秒操作: 負荷 7.2% → 7.1%']);
    press('もっと古い 200 件も出す');
    press('もっと古い 30 件も出す');
    expect(items()).toHaveLength(430);
    expect(items()[0]).toBe('0 秒操作: 負荷 100% → 50%');
    expect(screen.queryByRole('button', { name: /もっと古い/ })).toBeNull();
  });

  it('「直前へ」は、無ければ押せない。押すと、いちばん近いできごとの 1 つ前へ移る', () => {
    const plant = plantOf(changed((json) => (json.schedule = [{ at: 10, set: { load: 10, autoScram: false } }])));
    const stage = mount(plant);
    const names = ['スクラムの直前へ', '逃がし弁が開く直前へ', '範囲の端の直前へ'];
    expect(names.map(isOff)).toEqual([true, true, true]);
    expect(button(names[1]!).title).toBe('いまより前の、残っている記録には、ありません。');
    for (let count = 0; count < 5; count += 1) stage.next();
    const { player } = stage;
    const opened = player.notes.filter(({ what }) => what.kind === 'relief-open').map(({ position }) => position);
    expect(opened.length).toBeGreaterThan(1);
    expect(names.map(isOff)).toEqual([true, false, true]);
    for (const position of [...opened].reverse()) {
      expect(button(names[1]!).title).toMatch(/^いまより前で、いちばん近いものの、1 つ前の記録（.+）へ移ります。$/);
      press(names[1]!);
      expect(player.record.position).toBe(position - 1);
    }
    expect(isOff(names[1]!)).toBe(true);
    stage.run((p) => p.seek(p.latest));
    stage.run((p) => p.control({ scram: true }));
    press(names[0]!);
    expect([player.record.state.scram, player.record.position]).toEqual([null, player.latest - 1]);
  });
});
