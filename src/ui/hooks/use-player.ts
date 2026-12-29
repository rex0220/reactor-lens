import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { ReactorType } from '../../engine';
import { type Comparer, createComparer } from '../model/compare';
import { createDrift, type Drift } from '../model/drift';
import type { Player, Shown } from '../model/player';
import { createTeller, type Teller } from '../model/teller';

// ブラウザーの描画の時刻と、再生（model/player.ts）をつなぐ（docs/architecture.md 5.5）。
// 図は描画のたびに、文字と数字は毎秒 10 回まで描き直す。時刻を読むのは、このファイルだけ。

/** 動いている間に、文字と数字を描き直す間隔（ミリ秒） */
const REFRESH_INTERVAL = 100;
/** 1 回の描画で、計算に使う時間の目安（ミリ秒）。再生と、「前と後」の表 */
const BUDGET = 12;
const TABLE_BUDGET = 6;
/** 描画の間隔の上限（ミリ秒）。裏に回したタブに戻ったとき、空いた時間のぶんを一度に進めない */
const LONGEST_GAP = 100;

export interface PlayerHandle<T extends ReactorType = ReactorType> {
  readonly player: Player<T>;
  /** いま出す解説 */
  readonly teller: Teller;
  /** 前と後の表。組み替える前の原子炉も、ここが持つ */
  readonly comparer: Comparer;
  /** 流れの印のずれ */
  readonly drift: Drift<T>;
  /** 操作する。動きが始まれば、描画のたびに進める */
  readonly act: (change: (player: Player) => void) => void;
  /** 別の再生に替える。速さと、できごとで止めるかは保つ。`earlier` は、組み替える前の原子炉 */
  readonly open: (next: Player, earlier?: Player | null) => void;
  /** 図に見せる瞬間が変わりうるときに、呼んでもらう */
  readonly watch: (tell: () => void) => () => void;
}

/** いまから `milliseconds` ミリ秒の間は true を返す */
const within = (milliseconds: number): (() => boolean) => {
  const deadline = performance.now() + milliseconds;
  return () => performance.now() < deadline;
};

type Playing = Pick<PlayerHandle, 'player' | 'teller' | 'comparer' | 'drift'>;
const begin = (player: Player, earlier: Player | null): Playing => ({ player, teller: createTeller(player), comparer: createComparer(player, earlier), drift: createDrift(player) });

export function usePlayer(first: Player): PlayerHandle {
  const [playing, setPlaying] = useState(() => begin(first, null));
  const { player, teller, comparer, drift } = playing;
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const watchers = useRef(new Set<() => void>());
  /** 予約した描画の番号。替わっていたら、前の描画は何もしない */
  const turn = useRef(0);
  const isBooked = useRef(false);

  const start = useCallback((): void => {
    if (isBooked.current || !(player.isBusy || comparer.isBusy)) return;
    isBooked.current = true;
    const mine = (turn.current += 1);
    let before = performance.now();
    let written = before;
    const draw = (now: number): void => {
      if (mine !== turn.current) return;
      const gap = Math.min(Math.max(now - before, 0), LONGEST_GAP) / 1000;
      before = Math.max(now, before);
      const wasLong = player.working !== null;
      player.advance(gap, within(BUDGET));
      teller.advance(gap);
      comparer.advance(gap, within(TABLE_BUDGET));
      drift.advance(gap);
      for (const tell of watchers.current) tell();
      isBooked.current = player.isBusy || comparer.isBusy;
      const isTurned = (player.working !== null) !== wasLong;
      if (!isBooked.current || isTurned || now - written >= REFRESH_INTERVAL) {
        written = now;
        // 受け付けなくなったのに、押せるように見える間を作らない（5.5、1S-02）
        if (isTurned) flushSync(refresh);
        else refresh();
      }
      if (isBooked.current) requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }, [player, teller, comparer, drift]);

  const act = useCallback<PlayerHandle['act']>(
    (change) => {
      change(player);
      teller.advance(0);
      comparer.advance(0, () => false);
      for (const tell of watchers.current) tell();
      refresh();
      start();
    },
    [player, teller, comparer, start],
  );

  const open = useCallback(
    (next: Player, earlier: Player | null = null): void => {
      player.pause(); // 計算の間に押されたことが残っていても、新しい原子炉には入れない
      next.setSpeed(player.speed);
      next.setStopsAtEvents(player.stopsAtEvents);
      setPlaying(begin(next, earlier));
    },
    [player],
  );

  const watch = useCallback((tell: () => void) => {
    watchers.current.add(tell);
    return () => void watchers.current.delete(tell);
  }, []);

  // 画面が消えたとき、原子炉を替えたときは、前の描画の予約を捨てる
  useEffect(
    () => () => {
      turn.current += 1;
      isBooked.current = false;
    },
    [start],
  );
  // 「前と後」の欄を開くと、止まっていても、計算が要ることがある。開いたことは、描いてみるまで分からない
  useEffect(start);

  // OS で「視差効果を減らす」を選んでいる人には、途中を見せず、記録の値だけを出す（UI-12）
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (): void => act((target) => target.setAnimated(!calm.matches));
    apply();
    calm.addEventListener('change', apply);
    return () => calm.removeEventListener('change', apply);
  }, [act]);

  return { ...playing, act, open, watch };
}

/** 図に見せる瞬間。変わるたびに、呼んだ部品だけを描き直す */
export const useShown = <T extends ReactorType>({ player, watch }: Pick<PlayerHandle<T>, 'player' | 'watch'>): Shown<T> => useSyncExternalStore(watch, () => player.shown);
