import { initialState, type Opening, type Plant, restoreState, SECTION_LENGTHS, type SectionLength, type State } from '../engine/pwr-only';
import { isSampleId, type SampleId } from '../samples';
import { buildPlant, differing, SETTING_KEYS, type SettingKey, type Settings, settingsOf, usualOf } from './experiment';
import { FIGURES, FIRST_LENGTH, FIRST_LOOK, type Look, SPANS, TABS, wavesOf } from './look';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.12、SHR-01〜05）。
//
// 同じ記録と見え方からは、いつも同じ文字ができる。読むときは、他人が作ったものとして検査する。

/** URL で開くもの */
export interface Shared {
  readonly sample: SampleId;
  /** 組み替えた値を当てはめた原子炉 */
  readonly plant: Plant;
  /** いまの状態と、直前の記録の状態 */
  readonly opening: Pick<Opening, 'state' | 'before'>;
  readonly look: Look;
  /** `Step` の 1 区間の長さ（秒） */
  readonly length: SectionLength;
}

/**
 * 開けない理由。unreadable: 書き方が違う、newer: 知らない版、unknown-sample: 知らない実験、
 * out-of-range: 組み替えの値が範囲の外、impossible: その原子炉ではありえない状態。
 */
export type ShareProblem = 'unreadable' | 'newer' | 'unknown-sample' | 'out-of-range' | 'impossible';
export type ShareResult = { readonly ok: true; readonly shared: Shared } | { readonly ok: false; readonly problem: ShareProblem };

const VERSION = '1';
/** これより長い文字は読まない（SHR-05）。検査を通る状態は、どれも収まる（付録 D.1） */
export const MAX_LENGTH = 2000;
/** 書く順 */
const KEYS = ['v', 'e', 'set', 'now', 'last', 'fig', 'wave', 'span', 'tab', 'len'] as const;
type Key = (typeof KEYS)[number];

/** `String()` は、読み戻すとビットまで同じになる、いちばん短い十進で書く */
const write = (value: number | boolean | string): string => String(typeof value === 'boolean' ? Number(value) : value);
const readSwitch = (text: string | undefined): boolean | null => (text === '1' ? true : text === '0' ? false : null);
/** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを読む */
function readNumber(text = ''): number | null {
  const value = Number(text);
  return Number.isFinite(value) && String(value) === text ? value : null;
}

/**
 * 状態を `,` でつなぐ。スクラムしていなければ、理由と時刻は空。ヨウ素・キセノン・いまの濃度・目標の濃度は、計算する原子炉だけ。
 * 終わりは、いつも 1 文字の自動スクラムにする。数で終わると、途中で切れた文字を、別の値として読んでしまう。済んだ予定の操作の数は、時刻から分かるので書かない
 */
function writeState({ tick, neutron, precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram, slow, controls }: State): string {
  const { rod: target, pump, pumpSpeed, load: demand, autoScram, boron: goal } = controls;
  const values = [tick, neutron, ...precursors, ...decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram?.reason ?? '', scram?.tick ?? '', target, pump, pumpSpeed, demand, ...(slow === null || goal === null ? [] : [slow.iodine, slow.xenon, slow.boron, goal]), autoScram];
  return values.map(write).join();
}
/** `writeState()` の書いたものを読む。値の数か書き方が違えば null。ありうる状態かどうかは、`restoreState()` が調べる */
function readState(text: string, { kinetics, slow: isSlow }: Plant): object | null {
  const parts = text.split(',');
  const [delayed, heating] = [kinetics.whole.groups.length, kinetics.decayGroups.length];
  if (parts.length !== 18 + delayed + heating + (isSlow ? 4 : 0)) return null;
  const take = (count: number): (number | null)[] => parts.splice(0, count).map(readNumber);
  const [tick, neutron] = take(2);
  const [precursors, decay] = [take(delayed), take(heating)];
  const [fuel, water, steamSide, flow, pressure, boilingPressure] = take(6);
  const reliefOpen = readSwitch(parts.shift());
  const [rod, load] = take(2);
  const [reason, at] = parts.splice(0, 2);
  const scram = reason === '' && at === '' ? {} : { reason: reason === '' ? null : reason, tick: readNumber(at) };
  const autoScram = readSwitch(parts.pop());
  const [target, pump, pumpSpeed, demand] = [readNumber(parts[0]), readSwitch(parts[1]), readNumber(parts[2]), readNumber(parts[3])];
  const [iodine, xenon, boron, goal] = parts.slice(4).map(readNumber);
  const controls = { rod: target, pump, pumpSpeed, load: demand, autoScram, ...(isSlow && { boron: goal }) };
  const slow = isSlow ? { iodine, xenon, boron } : {};
  const state = { tick, neutron, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load };
  if ([...precursors, ...decay, ...[state, scram, controls, slow].flatMap((each) => Object.values(each))].includes(null)) return null;
  return { ...state, precursors, decay, scram: 'reason' in scram ? scram : null, slow: isSlow ? slow : null, controls };
}

