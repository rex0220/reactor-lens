import { initialState, type Opening, type Plant, type PlantOf, type ReactorType, restoreState, SECTION_LENGTHS, type SectionLength, type State, type StateOf } from '../engine';
import { isSampleId, type SampleId } from '../samples';
import { buildPlant, differing, SETTING_KEYS, type SettingKey, type Settings, settingsOf, usualOf } from './experiment';
import { FIGURES, FIRST_LENGTH, firstLookOf, type Look, SPANS, TABS, wavesOf } from './look';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.12・7.10・8.10・9.10、SHR-01〜09）。
//
// 同じ記録と見え方からは、いつも同じ文字ができる。読むときは、他人が作ったものとして検査する。

/** URL で開くもの */
export interface Shared<T extends ReactorType = ReactorType> {
  readonly sample: SampleId;
  /** 組み替えた値を当てはめた原子炉 */
  readonly plant: PlantOf<T>;
  /** いまの状態と、直前の記録の状態 */
  readonly opening: Pick<Opening<T>, 'state' | 'before'>;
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

type Written = number | boolean | string;
/** `String()` は、読み戻すとビットまで同じになる、いちばん短い十進で書く */
const write = (value: Written): string => String(typeof value === 'boolean' ? Number(value) : value);
const readSwitch = (text: string | undefined): boolean | null => (text === '1' ? true : text === '0' ? false : null);
/** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを読む */
function readNumber(text = ''): number | null {
  const value = Number(text);
  return Number.isFinite(value) && String(value) === text ? value : null;
}

/** 加圧水型の状態の値。ヨウ素・キセノン・いまの濃度・目標の濃度は、計算する原子炉だけ。制御棒の自動の調整が覚えている 2 つも同じで、まかせているなら、棒の目標は空（9.10） */
function pwrValues({ tick, neutron, precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram, slow, rodControl, controls }: StateOf<'pwr'>): readonly Written[] {
  const { rod: target, pump, pumpSpeed, load: demand, autoScram, boron: goal } = controls;
  return [tick, neutron, ...precursors, ...decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram?.reason ?? '', scram?.tick ?? '', target ?? '', pump, pumpSpeed, demand, ...(slow === null || goal === null ? [] : [slow.iodine, slow.xenon, slow.boron, goal]), ...(rodControl === null ? [] : [rodControl.usual, rodControl.way]), autoScram];
}
/** 沸騰水型の状態の値（7.10）。弁の目標は、圧力の調整にまかせているなら空 */
function bwrValues({ tick, neutron, precursors, decay, fuel, void: share, pressure, boilingPressure, flow, valve, rod, scram, controls }: StateOf<'bwr'>): readonly Written[] {
  const { rod: target, flow: demand, valve: opening, autoScram } = controls;
  return [tick, neutron, ...precursors, ...decay, fuel, share, pressure, boilingPressure, flow, valve, rod, scram?.reason ?? '', scram?.tick ?? '', target, demand, opening ?? '', autoScram];
}
/**
 * 状態を `,` でつなぐ。スクラムしていなければ、理由と時刻は空。
 * 終わりは、いつも 1 文字の自動スクラムにする。数で終わると、途中で切れた文字を、別の値として読んでしまう。済んだ予定の操作の数は、時刻から分かるので書かない
 */
const writeState = (state: State): string => (state.type === 'pwr' ? pwrValues(state) : bwrValues(state)).map(write).join();

/** 先頭の値から、順に読む */
interface Parts {
  readonly text: () => string | undefined;
  readonly number: () => number | null;
  readonly numbers: (count: number) => readonly (number | null)[];
  readonly isOn: () => boolean | null;
}
/** スクラムの理由と時刻。両方が空なら、していない */
function readScram({ text }: Parts): { readonly reason: string | null; readonly tick: number | null } | null {
  const [reason, at] = [text(), text()];
  return reason === '' && at === '' ? null : { reason: reason === '' ? null : (reason ?? null), tick: readNumber(at) };
}
/** 読んだ値。`all` に null があれば、書き方が違う */
interface Read {
  readonly state: object;
  readonly all: readonly unknown[];
}
/** 棒か弁の目標。空なら、自動の調整か、圧力の調整にまかせている。読めない文字を、まかせたことにしない（3A-07） */
function readGoal({ text }: Parts): { readonly goal: number | null; readonly isRead: boolean } {
  const written = text();
  const goal = written === '' ? null : readNumber(written);
  return { goal, isRead: written === '' || goal !== null };
}
function readPwr(parts: Parts, isSlow: boolean, isAuto: boolean): Read {
  const { number, isOn } = parts;
  const heat = { fuel: number(), water: number(), steamSide: number(), flow: number(), pressure: number(), boilingPressure: number(), reliefOpen: isOn(), rod: number(), load: number() };
  const scram = readScram(parts);
  const rod = readGoal(parts);
  const knobs = { pump: isOn(), pumpSpeed: number(), load: number() };
  const slow = isSlow ? { iodine: number(), xenon: number(), boron: number() } : null;
  const goal = isSlow ? { boron: number() } : {};
  const rodControl = isAuto ? { usual: number(), way: number() } : null;
  const controls = { ...knobs, ...goal, autoScram: isOn() };
  return {
    state: { ...heat, scram, slow, rodControl, controls: { rod: rod.goal, ...controls } },
    all: [...[heat, scram, slow, rodControl, controls].flatMap((each) => Object.values(each ?? {})), rod.isRead && (isAuto || rod.goal !== null) ? '' : null],
  };
}
function readBwr(parts: Parts): Read {
  const { number, isOn } = parts;
  const heat = { fuel: number(), void: number(), pressure: number(), boilingPressure: number(), flow: number(), valve: number(), rod: number() };
  const scram = readScram(parts);
  const knobs = { rod: number(), flow: number() };
  const valve = readGoal(parts);
  const switches = { autoScram: isOn() };
  return { state: { ...heat, scram, controls: { ...knobs, valve: valve.goal, ...switches } }, all: [...[heat, scram, knobs, switches].flatMap((each) => Object.values(each ?? {})), valve.isRead ? '' : null] };
}
/** `writeState()` の書いたものを、`plant` の炉型の並びで読む。値の数か書き方が違えば null。ありうる状態かどうかは、`restoreState()` が調べる */
function readState(text: string, { type, kinetics, slow, rodControl }: Plant): object | null {
  const parts = text.split(',');
  const [delayed, heating] = [kinetics.whole.groups.length, kinetics.decayGroups.length];
  const own = type === 'bwr' ? 15 : 18 + (slow === null ? 0 : 4) + (rodControl === null ? 0 : 2);
  if (parts.length !== own + delayed + heating) return null;
  const next = (): string | undefined => parts.shift();
  const number = (): number | null => readNumber(next());
  const from: Parts = { text: next, number, numbers: (count) => Array.from({ length: count }, number), isOn: () => readSwitch(next()) };
  const first = { tick: number(), neutron: number() };
  const [precursors, decay] = [from.numbers(delayed), from.numbers(heating)];
  const { state, all } = type === 'bwr' ? readBwr(from) : readPwr(from, slow !== null, rodControl !== null);
  return [first.tick, first.neutron, ...precursors, ...decay, ...all].includes(null) ? null : { ...first, precursors, decay, ...state };
}

const isSettingKey = (name: string): name is SettingKey => (SETTING_KEYS as readonly string[]).includes(name);
/** `set` を読む。知らない名前、その原子炉に無い名前、重なった名前、実験と同じ値は断る */
function readSettings(text: string, usual: Settings): Settings | null {
  const changes = new Map<SettingKey, number | boolean>();
  for (const item of text.split(',')) {
    const [name = '', written, ...rest] = item.split(':');
    if (!isSettingKey(name) || usual[name] === undefined || changes.has(name) || rest.length > 0) return null;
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
export function encodeShare<T extends ReactorType>({ sample, plant, opening: { state, before = null }, look, length }: Shared<T>): string | null {
  if ([state, before].some((each) => each !== null && restoreState<T>(plant, each) === null)) return null;
  const settings = settingsOf(plant);
  const first = firstLookOf(plant);
  const now = writeState(state);
  const choose = <T extends string | number>(value: T, first: T): string => (value === first ? '' : String(value));
  /** 省けるものは空 */
  const values: Readonly<Record<Key, string>> = {
    v: VERSION,
    e: sample,
    set: differing(usualOf(sample), settings).map((key) => `${key}:${write(settings[key] as Written)}`).join(),
    now: before === null && now === writeState(initialState<T>(plant)) ? '' : now,
    last: before === null ? '' : writeState(before),
    fig: choose(look.figure, first.figure),
    wave: choose(look.wave, first.wave),
    span: choose(look.span, first.span),
    tab: choose(look.tab, first.tab),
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

  const first = firstLookOf(plant);
  const figure = readChoice(values.get('fig'), FIGURES, first.figure);
  const wave = readChoice(values.get('wave'), wavesOf(plant), first.wave);
  const span = readChoice(values.get('span'), SPANS, first.span);
  const tab = readChoice(values.get('tab'), TABS, first.tab);
  const length = readChoice(values.get('len'), SECTION_LENGTHS, FIRST_LENGTH);
  if (figure === null || wave === null || span === null || tab === null || length === null) return no('unreadable');
  return { ok: true, shared: { sample, plant, opening: { state, before }, look: { figure, wave, span, tab }, length } };
}
