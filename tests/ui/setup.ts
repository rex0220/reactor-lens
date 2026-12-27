import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';

// 画面を動かすテストの準備（docs/architecture.md 5.14）。時刻は、テストが進める。
// 並び・見た目・フォーカスの動きは、ここでは分からないので、本物の Chrome で見る。

/** 時刻（ミリ秒）。cost は、時刻を 1 回読むたびに過ぎる時間で、計算に使う時間を表す */
const clock = { now: 0, cost: 0 };
/** 予約された描画。取り消しても残し、前の描画が何もしないことも確かめる */
let frames: FrameRequestCallback[] = [];
let isCalm = false;
const calmWatchers = new Set<() => void>();

/** 描画を 1 回進める。`look` は、描画が終わったすぐ後、後回しにした描き直しの前に呼ぶ */
export function frame(milliseconds = 16, look?: () => void): void {
  clock.now += milliseconds;
  const due = frames;
  frames = [];
  act(() => {
    for (const draw of due) draw(clock.now);
    look?.();
  });
}
export const isBooked = (): boolean => frames.length > 0;
export const setCost = (cost: number): void => void (clock.cost = cost);
/** 本物のブラウザーは、`<dialog>` の close の出来事を、閉じた後の別の仕事として届ける。ためておき、`deliverClose` で届ける */
const closing: HTMLDialogElement[] = [];
export function deliverClose(): void {
  act(() => {
    for (const element of closing.splice(0)) element.dispatchEvent(new Event('close'));
  });
}
/** OS の「視差効果を減らす」を切り替える */
export function setCalm(next: boolean): void {
  isCalm = next;
  act(() => {
    for (const tell of calmWatchers) tell();
  });
}

// happy-dom は、`history.replaceState()` の後にも、遅れて `hashchange` を出す。本物のブラウザーは出さないので、止める。
// テストが出すのは、ふつうの `Event`
addEventListener('hashchange', (event) => {
  if (event instanceof HashChangeEvent) event.stopImmediatePropagation();
});

beforeEach(() => {
  history.replaceState(null, '', '/');
  Object.assign(clock, { now: 0, cost: 0 });
  frames = [];
  isCalm = false;
  localStorage.clear();
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja-JP');
  vi.spyOn(performance, 'now').mockImplementation(() => (clock.now += clock.cost));
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback): number => frames.push(draw));
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(prefers-reduced-motion: reduce)' && isCalm;
    },
    addEventListener: (_: string, tell: () => void) => void calmWatchers.add(tell),
    removeEventListener: (_: string, tell: () => void) => void calmWatchers.delete(tell),
  }));
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute('open');
    closing.push(this);
  });
  vi.spyOn(console, 'error');
});

afterEach(() => {
  // 遅れて届いても、案内が開いているかも、フォーカスも変わらない
  const now = (): readonly unknown[] => [document.querySelector('dialog'), document.activeElement];
  const before = now();
  deliverClose();
  expect(now()).toEqual(before);
  cleanup();
  expect(calmWatchers.size).toBe(0);
  // React の知らせ（鍵の重なりや、誤った入れ子など）が、1 つも無い
  expect(vi.mocked(console.error).mock.calls).toEqual([]);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
