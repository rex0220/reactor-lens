// 定義の JSON の検査（DEF-02・DEF-03・DEF-08。設計書 3.2・7.3）。項目の表は炉型で分け、調べ方と知らせ方は、同じものを使う
import type { Plant, PlantOf, ReactorType } from '../kinds';
import { TENTHS } from '../units';
import { BWR_SHAPE } from './bwr-ranges';
import { PWR_AUTO_SHAPE, PWR_SHAPE, PWR_STARTUP_SHAPE } from './ranges';
import { between, type Range, type Shape } from './shape';
import type { Diagnostic } from './types';

export const FORMAT = 'reactor-lens-plant';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly plant: Plant }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type Fields = Readonly<Record<string, unknown>>;

const SHAPES: { readonly [T in ReactorType]: Shape<T> } = { pwr: PWR_SHAPE, bwr: BWR_SHAPE };
/** 止まっている状態から始める定義の表（DEF-15）。計算できない炉型では `null` */
const STARTUP_SHAPES: { readonly [T in ReactorType]: Shape<T> | null } = { pwr: PWR_STARTUP_SHAPE, bwr: null };
/** 使う表を、上から順に決める（設計書 9.3）。沸騰水型に `rodControl` があるときは、いつもの表の、断る項目になる */
const shapeOf = (type: ReactorType, isStartup: boolean, hasRodControl: boolean): Shape<'pwr'> | Shape<'bwr'> | null => {
  if (isStartup) return STARTUP_SHAPES[type];
  return type === 'pwr' && hasRodControl ? PWR_AUTO_SHAPE : SHAPES[type];
};
const UNKNOWN: Omit<Diagnostic, 'where'> = { kind: 'error', message: '知らない項目です。' };
const isReactorType = (value: unknown): value is ReactorType => typeof value === 'string' && Object.hasOwn(SHAPES, value);

const contains = ({ min, max }: Range, value: number): boolean => value >= min && value <= max;
const describe = ({ min, max }: Range): string => (min === max ? `標準の値 ${min} だけを使えます。` : `${min} 以上 ${max} 以下にしてください。`);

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
  if (!isReactorType(input.type)) {
    report('type', '炉型は "pwr" か "bwr" にしてください。');
    return failed();
  }
  const isStartup = isFields(input.start) && Object.hasOwn(input.start, 'critical');
  const shape = shapeOf(input.type, isStartup, Object.hasOwn(input, 'rodControl'));
  if (!shape) {
    report('start.critical', '沸騰水型では、起動を計算できません。', 'unsupported');
    return failed();
  }
  return parseFields(input, shape as Shape, found);
}

