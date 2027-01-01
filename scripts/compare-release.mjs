// @ts-check
// 公開した版と、いまのコードを、同じ操作で並べて動かし、違いが無いことを確かめる（DEF-09・DEF-12・DEF-16・DEF-18、docs/architecture.md 6.12 の 2RA-01、7.12、8.12、9.12）。
//
// 使い方: node scripts/compare-release.mjs [タグ。省けば v1.3.0] [何組目/組の数。0/4 なら、4 組に分けた初めの組]
// その版に無い実験の動かし方は、飛ばす。後の版で足した項目は、`ADDED` に書いたもの（状態の `type` など。AD-39）だけ、比べない。
// 比べるもの: すべての記録の、状態・わけ・できごと・収支（数はビットまで）と、2 つの言語の解説（文字まで）。
// タグの無い所（GitHub の浅い写し）では動かない。GitHub では、共有 URL の一覧で確かめる（tests/urls.test.ts）。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AUTO_RUNS, BWR_RUNS, loaderOf, operate, RUNS, SLOW_RUNS, STARTUP_RUNS } from './runs.mjs';

const tag = process.argv[2] ?? 'v1.3.0';
const [part = 0, parts = 1] = (process.argv[3] ?? '0/1').split('/').map(Number);
const folder = mkdtempSync(join(tmpdir(), 'reactor-lens-'));

/** その版より後に、わざと足した項目と、加圧水型での値。ほかの項目が増えていれば、値が `null` や 0 でも、違いとする（3C-05） @type {Readonly<Record<string, Readonly<Record<string, unknown>>>>} */
const ADDED = {
  'v1.0.0': { '.state.type': 'pwr', '.state.slow': null, '.state.controls.boron': null, '.state.rodControl': null },
  'v1.1.0': { '.state.type': 'pwr', '.state.rodControl': null },
  'v1.2.0': { '.state.rodControl': null },
  'v1.3.0': { '.state.rodControl': null },
};
const added = Object.entries(ADDED[tag] ?? {});

/** 違う所を `found` に足す @param {unknown} old @param {unknown} now @param {string} where @param {string[]} found */
function compare(old, now, where, found) {
  if (typeof old !== 'object' || old === null || typeof now !== 'object' || now === null) {
    if (!Object.is(old, now)) found.push(`${where}: ${String(old)} → ${String(now)}`);
    return;
  }
  const [before, after] = /** @type {[Record<string, unknown>, Record<string, unknown>]} */ ([old, now]);
  for (const key of Object.keys(before)) compare(before[key], after[key], `${where}.${key}`, found);
  for (const key of Object.keys(after)) if (!Object.hasOwn(before, key) && !added.some(([path, value]) => `${where}.${key}`.endsWith(path) && after[key] === value)) found.push(`${where}.${key}: 無い → ${JSON.stringify(after[key])}`);
}

/** @param {string} root */
async function sideOf(root) {
  const { load, close } = await loaderOf(root);
  const [{ plantOf, usualOf }, { createPlayer }, { createTeller }, { TEXTS, tellStory }, { isSampleId }] = await Promise.all(['share/experiment', 'ui/model/player', 'ui/model/teller', 'text/index', 'samples/index'].map(load));
  /** @param {string} sample @param {object} changes */
  const start = (sample, changes) => {
    const player = createPlayer(plantOf(sample, { ...usualOf(sample), ...changes }));
    player.setAnimated(false);
    return {
      player,
      /** 終わるまで計算する。記録が増えなければ false @param {(player: any) => void} go */
      act(go) {
        const { record } = player;
        go(player);
        while (player.isBusy) player.advance(1 / 64, () => true);
        return player.record !== record;
      },
      /** いまの記録と、その解説 */
      read: () => ({ record: player.record, story: Object.values(TEXTS).map((words) => tellStory(createTeller(player).story, words)) }),
    };
  };
  return { start, close, has: (/** @type {string} */ sample) => isSampleId(sample) };
}

/** @type {string[]} */
const found = [];
let [count, records, sentences] = [0, 0, 0];
try {
  execFileSync('tar', ['-x', '-C', folder], { input: execFileSync('git', ['archive', tag, 'src'], { maxBuffer: 2 ** 28 }) });
  const [old, now] = [await sideOf(folder), await sideOf(process.cwd())];
  const runs = [...RUNS, ...SLOW_RUNS, ...BWR_RUNS, ...STARTUP_RUNS, ...AUTO_RUNS].filter(([sample]) => old.has(sample));
  runs.forEach(([sample, changes, moves], run) => {
    if (run % parts !== part) return;
    count += 1;
    const [a, b] = [old.start(sample, changes), now.start(sample, changes)];
    const check = () => {
      const [left, right] = [a.read(), b.read()];
      records += 1;
      sentences += left.story.length;
      compare(left, right, `動かし方 ${run + 1}（${sample}）の記録 ${left.record.position}`, found);
    };
    /** @param {(player: any) => void} go */
    const act = (go) => {
      const [left, right] = [a.act(go), b.act(go)];
      if (left !== right) found.push(`動かし方 ${run + 1}（${sample}）: 進んだかどうかが違います`);
      if (left) check();
      return left && right;
    };
    check();
    run: for (const move of moves) {
      if (!Array.isArray(move)) {
        act((player) => operate(player, move));
        continue;
      }
      const [length, times] = move;
      act((player) => player.setLength(length));
      for (let i = 0; i < times; i += 1) if (!act((player) => player.step())) break run; // 範囲の端
    }
  });
  await Promise.all([old.close(), now.close()]);
} finally {
  rmSync(folder, { recursive: true });
}
for (const line of found.slice(0, 20)) console.error(line);
console.log(`${tag} と比べました（${process.arch}、${part}/${parts}）。${count} 通り、記録 ${records} 件、解説 ${sentences} 個。違い ${found.length} 件`);
process.exitCode = found.length === 0 && count > 0 && records > count ? 0 : 1;
