import { isStart } from '../../engine';
import type { Shared } from '../../share';
import { differing, type Settings, settingsOf, usualOf } from '../../share/experiment';
import type { Player } from './player';

// 見どころを出すか（UI-33、docs/architecture.md 10.3）。文は src/text/ の guide が持つ。
// いまの状態と値だけで決め、実験を選んだばかりかは、覚えておかない（AD-63）。

type Sample = Shared['sample'];

export interface Guide {
  readonly sample: Sample;
  /** 始めまで戻して、先の記録が残っているか。そのまま進めると、記録をたどるので、先に `Reset` を押す（P137） */
  readonly hasLater: boolean;
  /** 書いてある操作に、狭い窓では「ほかの操作」の中にあるものがあるか。`Reset` も、その中にある */
  readonly hasFolded: boolean;
}

/** 見どころに、狭い窓でたたむ操作（1 区間、制御棒・負荷・ポンプ・流量）が出てくる実験 */
const FOLDED: ReadonlySet<Sample> = new Set(['steady-1', 'rod-out-1', 'load-drop-1', 'xenon-day-1', 'boron-dilute-1', 'auto-step-1', 'bwr-steady-1', 'bwr-flow-1'] satisfies readonly Sample[]);

/** 実験の、組み替える前の値。定義を検査して求めるので、1 度だけにする */
const usuals = new Map<Sample, Settings>();
function isUsual(plant: Player['plant'], sample: Sample): boolean {
  let usual = usuals.get(sample);
  if (usual === undefined) usuals.set(sample, (usual = usualOf(sample)));
  return differing(settingsOf(plant), usual).length === 0;
}

/** 始めの状態で、どの値も実験の定義のままなら、見どころ。ほかは null */
export function guideOf({ plant, subject: { state, position }, latest, working }: Player, sample: Sample): Guide | null {
  if (working !== null || state.tick !== 0 || !isStart(plant, state) || !isUsual(plant, sample)) return null;
  const hasLater = latest > position;
  return { sample, hasLater, hasFolded: hasLater || FOLDED.has(sample) };
}
