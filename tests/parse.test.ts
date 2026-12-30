import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePlant as parseAny } from '../src/engine';
import { CONTROL_RANGES, CORE_RANGES, parsePlant } from '../src/engine/pwr-only';
import { bwrJson } from './bwr/helpers';
import { changed, isDeepFrozen, type Json, keysIn, plantOf, problems, put, slowItems, slowJson, standard, startupJson, TWELVE } from './helpers';

const broken = (...changes: ((json: Json) => void)[]): string[] => problems(changed((json) => changes.forEach((change) => change(json))));

describe('形式と版と炉型（DEF-01・DEF-02・DEF-08）', () => {
  it('標準の定義を読める', () => {
    expect(problems(standard())).toEqual([]);
  });

  it('テストの標準の定義は、設計書 3.2 の例と同じ', () => {
    const design = readFileSync(new URL('../docs/architecture.md', import.meta.url), 'utf8');
    const example = /```json\n([\s\S]*?)```/.exec(design)?.[1] ?? '';
    expect(JSON.parse(example)).toEqual(standard());
  });

  it.each([[null], ['x'], [[]], [undefined], [3]])('オブジェクトでない値 %j', (value) => {
    expect(problems(value)).toEqual(['error ']);
  });

  it('形式・版・炉型の順に調べ、違えば、ほかは調べない', () => {
    const wrong = put('core', 0);
    expect(broken(put('format', 'engine-lens-engine'), put('version', 2), put('type', 'bwr'), wrong)).toEqual(['error format']);
    expect(broken(put('format', undefined), wrong)).toEqual(['error format']);
    expect(broken(put('version', 2), put('type', 'bwr'), wrong)).toEqual(['error version']);
    expect(broken(put('version', '1'))).toEqual(['error version']);
    for (const type of ['PWR', 'BWR', 'candu', 'toString', undefined, 1]) expect(broken(put('type', type), wrong), String(type)).toEqual(['error type']);
  });

  it('炉型を沸騰水型に変えただけの、加圧水型の定義は、別の炉型の項目を挙げて断る（DEF-11）', () => {
    const found = broken(put('type', 'bwr'));
    for (const where of ['primary', 'pressurizer', 'secondary', 'core.moderator', 'core.filmShare', 'rods.scramWorth', 'trips.lowPressure', 'trips.flow']) expect(found, where).toContain(`error ${where}`);
    for (const where of ['vessel', 'recirculation', 'turbine', 'core.void']) expect(found, where).toContain(`error ${where}`);
  });
});

describe('キセノンとホウ素の項目（DEF-09・DEF-10、AD-30）', () => {
  const both = (json: Json): void => void Object.assign(json, slowItems());

  it('両方書けば計算し、どちらも書かなければ計算しない。片方だけなら、無いほうの名前を挙げて断る', () => {
    expect([broken(both), broken()]).toEqual([[], []]);
    expect(broken(both, put('xenon', undefined))).toEqual(['error xenon']);
    expect(broken(both, put('boron', undefined))).toEqual(['error boron']);
    expect([plantOf(slowJson()).slow !== null, plantOf(standard()).slow, plantOf(standard()).definition]).toEqual([true, null, expect.not.objectContaining({ xenon: expect.anything() as unknown })]);
  });

  it('始めの濃度は 1〜2,000 ppm。ほかの項目は、標準の値だけ', () => {
    for (const start of [1, 10, 799.5, 2000]) expect(broken(both, put('boron.start', start)), String(start)).toEqual([]);
    for (const start of [0, 0.999, 2000.1, -1, '800', null, undefined]) expect(broken(both, put('boron.start', start)), String(start)).toEqual(['error boron.start']);
    const items = slowItems() as Record<'xenon' | 'boron', Record<string, number>>;
    for (const group of ['xenon', 'boron'] as const) {
      for (const [key, value] of Object.entries(items[group]).filter(([name]) => name !== 'start')) {
        for (const wrong of [value * 1.0001, 0, String(value), undefined]) expect(broken(both, put(`${group}.${key}`, wrong)), `${group}.${key}: ${String(wrong)}`).toEqual([`error ${group}.${key}`]);
      }
      expect(broken(both, put(`${group}.extra`, 1))).toEqual([`error ${group}.extra`]);
      for (const value of [true, 'abc', 100, null, []]) expect(broken(both, put(group, value)), `${group}: ${JSON.stringify(value)}`).toEqual([`error ${group}`]);
    }
  });

  it('予定の操作に、目標の濃度を書ける。計算しない定義と、ほかの場所では断る', () => {
    const at = 'schedule[0].set.boron';
    for (const goal of [1, 790, 2000]) expect(broken(both, put(at, goal)), String(goal)).toEqual([]);
    for (const goal of [0, 2001, '790', null]) expect(broken(both, put(at, goal)), String(goal)).toEqual([`error ${at}`]);
    expect(broken(put(at, 790))).toEqual([`error ${at}`]);
    expect(broken(both, put('schedule[0].set', { boron: 790, scram: true }))).toEqual(['error schedule[0].set']);
    expect(broken(put('core.boron', 100))).toEqual(['error core.boron']);
    expect(plantOf(slowJson(800, put('schedule', [{ at: 10, set: { boron: 790, load: 90 } }]))).schedule).toEqual([{ tick: 2000, change: { boron: 790, load: 0.9 } }]);
  });
});

