// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.0.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、別のファイルとして足す（SHR-01）。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 操作と、できごとのあった区間のほかに、選ぶ間隔。目盛りの切りのよい時刻だけにならないように、割り切れにくい数にする */
const PICK_EVERY = 13;
/**
 * 原子炉と、動かし方。`[区間の長さ（秒）, 回数]` か、操作の値。
 * 5 つのわけのスクラム、範囲の端、逃がし弁の開け閉め、組み替えられる 4 つの値が、どれも入るようにする。範囲の端のうち、「燃料の温度」と「加圧器が水で満ちる」には、画面の操作では届きにくいので入れない。
 */
const RUNS = /** @type {const} */ ([
  // 4 つの実験のまま
  ['steady-1', {}, [[1, 5], { rod: 0.23 }, [1, 20], { rod: 0.2 }, [60, 6], { load: 0.85, rod: 0.185 }, [0.1, 12], [600, 3], { scram: true }, [1, 5], [600, 6]]],
  ['rod-out-1', {}, [[1, 40], [60, 10], { rod: 0.12 }, [1, 30], [600, 2]]],
  ['load-drop-1', {}, [[1, 30], [60, 8], { load: 0.35 }, [1, 45], [60, 6], { load: 1.1 }, [1, 10], [600, 2]]],
  ['pump-stop-1', {}, [[1, 14], [0.1, 15], [60, 5], [600, 7], { pump: true }, [1, 10], [600, 2]]],
  // フィードバックを無しにすると、核分裂の出力が高すぎてスクラムする。自動スクラムも切ると、範囲の端に着く
  ['rod-out-1', { doppler: 0, moderator: 0 }, [[1, 20], [60, 4], [600, 3]]],
  ['rod-out-1', { doppler: 0, moderator: 0, auto: false }, [[1, 60]]],
  ['steady-1', { doppler: 0, moderator: -3.7, auto: false }, [{ rod: 0 }, [0.1, 300]]],
  // 圧力の高すぎと低すぎ。逃がし弁が何度も開く
  ['steady-1', {}, [{ load: 0 }, [1, 60], [600, 4]]],
  ['steady-1', { doppler: -1.3, moderator: -7.25 }, [{ load: 0.1 }, [1, 90], [60, 5]]],
  ['steady-1', { decay: false }, [{ rod: 0.55 }, [1, 90], [600, 3]]],
  // 途中で自動スクラムを切る。ポンプの速さを変える
  ['load-drop-1', { doppler: -4.1, moderator: -33.3 }, [[1, 11], { autoScram: false }, { pumpSpeed: 0.63 }, [1, 40], { pump: false }, [1, 60], [60, 10]]],
  ['pump-stop-1', { decay: false, auto: false }, [[1, 60], [60, 20]]],
  // 自動スクラムを切って棒を深く入れると、冷え続けて、加圧器の水が無くなる
  ['steady-1', { auto: false }, [{ rod: 0.5 }, [1, 200]]],
  // 棒を深く入れて負荷も下げ、出力がほぼ 0 になってから抜くと、即発臨界に届く
  ['steady-1', { doppler: -5, moderator: -40, auto: false }, [{ rod: 0.6, load: 0 }, [600, 12], { rod: 0, load: 1.1 }, [1, 60]]],
]);

const [, , file] = process.argv;
if (file === undefined) throw new Error('書き出すファイルを書いてください');

// 画面と同じコードを、Vite に読ませる
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false } });
const [{ plantOf, usualOf }, { createPlayer }, { textOf }, { FIGURES, SPANS, TABS, WAVES }] = await Promise.all(
  ['share/experiment', 'ui/model/player', 'ui/model/opened', 'share/look'].map((name) => server.ssrLoadModule(`/src/${name}.ts`)),
);

const lines = [`# ${process.arch}（Node.js ${process.version}、${process.platform}）`];
/** できごとを `種類 理由@刻み` で書く。理由が無ければ、種類だけ @param {{ readonly kind: string, readonly reason?: string, readonly tick: number }} event */
const written = ({ kind, reason, tick }) => `${kind}${reason === undefined ? '' : ` ${reason}`}@${tick}`;
for (const [sample, changes, moves] of RUNS) {
  const player = createPlayer(plantOf(sample, { ...usualOf(sample), ...changes }));
  player.setAnimated(false);
  const pick = () => {
    const at = lines.length;
    const text = textOf({ sample, player, look: { figure: FIGURES[at % FIGURES.length], wave: WAVES[at % WAVES.length], span: SPANS[at % SPANS.length], tab: TABS[at % TABS.length] } });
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
  pick(); // 始まり
  run: for (const move of moves) {
    if (!Array.isArray(move)) {
      if (!act(() => player.control(move))) throw new Error(`効かない操作: ${JSON.stringify(move)}`);
      pick();
      continue;
    }
    const [length, times] = move;
    player.setLength(length);
    for (let i = 0; i < times; i += 1) {
      if (!act(() => player.step())) break run; // 範囲の端
      count += 1;
      if (isNotable() || count % PICK_EVERY === 0) pick();
    }
  }
}
await server.close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
