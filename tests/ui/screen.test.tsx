import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SAMPLE_IDS } from '../../src/samples';
import { TEXTS } from '../../src/text';
import { button, checkbox, choose, figure, history, isOff, meter, parts, pass, press, reason, region, settle, show, slide, slider } from './page';
import { frame, isBooked, setCalm, setCost } from './setup';

const TIME_BUTTONS = ['◀ Step Back', 'Step ▶', '次のできごとまで'];
const LOCKED = '計算の途中です。終わるまで待つか、「止める」を押してください。';
const SCRAMMED = 'スクラムした後は、動かせません。Step Back で戻るか、Reset でやり直してください。';

describe('画面の部品（UI-01・UI-02・UI-12）', () => {
  it('操作には、すべて名前と役割がある', () => {
    show();
    expect(screen.getAllByRole('button').map((each) => each.getAttribute('aria-label') ?? each.textContent)).toEqual([
      'URL をコピー', '日本語', 'English', '使い方', '▶ Run', '◀ Step Back', 'Step ▶', '次のできごとまで', 'ほかの操作', 'Reset', '0.1 秒', '1 秒', '1 分', '10 分', '1 時間', '1 倍', '10', '100', '1000', 'スクラムの直前へ', '逃がし弁が開く直前へ', '範囲の端の直前へ', 'スクラム', '案内でくわしく: 定格運転', '系統図', '反応度', '波形', '値', '組み替え', '前と後', '履歴',
    ]);
    expect(screen.getAllByRole('group').map((each) => each.getAttribute('aria-label') ?? each.getAttribute('label'))).toEqual(['加圧水型', '沸騰水型', '言語', '1 区間', '速さ', '直前へ', '大きく見る図', '詳しい値']);
    expect(screen.getAllByRole('slider')).toEqual([/^履歴/, /^制御棒/, /^負荷/, 'ポンプの回転'].map(slider));
    expect(['できごとで止める', 'ポンプ', '自動スクラム'].map((name) => checkbox(name).checked)).toEqual([true, true, true]);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).options).toHaveLength(SAMPLE_IDS.pwr.length + SAMPLE_IDS.bwr.length);
    // 動いている間に読み上げが続かないように、知らせる場所は、コピーできたことと、止まったわけの 2 か所だけ
    expect(screen.getAllByRole('status').map((each) => each.closest('header, section')?.tagName)).toEqual(['HEADER', 'SECTION']);
    expect(screen.getAllByRole('region').map((each) => each.getAttribute('aria-label'))).toEqual(['操作', '解説', '系統図', '標準と違う値', '反応度の内訳（pcm）', '波形: 出力と反応度（1 分）', '計測', '詳しい値']);
  });

  it('1 区間は 1 秒、速さは 10 倍から始まる。「ほかの操作」は、開いているかどうかが分かる', () => {
    show();
    expect(['1 秒', '10', '系統図'].map((name) => button(name).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
    expect(button('ほかの操作').getAttribute('aria-expanded')).toBe('false');
    press('ほかの操作');
    expect(button('ほかの操作').getAttribute('aria-expanded')).toBe('true');
  });

  it('大きい図を選ぶと、ほかの 2 つが小さい図になる。状態と履歴は変わらない（UI-01）', () => {
    show();
    press('Step ▶');
    settle();
    const before = [history(), meter('熱出力')];
    press('波形');
    expect(screen.getAllByRole('region').map((each) => each.getAttribute('aria-label'))).toEqual(['操作', '解説', '波形', '標準と違う値', '系統図', '反応度の内訳（pcm）', '計測', '詳しい値']);
    expect(figure().querySelectorAll('text')).toHaveLength(0); // 小さい図には、文字を出さない
    expect([history(), meter('熱出力')]).toEqual(before);
  });

  it('実験を選ぶと、その初めの状態になる。速さと 1 区間の長さは保ち、動いていた Run は終わる', () => {
    show();
    press('100');
    press('0.1 秒');
    for (const id of [...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr]) {
      press('▶ Run');
      pass(3);
      choose(id);
      frame(); // 替える前の描画が残っていても、何も起きない
      expect([history(), isBooked(), isOff('▶ Run'), button('100').getAttribute('aria-pressed'), button('0.1 秒').getAttribute('aria-pressed')]).toEqual(['0 秒、0 / 0', false, false, 'true', 'true']);
    }
  });

  it('言語を切り替えても、状態・履歴・再生は変わらず、次に開いたときも覚えている（UI-05、HLP-03）', () => {
    /** 途中で `middle` をして、同じだけ動かした後の、履歴と計測 */
    const run = (middle: () => void): readonly unknown[] => {
      choose('pump-stop-1');
      press('▶ Run');
      pass(40);
      middle();
      expect(isBooked()).toBe(true);
      pass(25); // 10 秒を過ぎ、ポンプが止まる
      press('⏸ Pause');
      return [history(), ...['熱出力', '発電', '1 次系の圧力'].map(meter)];
    };
    show();
    const plain = run(() => undefined);
    const switched = run(() => {
      press('English');
      expect([document.documentElement.lang, localStorage.getItem('reactor-lens-language'), document.body.textContent.match(/[ぁ-んァ-ヶ]/)]).toEqual(['en', 'en', null]);
      press('日本語');
    });
    expect(switched).toEqual(plain);
    press('English');
    cleanup();
    show();
    expect([document.documentElement.lang, screen.getAllByRole('region')[0]!.getAttribute('aria-label')]).toEqual(['en', 'Controls']);
  });
});

