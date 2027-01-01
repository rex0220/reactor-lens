// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.4.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、別のファイルとして足す（SHR-01）。
import { writeFileSync } from 'node:fs';
import { AUTO_RUNS, BWR_RUNS, loaderOf, operate, RUNS, SLOW_RUNS, STARTUP_RUNS } from './runs.mjs';

/** 操作と、できごとのあった区間のほかに、選ぶ間隔。目盛りの切りのよい時刻だけにならないように、割り切れにくい数にする */
const PICK_EVERY = 13;

const [, , file] = process.argv;
if (file === undefined) throw new Error('書き出すファイルを書いてください');

// 画面と同じコードを動かす
const { load, close } = await loaderOf(process.cwd());
const [{ plantOf, usualOf }, { createPlayer }, { textOf }, { FIGURES, SPANS, TABS, wavesOf }, { readStartup }] = await Promise.all(['share/experiment', 'ui/model/player', 'ui/model/opened', 'share/look', 'engine/startup'].map(load));

const lines = [`# ${process.arch}（Node.js ${process.version}、${process.platform}）`];
/** できごとを `種類 理由@刻み` で書く。理由が無ければ、種類だけ。棒を全部抜けば臨界に届くかが変わったときは、向き（`true` なら届くようになった）を、自動で動く棒が端に着いたときは、端（`out` なら抜ききった）を書く @param {{ readonly kind: string, readonly reason?: string, readonly isEnough?: boolean, readonly end?: string, readonly tick: number }} event */
const written = ({ kind, reason, isEnough, end, tick }) => `${[kind, reason ?? isEnough ?? end].filter((part) => part !== undefined).join(' ')}@${tick}`;
const runs = [...RUNS, ...SLOW_RUNS, ...BWR_RUNS, ...STARTUP_RUNS, ...AUTO_RUNS];
for (const [index, [sample, changes, moves]] of runs.entries()) {
  const player = createPlayer(plantOf(sample, { ...usualOf(sample), ...changes }));
  player.setAnimated(false);
  const waves = wavesOf(player.plant);
  const pick = () => {
    const at = lines.length;
    const text = textOf({ sample, player, look: { figure: FIGURES[at % FIGURES.length], wave: waves[at % waves.length], span: SPANS[at % SPANS.length], tab: TABS[at % TABS.length] } });
    if (text === null) throw new Error('URL にできません');
    const { cause, events } = player.record;
    lines.push(`${text}\t${cause.kind}\t${events.map(written).join()}`);
  };
  /** 終わるまで計算する。進まなければ false @param {() => void} go */
  const act = (go) => {
    const { record } = player;
    go();
    while (player.isBusy) player.advance(1 / 64, () => true);
    return player.record !== record;
  };
  let count = 0;
  /** 逃がし弁は、開け閉めをくり返すので、同じ形の区間は、原子炉ごとに 2 つまで @type {Map<string, number>} */
  const seen = new Map();
  const isNotable = () => {
    const shape = player.record.events.map(({ kind }) => kind).join();
    if (shape === '') return false;
    seen.set(shape, (seen.get(shape) ?? 0) + 1);
    return !/^(?:relief-(?:open|close),?)+$/.test(shape) || (seen.get(shape) ?? 0) <= 2;
  };
  /** 予定の操作の直前。「次のできごとまで」を初めに押すと止まる所（2F-02）。初めの 14 通りは、v1.0.0 の一覧と行をそろえて比べるので、選ばない */
  const isDue = () => index >= RUNS.length && player.plant.schedule[player.record.state.applied]?.tick === player.record.state.tick;
  /** 起動の段（`below`・`rising`・`hot`）。熱が出始めるところには、できごとが無いので、段が変わった区間も選ぶ（4F-02） */
  const stageNow = () => (player.plant.startup ? readStartup(player.plant, player.record.state).stage : null);
  /** 自動の調整で、棒が動き出す・止まる・向きが変わる区間には、できごとが無いので、向きの組ごとに 1 つずつ選ぶ @type {Set<string>} */
  const turns = new Set();
  const wayNow = () => player.record.state.rodControl?.way ?? null;
  /** @param {number | null} before */
  const isTurn = (before) => {
    const turn = `${before} → ${wayNow()}`;
    if (before === wayNow() || turns.has(turn)) return false;
    turns.add(turn);
    return true;
  };
  pick(); // 始まり
  run: for (const move of moves) {
    if (!Array.isArray(move)) {
      if (!act(() => operate(player, move))) throw new Error(`効かない操作: ${JSON.stringify(move)}`);
      pick();
      continue;
    }
    const [length, times] = move;
    player.setLength(length);
    for (let i = 0; i < times; i += 1) {
      const [stage, way] = [stageNow(), wayNow()];
      if (!act(() => player.step())) break run; // 範囲の端
      count += 1;
      if (isNotable() || stageNow() !== stage || isTurn(way) || isDue() || count % PICK_EVERY === 0) pick();
    }
  }
}
await close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