describe('項目の過不足と型（DEF-02・DEF-03）', () => {
  it('離れたところの誤りを、1 回でまとめて返す', () => {
    const found = broken(
      put('name', undefined), put('core.power', '3000'), put('core.color', 'red'), put('rods', 5), put('trips.flow', undefined),
      put('start.autoScram', 1), put('schedule[0].at', 0.05), put('extra', []),
    );
    expect(found.sort()).toEqual(['name', 'core.power', 'core.color', 'rods', 'trips.flow', 'start.autoScram', 'schedule[0].at', 'extra'].map((where) => `error ${where}`).sort());
  });

  it('例の項目は、操作のほかはすべて必須で、無ければ 1 つだけ知らせる', () => {
    const paths = (value: Json, where: string): string[] =>
      Object.entries(value).flatMap(([key, inner]) => {
        const path = where === '' ? key : `${where}.${key}`;
        return typeof inner === 'object' && !Array.isArray(inner) ? [path, ...paths(inner, path)] : [path];
      });
    const all = [...paths(standard(), ''), 'schedule[0].at', 'schedule[0].set'];
    expect(all).toHaveLength(56);
    for (const path of all) expect(broken(put(path, undefined)), path).toEqual([`error ${path}`]);
  });

  it('組と一覧は、`null` や別の型を断る', () => {
    for (const key of ['core', 'rods', 'primary', 'pressurizer', 'secondary', 'trips', 'start', 'schedule']) {
      for (const value of [null, 1, 'x', key === 'schedule' ? {} : []]) expect(broken(put(key, value)), `${key} ${JSON.stringify(value)}`).toEqual([`error ${key}`]);
    }
    for (const value of [null, 1, []]) expect(broken(put('schedule[0]', value))).toEqual(['error schedule[0]']);
  });

  it('入り切りは `true` か `false` だけ', () => {
    for (const path of ['core.decayHeat', 'start.autoScram']) {
      for (const value of [true, false]) expect(broken(put(path, value))).toEqual([]);
      for (const value of [1, 0, 'true', null]) expect(broken(put(path, value)), `${path} ${value}`).toEqual([`error ${path}`]);
    }
  });

  it.each([
    ['core.doppler', -9, '-5 以上 0 以下にしてください。'],
    ['trips.flow', 80, '標準の値 90 だけを使えます。'],
    ['trips.flow', undefined, '項目がありません。'],
    ['trips.flow', '90', '数にしてください。'],
    ['trips.flows', 90, '知らない項目です。'],
  ])('%s が %j なら、「%s」', (path, value, message) => {
    const result = parsePlant(changed(put(path, value)));
    expect(result.ok ? [] : result.diagnostics).toEqual([{ kind: 'error', where: path, message }]);
  });

  it('名前は 1〜60 文字。絵文字も 1 文字に数える', () => {
    for (const name of ['a', 'あ'.repeat(60), '🔥'.repeat(60)]) expect(broken(put('name', name))).toEqual([]);
    for (const name of ['', 'あ'.repeat(61), '🔥'.repeat(61), 1, null]) expect(broken(put('name', name))).toEqual(['error name']);
  });

  // 表が受け継いだ名前を、断る項目の表の中身と取り違えない（付録 B.21 の 4C-01）
  it.each([['定格から', standard()], ['起動', startupJson()], ['沸騰水型', bwrJson()]] as const)('`constructor` のような名前も、知らない項目として断る: %s', (_, json) => {
    for (const key of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) for (const group of ['', 'core', 'start']) {
      // `__proto__` は、代入では項目にならない。書いた字から読む
      const item = `{${JSON.stringify(key)}:1,`;
      const text = JSON.stringify(json);
      const wrong: unknown = JSON.parse(group === '' ? text.replace('{', item) : text.replace(`"${group}":{`, `"${group}":${item}`));
      const result = parseAny(wrong);
      expect(result.ok ? [] : result.diagnostics, `${group} ${key}`).toEqual([{ kind: 'error', where: group === '' ? key : `${group}.${key}`, message: '知らない項目です。' }]);
    }
  });

  it('項目の名前に点があっても、場所を取り違えない', () => {
    expect(broken((json) => (json['core.power'] = 1))).toEqual(['error ["core.power"]']);
  });
});

