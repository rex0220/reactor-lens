import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inspect, type ReadingsOf } from '../../src/engine';
import { SAMPLE_IDS } from '../../src/samples';
import { TEXTS } from '../../src/text';
import { widthOf } from '../../src/ui/panels/chart';
import type { Player } from '../../src/ui/model/player';
import { button, checkbox, choose, figure, history, isOff, meter, parts, pass, press, region, settle, show, slide, slider } from './page';
import { setCalm } from './setup';
import { dashFor } from '../../src/ui/model/plant';
import { across, bars, mount, number, plantFor, pointsOf, readerOf, textsIn, values, wave } from './stage';

// 沸騰水型の画面（UI-17〜21・23。設計書 7.8）。画面の数と形を、再生の状態から、ここで別に求めた値と比べる

const { ja, en } = TEXTS;
const now = ({ plant, shown }: Player<'bwr'>): ReadingsOf<'bwr'> => inspect(plant, shown.state);
const next = (): void => {
  press('次のできごとまで');
  settle();
};
const step = (length: string): void => {
  press(length);
  press('Step ▶');
  settle();
};
const open = (...args: Parameters<typeof choose>): void => {
  setCalm(true);
  show();
  choose(...args);
};
const attribute = (element: Element | null | undefined, name: string): string | null | undefined => element?.getAttribute(name);

describe('実験を選ぶ欄（UI-17）', () => {
  it('炉型で分け、選んだ実験の炉型の名前を、読み上げの名前と、大きい図の説明の先頭に出す', () => {
    show();
    const select = screen.getByRole<HTMLSelectElement>('combobox');
    const groups = [...select.querySelectorAll('optgroup')].map((group) => [group.label, [...group.querySelectorAll('option')].map(({ value }) => value)]);
    expect(groups).toEqual([['加圧水型', [...SAMPLE_IDS.pwr]], ['沸騰水型', [...SAMPLE_IDS.bwr]]]);
    const names = (): unknown[] => [screen.getByRole('combobox', { name: /^実験/ }).closest('label')!.firstElementChild!.nextElementSibling!.textContent, document.querySelector('.figure-note [aria-hidden=true]')!.textContent];
    expect(names()).toEqual(['加圧水型', '加圧水型']);
    screen.getByRole('combobox', { name: '実験 加圧水型' });
    choose('bwr-flow-1');
    screen.getByRole('combobox', { name: '実験 沸騰水型' });
    expect(names()).toEqual(['沸騰水型', '沸騰水型']);
    press('English');
    screen.getByRole('combobox', { name: `${en.sample} BWR` });
    expect([...select.querySelectorAll('optgroup')].map(({ label }) => label)).toEqual([en.types.pwr.group, en.types.bwr.group]);
  });
});

