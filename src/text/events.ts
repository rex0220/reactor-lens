import type { Change, PlantEvent, Stop } from '../engine';
import { knobPercent } from './format';
import type { Text } from './index';

// できごとと、止まったわけの文（docs/architecture.md 3.5・3.6）。

/** 変えた操作の値。「制御棒 17%、ポンプ 切」のように書く */
function changeText({ rod, load, pump, pumpSpeed, autoScram, scram }: Change, { controls: t, events: { joint } }: Text): string {
  const written = (name: string, value: string | undefined): string[] => (value === undefined ? [] : [`${name} ${value}`]);
  const knob = (share: number | undefined): string | undefined => (share === undefined ? undefined : knobPercent(share));
  const onOff = (isOn: boolean | undefined): string | undefined => (isOn === undefined ? undefined : isOn ? t.on : t.off);
  return [...written(t.rod, knob(rod)), ...written(t.load, knob(load)), ...written(t.pump, onOff(pump)), ...written(t.pumpSpeed, knob(pumpSpeed)), ...written(t.autoScram, onOff(autoScram)), ...(scram ? [t.scram] : [])].join(joint);
}

/** できごと 1 つ。時刻は付けない */
export function eventText(event: PlantEvent, text: Text): string {
  const { events: t, controls } = text;
  switch (event.kind) {
    case 'scheduled':
      return `${t.scheduled(changeText(event.change, text))}${event.skipped.length > 0 ? t.skipped(event.skipped.map((name) => controls[name]).join(t.joint)) : ''}`;
    case 'rod-arrived':
      return t.rodArrived;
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
export function stopText(stop: Stop, { stops: t, events }: Text): string | null {
  switch (stop.kind) {
    case 'event':
      return null;
    case 'at-end':
      return t.atEnd(events.ends[stop.reason]);
    case 'cannot-compute':
      return t[stop.reason];
    default:
      return t[stop.kind];
  }
}
