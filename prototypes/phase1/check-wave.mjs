// 波形の線を作る時間と、残した点の数（設計書 5.8、付録 C.8）。使い方: node --import ./hooks.mjs check-wave.mjs
import { parsePlant } from '../../src/engine/index.ts';
import { SAMPLES } from '../../src/samples/index.ts';
import { createPlayer } from '../../src/ui/model/player.ts';
import { currentOf, pastOf, pathOf, rangeOf, reachOf, visibleOf } from '../../src/ui/model/plot.ts';

const KEYS = ['power', 'neutron', 'electric', 'reactivity'];
const WIDTH = 640;
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1].toFixed(2);
for (const [id, length, count] of [['rod-out-1', 0.1, 20_500], ['pump-stop-1', 1, 20_500], ['load-drop-1', 60, 3000]]) {
  const player = createPlayer(parsePlant(SAMPLES[id]).plant);
  player.setLength(length); player.setAnimated(false);
  const start = performance.now();
  for (let i = 0; i < count; i += 1) { player.step(); while (player.isBusy) player.advance(1, () => true); }
  const made = performance.now() - start;
  let points = 0, most = 0;
  for (let at = player.oldest; at <= player.latest; at += 1) { const n = player.lineOf(player.recordAt(at)).points.length; points += n; most = Math.max(most, n); }
  console.log(`${id} ${length} 秒 × ${count}: 残った記録 ${player.latest - player.oldest + 1}、点 ${points}（1 件に最大 ${most}）、作る時間 ${(made / 1000).toFixed(1)} 秒`);
  for (const span of [60, 600, 3600, 86_400]) {
    const { position, state } = player.record, ticks = span * 200, times = { 集める: [], 線: [], 最大: [] };
    let sizes = '';
    for (let i = 0; i < 9; i += 1) {
      const t0 = performance.now(); const past = pastOf(player, position, ticks);
      const t1 = performance.now(); const [from] = rangeOf(state.tick, ticks); const seen = visibleOf([...past, ...currentOf(player, position, state)], from);
      const paths = KEYS.map((key) => pathOf(seen.map((point) => ({ x: ((point.tick - from) / ticks) * WIDTH, y: point[key] * 100 }))));
      const t2 = performance.now(); reachOf(player, position, ticks); const t3 = performance.now();
      times.集める.push(t1 - t0); times.線.push(t2 - t1); times.最大.push(t3 - t2); sizes = `点 ${seen.length}、線の字 ${paths[0].length}`;
    }
    console.log(`  横軸 ${span} 秒: ${sizes}、` + Object.entries(times).map(([name, list]) => `${name} ${middle(list)} ms`).join('、'));
  }
}
