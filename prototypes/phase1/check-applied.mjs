// 済んだ予定の操作の数は、時刻だけから求まるか（設計書 5.3 の 3）。使い方: node --import ./hooks.mjs check-applied.mjs
import { createSession } from '../../src/engine/index.ts';
import { plantOf } from './trace.mjs';

let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
let [count, wrong] = [0, 0];
for (let run = 0; run < 60; run += 1) {
  const at = [...new Set(Array.from({ length: 8 }, () => Math.ceil(random() * 400) / 10))].sort((a, b) => a - b);
  const plant = plantOf('steady-1', (j) => (j.schedule = at.map((t, i) => ({ at: t, set: i === 5 && run % 3 === 0 ? { scram: true } : { load: 90 + Math.floor(random() * 15) } }))));
  const session = createSession(plant);
  for (let i = 0; i < 80; i += 1) {
    const dice = random();
    if (dice < 0.55) session.step([0.1, 1, 1, 60][Math.floor(random() * 4)]);
    else if (dice < 0.7 && plant.schedule[session.current.state.applied]) session.nextEvent(); // 予定が無いと、1 時間ぶん計算して遅い
    else if (dice < 0.85) session.stepBack();
    else session.control({ load: 0.9 + Math.floor(random() * 10) / 100 });
    const { state } = session.current;
    count += 1;
    if (state.applied !== plant.schedule.filter(({ tick }) => tick < state.tick).length) wrong += 1;
  }
}
console.log(`${count} 件の記録で、違ったもの ${wrong}`);
