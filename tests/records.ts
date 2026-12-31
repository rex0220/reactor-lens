import { type Change, createSession, type HistoryRecord, type Plant, type State } from '../src/engine/pwr-only';
import { type PwrSampleId as SampleId, SAMPLES } from '../src/samples';
import { AUTO_SAMPLE_IDS, type Json, plantOf, randomNumbers, STARTUP_SAMPLE_IDS, USUAL_SAMPLE_IDS } from './helpers';

/** 組み替えと操作を混ぜた、製品の記録。`each` に、直前の状態と実験の ID と一緒に渡す */
export function productRecords(seed: number, sections: number, each: (plant: Plant, before: State, record: HistoryRecord, sample: SampleId) => void): void {
  const random = randomNumbers(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  for (let left = sections; left > 0;) {
    const sample = pick(USUAL_SAMPLE_IDS);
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

/** 起動の 2 つの実験での、組み替えと操作を混ぜた、製品の記録（8.10）。5 回に 2 回は、係数を 0 にし、自動の停止も無しで棒を全部抜いて、沸騰の端を行き過ぎるまで動かす */
export function startupRecords(seed: number, sections: number, each: (plant: Plant, before: State, record: HistoryRecord, sample: SampleId) => void): void {
  const random = randomNumbers(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  for (let left = sections; left > 0;) {
    const sample = pick(STARTUP_SAMPLE_IDS);
    const json: Json = structuredClone(SAMPLES[sample]);
    const wild = random() < 0.4;
    json.core.doppler = wild ? 0 : pick([-2.5, -1, 0]);
    json.core.moderator = wild ? 0 : pick([-20, -40, 0]);
    json.core.decayHeat = random() < 0.7;
    json.start.autoScram = !wild && random() < 0.6;
    const session = createSession(plantOf(json));
    for (let i = 0; i < 30; i += 1) {
      const before = session.current.state;
      if (random() < 0.35) {
        const change = pick<Change>([{ rod: wild ? 0 : Math.round(random() * 200) / 200 }, { rod: 0.42 }, { rod: 0.426 }, { load: Math.round(random() * 100) / 1000 }, { pump: random() < 0.6 }, { pumpSpeed: Math.round(50 + random() * 60) / 100 }, { autoScram: !wild && random() < 0.5 }, ...(wild ? [] : [{ scram: true } as const])]);
        if (session.control(change).kind !== 'changed') continue;
      } else {
        if (session.step(pick([0.1, 1, 60, 60, 600]))) break;
        left -= 1;
      }
      each(session.plant, before, session.current, sample);
    }
  }
}

/** 制御棒の自動の調整の 2 つの実験での、組み替えと操作を混ぜた、製品の記録（9.10）。入り切りを繰り返し、係数を 0 にし、ホウ素を上と下の端へ動かす。4 回に 1 回は、ホウ素を 2,000 ppm まで足して、棒が抜ききるまで動かす */
export function autoRecords(seed: number, sections: number, each: (plant: Plant, before: State, record: HistoryRecord, sample: SampleId) => void): void {
  const random = randomNumbers(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  for (let left = sections; left > 0;) {
    const isFar = random() < 0.25;
    const sample = isFar ? 'auto-night-1' : pick(AUTO_SAMPLE_IDS);
    const json: Json = structuredClone(SAMPLES[sample]);
    json.core.doppler = isFar ? -2.5 : pick([-2.5, -1, 0]);
    json.core.moderator = isFar ? -20 : pick([-20, -40, 0]);
    json.core.decayHeat = random() < 0.7;
    json.start.autoScram = random() < 0.6;
    json.start.rodAuto = isFar || random() < 0.7;
    const session = createSession(plantOf(json));
    if (isFar) session.control({ boron: 2000 });
    for (let i = 0; i < 40; i += 1) {
      const before = session.current.state;
      if (random() < (isFar && i < 20 ? 0 : 0.35)) {
        const change = pick<Change>([...(session.plant.slow ? [{ boron: 1 }, { boron: 2000 }, { boron: 740 }] : []), { rod: null }, { rod: null }, { rod: before.rod }, { rod: Math.round(random() * 200) / 200 }, { load: Math.round(15 + random() * 85) / 100 }, { load: 0.15 }, { load: 1 }, { pump: random() < 0.8 }, { pumpSpeed: Math.round(50 + random() * 60) / 100 }, { autoScram: random() < 0.5 }, ...(i > 25 ? [{ scram: true } as const] : [])]);
        if (session.control(change).kind !== 'changed') continue;
      } else {
        if (session.step(isFar ? pick([1, 60, 600]) : pick([0.1, 1, 1, 60]))) break;
        left -= 1;
      }
      each(session.plant, before, session.current, sample);
    }
  }
}