/** 項目を、表に合わせて調べる。`shape` は、その炉型と始め方のもの */
function parseFields<T extends ReactorType>(top: Fields, shape: Shape<T>, found: Diagnostic[]): ParseResult {
  const failed = (): ParseResult => ({ ok: false, diagnostics: found });
  const report = (where: string, message: string, kind: Diagnostic['kind'] = 'error'): void => void found.push({ kind, where, message });

  const pathOf = (where: string, key: string): string => {
    if (!/^\w+$/.test(key)) return `${where}[${JSON.stringify(key)}]`; // `core.power` という名前と、core の中の power を区別する
    return where === '' ? key : `${where}.${key}`;
  };
  /** 使えない項目を知らせる。わけを書けるものは、表にある */
  const refuse = (path: string): void => {
    // `constructor` のような名前でも、表が受け継いだものは見ない
    const { kind, message } = shape.refused !== undefined && Object.hasOwn(shape.refused, path) ? shape.refused[path]! : UNKNOWN;
    report(path, message, kind);
  };
  const checkUnknown = (fields: Fields, where: string, keys: readonly string[]): void => {
    for (const key of Object.keys(fields)) if (!keys.includes(key)) refuse(pathOf(where, key));
  };
  /** 項目の値が条件に合えば返す。無いこと、型の違いは知らせる。 */
  const read = <T>(fields: Fields, where: string, key: string, accepts: (value: unknown) => value is T, expected: string): T | undefined => {
    const value = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (accepts(value)) return value;
    report(pathOf(where, key), Object.hasOwn(fields, key) ? `${expected}にしてください。` : '項目がありません。');
    return undefined;
  };
  const readNumber = (fields: Fields, where: string, key: string, range: Range, expected = '数'): number | undefined => {
    const value = read(fields, where, key, isNumber, expected);
    if (value === undefined) return undefined;
    if (contains(range, value)) return value + 0; // -0 を 0 にそろえる
    report(pathOf(where, key), describe(range));
    return undefined;
  };
  /** 読む項目と、その範囲。2 通りの書き方がある項目は、書いてあるほうにする。両方あれば、知らせて、どちらも読む */
  const writtenAs = (fields: Fields, where: string, name: string, range: Range): readonly (readonly [name: string, range: Range])[] => {
    const other = shape.instead?.[pathOf(where, name)];
    if (!other || !Object.hasOwn(fields, other.key)) return [[name, range]];
    if (!Object.hasOwn(fields, name)) return [[other.key, other.range]];
    report(pathOf(where, name), `"${name}" と "${other.key}" は、どちらか片方だけを書いてください。`);
    return [[name, range], [other.key, other.range]];
  };
  /** 数の項目と、入り切りの項目が並ぶ組を読む。 */
  const readGroup = (key: string, ranges: Readonly<Record<string, Range>>, switches: readonly string[] = []): Record<string, unknown> => {
    const fields = read(top, '', key, isFields, 'オブジェクト');
    if (fields === undefined) return {};
    const numbers = Object.entries(ranges).flatMap(([name, range]) => writtenAs(fields, key, name, range));
    checkUnknown(fields, key, [...numbers.map(([name]) => name), ...switches]);
    return {
      ...Object.fromEntries(numbers.map(([name, range]) => [name, readNumber(fields, key, name, range)])),
      ...Object.fromEntries(switches.map((name) => [name, read(fields, key, name, isSwitch, 'true か false ')])),
    };
  };

  checkUnknown(top, '', ['format', 'version', 'type', 'name', ...shape.groups.map(([key]) => key), 'schedule', ...SLOW]);
  const name = read(top, '', 'name', isName, `1〜${MAX_NAME} 文字の文字列`);
  const groups = Object.fromEntries(shape.groups.map(([key, ranges, switches]) => [key, readGroup(key, ranges, switches)]));
  const written = SLOW.filter((key) => Object.hasOwn(top, key));
  const slowShape = written.length > 0 ? shape.slow : null;
  if (!shape.slow) for (const key of written) refuse(key);
  if (slowShape) for (const key of SLOW) if (!written.includes(key)) report(key, '"xenon" と "boron" は、両方書くか、どちらも書かないでください。');
  const slow = slowShape && Object.fromEntries(written.map((key) => [key, readGroup(key, slowShape[key])]));

  const list = read(top, '', 'schedule', isList, '配列') ?? [];
  if (list.length > MAX_SCHEDULE) report('schedule', `予定の操作は ${MAX_SCHEDULE} 件までにしてください。`);
  const schedule: { readonly at: number | undefined; readonly set: Fields | undefined }[] = [];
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
    schedule.push({ at, set: fields && readChange(fields, `${where}.set`) });
  }
  function readChange(fields: Fields, where: string): Fields {
    const numbers = slowShape ? { ...shape.controls, boron: slowShape.goal } : shape.controls;
    const keys = [...Object.keys(numbers), ...shape.switches, 'scram'];
    if (shape.slow && !slowShape && Object.hasOwn(fields, 'boron')) report(pathOf(where, 'boron'), 'ホウ素を計算しない定義では、使えません。');
    checkUnknown(fields, where, shape.slow ? [...keys, 'boron'] : keys);
    if (Object.keys(fields).length === 0) report(where, '操作を 1 つ以上書いてください。');
    const given = keys.filter((key) => Object.hasOwn(fields, key));
    if (given.includes('scram') && given.length > 1) report(where, '"scram" は、ほかの操作と一緒には書けません。');
    const entries: [string, unknown][] = [];
    for (const [key, range] of Object.entries(numbers)) {
      if (!given.includes(key)) continue;
      const isNullable = shape.nullable?.includes(key);
      entries.push([key, isNullable && fields[key] === null ? null : readNumber(fields, where, key, range, isNullable ? '数か null ' : '数')]);
    }
    for (const key of shape.switches) if (given.includes(key)) entries.push([key, read(fields, where, key, isSwitch, 'true か false ')]);
    if (given.includes('scram')) entries.push(['scram', read(fields, where, 'scram', isTrue, 'true ')]);
    return Object.fromEntries(entries);
  }

  if (found.length > 0) return failed();
  // 誤りが無ければ、すべての項目がそろっている
  const plant: PlantOf<T> = shape.compile({ name, ...groups, ...slow, schedule });
  const problem = shape.review?.(plant);
  if (problem) found.push(problem);
  return problem ? failed() : { ok: true, plant };
}