const isSettingKey = (name: string): name is SettingKey => (SETTING_KEYS as readonly string[]).includes(name);
/** `set` を読む。知らない名前、重なった名前、実験と同じ値は断る */
function readSettings(text: string, usual: Settings): Settings | null {
  const changes = new Map<SettingKey, number | boolean>();
  for (const item of text.split(',')) {
    const [name = '', written, ...rest] = item.split(':');
    if (!isSettingKey(name) || changes.has(name) || rest.length > 0) return null;
    const value = typeof usual[name] === 'boolean' ? readSwitch(written) : readNumber(written);
    if (value === null || value === usual[name]) return null;
    changes.set(name, value);
  }
  return { ...usual, ...Object.fromEntries(changes) };
}

/** 選ぶものを読む。書いてなければ、初めのもの。初めのものは、書かないので断る */
function readChoice<T extends string | number>(text: string | undefined, choices: readonly T[], first: T): T | null {
  return text === undefined ? first : (choices.find((each) => each !== first && String(each) === text) ?? null);
}

/** `#` の後ろに書く文字を作る。読んだときに断られる状態（時刻が大きすぎるときなど）なら null */
export function encodeShare({ sample, plant, opening: { state, before = null }, look, length }: Shared): string | null {
  if ([state, before].some((each) => each !== null && restoreState(plant, each) === null)) return null;
  const settings = settingsOf(plant.definition);
  const now = writeState(state);
  const choose = <T extends string | number>(value: T, first: T): string => (value === first ? '' : String(value));
  /** 省けるものは空 */
  const values: Readonly<Record<Key, string>> = {
    v: VERSION,
    e: sample,
    set: differing(usualOf(sample), settings).map((key) => `${key}:${write(settings[key])}`).join(),
    now: before === null && now === writeState(initialState(plant)) ? '' : now,
    last: before === null ? '' : writeState(before),
    fig: choose(look.figure, FIRST_LOOK.figure),
    wave: choose(look.wave, FIRST_LOOK.wave),
    span: choose(look.span, FIRST_LOOK.span),
    tab: choose(look.tab, FIRST_LOOK.tab),
    len: choose(length, FIRST_LENGTH),
  };
  return KEYS.flatMap((key) => (values[key] === '' ? [] : [`${key}=${values[key]}`])).join('&');
}

/** `#` の後ろを読む（SHR-02）。例外は出さない。`last` が `now` につながるかどうかは、履歴を作るときに調べる */
export function decodeShare(text: string): ShareResult {
  const no = (problem: ShareProblem): ShareResult => ({ ok: false, problem });

  if (text.length > MAX_LENGTH) return no('unreadable');
  const values = new Map<string, string>();
  for (const item of text.split('&')) {
    const at = item.indexOf('=');
    const key = item.slice(0, Math.max(at, 0));
    if (values.has(key)) return no('unreadable');
    values.set(key, item.slice(at + 1));
  }
  // 版が違えば、ほかの鍵の意味も分からないので、先に見る
  const version = values.get('v') ?? '';
  if (version !== VERSION) return no(/^[1-9]\d{0,3}$/.test(version) ? 'newer' : 'unreadable');

  if ([...values.keys()].some((key) => !(KEYS as readonly string[]).includes(key))) return no('unreadable');
  const sample = values.get('e');
  if (sample === undefined) return no('unreadable');
  if (!isSampleId(sample)) return no('unknown-sample');
  const set = values.get('set');
  const settings = set === undefined ? usualOf(sample) : readSettings(set, usualOf(sample));
  if (settings === null) return no('unreadable');

  const built = buildPlant(sample, settings);
  if (!built.ok) return no('out-of-range');
  const { plant } = built;

  const [now, last] = [values.get('now'), values.get('last')];
  if (now === undefined && last !== undefined) return no('unreadable');
  // 省けるはずの、初めの状態と同じ `now` も断らない。最後の桁は機械で違いうるので、書いた機械では省けなかったことがある
  const given = now === undefined ? initialState(plant) : readState(now, plant);
  const givenBefore = last === undefined ? undefined : readState(last, plant);
  if (given === null || givenBefore === null) return no('unreadable');
  const state = restoreState(plant, given);
  const before = givenBefore === undefined ? undefined : restoreState(plant, givenBefore);
  if (state === null || before === null) return no('impossible');

  const figure = readChoice(values.get('fig'), FIGURES, FIRST_LOOK.figure);
  const wave = readChoice(values.get('wave'), wavesOf(plant), FIRST_LOOK.wave);
  const span = readChoice(values.get('span'), SPANS, FIRST_LOOK.span);
  const tab = readChoice(values.get('tab'), TABS, FIRST_LOOK.tab);
  const length = readChoice(values.get('len'), SECTION_LENGTHS, FIRST_LENGTH);
  if (figure === null || wave === null || span === null || tab === null || length === null) return no('unreadable');
  return { ok: true, shared: { sample, plant, opening: { state, before }, look: { figure, wave, span, tab }, length } };
}
