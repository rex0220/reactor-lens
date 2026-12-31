import type { ChangeOf, ControlsOf, EventOf, Plant, PlantOf, RangeEnd, ReactorType, StateOf, Stop } from '../engine';
import { concentration, knobPercent, percent, pressure } from './format';
import type { Text } from './index';

// できごとと、止まったわけの文（docs/architecture.md 3.5・3.6・7.8・9.8）。
// 操作とできごとは、炉型の名前を持たないので、呼ぶ側が渡す（7.3）。

/** 「名前 値」の並び。`old` があり、値が違えば「前 → 後」 */
const writtenWith =
  (arrow: Text['events']['arrow']) =>
  <T>(name: string, value: T | undefined, old: T | undefined, write: (value: T) => string): string[] =>
    value === undefined ? [] : [`${name} ${old === undefined || old === value ? write(value) : arrow(write(old), write(value))}`];

function pwrChange({ rod, load, pump, pumpSpeed, autoScram, boron, scram }: ChangeOf<'pwr'>, { controls: t, events: { arrow, rodControl } }: Text, before: Partial<ControlsOf<'pwr'>>, rodNow: number | undefined): readonly string[] {
  const written = writtenWith(arrow);
  const onOff = (isOn: boolean): string => (isOn ? t.on : t.off);
  /** 手で、自動の調整を入り切りしたなら、そのことを書く。入った数が、棒の位置と同じなら、切っただけ（9.8） */
  const switched = (): readonly string[] | null => {
    if (rod === undefined || rodNow === undefined || (rod === null) === (before.rod === null)) return null;
    if (rod === null) return [rodControl.on];
    return [rod === rodNow ? rodControl.off(percent(rod, 1)) : rodControl.moved(knobPercent(rod))];
  };
  return [
    ...(switched() ?? written(t.rod, rod, before.rod, (value) => (value === null ? t.rodAuto : knobPercent(value)))),
    ...written(t.load, load, before.load, knobPercent),
    ...written(t.pump, pump, before.pump, onOff),
    ...written(t.pumpSpeed, pumpSpeed, before.pumpSpeed, knobPercent),
    ...written(t.autoScram, autoScram, before.autoScram, onOff),
    ...written(t.boron, boron, before.boron ?? undefined, (value) => `${concentration(value)} ppm`),
    ...(scram ? [t.scram] : []),
  ];
}
/** 圧力の調整を入り切りしたら、そのことを書く。切ったなら、止めた開きも書く。前の開きは、操作の値には無い */
function bwrChange({ rod, flow, valve, autoScram, scram }: ChangeOf<'bwr'>, { controls: t, events: { arrow }, bwr }: Text, before: Partial<ControlsOf<'bwr'>>): readonly string[] {
  const written = writtenWith(arrow);
  const onOff = (isOn: boolean): string => (isOn ? t.on : t.off);
  const { names, regulator } = bwr.controls;
  const isFree = valve === undefined ? undefined : valve === null;
  const wasFree = before.valve === undefined ? undefined : before.valve === null;
  return [
    ...written(names.rod, rod, before.rod, knobPercent),
    ...written(names.flow, flow, before.flow, knobPercent),
    ...(isFree === true || wasFree !== false ? written(regulator, isFree, wasFree, onOff) : []),
    ...written(names.valve, valve ?? undefined, before.valve ?? undefined, knobPercent),
    ...written(names.autoScram, autoScram, before.autoScram, onOff),
    ...(scram ? [t.scram] : []),
  ];
}
/** 変えた操作の値。「制御棒 17%、ポンプ 切」のように書く。`before` があれば、「制御棒 20% → 17%」のように、前の値も書く。手の操作なら、そのときの棒の位置 `rodNow` も渡す */
export function changeText<T extends ReactorType>(type: T, change: ChangeOf<T>, text: Text, before: Partial<ControlsOf<T>> = {}, rodNow?: number): string {
  return (type === 'bwr' ? bwrChange(change as ChangeOf<'bwr'>, text, before as Partial<ControlsOf<'bwr'>>) : pwrChange(change, text, before, rodNow)).join(text.events.joint);
}

