import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { rodShare } from '../../src/engine/constants';
import { inspect, type Readings, readRodControl } from '../../src/engine/pwr-only';
import { SAMPLE_IDS, type SampleId } from '../../src/samples';
import { TEXTS } from '../../src/text';
import { widthOf } from '../../src/ui/panels/chart';
import { AUTO_SAMPLE_IDS } from '../helpers';
import type { Player } from '../pwr';
import { go, partOf, play, swap, written } from '../share-tools';
import { button, checkbox, choose, figure as plantFigure, history as records, isOff, meter, pass, press, region, settle, show, slide, slider } from './page';
import { setCalm } from './setup';
import { across, mount, number, plantFor, pointsOf, read, readerOf, textsIn, values, wave } from './stage';

// 制御棒の自動の調整の 2 つの実験の画面（UI-29・30・32。設計書 9.8）。画面の数と形を、再生の状態から、ここで別に求めた値と比べる

const { ja, en } = TEXTS;
const [STEP, NIGHT] = AUTO_SAMPLE_IDS;
const SWITCH = '制御棒の自動の調整';
const others = [...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr].filter((id) => id !== STEP && id !== NIGHT);
const open = (sample: SampleId): void => {
  setCalm(true);
  show();
  choose(sample);
};
const next = (times = 1): void => {
  for (let i = 0; i < times; i += 1) {
    press('次のできごとまで');
    settle();
  }
};
const step = (length: string, times = 1): void => {
  press(length);
  for (let i = 0; i < times; i += 1) {
    press('Step ▶');
    settle();
  }
};
const toggle = (name: string): void => {
  fireEvent.click(checkbox(name));
  settle();
};
/** つまみを動かして、記録になるまで待つ */
const turn = (name: string, value: number): void => {
  slide(name, value);
  settle();
};
/** 共有 URL から開く */
const openShared = (sample: SampleId, player: Player): void => {
  history.replaceState(null, '', `#${written(sample, player)}`);
  setCalm(true);
  show();
};
const group = (label: string): HTMLElement => screen.getByRole('group', { name: label });
const choices = (label: string): string[] => within(group(label)).getAllByRole('button').map(({ textContent }) => textContent);
const isPressed = (label: string): string[] => within(group(label)).getAllByRole('button').filter((each) => each.getAttribute('aria-pressed') === 'true').map(({ textContent }) => textContent);
/** 操作の欄の、いまの負荷の字。無ければ null */
const loadNow = (): string | null => document.querySelector('[data-part=load-now]')?.textContent ?? null;
/** 朝に戻して、棒が抜ききった所。8 時間ぶんの計算を、1 回で済ませる */
const pulled = (() => {
  const player = play(NIGHT);
  for (let i = 0; i < 3; i += 1) {
    player.nextEvent();
    while (player.isBusy) player.advance(1 / 64, () => true);
  }
  return player as unknown as Player;
})();

