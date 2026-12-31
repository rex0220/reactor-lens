import { describe, expect, it } from 'vitest';
import { type Change, createSession, type HistoryRecord, initialState, inspect, type Plant, SECTION_LENGTHS, type State } from '../src/engine/pwr-only';
import type { PwrSampleId as SampleId } from '../src/samples';
import { createLines, pointOf, type Point, QUANTITIES, SLOW_QUANTITIES, TOLERANCE } from '../src/ui/model/line';
import { createPlayer } from '../src/ui/model/player';
import { SAMPLES } from '../src/samples';
import { FAST_SAMPLE_IDS, plantOf, randomNumbers, SLOW_SAMPLE_IDS, STARTUP_SAMPLE_IDS } from './helpers';
import { check, FAST, on, settle, step, valuesOf } from './line-tools';
import type { Player } from './pwr';

// 波形に残す点（UI-06、AD-25。設計書 5.8）。残した点を結んだ線を、0.1 秒ごとの状態を取り直した値と比べる。

const sampleOf = (id: SampleId): Plant => plantOf(SAMPLES[id]);
const PLANTS = FAST_SAMPLE_IDS.map((id) => [id, sampleOf(id)] as const);
const SLOW_PLANTS = SLOW_SAMPLE_IDS.map((id) => [id, sampleOf(id)] as const);
const STARTUP_PLANTS = STARTUP_SAMPLE_IDS.map((id) => [id, sampleOf(id)] as const);

