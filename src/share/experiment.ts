import { BORON_RANGE, BWR_CORE_RANGES, type Controls, type ControlsOf, CORE_RANGES, initialState, parsePlant, type ParseResult, type Plant, type PlantOf, type Range, type ReactorType } from '../engine';
import { type SampleId, SAMPLES, type TypeOf } from '../samples';

// 画面で組み替えられる値（UI-10・UI-21。docs/architecture.md 5.11・5.12・7.8・9.8、AD-26）。単位は、定義の JSON と同じ。

/** 欄で組み替える値。変えたら、始めからやり直す（DEF-05） */
export interface BuildSettings {
  /** ドップラーの係数（pcm/K） */
  readonly doppler: number;
  /** 減速材の係数（pcm/K）。加圧水型だけ */
  readonly moderator?: number;
  /** ボイド係数（pcm/%）。沸騰水型だけ */
  readonly void?: number;
  /** 崩壊熱を出すか */
  readonly decay: boolean;
}
/** 組み替える値と、操作の値のうち、引き継ぐもの（P18・P101） */
export interface Settings extends BuildSettings {
  /** 自動スクラムの始めの値 */
  readonly auto: boolean;
  /** 制御棒の自動の調整の始めの値。それを計算する原子炉だけ */
  readonly rodAuto?: boolean;
}
export type BuildKey = keyof BuildSettings;
export type SettingKey = keyof Settings;
/** 数で書く値 */
export type NumberKey = 'doppler' | 'moderator' | 'void';

/** 炉型ごとの、数で書く値 */
export const NUMBER_KEYS = { pwr: ['doppler', 'moderator'], bwr: ['doppler', 'void'] } as const satisfies Record<ReactorType, readonly NumberKey[]>;
/** 並べる順。共有 URL も、この順で書く（5.12・7.10・9.10） */
export const SETTING_KEYS = ['doppler', 'moderator', 'void', 'decay', 'auto', 'rodAuto'] as const satisfies readonly SettingKey[];
/** ドップラーの係数の範囲は、どちらの炉型でも同じ */
export const BUILD_RANGES: Readonly<Record<NumberKey, Range>> = { doppler: CORE_RANGES.doppler, moderator: CORE_RANGES.moderator, void: BWR_CORE_RANGES.void };
/** 操作の欄で受け付ける、ホウ素の目標の範囲（ppm） */
export const BORON_GOALS: Range = BORON_RANGE;

/** 原子炉に入っている、組み替えられる値 */
export function settingsOf(plant: Plant): Settings {
  const { core, start } = plant.definition;
  const shared = { decay: core.decayHeat, auto: start.autoScram };
  if (plant.type === 'bwr') return Object.freeze({ doppler: core.doppler, void: plant.definition.core.void, ...shared });
  const { rodControl } = plant;
  return Object.freeze({ doppler: core.doppler, moderator: plant.definition.core.moderator, ...shared, ...(rodControl === null ? {} : { rodAuto: rodControl.isOn }) });
}

const build = (sample: SampleId, changes: object = {}, start: object = {}): ParseResult => {
  const definition = SAMPLES[sample];
  return parsePlant({ ...definition, core: { ...definition.core, ...changes }, start: { ...definition.start, ...start } });
};
/** 実験に、値を当てはめる。値は `parsePlant()` が検査する。実験の原子炉に無い値を入れても、通らない */
export const buildPlant = (sample: SampleId, { decay, auto, rodAuto, ...numbers }: Settings): ParseResult =>
  build(sample, { ...numbers, decayHeat: decay }, { autoScram: auto, ...(rodAuto === undefined ? {} : { rodAuto }) });
/** 実験の原子炉。値があれば、当てはめる。検査を通らなければ例外。画面は、通る値だけを渡す */
export function plantOf<S extends SampleId>(sample: S, settings?: Settings): PlantOf<TypeOf<S>> {
  const result = settings === undefined ? build(sample) : buildPlant(sample, settings);
  if (!result.ok) throw new Error(`${sample} の値が検査を通りません: ${JSON.stringify(result.diagnostics)}`);
  return result.plant as PlantOf<TypeOf<S>>;
}
/** 実験の、組み替える前の値 */
export const usualOf = (sample: SampleId): Settings => settingsOf(plantOf(sample));

