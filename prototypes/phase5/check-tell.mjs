// 製品の、自動の調整の解説を読む（設計書 9.9）。使い方: node --import ./prototypes/phase1/hooks.mjs prototypes/phase5/check-tell.mjs 実験 [en|both] [doppler=…] [moderator=…] [off] 進め方…
// 進め方: 秒数（1 区間）、秒数x回数、next（次のできごと）、rod=auto・rod=here・rod=0.3・load=0.5・boron=740・pump=false・scram=true。並べて書けば順に行う。+ を前に付けると、出さずに進める
import { plantOf, standardOf } from '../../src/share/experiment.ts';
import { TEXTS, tellStory } from '../../src/text/index.ts';
import { createPlayer } from '../../src/ui/model/player.ts';
import { createTeller } from '../../src/ui/model/teller.ts';

const [id, ...args] = process.argv.slice(2);
const isSetting = (word) => /^(en|both|off|doppler=.*|moderator=.*)$/.test(word);
const settings = Object.fromEntries(args.filter((word) => /^(doppler|moderator)=/.test(word)).map((word) => word.split('=')).map(([key, value]) => [key, Number(value)]));
const plant = plantOf(id, { ...standardOf(plantOf(id)), ...settings, ...(args.includes('off') && { rodAuto: false }) });
const texts = args.includes('both') ? [TEXTS.ja, TEXTS.en] : [args.includes('en') ? TEXTS.en : TEXTS.ja];
const player = createPlayer(plant);
player.setAnimated(false);
const teller = createTeller(player);
const show = () => {
  teller.advance(0);
  for (const text of texts) {
    const { headline, topics, events } = tellStory(teller.story, text);
    console.log(`■ ${headline}\n${topics.map((each) => `  ・${each}`).join('\n')}${events ? `\n  （${events}）` : ''}`);
  }
};
show();
for (const word of args.filter((each) => !isSetting(each))) {
  const [isQuiet, order] = [word.startsWith('+'), word.replace('+', '')];
  const [what, times = '1'] = /^[\d.]+x\d+$/.test(order) ? order.split('x') : [order]; // next の x では分けない
  for (let i = 0; i < Number(times); i += 1) {
    if (what === 'next') player.nextEvent();
    else if (what.includes('=')) {
      const [key, value] = what.split('=');
      const { state } = player.record;
      player.control({ [key]: value === 'auto' ? null : value === 'here' ? state.rod : value === 'true' ? true : value === 'false' ? false : Number(value) });
    } else {
      player.setLength(Number(what));
      player.step();
    }
    while (player.isBusy) player.advance(1, () => true);
    if (!isQuiet) show();
  }
}
