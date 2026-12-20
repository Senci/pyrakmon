import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'vector-v7-pointer-'));
const chrome=spawn('chromium',['--headless','--disable-gpu','--remote-debugging-port=0',`--user-data-dir=${dir}`,'--window-size=1280,800','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let ws;
try {
 let port; for(let i=0;i<80;i++){try{port=(await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await sleep(50);}}
 const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
 let id=0;const pending=new Map();ws.addEventListener('message',e=>{const d=JSON.parse(e.data);if(pending.has(d.id)){const [ok,fail]=pending.get(d.id);pending.delete(d.id);if(d.error)fail(Error(d.error.message));else ok(d.result);}});
 const send=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++id,[resolve,reject]);ws.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 await send('Page.navigate',{url:pathToFileURL(process.argv[2]).href});
 for(let i=0;i<80;i++){if(await ev('!!document.querySelector(".vs-help-window")'))break;await sleep(50);}
 await ev(`document.querySelector('[aria-label="Close Guide"]').click()`);
 const btn=label=>ev(`document.querySelector(${JSON.stringify(`[aria-label="${label}"]`)}).click()`);
 const box=sel=>ev(`document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().toJSON()`);
 const prop=(sel,k)=>ev(`document.querySelector(${JSON.stringify(sel)}).getAttribute(${JSON.stringify(k)})`);
 const mouse=(type,x,y,buttons)=>send('Input.dispatchMouseEvent',{type,x,y,buttons,...(type==='mouseMoved'?{}:{button:'left',clickCount:1})});
 const down=async(x,y)=>{await mouse('mouseMoved',x,y,0);await mouse('mousePressed',x,y,1);};
 const move=async(x,y)=>{await mouse('mouseMoved',x,y,1);await sleep(35);};
 const up=(x,y)=>mouse('mouseReleased',x,y,0);
 const center=r=>[r.x+r.width/2,r.y+r.height/2];
 await btn('Samples');await btn('Laser tag sample');
 const rect='.vs-graphic #outer-profile', bounds='.vs-selection-box';
 const before=await box(bounds); const x=before.left+before.width*.37,y=before.top+1;
 await down(x,y);await move(x+30,y+22);
 assert.match(await prop(rect,'transform'),/translate/,'object position updates before pointer release');
 assert.ok((await box(bounds)).x>before.x+20,'selection box updates while moving');
 await up(x+30,y+22);await btn('Undo');assert.equal(await prop(rect,'transform'),null,'move undoes');
 const [rx,ry]=center(await box('[data-handle="resize"][data-ix="1"][data-iy="1"]'));
 await down(rx,ry);await move(rx+35,ry+25);assert.match(await prop(rect,'transform'),/scale/,'resize updates before release');
 assert.ok((await box(bounds)).width>before.width+20,'resize box grows live');await up(rx+35,ry+25);await btn('Undo');assert.equal(await prop(rect,'transform'),null,'resize undoes');
 const [tx,ty]=center(await box('[data-handle="rotate"]'));await down(tx,ty);await move(tx+60,ty+10);assert.match(await prop(rect,'transform'),/rotate/,'rotation updates before release');await up(tx+60,ty+10);await btn('Undo');
 await btn('Samples');await btn('Rosette sample');await ev(`Array.from(document.querySelectorAll('.vs-layer')).find(n=>n.textContent==='path').click()`);await btn('Node tool (N)');
 const petal='.vs-graphic [data-vs-instance="0"] path:first-child', replica='.vs-graphic [data-vs-instance="1"] path:first-child';
 const original=await prop(petal,'d');assert.equal(original,await prop(replica,'d'));
 const [cx,cy]=center(await box('[data-handle="control"]'));await down(cx,cy);await move(cx-28,cy-15);
 const changed=await prop(petal,'d');assert.notEqual(changed,original,'curve changes before pointer release');assert.equal(await prop(replica,'d'),changed,'linked petals update during drag');
 await up(cx-28,cy-15);assert.equal(await prop(replica,'d'),changed,'edit commits');await btn('Undo');assert.equal(await prop(replica,'d'),original,'curve undoes');
 console.log('PASS: pointer moves, resizes, rotates and edits Bézier controls before release; linked previews and undo work');
} finally {ws?.close();chrome.kill();await new Promise(r=>chrome.once('exit',r));await rm(dir,{recursive:true,force:true});}
