// 製品の画面（v1.4.0 のビルド）の、始めの解説に下書きを差し込み、窓ごとの行の数と、送らずに入るかを測る（設計書 10.4、付録 I.1）。
// 使い方: npx vite build && npx vite preview --port 4417 を動かしてから、node check-fit.mjs ja|en [写真を撮る実験]。BACK=1 を付けると、始めまで戻したときの頭の言葉で測る
import { launch } from '../phase1/chrome.mjs';
import { TEXTS, HEAD, AFTER, MORE, BUTTON } from './texts.mjs';
const SIZES=[[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const head=(process.env.BACK?AFTER:HEAD)[process.argv[2]].replace(/\[([^\]]+)\]/g,'<strong class="font-semibold text-accent">$1</strong>'); const lang=process.argv[2], at=lang==='ja'?0:1; const page=await launch(); await page.size(1280,800); await page.open('http://localhost:4417/');
await page.run(`document.querySelector('button[lang=${lang}]').click()`);
const worst=new Map(); const bad=[];
for (const [id,t] of Object.entries(TEXTS)) {
 const usesMore=/\[(1 区間|制御棒|負荷|ポンプ|流量|Section|Rods|Load|Pump|Flow)\]/.test(t[at]);
 const html=(s)=>s.replace(/\[([^\]]+)\]/g,'<strong class="font-semibold text-accent">$1</strong>');
 await page.run(`(async()=>{const s=document.querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'${id}');s.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(o=>setTimeout(o,250));
  document.querySelector('#g')?.remove();document.querySelector('#gb')?.remove();
  const st=document.querySelector('.story'), pane=st.querySelector('.scroll-pane'), box=pane.firstElementChild, h=st.querySelector('h2');
  const p=document.createElement('p');p.id='g';p.className='mb-1';p.innerHTML=${JSON.stringify(`<b>${head}</b>`)}+${JSON.stringify(html(t[at]))}+${JSON.stringify(usesMore?`<span id="m"> ${html(MORE[lang])}</span>`:'')};box.prepend(p);const plan=[...box.querySelectorAll('p')].find(e=>/予定の操作が入ります|scheduled operation comes/.test(e.textContent));if(plan){plan.id='plan';p.after(plan);}
  const b=document.createElement('button');b.id='gb';b.textContent=${JSON.stringify(BUTTON[lang])};b.style.cssText='float:right;font-size:12px;line-height:16px;border:1px solid;border-radius:4px;padding:0 6px';h.append(b);})()`);
 for (const [w,h] of SIZES) { await page.size(w,h); const r=await page.run(`(async()=>{const m=document.querySelector('#m');if(m)m.style.display=innerWidth<768?'':'none';await new Promise(o=>requestAnimationFrame(()=>requestAnimationFrame(o)));const q=(s)=>document.querySelector(s).getBoundingClientRect();const g=q('#g'),pane=q('.story .scroll-pane'),st=q('.story'),f=q('.figure'),hh=q('.story h2'),b=q('#gb');const pl=document.querySelector('#plan')?.getBoundingClientRect();return {plan:pl?pane.bottom-pl.bottom:null,lines:Math.round(g.height/18.85),left:pane.bottom-g.bottom,pane:pane.height,head:hh.height,btn:b.bottom-hh.top,both:Math.max(st.bottom,f.bottom)-Math.min(st.top,f.top),fig:f.height};})()`);
  const promised=w>=1200?h>=600:w>=768&&h>=680; const key=`${w}x${h}`; const o=worst.get(key)??{lines:0,left:1e9,both:0,fig:1e9,head:0}; o.lines=Math.max(o.lines,r.lines); o.left=Math.min(o.left,Math.round(r.left)); o.both=Math.max(o.both,Math.round(r.both)); o.fig=Math.min(o.fig,Math.round(r.fig)); o.head=Math.max(o.head,Math.round(r.head)); o.pane=Math.round(r.pane); worst.set(key,o);
  if(promised&&r.plan!==null&&r.plan<0) (o.hidden??=[]).push(id.replace(/-1$/,'')+' '+r.plan.toFixed(0)); if (promised&&r.left<0) bad.push(`${id} ${key} ${r.lines} 行 ${r.left.toFixed(1)}`); 
  if (!promised&&w<768&&(w>=480||h>=544)&&r.both>h) bad.push(`${id} ${key} 解説と図 ${Math.round(r.both)}`); }
 if (process.argv[3]===id) { for (const [w,h] of [[768,680],[1200,600],[390,844]]) { await page.size(w,h); await page.run(`(()=>{const m=document.querySelector('#m');if(m)m.style.display=innerWidth<768?'':'none'})()`); await new Promise(o=>setTimeout(o,400)); await page.shot(`fit-${lang}-${id}-${w}.png`);} }
}
console.log(lang,'だめ',bad.length,bad.slice(0,30)); for (const [k,o] of worst) console.log(k,JSON.stringify(o)); await page.close();