describe('動かす（UI-02、STP-05・06）', () => {
  it('Step で進み、Step Back で戻る。計測は図と一緒に動き、終わると記録の値になる', () => {
    show();
    choose('rod-out-1');
    press('1 分');
    expect(isOff('◀ Step Back')).toBe(true);
    press('Step ▶'); // 予定の操作の時刻で、区間が切れる
    settle();
    expect([history(), isOff('◀ Step Back')]).toEqual(['10 秒、1 / 1', false]);
    press('Step ▶');
    pass(10);
    expect([history(), meter('熱出力')[0] === '3,000 MWt']).toEqual(['1 分 0 秒、2 / 2', false]);
    const middle = meter('熱出力');
    settle();
    const moved = meter('熱出力');
    expect(moved).not.toEqual(middle);
    press('◀ Step Back');
    expect([history(), meter('熱出力')]).toEqual(['10 秒、1 / 2', ['3,000 MWt', '100.0%、核分裂 100.0%、崩壊熱 203 MWt']]);
    press('Step ▶');
    expect([history(), meter('熱出力')]).toEqual(['1 分 0 秒、2 / 2', moved]); // 過去の記録なら、すぐ出す
  });

  it('Run と Pause は 1 つのボタンで切り替わる。図は描くたびに動き、文字は毎秒 10 回まで（5.5）', () => {
    show();
    choose('rod-out-1');
    press('▶ Run');
    pass(70); // 棒が動き始める 10 秒を過ぎ、温度と圧力が変わっていく
    const [drawn, written] = [new Set<string>(), new Set<string>()];
    for (let count = 0; count < 60; count += 1) {
      frame();
      drawn.add(parts('marks')[0]!.getAttribute('stroke-dashoffset')!);
      written.add(within(region('系統図')).getByText(/^\d+\.\d 秒$/).textContent);
      // 同じ値を、図と計測で違うように見せない
      expect(figure().textContent).toContain(meter('燃料の平均の温度')[0]);
    }
    expect(drawn.size).toBeGreaterThan(50);
    expect([written.size >= 8, written.size <= 11]).toEqual([true, true]);
    press('⏸ Pause');
    expect([isOff('▶ Run'), isBooked()]).toEqual([false, true]);
    settle();
    expect(history()).toMatch(/^\d+ 秒、\d+ \/ \d+$/); // 1 秒ずつの記録で止まる
  });

  it('裏に回したタブから戻っても、空いた時間のぶんを一度に進めない', () => {
    show();
    press('▶ Run');
    frame();
    const before = Number(slider(/^履歴/).value);
    frame(3_600_000);
    expect(Number(slider(/^履歴/).value) - before).toBeLessThanOrEqual(2); // 0.1 秒ぶん。10 倍なら、計算の中の 1 秒
    press('⏸ Pause');
  });

  it('長い計算の間は、「止める」と Reset のほかを押せず、いま計算している時刻を出す（ENG-08）', () => {
    show();
    press('Step ▶');
    settle();
    press('10 分');
    setCost(20); // 1 回の描画に、1 秒ぶんしか計算できない機械
    press('Step ▶');
    pass(4);
    expect(screen.getByText(/^計算しています（[\d.]+ 秒）。$/)).toBeDefined();
    expect([...TIME_BUTTONS, 'スクラム'].map(isOff)).toEqual([true, true, true, true]);
    expect([/^履歴/, /^制御棒/, /^負荷/, 'ポンプの回転'].map((name) => slider(name).disabled)).toEqual([true, true, true, true]);
    expect([checkbox('ポンプ').disabled, checkbox('自動スクラム').disabled, checkbox('できごとで止める').disabled, isOff('Reset')]).toEqual([true, true, false, false]);
    // 押せないものには、どれにも、わけが付く（1E-07）
    for (const name of [...TIME_BUTTONS, 'スクラム', 'スクラムの直前へ', '逃がし弁が開く直前へ', '範囲の端の直前へ']) expect([name, isOff(name), button(name).title]).toEqual([name, true, LOCKED]);
    for (const input of [...[/^履歴/, /^制御棒/, /^負荷/, 'ポンプの回転'].map((name) => slider(name)), checkbox('ポンプ'), checkbox('自動スクラム')]) expect([input.closest('label')!.title, input.getAttribute('aria-description')]).toEqual([LOCKED, LOCKED]);
    press('■ 止める');
    settle();
    expect([history(), isOff('Step ▶'), screen.queryByText(/^計算しています/)]).toEqual(['1 秒、1 / 1', false, null]);
    press('Step ▶');
    pass(4);
    press('Reset');
    settle();
    expect([history(), isOff('Step ▶')]).toEqual(['0 秒、0 / 0', false]);
  });

  it('次のできごとまで進み、わけとできごとを出す。次の操作で、わけは消える', () => {
    show();
    choose('pump-stop-1');
    press('次のできごとまで');
    settle();
    expect([reason(), history()]).toEqual(['予定の操作の直前です。', '10 秒、1 / 1']);
    press('次のできごとまで');
    settle();
    expect(reason()).toBe('');
    expect(region('解説').textContent).toMatch(/^スクラム: 流量が低すぎる（10 秒 → 11\.13 秒）1 次系の流量.*が 90\.0% を下回ったので、自動スクラムが働きました。.*10 秒に予定の操作: ポンプ 入 → 切。/);
  });

  it('計算が長くなる前に押したことは、薄くせずに受け付け、終わってから順に行う（P24・1E-04）', () => {
    show();
    press('10 分');
    setCost(20);
    press('Step ▶');
    frame();
    expect([...TIME_BUTTONS, 'スクラム'].map(isOff)).toEqual([true, false, false, false]); // 始まりなので、Step Back だけは押せない
    press('1 秒');
    press('Step ▶');
    slide(/^負荷/, 90);
    expect([slider(/^負荷/).value, history()]).toEqual(['90', '0 秒、0 / 0']);
    setCost(0);
    settle();
    expect([slider(/^負荷/).value, history()]).toEqual(['90', '10 分 1 秒、3 / 3']);
  });

  it('押せる見た目の間は、どの描画の後に押しても効く（P24・1S-02）', () => {
    show();
    setCalm(true);
    for (const cost of [0.035, 0.04, 0.05]) {
      let isOpen = true;
      for (let frames = 1; isOpen; frames += 1) {
        if (frames > 20) throw new Error('長い計算になりません');
        for (const sample of ['rod-out-1', 'steady-1'] as const) choose(sample);
        setCost(cost);
        press('次のできごとまで'); // 1 時間ぶん
        pass(frames);
        const pump = checkbox('ポンプ');
        isOpen = !pump.disabled;
        if (isOpen) fireEvent.click(pump);
        setCost(0);
        settle();
        expect([cost, frames, checkbox('ポンプ').checked]).toEqual([cost, frames, !isOpen]);
        expect(isOpen || frames > 2).toBe(true);
      }
      // 鍵は、同じ描画の中でかかる。後に回すと、その間に押したことが消える
      setCost(cost);
      press('次のできごとまで');
      const locks = (): readonly boolean[] => [checkbox('ポンプ').disabled, isOff('Step ▶')];
      for (let frames = 1; !locks()[0]; frames += 1) {
        if (frames > 20) throw new Error('長い計算になりません');
        let drawn: readonly boolean[] = [];
        frame(16, () => (drawn = locks()));
        expect(locks()).toEqual(drawn);
      }
      expect(locks()).toEqual([true, true]);
      setCost(0);
      settle();
    }
  });

  it.each(['ポンプ', '自動スクラム'])('計算の間に「%s」を何度押しても、押した回数だけ入り切りする（1S-03）', (name) => {
    show();
    press('10 分');
    for (const count of [1, 2, 3]) {
      press('Reset');
      setCost(20);
      press('Step ▶');
      frame();
      const seen = Array.from({ length: count }, () => {
        fireEvent.click(checkbox(name));
        return checkbox(name).checked;
      });
      setCost(0);
      settle();
      expect([seen, checkbox(name).checked, history()]).toEqual([[false, true, false].slice(0, count), count === 2, `10 分 0 秒、${1 + count} / ${1 + count}`]);
    }
  });

  it('計算の間に履歴のつまみを 2 回動かせば、2 つ戻る（1S-03）', () => {
    show();
    for (let i = 0; i < 4; i += 1) press('Step ▶');
    settle();
    press('10 分');
    setCost(20);
    press('Step ▶');
    frame();
    for (const seen of ['3 秒、3 / 4', '2 秒、2 / 4']) {
      slide(/^履歴/, Number(slider(/^履歴/).value) - 1);
      expect([history(), slider(/^履歴/).closest('label')!.textContent]).toEqual([seen, expect.stringContaining(seen.split('、')[1]!)]);
    }
    setCost(0);
    settle();
    expect([history(), slider(/^履歴/).value]).toEqual(['2 秒、2 / 5', '2']);
  });

  it('履歴のつまみで移る。いちばん古い記録の時刻を、いつも出す（STP-06、1B-07）', () => {
    show();
    expect(slider(/^履歴 0:00〜/).disabled).toBe(true);
    const single = '記録は、まだ 1 つだけです。';
    expect([slider(/^履歴/).closest('label')!.title, slider(/^履歴/).getAttribute('aria-description'), button('◀ Step Back').title]).toEqual([single, single, 'いま、残っている、いちばん古い記録にいます。']);
    for (let i = 0; i < 3; i += 1) press('Step ▶');
    expect([slider(/^履歴/).closest('label')!.title, slider(/^履歴/).getAttribute('aria-description'), button('◀ Step Back').title]).toEqual(['', null, '']);
    slide(/^履歴/, 1);
    expect([history(), slider(/^履歴/).max]).toEqual(['1 秒、1 / 3', '3']);
  });

  it('「視差効果を減らす」なら、図はすぐ着き、印は動かない（1B-10）', () => {
    show();
    setCalm(true);
    press('Step ▶');
    const offset = (): string => parts('marks')[0]!.getAttribute('stroke-dashoffset')!;
    expect([screen.getAllByText('1 秒').length > 1, offset()]).toEqual([true, '0']);
    press('▶ Run');
    pass(60);
    expect([Number(slider(/^履歴/).value) > 5, offset()]).toEqual([true, '0']);
    setCalm(false);
    pass(5);
    expect(offset()).not.toBe('0');
    press('⏸ Pause');
  });
});

