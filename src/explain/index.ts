// 解説に書く話題と数値（docs/architecture.md 5.9）。文は src/text/ が作る。
export { createDigester, type Digest, type Digester, joinDigests } from './digest';
export { explain } from './explain';
export { type Happened, happenedIn, type Happening, happeningsOf } from './happenings';
export type { Extreme, Leg, Mover, Part, Reason } from './leg';
export type { Told } from './story';
export type { BwrTopic, Compared, Destination, Difference, Drive, Headline, Pending, Place, Story, Topic, XenonPart } from './topics';