describe('実験を選ぶ欄と、操作の欄（UI-32・STP-19・P108）', () => {
  it('加圧水型の終わりに、2 つある。負荷のつまみは 15〜100%。ほかの実験に戻すと、0〜110%', () => {
    open(STEP);
    const [pwr] = document.querySelectorAll('optgroup');
    expect([...pwr!.querySelectorAll('option')].slice(-2).map(({ textContent, value }) => [value, textContent])).toEqual([[STEP, '自動で温度を合わせる'], [NIGHT, '夜に下げて、朝に戻す']]);
    const load = (): unknown[] => [slider('負荷').min, slider('負荷').max, slider('負荷').step, slider('負荷').getAttribute('aria-valuetext')];
    expect(load()).toEqual(['15', '100', '1', '100%']);
    choose('steady-1');
    expect(load()).toEqual(['0', '110', '1', '100%']);
  });

  it('実験の名前は、いままでの、いちばん長い名前より広くない。選ぶ欄は、いちばん長い名前の幅になり、見出しの段がふえるため', () => {
    for (const { samples } of [ja, en]) {
      const widest = Math.max(...others.map((id) => widthOf(samples[id], 1)));
      for (const id of AUTO_SAMPLE_IDS) expect(widthOf(samples[id], 1), samples[id]).toBeLessThanOrEqual(widest);
    }
  });

  it('スイッチは、制御棒のつまみの左。自動の間は、つまみを押せず、わけを添え、図と同じ瞬間の位置を小数 1 桁で書く', () => {
    open(STEP);
    const [auto, rod] = [checkbox(SWITCH), slider('制御棒')];
    expect([auto.checked, auto.disabled, auto.getAttribute('aria-description'), auto.closest('label')!.textContent]).toEqual([true, false, ja.controls.rodSwitchNote, '自動']);
    expect([rod.disabled, rod.getAttribute('aria-description'), rod.getAttribute('aria-valuetext')]).toEqual([true, ja.controls.rodDriven, '20.0%']);
    // 1 つの組の中で、スイッチが先
    const inputs = [...auto.closest('label')!.parentElement!.querySelectorAll('input')];
    expect(inputs).toEqual([auto, rod]);
    next();
    step('1 秒', 3);
    const shown = rod.getAttribute('aria-valuetext')!;
    expect(shown).toMatch(/^21\.\d%$/);
    expect(plantFigure().getAttribute('aria-label')).toContain('自動で入れている');
    toggle(SWITCH);
    expect([auto.checked, rod.disabled, rod.getAttribute('aria-description')]).toEqual([false, false, null]);
    step('1 秒');
    expect(rod.getAttribute('aria-valuetext')).toMatch(new RegExp(`^${shown.slice(0, -1)}`)); // 切った所で止まっている
    turn('制御棒', 30);
    expect(rod.getAttribute('aria-valuetext')).toBe('30%');
    toggle(SWITCH);
    expect([rod.disabled, rod.getAttribute('aria-description')]).toEqual([true, ja.controls.rodDriven]);
  });

  it('スクラムの後は、スイッチも、つまみも押せない。わけは、いままでのつまみと同じ', () => {
    open(STEP);
    press('スクラム');
    settle();
    for (const input of [checkbox(SWITCH), slider('制御棒')]) expect([input.disabled, input.getAttribute('aria-description')]).toEqual([true, ja.controls.scrammed]);
    expect(checkbox(SWITCH).checked).toBe(true);
    step('1 秒');
    expect(slider('制御棒').getAttribute('aria-valuetext')).toMatch(/%$/);
  });

  it('負荷が、決めた値に着くまで、「いま 95.8%」と添える。着いたら消す。欄は空けておく。読み上げない', () => {
    open(NIGHT);
    expect(loadNow()).toBe('');
    next();
    expect(loadNow()).toBe('');
    step('0.1 秒');
    expect(loadNow()).toBe('いま 100.0%'); // 着く前の、いちばん長い字
    step('1 分'); // 1 分の目盛りまでの 49.9 秒。1 分に 5% なので、4.2% 下がっている
    expect([loadNow(), slider('負荷').getAttribute('aria-valuetext'), values()['いまの負荷']]).toEqual(['いま 95.8%', '50%', '95.8%']);
    const place = document.querySelector('[data-part=load-now]')!;
    expect([place.getAttribute('aria-hidden'), place.className.includes('min-w-18')]).toEqual(['true', true]);
    press('English');
    expect(loadNow()).toBe('now 95.8%');
    press('日本語');
    step('10 分'); // 下げ始めて 9 分 50 秒
    expect(loadNow()).toBe('いま 50.8%');
    step('1 分');
    expect([loadNow(), values()['いまの負荷']]).toEqual(['', '50.0%']);
  });

  it('描いている途中では、記録ではなく、図と同じ瞬間の負荷を書く', () => {
    open(NIGHT);
    next();
    step('0.1 秒');
    setCalm(false);
    press('1 分');
    press('Step ▶');
    pass(12);
    const shown = values()['いまの負荷']!;
    expect([loadNow(), read(shown) > 95.8, read(shown) < 100]).toEqual([`いま ${shown}`, true, true]);
    settle();
    expect(loadNow()).toBe('いま 95.8%');
  });

  it('ほかの実験には、スイッチも、「いま」の欄も、「直前へ」の「棒が端」も無い', () => {
    open('steady-1');
    /** 並びの決まり（layout.css）が使う、画面の種類と、制御棒の値の字の幅 */
    const place = (): unknown[] => [document.querySelector('.page')!.className, /min-w-[\d.]+/.exec(slider('制御棒').nextElementSibling!.className)![0]];
    expect(place()).toEqual(['page', 'min-w-10.5']);
    for (const id of others) {
      choose(id);
      expect([id, loadNow(), screen.queryAllByRole('checkbox', { name: SWITCH }).length, choices('直前へ')]).toEqual([id, null, 0, ['スクラム', '逃がし弁', '範囲の端']]);
    }
    for (const id of AUTO_SAMPLE_IDS) {
      choose(id);
      expect([id, loadNow(), choices('直前へ')]).toEqual([id, '', ['スクラム', '逃がし弁', '範囲の端', '棒が端']]);
      expect(place()).toEqual([id === NIGHT ? 'page slow auto' : 'page auto', 'min-w-12.5']); // 「20.0%」から「100.0%」まで
    }
  });

  it('「次のできごとまで」と「できごとで止める」の説明に、制御棒が端に着いたときを足す。本当に止まり、「直前へ」で戻れる（STP-20）', () => {
    open(STEP);
    expect(button('次のできごとまで').title).toBe(ja.controls.autoNotes.fast.nextEvent);
    choose(NIGHT);
    const { nextEvent, stopsAtEvents } = ja.controls.autoNotes.slow;
    expect([button('次のできごとまで').title, document.querySelector('.controls')!.innerHTML.includes(stopsAtEvents)]).toEqual([nextEvent, true]);
    for (const { nextEvent: to, stopsAtEvents: at } of Object.values(ja.controls.autoNotes)) for (const note of [to, at]) expect(note).toMatch(/制御棒が端に着/);
    expect(isOff('制御棒が端に着く直前へ')).toBe(true);
    next(3);
    expect(records()).toMatch(/^8 時間 3 分 36\.\d+ 秒、/);
    const at = records();
    expect(slider('制御棒').getAttribute('aria-valuetext')).toBe('0.0%');
    press('制御棒が端に着く直前へ');
    settle();
    expect(records()).toMatch(/^8 時間 0 分 0 秒、/);
    expect(at).not.toBe(records());
  });
});