describe('波形に残す点（UI-06、AD-25）', () => {
  it('許すずれは、設計書 5.8・7.8・9.8 の表のとおり（1C-07）', () => {
    // 出力 0.05%、反応度 0.1 pcm、燃料 0.2 ℃、1 次系 0.02 ℃、圧力 0.002 MPa、ヨウ素とキセノンの量 0.001（6.8）、泡の割合 0.02 ポイント、流量 0.05%（7.8）、核分裂の出力の桁 0.01（8.8）、温度の目標 0.02 ℃、制御棒の位置 0.05 ポイント（9.8）。中は、比と SI 単位
    expect(TOLERANCE).toEqual({ power: 0.05 / 100, neutron: 0.05 / 100, electric: 0.05 / 100, reactivity: 1e-6, fuel: 0.2, water: 0.02, pressure: 2000, iodine: 0.001, xenon: 0.001, rodsOut: 1e-6, void: 0.02 / 100, flow: 0.05 / 100, level: 0.01, goal: 0.02, rod: 0.05 / 100 });
  });

  it.each([...PLANTS, ...SLOW_PLANTS, ...STARTUP_PLANTS])('%s: 残した点を結んだ線が、0.1 秒ごとの値から、許した幅より離れない', (_, plant) => {
    const player = createPlayer(plant);
    for (const length of [1, 60, 0.1, 1, 60, 600, 600] as const) step(player, length);
    for (let position = 1; position <= player.latest; position += 1) check(player, position);
  });

  it('ヨウ素・キセノン・棒を全部抜いたときの反応度は、計算する原子炉の点だけが持つ（6.8）', () => {
    for (const [, plant] of PLANTS) expect(Object.keys(pointOf(plant, initialState(plant)))).toEqual(['tick', ...QUANTITIES]);
    for (const [, plant] of SLOW_PLANTS) expect(Object.keys(pointOf(plant, initialState(plant)))).toEqual(['tick', ...QUANTITIES, ...SLOW_QUANTITIES]);
  });

  it('核分裂の出力の対数は、起動の原子炉の点だけが持つ（8.8）', () => {
    for (const [, plant] of STARTUP_PLANTS) expect(Object.keys(pointOf(plant, initialState(plant)))).toEqual(['tick', ...QUANTITIES, 'level']);
  });

  it.each([['計算しない', PLANTS, 8], ['キセノンとホウ素を計算する', SLOW_PLANTS, 4], ['起動の', STARTUP_PLANTS, 4]] as const)('%s実験の、でたらめな操作と区間の長さでも、離れない。過去位置で操作した後の記録も、自分の線を持つ（1A-07）', (_, plants, seeds) => {
    for (let seed = 1; seed <= seeds; seed += 1) {
      const random = randomNumbers(seed);
      const player = createPlayer(plants[seed % plants.length]![1]);
      const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
      const changes: readonly (() => Change)[] = [() => ({ rod: random() * 0.5 }), () => ({ load: random() * (player.plant.startup?.loadMax ?? 1.1) }), () => ({ pump: random() < 0.7 }), () => ({ autoScram: random() < 0.5 }), ...(player.plant.slow ? [() => ({ boron: 1 + random() * 1999 })] : [])];
      for (let move = 0; move < 14; move += 1) {
        if (random() < 0.3) player.seek(Math.floor(random() * (player.latest + 1)));
        if (random() < 0.4) player.control(pick(changes)());
        step(player, pick(SECTION_LENGTHS));
      }
      for (let position = 1; position <= player.latest; position += 1) check(player, position);
    }
  });

  it('ぎざぎざに動く値でも、離れない。まっすぐに動く値なら、終わりの 1 点だけ残す', () => {
    const player = createPlayer(sampleOf('steady-1'));
    step(player, 1);
    const { plant, record } = player;
    /** 作った状態の列を渡して、残った点を返す */
    const thin = (states: readonly State[]): readonly Point[] => {
      const lines = createLines(plant);
      for (const state of states) lines.add(state);
      const own = { ...record };
      lines.attach(own, 0);
      return lines.of(own).points;
    };
    const random = randomNumbers(8);
    for (let round = 0; round < 40; round += 1) {
      let [fuel, pressure] = [900, 15.5e6];
      // 許す幅の数倍までの、でたらめな動き。ところどころ、まっすぐに続ける
      let [heat, push] = [0, 0];
      const states = Array.from({ length: 200 }, (_, i): State => {
        if (random() < 0.5) [heat, push] = [(random() - 0.5) * 0.8, (random() - 0.5) * 8000];
        [fuel, pressure] = [fuel + heat, pressure + push];
        return { ...record.state, tick: 20 * i, fuel, pressure };
      });
      const line = [pointOf(plant, states[0]!), ...thin(states)];
      expect(line.length).toBeLessThan(200);
      let after = 0;
      for (const state of states) {
        while (line[after]!.tick < state.tick) after += 1;
        for (const key of ['fuel', 'pressure', 'reactivity'] as const) expect(Math.abs(on(line[Math.max(after - 1, 0)]!, line[after]!, state.tick, key) - valuesOf(plant, state)[key])).toBeLessThanOrEqual(TOLERANCE[key] * 1.000001);
      }
    }
    expect(thin(Array.from({ length: 100 }, (_, i) => ({ ...record.state, tick: 20 * i, pressure: 15.5e6 + 1000 * i }))).map(({ tick }) => tick)).toEqual([1980]);
  });

  it('10 分の Step 1 回でも、制御棒を抜いた後の山が残る', () => {
    const player = createPlayer(sampleOf('rod-out-1'));
    step(player, 60);
    step(player, 600);
    const { points } = player.lineOf(player.record);
    // 始めの 10 秒は、変わらないので 1 点だけ
    expect(player.lineOf(player.recordAt(1)).points).toHaveLength(1);
    expect(Math.max(...points.map(({ power }) => power))).toBeGreaterThan(1.08);
    expect(player.record.state.tick).toBe(120_000);
    expect(points.length).toBeLessThan(150);
  });

  it('「次のできごとまで」で足した、すべての記録にも、線が付く。10 分の Step を続けたものと同じ', () => {
    const [search, steps] = [createPlayer(sampleOf('rod-out-1')), createPlayer(sampleOf('rod-out-1'))];
    search.nextEvent();
    settle(search);
    search.nextEvent();
    settle(search);
    expect(search.latest).toBeGreaterThan(5);
    while (steps.latest < search.latest) step(steps, 600);
    for (let position = 0; position <= search.latest; position += 1) expect(search.lineOf(search.recordAt(position))).toEqual(steps.lineOf(steps.recordAt(position)));
    check(search, 2);
  });

  it('途中で止めた区間の点は、次の記録に混ざらない', () => {
    const slow = (): boolean => false;
    for (const stop of [(p: Player) => p.pause(), (p: Player) => p.reset()]) {
      const [player, plain] = [createPlayer(sampleOf('rod-out-1')), createPlayer(sampleOf('rod-out-1'))];
      for (const each of [player, plain]) step(each, 60);
      player.setLength(600);
      player.step();
      player.advance(1 / 64, slow);
      expect(player.motion).toBe('work');
      stop(player);
      if (player.latest === 0) step(player, 60);
      for (const each of [player, plain]) step(each, 1);
      expect(player.lineOf(player.record)).toEqual(plain.lineOf(plain.record));
      check(player, player.latest);
    }
  });

  it('Run で作った記録の線も、許した幅より離れない', () => {
    const player = createPlayer(sampleOf('pump-stop-1'));
    player.setSpeed(10);
    player.setStopsAtEvents(false);
    player.run();
    for (let count = 0; count < 64 * 3; count += 1) player.advance(1 / 64, FAST);
    player.pause();
    expect(player.latest).toBeGreaterThan(25);
    for (let position = 1; position <= player.latest; position += 1) check(player, position);
  });
});

