import type { BwrPlace, BwrTopic, Story as AnyStory, VoidReason } from '../explain';
import * as f from './format';
import type { Text } from './index';
import { extremeText, legWords, megawatts, partName, tellShared, unless } from './story-parts';

// 沸騰水型の解説の話題を、文にする（docs/architecture.md 7.9）。圧力は、わずかな動きが見えるように、3 桁で書く。

type Story = AnyStory<'bwr'>;
type TopicOf<K extends BwrTopic['kind']> = Extract<BwrTopic, { kind: K }>;

/** 逃がし弁に書くこと。`open` は、開き始める圧力。閉じきる圧力も同じ */
export interface BwrReliefWords {
  readonly opened: number;
  readonly closed: number;
  readonly isOpen: boolean;
  readonly open: string;
}
/** 圧力の動きに書くこと。`isExplained` は、蒸気の出入りで説明できるか */
export interface PressureWords {
  readonly isUp: boolean;
  readonly from: string;
  readonly to: string;
  readonly isExplained: boolean;
  readonly isRelieving: boolean;
}
/** 泡の割合を動かしたわけに書くこと。`change` は、泡の割合のポイント。`flow` は、再循環の流量の、前と後 */
export interface ReasonWords extends Pick<VoidReason, 'cause' | 'way'> {
  readonly isRaising: boolean;
  readonly change: string;
  readonly flow: readonly [from: string, to: string];
}
/** 熱の行き先に書くこと。量は MW */
export interface BwrDestinationWords {
  readonly place: BwrPlace;
  readonly heat: string;
}

const pressure = (pascals: number): string => f.pressure(pascals, 3);
const share = (value: number): string => f.percent(value, 1);

function endText({ plant }: Story, { reason, pressure: value }: TopicOf<'end'>, { story: { ends }, bwr: { story: t } }: Text): string {
  if (reason === 'prompt') return ends.prompt(`${f.fixed(plant.kinetics.delayedFraction * 1e5, 0)} pcm`);
  if (reason === 'fuel') return ends.fuel(f.celsius(plant.fuelLimit, 0));
  return t.ends[reason](pressure(value));
}
function scramText({ plant: { trips } }: Story, { reason, isScheduled, value, rod, stage }: TopicOf<'scram'>, { story: { scram }, bwr: { story: t }, gap }: Text): string {
  const cause = (): string => {
    if (reason === 'manual') return isScheduled ? scram.scheduled : scram.manual;
    const [limit, write, tell] = reason === 'power' ? [trips.power, share, scram.trips.power] : [trips.highPressure, pressure, t.highPressure];
    return tell(write(limit), value === null ? null : unless(write(value), write(limit)));
  };
  return `${cause()}${gap}${stage === 'entered' ? t.rods.entered : t.rods[stage](share(rod))}`;
}

function voidsText({ pressure: moved, bubbles }: TopicOf<'voids'>, { bwr: { story: t }, gap }: Text): string {
  const lines: string[] = [];
  if (moved !== null) {
    const { from, to, isGaining, isRelieving } = moved;
    lines.push(t.pressure({ isUp: to > from, from: pressure(from), to: pressure(to), isExplained: isGaining !== null, isRelieving }));
  }
  if (bubbles !== null) {
    const { from, to, flow, reasons, reactivity } = bubbles;
    const isUp = to > from;
    lines.push(t.bubbles(isUp, f.percent(from, 2), f.percent(to, 2)));
    reasons.forEach(({ cause, change, way }, i) => {
      const words: ReasonWords = { cause, way, isRaising: change > 0, change: f.signed(change * 100, 2), flow: [share(flow[0]), share(flow[1])] };
      lines.push(i === 0 ? t.reasons.main(words) : change > 0 === isUp ? t.reasons.also(words) : t.reasons.against(words));
    });
    if (reactivity === 'none') lines.push(t.noEffect);
    else if (reactivity !== null) lines.push(t.effect(isUp, reactivity > 0, f.fixed(Math.abs(reactivity) * 1e5, 1)));
  }
  return lines.join(gap);
}

function steamText({ route, valve, destinations, isFaint }: TopicOf<'steam'>, { story: { cooling }, bwr: { story: t }, gap }: Text): string {
  const words = (isPart: (heat: number) => boolean): readonly BwrDestinationWords[] =>
    destinations.filter(({ heat }) => isPart(heat)).map(({ place, heat }) => ({ place, heat: `${megawatts(Math.abs(heat), isFaint ? 1 : 0)} MW` }));
  const [going, coming] = [words((heat) => heat > 0), words((heat) => heat < 0)];
  return [
    t.routes[route](share(valve)),
    ...(going.length > 0 ? [t.going(going)] : []),
    ...(coming.length > 0 ? [t.coming(coming)] : []),
    ...(going.length + coming.length === 0 ? [cooling.none] : []),
  ].join(gap);
}

function calmText({ readings: { power, turbine, relief, electric, reactivity }, share: ofRated }: TopicOf<'calm'>, { story: { calm }, bwr: { story: t }, gap }: Text): string {
  const { heat } = f.writerFor({ startup: null });
  const isClosed = heat(relief) === heat(0);
  return [
    calm.main(share(ofRated), f.pcm(reactivity.total)),
    isClosed ? calm.balance(heat(power), heat(turbine)) : t.balanceWithRelief(heat(power), heat(turbine), heat(relief)),
    (isClosed ? calm : t).split(heat(electric), heat(turbine - electric)),
  ].join(gap);
}
function sinceText({ differences, reactivity, lesson }: TopicOf<'since'>, text: Text): string {
  const { story: { since }, bwr: { story: t }, gap } = text;
  const written = (['rods', 'doppler', 'void'] as const).map((part) => [partName(part, text), f.pcm(reactivity[part])] as const);
  return [
    ...(lesson === null ? [] : [lesson === 'flow' ? t.lessons.flow(reactivity.void > 0) : t.lessons.rods]),
    since.main(differences.map(({ key, from, to }) => [key, ...([from, to].map((value) => (key === 'fuel' ? f.celsius(value, 1) : share(value))) as [string, string])] as const)),
    ...(written.every(([, value]) => value === f.pcm(0)) ? [] : [since.parts(written)]),
  ].join(gap);
}

/** 沸騰水型の話題 */
export function tellBwr(story: Story, topic: BwrTopic, text: Text): string {
  const { story: common, bwr, gap } = text;
  const { story: t } = bwr;
  switch (topic.kind) {
    case 'end':
      return endText(story, topic, text);
    case 'scram':
      return scramText(story, topic, text);
    case 'relief':
      return t.relief({ ...topic, open: pressure(story.plant.vessel.reliefOpen) });
    case 'pending':
      return common.pending(topic.what.map((what) => t.pendings[what]));
    case 'held':
      return t.held(f.knobPercent(topic.valve));
    case 'voids':
      return voidsText(topic, text);
    case 'bend':
      return [extremeText(topic.extreme, story.plant, text), common.legs.facts(legWords(story.plant, topic))].join(gap);
    case 'steam':
      return steamText(topic, text);
    case 'calm':
      return calmText(topic, text);
    case 'since':
      return sinceText(topic, text);
    case 'unsettled':
      return common.unsettled[topic.rate > 0 ? 'filling' : 'emptying'](t.places[topic.place], f.fixed(Math.abs(topic.rate) / 1e6, 1));
    case 'positive':
      return `${bwr.positive}${gap}${t.mechanism}`;
    default:
      return tellShared<'bwr'>(story, topic, text);
  }
}
