(function(){
'use strict';
if(document.documentElement.dataset.platform==='soundcloud')return;
const API='https://api.github.com/repos/blevcord/ccc/contents/spotify-generator-state.json';
const INTERVAL=20000;
const REMEMBER_KEY='spotify-github-remembered-token-v1';
const SECRET_DB='spotify-generator-secure-storage-v1';
const TOKEN_SETUP_URL='https://github.com/settings/personal-access-tokens/new?name=Spotify-Generator-Sync&description=Private+music+history+sync&target_name=blevcord&expires_in=90&contents=write';
let token='',connected=false,busy=false,timer=null,hasRemote=false;
const $sync=id=>document.getElementById(id);
/* Optional remembered GitHub login: AES-GCM ciphertext in localStorage and a
   non-exportable device key in IndexedDB. The actual PAT never goes to the repo.
   As with any browser-side credential, only enable it on trusted personal devices. */
function openSecretDb(){
 return new Promise((resolve,reject)=>{
  if(!window.indexedDB){reject(Error('Dieser Browser unterstützt keine dauerhafte sichere Anmeldung.'));return}
  const req=indexedDB.open(SECRET_DB,1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('keys'))req.result.createObjectStore('keys')};
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error||Error('Browser-Speicher nicht verfügbar.'));
 });
}
async function deviceSecretKey(create){
 const db=await openSecretDb();
 try{
  const key=await new Promise((resolve,reject)=>{
   const req=db.transaction('keys','readonly').objectStore('keys').get('github');
   req.onsuccess=()=>resolve(req.result||null);
   req.onerror=()=>reject(req.error);
  });
  if(key||!create)return key;
  const generated=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  await new Promise((resolve,reject)=>{
   const t=db.transaction('keys','readwrite');
   t.objectStore('keys').put(generated,'github');
   t.oncomplete=()=>resolve();
   t.onerror=()=>reject(t.error||Error('Schlüssel konnte nicht gespeichert werden.'));
  });
  return generated;
 }finally{db.close()}
}
async function saveRememberedToken(value){
 const key=await deviceSecretKey(true),iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=new TextEncoder().encode(value);
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes));
 localStorage.setItem(REMEMBER_KEY,JSON.stringify({v:1,iv:b64(iv),data:b64(encrypted)}));
}
async function loadRememberedToken(){
 const saved=localStorage.getItem(REMEMBER_KEY);
 if(!saved)return '';
 try{
  const entry=JSON.parse(saved);
  if(entry.v!==1)throw Error('Unbekannte gespeicherte Verbindung.');
  const key=await deviceSecretKey(false);
  if(!key)throw Error('Gespeicherter Geräteschlüssel fehlt.');
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(entry.iv)},key,unb64(entry.data));
  return new TextDecoder().decode(raw);
 }catch(e){
  localStorage.removeItem(REMEMBER_KEY);
  throw Error('Gespeicherte GitHub-Anmeldung nicht lesbar. Bitte einmal neu verbinden.');
 }
}
function forgetRememberedToken(){localStorage.removeItem(REMEMBER_KEY)}
const textEncode=x=>new TextEncoder().encode(x);
const textDecode=x=>new TextDecoder().decode(x);
function b64(bytes){
 let s='';
 for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(s);
}
function unb64(s){
 const raw=atob(s.replace(/\s/g,'')),a=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i);
 return a;
}
async function pack(data){
 const raw=textEncode(JSON.stringify(data));
 if(typeof CompressionStream!=='undefined'){
  const zip=await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  return JSON.stringify({version:2,compression:'gzip',data:b64(new Uint8Array(zip))});
 }
 return JSON.stringify({version:2,compression:'none',data:b64(raw)});
}
async function unpack(encoded){
 const wrapper=JSON.parse(encoded);
 if(wrapper.version===1)return wrapper;
 if(wrapper.version!==2||typeof wrapper.data!=='string')throw Error('Ungültige GitHub-Sync-Datei.');
 let bytes=unb64(wrapper.data);
 if(wrapper.compression==='gzip'){
  if(typeof DecompressionStream==='undefined')throw Error('Browser kann GitHub-Sync-Datei nicht entpacken.');
  bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 }else if(wrapper.compression!=='none')throw Error('Unbekannte Kompression.');
 return JSON.parse(textDecode(bytes));
}
function say(message){
 const el=$sync('spotifySyncStatus'),mini=$sync('spotifySyncMini');
 if(el)el.textContent=message;
 if(mini)mini.textContent=message;
}
function valid(d){
 if(!d||d.version!==1||!Array.isArray(d.artists)||!Array.isArray(d.history)||!d.profiles||typeof d.profiles!=='object'||Array.isArray(d.profiles)||!d.cache||typeof d.cache!=='object'||Array.isArray(d.cache))throw Error('GitHub-Sync-Datei hat ein ungültiges Format. Lokale Daten bleiben erhalten.');
 if(!d.artists.every(x=>typeof x==='string')||!d.history.every(x=>x&&typeof x==='object'&&typeof x.name==='string'&&typeof x.artist==='string'))throw Error('GitHub-Sync enthält ungültige Artists oder Songs.');
 if(d.artistChoices!==undefined&&(!d.artistChoices||typeof d.artistChoices!=='object'||Array.isArray(d.artistChoices)||Object.values(d.artistChoices).some(x=>!x||!['active','removed'].includes(x.state)||!Number.isFinite(Number(x.at)))))throw Error('GitHub-Sync enthält ungültige Artist-Ausnahmen.');
 return d;
}
function snapshot(){
 return {version:1,artists:Array.isArray(artists)?artists.slice():[],history:Array.isArray(history)?history.slice():[],profiles:{...profiles},cache:{...cache},historyEpoch:Number(read('spotifyHistoryEpoch',0))||0,artistChoices:{...(artistChoices||{})}};
}
function normName(x){return String(x||'').normalize('NFKC').trim().toLowerCase()}
function mergeItems(a,b,idField){
 const map=new Map();
 for(const item of [...(a||[]),...(b||[])]){
  if(!item||typeof item!=='object')continue;
  const k=item[idField]||JSON.stringify(item);
  if(!map.has(k))map.set(k,item);
 }
 return [...map.values()];
}
function mergeCache(left,right){
 const out={...left};
 for(const [k,r] of Object.entries(right)){
  const l=out[k];
  if(!l||typeof l!=='object'){out[k]=r;continue}
  if(!r||typeof r!=='object')continue;
  if(l.artist?.id&&r.artist?.id&&l.artist.id!==r.artist.id)continue;
  out[k]={
   ...l,...r,
   artist:l.artist||r.artist,
   tracks:mergeItems(l.tracks,r.tracks,'id'),
   albums:mergeItems(l.albums,r.albums,'id'),
   done:[...new Set([...(l.done||[]),...(r.done||[])])],
   pending:{...(l.pending||{}),...(r.pending||{})},
   loaded:Boolean(l.loaded||r.loaded),
   next:l.next||r.next||null
  };
 }
 return out;
}
function mergeData(remote,local){
 const epoch=Math.max(Number(remote.historyEpoch)||0,Number(local.historyEpoch)||0);
 const choiceMap={};
 // Latest explicit decision wins across devices. Removal is preferred on an
 // exact timestamp tie, so a stale artist list cannot resurrect an unwanted artist.
 for(const source of [remote.artistChoices||{},local.artistChoices||{}]){
  for(const [raw,event] of Object.entries(source)){
   const k=normName(raw);
   if(!k||!event||!['active','removed'].includes(event.state))continue;
   const at=Number(event.at)||0;
   const prev=choiceMap[k];
   if(!prev||at>prev.at||(at===prev.at&&event.state==='removed'))
    choiceMap[k]={state:event.state,at};
  }
 }
 const artistMap=new Map();
 for(const n of [...remote.artists,...local.artists]){
  if(typeof n!=='string'||!n.trim())continue;
  const k=normName(n);
  if(!artistMap.has(k))artistMap.set(k,n.trim());
 }
 const ids=new Set(),keys=new Set(),songs=[];
 const list=[...remote.history,...local.history];
 for(const t of list){
  if(!t||typeof t.name!=='string'||typeof t.artist!=='string')continue;
  // Legacy songs have no timestamp: keep them unless the user explicitly reset the history.
  const when=Number(t.drawnAt)||0;
  if(epoch&&(when<epoch))continue;
  const id=typeof t.id==='string'?t.id:'';
  const titleKey=normName(t.artist)+'|'+normName(t.name);
  if((id&&ids.has(id))||keys.has(titleKey))continue;
  if(id)ids.add(id);
  keys.add(titleKey);
  songs.push(t);
 }
 songs.sort((a,b)=>(Number(a.drawnAt)||0)-(Number(b.drawnAt)||0));
 return {version:1,artists:[...artistMap.values()].filter(n=>choiceMap[normName(n)]?.state!=='removed'),history:songs,profiles:{...local.profiles,...remote.profiles},cache:mergeCache(remote.cache,local.cache),historyEpoch:epoch,artistChoices:choiceMap};
}
function equal(a,b){return JSON.stringify(a)===JSON.stringify(b)}
async function request(method='GET',body){
 const response=await fetch(API,{
  method,cache:'no-store',
  headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 if(response.status===404)throw Error('GitHub Zugriff verweigert (404). Token muss Zugriff auf das private Repository blevcord/ccc haben. Beim Token «Only select repositories: ccc» wählen.');
 if(response.status===409||response.status===422){const e=Error('GitHub-Sync-Konflikt.');e.conflict=true;throw e}
 if(!response.ok){
  if(response.status===401)throw Error('GitHub Token ungültig oder abgelaufen (401). Bitte einen neuen Fine-grained Token erstellen.');
  if(response.status===403)throw Error('GitHub Zugriff gesperrt (403). Token: Repository ccc, Contents = Read and write; eventuell Rate-Limit.');
  throw Error('GitHub HTTP '+response.status);
 }
 return response.json();
}
async function getRemote(){
 const file=await request();
 if(!file)return null;
 if(typeof file.content!=='string')throw Error('Sync-Datei zu gross für die GitHub Contents API.');
 const data=valid(await unpack(textDecode(unb64(file.content))));
 return {sha:file.sha,data};
}
function applyMerged(data){
 const before=snapshot();
 if(equal(before,data))return;
 try{
  localStorage.setItem('spotify-sync-local-recovery',JSON.stringify({artists:before.artists,history:before.history,profiles:before.profiles,historyEpoch:before.historyEpoch}));
 }catch(e){console.warn('GitHub sync: could not save optional local recovery copy',e)}
 // Save critical data before replacing the in-memory state.
 put('history',data.history);
 put('artists',data.artists);
 put('v4profiles',data.profiles);
 put('spotifyHistoryEpoch',data.historyEpoch);
 put('spotifyArtistChoicesV1',data.artistChoices||{});
 let cacheSaved=true;
 try{put('v2cache',data.cache)}catch(e){cacheSaved=false;console.warn('GitHub sync: cache exceeded browser storage',e)}
 history=data.history;artists=data.artists;profiles=data.profiles;artistChoices=data.artistChoices||{};
 if(cacheSaved)cache=data.cache;
 render();refreshDashboard();
 if(!cacheSaved)say('Verlauf synchronisiert, aber der Spotify-Cache ist für diesen Browser zu gross.');
}
async function sync(first=false){
 if(busy||!token)return;
 busy=true;
 try{
  say('GitHub wird abgeglichen …');
  for(let attempt=0;attempt<3;attempt++){
   try{
    const remote=await getRemote();
    const local=snapshot();
    if(!remote&&first&&!hasRemote){
     const yes=confirm('Noch kein Spotify-Sync auf GitHub gefunden. Ersten privaten Sync aus DIESEM Browser erstellen? Verwende am besten zuerst deinen Laptop mit dem vollständigen Verlauf.');
     if(!yes){disconnect('Nicht verbunden – lokale Daten unverändert.',false);return}
    }
    const merged=remote?mergeData(remote.data,local):local;
    if(!remote||!equal(merged,remote.data)){
     const payload=await pack(merged);
     const content=b64(textEncode(payload));
     await request('PUT',{message:'Sync Spotify Generator (history, artists, profiles and cache)',content,...(remote?{sha:remote.sha}:{})});
    }
    // Preserve new shuffles made while the GitHub network request was in flight.
    // They will be pushed in the next cycle rather than overwritten by an older snapshot.
    const latest=mergeData(merged,snapshot());
    applyMerged(latest);
    connected=true;hasRemote=true;
    const pending=!equal(latest,merged);
    say((pending?'Lokal gesichert, nächster GitHub-Abgleich folgt':'Synchronisiert')+' · '+latest.history.length+' Songs · '+latest.artists.length+' Artists · '+new Date().toLocaleTimeString('de-CH'));
    if(!timer)timer=setInterval(()=>sync(false),INTERVAL);
    return;
   }catch(e){if(e.conflict&&attempt<2)continue;throw e}
  }
 }catch(e){
  connected=false;
  say(e.message+' · lokale Daten bleiben erhalten');
  if(first)disconnect(e.message+' · lokale Daten bleiben erhalten',false);
 }finally{busy=false}
}
function disconnect(message='Nicht verbunden.',forget=true){
 token='';connected=false;hasRemote=false;
 if(forget)forgetRememberedToken();
 if(timer){clearInterval(timer);timer=null}
 say(message);
}
function init(){
 const settings=document.querySelector('#spotifyMain section[data-panel="settings"]');
 if(!settings)return;
 const panel=document.createElement('details');
 panel.id='spotifySyncPanel';
 panel.open=true;
 panel.innerHTML='<summary>GitHub Sync · Laptop ↔ PC</summary><p>Dein privater Spotify-Speicher ist bereits eingerichtet: <b>blevcord/ccc → spotify-generator-state.json</b>. Der Laptop- und PC-Verlauf werden zusammengeführt, nicht ersetzt.</p><p id="spotifySyncStatus" role="status">Nicht verbunden.</p><p><a href="'+TOKEN_SETUP_URL+'" target="_blank" rel="noopener noreferrer" class="action">Neuen GitHub-Token erstellen ↗</a></p><p><b>Einmalig in GitHub:</b> Resource owner: <code>blevcord</code> · Repository access: <code>Only select repositories → ccc</code> · Repository permissions: <code>Contents → Read and write</code>. Danach <b>Generate token</b> und den Token nur hier einfügen (nicht im Chat).</p><label for="spotifySyncToken">Fine-grained GitHub Token</label><input type="password" id="spotifySyncToken" autocomplete="off" spellcheck="false" placeholder="github_pat_…"><label style="display:flex;align-items:center;gap:8px;font-size:13px;margin:6px 0 16px"><input type="checkbox" id="spotifySyncRemember" style="width:auto!important;margin:0;flex:none" checked> Auf diesem privaten Gerät verbunden bleiben</label><div class="tools"><button id="spotifySyncConnect" type="button">Verbinden & zusammenführen</button><button class="secondary" id="spotifySyncNow" type="button">Jetzt synchronisieren</button><button class="secondary" id="spotifySyncDisconnect" type="button">Trennen</button></div><p>Wenn aktiviert, wird der GitHub-Token verschlüsselt auf diesem Browsergerät gespeichert und nach dem Neuladen wiederverwendet. Nur auf eigenen, vertrauenswürdigen Geräten verwenden. Mit «Trennen» wird die gespeicherte Anmeldung gelöscht. Deine Spotify-Anmeldung wird nicht synchronisiert. Automatischer Abgleich alle ca. 20 Sekunden, solange die Seite geöffnet ist.</p>';
 const backup=settings.querySelector('.settings-backup');
 if(backup)settings.insertBefore(panel,backup);else settings.appendChild(panel);
 const mini=document.createElement('div');
 mini.className='tools';
 mini.style.cssText='margin:8px 0 15px;gap:10px';
 mini.innerHTML='<button id="spotifySyncQuick" type="button" class="secondary">GitHub Sync</button><small id="spotifySyncMini">Nicht verbunden</small>';
 const status=$sync('status');if(status)status.insertAdjacentElement('afterend',mini);
 $sync('spotifySyncConnect').onclick=async()=>{
  const field=$sync('spotifySyncToken');
  const value=field.value.trim();field.value='';
  if(!value){say('Bitte zuerst einen GitHub-Token erstellen und hier einfügen.');return}
  token=value;connected=false;hasRemote=false;
  await sync(true);
  if(connected&&$sync('spotifySyncRemember').checked){
   try{await saveRememberedToken(value)}
   catch(e){say('Synchronisiert, aber Login konnte nicht dauerhaft gespeichert werden: '+e.message)}
  }else if(connected){forgetRememberedToken()}
 };
 $sync('spotifySyncNow').onclick=()=>{if(!token)say('Bitte zuerst GitHub verbinden.');else sync(false)};
 $sync('spotifySyncDisconnect').onclick=()=>disconnect();
 $sync('spotifySyncRemember').onchange=async()=>{
  if(!$sync('spotifySyncRemember').checked){forgetRememberedToken();return}
  if(token&&connected){
   try{await saveRememberedToken(token)}
   catch(e){say('Login konnte nicht dauerhaft gespeichert werden: '+e.message)}
  }
 };
 $sync('spotifySyncQuick').onclick=()=>{const tab=document.querySelector('#nav button[data-tab="settings"]');if(tab)tab.click();panel.open=true;panel.scrollIntoView({behavior:'smooth',block:'center'})};
 window.addEventListener('pagehide',()=>{if(timer){clearInterval(timer);timer=null}});
 (async()=>{
  if(!localStorage.getItem(REMEMBER_KEY))return;
  say('Gespeicherte GitHub-Verbindung wird wiederhergestellt …');
  try{
   const remembered=await loadRememberedToken();
   if(!remembered)return;
   token=remembered;
   await sync(false);
   if(!connected)say('Automatische Verbindung fehlgeschlagen. Bitte die Fehlermeldung prüfen oder Token erneuern.');
  }catch(e){say(e.message)}
 })();
}
init();
})();