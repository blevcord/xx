(function(){
'use strict';
if(document.documentElement.dataset.platform==='soundcloud')return;
const API='https://api.github.com/repos/blevcord/ccc/contents/spotify-generator-state.json';
const INTERVAL=20000;
const TOKEN_SETUP_URL='https://github.com/settings/personal-access-tokens/new?name=Spotify-Generator-Sync&description=Private+music+history+sync&target_name=blevcord&expires_in=90&contents=write';
let token='',connected=false,busy=false,timer=null,hasRemote=false;
const $sync=id=>document.getElementById(id);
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
 return d;
}
function snapshot(){
 return {version:1,artists:Array.isArray(artists)?artists.slice():[],history:Array.isArray(history)?history.slice():[],profiles:{...profiles},cache:{...cache},historyEpoch:Number(read('spotifyHistoryEpoch',0))||0};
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
 return {version:1,artists:[...artistMap.values()],history:songs,profiles:{...local.profiles,...remote.profiles},cache:mergeCache(remote.cache,local.cache),historyEpoch:epoch};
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
 let cacheSaved=true;
 try{put('v2cache',data.cache)}catch(e){cacheSaved=false;console.warn('GitHub sync: cache exceeded browser storage',e)}
 history=data.history;artists=data.artists;profiles=data.profiles;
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
     if(!yes){disconnect('Nicht verbunden – lokale Daten unverändert.');return}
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
  if(first)disconnect(e.message+' · lokale Daten bleiben erhalten');
 }finally{busy=false}
}
function disconnect(message='Nicht verbunden.'){
 token='';connected=false;hasRemote=false;
 if(timer){clearInterval(timer);timer=null}
 say(message);
}
function init(){
 const settings=document.querySelector('#spotifyMain section[data-panel="settings"]');
 if(!settings)return;
 const panel=document.createElement('details');
 panel.id='spotifySyncPanel';
 panel.open=true;
 panel.innerHTML='<summary>GitHub Sync · Laptop ↔ PC</summary><p>Dein privater Spotify-Speicher ist bereits eingerichtet: <b>blevcord/ccc → spotify-generator-state.json</b>. Der Laptop- und PC-Verlauf werden zusammengeführt, nicht ersetzt.</p><p id="spotifySyncStatus" role="status">Nicht verbunden.</p><p><a href="'+TOKEN_SETUP_URL+'" target="_blank" rel="noopener noreferrer" class="action">Neuen GitHub-Token erstellen ↗</a></p><p><b>Einmalig in GitHub:</b> Resource owner: <code>blevcord</code> · Repository access: <code>Only select repositories → ccc</code> · Repository permissions: <code>Contents → Read and write</code>. Danach <b>Generate token</b> und den Token nur hier einfügen (nicht im Chat).</p><label for="spotifySyncToken">Fine-grained GitHub Token</label><input type="password" id="spotifySyncToken" autocomplete="off" spellcheck="false" placeholder="github_pat_…"><div class="tools"><button id="spotifySyncConnect" type="button">Verbinden & zusammenführen</button><button class="secondary" id="spotifySyncNow" type="button">Jetzt synchronisieren</button><button class="secondary" id="spotifySyncDisconnect" type="button">Trennen</button></div><p>Token bleibt nur bis zum Neuladen im Arbeitsspeicher. Deine Spotify-Anmeldung wird nicht synchronisiert. Automatischer Abgleich alle ca. 20 Sekunden, solange diese Seite geöffnet und GitHub verbunden ist.</p>';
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
 };
 $sync('spotifySyncNow').onclick=()=>{if(!token)say('Bitte zuerst GitHub verbinden.');else sync(false)};
 $sync('spotifySyncDisconnect').onclick=()=>disconnect();
 $sync('spotifySyncQuick').onclick=()=>{const tab=document.querySelector('#nav button[data-tab="settings"]');if(tab)tab.click();panel.open=true;panel.scrollIntoView({behavior:'smooth',block:'center'})};
 window.addEventListener('pagehide',()=>{if(timer){clearInterval(timer);timer=null}});
}
init();
})();