describe('いちばん古い記録の線（1B-07・1RA-04）', () => {
  const single = (player: Player, record: HistoryRecord): void => {
    const { points, reach } = player.lineOf(record);
    const { rods, doppler, moderator, total } = inspect(player.plant, record.state).reactivity;
    expect(points).toEqual([valuesOf(player.plant, record.state)]);
    expect(reach).toBe(Math.max(...[rods, doppler, moderator, total].map(Math.abs)));
  };

  it('上限でいちばん古くなった記録には、戻れない区間の線が残らない。ほかの記録の線は変わらない', () => {
    const player = createPlayer(sampleOf('rod-out-1'), { limit: 4 });
    for (let count = 0; count < 9; count += 1) {
      const last = player.latest === 0 ? null : player.lineOf(player.record);
      step(player, count % 2 === 0 ? 60 : 1);
      single(player, player.recordAt(player.oldest));
      if (last !== null && player.latest - 1 > player.oldest) expect(player.lineOf(player.recordAt(player.latest - 1))).toBe(last);
      if (player.latest > player.oldest) check(player, player.latest);
    }
    expect(player.oldest).toBe(6);
  });

  it('上限が 1 件なら、足したばかりの記録も、1 点だけになる。Step でも、次のできごとまででも', () => {
    const player = createPlayer(sampleOf('rod-out-1'), { limit: 1 });
    for (const move of [(p: Player) => step(p, 60), (p: Player) => step(p, 600), (p: Player) => void (p.nextEvent(), settle(p))]) {
      move(player);
      expect([player.oldest, player.record.cause.kind]).toEqual([player.latest, 'section']);
      single(player, player.record);
    }
  });

  it('過去をたどっただけの記録は、前に作った線のまま', () => {
    const player = createPlayer(sampleOf('rod-out-1'));
    for (const length of [60, 60, 600] as const) step(player, length);
    const lines = [1, 2, 3].map((position) => player.lineOf(player.recordAt(position)));
    player.seek(0);
    step(player, 1);
    player.nextEvent();
    settle(player);
    expect(player.latest).toBe(3);
    expect([1, 2, 3].map((position) => player.lineOf(player.recordAt(position)))).toEqual(lines);
    expect(createSession(player.plant).latest).toBe(0);
  });
});
