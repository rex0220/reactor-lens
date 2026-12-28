import { useRef, useState } from 'react';
import type { SampleId } from '../../samples';
import { type BuildKey, type BuildSettings, type NumberKey, plantOf, settingsOf } from '../../share/experiment';
import { FIRST_LOOK, type Look, wavesOf } from '../../share/look';
import { hasMoved } from '../model/compare';
import { type Notice, type Opened, openStart, openText, textOf } from '../model/opened';
import { createPlayer, type Player } from '../model/player';
import { addressText, addressWith, clearAddress, useAddressChange } from './use-address';
import { type PlayerHandle, usePlayer } from './use-player';

/** 組み替えの欄に書いた、まだ当てはめていない値。数は、書いた文字のまま持つ */
export type Drafts = Partial<Readonly<Record<NumberKey, string>> & { readonly decay: boolean }>;
/** 前と後の、2 通りの比べ方（UI-11） */
export const COMPARISONS = ['operation', 'rebuild'] as const;
export type ComparisonKey = (typeof COMPARISONS)[number];

interface Experiment {
  readonly sample: SampleId;
  readonly drafts: Drafts;
  readonly comparison: ComparisonKey;
  /** 見え方。実験を選び直しても、組み替えても引き継ぐ */
  readonly look: Look;
  readonly notice: Notice | null;
}

/** 動かしている実験（docs/architecture.md 5.11・5.12） */
export interface ExperimentHandle extends Experiment {
  readonly write: (changes: Drafts) => void;
  readonly compare: (comparison: ComparisonKey) => void;
  readonly see: (changes: Partial<Look>) => void;
  /** 実験を選ぶ。組み替えた値も、組み替える前の原子炉も消える */
  readonly choose: (sample: SampleId) => void;
  /** 値を変えて、始めからやり直す。自動スクラムの、いまの入り切りを引き継ぐ（P18） */
  readonly rebuild: (changes: Partial<BuildSettings>) => void;
  readonly closeNotice: () => void;
  /**
   * いまの記録と見え方の URL をコピーし、できたかを `tell` で知らせる。できなければ、知らせを出す。
   * 待つ間に、もう一度コピーするか、別の実験や URL を開いたら、何も出さず、`tell` も呼ばない
   */
  readonly copy: (tell: (isCopied: boolean) => void) => void;
}

/** ページを開いたときの画面（5.12） */
function openPage(): Opened {
  const text = addressText();
  if (text === '') return openStart();
  const opened = openText(text);
  return typeof opened === 'string' ? openStart({ kind: 'problem', problem: opened, isStart: true }) : opened;
}
const experimentOf = ({ sample, look, notice }: Opened): Experiment => ({ sample, look, notice, drafts: {}, comparison: 'operation' });

export function useExperiment(): readonly [PlayerHandle, ExperimentHandle] {
  const [first] = useState(openPage);
  const handle = usePlayer(first.player);
  const [experiment, setExperiment] = useState(() => experimentOf(first));
  const { sample, look } = experiment;
  const change = (changes: Partial<Experiment>): void => setExperiment((now) => ({ ...now, ...changes }));
  /** コピーの番号。替わっていたら、前のコピーの結果は出さない */
  const turn = useRef(0);

  useAddressChange((text) => {
    turn.current += 1;
    const opened = text === '' ? openStart() : openText(text);
    if (typeof opened === 'string') {
      change({ notice: { kind: 'problem', problem: opened, isStart: false } });
      return;
    }
    setExperiment(experimentOf(opened));
    handle.open(opened.player);
  });
  /** 始めからやり直す。アドレスに残っている、前に開いた状態は消す */
  const restart = (next: Player, earlier: Player | null): void => {
    turn.current += 1;
    change({ notice: null });
    next.setLength(handle.player.length);
    handle.open(next, earlier);
    clearAddress();
  };

  const write: ExperimentHandle['write'] = (changes) => setExperiment((now) => ({ ...now, drafts: { ...now.drafts, ...changes } }));
  const compare: ExperimentHandle['compare'] = (comparison) => change({ comparison });
  const see: ExperimentHandle['see'] = (changes) => setExperiment((now) => ({ ...now, look: { ...now.look, ...changes } }));
  const choose: ExperimentHandle['choose'] = (next) => {
    const plant = plantOf(next);
    // 「キセノン」の波形は、計算する実験だけで選べる
    const wave = wavesOf(plant).includes(look.wave) ? look.wave : FIRST_LOOK.wave;
    change({ sample: next, drafts: {}, comparison: 'operation', look: { ...look, wave } });
    restart(createPlayer(plant), null);
  };
  const rebuild: ExperimentHandle['rebuild'] = (changes) => {
    const { player, comparer } = handle;
    player.whenFree(() => {
      const settings = { ...settingsOf(player.plant.definition), auto: player.record.state.controls.autoScram, ...changes };
      // 当てはめた値のほかは、書きかけのまま残す
      setExperiment((now) => ({ ...now, comparison: 'rebuild', drafts: Object.fromEntries(Object.entries(now.drafts).filter(([key]) => changes[key as BuildKey] === undefined)) }));
      restart(createPlayer(plantOf(sample, settings)), hasMoved(player) ? player : comparer.earlier);
    });
  };
  const closeNotice = (): void => change({ notice: null });

  const copy: ExperimentHandle['copy'] = (tell) => {
    const mine = (turn.current += 1);
    const { player } = handle;
    const { length } = player; // 待つ間に変えても、押したときの長さを書く
    const send = async (): Promise<void> => {
      const text = textOf({ sample, player, look }, length);
      const address = addressWith(text ?? '');
      let isCopied = text !== null;
      try {
        if (isCopied) await navigator.clipboard.writeText(address);
      } catch {
        isCopied = false; // 許されていないか、https でないか、押してから時間がたった
      }
      if (mine !== turn.current) return;
      change({ notice: isCopied ? null : text === null ? { kind: 'beyond' } : { kind: 'manual', address } });
      tell(isCopied);
    };
    handle.act((now) => now.present(() => void send()));
  };
  return [handle, { ...experiment, write, compare, see, choose, rebuild, closeNotice, copy }];
}