/** 標準の原子炉。炉型ごとに、定格運転の実験とする（5.11・7.8） */
const STEADY = { pwr: plantOf('steady-1'), bwr: plantOf('bwr-steady-1') } as const;
/** 標準の値。定格運転の始めの値とする */
export const STANDARD = { pwr: settingsOf(STEADY.pwr), bwr: settingsOf(STEADY.bwr) } as const satisfies Record<ReactorType, Settings>;
/** 制御棒の自動の調整を計算する原子炉では、それを入れて始めるのが標準（9.8） */
const STANDARD_AUTO: Settings = Object.freeze({ ...STANDARD.pwr, rodAuto: true });
export const standardOf = ({ type, rodControl }: Pick<Plant, 'type' | 'rodControl'>): Settings => (rodControl === null ? STANDARD[type] : STANDARD_AUTO);
/**
 * 操作の値の標準。ホウ素の目標だけは、その実験の始めの濃度とする（6.8）。計算しない実験では null。
 * 起動の原子炉では、棒と負荷を、起動の始めの値とする（8.8）。自動の調整を計算する原子炉では、棒を、それにまかせる（9.8）
 */
export function standardControls<T extends ReactorType>(plant: PlantOf<T>): ControlsOf<T>;
export function standardControls({ type, slow, startup, rodControl, start }: Plant): Controls {
  if (type === 'bwr') return initialState(STEADY.bwr).controls;
  return { ...initialState(STEADY.pwr).controls, boron: slow && slow.start.boron, ...(startup === null ? {} : { rod: start.rod, load: start.load }), ...(rodControl === null ? {} : { rod: null }) };
}
export type ControlKey = keyof ControlsOf<'pwr'> | keyof ControlsOf<'bwr'>;
/** 並べる順。操作の欄と同じ */
const CONTROL_KEYS = { pwr: ['rod', 'load', 'pump', 'pumpSpeed', 'boron', 'autoScram'], bwr: ['rod', 'flow', 'valve', 'autoScram'] } as const satisfies { readonly [T in ReactorType]: readonly (keyof ControlsOf<T>)[] };

/** 2 つの値で、違うもの。並べる順に返す */
export const differing = (one: Settings, other: Settings): readonly SettingKey[] => SETTING_KEYS.filter((key) => one[key] !== other[key]);

/** 標準と違う値。`setting` は組み替えた値で、戻すと始めからになる。`control` は、いまの操作の値 */
export type Difference = { readonly kind: 'setting'; readonly key: SettingKey } | { readonly kind: 'control'; readonly key: ControlKey };

/** 操作の値 1 つを、名前で読む */
export const controlOf = (controls: Controls, key: ControlKey): number | boolean | null => (controls as Partial<Record<ControlKey, number | boolean | null>>)[key] as number | boolean | null;

/** 操作で入り切りし、やり直すときに引き継ぐ値の、操作の名前 */
const CARRIED: Partial<Readonly<Record<SettingKey, ControlKey>>> = { auto: 'autoScram', rodAuto: 'rod' };
/** やり直すときに、いまの入り切りを引き継ぐ値か。標準に戻すには、いまの値のまま、やり直せばよい */
export const isCarried = (key: SettingKey): boolean => CARRIED[key] !== undefined;
/** 組み替えた値と、いまの操作の値のうち、標準と違うもの（5.11・9.8）。引き継ぐ値は、いまの操作の値が標準のときだけ挙げる */
export function changesFrom<T extends ReactorType>(plant: PlantOf<T>, controls: ControlsOf<T>): readonly Difference[] {
  const [settings, standard] = [settingsOf(plant), standardControls<T>(plant)];
  const isUsual = (key: ControlKey): boolean => controlOf(controls, key) === controlOf(standard, key);
  const settled = differing(settings, standardOf(plant)).map((key) => ({ kind: 'setting', key }) as const);
  return [
    ...settled.filter(({ key }) => !isCarried(key)),
    ...CONTROL_KEYS[plant.type].filter((key) => !isUsual(key)).map((key) => ({ kind: 'control', key }) as const),
    ...settled.filter(({ key }) => isCarried(key) && isUsual(CARRIED[key] as ControlKey)),
  ];
}
/** やり直すときに引き継ぐ、いまの入り切り（P18・P101） */
export function carriedFrom<T extends ReactorType>({ rodControl }: PlantOf<T>, controls: ControlsOf<T>): Pick<Settings, 'auto' | 'rodAuto'> {
  return { auto: controls.autoScram, ...(rodControl === null ? {} : { rodAuto: controls.rod === null }) };
}
/** ボイド係数が正の、沸騰水型か。正なら、仮の原子炉だと、画面で断る（UI-23・P66） */
export const hasPositiveVoid = (plant: Plant): boolean => plant.type === 'bwr' && plant.definition.core.void > 0;
