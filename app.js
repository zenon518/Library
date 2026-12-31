import {CHUNK,random,importKey,wrap,unwrap,seal,open,utf8,decode,b64,unb64,delayFor,context} from './crypto.js';
import {openDB,get,all,put,remove,cleanup} from './db.js';
const $=id=>document.getElementById(id);
$('app-version').textContent='v1.1';
const gate=$('gate'),vault=$('vault'),viewer=$('viewer'),picker=$('picker'),grid=$('grid');
const fmt=n=>!Number.isFinite(n)?'不明':n<1024? n+' B':n<1048576?(n/1024).toFixed(1)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB';
const time=n=>!Number.isFinite(n)?'—':Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
let db,config,master=null,epoch=0,serial=0,items=[],selected=new Set(),selectMode=false,working=false,authBusy=false,ready=false,playing=false,last=Date.now(),current=-1,video=null,viewURL=null,thumbURLs=[],previewCleanup=null,pickerOpen=false,pendingFiles=null,confirmIds=[],zoom=1,px=0,py=0;
const active=token=>master&&token===epoch&&!document.hidden;
function check(token){if(!active(token))throw Error('LOCKED')}
const message=s=>{$('status').textContent=s};
const safeError=e=>e?.name==='QuotaExceededError'?'保存容量が不足しています。':e?.message==='LOCKED'?'ロックされました。':'処理できませんでした。形式・容量を確認してください。';
const show=(el,yes)=>el.hidden=!yes;
function busy(on){working=on;for(const id of ['import-btn','select-btn','settings-btn','bulk-delete','viewer-delete'])$(id).disabled=on}
function stripMedia(){
 serial++;playing=false;current=-1;
 if(video){video.pause();video.removeAttribute('src');video.load();video=null}
 if(viewURL){URL.revokeObjectURL(viewURL);viewURL=null}
 $('media-stage').replaceChildren();$('viewer-name').textContent='';$('viewer-index').textContent='';$('viewer-status').textContent='';show($('video-tools'),false);viewer.classList.remove('expanded');$('expand').textContent='全画面';
 show(viewer,false);
}
function closeDialogs(){
 for(const d of document.querySelectorAll('dialog'))if(d.open)d.close();
 $('change-form').reset();$('detail-content').replaceChildren();$('confirm-text').textContent='';$('settings-status').textContent='';confirmIds=[];
}
// Hide the entire document before cleanup; OS snapshots can precede any web event.
function concealScreen(){
 if(document.documentElement.classList.contains('privacy-shield'))return;
 document.documentElement.classList.add('privacy-shield');
 // Force style/layout resolution before potentially expensive media and DOM cleanup.
 void document.documentElement.offsetHeight;
}
function revealScreen(){
 if(!document.hidden)document.documentElement.classList.remove('privacy-shield');
}
function lock(reason='ロックしました。',keepShield=false){
 concealScreen();
 epoch++;master=null;playing=false;items=[];pointers.clear();origin=null;pinch=null;selected.clear();selectMode=false;pendingFiles=null;last=Date.now();
 if(previewCleanup)previewCleanup();
 stripMedia();closeDialogs();for(const u of thumbURLs)URL.revokeObjectURL(u);thumbURLs=[];grid.replaceChildren();
 $('auth-form').reset();$('count').textContent='';$('selected-count').textContent='';$('usage').textContent='';$('quota').textContent='';$('persist').textContent='';$('offline').textContent='';message('');show($('selection-tools'),false);show(vault,false);show(gate,true);
 if(!pickerOpen)picker.value='';
 renderGate(reason);
 if(!keepShield)revealScreen();
}
function renderGate(note){
 if(!ready)return;
 const initialized=!!config;
 $('gate-caption').textContent=initialized?'専用パスワードで開く':'専用パスワードを設定';
 show($('auth-form'),true);show($('confirm-row'),!initialized);$('confirm-password').required=!initialized;
 $('gate-help').textContent=initialized?'パスワードを忘れると復元できません。':'8文字以上。長く推測しにくいパスワードを推奨します。復元機能はありません。';
 $('auth-submit').textContent=initialized?'ロック解除':'設定する';
 const wait=Math.max(0,(config?.until||0)-Date.now());
 $('auth-submit').disabled=authBusy||working||wait>0||document.hidden;
 $('password').disabled=wait>0;
 if(wait>0)$('gate-message').textContent='入力制限中：あと '+Math.ceil(wait/1000)+' 秒';
 else if(note!==undefined)$('gate-message').textContent=note;
 else if($('gate-message').textContent.startsWith('入力制限中'))$('gate-message').textContent='';
}
async function failed(){
 const fails=(config.fails||0)+1;const next={...config,fails,until:Date.now()+delayFor(fails)};await put(db,'config',next,'auth');config=next;
}
async function start(){
 if(!isSecureContext||!crypto.subtle||!navigator.serviceWorker||!navigator.locks){$('gate-caption').textContent='この環境では安全に起動できません。';$('gate-message').textContent='最新版のiPad SafariでHTTPSから開いてください。';return}
 try{
 await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
 await navigator.serviceWorker.ready;
 navigator.locks.request('LibraryVault-exclusive-v1',{ifAvailable:true},async lk=>{
 if(!lk){$('gate-caption').textContent='別のLibrary画面が開いています。';$('gate-message').textContent='他の画面を閉じてから再起動してください。';return}
 try{db=await openDB();config=await get(db,'config','auth');await cleanup(db);ready=true;renderGate('');}catch{$('gate-caption').textContent='保存領域を開けません。';return}
 await new Promise(()=>{});
 }).catch(()=>{$('gate-caption').textContent='起動できません。'});
 }catch{$('gate-caption').textContent='オフライン準備ができませんでした。';$('gate-message').textContent='HTTPSで開き直してください。'}
}
$('auth-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!ready||authBusy||working||document.hidden||(config?.until||0)>Date.now())return;
 const token=epoch;let pass=$('password').value,second=$('confirm-password').value,raw=null; $('auth-form').reset();
 if(pass.length<8){renderGate('8文字以上で入力してください。');return}
 if(!config&&pass!==second){renderGate('確認用パスワードが一致しません。');return}
 authBusy=true;renderGate('確認中…');
 try{
 if(!config){raw=random(32);const next={...await wrap(raw,pass),fails:0,until:0};if(token!==epoch||document.hidden)return;await put(db,'config',next,'auth');config=next}
 else{
  try{raw=await unwrap(config,pass)}catch{await failed();renderGate('パスワードが違います。');return}
  const next={...config,fails:0,until:0};await put(db,'config',next,'auth');config=next;
 }
 if(token!==epoch||document.hidden)return;
 const key=await importKey(raw);if(token!==epoch||document.hidden)return;master=key;last=Date.now();
 show(gate,false);show(vault,true);show($('empty'),false);
 try{navigator.storage.persist?.().catch(()=>{})}catch{}
 await refresh(token);
 if(active(token)&&pendingFiles){const files=pendingFiles;pendingFiles=null;await importFiles(files)}
 }catch(e){lock('起動または認証処理に失敗しました。')}finally{if(raw)raw.fill(0);pass=second='';authBusy=false;renderGate()}
});
function clearThumbs(){for(const u of thumbURLs)URL.revokeObjectURL(u);thumbURLs=[];grid.replaceChildren()}
async function refresh(token=epoch){
 check(token);const records=await all(db,'items'),list=[];
 for(const rec of records){check(token);try{const meta=JSON.parse(decode(await open(master,rec.meta,context(rec.id,'meta'))));check(token);list.push({id:rec.id,...meta})}catch(e){if(e.message==='LOCKED')throw e;message('読み込めない保管データがあります。')}}
 check(token);items=list.sort((a,b)=>b.added-a.added||b.id.localeCompare(a.id));renderGrid();
}
function renderGrid(){
 clearThumbs();$('count').textContent=items.length+' 件';show($('empty'),items.length===0);show($('selection-tools'),selectMode);$('select-btn').textContent=selectMode?'完了':'選択';$('selected-count').textContent=selected.size+' 件選択';$('bulk-delete').disabled=!selected.size||working;
 for(const item of items){
 const btn=document.createElement('button');btn.className='tile'+(selected.has(item.id)?' selected':'');btn.setAttribute('aria-label',item.name);
 const thumb=document.createElement('div');thumb.className='thumb';
 if(item.thumb){const img=document.createElement('img');img.alt='';img.draggable=false;img.loading='lazy';const url=URL.createObjectURL(new Blob([unb64(item.thumb)],{type:'image/jpeg'}));thumbURLs.push(url);img.src=url;thumb.append(img)}
 else thumb.textContent=item.kind==='video'?'動画':'画像';
 if(item.kind==='video'){const t=document.createElement('span');t.className='duration';t.textContent='▶ '+time(item.duration);thumb.append(t)}
 if(selectMode){const c=document.createElement('span');c.className='check';c.textContent=selected.has(item.id)?'✓':'';thumb.append(c)}
 const name=document.createElement('span');name.className='filename';name.textContent=item.name;btn.append(thumb,name);grid.append(btn);
 btn.onclick=()=>{if(!master)return;if(selectMode){selected.has(item.id)?selected.delete(item.id):selected.add(item.id);renderGrid()}else openViewer(items.indexOf(item))};
 }
}
const extTypes={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',heic:'image/heic',heif:'image/heif',webp:'image/webp',gif:'image/gif',avif:'image/avif',bmp:'image/bmp',tif:'image/tiff',tiff:'image/tiff',mp4:'video/mp4',mov:'video/quicktime',m4v:'video/x-m4v',webm:'video/webm',mkv:'video/x-matroska'};
function typeOf(file){const ext=file.name.split('.').pop().toLowerCase(),type=extTypes[ext];if(!type||!file.size)return null;return type}
function preview(file,type,token){
 return new Promise((resolve,reject)=>{
 const isVideo=type.startsWith('video/'),el=document.createElement(isVideo?'video':'img');const url=URL.createObjectURL(file);let done=false;
 const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);el.onloadeddata=el.onload=el.onerror=null;if(isVideo){el.pause();el.removeAttribute('src');el.load()}else el.removeAttribute('src');URL.revokeObjectURL(url);if(previewCleanup===cancel)previewCleanup=null;error?reject(error):resolve(result)};
 const cancel=()=>finish(Error('LOCKED'));previewCleanup=cancel;
 const timer=setTimeout(()=>finish(Error('PREVIEW')),20000);
 const draw=()=>{try{check(token);const w=isVideo?el.videoWidth:el.naturalWidth,h=isVideo?el.videoHeight:el.naturalHeight;if(!w||!h)throw Error('PREVIEW');const scale=Math.min(1,320/Math.max(w,h)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);const thumb=canvas.toDataURL('image/jpeg',.78).split(',')[1];canvas.width=canvas.height=1;finish(null,{thumb,duration:isVideo&&Number.isFinite(el.duration)?el.duration:null,width:w,height:h})}catch(e){finish(e)}};
 el.onerror=()=>finish(Error('PREVIEW'));
 if(isVideo){el.muted=true;el.playsInline=true;el.preload='auto';el.onloadeddata=draw}else el.onload=draw;
 el.src=url;
 });
}
async function importFiles(files){
 if(!master||working||document.hidden)return;
 const token=epoch;busy(true);let success=0,errors=[];
 try{
 for(const file of files){
 check(token);const type=typeOf(file);if(!type){errors.push(file.name+'：非対応形式');continue}
 const id=crypto.randomUUID();let committed=false;
 try{
 const estimate=await navigator.storage.estimate?.();check(token);
 if(estimate?.quota&&estimate.quota-(estimate.usage||0)<file.size+1024*1024){errors.push(file.name+'：推定保存容量が不足');continue}
 message('取り込み中 '+(success+errors.length+1)+' / '+files.length+'：'+file.name);
 const info=await preview(file,type,token);check(token);
 const chunkCount=Math.ceil(file.size/CHUNK);
 for(let i=0;i<chunkCount;i++){
 check(token);const raw=new Uint8Array(await file.slice(i*CHUNK,(i+1)*CHUNK).arrayBuffer());let encrypted;
 try{check(token);encrypted=await seal(master,raw,context(id,'chunk',i))}finally{raw.fill(0)}
 check(token);await put(db,'chunks',{id,i,...encrypted});check(token);
 }
 // Read and authenticate every stored chunk before making the item visible.
 for(let i=0;i<chunkCount;i++){
 check(token);const stored=await get(db,'chunks',[id,i]);check(token);const raw=new Uint8Array(await open(master,stored,context(id,'chunk',i)));raw.fill(0);
 }
 check(token);const meta={name:file.name,type,kind:type.startsWith('video/')?'video':'image',size:file.size,added:Date.now(),chunkCount,...info};
 const bytes=utf8(JSON.stringify(meta));let encrypted;try{encrypted=await seal(master,bytes,context(id,'meta'))}finally{bytes.fill(0)}
 check(token);await put(db,'items',{id,meta:encrypted});committed=true;success++;
 }catch(e){if(!committed)await remove(db,[id]);if(!active(token))break;errors.push(file.name+'：'+(e.message==='PREVIEW'?'この端末で閲覧・再生できない形式':safeError(e)))}
 }
 if(active(token)){await refresh(token);message(success+' 件取り込み完了。'+(errors.length?'\n'+errors.join('\n'):'')+'\n元データの削除前に、保管した画像・動画を実際に開いて確認してください。')}
 }catch(e){if(active(token))message(safeError(e))}finally{busy(false);if(active(token))renderGrid();renderGate()}
}
$('import-btn').onclick=()=>{if(!master||working)return;pickerOpen=true;picker.value='';picker.click()};
picker.addEventListener('cancel',()=>{pickerOpen=false;pendingFiles=null;picker.value='';if(document.hasFocus())revealScreen()});
picker.addEventListener('change',()=>{
 const files=Array.from(picker.files||[]);pickerOpen=false;picker.value='';
 if(document.hasFocus())revealScreen();
 if(!files.length)return;
 if(master&&!document.hidden)importFiles(files);
 else if(!document.hidden){pendingFiles=files;renderGate('取り込みを続けるにはロックを解除してください。')}else{renderGate('取り込みが中断されました。解除後に再度選択してください。')}
});
$('select-btn').onclick=()=>{selectMode=!selectMode;selected.clear();renderGrid()};
async function openViewer(index){
 if(!master||index<0||index>=items.length)return;
 stripMedia();const token=epoch,view=serial,item=items[index];current=index;show(viewer,true);$('viewer-name').textContent=item.name;$('viewer-index').textContent=(index+1)+' / '+items.length;$('prev').disabled=index===0;$('next').disabled=index===items.length-1;$('viewer-status').textContent='読み込み中…';zoom=1;px=py=0;
 const valid=()=>active(token)&&view===serial;
 const blocks=[];
 try{
 for(let i=0;i<item.chunkCount;i++){if(!valid())return;const stored=await get(db,'chunks',[item.id,i]);if(!valid())return;const raw=new Uint8Array(await open(master,stored,context(item.id,'chunk',i)));if(!valid()){raw.fill(0);return}blocks.push(raw)}
 if(!valid())return;const blob=new Blob(blocks,{type:item.type});for(const b of blocks)b.fill(0);viewURL=URL.createObjectURL(blob);
 const el=document.createElement(item.kind==='video'?'video':'img');
 el.draggable=false;el.oncontextmenu=e=>e.preventDefault();el.onerror=()=>{if(valid())$('viewer-status').textContent='この端末で表示・再生できません。'};
 if(item.kind==='video'){
 video=el;el.playsInline=true;el.setAttribute('webkit-playsinline','');el.disablePictureInPicture=true;el.disableRemotePlayback=true;el.preload='metadata';
 el.onplay=()=>{if(valid()){playing=true;$('play').textContent='一時停止'}};
 el.onpause=el.onended=()=>{if(valid()){playing=false;last=Date.now();$('play').textContent='再生'}};
 el.ontimeupdate=()=>{if(valid()){const d=el.duration;$('seek').value=Number.isFinite(d)&&d>0?Math.round(1000*el.currentTime/d):0;$('timecode').textContent=time(el.currentTime)+' / '+time(d)}};
 $('seek').value=0;$('timecode').textContent='0:00 / '+time(item.duration);$('play').textContent='再生';show($('video-tools'),true);
 }else{el.alt='';}
 el.src=viewURL;$('media-stage').replaceChildren(el);$('viewer-status').textContent='';
 }catch{if(valid())$('viewer-status').textContent='復号・読み込みに失敗しました。'}finally{for(const b of blocks)b.fill(0)}
}
$('viewer-close').onclick=stripMedia;$('prev').onclick=()=>openViewer(current-1);$('next').onclick=()=>openViewer(current+1);
$('play').onclick=()=>{if(video){video.paused?video.play().catch(()=>{$('viewer-status').textContent='再生できません。'}):video.pause()}};
$('back10').onclick=()=>{if(video)video.currentTime=Math.max(0,video.currentTime-10)};
$('forward10').onclick=()=>{if(video&&Number.isFinite(video.duration))video.currentTime=Math.min(video.duration,video.currentTime+10)};
$('seek').oninput=()=>{if(video&&Number.isFinite(video.duration))video.currentTime=video.duration*Number($('seek').value)/1000};
$('expand').onclick=()=>{const on=viewer.classList.toggle('expanded');$('expand').textContent=on?'全画面解除':'全画面'};
const stage=$('media-stage'),pointers=new Map();let origin=null,pinch=null;
function transform(){const img=stage.querySelector('img');if(img){img.style.setProperty('--zoom',zoom);img.style.setProperty('--x',px+'px');img.style.setProperty('--y',py+'px')}}
stage.addEventListener('pointerdown',e=>{if(!master)return;stage.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===1)origin={x:e.clientX,y:e.clientY,px,py};if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom};origin=null}});
stage.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pinch&&pointers.size===2&&!video){const [a,b]=[...pointers.values()];zoom=Math.min(5,Math.max(1,pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,pinch.distance)));if(zoom===1)px=py=0;transform()}else if(origin&&zoom>1&&!video){px=origin.px+e.clientX-origin.x;py=origin.py+e.clientY-origin.y;transform()}});
function release(e){if(origin&&pointers.size===1&&zoom===1&&e.type==='pointerup'){const dx=e.clientX-origin.x,dy=e.clientY-origin.y;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.5)openViewer(current+(dx<0?1:-1))}pointers.delete(e.pointerId);if(!pointers.size){origin=null;pinch=null}}
stage.addEventListener('pointerup',release);stage.addEventListener('pointercancel',release);
function askDelete(ids){
 if(!master||working||!ids.length)return;confirmIds=[...ids];$('confirm-text').textContent=ids.length+' 件を即時削除します。保管庫からは復元できません。';$('confirm-dialog').showModal();
}
$('bulk-delete').onclick=()=>askDelete([...selected]);$('viewer-delete').onclick=()=>{if(items[current])askDelete([items[current].id])};
$('cancel-delete').onclick=()=>{$('confirm-dialog').close();confirmIds=[]};
$('confirm-delete').onclick=async()=>{const ids=confirmIds;confirmIds=[];$('confirm-dialog').close();if(!master||working||!ids.length)return;const token=epoch;busy(true);stripMedia();try{await remove(db,ids);if(active(token)){selected.clear();selectMode=false;await refresh(token);message(ids.length+' 件削除しました。')}}catch(e){if(active(token))message(safeError(e))}finally{busy(false);if(active(token))renderGrid();renderGate()}};
$('viewer-detail').onclick=()=>{const it=items[current];if(!it)return;const dl=$('detail-content');dl.replaceChildren();for(const [k,v] of [['ファイル名',it.name],['容量',fmt(it.size)],['解像度',it.width+' × '+it.height],['形式',it.type],['取り込み日時',new Date(it.added).toLocaleString('ja-JP')],...(it.kind==='video'?[['再生時間',time(it.duration)]]:[])]){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v;dl.append(dt,dd)}$('detail-dialog').showModal()};
$('detail-close').onclick=()=>{$('detail-dialog').close();$('detail-content').replaceChildren()};
$('settings-btn').onclick=async()=>{if(!master||working)return;const token=epoch;$('usage').textContent=fmt(items.reduce((n,it)=>n+it.size,0));$('quota').textContent='確認中';$('persist').textContent='確認中';$('offline').textContent=navigator.serviceWorker.controller?'準備済み':'再起動して確認';$('settings').showModal();
 try{const est=await navigator.storage.estimate?.(),persisted=await navigator.storage.persisted?.();if(active(token)){$('quota').textContent=est?.quota?fmt(Math.max(0,est.quota-(est.usage||0))):'確認不可';$('persist').textContent=persisted?'許可済み（保証なし）':'未許可または確認不可'}}catch{if(active(token)){$('quota').textContent='確認不可';$('persist').textContent='確認不可'}}
};
$('settings-close').onclick=()=>{$('settings').close();$('change-form').reset();$('settings-status').textContent=''};
$('change-form').onsubmit=async e=>{e.preventDefault();if(!master||working)return;const token=epoch;let old=$('old-pw').value,pw=$('new-pw').value,again=$('new-confirm').value,raw=null;$('change-form').reset();
 if(pw.length<8||pw!==again){$('settings-status').textContent='新しいパスワードを8文字以上で一致させてください。';return}
 if((config.until||0)>Date.now()){lock('入力制限中です。');return}
 busy(true);try{try{raw=await unwrap(config,old)}catch{await failed();if(active(token))lock('現在のパスワードが違います。');return}
 check(token);const next={...await wrap(raw,pw),fails:0,until:0};check(token);await put(db,'config',next,'auth');config=next;if(active(token))lock('パスワードを変更しました。新しいパスワードで解除してください。')
 }catch(e){if(active(token))$('settings-status').textContent=safeError(e)}finally{if(raw)raw.fill(0);old=pw=again='';busy(false);renderGate()}
};
$('lock-btn').onclick=()=>lock();
// A window blur may arrive before visibilitychange on some platforms.
window.addEventListener('blur',()=>{
 concealScreen();
 // A native picker may blur the page without backgrounding it.
 // Mask it, but preserve the existing import workflow until actual hiding.
 if(!pickerOpen&&(master||authBusy))lock('ロックしました。',true);
});
window.addEventListener('focus',()=>{if(!document.hidden){revealScreen();renderGate()}});
// If WebKit misses the foreground event, a tap on the blank screen returns to a locked gate.
document.addEventListener('pointerdown',e=>{
 if(e.isTrusted&&!document.hidden&&document.documentElement.classList.contains('privacy-shield')){
  e.preventDefault();e.stopImmediatePropagation();pickerOpen=false;lock();
 }
},true);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)lock('ロックしました。',true);
 else{revealScreen();renderGate()}
});
window.addEventListener('pagehide',()=>lock('ロックしました。',true));
window.addEventListener('pageshow',e=>{if(e.persisted)lock('ロックしました。',document.hidden);else revealScreen()});
document.addEventListener('freeze',()=>lock('ロックしました。',true));
for(const event of ['pointerdown','touchstart','keydown','input'])document.addEventListener(event,()=>{if(master)last=Date.now()},{passive:true});
setInterval(()=>{if(master&&!playing&&Date.now()-last>=300000)lock('無操作のためロックしました。');if(!master&&ready)renderGate()},500);
document.addEventListener('contextmenu',e=>{if(master)e.preventDefault()});
start();
