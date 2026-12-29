// 解説に書く話題と数値（docs/architecture.md 5.9）。文は src/text/ が作る。
export { createDigester, type Digest, type Digester, joinDigests } from './digest';
export { explain } from './explain';
export { type Happened, happenedIn, type Happening, happeningsOf } from './happenings';
export type { BwrPart, Extreme, Leg, Mover, Part, PartOf, Reason } from './leg';
export type { Told } from './story';
export type { BwrPending, BwrPlace, BwrScramReason, BwrTopic, Compared, Destination, Difference, Drive, HeatTopic, Headline, Pending, Place, PowerTopic, Story, Topic, VoidReason, XenonPart } from './topics';
export type { VoidCause } from './voids';