/** できごとに値を添えるときに見るもの。操作の値は変える前の、`state` はその記録の状態 */
export interface Around<T extends ReactorType = ReactorType> {
  readonly plant: PlantOf<T>;
  readonly before: ControlsOf<T>;
  readonly state: StateOf<T>;
}
/** できごとの、そのときの値。書くものが無ければ null */
function pwrValue(event: EventOf<'pwr'>, { plant, state }: Around<'pwr'>, { events: { values: t } }: Text): string | null {
  switch (event.kind) {
    case 'rod-arrived':
      return state.controls.rod === null ? null : knobPercent(state.controls.rod);
    case 'relief-open':
      return pressure(state.pressure);
    case 'relief-close':
      return pressure(plant.pressurizer.reliefClose);
    case 'scram':
      if (event.reason === 'power' || event.reason === 'startup-power') return t.fission(percent(state.neutron, 1));
      if (event.reason === 'low-flow') return t.flow(percent(state.flow, 1));
      return event.reason === 'manual' ? null : pressure(state.pressure);
    default:
      return null;
  }
}
/** 棒と弁は、同じ区間でスクラムすると、着いた目標が残っていないので、書かない */
function bwrValue(event: EventOf<'bwr'>, { plant: { vessel }, state }: Around<'bwr'>, { events: { values: t } }: Text): string | null {
  const { controls, scram } = state;
  switch (event.kind) {
    case 'rod-arrived':
      return scram === null ? knobPercent(controls.rod) : null;
    case 'flow-arrived':
      return knobPercent(controls.flow);
    case 'valve-arrived':
      return controls.valve === null ? null : knobPercent(controls.valve);
    case 'relief-open':
    case 'relief-close':
      return pressure(vessel.reliefOpen, 3);
    case 'scram':
      if (event.reason === 'power') return t.fission(percent(state.neutron, 1));
      return event.reason === 'manual' ? null : pressure(state.pressure, 3);
    default:
      return null;
  }
}
const isBwr = (around: Around): around is Around<'bwr'> => around.plant.type === 'bwr';

/** 範囲の端の名前 */
export const endText = (type: ReactorType, reason: RangeEnd, { events, bwr }: Text): string => (type === 'bwr' ? bwr.events.ends[reason as keyof typeof bwr.events.ends] : events.ends[reason as keyof typeof events.ends]);
/** 操作の名前 */
export const controlName = (type: ReactorType, key: string, { controls, bwr }: Text): string => (type === 'bwr' ? { ...bwr.controls.names, scram: controls.scram } : controls)[key as 'rod'];

/** できごと 1 つ。時刻は付けない。`around` があれば、そのときの値を添える */
export function eventText<T extends ReactorType>(type: T, event: EventOf<T>, text: Text, around?: Around<T>): string;
export function eventText(type: ReactorType, event: EventOf<ReactorType>, text: Text, around?: Around): string {
  const { events: t } = text;
  if (event.kind === 'scheduled') {
    // 入れなかった操作に、変わったような書き方をしない
    const before = { ...around?.before, ...Object.fromEntries(event.skipped.map((name) => [name, undefined])) };
    return `${t.scheduled(changeText(type, event.change, text, before))}${event.skipped.length > 0 ? t.skipped(event.skipped.map((name) => controlName(type, name, text)).join(t.joint)) : ''}`;
  }
  const value = around === undefined ? null : isBwr(around) ? bwrValue(event as EventOf<'bwr'>, around, text) : pwrValue(event as EventOf<'pwr'>, around as Around<'pwr'>, text);
  return `${plainText(type, event, text)}${value === null ? '' : t.withValue(value)}`;
}
function plainText(type: ReactorType, event: Exclude<EventOf<ReactorType>, { readonly kind: 'scheduled' }>, text: Text): string {
  const { events: t, bwr } = text;
  switch (event.kind) {
    case 'rod-arrived':
      return t.rodArrived;
    case 'rod-limit':
      return t.rodLimit[event.end];
    case 'boron-arrived':
      return t.boronArrived;
    case 'flow-arrived':
      return bwr.events.flowArrived;
    case 'valve-arrived':
      return bwr.events.valveArrived;
    case 'rods-out':
      return event.isEnough ? t.rodsOut.enough : t.rodsOut.short;
    case 'relief-open':
      return t.reliefOpen;
    case 'relief-close':
      return t.reliefClose;
    case 'critical':
      return t.critical;
    case 'scram':
      return t.scram(t.scrams[event.reason]);
    case 'range-end':
      return t.rangeEnd(endText(type, event.reason, text));
  }
}

/** 止まったわけ。大きなできごとで止まったなら、できごとの一覧に出るので、書かない */
export function stopText(stop: Stop, text: Text, { type, slow }: Pick<Plant, 'type' | 'slow'>): string | null {
  const { stops: t } = text;
  switch (stop.kind) {
    case 'event':
      return null;
    case 'at-end':
      return t.atEnd(endText(type, stop.reason, text));
    case 'cannot-compute':
      return t[stop.reason];
    case 'mark':
      return slow === null ? t.mark : t.slowMark; // 目盛りの間隔が違う（P31）
    default:
      return t[stop.kind];
  }
}