describe('6 つの計測（UI-30、P100）', () => {
  it('6 つ目が、1 次系の温度と目標。切っても同じ。ほかの 5 つと、ほかの実験は、いままでの字', () => {
    open(STEP);
    const names = (): string[] => [...region('計測').querySelectorAll('dt')].map(({ textContent }) => textContent);
    expect(names()).toEqual(['熱出力', '発電', '反応度', '燃料の平均の温度', '1 次系の圧力', '1 次系の温度']);
    expect(meter('1 次系の温度')).toEqual(['308.0 ℃', '目標 308.0 ℃']);
    next();
    step('10 分');
    // 9.7 の表: 水は 306.7 ℃ で落ち着く。目標は 306.4 ℃
    expect(meter('1 次系の温度')).toEqual(['306.7 ℃', '目標 306.4 ℃']);
    expect([meter('燃料の平均の温度')[1], meter('発電')[0]]).toEqual(['1 次系の平均 306.7 ℃', '900 MWe']);
    toggle(SWITCH);
    expect([names().at(-1), meter('1 次系の温度')]).toEqual(['1 次系の温度', ['306.7 ℃', '目標 306.4 ℃']]);
    choose('steady-1');
    expect(names().at(-1)).toBe('沸騰までの余裕');
  });
});

describe('系統図（UI-32）', () => {
  /** 制御棒の値の下の字。ちょうど 1 つか、無い */
  const mode = (): string => textsIn(plantFigure()).filter((each) => /^(自動|手動)( [↓↑])?$/.test(each)).join();
  const spoken = (): string => plantFigure().getAttribute('aria-label')!;

  it('制御棒の下に、自動・入れている・抜いている・手動を書く。読み上げでは、矢印の代わりに言葉で', () => {
    open(NIGHT);
    expect([mode(), spoken().includes('、自動、')]).toEqual(['自動', true]);
    next();
    // 負荷が下がる間は、入れている
    const seen = new Map<string, boolean>();
    for (let i = 0; i < 4; i += 1) {
      step('1 分');
      const isDown = spoken().includes('自動で入れている');
      seen.set(mode(), isDown);
    }
    expect(seen.get('自動 ↓')).toBe(true);
    toggle(SWITCH);
    expect([mode(), spoken().includes('、手動、'), spoken().includes('自動')]).toEqual(['手動', true, false]);
    press('スクラム');
    settle();
    expect([mode(), /自動|手動/.test(spoken())]).toEqual(['', false]);
  });

  it('抜いている間は「自動 ↑」。抜ききった後は、動いていないので「自動」', () => {
    const player = play(STEP);
    go(player, 60);
    player.control({ load: 0.5 });
    go(player, 60, 600);
    player.control({ load: 1 });
    go(player, 1, 1, 1, 1);
    expect(player.record.state.rodControl!.way).toBe(-1);
    openShared(STEP, player as unknown as Player);
    expect([mode(), spoken().includes('自動で抜いている')]).toEqual(['自動 ↑', true]);
    press('English');
    expect(screen.getByRole('img', { name: /^Plant/ }).getAttribute('aria-label')).toContain('moving out automatically');
  });

  it('抜ききった後と、ほかの実験', () => {
    openShared(NIGHT, pulled);
    expect([mode(), values()['制御棒の動き']]).toEqual(['自動', 'もう抜けない']);
    choose('steady-1');
    expect([mode(), /自動|手動/.test(spoken())]).toEqual(['', false]);
  });
});

