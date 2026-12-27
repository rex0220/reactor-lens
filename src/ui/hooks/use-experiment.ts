import { useState } from 'react';
import type { SampleId } from '../../samples';
import { type BuildKey, type BuildSettings, type NumberKey, plantOf, settingsOf } from '../../share/experiment';
import { hasMoved } from '../model/compare';
import { createPlayer } from '../model/player';
import { type PlayerHandle, usePlayer } from './use-player';

/** 組み替えの欄に書いた、まだ当てはめていない値。数は、書いた文字のまま持つ */
export type Drafts = Partial<Readonly<Record<NumberKey, string>> & { readonly decay: boolean }>;
/** 前と後の、2 通りの比べ方（UI-11） */
export const COMPARISONS = ['operation', 'rebuild'] as const;
export type ComparisonKey = (typeof COMPARISONS)[number];

/** 動かしている実験（docs/architecture.md 5.11） */
export interface ExperimentHandle {
  readonly sample: SampleId;
  readonly drafts: Drafts;
  readonly comparison: ComparisonKey;
  readonly write: (changes: Drafts) => void;
  readonly compare: (comparison: ComparisonKey) => void;
  /** 実験を選ぶ。組み替えた値も、組み替える前の原子炉も消える */
  readonly choose: (sample: SampleId) => void;
  /** 値を変えて、始めからやり直す。自動スクラムの、いまの入り切りを引き継ぐ（P18） */
  readonly rebuild: (changes: Partial<BuildSettings>) => void;
}

const FIRST: SampleId = 'steady-1';

export function useExperiment(): readonly [PlayerHandle, ExperimentHandle] {
  const handle = usePlayer(() => createPlayer(plantOf(FIRST)));
  const [sample, setSample] = useState(FIRST);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [comparison, compare] = useState<ComparisonKey>('operation');

  const choose: ExperimentHandle['choose'] = (next) => {
    setSample(next);
    setDrafts({});
    compare('operation');
    handle.open(createPlayer(plantOf(next)));
  };
  const rebuild: ExperimentHandle['rebuild'] = (changes) => {
    const { player, comparer } = handle;
    player.whenFree(() => {
      const settings = { ...settingsOf(player.plant.definition), auto: player.record.state.controls.autoScram, ...changes };
      setDrafts((now) => Object.fromEntries(Object.entries(now).filter(([key]) => changes[key as BuildKey] === undefined)));
      compare('rebuild');
      handle.open(createPlayer(plantOf(sample, settings)), hasMoved(player) ? player : comparer.earlier);
    });
  };
  const write: ExperimentHandle['write'] = (changes) => setDrafts((now) => ({ ...now, ...changes }));
  return [handle, { sample, drafts, comparison, write, compare, choose, rebuild }];
}
