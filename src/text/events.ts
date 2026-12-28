import type { Change, Controls, Plant, PlantEvent, State, Stop } from '../engine/pwr-only';
import { concentration, knobPercent, percent, pressure } from './format';
import type { Text } from './index';

// できごとと、止まったわけの文（docs/architecture.md 3.5・3.6）。

/** 変えた操作の値。「制御棒 17%、ポンプ 切」のように書く。`before` があれば、「制御棒 20% → 17%」のように、前の値も書く */
export function changeText({ rod, load, pump, pumpSpeed, autoScram, boron, scram }: Change, { controls: t, events: { joint, arrow } }: Text, before: Partial<Controls> = {}): string {
  const written = <T>(name: string, value: T | undefined, old: T | undefined, write: (value: T) => string): string[] =>
    value === undefined ? [] : [`${name} ${old === undefined || old === value ? write(value) : arrow(write(old), write(value))}`];
  const onOff = (isOn: boolean): string => (isOn ? t.on : t.off);
  return [
    ...written(t.rod, rod, before.rod, knobPercent),
    ...written(t.load, load, before.load, knobPercent),
    ...written(t.pump, pump, before.pump, onOff),
    ...written(t.pumpSpeed, pumpSpeed, before.pumpSpeed, knobPercent),
    ...written(t.autoScram, autoScram, before.autoScram, onOff),
    ...written(t.boron, boron, before.boron ?? undefined, (value) => `${concentration(value)} ppm`),
    ...(scram ? [t.scram] : []),
  ].join(joint);
}

/** できごとに値を添えるときに見るもの。操作の値は変える前の、`state` はその記録の状態 */
export interface Around {
  readonly plant: Plant;
  readonly before: Controls;
  readonly state: State;
}
/** できごとの、そのときの値。書くものが無ければ null */
function valueText(event: PlantEvent, { plant, state }: Around, { events: { values: t } }: Text): string | null {
  switch (event.kind) {
    case 'rod-arrived':
      return knobPercent(state.controls.rod);
    case 'relief-open':
      return pressure(state.pressure);
    case 'relief-close':
      return pressure(plant.pressurizer.reliefClose);
    case 'scram':
      if (event.reason === 'power') return t.fission(percent(state.neutron, 1));
      if (event.reason === 'low-flow') return t.flow(percent(state.flow, 1));
      return event.reason === 'manual' ? null : pressure(state.pressure);
    default:
      return null;
  }
}

/** できごと 1 つ。時刻は付けない。`around` があれば、そのときの値を添える */
export function eventText(event: PlantEvent, text: Text, around?: Around): string {
  const { events: t, controls } = text;
  if (event.kind === 'scheduled') {
    // 入れなかった操作に、変わったような書き方をしない
    const before = { ...around?.before, ...Object.fromEntries(event.skipped.map((name) => [name, undefined])) };
    return `${t.scheduled(changeText(event.change, text, before))}${event.skipped.length > 0 ? t.skipped(event.skipped.map((name) => controls[name]).join(t.joint)) : ''}`;
  }
  const value = around === undefined ? null : valueText(event, around, text);
  return `${plainText(event, t)}${value === null ? '' : t.withValue(value)}`;
}
function plainText(event: Exclude<PlantEvent, { readonly kind: 'scheduled' }>, t: Text['events']): string {
  switch (event.kind) {
    case 'rod-arrived':
      return t.rodArrived;
    case 'boron-arrived':
      return t.boronArrived;
    case 'rods-out':
      return event.isEnough ? t.rodsOut.enough : t.rodsOut.short;
    case 'relief-open':
      return t.reliefOpen;
    case 'relief-close':
      return t.reliefClose;
    case 'scram':
      return t.scram(t.scrams[event.reason]);
    case 'range-end':
      return t.rangeEnd(t.ends[event.reason]);
  }
}

/** 止まったわけ。大きなできごとで止まったなら、できごとの一覧に出るので、書かない */
export function stopText(stop: Stop, { stops: t, events }: Text, { slow }: Pick<Plant, 'slow'>): string | null {
  switch (stop.kind) {
    case 'event':
      return null;
    case 'at-end':
      return t.atEnd(events.ends[stop.reason]);
    case 'cannot-compute':
      return t[stop.reason];
    case 'mark':
      return slow === null ? t.mark : t.slowMark; // 目盛りの間隔が違う（P31）
    default:
      return t[stop.kind];
  }
}