describe('波形（UI-29）', () => {
  const lanes = (): Element[] => [...wave().querySelectorAll('[data-part=lane]')];
  const linesIn = (lane: Element): (string | null)[] => [...lane.querySelectorAll('[data-line]')].map((line) => line.getAttribute('data-line'));
  /** 1 段の、縦の目盛りの字を、数に戻したもの */
  const marks = (lane: Element): number[] => [...lane.querySelectorAll('g > text')].map(({ textContent }) => read(textContent));
  const big = (id: (typeof AUTO_SAMPLE_IDS)[number]) => mount(plantFor(id), {}, { figure: 'wave' });
  const now = ({ plant, shown }: Player): Readings => inspect(plant, shown.state);

  it('組「自動の調整」と、10 分か 1 日で始まる。段は 2 つで、水と目標、制御棒。ほかの組も選べる', () => {
    for (const [id, waves, span] of [[STEP, ['自動の調整', '出力と反応度', '温度と圧力'], '10 分'], [NIGHT, ['自動の調整', '出力と反応度', '温度と圧力', 'キセノン'], '1 日']] as const) {
      open(id);
      press('波形');
      expect([choices('波形に出す値'), isPressed('波形に出す値'), isPressed('横軸の長さ')]).toEqual([waves, ['自動の調整'], [span]]);
      expect(lanes().map(linesIn)).toEqual([['goal', 'water'], ['rod']]);
      expect(region('波形').textContent).toContain(ja.wave.lane(ja.wave.withGoal, '℃'));
      press('温度と圧力');
      expect(lanes()).toHaveLength(3);
      cleanup();
    }
  });

  it('目標だけが破線で、凡例も、破線で描く', () => {
    big(STEP);
    expect([...wave().querySelectorAll('[data-line]')].map((line) => [line.getAttribute('data-line'), line.getAttribute('stroke-dasharray') !== null])).toEqual([['goal', true], ['water', false], ['rod', false]]);
    const keys = [...region('波形').querySelectorAll('span.inline-block > span[aria-hidden=true]')].filter((each) => each.className.includes('w-3.5')).map((each) => [each.parentElement!.textContent, (each as HTMLElement).style.backgroundImage !== '']);
    expect(keys).toEqual([['1 次系の平均の温度', false], ['目標の温度', true], ['制御棒の挿入', false]]);
  });

  it('縦の範囲は、見えている値に合わせ、5 ℃ と 5 ポイントより狭くしない。線の終わりは、いまの値', () => {
    const stage = big(STEP);
    const check = (): void => {
      const { state } = stage.player.shown;
      const control = readRodControl(stage.player.plant, state)!;
      const wanted = { goal: control.goal - 273.15, water: now(stage.player).water - 273.15, rod: state.rod * 100 };
      for (const lane of lanes()) {
        const toValue = readerOf(lane);
        const range = marks(lane);
        expect(Math.max(...range) - Math.min(...range)).toBeGreaterThanOrEqual(5);
        for (const line of lane.querySelectorAll('[data-line]')) {
          const key = line.getAttribute('data-line') as keyof typeof wanted;
          const end = pointsOf(line).at(-1)!;
          expect(end[0]).toBeCloseTo(across(wave().querySelector('[data-part=now]')), 0);
          expect([key, Math.abs(toValue(end[1]!) - wanted[key]) < 0.06]).toEqual([key, true]);
        }
      }
    };
    stage.step(1);
    check();
    stage.next();
    stage.step(1, 1, 1, 60, 60);
    check();
    stage.run((p) => p.control({ load: 0.5 }));
    stage.step(60, 600);
    check();
  });

  it('抜ききった時刻と、入れきった時刻に、名前を分けて印を付け、読み上げにも入れる。手で端に置いたときは付けない', () => {
    openShared(NIGHT, pulled);
    press('波形');
    const names = (): string => [...wave().querySelectorAll('[data-part=mark-name]')].map(({ textContent }) => textContent).join();
    expect(names()).toContain('抜ききった');
    expect(wave().getAttribute('aria-label')).toMatch(/^波形: 自動の調整（1 日）.*抜ききった 8 時間 3 分 36\.\d+ 秒$/);
    press('English');
    expect(screen.getByRole('img', { name: /^Waveform/ }).getAttribute('aria-label')).toContain(en.wave.marks.out);
  });

  it('入れきった印。手で端に置いたときは、付けない。履歴にも、着いた端を書く', () => {
    // 入れきるまで計算すると長いので、端のすぐ手前の状態を作る。係数はどちらも 0 で、棒の分は、ホウ素で打ち消す
    const text = written(NIGHT, go(play(NIGHT, { doppler: 0, moderator: 0 }), 1));
    const values = partOf(text, 'now').split(',');
    const boron = String(800 - (4000 * (rodShare(0.9995) - rodShare(0.2))) / 8);
    const near = (goal: string): string => {
      const changes: readonly (readonly [index: number, value: string])[] = [[18, String(Number(values[18]) + 4)], [24, '0.9995'], [28, goal], [34, boron], [35, boron]];
      const now = changes.reduce((all, [index, value]) => swap(all, 'now', index, value), text);
      return now.slice(0, now.indexOf('&last=')) + now.slice(now.indexOf('&', now.indexOf('&last=') + 1) === -1 ? now.length : now.indexOf('&', now.indexOf('&last=') + 1));
    };
    for (const [goal, marked] of [['', true], ['1', false]] as const) {
      history.replaceState(null, '', `#${near(goal)}`);
      setCalm(true);
      show();
      step('1 秒');
      expect(slider('制御棒').getAttribute('aria-valuetext')).toMatch(/^100(\.0)?%$/);
      press('波形');
      expect([goal, wave().getAttribute('aria-label')!.includes('入れきった')]).toEqual([goal, marked]);
      press('履歴');
      expect([goal, region('詳しい値').textContent.includes('制御棒を入れきった')]).toEqual([goal, marked]);
      cleanup();
    }
  });

  it('縦の目盛りの字は、欄に入る。小さい図では、字を省く', () => {
    const stage = big(NIGHT);
    stage.next();
    stage.step(600, 600);
    for (const label of wave().querySelectorAll('[data-part=lane] g > text')) expect(number(label, 'x') - widthOf(label.textContent, number(wave(), 'font-size')), label.textContent).toBeGreaterThan(0);
    press('系統図');
    expect(wave().querySelectorAll('[data-part=lane] text')).toHaveLength(0);
  });

  it('実験を替えると、種類が違えば、組と横軸が、行き先の初めの値になる。同じ種類なら保つ', () => {
    open(STEP);
    press('波形');
    const look = (): unknown[] => [isPressed('大きく見る図'), isPressed('波形に出す値'), isPressed('横軸の長さ')];
    press('温度と圧力');
    press('2 日');
    choose(NIGHT);
    expect(look()).toEqual([['波形'], ['自動の調整'], ['1 日']]);
    choose('steady-1');
    expect(look()).toEqual([['波形'], ['出力と反応度'], ['1 分']]);
    fireEvent.click(within(group('横軸の長さ')).getByRole('button', { name: '10 分' }));
    choose('xenon-day-1');
    expect(look()).toEqual([['波形'], ['出力と反応度'], ['10 分']]);
    choose('startup-critical-1');
    expect(look()).toEqual([['波形'], ['起動'], ['1 時間']]);
    choose(STEP);
    expect(look()).toEqual([['波形'], ['自動の調整'], ['10 分']]);
  });
});

