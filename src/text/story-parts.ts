import type { ChangeOf, Plant, ReactorType } from '../engine';
import type { BwrPart, BwrTopic, Extreme, Happened, HeatTopic, Leg, Mover, Part, PowerTopic, Story, Topic } from '../explain';
import { changeText, eventText } from './events';
import * as f from './format';
import type { Text } from './index';

// 解説の文のうち、どちらの炉型でも使うもの（docs/architecture.md 5.9・7.9）。

type AnyPart = Part | BwrPart;

/** 熱出力と反応度の動きに書くこと。反応度は、数だけ。`way` は、熱出力の動いた向き */
export interface LegWords {
  readonly way: 'up' | 'down';
  readonly power: readonly [from: string, to: string];
  readonly reactivity: readonly [from: string, to: string];
}

export const megawatts = (watts: number, n = 0): string => f.fixed(watts / 1e6, n);
/** 値が、条件と同じ数字になるなら書かない */
export const unless = (value: string, limit: string): string | null => (value === limit ? null : value);

/** 反応度の内訳の名前 */
export const partName = (part: AnyPart, { reactivity: { parts }, bwr }: Text): string => (part === 'void' ? bwr.reactivity.void : parts[part]);

/** 起きたこと 1 つ。`plant` の時刻で、いつかも書く */
export function happenedText<T extends ReactorType>({ plant }: Story<T>, { what, before, state }: Happened<T>, text: Text, isTimed: boolean): string {
  const told = what.kind === 'control' ? text.history.control(changeText<T>(plant.type, what.change, text, before, state.rod)) : eventText<T>(plant.type, what, text, { plant, before, state });
  return isTimed ? text.story.at(told, f.clock(what.tick / plant.ticksPerSecond, text.time)) : told;
}

/** キセノンの量の書き方。0.01 より小さい動きは、1 桁細かく書く。3 桁では、内訳の差が見えないため */
export const amountsOf = (from: number, to: number): ((value: number) => string) => (value) => f.fixed(value, digitsFor(from, to));
export const digitsFor = (from: number, to: number): 3 | 4 => (Math.abs(to - from) < 0.01 ? 4 : 3);
/** `isBrief` なら、わけになった値の前と後を書かない */
function moverText({ part, change, from, to }: Mover<AnyPart>, text: Text, isBrief: boolean): string {
  const { story: t, gap, bwr } = text;
  const amount = amountsOf(from, to);
  const writers: Record<AnyPart, (value: number) => string> = {
    rods: (value) => f.percent(value, 1),
    doppler: (value) => f.celsius(value, 1),
    moderator: (value) => f.celsius(value, 1),
    xenon: amount,
    boron: (value) => `${f.concentration(value)} ppm`,
    void: (value) => f.percent(value, 2),
  };
  const write = writers[part];
  const main = t.mover(change > 0, partName(part, text), f.reactivity(change));
  return isBrief || write(from) === write(to) ? main : `${main}${gap}${(part === 'void' ? bwr.story.cause : t.causes[part])(write(from), write(to), to > from)}`;
}
export const legWords = ({ startup }: Pick<Plant, 'startup'>, { power, reactivity }: Pick<Leg, 'power' | 'reactivity'>, way: LegWords['way'] = 'up'): LegWords => {
  const { share } = f.writerFor({ startup });
  return { way, power: [share(power[0]), share(power[1])], reactivity: [f.pcm(reactivity[0]), f.pcm(reactivity[1])] };
};
function legText(plant: Pick<Plant, 'startup'>, leg: Leg<AnyPart>, text: Text, isBrief = false): string {
  const { story: t, gap } = text;
  const { reason, move, mover } = leg;
  return [t.legs[reason](legWords(plant, leg, move < 0 ? 'down' : 'up')), ...(mover === null ? [] : [moverText(mover, text, isBrief)])].join(gap);
}
export const extremeText = ({ kind, tick, power }: Extreme, { ticksPerSecond, startup }: Pick<Plant, 'ticksPerSecond' | 'startup'>, { story: { extreme: t }, time }: Text): string => t[kind](f.clock(tick / ticksPerSecond, time), f.writerFor({ startup }).share(power));
/** `written` は、同じ解説の「圧力と泡」か「棒の動き」に、前と後の値を書いた内訳。区間の全体の動きなら、同じ数字を繰り返さない */
function powerText(plant: Plant, { leg, extreme, half }: PowerTopic<ReactorType>, written: 'void' | 'rods' | null, text: Text): string {
  const { story: t, gap } = text;
  const told = legText(plant, leg, text, half === null && written !== null && leg.mover?.part === written);
  if (extreme === null) return told;
  if (half === 'after') return t.after(told);
  return `${extremeText(extreme, plant, text)}${gap}${t.before(told)}`;
}

function heatText(plant: Plant, { power, share, fission, decay }: HeatTopic, { story: { heat: t } }: Text): string {
  const { heat, share: shareText } = f.writerFor(plant);
  const [total, ofRated] = [heat(power), shareText(share)];
  if (decay === null) return fission === null ? t.none(total) : t.fissionOnly(total, ofRated);
  return fission === null ? t.decayOnly(heat(decay), shareText(decay / plant.rated.power)) : t.both(total, ofRated, heat(fission), heat(decay));
}
/** どちらの炉型でも書く話題 */
export function tellShared<T extends ReactorType>(story: Story<T>, topic: Extract<Topic | BwrTopic, { kind: 'changed' | 'auto-scram' | 'standing' | 'planned' | 'guide' | 'heat' | 'power' }>, text: Text): string {
  const { story: t, gap } = text;
  const { plant, headline } = story;
  switch (topic.kind) {
    case 'changed':
      // 操作だけの記録では、時刻は見出しにある
      return `${t.sentence((topic.changes as readonly Happened<T>[]).map((change) => happenedText(story, change, text, headline.kind === 'section')))}${topic.isIdle ? `${gap}${t.idleLoad}` : ''}`;
    case 'auto-scram':
      return topic.isOn ? t.autoScram.on : t.autoScram.off;
    case 'standing':
      return t.standing(f.writerFor(plant).share(topic.power), f.pcm(topic.reactivity));
    case 'planned': {
      const { what, before } = topic.next as Happened<T>;
      const change = ('change' in what ? what.change : {}) as ChangeOf<T>;
      return t.planned(f.clock(what.tick / plant.ticksPerSecond, text.time), changeText<T>(plant.type, change, text, before));
    }
    case 'guide':
      return t.guide(text.controls.step, text.controls.run);
    case 'heat':
      return heatText(plant, topic, text);
    case 'power':
      return powerText(plant, topic, story.topics.some(({ kind }) => kind === 'voids') ? 'void' : story.topics.some(({ kind }) => kind === 'rods-moved') ? 'rods' : null, text);
  }
}
