import { BORON_RANGE, type Controls, CORE_RANGES, initialState, parsePlant, type ParseResult, type Plant, type PlantDefinition, type Range } from '../engine/pwr-only';
import { type SampleId, SAMPLES } from '../samples';

// 画面で組み替えられる値（UI-10。docs/architecture.md 5.11・5.12、AD-26）。単位は、定義の JSON と同じ。

/** 欄で組み替える値。変えたら、始めからやり直す（DEF-05） */
export interface BuildSettings {
  /** ドップラーの係数と、減速材の係数（pcm/K） */
  readonly doppler: number;
  readonly moderator: number;
  /** 崩壊熱を出すか */
  readonly decay: boolean;
}
/** 組み替える値と、操作の値のうち、ただ 1 つ引き継ぐもの（P18） */
export interface Settings extends BuildSettings {
  /** 自動スクラムの始めの値 */
  readonly auto: boolean;
}
export type BuildKey = keyof BuildSettings;
export type SettingKey = keyof Settings;
/** 数で書く値 */
export type NumberKey = 'doppler' | 'moderator';

export const NUMBER_KEYS = ['doppler', 'moderator'] as const satisfies readonly NumberKey[];
export const BUILD_KEYS = [...NUMBER_KEYS, 'decay'] as const satisfies readonly BuildKey[];
/** 並べる順。共有 URL も、この順で書く（5.12） */
export const SETTING_KEYS = [...BUILD_KEYS, 'auto'] as const satisfies readonly SettingKey[];
export const BUILD_RANGES: Readonly<Record<NumberKey, Range>> = { doppler: CORE_RANGES.doppler, moderator: CORE_RANGES.moderator };
/** 操作の欄で受け付ける、ホウ素の目標の範囲（ppm） */
export const BORON_GOALS: Range = BORON_RANGE;

/** 定義に入っている、組み替えられる値 */
export const settingsOf = ({ core, start }: Pick<PlantDefinition, 'core' | 'start'>): Settings =>
  Object.freeze({ doppler: core.doppler, moderator: core.moderator, decay: core.decayHeat, auto: start.autoScram });

/** 実験の、組み替える前の値 */
export const usualOf = (sample: SampleId): Settings => settingsOf(SAMPLES[sample]);

/** 実験に、値を当てはめる。値は `parsePlant()` が検査する */
export function buildPlant(sample: SampleId, { doppler, moderator, decay, auto }: Settings): ParseResult {
  const definition = SAMPLES[sample];
  return parsePlant({ ...definition, core: { ...definition.core, doppler, moderator, decayHeat: decay }, start: { ...definition.start, autoScram: auto } });
}
/** 実験に、値を当てはめた原子炉。検査を通らなければ例外。画面は、通る値だけを渡す */
export function plantOf(sample: SampleId, settings: Settings = usualOf(sample)): Plant {
  const result = buildPlant(sample, settings);
  if (!result.ok) throw new Error(`${sample} の値が検査を通りません: ${JSON.stringify(result.diagnostics)}`);
  return result.plant;
}

/** 標準の値。定格運転の始めの値とする（5.11） */
const STEADY = plantOf('steady-1');
export const STANDARD: Settings = settingsOf(STEADY.definition);
const STEADY_CONTROLS = initialState(STEADY).controls;
/** 操作の値の標準。ホウ素の目標だけは、その実験の始めの濃度とする（6.8）。計算しない実験では null */
export const standardControls = ({ slow }: Pick<Plant, 'slow'>): Controls => ({ ...STEADY_CONTROLS, boron: slow && slow.start.boron });
/** 並べる順。操作の欄と同じ */
const CONTROL_KEYS = ['rod', 'load', 'pump', 'pumpSpeed', 'boron', 'autoScram'] as const satisfies readonly (keyof Controls)[];

/** 2 つの値で、違うもの。並べる順に返す */
export const differing = (one: Settings, other: Settings): readonly SettingKey[] => SETTING_KEYS.filter((key) => one[key] !== other[key]);

/** 標準と違う値。`setting` は組み替えた値で、戻すと始めからになる。`control` は、いまの操作の値 */
export type Difference = { readonly kind: 'setting'; readonly key: SettingKey } | { readonly kind: 'control'; readonly key: (typeof CONTROL_KEYS)[number] };

/** 組み替えた値と、いまの操作の値のうち、標準と違うもの（5.11）。自動スクラムの始めの値は、いまの値が標準のときだけ挙げる */
export function changesFrom(plant: Plant, controls: Controls): readonly Difference[] {
  const [settings, standard] = [settingsOf(plant.definition), standardControls(plant)];
  return [
    ...BUILD_KEYS.filter((key) => settings[key] !== STANDARD[key]).map((key) => ({ kind: 'setting', key }) as const),
    ...CONTROL_KEYS.filter((key) => controls[key] !== standard[key]).map((key) => ({ kind: 'control', key }) as const),
    ...(settings.auto !== STANDARD.auto && controls.autoScram === standard.autoScram ? [{ kind: 'setting', key: 'auto' } as const] : []),
  ];
}
