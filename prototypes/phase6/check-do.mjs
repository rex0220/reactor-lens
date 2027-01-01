// 下書きの手順を、製品の再生で行い、止まった所の解説を書き出す（設計書 10.2、付録 I.2）。引数が無ければ、文の中の名前が画面にあるかを見る。
// 使い方: node --import ../phase1/hooks.mjs check-do.mjs [実験の ID …]
const R='../../src/';
const { createPlayer } = await import(R+'ui/model/player.ts'); const { createTeller } = await import(R+'ui/model/teller.ts');
const { plantOf } = await import(R+'share/experiment.ts'); const { tellStory, TEXTS:T } = await import(R+'text/index.ts');
import { TEXTS as DRAFTS, MORE } from './texts.mjs';
const stringsOf=(v)=>typeof v==='string'?[v]:v&&typeof v==='object'?Object.values(v).flatMap(stringsOf):[];
if (process.argv.length===2) for (const [i,l] of ['ja','en'].entries()) { const has=new Set(stringsOf(T[l]).map((s)=>s.replace(/^[▶⏸■◀] | ▶$/g,''))); const names=[...Object.values(DRAFTS).map((t)=>t[i]),MORE[l]].flatMap((t)=>[...t.matchAll(/\[([^\]]+)\]/g)].map((m)=>m[1])); console.log(l,'名前',new Set(names).size,'画面に無いもの',[...new Set(names)].filter((n)=>!has.has(n))); }
const DO={'rod-out-1':[600,2],'load-drop-1':[600,2],'pump-stop-1':['n',3],'xenon-pit-1':['n',4],'xenon-day-1':[3600,6],'boron-dilute-1':[600,2],'startup-approach-1':['n',4],'startup-critical-1':['n',3],'auto-step-1':[600,2],'auto-night-1':['n',4],'bwr-flow-1':[600,2],'bwr-valve-1':['n',2],'bwr-void-1':['n',2]};
for (const id of process.argv.slice(2)) { const [how,n]=DO[id]; const p=createPlayer(plantOf(id)); p.setAnimated(false); const t=createTeller(p); if(how!=='n') p.setLength(how);
 for (let i=1;i<=n;i++){ how==='n'?p.nextEvent():p.step(); while(p.isBusy) p.advance(1,()=>true); t.advance(0); if(i<n-1&&id!=='xenon-day-1') continue; for (const l of ['ja']) { const s=tellStory(t.story,T[l]); console.log(`${id} ${i}/${n} ${s.headline}\n   ${s.topics.join('\n   ')}\n   ${s.events??''}`); } } }