describe('系統図（UI-18）', () => {
  const rods = (): number[] => parts('rod').map((rod) => number(rod, 'y'));
  const isOpen = (name: string): string | null | undefined => attribute(parts(name)[0], 'data-open');

  it('棒は下から入る。15% なら、炉心の下から 15% の所に上の端がある。スクラムすると、全部入る', () => {
    open('bwr-steady-1');
    const core = parts('core')[0]!;
    const [top, height] = [number(core, 'y'), number(core, 'height')];
    expect(rods()).toHaveLength(5);
    for (const y of rods()) expect(y).toBeCloseTo(top + height * 0.85, 9);
    expect(figure().getAttribute('aria-label')).toBe('系統図、制御棒 挿入 15%、泡の割合 35.4%、再循環ポンプ 流量 100%、タービンの弁 開き 100.0%、逃がし弁 閉');
    press('スクラム');
    step('1 分');
    for (const y of rods()) expect(y).toBeCloseTo(top, 9);
    expect(figure().getAttribute('aria-label')).toContain('制御棒 挿入 100%');
  });

  it('泡の丸の面積と、弁の板の高さが、いま見せている状態の値と同じ', () => {
    const stage = mount(plantFor('bwr-flow-1'));
    const check = (): void => {
      const { void: share, valve, flow } = now(stage.player);
      const circles = [...parts('bubbles')[0]!.querySelectorAll('circle')];
      const core = parts('core')[0]!;
      const area = circles.reduce((sum, circle) => sum + Math.PI * number(circle, 'r') ** 2, 0) / (number(core, 'width') * number(core, 'height'));
      expect(Math.abs(area - share)).toBeLessThan(0.0002);
      expect(number(parts('gate')[0]!, 'height')).toBeCloseTo(18 * (1 - valve / 1.1), 9);
      expect(figure().getAttribute('aria-label')).toContain(`泡の割合 ${(share * 100).toFixed(1)}%、再循環ポンプ 流量 ${(flow * 100).toFixed(0)}%`);
    };
    check();
    stage.next();
    stage.step(1, 1, 1, 60);
    expect(now(stage.player).flow).toBe(0.6);
    check();
    // 水面は動かさない
    expect(attribute(parts('surface')[0], 'd')).toBe('M125 118H255');
  });

  it('弁を絞ると、復水器への弁と逃がし弁が開き、流れの印が出る。給水の印は、圧力容器を出る蒸気の印と同じ', () => {
    const dashes = (): Readonly<Record<string, readonly [string | null, string | null]>> => Object.fromEntries(parts('marks').map((mark) => [mark.getAttribute('d')!, [mark.getAttribute('stroke-dasharray'), mark.getAttribute('stroke-dashoffset')]]));
    const [out, feed, relief, bypass] = ['M190 34V18H302', 'M574 258V300H470V150H258', 'M302 18V54', 'M504 18V232H534'] as const;
    const stage = mount(plantFor('bwr-valve-1'));
    /** 図の印と弁を、状態と比べる */
    const check = (): readonly [isBypassed: boolean, isRelieved: boolean] => {
      const reading = now(stage.player);
      const [isBypassed, isRelieved] = [reading.bypass > 0, reading.relief > 0];
      const all = dashes();
      expect([isOpen('bypass'), isOpen('relief'), all[bypass] !== undefined, all[relief] !== undefined]).toEqual([String(isBypassed), String(isRelieved), isBypassed, isRelieved]);
      expect(all[feed]).toEqual(all[out]);
      const dash = (mark: readonly [string | null, string | null] | undefined): number => Number(mark?.[0]?.split(' ')[0] ?? 0);
      const [through, away] = [(reading.turbine + reading.bypass) / 3e9, reading.relief / 3e9];
      expect(dash(all[out])).toBeCloseTo(dashFor(through + away), 9);
      expect(dash(all[relief])).toBeCloseTo(dashFor(away), 9);
      return [isBypassed, isRelieved];
    };
    expect(check()).toEqual([false, false]);
    expect(dashes()[out]).toBeDefined();
    // スクラムすると、蒸気は復水器へ行く。自動スクラムを切って弁を 80% に絞れば、逃がし弁が開く
    stage.next();
    stage.next();
    let [bypassed, relieved] = [false, false];
    for (let i = 0; i < 60; i += 1) {
      stage.step(1);
      bypassed ||= check()[0];
    }
    stage.run((p) => p.reset());
    stage.run((p) => p.control({ autoScram: false, valve: 0.8 }));
    for (let i = 0; i < 60 && !relieved; i += 1) {
      stage.step(1);
      relieved = check()[1];
    }
    stage.step(1); // もう少し開く
    check();
    expect([bypassed, relieved]).toEqual([true, true]);
  });

  it('開き始めの逃がし弁を、「0%」と書かない。字を省く小さい図でも、読み上げでも（3E-02）', () => {
    const stage = mount(plantFor('bwr-steady-1'));
    const label = (): string => figure().getAttribute('aria-label')!.split('逃がし弁 ')[1]!;
    const shown = (): string => figure().querySelector('[data-part=label-relief], [data-label=relief]')?.textContent ?? textsIn(figure()).join(' ');
    expect(label()).toBe('閉');
    stage.run((p) => p.control({ autoScram: false, valve: 0.8 }));
    stage.next();
    expect([now(stage.player).relief > 0, isOpen('relief'), label()]).toEqual([true, 'true', '開き 1% 未満']);
    expect(shown()).toMatch(/<1%|1% 未満/);
    stage.step(1, 1);
    expect(label()).toMatch(/^開き [1-9]\d?%$/);
  });

  it('圧力の調整を切った弁には、「固定」と書く', () => {
    // 名前まで書ける大きさにする
    vi.stubGlobal('ResizeObserver', class {
      constructor(readonly tell: () => void) {}
      observe(): void {
        this.tell();
      }
      disconnect(): void {}
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 640));
    open('bwr-steady-1');
    expect(textsIn(figure())).toContain('開き 100.0%');
    expect(textsIn(figure())).not.toContain('固定');
    fireEvent.click(checkbox('圧力の調整'));
    expect(textsIn(figure())).toContain('固定');
    expect(figure().getAttribute('aria-label')).toContain('タービンの弁 開き 100.0% 固定');
    press('English');
    expect(textsIn(screen.getByRole('img', { name: new RegExp(`^${en.figures.names.plant}`) }))).toContain('fixed');
  });
});

