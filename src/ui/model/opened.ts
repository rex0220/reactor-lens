import { decodeShare, encodeShare, type Shared, type ShareProblem } from '../../share';
import { plantOf } from '../../share/experiment';
import { firstLookOf, type Look } from '../../share/look';
import { createPlayer, type Player } from './player';

// 共有 URL と画面の間（docs/architecture.md 5.12）。アドレスを読み書きするのは hooks/use-address.ts。

/** 題名の行の下に出す知らせ。言語を替えられるように、文ではなく種類で持つ */
export type Notice =
  /** 開けなかった。`isStart` は、代わりに定格運転を出したか。偽なら、画面はそのまま */
  | { readonly kind: 'problem'; readonly problem: ShareProblem; readonly isStart: boolean }
  /** 直前の記録を使えなかった */
  | { readonly kind: 'dropped' }
  /** いまの状態を URL にできなかった */
  | { readonly kind: 'beyond' }
  /** 自動でコピーできなかった */
  | { readonly kind: 'manual'; readonly address: string };

/** 開いた実験と見え方。1 区間の長さは、`player` に入れてある */
export interface Opened {
  readonly sample: Shared['sample'];
  readonly player: Player;
  readonly look: Look;
  readonly notice: Notice | null;
}

const FIRST: Shared['sample'] = 'steady-1';

/** 何も書かれていない URL で開く画面。定格運転の初め */
export function openStart(notice: Notice | null = null): Opened {
  const plant = plantOf(FIRST);
  return { sample: FIRST, player: createPlayer(plant), look: firstLookOf(plant), notice };
}

/** `#` の後ろの文字を開く。だめなら、その理由 */
export function openText(text: string): Opened | ShareProblem {
  const result = decodeShare(text);
  if (!result.ok) return result.problem;
  const { sample, plant, opening, look, length } = result.shared;
  const player = createPlayer(plant, { opening });
  player.setLength(length);
  return { sample, player, look, notice: player.droppedBefore ? { kind: 'dropped' } : null };
}

/** いまの記録と見え方を、`#` の後ろに書く文字にする。できなければ null */
export function textOf({ sample, player, look }: Omit<Opened, 'notice'>, length = player.length): string | null {
  const { plant, record, oldest } = player;
  const before = record.position > oldest ? player.recordAt(record.position - 1).state : null;
  return encodeShare({ sample, plant, opening: { state: record.state, before }, look, length });
}