describe('値の範囲（DEF-07、P9）', () => {
  // 設計書 3.2 の表。[場所, 下限, 上限]
  const RANGES: [string, number, number][] = [
    ['core.fuelHeatCapacity', 28.8, 43.2],
    ['primary.heatCapacity', 1000, 1500],
    ['secondary.heatCapacity', 720, 1080],
    ['core.fuelTemperature', 581.6, 718.4],
    ['secondary.temperature', 268.4, 281.6],
    ['core.doppler', -5, 0],
    ['core.moderator', -40, 0],
    ['primary.expansion', 0.7488, 1.1232],
    ['primary.coastdown', 8, 12],
    ['pressurizer.reliefFlow', 0.392, 0.588],
    ['pressurizer.spray', 0.16, 0.24],
    ['secondary.dumpSlope', 300, 450],
    ['start.power', 10, 100],
    ['schedule[0].set.rod', 0, 100],
  ];

  it.each(RANGES)('%s は %d〜%d。端の値を含む', (path, min, max) => {
    expect(broken(put(path, min))).toEqual([]);
    expect(broken(put(path, max))).toEqual([]);
    for (const value of [min - 1e-9, max + 1e-9, String(min), null, true, Number.NaN, JSON.parse('1e400')]) {
      expect(broken(put(path, value)), String(value)).toEqual([`error ${path}`]);
    }
  });

  it('画面の操作と組み替えに出す範囲は、検査に使う範囲と同じ（STP-07・UI-10）', () => {
    const { doppler, moderator } = CORE_RANGES;
    expect({ doppler, moderator, ...CONTROL_RANGES }).toEqual({ doppler: { min: -5, max: 0 }, moderator: { min: -40, max: 0 }, rod: { min: 0, max: 100 }, load: { min: 0, max: 110 }, pumpSpeed: { min: 50, max: 110 } });
  });

  it('標準の 0.8 倍と 1.2 倍が、範囲に入る（TST-03 の 12 個）', () => {
    expect(TWELVE).toHaveLength(12);
    for (const [path, low, high] of TWELVE) {
      const value = keysIn(path).reduce((inner, key) => inner[key], standard());
      // 温度は、水（308 ℃）との差で数える
      const from = path.endsWith('emperature') ? 308 : 0;
      expect((low - from) / (value - from), path).toBeCloseTo(0.8, 12);
      expect((high - from) / (value - from), path).toBeCloseTo(1.2, 12);
    }
    for (const side of [1, 2] as const) expect(broken(...TWELVE.map((row) => put(row[0], row[side])))).toEqual([]);
  });

  it('ほかの数は、標準の値だけ', () => {
    const free = new Set(RANGES.map(([path]) => path));
    const fixed = Object.entries(standard()).flatMap(([group, fields]) =>
      Object.entries(fields as object).flatMap(([key, value]) => (typeof value === 'number' && !free.has(`${group}.${key}`) ? [[`${group}.${key}`, value] as const] : [])),
    );
    expect(fixed).toHaveLength(27);
    for (const [path, value] of fixed) for (const other of [value * 1.001, value * 0.999, 0]) expect(broken(put(path, other)), `${path} ${other}`).toEqual([`error ${path}`]);
  });

  it('-0 を 0 にそろえる', () => {
    expect(Object.is(plantOf(changed(put('core.doppler', -0))).definition.core.doppler, 0)).toBe(true);
  });
});