describe('操作の欄（UI-21、STP-15）', () => {
  beforeEach(() => open('bwr-steady-1'));
  const VALVE = 'タービンの弁';
  const { regulated, scrammedValve, regulatorNote, scramNote } = ja.bwr.controls;

  it('加圧水型の操作は無く、見せる名前は短い。読み上げの名前は、長いほう', () => {
    for (const name of ['負荷', 'ポンプの回転']) expect(screen.queryByRole('slider', { name })).toBeNull();
    expect([screen.queryByRole('checkbox', { name: 'ポンプ' }), screen.queryByRole('textbox', { name: /ホウ素/ })]).toEqual([null, null]);
    expect([slider('再循環の流量'), slider(VALVE)].map((each) => each.closest('label')!.firstChild!.textContent)).toEqual(['流量', '弁']);
    // 見える名前は、読み上げの名前に含まれる（2 つの言語とも）
    for (const { bwr } of [ja, en]) for (const key of ['flow', 'valve'] as const) expect(bwr.controls.names[key].toLowerCase()).toContain(bwr.controls.short[key].toLowerCase());
    const range = (name: string): unknown[] => [slider(name).min, slider(name).max, slider(name).step, slider(name).getAttribute('aria-valuetext')];
    expect([range('制御棒'), range('再循環の流量'), range(VALVE)]).toEqual([['0', '100', '0.5', '15%'], ['60', '102', '1', '100%'], ['0', '110', '1', '100.0%']]);
    expect(button('スクラム').title).toBe(scramNote);
  });

  it('圧力の調整が入っていれば、弁のつまみは押せず、わけを添える。切ると、いまの開きから、キーボードでも動かせる', () => {
    expect([slider(VALVE).disabled, slider(VALVE).getAttribute('aria-description'), checkbox('圧力の調整').checked, checkbox('圧力の調整').getAttribute('aria-description')]).toEqual([true, regulated, true, regulatorNote]);
    fireEvent.click(checkbox('圧力の調整'));
    expect([slider(VALVE).disabled, slider(VALVE).getAttribute('aria-description'), checkbox('圧力の調整').checked, slider(VALVE).getAttribute('aria-valuetext')]).toEqual([false, null, false, '100%']);
    expect(history()).toBe('0 秒、1 / 1');
    slide(VALVE, 95);
    expect(slider(VALVE).getAttribute('aria-valuetext')).toBe('95%');
    pass(30);
    expect(history()).toBe('0 秒、2 / 2');
    step('1 秒');
    fireEvent.click(checkbox('圧力の調整'));
    expect([slider(VALVE).disabled, checkbox('圧力の調整').checked]).toEqual([true, true]);
  });

  it('調整が動かしている間、つまみは、図と同じ、いまの開きを見せる', () => {
    choose('bwr-flow-1');
    next();
    step('1 秒');
    step('1 秒');
    const written = slider(VALVE).getAttribute('aria-valuetext')!;
    expect(written).toMatch(/^\d+\.\d%$/);
    expect(written).not.toBe('100.0%');
    expect(figure().getAttribute('aria-label')).toContain(`タービンの弁 開き ${written}`);
  });

  it('スクラムの後は、棒・弁・圧力の調整を動かせない。流量は動かせる。わけも書く', () => {
    fireEvent.click(checkbox('圧力の調整'));
    press('スクラム');
    const { scrammed } = ja.controls;
    expect([slider('制御棒'), slider(VALVE), checkbox('圧力の調整')].map((each) => [each.disabled, each.getAttribute('aria-description')])).toEqual([[true, scrammed], [true, scrammedValve], [true, scrammed]]);
    expect([checkbox('圧力の調整').checked, slider('再循環の流量').disabled, isOff('スクラム')]).toEqual([true, false, true]);
    slide('再循環の流量', 60);
    pass(30);
    expect(slider('再循環の流量').getAttribute('aria-valuetext')).toBe('60%');
    expect(history()).toBe('0 秒、3 / 3');
  });
});