describe('標準と違う値と、組み替え（UI-10、P101・P114）', () => {
  const said = (): string => region('標準と違う値').textContent;
  const REBUILD = 'この値で、始めからやり直す';

  it('9.8 の 4 通り。戻すと、自動の調整が入る。スクラムの後は、押せない', () => {
    open(STEP);
    expect(said()).toBe('標準と違う値: なし'); // 自動で始めて、自動
    toggle(SWITCH); // 自動で始めて、手動
    expect(said()).toBe('標準と違う値: 制御棒 手動（標準 自動） 戻す');
    turn('制御棒', 30);
    expect(said()).toBe('標準と違う値: 制御棒 手動（標準 自動） 戻す');
    press('組み替え');
    press(REBUILD); // 手動で始めて、手動
    settle();
    expect([said(), checkbox(SWITCH).checked, slider('制御棒').getAttribute('aria-valuetext')]).toEqual(['標準と違う値: 制御棒 手動（標準 自動） 戻す', false, '20%']);
    press('制御棒を戻す');
    settle();
    // 手動で始めて、自動。Reset で手動に戻るので、始めの値を挙げる
    expect([said(), checkbox(SWITCH).checked]).toEqual(['標準と違う値: 自動の調整の始めの値 切（標準 入） 戻して始めから', true]);
    press('Reset');
    settle();
    expect(checkbox(SWITCH).checked).toBe(false);
    toggle(SWITCH);
    press('自動の調整の始めの値を戻して始めから');
    settle();
    expect([said(), checkbox(SWITCH).checked, records()]).toEqual(['標準と違う値: なし', true, expect.stringMatching(/^0 秒、0 \/ 0/)]);
    toggle(SWITCH);
    press('スクラム');
    settle();
    expect([said().includes('制御棒 手動'), isOff('制御棒を戻す')]).toEqual([true, true]);
  });

  it('入り切りだけを変えても、やり直せる。引き継いで始まり、「組み替えの前と後」に、変えた値として出る', () => {
    open(STEP);
    press('組み替え');
    expect([isOff(REBUILD), region('詳しい値').textContent.includes(ja.rebuild.autoNote), button(REBUILD).title === ja.rebuild.autoSame]).toEqual([true, true, true]);
    next();
    step('10 分');
    toggle(SWITCH);
    expect(isOff(REBUILD)).toBe(false);
    toggle(SWITCH);
    expect(isOff(REBUILD)).toBe(true); // 入れ直せば、始めと同じ
    toggle(SWITCH);
    press(REBUILD);
    settle();
    expect([records(), checkbox(SWITCH).checked, isOff(REBUILD)]).toEqual([expect.stringMatching(/^0 秒、0 \/ 0/), false, true]);
    next();
    step('10 分');
    press('前と後');
    settle();
    const rows = Object.fromEntries([...region('詳しい値').querySelectorAll('tbody tr')].map((row) => [...row.children].map(({ textContent }) => textContent)).map(([name, ...rest]) => [name, rest]));
    expect(rows['自動の調整の始めの値']).toEqual(['入', '切', '']);
    // 熱出力は同じで、水だけが違う（P115）
    expect([rows['熱出力（%）'], rows['1 次系の平均の温度（℃）']]).toEqual([['90.0', '90.0', '±0.0'], ['306.7', expect.stringMatching(/^31\d\.\d$/), expect.stringMatching(/^\+\d\.\d$/)]]);
  });

  it('計算の間に切っても、すぐに押せる。計算が終わってから、切った後の値を引き継いで始まる', () => {
    open(STEP);
    press('組み替え');
    press('10 分');
    press('Step ▶'); // まだ 1 刻みも計算していない
    fireEvent.click(checkbox(SWITCH));
    expect([records(), isOff(REBUILD)]).toEqual([expect.stringMatching(/^0 秒、0 \/ 0/), false]);
    press(REBUILD);
    settle();
    expect([records(), checkbox(SWITCH).checked, said()]).toEqual([expect.stringMatching(/^0 秒、0 \/ 0/), false, '標準と違う値: 制御棒 手動（標準 自動） 戻す']);
  });

  it('いままでの実験では、3 つの値が同じなら、押せないまま。注意の文も、いままでの字', () => {
    open('load-drop-1');
    press('組み替え');
    fireEvent.click(checkbox('自動スクラム'));
    settle();
    const told = region('詳しい値').textContent;
    expect([isOff(REBUILD), told.includes(ja.rebuild.note), button(REBUILD).title === ja.rebuild.same, told.includes(ja.rebuild.autoNote), told.includes('自動の調整')]).toEqual([true, true, true, false, false]);
  });

  it('係数を変えて組み替えても、手動のまま引き継ぐ。自動スクラムも、別々に引き継ぐ', () => {
    open(NIGHT);
    toggle(SWITCH);
    toggle('自動スクラム');
    press('組み替え');
    fireEvent.change(screen.getByRole('textbox', { name: 'ドップラーの係数' }), { target: { value: '-1' } });
    press(REBUILD);
    settle();
    expect([checkbox(SWITCH).checked, checkbox('自動スクラム').checked]).toEqual([false, false]);
    expect(said()).toBe('標準と違う値: ドップラーの係数 −1 pcm/K（標準 −2.5 pcm/K） 戻して始めから制御棒 手動（標準 自動） 戻す自動スクラム 切（標準 入） 戻す');
  });
});

