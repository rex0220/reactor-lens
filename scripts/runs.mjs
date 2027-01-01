// @ts-check
// 決まった動かし方と、画面のコードの読み方。write-urls.mjs と compare-release.mjs が使う（docs/architecture.md 5.15・6.12）。
import { createServer } from 'vite';

/**
 * 原子炉と、動かし方。`[区間の長さ（秒）, 回数]` か、操作の値。
 * 5 つのわけのスクラム、範囲の端、逃がし弁の開け閉め、組み替えられる 4 つの値が、どれも入るようにする。範囲の端のうち、「燃料の温度」と「加圧器が水で満ちる」には、画面の操作では届きにくいので入れない。
 */
export const RUNS = /** @type {const} */ ([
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

/**
 * v1.1.0 で足した 3 つの実験の動かし方。v1.0.0 には無いので、`compare-release.mjs` は、v1.1.0 からの版と比べるときだけ使う。
 * 谷に入る・出る、ホウ素が着く（薄める・濃くする・途中で目標を変える）、ホウ素だけで谷に出入りする、ホウ素で範囲の端に着く、が入るようにする。
 */
export const SLOW_RUNS = /** @type {const} */ ([
  // 3 つの実験のまま。谷は、出た後まで
  ['xenon-pit-1', {}, [[1, 14], [600, 2], [3600, 18]]],
  ['xenon-day-1', {}, [[60, 12], [3600, 4], { boron: 797 }, [600, 6], { rod: 0.22, load: 1 }, [0.1, 9], [3600, 2]]],
  ['boron-dilute-1', {}, [[1, 14], [60, 9], { boron: 812 }, [60, 4], { boron: 805 }, [60, 20], [600, 3]]],
  // 止めた後に、濃くして谷に入れ、薄めて戻す。係数と崩壊熱も替える
  ['boron-dilute-1', { doppler: -1.3, moderator: -33.3, decay: false }, [[1, 11], { scram: true }, [60, 10], { boron: 960 }, [600, 9], { boron: 1 }, [600, 6], { pump: false }, [3600, 3]]],
  // 運転中に、うんと薄める・濃くする
  ['boron-dilute-1', { doppler: 0, moderator: -7.25, auto: false }, [[1, 11], { boron: 1 }, [60, 9], [600, 12]]],
  ['xenon-day-1', { doppler: -4.1 }, [{ boron: 2000 }, [600, 12], [3600, 2]]],
]);

/**
 * v1.2.0 で足した、沸騰水型の動かし方。前の 2 つの版には無いので、`compare-release.mjs` は飛ばす。
 * 3 つのわけのスクラム、棒が入っていく途中（3.08 秒）、範囲の端の 4 つ、逃がし弁の開け閉め、流量と弁が着く、圧力の調整の入り切り、組み替えられる 4 つの値、係数 0、スクラムの後に発電が短く戻るところが、どれも入るようにする。
 */
export const BWR_RUNS = /** @type {const} */ ([
  // 4 つの実験のまま。途中で操作も変える
  ['bwr-steady-1', {}, [[1, 5], { rod: 0.13 }, [1, 25], { flow: 0.83 }, [1, 22], { rod: 0.155 }, [60, 4], { flow: 1.02 }, [600, 2], { scram: true }, [0.1, 36], [1, 20], { flow: 0.6 }, [600, 3]]],
  // 圧力の調整を戻すと、弁が急に閉まり、核分裂の出力が高すぎてスクラムする
  ['bwr-flow-1', {}, [[1, 55], [60, 5], { valve: 0.72 }, [1, 25], { valve: null }, [0.1, 20], [60, 4]]],
  ['bwr-valve-1', {}, [[1, 40], [0.1, 12], [60, 6], [3600, 1]]],
  ['bwr-void-1', {}, [[1, 26], [60, 5]]],
  // 正の係数でも落ち着く。標準の負の値に戻す。係数を強くし、崩壊熱を無しにして、手で止める
  ['bwr-void-1', { void: 10 }, [[1, 20], [60, 8]]],
  ['bwr-void-1', { void: -100 }, [[1, 20], [60, 8]]],
  ['bwr-void-1', { void: -150, doppler: -4.1, decay: false }, [[1, 20], { flow: 0.71 }, [1, 40], { scram: true }, [0.1, 20], [600, 2]]],
  // 逃がし弁が開いて、圧力の調整を戻すと閉じる
  ['bwr-steady-1', { auto: false }, [{ valve: 0.62 }, [1, 170], { valve: null }, [1, 20], [600, 1]]],
  // 範囲の端: 圧力の下、圧力の上、燃料の温度、即発臨界
  ['bwr-steady-1', { auto: false }, [{ valve: 1.1 }, [1, 60]]],
  ['bwr-steady-1', { doppler: 0, void: 40, auto: false }, [{ rod: 0.145 }, [1, 60]]],
  ['bwr-void-1', { doppler: 0, auto: false }, [[1, 60]]],
  ['bwr-steady-1', { auto: false }, [{ rod: 0.6 }, [600, 12], { rod: 0 }, [1, 60]]],
  // 係数 0。流量を変えても、出力は変わらない（3F-04）
  ['bwr-steady-1', { void: 0 }, [{ flow: 0.8 }, [1, 26], { rod: 0.145 }, [60, 13]]],
  // スクラムの後、いったん 0 になった発電が、短い間だけ戻る（P68、3F-04）。区間の数は、戻る直前と直後の状態が、同じ行に入るように決めた
  ['bwr-steady-1', {}, [{ flow: 0.6 }, { rod: 0.4 }, [600, 1], { valve: 0 }, [1, 34], [0.1, 60], [60, 13]]],
]);

/**
 * v1.3.0 で足した、起動の 2 つの実験の動かし方。前の版には無いので、`compare-release.mjs` は飛ばす。
 * 起動の条件（25%）と流量と手動のスクラム、臨界に届く（棒を抜いて・もう一度抜いて・水が冷えて）、範囲の端の 3 つ（加圧器の水が無くなる・圧力・即発臨界）、組み替えられる 4 つの値が、どれも入るようにする。
 */
export const STARTUP_RUNS = /** @type {const} */ ([
  // 2 つの実験のまま。その後、自分で棒を抜いて臨界に届かせ、負荷をかける
  ['startup-approach-1', {}, [[1, 14], [60, 16], { rod: 0.45 }, [60, 6], { rod: 0.415 }, [1, 22], [60, 9], [600, 6], { load: 0.04 }, [600, 3]]],
  ['startup-critical-1', {}, [[1, 14], [600, 9], { load: 0.05 }, [60, 7], [600, 2], { load: 0.1 }, [600, 3], { scram: true }, [0.1, 26], [1, 5], [600, 2]]],
  // フィードバックを無しにすると、起動の条件でスクラムする
  ['startup-critical-1', { doppler: 0, moderator: 0 }, [[600, 8], [1, 5], [600, 2]]],
  // 臨界を越えてから棒を戻し、もう一度抜く。係数と崩壊熱も替える
  ['startup-critical-1', { doppler: -1.3, moderator: -33.3, decay: false }, [[60, 5], { rod: 0.5 }, [1, 21], [60, 6], { rod: 0.38 }, [600, 7]]],
  // 熱が出る前に負荷をかけると、冷えて、加圧器の水が無くなる
  ['startup-approach-1', { auto: false }, [{ load: 0.1 }, [1, 90]]],
  // 水が冷えて、臨界に届く。落ち着いた後に、ポンプを止める
  ['startup-approach-1', {}, [[600, 4], [1, 2], { rod: 0.44 }, [60, 9], { load: 0.01 }, [60, 9], { load: 0 }, [600, 6], { pump: false }, [1, 12], [600, 1]]],
  // 自動スクラムを切ると、圧力の端と、即発臨界に着く
  ['startup-critical-1', { doppler: 0, auto: false }, [[600, 9], { rod: 0.36 }, [60, 30]]],
  ['startup-approach-1', { doppler: 0, moderator: 0, auto: false }, [[600, 4], [1, 2], { rod: 0 }, [1, 200]]],
]);

/**
 * v1.4.0 で足した、制御棒の自動の調整の 2 つの実験の動かし方。前の版には無いので、`compare-release.mjs` は飛ばす。`{ rodAuto }` は、自動の調整の入り切り。
 * 5 つのわけのスクラム、棒が両方の端に着く・端から戻る、切って始める・途中で切る・入れ直す、負荷が動いている途中、範囲の端の 3 つ（圧力・沸騰・加圧器の水が無くなる）、ホウ素、谷に入る・出る、組み替えられる 5 つの値、係数 0、止まらずに向きが変わる所が、どれも入るようにする。即発臨界は、負荷が 15% より下がらず、出力が小さくなる前に水が冷えきるので、入れない。
 */
export const AUTO_RUNS = /** @type {const} */ ([
  // 2 つの実験のまま。「自動で温度を合わせる」は、その後に切って、手で動かし、入れ直す。急に負荷を上げると、圧力が下がってスクラムする
  ['auto-step-1', {}, [[1, 20], [60, 9], { load: 0.15 }, [1, 30], { rodAuto: false }, [60, 4], { rod: 0.3 }, [1, 25], { rodAuto: true }, [60, 9], { load: 1 }, [0.1, 40], [600, 3]]],
  ['auto-night-1', {}, [[1, 14], [60, 12], [600, 46], [60, 20], [600, 20], [3600, 10]]],
  // 切って始め、途中で入れる。係数も替える
  ['auto-step-1', { rodAuto: false }, [[1, 14], [60, 9], { rodAuto: true }, [1, 40], [600, 2]]],
  ['auto-night-1', { rodAuto: false, doppler: -1.3, moderator: -33.3 }, [[1, 14], [600, 50], { rodAuto: true }, [60, 12], [3600, 3]]],
  // 係数 0。自動の調整があると、負荷の近くにとどまる。切って棒を抜くと、出力が上がり続けて、圧力の端に着く
  ['auto-step-1', { doppler: 0, moderator: 0 }, [[1, 40], [60, 20], { load: 0.97 }, [1, 40], [600, 2]]],
  ['auto-step-1', { doppler: 0, moderator: 0, rodAuto: false, auto: false }, [[1, 20], { rod: 0.1 }, [1, 60]]],
  // ホウ素を薄めると、深く入って、朝に抜ききらない。崩壊熱は無し。その後、ポンプを止める
  ['auto-night-1', { doppler: -4.1, decay: false }, [{ boron: 740 }, [600, 49], [60, 20], { pump: false }, [1, 20], [600, 3]]],
  // うんと薄めると、すべて入りきって、沸騰の端に着く。うんと濃くすると、抜ききって、加圧器の水が無くなる
  ['auto-night-1', { auto: false }, [{ boron: 1, load: 0.15 }, [3600, 14]]],
  ['auto-night-1', {}, [{ boron: 2000 }, [600, 20]]],
  // 棒が動いている途中で手で止めて、谷に入り、出る
  ['auto-night-1', {}, [[1, 20], [60, 2], { scram: true }, [0.1, 26], [1, 5], [3600, 22]]],
  // 手で抜くと、核分裂の出力が高すぎてスクラムする。切ったまま負荷を下げると、圧力が高すぎてスクラムする
  ['auto-step-1', { doppler: -1.3, moderator: -7.25 }, [[1, 12], { rodAuto: false }, { rod: 0 }, [1, 40], [600, 1]]],
  ['auto-step-1', { doppler: -1.3, moderator: 0 }, [{ rodAuto: false }, { load: 0.15 }, [1, 90], [600, 1]]],
  // 深く入れてから自動に戻しても、間に合わずに、加圧器の水が無くなる
  ['auto-step-1', { auto: false }, [[1, 12], { load: 0.15 }, [1, 20], { rodAuto: false }, { rod: 1 }, [1, 120], { rodAuto: true }, [1, 200]]],
  // 抜いている途中で負荷を下げると、止まらずに、入れる向きへ変わる。できごとは無い（5F-02）
  ['auto-step-1', { doppler: 0, moderator: 0 }, [[60, 2], { load: 0.8 }, [1, 12]]],
]);

/** 1 つの操作をする。`{ rodAuto }` は、画面のスイッチと同じ（切ると、棒はその場で止まる） @param {any} player @param {object} move */
export const operate = (player, move) => ('rodAuto' in move ? player.automate(move.rodAuto) : player.control(move));

/** `root` の下の `src/` を、画面と同じように読む。TypeScript を、Vite に読ませる @param {string} root */
export async function loaderOf(root) {
  const server = await createServer({ root, configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null, hmr: false, ws: false } });
  return { load: (/** @type {string} */ name) => server.ssrLoadModule(`/src/${name}${name.endsWith('.tsx') ? '' : '.ts'}`), close: () => server.close() };
}