describe('計測と、値の欄（UI-20）', () => {
  it('圧力は 3 桁。加圧水型の 2 つの代わりに、原子炉の圧力と、泡の割合', () => {
    open('bwr-steady-1');
    expect([...region('計測').querySelectorAll('dt')].map(({ textContent }) => textContent)).toEqual([ja.meters.power, ja.meters.electric, ja.meters.reactivity, ja.meters.fuel, '原子炉の圧力', '泡の割合']);
    expect([meter('原子炉の圧力'), meter('泡の割合')[0], meter(ja.meters.fuel)]).toEqual([['7.030 MPa', ja.meters.pressureNote('7.030 MPa')], '35.4%', ['700 ℃', '定格 700 ℃']]);
    choose('steady-1');
    expect(meter(ja.meters.pressure)[0]).toBe('15.50 MPa');
  });

  it('いまの値と、熱の収支が、状態から別に換算した値と同じ。収支の合計は、核分裂と崩壊熱の合計になる', () => {
    const stage = mount(plantFor('bwr-valve-1'), {}, { tab: 'values' });
    expect(region('詳しい値').textContent).toContain(ja.bwr.reactivity.noSlow);
    const share = (value: number): string => `${(value * 100).toFixed(1)}%`;
    const mega = (watts: number): string => `${Math.round(watts / 1e6).toLocaleString('en-US').replace('-', '−')} MW`;
    /** 値の欄を、状態と比べる。区間に逃げた熱を返す */
    const check = (): readonly [bypass: number, relief: number] => {
      const reading = now(stage.player);
      const found = values();
      expect(found).toMatchObject({
        'タービンの弁の開き': share(reading.valve), '圧力の調整の目標の開き': share(reading.valveGoal), '再循環の流量': '100.0%', '炉心の出口の、蒸気の割合（重さ）': share(reading.exitQuality), '釣り合いの泡の割合': share(reading.balancedVoid),
        '蒸気から水へ': mega(reading.steamToWater), '復水器への弁から': mega(reading.bypass), '逃がし弁から': mega(reading.relief),
      });
      const joules = (name: string): number => Number(found[name]!.replace('−', '-').replace(/[+±,]|\s*MJ/g, ''));
      const { fission, decay, turbine, bypass, relief, fuel, steam, water } = stage.player.record.energy!;
      const pairs = [[ja.values.fission, fission], [ja.values.decay, decay], [ja.values.usedByTurbine, -turbine], ['復水器への弁から逃げた熱', -bypass], ['逃がし弁から逃げた熱', -relief], [ja.values.storedInFuel, fuel], ['蒸気にたまった熱', steam], ['水にたまった熱', water]] as const;
      for (const [name, value] of pairs) expect(Math.abs(joules(name) - value / 1e6), name).toBeLessThan(0.51);
      expect(Math.abs(fission + decay - turbine - bypass - relief - fuel - steam - water)).toBeLessThan((fission + decay) * 1e-9);
      return [bypass, relief];
    };
    // 初めは、蒸気の一部が、逃がし弁へ行く。スクラムの後は、復水器への弁へ行く
    stage.run((p) => p.control({ autoScram: false, valve: 0.8 }));
    for (let i = 0; i < 60 && now(stage.player).relief === 0; i += 1) stage.step(1);
    stage.step(1);
    const [none, relieved] = check();
    expect([none, relieved > 1e6]).toEqual([0, true]);
    stage.run((p) => p.reset());
    stage.run((p) => p.control({ scram: true }));
    stage.step(60, 60);
    const [bypassed, nothing] = check();
    expect([bypassed > 1e6, nothing]).toEqual([true, 0]);
    expect(region('詳しい値').textContent).toContain('自動スクラムの条件: 核分裂の出力が 118% を超える。原子炉の圧力が 7.290 MPa を超える。');
  });
});

