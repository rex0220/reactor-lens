import type { ControlChange, RangeEnd, Readings, ScramReason } from '../engine';
import type { Destination, Drive, Extreme, Happened, Headline, Leg, Mover, Pending, Story, Topic } from '../explain';
import { changeText, eventText } from './events';
import * as f from './format';
import type { Text } from './index';

// 解説の話題と数値（src/explain/）を、文にする（docs/architecture.md 5.9）。言い回しは、言語ごとの辞書が持つ。

export interface ToldStory {
  readonly headline: string;
  /** 段落 */
  readonly topics: readonly string[];
  /** 話題に書いていないできごと。無ければ null */
  readonly events: string | null;
}

/** 熱出力と反応度の動きに書くこと。反応度は、数だけ。`way` は、熱出力の動いた向き */
export interface LegWords {
  readonly way: 'up' | 'down';
  readonly power: readonly [from: string, to: string];
  readonly reactivity: readonly [from: string, to: string];
}
/** 逃がし弁に書くこと。`open` と `close` は、開く圧力と閉じる圧力 */
export interface ReliefWords {
  readonly opened: number;
  readonly closed: number;
  readonly isOpen: boolean;
  readonly open: string;
  readonly close: string;
}
/** 熱の行き先に書くこと。量は MW */
export interface DestinationWords {
  readonly place: Destination['place'];
  readonly heat: string;
}

const megawatts = (watts: number, n = 0): string => f.fixed(watts / 1e6, n);
/** 値が、条件と同じ数字になるなら書かない */
const unless = (value: string, limit: string): string | null => (value === limit ? null : value);

function endText({ plant }: Story, reason: RangeEnd, readings: Readings, { story: { ends: t } }: Text): string {
  const { water, steam } = plant.pressurizer;
  const values: Record<RangeEnd, string> = {
    prompt: `${f.fixed(plant.kinetics.delayedFraction * 1e5, 0)} pcm`,
    boiling: f.celsius(readings.boilingPoint, 1),
    fuel: f.celsius(plant.fuelLimit, 0),
    pressure: f.pressure(readings.pressure),
    full: f.cubicMetres(water + steam - readings.pressurizerWater),
    empty: f.cubicMetres(readings.pressurizerWater),
  };
  return t[reason](values[reason]);
}

function scramText({ plant: { trips } }: Story, { reason, isScheduled, value, dropped }: Extract<Topic, { kind: 'scram' }>, { story: { scram: t }, gap }: Text): string {
  const share = (x: number): string => f.percent(x, 1);
  const conditions: Record<Exclude<ScramReason, 'manual'>, readonly [limit: number, write: (value: number) => string]> = {
    power: [trips.power, share],
    'high-pressure': [trips.highPressure, f.pressure],
    'low-pressure': [trips.lowPressure, f.pressure],
    'low-flow': [trips.flow, share],
  };
  const cause = (): string => {
    if (reason === 'manual') return isScheduled ? t.scheduled : t.manual;
    const [limit, write] = conditions[reason];
    return t.trips[reason](write(limit), value === null ? null : unless(write(value), write(limit)));
  };
  const written = share(dropped);
  return `${cause()}${gap}${written === share(0) ? t.falling : written === share(1) ? t.fallen : t.partly(written)}`;
}

/** 起きたこと 1 つ。`plant` の時刻で、いつかも書く */
function happenedText({ plant }: Story, { what, before, state }: Happened, text: Text, isTimed: boolean): string {
  const told = what.kind === 'control' ? text.history.control(changeText(what.change, text, before)) : eventText(what, text, { plant, before, state });
  return isTimed ? text.story.at(told, f.clock(what.tick / plant.ticksPerSecond, text.time)) : told;
}

function moverText({ part, change, from, to }: Mover, text: Text): string {
  const { story: t, reactivity, gap } = text;
  const write = (value: number): string => (part === 'rods' ? f.percent(value, 1) : f.celsius(value, 1));
  const main = t.mover(change > 0, reactivity.parts[part], f.reactivity(change));
  return write(from) === write(to) ? main : `${main}${gap}${t.causes[part](write(from), write(to), to > from)}`;
}
function legText({ reason, move, power, reactivity, mover }: Leg, text: Text): string {
  const { story: t, gap } = text;
  const words: LegWords = { way: move < 0 ? 'down' : 'up', power: [f.percent(power[0], 1), f.percent(power[1], 1)], reactivity: [f.pcm(reactivity[0]), f.pcm(reactivity[1])] };
  return [t.legs[reason](words), ...(mover === null ? [] : [moverText(mover, text)])].join(gap);
}
function powerText({ plant }: Story, leg: Leg, extreme: Extreme | null, half: 'before' | 'after' | null, text: Text): string {
  const { story: t, gap } = text;
  const told = legText(leg, text);
  if (extreme === null) return told;
  if (half === 'after') return t.after(told);
  return `${t.extreme[extreme.kind](f.clock(extreme.tick / plant.ticksPerSecond, text.time), f.percent(extreme.power, 1))}${gap}${t.before(told)}`;
}

