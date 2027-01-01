import { within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReactorType } from '../../src/engine';
import { SAMPLE_IDS } from '../../src/samples';
import { tellStory, TEXTS } from '../../src/text';
import { createPlayer } from '../../src/ui/model/player';
import { createTeller } from '../../src/ui/model/teller';
import { choose, history, pass, press, reason, region, settle, show, slide } from './page';
import { setCost } from './setup';
import { plantFor } from './stage';

// 解説の欄（UI-05・UI-12。設計書 5.9）。文そのものは story.test.ts、書き換える時刻は teller.test.ts で調べる。

/** 見出しと、本文の段落。見どころ（guide.test.tsx で調べる）は除く。英語に切り替えていれば、英語の欄 */
function panel(name = '解説'): readonly string[] {
  const story = region(name);
  const heading = within(story).getAllByRole('heading').map(({ textContent }) => textContent);
  return [...heading, ...[...story.querySelectorAll('p')].filter((p) => p.closest('[role=status], [data-guide]') === null).map(({ textContent }) => textContent)];
}

describe('解説の欄（UI-05）', () => {
  it.each([...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr])('%s: 見出し・段落・できごとを、日本語でも英語でも、そのまま出す', (id) => {
    show();
    choose(id);
    const player = createPlayer<ReactorType>(plantFor(id));
    player.setAnimated(false);
    const teller = createTeller<ReactorType>(player);
    const check = (): void => {
      for (const [language, button, name] of [['en', 'English', 'What happened'], ['ja', '日本語', '解説']] as const) {
        press(button);
        const { headline, topics, events } = tellStory(teller.story, TEXTS[language]);
        // 始めは、予定の操作だけを、いちばん前に移す（P135）。ほかは、話題の順のまま
        const isFirst = ({ kind }: { readonly kind: string }): boolean => player.subject.state.tick === 0 && kind === 'planned';
        const told = [true, false].flatMap((first) => topics.filter((_, i) => isFirst(teller.story.topics[i]!) === first));
        expect(panel(name)).toEqual([headline, ...told, ...(events === null ? [] : [events])]);
      }
    };
    check();
    press('1 分');
    player.setLength(60);
    for (let count = 0; count < 3; count += 1) {
      press('Step ▶');
      settle();
      player.step();
      while (player.isBusy) player.advance(1, () => true);
      teller.advance(0);
      check();
    }
  });

  it('話題に書いていないできごとは、終わりに並べる', () => {
    show();
    choose('rod-out-1');
    press('次のできごとまで');
    settle();
    press('1 分');
    press('Step ▶');
    settle();
    expect(panel().at(-1)).toBe('できごと: 15.7 秒に制御棒が目標に着いた（17%）');
  });

  it('読み上げで知らせるのは、止まったわけだけ。段落は含まない（UI-12）', () => {
    show();
    choose('load-drop-1');
    expect(reason()).toBe('');
    press('次のできごとまで');
    settle();
    expect(reason()).toBe('予定の操作の直前です。');
    expect(within(region('解説')).getByRole('status').querySelectorAll('p')).toHaveLength(1);
    expect(panel().join()).not.toContain('予定の操作の直前です。');
  });

  it('長い計算の間は、始める前の解説を残し、計算している時刻を添える。止めても、途中の記録は残らない（ENG-08）', () => {
    show();
    const before = panel();
    press('10 分');
    setCost(20);
    press('Step ▶');
    pass(4);
    const working = panel();
    expect([working[0], working[1], working.slice(2)]).toEqual([before[0], expect.stringMatching(/^計算しています（[\d.]+ 秒）。$/), before.slice(1)]);
    press('■ 止める');
    settle();
    expect([panel(), history()]).toEqual([before, '0 秒、0 / 0']);
  });

  it('Run の間は、1 秒ごとに書き換える。Pause で、いまの記録の解説になる', () => {
    show();
    choose('rod-out-1');
    press('▶ Run');
    const seen: (string | null)[] = [];
    for (let count = 0; count < 300; count += 1) {
      pass(1);
      const { textContent } = within(region('解説')).getByRole('heading');
      if (seen.at(-1) !== textContent) seen.push(textContent);
    }
    // 描画 300 回は、約 5 秒。始まりの解説と、その後の 4〜5 回
    expect([seen[0], seen.length >= 5, seen.length <= 6]).toEqual(['始まり（0 秒）', true, true]);
    press('⏸ Pause'); // 次の描画を待たずに、値の欄と同じ記録になる
    const time = history().split('、')[0]!;
    expect(panel()[0]).toBe(`${Number(time.split(' ')[0]) - 1} 秒 → ${time}`);
    slide(/^履歴/, 0);
    expect(panel()[0]).toBe('始まり（0 秒）');
    expect(within(region('解説')).getAllByRole('status')).toHaveLength(1);
  });
});
