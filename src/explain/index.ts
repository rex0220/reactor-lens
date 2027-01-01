// 解説に書く話題と数値（docs/architecture.md 5.9）。文は src/text/ が作る。
export { createDigester, type Digest, type Digester, joinDigests } from './digest';
export { explain } from './explain';
export { type Happened, happenedIn, type Happening, happeningsOf } from './happenings';
export type { BwrPart, Extreme, Leg, Mover, Part, PartOf, Reason } from './leg';
export { findPast, pointOf } from './startup';
export type { Told } from './story';
export type { Addition, BwrPending, BwrPlace, BwrScramReason, BwrTopic, Change, Compared, Destination, Difference, Drive, Heading, HeatTopic, Headline, Multiples, Pending, Place, Point, PowerTopic, Reached, RodCause, RodEnd, RodMoment, RodReactivity, RodRoute, RodTopic, Shift, Side, StartupTopic, Story, Topic, VoidReason, Warmth, XenonPart } from './topics';
export type { VoidCause } from './voids';
