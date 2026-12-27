// 製品の解説を読む（設計書 5.9、付録 C.9）。使い方: node --import ./hooks.mjs check-tell.mjs [実験] [区間の長さ（秒）…] [en]
import { createPlayer } from '../../src/ui/model/player.ts';
import { createTeller } from '../../src/ui/model/teller.ts';
import { TEXTS, tellStory } from '../../src/text/index.ts';
import { plantOf } from './trace.mjs';

const args = process.argv.slice(2);
const text = TEXTS[args.includes('en') ? 'en' : 'ja'];
const [id = 'rod-out-1', ...lengths] = args.filter((x) => x !== 'en');
const player = createPlayer(plantOf(id));
player.setAnimated(false);
const teller = createTeller(player);
const show = () => { teller.advance(0); const { headline, topics, events } = tellStory(teller.story, text); console.log(`■ ${headline}\n${topics.map((x) => `  ・${x}`).join('\n')}${events ? `\n  （${events}）` : ''}`); };
show();
for (const word of lengths.length > 0 ? lengths : ['next', '1', '1', '1', '60', '60', '600', '600', 'next']) {
  if (word === 'next') player.nextEvent();
  else if (word.includes('=')) { const [key, value] = word.split('='); player.control({ [key]: ['pump', 'autoScram', 'scram'].includes(key) ? value === 'true' : Number(value) }); }
  else { player.setLength(Number(word)); player.step(); }
  while (player.isBusy) player.advance(1, () => true);
  show();
}
