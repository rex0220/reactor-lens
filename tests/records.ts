import { type Change, createSession, type HistoryRecord, type Plant, type State } from '../src/engine/pwr-only';
import { SAMPLE_IDS, type PwrSampleId as SampleId, SAMPLES } from '../src/samples';
import { type Json, plantOf, randomNumbers } from './helpers';

/** 組み替えと操作を混ぜた、製品の記録。`each` に、直前の状態と実験の ID と一緒に渡す */
export function productRecords(seed: number, sections: number, each: (plant: Plant, before: State, record: HistoryRecord, sample: SampleId) => void): void {
  const random = randomNumbers(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  for (let left = sections; left > 0;) {
    const sample = pick(SAMPLE_IDS.pwr);
    const json: Json = structuredClone(SAMPLES[sample]);
    if (random() < 0.3) json.core.doppler = 0;
    if (random() < 0.3) json.core.moderator = 0;
    json.core.decayHeat = random() < 0.7;
    json.start.autoScram = random() < 0.6;
    // 5 回に 2 回は、フィードバックも自動の停止も無しで棒を抜き、計算の範囲の端に着かせる
    const wild = random() < 0.4;
    if (wild) Object.assign(json.core, { doppler: 0, moderator: 0 });
    if (wild) json.start.autoScram = false;
    const session = createSession(plantOf(json));
    if (wild) session.control({ rod: 1 });
    for (let i = 0; i < 40; i += 1) {
      const before = session.current.state;
      if (random() < 0.4) {
        const change = pick<Change>([...(session.plant.slow ? [{ boron: 1 + Math.floor(random() * 2000) }, { boron: 795 }] : []), { rod: Math.round(random() * 200) / 200 }, { load: Math.round(random() * 110) / 100 }, { pump: random() < 0.5 }, { pumpSpeed: Math.round(50 + random() * 60) / 100 }, { autoScram: random() < 0.5 }, { scram: true }, { rod: 0.2, load: 1 }]);
        if (session.control(change).kind !== 'changed') continue;
      } else {
        if (session.step(wild || random() < 0.05 ? 60 : pick([0.1, 0.1, 1, 1]))) break;
        left -= 1;
      }
      each(session.plant, before, session.current, sample);
    }
  }
}
