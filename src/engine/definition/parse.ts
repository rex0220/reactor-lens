import { TENTHS } from '../units';
import { compilePlant, type Plant } from './compile';
import type { ControlChange, Diagnostic, PlantDefinition, ScheduledDefinition } from './types';

export const FORMAT = 'reactor-lens-plant';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly plant: Plant }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type Fields = Readonly<Record<string, unknown>>;

/** 数の範囲。端の値を含む。JSON の単位のまま比べる（設計書 3.2） */
export interface Range {
  readonly min: number;
  readonly max: number;
}
const between = (min: number, max: number): Range => ({ min, max });
/** 標準の値に固定する項目（P9）。後の版で標準の値を変えても、公開した定義の意味が変わらないように、定義には書く */
const only = (value: number): Range => ({ min: value, max: value });
const contains = ({ min, max }: Range, value: number): boolean => value >= min && value <= max;
const describe = ({ min, max }: Range): string => (min === max ? `標準の値 ${min} だけを使えます。` : `${min} 以上 ${max} 以下にしてください。`);

type NumberKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];
type Ranges<T> = Readonly<Record<NumberKeys<T>, Range>>;

// 範囲の端は、十進の数で書く。`36 × 1.2` のように計算すると、丸め誤差で、端の値そのものが外れる
/** 炉心の値の範囲。画面で組み替えられるのは、`doppler` と `moderator`（pcm/K） */
export const CORE_RANGES: Ranges<PlantDefinition['core']> = {
  power: only(3000),
  fuelTemperature: between(581.6, 718.4),
  fuelHeatCapacity: between(28.8, 43.2),
  filmShare: only(0.05),
  delayedFraction: only(650),
  generationTime: only(20),
  doppler: between(-5, 0),
  moderator: between(-40, 0),
  fuelLimit: only(1500),
};
const RODS: Ranges<PlantDefinition['rods']> = { worth: only(4000), strokeTime: only(190), scramWorth: only(4526) };
const PRIMARY: Ranges<PlantDefinition['primary']> = {
  inlet: only(290),
  outlet: only(326),
  heatCapacity: between(1000, 1500),
  expansion: between(0.7488, 1.1232),
  coastdown: between(8, 12),
  buoyancy: only(0.011),
};
const PRESSURIZER: Ranges<PlantDefinition['pressurizer']> = {
  pressure: only(15.5),
  water: only(24.6),
  steam: only(21.4),
  spray: between(0.16, 0.24),
  heater: only(0.0152),
  reliefFlow: between(0.392, 0.588),
  reliefOpen: only(16.2),
  reliefClose: only(16.06),
};
const SECONDARY: Ranges<PlantDefinition['secondary']> = {
  temperature: between(268.4, 281.6),
  heatCapacity: between(720, 1080),
  tubeShare: only(0.25),
  loadRate: only(20),
  dumpFrom: only(292),
  dumpSlope: between(300, 450),
  dumpMax: only(3600),
  electric: only(1000),
};
const XENON: Ranges<NonNullable<PlantDefinition['xenon']>> = { worth: only(2850), iodineHalfLife: only(6.6), xenonHalfLife: only(9.1), iodineYield: only(5.9), xenonYield: only(0.3), burnup: only(3.3) };
/** 選べるホウ素の濃度（ppm）。真水で薄めても 0 にはならないので、下の端は 1（AD-32） */
export const BORON_RANGE = between(1, 2000);
const BORON: Ranges<NonNullable<PlantDefinition['boron']>> = { worth: only(-8), start: BORON_RANGE, dilution: only(12), boration: only(3), supply: only(7000) };
const TRIPS: Ranges<PlantDefinition['trips']> = { power: only(118), highPressure: only(16.55), lowPressure: only(12.96), flow: only(90) };
const START: Ranges<PlantDefinition['start']> = { power: between(10, 100), rod: only(20) };
/** 操作の数の範囲（%） */
export const CONTROL_RANGES = { rod: between(0, 100), pumpSpeed: between(50, 110), load: between(0, 110) } as const;
const SWITCHES = ['pump', 'autoScram'] as const;