function heatText({ plant }: Story, { power, share, fission, decay }: Extract<Topic, { kind: 'heat' }>, { story: { heat: t } }: Text): string {
  const [total, ofRated] = [megawatts(power), f.percent(share, 1)];
  if (decay === null) return fission === null ? t.none(total) : t.fissionOnly(total, ofRated);
  return fission === null ? t.decayOnly(megawatts(decay), f.percent(decay / plant.rated.power, 1)) : t.both(total, ofRated, megawatts(fission), megawatts(decay));
}
function coolingText(drive: Drive, flow: number, destinations: readonly Destination[], isFaint: boolean, { story: { cooling: t }, gap }: Text): string {
  const words = (isPart: (heat: number) => boolean): readonly DestinationWords[] =>
    destinations.filter(({ heat }) => isPart(heat)).map(({ place, heat }) => ({ place, heat: `${megawatts(Math.abs(heat), isFaint ? 1 : 0)} MW` }));
  const [going, coming] = [words((heat) => heat > 0), words((heat) => heat < 0)];
  return [
    t.drives[drive](f.percent(flow, 1)),
    ...(going.length > 0 ? [t.going(going)] : []),
    ...(coming.length > 0 ? [t.coming(coming)] : []),
    ...(going.length + coming.length === 0 ? [t.none] : []),
  ].join(gap);
}

function calmText({ power, turbine, dump, electric, reactivity }: Readings, share: number, { story: { calm: t }, gap }: Text): string {
  const written = megawatts(dump);
  return [
    t.main(f.percent(share, 1), f.pcm(reactivity.total)),
    written === '0' ? t.balance(megawatts(power), megawatts(turbine)) : t.balanceWithDump(megawatts(power), megawatts(turbine), written),
    t.split(megawatts(electric), megawatts(turbine - electric + dump)),
  ].join(gap);
}
function sinceText({ differences, power, reactivity, lesson }: Extract<Topic, { kind: 'since' }>, { story: { since: t }, reactivity: { parts }, gap }: Text): string {
  const written = (['rods', 'doppler', 'moderator'] as const).map((part) => [parts[part], f.pcm(reactivity[part])] as const);
  return [
    ...(lesson === null ? [] : [t.lessons[lesson](f.percent(power, 1))]),
    t.main(differences.map(({ key, from, to }) => [key, ...([from, to].map((value) => (key === 'power' ? f.percent(value, 1) : f.celsius(value, 1))) as [string, string])] as const)),
    ...(written.every(([, value]) => value === f.pcm(0)) ? [] : [t.parts(written)]),
  ].join(gap);
}

function tellTopic(story: Story, topic: Topic, text: Text): string {
  const { story: t, gap } = text;
  const { plant, headline } = story;
  switch (topic.kind) {
    case 'end':
      return endText(story, topic.reason, topic.readings, text);
    case 'scram':
      return scramText(story, topic, text);
    case 'relief':
      return t.relief({ ...topic, open: f.pressure(plant.pressurizer.reliefOpen), close: f.pressure(plant.pressurizer.reliefClose) });
    case 'changed':
      // 操作だけの記録では、時刻は見出しにある
      return `${t.sentence(topic.changes.map((change) => happenedText(story, change, text, headline.kind === 'section')))}${topic.isIdle ? `${gap}${t.idleLoad}` : ''}`;
    case 'pending':
      return t.pending(topic.what.map((what: Pending) => t.pendings[what]));
    case 'auto-scram':
      return topic.isOn ? t.autoScram.on : t.autoScram.off;
    case 'heat':
      return heatText(story, topic, text);
    case 'cooling':
      return coolingText(topic.drive, topic.flow, topic.destinations, topic.isFaint, text);
    case 'power':
      return powerText(story, topic.leg, topic.extreme, topic.half, text);
    case 'calm':
      return calmText(topic.readings, topic.share, text);
    case 'since':
      return sinceText(topic, text);
    case 'unsettled':
      return t.unsettled[topic.rate > 0 ? 'filling' : 'emptying'](t.places[topic.place], f.fixed(Math.abs(topic.rate) / 1e6, 1));
    case 'standing':
      return t.standing(f.percent(topic.power, 1), f.pcm(topic.reactivity));
    case 'planned': {
      const { what, before } = topic.next;
      const change: ControlChange = 'change' in what ? what.change : {};
      return t.planned(f.clock(what.tick / plant.ticksPerSecond, text.time), changeText(change, text, before));
    }
    case 'guide':
      return t.guide(text.controls.step, text.controls.run);
  }
}

function tellHeadline(headline: Headline, { plant: { ticksPerSecond } }: Story, text: Text): string {
  const { story: t } = text;
  const time = (tick: number): string => f.clock(tick / ticksPerSecond, text.time);
  if (headline.kind !== 'section') return t.headlines[headline.kind](time(headline.tick));
  const range = t.range(time(headline.from), time(headline.to));
  return headline.major === null ? range : t.major(eventText(headline.major, text), range);
}

export function tellStory(story: Story, text: Text): ToldStory {
  const { topics, others, omitted } = story;
  return {
    headline: tellHeadline(story.headline, story, text),
    topics: topics.map((topic) => tellTopic(story, topic, text)),
    events: others.length === 0 ? null : text.story.events(others.map((one) => happenedText(story, one, text, true)), omitted === 0 ? null : f.fixed(omitted, 0)),
  };
}