describe('予定の操作（DEF-06・DEF-07）', () => {
  const scheduled = (...items: unknown[]): string[] => broken(put('schedule', items));
  const at = (time: unknown, set: unknown = { rod: 17 }): unknown => ({ at: time, set });

  it('無くてもよく、8 件まで', () => {
    expect(scheduled()).toEqual([]);
    const items = Array.from({ length: 9 }, (_, i) => at(i + 1));
    expect(scheduled(...items.slice(1))).toEqual([]);
    expect(scheduled(...items)).toEqual(['error schedule']);
  });

  it('時刻は 0.1〜86,400 秒の、0.1 秒の倍数。すべての倍数を通す', () => {
    for (const time of [0.1, 0.3, 86_400]) expect(scheduled(at(time)), String(time)).toEqual([]);
    for (const time of [0, -1, 0.05, 0.25, 10.01, 86_400.1, '10', null, Number.POSITIVE_INFINITY]) expect(scheduled(at(time)), String(time)).toEqual(['error schedule[0].at']);
    for (let tenth = 1; tenth <= 864_000; tenth += 1) if (!Number.isInteger((tenth / 10) * 10)) throw new Error(`${tenth / 10} 秒が通りません`);
  });

  it('時刻の順に並べ、同じ時刻は書けない。1 か所の入れ違いは、1 つだけ知らせる', () => {
    expect(scheduled(at(1), at(2), at(2.1))).toEqual([]);
    expect(scheduled(at(1), at(1))).toEqual(['error schedule[1].at']);
    expect(scheduled(at(10), at(5), at(12))).toEqual(['error schedule[1].at']);
  });

  it('操作の名前と範囲と型', () => {
    for (const set of [{ rod: 0 }, { rod: 100 }, { load: 0 }, { load: 110 }, { pumpSpeed: 50 }, { pumpSpeed: 110 }, { pump: false }, { autoScram: true }, { scram: true }, { rod: 30, load: 50, pump: true, pumpSpeed: 80, autoScram: false }]) {
      expect(scheduled(at(1, set)), JSON.stringify(set)).toEqual([]);
    }
    for (const [key, value] of [['rod', -1], ['rod', 100.1], ['rod', 100 + 1e-9], ['load', 110 + 1e-9], ['pumpSpeed', 110 + 1e-9], ['load', -0.1], ['pumpSpeed', 49], ['pumpSpeed', 111], ['rod', '17'], ['pump', 1], ['autoScram', 'true'], ['scram', false], ['scram', 1], ['valve', 1]] as const) {
      expect(scheduled(at(1, { [key]: value })), `${key} ${value}`).toEqual([`error schedule[0].set.${key}`]);
    }
  });

  it('空の操作と、オブジェクトでない操作を断る', () => {
    for (const set of [{}, null, [], 3]) expect(scheduled(at(1, set)), JSON.stringify(set)).toEqual(['error schedule[0].set']);
  });

  it('`scram` は、ほかの操作と一緒に書けない', () => {
    expect(scheduled(at(1, { scram: true, rod: 50 }))).toEqual(['error schedule[0].set']);
  });
});

describe('検査を通った原子炉（DEF-05、ENG-03）', () => {
  it('中まで凍結してあり、元の JSON を書き換えても変わらない', () => {
    const json = standard();
    const plant = plantOf(json);
    const before = structuredClone(plant);
    expect(isDeepFrozen(plant)).toBe(true);
    json.core.doppler = 0;
    json.schedule[0].set.rod = 50;
    json.schedule.push({ at: 20, set: { load: 0 } });
    expect(plant).toEqual(before);
    expect(Object.isFrozen(json.core)).toBe(false);
  });

  it('同じ定義からは、同じ値ができる（ENG-02）', () => {
    expect(plantOf(standard())).toEqual(plantOf(standard()));
  });

  it('誤りがあれば、原子炉を返さない', () => {
    expect(parsePlant(changed(put('name', '')))).not.toHaveProperty('plant');
  });
});