/** 予定の操作の時刻（秒）と、件数 */
const SCHEDULE_TIME = between(0.1, 86_400);
const MAX_SCHEDULE = 8;
const MAX_NAME = 60;
/** 書けば計算する項目。両方書くか、どちらも書かない（DEF-09、AD-30） */
const SLOW = ['xenon', 'boron'] as const;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isSwitch = (value: unknown): value is boolean => typeof value === 'boolean';
const isTrue = (value: unknown): value is true => value === true;
const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const isName = (value: unknown): value is string => typeof value === 'string' && value !== '' && [...value].length <= MAX_NAME;
const keysOf = <T extends object>(ranges: T): (keyof T & string)[] => Object.keys(ranges) as (keyof T & string)[];

/** `JSON.parse` した値を検査し、動かせる原子炉にする。見つかる誤りは、まとめて返す（DEF-02・DEF-03・DEF-08）。 */
export function parsePlant(input: unknown): ParseResult {
  const found: Diagnostic[] = [];
  const failed = (): ParseResult => ({ ok: false, diagnostics: found });
  const report = (where: string, message: string, kind: Diagnostic['kind'] = 'error'): void => void found.push({ kind, where, message });

  // 形式・版・炉型が違えば、ほかの項目の意味も分からないので、ここでやめる
  if (!isFields(input)) {
    report('', '定義は、JSON のオブジェクトにしてください。');
    return failed();
  }
  if (input.format !== FORMAT) {
    report('format', `形式は "${FORMAT}" にしてください。`);
    return failed();
  }
  if (input.version !== VERSION) {
    report('version', `読める版は ${VERSION} だけです。`);
    return failed();
  }
  if (input.type === 'bwr') {
    report('type', '沸騰水型（"bwr"）は、まだ動かせません。', 'unsupported');
    return failed();
  }
  if (input.type !== 'pwr') {
    report('type', '炉型は "pwr" にしてください。');
    return failed();
  }

  const pathOf = (where: string, key: string): string => {
    if (!/^\w+$/.test(key)) return `${where}[${JSON.stringify(key)}]`; // `core.power` という名前と、core の中の power を区別する
    return where === '' ? key : `${where}.${key}`;
  };
  const checkUnknown = (fields: Fields, where: string, keys: readonly string[]): void => {
    for (const key of Object.keys(fields)) if (!keys.includes(key)) report(pathOf(where, key), '知らない項目です。');
  };
  /** 項目の値が条件に合えば返す。無いこと、型の違いは知らせる。 */
  const read = <T>(fields: Fields, where: string, key: string, accepts: (value: unknown) => value is T, expected: string): T | undefined => {
    const value = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (accepts(value)) return value;
    report(pathOf(where, key), Object.hasOwn(fields, key) ? `${expected}にしてください。` : '項目がありません。');
    return undefined;
  };
  const readNumber = (fields: Fields, where: string, key: string, range: Range): number | undefined => {
    const value = read(fields, where, key, isNumber, '数');
    if (value === undefined) return undefined;
    if (contains(range, value)) return value + 0; // -0 を 0 にそろえる
    report(pathOf(where, key), describe(range));
    return undefined;
  };
  /** 数の項目と、入り切りの項目が並ぶ組を読む。 */
  const readGroup = (key: string, ranges: Readonly<Record<string, Range>>, switches: readonly string[] = []): Record<string, unknown> => {
    const fields = read(top, '', key, isFields, 'オブジェクト');
    if (fields === undefined) return {};
    checkUnknown(fields, key, [...keysOf(ranges), ...switches]);
    return {
      ...Object.fromEntries(keysOf(ranges).map((name) => [name, readNumber(fields, key, name, ranges[name] as Range)])),
      ...Object.fromEntries(switches.map((name) => [name, read(fields, key, name, isSwitch, 'true か false ')])),
    };
  };

  const top: Fields = input;
  checkUnknown(top, '', ['format', 'version', 'type', 'name', 'core', 'rods', 'primary', 'pressurizer', 'secondary', 'trips', 'start', 'schedule', ...SLOW]);
  const name = read(top, '', 'name', isName, `1〜${MAX_NAME} 文字の文字列`);
  const groups = {
    core: readGroup('core', CORE_RANGES, ['decayHeat']),
    rods: readGroup('rods', RODS),
    primary: readGroup('primary', PRIMARY),
    pressurizer: readGroup('pressurizer', PRESSURIZER),
    secondary: readGroup('secondary', SECONDARY),
    trips: readGroup('trips', TRIPS),
    start: readGroup('start', START, ['autoScram']),
  };
  const isSlow = SLOW.some((key) => Object.hasOwn(top, key));
  for (const key of SLOW) if (isSlow && !Object.hasOwn(top, key)) report(key, '"xenon" と "boron" は、両方書くか、どちらも書かないでください。');
  const slow = Object.fromEntries(SLOW.filter((key) => Object.hasOwn(top, key)).map((key) => [key, readGroup(key, key === 'xenon' ? XENON : BORON)]));

  const list = read(top, '', 'schedule', isList, '配列') ?? [];
  if (list.length > MAX_SCHEDULE) report('schedule', `予定の操作は ${MAX_SCHEDULE} 件までにしてください。`);
  const schedule: Partial<ScheduledDefinition>[] = [];
  let before = 0; // 1 つ前の、正しく書かれた時刻
  for (const [index, value] of list.slice(0, MAX_SCHEDULE).entries()) {
    const where = `schedule[${index}]`;
    if (!isFields(value)) {
      report(where, 'オブジェクトにしてください。');
      continue;
    }
    checkUnknown(value, where, ['at', 'set']);
    const at = readNumber(value, where, 'at', SCHEDULE_TIME);
    if (at !== undefined) {
      // 剰余では調べない。丸め誤差で、正しい 0.3 も断ってしまう
      if (!Number.isInteger(at * TENTHS)) report(`${where}.at`, '0.1 秒の倍数にしてください。');
      else {
        if (at <= before) report(`${where}.at`, '前の予定より後の時刻にしてください。');
        before = at;
      }
    }
    const fields = read(value, where, 'set', isFields, 'オブジェクト');
    schedule.push({ at, set: fields && readChange(fields, `${where}.set`) } as Partial<ScheduledDefinition>);
  }
  function readChange(fields: Fields, where: string): ControlChange {
    const keys = [...keysOf(CONTROL_RANGES), ...(isSlow ? ['boron'] : []), ...SWITCHES, 'scram'];
    if (!isSlow && Object.hasOwn(fields, 'boron')) report(pathOf(where, 'boron'), 'ホウ素を計算しない定義では、使えません。');
    checkUnknown(fields, where, [...keys, 'boron']);
    if (Object.keys(fields).length === 0) report(where, '操作を 1 つ以上書いてください。');
    const given = keys.filter((key) => Object.hasOwn(fields, key));
    if (given.includes('scram') && given.length > 1) report(where, '"scram" は、ほかの操作と一緒には書けません。');
    const entries: [string, unknown][] = [];
    for (const key of keysOf(CONTROL_RANGES)) if (given.includes(key)) entries.push([key, readNumber(fields, where, key, CONTROL_RANGES[key])]);
    if (given.includes('boron')) entries.push(['boron', readNumber(fields, where, 'boron', BORON_RANGE)]);
    for (const key of SWITCHES) if (given.includes(key)) entries.push([key, read(fields, where, key, isSwitch, 'true か false ')]);
    if (given.includes('scram')) entries.push(['scram', read(fields, where, 'scram', isTrue, 'true ')]);
    return Object.fromEntries(entries);
  }

  if (found.length > 0) return failed();
  // 誤りが無ければ、すべての項目がそろっている
  return { ok: true, plant: compilePlant({ name, ...groups, ...slow, schedule } as unknown as PlantDefinition) };
}