describe('原子炉の操作（STP-07・08）', () => {
  it('つまみは、つかんでいる間は数字だけを変え、離すと記録になる', () => {
    show();
    fireEvent.pointerDown(slider(/^負荷/));
    for (const value of [98, 95, 90]) slide(/^負荷/, value);
    pass(60);
    expect([slider(/^負荷/).getAttribute('aria-valuetext'), history()]).toEqual(['90%', '0 秒、0 / 0']);
    fireEvent.pointerUp(slider(/^負荷/));
    expect(history()).toBe('0 秒、1 / 1');
    press('◀ Step Back');
    expect(slider(/^負荷/).value).toBe('100');
  });

  it.each(['Shift', 'ArrowRight'])('つかんでいる間に %s を押しても、離せば記録になる。離したことは、つまみの外でも分かる（3E-01）', (key) => {
    show();
    const ends = [[slider(/^負荷/), fireEvent.pointerUp], [document.body, fireEvent.pointerUp], [document.body, fireEvent.pointerCancel]] as const;
    for (const [i, [where, free]] of ends.entries()) {
      fireEvent.pointerDown(slider(/^負荷/), { pointerId: 1 });
      slide(/^負荷/, 98 - i);
      fireEvent.keyDown(slider(/^負荷/), { key });
      fireEvent.keyUp(slider(/^負荷/), { key });
      pass(60);
      expect(history()).toBe(`0 秒、${i} / ${i}`);
      free(where, { pointerId: 2 }); // ほかの指
      expect(history()).toBe(`0 秒、${i} / ${i}`);
      free(where, { pointerId: 1 });
      expect(history()).toBe(`0 秒、${i + 1} / ${i + 1}`);
    }
    // 離した後は、また 0.3 秒待つ
    slide(/^負荷/, 90);
    expect(history()).toBe('0 秒、3 / 3');
    pass(30);
    expect(history()).toBe('0 秒、4 / 4');
  });

  it.each([fireEvent.pointerUp, fireEvent.pointerCancel])('2 本の指で 2 つのつまみをつかみ、先に片方を離しても、もう片方は、離すまで記録にならない（3F-03）', (free) => {
    show();
    fireEvent.pointerDown(slider(/^制御棒/), { pointerId: 1 });
    slide(/^制御棒/, 21);
    fireEvent.pointerDown(slider(/^負荷/), { pointerId: 2 });
    slide(/^負荷/, 95);
    expect(history()).toBe('0 秒、1 / 1'); // 制御棒は、ここで決まる
    free(document.body, { pointerId: 1 });
    pass(60);
    expect([history(), slider(/^負荷/).value]).toEqual(['0 秒、1 / 1', '95']);
    slide(/^負荷/, 90);
    free(document.body, { pointerId: 2 });
    expect([history(), slider(/^制御棒/).value, slider(/^負荷/).value]).toEqual(['0 秒、2 / 2', '21', '90']);
  });

  it('つかんでいる間に実験が替わっても、離せば、新しい実験の記録になる（3E-01）', () => {
    show();
    fireEvent.pointerDown(slider(/^負荷/), { pointerId: 1 });
    slide(/^負荷/, 98);
    choose('rod-out-1');
    expect(history()).toBe('0 秒、0 / 0');
    slide(/^負荷/, 97);
    pass(60);
    expect(history()).toBe('0 秒、0 / 0');
    fireEvent.pointerUp(document.body, { pointerId: 1 });
    expect(history()).toBe('0 秒、1 / 1');
  });

  it('キーで動かせば、0.3 秒後に記録になる', () => {
    show();
    slide(/^制御棒/, 20.5);
    slide(/^制御棒/, 21);
    pass(10);
    expect(history()).toBe('0 秒、0 / 0');
    pass(12);
    expect([history(), slider(/^制御棒/).value]).toEqual(['0 秒、1 / 1', '21']);
  });

  it('スクラムの後は、制御棒のつまみと「スクラム」を動かせず、わけを出す。戻れば動かせる', () => {
    show();
    press('スクラム');
    const [knob, scram] = [slider(/^制御棒/), button('スクラム')];
    expect([knob.disabled, isOff('スクラム'), knob.getAttribute('aria-description'), knob.closest('label')!.title, scram.title]).toEqual([true, true, SCRAMMED, SCRAMMED, SCRAMMED]);
    fireEvent.click(scram);
    expect(history()).toBe('0 秒、1 / 1');
    expect(slider(/^負荷/).disabled).toBe(false);
    for (let i = 0; i < 3; i += 1) press('Step ▶');
    settle();
    expect(figure().getAttribute('aria-label')).toMatch(/^系統図、制御棒 挿入 100%、ポンプ 入、流量 100%、逃がし弁 閉$/);
    slide(/^履歴/, 0);
    expect([slider(/^制御棒/).disabled, isOff('スクラム'), button('スクラム').title]).toEqual([false, false, TEXTS.ja.controls.scramNote]);
  });

  it('つかんでいる間にスクラムすると、制御棒の値は取り消され、その後のキーの操作は、また 0.3 秒待つ', () => {
    show();
    choose('pump-stop-1');
    press('▶ Run');
    pass(60);
    fireEvent.pointerDown(slider(/^制御棒/));
    slide(/^制御棒/, 30);
    settle();
    expect([slider(/^制御棒/).disabled, slider(/^制御棒/).value, region('解説').textContent.includes('スクラム')]).toEqual([true, '20', true]);
    slide(/^履歴/, 0);
    slide(/^制御棒/, 25);
    expect([history(), isBooked()]).toEqual(['0 秒、0 / 12', true]);
    settle();
    expect(history()).toBe('0 秒、1 / 1');
  });

  it('弁は、開いているときと閉じているときで、形が違う（1D-03）', () => {
    show();
    const shapes = (): (readonly [string | null, string | null])[] => ['relief', 'dump'].map((name) => [parts(name)[0]!.getAttribute('data-open'), parts(name)[0]!.getAttribute('d')]);
    const shut = shapes();
    expect(shut.map(([isOpen]) => isOpen)).toEqual(['false', 'false']);
    slide(/^負荷/, 0);
    settle();
    fireEvent.click(checkbox('自動スクラム'));
    for (let count = 0; count < 2; count += 1) {
      press('次のできごとまで'); // 6 秒に逃がし弁が開く。17 秒に閉じて、また開くときには、2 次系の弁も開いている
      settle();
    }
    const open = shapes();
    expect(open.map(([isOpen]) => isOpen)).toEqual(['true', 'true']);
    // 閉じていれば、間に横切る棒（いちばん最後の、縦の線）がある。開いていれば、2 つの三角の先が離れる
    for (const [, shape] of shut) expect(shape).toMatch(/M0 -9v18$/);
    for (const [, shape] of open) expect([shape!.includes('M0 '), shape!.split('M').length - 1]).toEqual([false, 2]);
    press('波形'); // 小さい図でも、同じ形
    expect(shapes()).toEqual(open);
  });

  it('ポンプを切ると、印と形と文字で分かる（UI-12: 色だけに頼らない）', () => {
    show();
    expect(parts('pump')[0]!.getAttribute('data-on')).toBe('true');
    fireEvent.click(checkbox('ポンプ'));
    press('10 分');
    press('Step ▶'); // スクラムで区間が切れる
    settle();
    press('Step ▶');
    settle();
    expect([parts('pump')[0]!.getAttribute('data-on'), figure().getAttribute('aria-label')]).toEqual(['false', expect.stringMatching(/ポンプ 切、流量 \d\.\d%/)]);
    // 発電は止まり、蒸気は 2 次系の弁から逃げる。タービンへの管には、印を付けない
    expect([meter('発電')[0], parts('dump')[0]!.getAttribute('data-open')]).toEqual(['0 MWe', 'true']);
  });
});