describe('反応度と波形（UI-19）', () => {
  it('反応度は 4 行。泡の棒は、泡の反応度の大きさ', () => {
    const stage = mount(plantFor('bwr-flow-1'), {}, { figure: 'reactivity' });
    stage.next();
    stage.step(1, 1, 1);
    const { reactivity } = now(stage.player);
    const list = [...bars().querySelectorAll('rect')].map((bar) => bar.getAttribute('data-part'));
    expect(list).toEqual(['rods', 'doppler', 'void', 'total']);
    const grid = [...bars().querySelectorAll('g > path')].filter((path) => /^M[\d.]+ [\d.]+V/.test(path.getAttribute('d')!) && path.getAttribute('stroke-dasharray') === null).slice(0, 5).map(across);
    const width = Number(textsIn(bars())[4]!.replace(/[+,]/g, ''));
    for (const part of ['doppler', 'void', 'total'] as const) {
      const bar = bars().querySelector(`[data-part=${part}]`)!;
      expect(number(bar, 'width'), part).toBeCloseTo(Math.max(((grid[4]! - grid[2]!) * Math.abs(reactivity[part]) * 1e5) / width, 1), 4);
      expect(reactivity[part] > 0 ? number(bar, 'x') : number(bar, 'x') + number(bar, 'width'), part).toBeCloseTo(grid[2]!, 4);
    }
    expect(bars().getAttribute('aria-label')).toContain('、泡 −');
    expect(region('反応度').textContent).toContain(ja.bwr.reactivity.noSlow);
  });

  it('「温度・圧力・泡」は 4 段。線の右端が、いまの値。色は 4 つとも違う', () => {
    const stage = mount(plantFor('bwr-flow-1'), {}, { figure: 'wave', wave: 'heat', span: 60 });
    const choices = within(screen.getByRole('group', { name: '波形に出す値' })).getAllByRole('button').map(({ textContent }) => textContent);
    expect(choices).toEqual(['出力と反応度', '温度・圧力・泡']);
    stage.next();
    stage.step(60);
    const lanes = [...wave().querySelectorAll('[data-part=lane]')];
    const lines = lanes.map((lane) => [...lane.querySelectorAll('[data-line]')].map((line) => line.getAttribute('data-line')));
    expect(lines).toEqual([['fuel'], ['pressure'], ['void'], ['flow']]);
    expect([...wave().querySelectorAll('[data-part=lane-name]')].map(({ textContent }) => textContent)).toEqual([ja.wave.lane(ja.wave.quantities.fuel, '℃'), '原子炉の圧力（MPa）', '泡の割合（%）', '再循環の流量（%）']);
    const { fuel, pressure, void: share, flow } = now(stage.player);
    const wants = [fuel - 273.15, pressure / 1e6, share * 100, flow * 100];
    lanes.forEach((lane, i) => {
      const toValue = readerOf(lane);
      const end = pointsOf(lane.querySelector('[data-line]')).at(-1)!;
      expect(end[0]).toBeCloseTo(across(wave().querySelector('[data-part=now]')), 0);
      expect(Math.abs(toValue(end[1]!) - wants[i]!), lines[i]!.join()).toBeLessThan(Math.abs(toValue(0) - toValue(1)) * 0.1);
    });
    expect(new Set([...wave().querySelectorAll('[data-line]')].map((line) => line.getAttribute('stroke'))).size).toBe(4);
    expect(document.querySelector('.figure-note')!.textContent).toContain(`沸騰水型${ja.wave.quantities.fuel}原子炉の圧力泡の割合再循環の流量`);
    expect(wave().getAttribute('aria-label')).toBe('波形: 温度・圧力・泡（1 分）');
  });

  it('スクラムの後の「出力と反応度」でも、縦の目盛りの字が、左にはみ出さない。加圧水型の欄の幅は、いままでのまま（3E-04）', () => {
    const edge = (): number => Number(/^M([\d.]+) /.exec(attribute(wave().querySelector('[data-part=lane] g > path'), 'd')!)![1]);
    const labels = (): Element[] => [...wave().querySelectorAll('[data-part=lane] g > text')];
    const stage = mount(plantFor('bwr-steady-1'), {}, { figure: 'wave', span: 60 });
    const font = number(wave(), 'font-size');
    expect(edge()).toBeCloseTo(widthOf('−10,000', font) + 7, 6);
    stage.run((p) => p.control({ scram: true }));
    stage.step(1, 1, 1, 1, 1, 1);
    expect(labels().map(({ textContent }) => textContent)).toContain('−10,000');
    for (const label of labels()) expect(number(label, 'x') - widthOf(label.textContent, font), label.textContent).toBeGreaterThan(0);
    cleanup();
    mount(plantFor('steady-1'), {}, { figure: 'wave', span: 60 });
    expect(edge()).toBeCloseTo(font * 4.1, 6);
  });

  it('炉型を替えても、同じ組がある間は波形の組を保つ。キセノンの組からは、「出力と反応度」に戻る', () => {
    show();
    press('波形');
    press('温度と圧力');
    choose('bwr-steady-1');
    expect(wave().getAttribute('aria-label')).toContain('温度・圧力・泡');
    choose('steady-1');
    expect(wave().getAttribute('aria-label')).toContain('温度と圧力');
    choose('xenon-pit-1');
    press('キセノン');
    choose('bwr-steady-1');
    expect(wave().getAttribute('aria-label')).toContain('出力と反応度');
  });
});