describe('値・前と後・履歴（UI-08・UI-11・UI-30）', () => {
  it('値の欄: 目標、差、食い違いの分、合計、動き、沸騰までの余裕、いまの負荷と、決まりの文', () => {
    const stage = mount(plantFor(STEP));
    const signed = (value: number): string => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(2)} ℃`;
    const checkValues = (motion: string): void => {
      const { state } = stage.player.shown;
      const { error, lead, total, goal } = readRodControl(stage.player.plant, state)!;
      const all = values();
      expect([all['目標の温度'], all['温度と目標の差'], all['食い違いの分'], all['合計'], all['制御棒の動き'], all['いまの負荷']]).toEqual([`${(goal - 273.15).toFixed(1)} ℃`, signed(error), signed(lead), signed(total), motion, `${(state.load * 100).toFixed(1)}%`]);
      expect(all['沸騰までの余裕']).toBe(`${inspect(stage.player.plant, state).boilingMargin.toFixed(1)} ℃`);
    };
    stage.next();
    stage.step(1, 1, 1);
    checkValues('入れている');
    stage.run((p) => p.automate(false));
    checkValues('手動');
    stage.run((p) => p.automate(true));
    stage.run((p) => p.control({ scram: true }));
    stage.step(1);
    checkValues('スクラムの後');
    const told = region('詳しい値').innerHTML;
    expect(told).toContain('負荷が 0% なら 291.7 ℃、100% なら 308.0 ℃');
    expect(told).toContain('合計の大きさが 0.83 ℃ に届くと動かし始め、0.56 ℃ を下回ると止める。動かす速さは、1.67 ℃ までは 1 分に 3.5 ポイント、2.78 ℃ から上は 1 分に 31.6 ポイント');
  });

  it('値の欄: 落ち着けば「動かない」。ほかの実験には、この節が無い', () => {
    open(STEP);
    expect(values()['制御棒の動き']).toBe('動かない');
    for (const id of ['steady-1', 'xenon-day-1', 'startup-critical-1', 'bwr-steady-1'] as const) {
      choose(id);
      expect([id, region('詳しい値').textContent.includes('自動の調整')]).toEqual([id, false]);
    }
  });

  it('前と後: 目標の温度と、差の行を足す。差には、符号を付ける。ほかの実験には無い', () => {
    open(STEP);
    next();
    step('10 分');
    press('前と後');
    const rows = (): string[][] => [...region('詳しい値').querySelectorAll('tbody tr')].map((row) => [...row.children].map(({ textContent }) => textContent));
    const names = rows().map(([name]) => name);
    expect(names.slice(names.indexOf('1 次系の平均の温度（℃）'), names.indexOf('1 次系の圧力（MPa）'))).toEqual(['1 次系の平均の温度（℃）', '目標の温度（℃）', '温度と目標の差（℃）']);
    const of = (name: string): string[] => rows().find(([each]) => each === name)!.slice(1);
    expect([of('目標の温度（℃）'), of('温度と目標の差（℃）')]).toEqual([['308.0', '306.4', '−1.6'], ['±0.0', '+0.3', '+0.3']]);
    choose('load-drop-1');
    expect(rows().filter(([name]) => name!.includes('目標'))).toEqual([]);
  });

  it('履歴: 入れた、切った（そのときの位置）、切って動かした、抜ききった', () => {
    open(STEP);
    press('履歴');
    next();
    step('1 秒', 3);
    const rod = slider('制御棒').getAttribute('aria-valuetext')!;
    toggle(SWITCH);
    toggle(SWITCH);
    const list = (): string => region('詳しい値').textContent;
    expect(list()).toContain(`自動の調整を切った（制御棒は ${rod}）`);
    expect(list()).toContain('自動の調整を入れた');
    expect(list()).not.toContain('自動の調整を切り、');
    press('English');
    expect(region(en.tabs.title).textContent).toContain(`Automatic rod control turned off (rods at ${rod})`);
  });

  it('履歴: 抜ききったこと', () => {
    openShared(NIGHT, pulled);
    press('履歴');
    expect(region('詳しい値').textContent).toContain('制御棒を抜ききった');
  });
});