describe('組み替え・標準と違う値・前と後・履歴（UI-11・21・23）', () => {
  const changes = (): string[] => [...region('標準と違う値').querySelectorAll('[data-change]')].map((each) => each.getAttribute('data-change')!);
  const field = (name: string): HTMLInputElement => within(region('詳しい値')).getByRole<HTMLInputElement>('textbox', { name });
  const rebuild = (written: string): void => {
    fireEvent.change(field('ボイド係数'), { target: { value: written } });
    press(ja.rebuild.apply);
    settle();
  };
  /** 前と後の表の、名前と 3 つの数 */
  const table = (): Readonly<Record<string, readonly string[]>> => Object.fromEntries([...region('詳しい値').querySelectorAll('tbody tr')].map((row) => [row.querySelector('th')!.textContent, [...row.querySelectorAll('td')].map(({ textContent }) => textContent)]));

  it('組み替えるのは、ドップラーの係数とボイド係数。正にすると、仮の原子炉だと断る', () => {
    open('bwr-steady-1');
    press('組み替え');
    expect(within(region('詳しい値')).getAllByRole('textbox').map((each) => (each as HTMLInputElement).labels![0]!.textContent)).toEqual(['ドップラーの係数', 'ボイド係数']);
    expect(region('詳しい値').textContent).toContain('−150〜100');
    fireEvent.change(field('ボイド係数'), { target: { value: '101' } });
    expect([field('ボイド係数').getAttribute('aria-invalid'), isOff(ja.rebuild.apply)]).toEqual(['true', true]);
    const { positive } = ja.bwr;
    rebuild('-50');
    expect([changes(), region('標準と違う値').textContent.includes(positive)]).toEqual([['void'], false]);
    rebuild('0.1');
    expect([changes(), region('標準と違う値').textContent.includes(positive)]).toEqual([['void'], true]);
    // 標準に戻すと、断りも消える
    fireEvent.click(within(region('標準と違う値')).getByRole('button'));
    settle();
    expect([changes(), region('標準と違う値').textContent.includes(positive)]).toEqual([[], false]);
  });

  it('正のボイド係数の実験を開くと、断りと、標準と違う値が、初めから出ている', () => {
    open('bwr-void-1');
    expect(region('標準と違う値').textContent).toContain(ja.bwr.positive);
    press('English');
    expect(screen.getByRole('region', { name: en.changes.title }).textContent).toContain(en.bwr.positive);
  });

  it('いまの操作の値も並べ、1 つずつ標準に戻せる。スクラムの後の棒は戻せず、弁は調整に戻っている', () => {
    open('bwr-steady-1');
    fireEvent.click(checkbox('圧力の調整'));
    slide('再循環の流量', 80);
    pass(30);
    expect(changes()).toEqual(['flow', 'valve']);
    expect(region('標準と違う値').textContent).toContain('タービンの弁 100%');
    fireEvent.click(within(region('標準と違う値')).getByRole('button', { name: /タービンの弁/ }));
    expect([changes(), checkbox('圧力の調整').checked]).toEqual([['flow'], true]);
    press('スクラム');
    expect(changes()).toEqual(['rod', 'flow']);
    expect(within(region('標準と違う値')).getAllByRole('button').map((each) => each.getAttribute('aria-disabled'))).toEqual(['true', null]);
  });

  it('前と後の行。圧力は 3 桁で、水の温度と、沸騰までの余裕は無い', () => {
    open('bwr-flow-1');
    press('前と後');
    next();
    step('1 分');
    const rows = table();
    expect(Object.keys(rows)).toEqual(['熱出力（%）', '発電（MWe）', '反応度: 制御棒（pcm）', '反応度: ドップラー（pcm）', '反応度: 泡（pcm）', `${ja.compare.quantities.fuel}（℃）`, '原子炉の圧力（MPa）', '泡の割合（%）', '再循環の流量（%）', 'タービンの弁の開き（%）']);
    expect(rows['再循環の流量（%）']).toEqual(['100.0', '60.0', '−40.0']);
    expect(rows['原子炉の圧力（MPa）']![0]).toMatch(/^7\.\d{3}$/);
    expect(rows['泡の割合（%）']!.slice(0, 2)).toEqual(['35.4', meter('泡の割合')[0].replace('%', '')]);
    // 組み替えの前と後。同じ時刻で比べる
    press('組み替え');
    rebuild('-120');
    next();
    step('1 分');
    press('前と後');
    press(ja.compare.names.rebuild);
    pass(5);
    const both = table();
    expect(both['ボイド係数（pcm/%）']).toEqual(['−100', '−120', '']);
    expect(both['再循環の流量（%）']).toEqual(['60.0', '60.0', '±0.0']);
  });

  it('履歴に、操作とできごとを、値と一緒に並べる', () => {
    open('bwr-flow-1');
    next();
    step('1 分');
    fireEvent.click(checkbox('圧力の調整'));
    press('履歴');
    const written = region('詳しい値').textContent;
    for (const each of ['圧力の調整 入 → 切、タービンの弁 ', '再循環の流量 100% → 60%', '再循環の流量が目標に着いた（60%）']) expect(written).toContain(each);
    expect(document.body.textContent).not.toMatch(/undefined|NaN|\[object/);
  });
});
