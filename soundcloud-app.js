/* SoundCloud account-first discovery. Independent of Spotify and legacy SoundCloud artist view. */
(() => {
"use strict";
const $=id=>document.getElementById(id);
const storage=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const save=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
const n=s=>String(s??"").normalize("NFKC").trim().toLowerCase();
const sample=arr=>arr[Math.floor(Math.random()*arr.length)];
const K={library:"scLibraryV1",history:"scHistoryV1",sources:"scSourcesV2"};
/* One-time clean slate requested 2026-12-10.
   Remove only SoundCloud-specific browser state; Spotify history, artists,
   authorization and GitHub sync stay untouched. */
const SC_FRESH_START_KEY="scCleanSlate20261210V1";
const SC_RESET_KEYS=[
 K.library,K.history,K.sources,
 "sc_tracks_v1","sc_history_v1","sc_sources_v1",
 "scArtistNamesV1","scArtistProfilesV1","scArtistTrackMapV1","scArtistChecksV1",
 "scResearchedSourcesAppliedNov24v2",
 "scSelectedDiscoveryArtistV1","scArtistDrawHistoryV1"
];
const SC_SEED_KEYS=[
 "scResearchVerifiedNov24V3","scResearchVerifiedNov24V4",
 "scSourcesArtistMapping20261210V1"
];
function clearAllSoundCloudStorage(){
 // An explicit empty array prevents old preset/archive accounts being
 // re-imported by the legacy migrations or research additions.
 for(const key of SC_RESET_KEYS)localStorage.removeItem(key);
 localStorage.setItem(K.library,"[]");
 localStorage.setItem(K.history,"[]");
 localStorage.setItem(K.sources,"[]");
 for(const key of SC_SEED_KEYS)localStorage.setItem(key,"done");
 localStorage.setItem(SC_FRESH_START_KEY,"done");
}
try{
 if(localStorage.getItem(SC_FRESH_START_KEY)!=="done")clearAllSoundCloudStorage();
}catch(error){console.error("SoundCloud fresh start failed:",error)}

/* Use the same artist pool as Spotify, including manually added/removed names.
   SoundCloud links remain separate records linked to these artists. */
function spotifyArtists(){
 const stored=storage("artists",null);
 const fallbacks=Array.isArray(stored)?stored:(typeof artists!=="undefined"&&Array.isArray(artists))?artists:[
  ...(Array.isArray(window.SPOTIFY_MAINSTREAM_2026)?window.SPOTIFY_MAINSTREAM_2026:[]),
  ...(Array.isArray(window.SPOTIFY_INDIE_2026)?window.SPOTIFY_INDIE_2026:[]),
  ...(Array.isArray(window.SPOTIFY_RAVE_RETRO_2026)?window.SPOTIFY_RAVE_RETRO_2026:[])
 ];
 return [...new Map(fallbacks.filter(x=>typeof x==="string"&&x.trim()).map(x=>[n(x),x.trim()])).values()];
}
function knownArtist(raw){return spotifyArtists().find(x=>n(x)===n(raw))||""}
function soundcloudUrl(value){
 if(typeof value!=="string")return null;
 try{
  const u=new URL(value.trim());
  if(u.protocol!=="https:"||!["soundcloud.com","www.soundcloud.com","m.soundcloud.com"].includes(u.hostname))return null;
  const segments=u.pathname.split("/").filter(Boolean);
  if(!segments.length||["search","discover","stream","you","upload","charts","settings","pro"].includes(segments[0].toLowerCase()))return null;
  u.hostname="soundcloud.com";u.hash="";u.pathname="/"+segments.join("/");
  for(const k of [...u.searchParams.keys()])if(k==="si"||k.startsWith("utm_"))u.searchParams.delete(k);
  return u.toString()
 }catch{return null}
}
function trackObject(obj){
 if(!obj||typeof obj!=="object")return null;
 const url=soundcloudUrl(obj.permalink_url||obj.url||"");
 if(!url||typeof obj.title!=="string"||!obj.title.trim())return null;
 const artist=obj.user?.username||obj.artist||obj.publisher_metadata?.artist||"SoundCloud";
 return {id:String(obj.id||url),url,title:obj.title.slice(0,400),artist:String(artist).slice(0,160),
  ...(typeof obj.artwork_url==="string"?{image:obj.artwork_url}:{}),...(Number.isFinite(obj.drawnAt)?{drawnAt:obj.drawnAt}:{}),
  ...(typeof obj.sourceUrl==="string"?{sourceUrl:obj.sourceUrl}:{}),...(typeof obj.sourceLabel==="string"?{sourceLabel:obj.sourceLabel}:{})}
}
function srcLabel(url){
 const parts=new URL(url).pathname.split("/").filter(Boolean);
 const p=parts[0].replace(/[-_]+/g," ");
 if(parts.length===1)return p;
 if(parts[1]==="sets")return p+" · "+(parts.slice(2).join(" ").replace(/[-_]+/g," ")||"Playlist");
 return p+" · "+parts.slice(1).join(" ").replace(/[-_]+/g," ")
}
function srcType(url){
 const arr=new URL(url).pathname.split("/").filter(Boolean);
 return arr.length===1?"Account":arr[1]==="sets"?"Playlist":"Track"
}
function newSource(url,label="",artist=""){
 return {url,label:label||srcLabel(url),artist:artist||"",type:srcType(url),trackIds:[],checkedAt:0,status:"new",error:""}
}
let library=(Array.isArray(storage(K.library,[]))?storage(K.library,[]):[]).map(trackObject).filter(Boolean);
let history=(Array.isArray(storage(K.history,[]))?storage(K.history,[]):[]).map(trackObject).filter(Boolean);
const oldSources=storage(K.sources,null);
let sources=Array.isArray(oldSources)?oldSources:[];
function addSource(input,label="",artist=""){
 const url=soundcloudUrl(input);
 if(!url)return false;
 const existing=sources.find(s=>s.url===url);
 if(existing){
  if(artist&&!existing.artist)existing.artist=knownArtist(artist)||artist;
  return false;
 }
 sources.push(newSource(url,label,artist?knownArtist(artist)||artist:""));return true
}
function mergeLegacy(){
 let added=0;
 const prior=storage("scArtistProfilesV1",{});
 if(prior&&typeof prior==="object"){
  for(const urls of Object.values(prior))for(const raw of Array.isArray(urls)?urls:[urls])if(addSource(raw))added++
 }
 const found=Array.isArray(window.SC_VERIFIED_ARCHIVE_SOURCES)?window.SC_VERIFIED_ARCHIVE_SOURCES:[];
 for(const entry of found){
  if(!entry||!Array.isArray(entry.urls))continue;
  for(const raw of entry.urls)if(addSource(raw))added++
 }
 // Prior track imports lack reliable account attribution; retain them in a separate source pool.
 return added
}
if(!Array.isArray(oldSources))mergeLegacy();

sources=sources.filter(s=>s&&typeof s==="object"&&soundcloudUrl(s.url||"")).map(s=>({
 ...newSource(soundcloudUrl(s.url),typeof s.label==="string"&&s.label.trim()?s.label.trim():"",typeof s.artist==="string"?s.artist:""),
 trackIds:Array.isArray(s.trackIds)?[...new Set(s.trackIds.filter(x=>typeof x==="string"))]:[],
 status:["ready","failed","new"].includes(s.status)?s.status:"new",
 checkedAt:Number(s.checkedAt)||0,error:typeof s.error==="string"?s.error:""
}));
/* Add the freshly researched SoundCloud sources to existing installations once,
   preserving manually added/removed sources and every track and history record. */
const scResearchKey="scResearchVerifiedNov24V3";
let scResearchPending=false;
try{scResearchPending=localStorage.getItem(scResearchKey)!=="done"}catch(e){console.warn("SoundCloud import marker unavailable",e)}
if(scResearchPending){
 const verified=Array.isArray(window.SC_VERIFIED_ARCHIVE_SOURCES)?window.SC_VERIFIED_ARCHIVE_SOURCES:[];
 for(const row of verified){
   if(row?.researchBatch!=="2026-11-24-verified-direct"||!Array.isArray(row.urls))continue;
   for(const url of row.urls)addSource(url)
 }
}
const scResearchV4Key="scResearchVerifiedNov24V4";
let scResearchV4Pending=false;
try{scResearchV4Pending=localStorage.getItem(scResearchV4Key)!=="done"}catch(e){console.warn("SoundCloud V4 marker unavailable",e)}
if(scResearchV4Pending){
 const verified=Array.isArray(window.SC_VERIFIED_ARCHIVE_SOURCES)?window.SC_VERIFIED_ARCHIVE_SOURCES:[];
 for(const row of verified){
   if(row?.researchBatch!=="2026-11-24-verified-direct-v4"||!Array.isArray(row.urls))continue;
   for(const url of row.urls)addSource(url)
 }
}
/* Migrate previously researched links to artist associations, without guessing.
   If the same URL belongs to multiple research artists, leave unassigned. */
const sourceMapMigration="scSourcesArtistMapping20261210V1";
if(localStorage.getItem(sourceMapMigration)!=="done"){
 const references=new Map();
 const addReference=(raw,artist)=>{
  const url=soundcloudUrl(raw),actual=knownArtist(artist);
  if(!url||!actual)return;
  if(!references.has(url))references.set(url,new Set());
  references.get(url).add(actual);
 };
 const prior=storage("scArtistProfilesV1",{});
 if(prior&&typeof prior==="object"){
  for(const [artist,urls] of Object.entries(prior))
   for(const url of Array.isArray(urls)?urls:[urls])addReference(url,artist);
 }
 for(const row of Array.isArray(window.SC_VERIFIED_ARCHIVE_SOURCES)?window.SC_VERIFIED_ARCHIVE_SOURCES:[])
  for(const url of Array.isArray(row?.urls)?row.urls:[])addReference(url,row.artist);
 for(const source of sources){
  if(source.artist)continue;
  const ref=references.get(source.url);
  if(ref?.size===1){source.artist=[...ref][0];continue}
  // Exact username-to-artist match only; never infer from a fuzzy archive name.
  const slug=new URL(source.url).pathname.split("/").filter(Boolean)[0]||"";
  const artist=knownArtist(slug.replace(/[-_]/g," "));
  if(artist)source.artist=artist;
 }
 localStorage.setItem(sourceMapMigration,"done");
}
if(library.length&&!sources.some(s=>s.url===null)){/* unsourced library kept in library; manual mapping possible */}
const libraryById=()=>new Map(library.map(t=>[String(t.id),t]));
const historySet=()=>new Set(history.map(t=>String(t.id)));
const sourceTracks=(source)=>{
 const lookup=libraryById();
 return (source.trackIds||[]).map(id=>lookup.get(id)).filter(Boolean)
};
function orphanTracks(){
 const claimed=new Set(sources.flatMap(s=>s.trackIds||[]));
 return library.filter(t=>!claimed.has(String(t.id)))
}
function persist(){
 save(K.sources,sources);save(K.library,library);save(K.history,history)
}
try{persist();if(scResearchPending)localStorage.setItem(scResearchKey,"done");if(scResearchV4Pending)localStorage.setItem(scResearchV4Key,"done")}catch(e){console.warn("SoundCloud migration storage:",e)}
let tab="shuffle",activeSource=null,isImporting=false,stopImport=false;
const pendingSourceImports=new Set();
let autoImportJob=null;
let selectedDiscoveryArtist=knownArtist(storage("scSelectedDiscoveryArtistV1",""));
let discoveryArtistHistory=storage("scArtistDrawHistoryV1",[]);
if(!Array.isArray(discoveryArtistHistory))discoveryArtistHistory=[];
function selectedSources(){return sources.filter(s=>n(s.artist)===n(selectedDiscoveryArtist))}
function renderDiscoveryArtist(){
 const chosen=knownArtist(selectedDiscoveryArtist);
 const root=$("scArtistAssignBox");
 root.hidden=!chosen;
 if(!chosen)return;
 $("scDiscoveryArtistName").textContent=chosen;
 const linked=selectedSources(),playable=new Set(linked.flatMap(s=>sourceTracks(s).map(t=>String(t.id)))).size;
 const loading=linked.filter(s=>s.status==="loading"||pendingSourceImports.has(s.url)).length;
 $("scDiscoverySummary").textContent=linked.length+" Account-/Playlist-Links · "+playable+" verfügbare Tracks"+(loading?" · "+loading+" werden gerade geladen":"");
 $("scShuffleCurrentSong").disabled=!playable;
 const rootList=$("scDiscoverySources");
 rootList.replaceChildren();
 if(!linked.length){rootList.textContent="Noch keine SoundCloud-Accounts zugeordnet. Trage hier einen oder mehrere Links ein.";return}
 for(const src of linked){
  const line=document.createElement("div");
  line.style.cssText="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0";
  const url=document.createElement("a");url.href=src.url;url.target="_blank";url.rel="noopener noreferrer";url.textContent=src.label;url.style.overflowWrap="anywhere";
  const tag=document.createElement("small");tag.textContent=sourceTracks(src).length+" Tracks · "+(src.status==="failed"?"Import fehlgeschlagen":src.status==="ready"?"bereit":"noch nicht geprüft");
  line.append(url,tag);rootList.append(line)
 }
}
function drawDiscoveryArtist(){
 const all=spotifyArtists();
 if(!all.length){state("Noch keine Artists in deiner Spotify-Liste.");return false}
 const recent=new Set(discoveryArtistHistory.slice(-10).map(n));
 let pool=all.filter(name=>!recent.has(n(name)));
 if(!pool.length)pool=all;
 selectedDiscoveryArtist=sample(pool);
 discoveryArtistHistory.push(n(selectedDiscoveryArtist));
 if(discoveryArtistHistory.length>100)discoveryArtistHistory=discoveryArtistHistory.slice(-100);
 save("scSelectedDiscoveryArtistV1",selectedDiscoveryArtist);
 save("scArtistDrawHistoryV1",discoveryArtistHistory);
 $("scDiscoveryLinks").value="";
 $("scDirectLink").hidden=true;
 $("scCover").hidden=true;
 $("scWidget").hidden=true;
 $("scWidget").removeAttribute("src");
 $("scCurrentSource").textContent="NEUER ARTIST ZUM ZUORDNEN";
 $("scCurrentTrack").textContent=selectedDiscoveryArtist;
 $("scCurrentUploader").textContent="Unten SoundCloud-Accounts zuweisen oder direkt den nächsten Artist ziehen.";
 renderDiscoveryArtist();
 state(selectedDiscoveryArtist+" gezogen. Du kannst jetzt direkt SoundCloud-Accounts zuweisen oder mit «Pool shufflen» unabhängig davon einen Song entdecken.");
 return true
}
function linkSourcesToArtist(artist,text){
 const known=knownArtist(artist),lines=[...new Set(String(text||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
 if(!known)return {error:"Artist nicht in deiner Spotify-Liste."};
 if(!lines.length)return {error:"Füge mindestens einen SoundCloud-Link ein."};
 if(lines.length>200)return {error:"Maximal 200 Links auf einmal."};
 let added=0,duplicate=0,linked=0,invalid=0,conflicts=0;
 const importUrls=[];
 for(const line of lines){
  const url=soundcloudUrl(line);
  if(!url){invalid++;continue}
  const existing=sources.find(src=>src.url===url);
  if(existing){
   if(existing.artist&&n(existing.artist)!==n(known)){conflicts++;continue}
   if(!existing.artist){existing.artist=known;linked++}else duplicate++;
   if(existing.status!=="ready"||!sourceTracks(existing).length)importUrls.push(url);
  }else if(addSource(url,"",known)){added++;importUrls.push(url)}
 }
 try{save(K.sources,sources)}catch(e){return {error:"Speicherfehler: "+e.message}}
 renderSources();updateKPIs();renderDiscoveryArtist();
 return {added,duplicate,linked,invalid,conflicts,importUrls}
}
function announceLinked(artist,r){
 return r.error?r.error:artist+": "+r.added+" neue Links · "+r.linked+" bereits vorhandene zugeordnet · "+r.duplicate+" Duplikate · "+r.conflicts+" bereits anderen Artists zugeordnet · "+r.invalid+" ungültige Links."+(r.importUrls?.length?" SoundCloud-Tracks werden automatisch eingelesen.":"")
}

function artistGroups(){
 const groups=new Map(),allowed=new Set(spotifyArtists().map(n));
 for(const source of sources){
  const id=n(source.artist);
  if(!id||!allowed.has(id))continue;
  if(!groups.has(id))groups.set(id,{artist:knownArtist(source.artist),tracks:new Map()});
  const group=groups.get(id);
  for(const track of sourceTracks(source)){
   if(!group.tracks.has(String(track.id)))group.tracks.set(String(track.id),{track,sources:[]});
   group.tracks.get(String(track.id)).sources.push(source);
  }
 }
 return [...groups.values()]
}
const accountCount=()=>artistGroups().filter(g=>[...g.tracks.values()].some(x=>!historySet().has(String(x.track.id)))).length;
function state(text){$("scMessage").textContent=text}
function setPanel(next){
 tab=next;
 document.querySelectorAll("#scNav [data-sc-tab]").forEach(b=>b.classList.toggle("active",b.dataset.scTab===next));
 document.querySelectorAll("#soundcloudMain [data-sc-panel]").forEach(p=>p.hidden=p.dataset.scPanel!==next);
 if(next==="stats")renderStats();
 if(next==="accounts")renderSources();
 if(next==="library")renderLibrary();
 if(next==="history")renderHistory()
}
function updateKPIs(){
 const played=historySet(),unheard=library.filter(t=>!played.has(String(t.id)));
 const stats=[["scTotalSources",sources.length],["scReadySources",accountCount()],["scTotalTracks",library.length],["scUnheard",unheard.length],["scPlayedCount",history.length]];
 for(const [id,v]of stats)$(id).textContent=v.toLocaleString("de-CH");
}
function play(track,source){
 const record={...track,sourceUrl:source?.url||"",sourceLabel:source?.label||"Früher importiert",sourceArtist:source?.artist||"",drawnAt:Date.now()};
 history.push(record);
 try{save(K.history,history)}catch(e){history.pop();state("Browserspeicher voll. Bitte zuerst ein Backup exportieren.");return}
 $("scCurrentSource").textContent=record.sourceArtist?(record.sourceArtist+" · "+record.sourceLabel):record.sourceLabel;
 $("scCurrentTrack").textContent=track.title;
 $("scCurrentUploader").textContent=track.artist;
 $("scDirectLink").href=track.url;$("scDirectLink").hidden=false;
 const widget=$("scWidget");widget.hidden=false;
 widget.src="https://w.soundcloud.com/player/?"+new URLSearchParams({url:track.url,auto_play:"false",visual:"false",show_artwork:"true",color:"#ff5500"});
 const cover=$("scCover");cover.hidden=!track.image;if(track.image)cover.src=track.image;
 state("Song gefunden · "+history.length+" SoundCloud-Shuffles bisher.");
 updateKPIs()
}
function chooseSong(forArtist=""){
 const listened=historySet(),single=!!forArtist;
 let options=artistGroups().map(group=>({
  artist:group.artist,
  tracks:[...group.tracks.values()].filter(x=>!listened.has(String(x.track.id)))
 })).filter(x=>x.tracks.length);
 if(single){
  const selected=knownArtist(forArtist);
  if(!selected){state("Wähle zuerst einen Artist aus deiner Spotify-Artist-Liste.");return false}
  options=options.filter(x=>n(x.artist)===n(selected));
  if(!options.length){state("Für "+selected+" sind noch keine ungehörten Songs importiert. Füge im Account-Tab einen oder mehrere SoundCloud-Links hinzu und importiere sie.");return false}
 }else{
  // Same as Spotify: choose uniformly among eligible artists, not by account size.
  const recent=new Set(history.slice(-10).map(t=>n(t.sourceArtist||"")).filter(Boolean));
  const fresh=options.filter(x=>!recent.has(n(x.artist)));
  if(fresh.length)options=fresh;
 }
 if(!options.length){
  state(sources.length?"Keine ungehörten Songs aus zugeordneten Artists. Ordne Accounts einem Artist zu oder importiere weitere Tracks.":"Noch keine SoundCloud-Accounts vorhanden. Unter Accounts & Playlists Links hinzufügen.");
  return false
 }
 const choice=sample(options),found=sample(choice.tracks);
 const src=sample(found.sources);
 play(found.track,{...src,artist:choice.artist});
 return true
}
async function widgetGetTracks(url){
 if(!window.SC?.Widget)throw Error("SoundCloud-Player API nicht verfügbar. Eventuell blockiert ein Adblocker das Script.");
 return new Promise((resolve,reject)=>{
  let settled=false,widget;
  const frame=document.createElement("iframe");
  frame.title="SoundCloud-Quelle lesen";
  frame.style.cssText="position:absolute;width:320px;height:170px;left:-9999px;pointer-events:none";
  frame.src="https://w.soundcloud.com/player/?"+new URLSearchParams({url,auto_play:"false"});
  const finish=(err,result)=>{if(settled)return;settled=true;clearTimeout(timer);frame.remove();err?reject(err):resolve(result)};
  const timer=setTimeout(()=>finish(Error("SoundCloud-Player antwortet nicht (15 Sekunden).")),15000);
  document.body.append(frame);
  try{
   widget=window.SC.Widget(frame);
   widget.bind(window.SC.Widget.Events.READY,()=>widget.getSounds(items=>{
    if(!Array.isArray(items)||!items.length)return finish(Error("Keine öffentlich auslesbaren Tracks."));finish(null,items)
   }));
   widget.bind(window.SC.Widget.Events.ERROR,()=>finish(Error("SoundCloud konnte den Link nicht laden.")));
  }catch(e){finish(e)}
 })
}
async function importSource(source){
 source.status="loading";renderSources();
 try{
  const raw=await widgetGetTracks(source.url);
  const tracks=raw.map(trackObject).filter(Boolean);
  if(!tracks.length)throw Error("Kein öffentlicher Track mit gültigem SoundCloud-Link gefunden.");
  const known=new Set(library.map(t=>String(t.id)));
  const assoc=new Set(source.trackIds||[]);
  let added=0;
  for(const track of tracks){
   if(!known.has(String(track.id))){library.push(track);known.add(String(track.id));added++}
   assoc.add(String(track.id))
  }
  source.trackIds=[...assoc];source.status="ready";source.error="";source.checkedAt=Date.now();
  persist();updateKPIs();renderSources();renderDiscoveryArtist();
  return {count:tracks.length,added}
 }catch(err){
  source.status="failed";source.error=String(err.message||err);source.checkedAt=Date.now();
  try{save(K.sources,sources)}catch{}
  renderSources();
  throw err
 }
}
/* All reads (automatic on link creation, manual retry and shuffle fallback)
   share a single serial queue so widgets do not race for SoundCloud metadata. */
function queueSourceImports(urls){
 for(const url of urls){
  if(sources.some(s=>s.url===url))pendingSourceImports.add(url);
 }
 if(autoImportJob)return autoImportJob;
 if(!pendingSourceImports.size)return Promise.resolve({checked:0,added:0,failed:0});
 const runner=(async()=>{
  let checked=0,added=0,failed=0;
  isImporting=true;stopImport=false;$("scImportAll").disabled=true;
  try{
   while(pendingSourceImports.size){
    if(stopImport){pendingSourceImports.clear();break}
    const url=pendingSourceImports.values().next().value;
    pendingSourceImports.delete(url);
    const source=sources.find(s=>s.url===url);
    if(!source||(source.status==="ready"&&sourceTracks(source).length))continue;
    state("Lade SoundCloud-Songs automatisch: "+source.label+" …");
    try{
     const result=await importSource(source);
     added+=result.added;
    }catch(error){
     failed++;
     console.warn("SoundCloud-Quelle nicht vollständig lesbar:",source.url,error);
    }
    checked++;
   }
   if(checked)state((stopImport?"Import gestoppt · ":"")+checked+" SoundCloud-Links geprüft · "+added+" neue Tracks"+(failed?" · "+failed+" nicht lesbar. Für diese bitte einen Playlist- oder Track-Link versuchen.":" · bereit zum Pool-Shuffle."));
   return {checked,added,failed}
  }finally{
   isImporting=false;$("scImportAll").disabled=false;renderSources();updateKPIs();renderDiscoveryArtist();
  }
 })();
 autoImportJob=runner;
 return runner.finally(()=>{if(autoImportJob===runner)autoImportJob=null});
}
function batchImport(onlyArtist=""){
 const pending=sources.filter(s=>(!onlyArtist||n(s.artist)===n(onlyArtist))&&(s.status!=="ready"||!sourceTracks(s).length));
 return queueSourceImports(pending.map(s=>s.url))
}
function sourceRow(source){
 const div=document.createElement("div");div.className="sc-source-row";
 const info=document.createElement("div");
 const name=document.createElement("strong");name.textContent=source.label;
 const meta=document.createElement("small");
 const count=sourceTracks(source).length;
 meta.textContent=(source.artist||"Nicht zugeordnet")+" · "+source.type+" · "+count+" Songs · "+({ready:"Bereit",failed:"Nicht lesbar",new:"Noch nicht geprüft",loading:"Wird automatisch gelesen"}[source.status]||"Neu");
 if(source.error)meta.title=source.error;
 info.append(name,meta);
 const actions=document.createElement("div");actions.className="sc-source-actions";
 const open=document.createElement("a");open.href=source.url;open.target="_blank";open.rel="noopener noreferrer";open.textContent="Öffnen";
 const imp=document.createElement("button");imp.className="secondary";imp.textContent="Erneut prüfen";imp.disabled=isImporting||source.status==="loading";
 imp.onclick=async()=>{imp.disabled=true;try{await queueSourceImports([source.url])}finally{renderSources()}};
 const assign=document.createElement("button");assign.className="secondary";assign.textContent=source.artist?"Artist: "+source.artist:"Artist zuordnen";
 assign.title="Diesen SoundCloud-Link einem Artist aus deiner Spotify-Liste zuordnen.";
 assign.onclick=()=>{
  const typed=prompt("Artist aus deiner Spotify-Artist-Liste eingeben (leer = Zuordnung entfernen):",source.artist||"");
  if(typed===null)return;
  if(!typed.trim()){source.artist="";save(K.sources,sources);renderSources();updateKPIs();return}
  const match=knownArtist(typed);
  if(!match){state("Artist nicht in deiner Spotify-Liste gefunden: "+typed+". Füge ihn zuerst dort hinzu.");return}
  source.artist=match;save(K.sources,sources);renderSources();updateKPIs();state(source.label+" → "+match+" zugeordnet.");
 };
 const rename=document.createElement("button");rename.className="secondary";rename.textContent="Name";rename.onclick=()=>{let label=prompt("Name für Account/Playlist:",source.label);if(label===null||!label.trim())return;source.label=label.trim().slice(0,100);save(K.sources,sources);renderSources()};
 const remove=document.createElement("button");remove.className="secondary";remove.textContent="×";remove.title="Quelle entfernen; Songs und Verlauf bleiben erhalten.";remove.onclick=()=>{if(!confirm(source.label+" aus den Quellen entfernen? Bereits importierte Songs bleiben in deiner Library."))return;sources=sources.filter(s=>s!==source);save(K.sources,sources);renderSources();updateKPIs()};
 actions.append(open,imp,assign,rename,remove);div.append(info,actions);return div
}
function renderSources(){
 const root=$("scSourcesList");root.replaceChildren();
 const q=n($("scSourceSearch").value),filter=$("scSourceFilter").value;
 let items=sources.filter(s=>n(s.label+" "+s.url+" "+s.artist).includes(q)&&(filter==="all"||(filter==="ready"?sourceTracks(s).length>0:filter==="new"?s.status==="new":s.status==="failed")));
 const mapped=sources.filter(s=>s.artist&&knownArtist(s.artist)).length;
 $("scSourceSummary").textContent=items.length+" von "+sources.length+" Links · "+mapped+" Artists zugeordnet · "+(sources.length-mapped)+" nicht im Shuffle (ohne Zuordnung)";
 for(const s of items.slice(0,250))root.append(sourceRow(s));
 if(items.length>250){let p=document.createElement("p");p.textContent="250 Quellen sichtbar. Suche nach weiteren.";root.append(p)}
}
function renderLibrary(){
 const root=$("scLibraryList");root.replaceChildren();
 const q=n($("scLibrarySearch").value),mode=$("scLibraryFilter").value,heard=historySet();
 const items=library.filter(t=>n(t.title+" "+t.artist).includes(q)&&(mode==="all"||(mode==="heard"?heard.has(String(t.id)):!heard.has(String(t.id)))));
 $("scLibrarySummary").textContent=items.length+" von "+library.length+" Songs";
 for(const t of items.slice().reverse().slice(0,250)){
  const div=document.createElement("div");div.className="sc-track-row";
  const main=document.createElement("div");const title=document.createElement("strong");title.textContent=t.title;
  const sub=document.createElement("small");sub.textContent=t.artist+(heard.has(String(t.id))?" · Bereits gezogen":"");
  main.append(title,sub);
  const link=document.createElement("a");link.href=t.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent="Anhören";
  div.append(main,link);root.append(div)
 }
}
function renderHistory(){
 const root=$("scHistoryList");root.replaceChildren();
 for(const t of history.slice().reverse().slice(0,350)){
  const div=document.createElement("div");div.className="sc-track-row";
  const meta=document.createElement("div");const title=document.createElement("strong");title.textContent=t.title;
  const sub=document.createElement("small");sub.textContent=(t.sourceLabel||t.artist||"SoundCloud")+(t.drawnAt?" · "+new Date(t.drawnAt).toLocaleString("de-CH"):"");
  meta.append(title,sub);const link=document.createElement("a");link.href=t.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent="Anhören";div.append(meta,link);root.append(div)
 }
 $("scHistorySummary").textContent=history.length+" Shuffles · "+new Set(history.map(t=>t.id)).size+" einzigartige Tracks";
}
function statBar(container,entries){
 const root=$(container);root.replaceChildren();
 const pairs=entries.filter(x=>x[1]>0).slice(0,12);
 if(!pairs.length){const p=document.createElement("p");p.textContent="Noch keine Daten.";root.append(p);return}
 const max=Math.max(...pairs.map(x=>x[1]));
 for(const [label,count]of pairs){
  const row=document.createElement("div");row.className="sc-bar-row";
  const name=document.createElement("span");name.textContent=label;name.title=label;
  const track=document.createElement("div");track.className="sc-bar-track";
  const fill=document.createElement("div");fill.className="sc-bar-fill";fill.style.width=Math.max(2,100*count/max)+"%";track.append(fill);
  const num=document.createElement("b");num.textContent=count;
  row.append(name,track,num);root.append(row)
 }
}
function renderStats(){
 const heard=historySet(),time=history.filter(t=>Number.isFinite(t.drawnAt));
 const counts=new Map();for(const t of history){let k=t.sourceLabel||t.sourceUrl||"Frühere Library";counts.set(k,(counts.get(k)||0)+1)}
 statBar("scTopSources",[...counts].sort((a,b)=>b[1]-a[1]));
 const c=[["Tracks insgesamt",library.length],["Noch nicht gezogen",library.filter(t=>!heard.has(String(t.id))).length],["Gezogene Songs",history.length],["Quellen",sources.length],["Artists verlinkt",new Set(sources.map(s=>n(s.artist)).filter(k=>k&&spotifyArtists().some(a=>n(a)===k))).size],["Lesbare Quellen",sources.filter(s=>sourceTracks(s).length).length],["Importfehler",sources.filter(s=>s.status==="failed").length],["Accounts",sources.filter(s=>s.type==="Account").length],["Playlists",sources.filter(s=>s.type==="Playlist").length]];
 const grid=$("scStatsNumbers");grid.replaceChildren();
 for(const [label,value]of c){const card=document.createElement("div");card.className="sc-stat-number";const big=document.createElement("b");big.textContent=value.toLocaleString("de-CH");const sub=document.createElement("small");sub.textContent=label;card.append(big,sub);grid.append(card)}
 statBar("scTrackSourceTypes",[["Accounts",sources.filter(s=>s.type==="Account").length],["Playlists",sources.filter(s=>s.type==="Playlist").length],["Einzelne Tracks",sources.filter(s=>s.type==="Track").length]]);
 const byDay=new Map();for(const item of time){const day=new Date(item.drawnAt).toLocaleDateString("de-CH");byDay.set(day,(byDay.get(day)||0)+1)}
 statBar("scRecentActivity",[...byDay].slice(-10).reverse());
}
function downloadBackup(){
 const data={type:"random-soundcloud-v2",version:2,sources,tracks:library,history,exportedAt:new Date().toISOString()};
 const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
 const a=document.createElement("a");a.href=u;a.download="soundcloud-discovery-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),2000)
}
async function restoreBackup(file){
 const obj=JSON.parse(await file.text());
 if(!obj||!["random-soundcloud-v2","soundcloud-v1"].includes(obj.type)||!Array.isArray(obj.tracks)||!Array.isArray(obj.history))throw Error("Ungültige SoundCloud-Sicherung");
 if(obj.tracks.length>50000||obj.history.length>50000)throw Error("Zu viele Einträge");
 const known=new Set(library.map(t=>String(t.id))),historyKnown=new Set(history.map(t=>String(t.id)));
 let added=0,recovered=0;
 for(const raw of obj.tracks){let t=trackObject(raw);if(t&&!known.has(String(t.id))){library.push(t);known.add(String(t.id));added++}}
 for(const raw of obj.history){let t=trackObject(raw);if(t&&!historyKnown.has(String(t.id))){history.push({...t,sourceLabel:raw.sourceLabel||"",sourceUrl:raw.sourceUrl||""});historyKnown.add(String(t.id));recovered++}}
 for(const raw of Array.isArray(obj.sources)?obj.sources:[]){const url=soundcloudUrl(raw?.url||"");if(url){
  const existing=sources.find(s=>s.url===url);
  if(!existing){const src=newSource(url,raw.label,typeof raw.artist==="string"?knownArtist(raw.artist):"");src.trackIds=Array.isArray(raw.trackIds)?raw.trackIds:[];sources.push(src)}
  else{existing.trackIds=[...new Set([...(existing.trackIds||[]),...(Array.isArray(raw.trackIds)?raw.trackIds:[])])];if(!existing.artist&&typeof raw.artist==="string")existing.artist=knownArtist(raw.artist)}
 }}
 persist();updateKPIs();renderSources();renderHistory();return {added,recovered}
}
function refreshSoundCloudArtists(){
 const candidates=$("scArtistCandidates");
 const names=spotifyArtists();
 candidates.replaceChildren(...names.map(name=>{const opt=document.createElement("option");opt.value=name;return opt}));
 $("scSpotifyArtistCount").textContent=names.length.toLocaleString("de-CH")+" Artists aus dem Spotify-Pool";
 $("scDiscoveryPoolSize").textContent=names.length.toLocaleString("de-CH")+" Artists im Zufallspool";
}
function bind(){
 refreshSoundCloudArtists();
 document.querySelectorAll("#scNav [data-sc-tab]").forEach(button=>button.onclick=()=>{refreshSoundCloudArtists();setPanel(button.dataset.scTab)});
 $("scRoll").onclick=drawDiscoveryArtist;
 $("scPoolRoll").onclick=async()=>{
  $("scPoolRoll").disabled=true;
  try{
   // If links were just assigned, finish their automatic read before shuffling.
   if(autoImportJob)await autoImportJob;
   if(!artistGroups().some(g=>[...g.tracks.values()].some(x=>!historySet().has(String(x.track.id))))){
    const fresh=sources.filter(s=>knownArtist(s.artist)&&s.status==="new");
    if(fresh.length)await queueSourceImports(fresh.map(s=>s.url));
   }
   chooseSong();
  }finally{$("scPoolRoll").disabled=false}
 };
 $("scShuffleCurrentSong").onclick=async()=>{
  if(!selectedDiscoveryArtist)return;
  $("scShuffleCurrentSong").disabled=true;
  try{
   if(autoImportJob)await autoImportJob;
   const fresh=selectedSources().filter(s=>s.status==="new");
   if(fresh.length)await queueSourceImports(fresh.map(s=>s.url));
   chooseSong(selectedDiscoveryArtist);
  }finally{renderDiscoveryArtist()}
 };
 $("scDiscoveryAdd").onclick=async()=>{
  if(!selectedDiscoveryArtist){state("Zuerst einen Artist shufflen.");return}
  const chosen=selectedDiscoveryArtist;
  const result=linkSourcesToArtist(chosen,$("scDiscoveryLinks").value);
  if(!result.error)$("scDiscoveryLinks").value="";
  state(announceLinked(chosen,result));
  if(result.importUrls?.length)await queueSourceImports(result.importUrls);
 };
 $("scImportAll").onclick=()=>batchImport();
 $("scStopImport").onclick=()=>{stopImport=true;state("Stop wird nach der aktuellen Quelle ausgeführt.")};
 $("scAddSources").onclick=async()=>{
  const artist=knownArtist($("scArtistPick").value.trim());
  if(!artist){state("Bitte zuerst einen Artist aus der Spotify-Artist-Liste wählen.");return}
  const result=linkSourcesToArtist(artist,$("scBulkLinks").value);
  if(!result.error)$("scBulkLinks").value="";
  state(announceLinked(artist,result));
  if(result.importUrls?.length)await queueSourceImports(result.importUrls);
 };
 $("scSourceSearch").oninput=renderSources;$("scSourceFilter").onchange=renderSources;
 $("scLibrarySearch").oninput=renderLibrary;$("scLibraryFilter").onchange=renderLibrary;
 $("scSearchSoundCloud").onclick=()=>{const q=$("scSoundcloudSearch").value.trim();if(q)window.open("https://soundcloud.com/search?q="+encodeURIComponent(q),"_blank","noopener")};
 $("scExport").onclick=downloadBackup;
 $("scRestore").onchange=async()=>{const file=$("scRestore").files?.[0];if(!file)return;try{const result=await restoreBackup(file);state(result.added+" Songs und "+result.recovered+" Verlaufseinträge ergänzt; keine vorhandenen Daten ersetzt.")}catch(e){state("Import fehlgeschlagen: "+e.message)}finally{$("scRestore").value=""}};
 const clearSoundCloudHistory=()=>{
  const message=$("scHistoryNotice");
  if(!history.length){
    message.textContent="Der SoundCloud-Verlauf ist bereits leer.";
    state("Der SoundCloud-Verlauf ist bereits leer.");
    return;
  }
  if(!window.confirm("Alle "+history.length+" SoundCloud-Verlaufseinträge wirklich löschen? Die importierten Songs, Accounts und der Spotify-Verlauf bleiben erhalten."))return;
  const previous=history;
  try{
    save(K.history,[]);
    history=[];
    updateKPIs();
    renderHistory();
    renderLibrary();
    renderStats();
    message.textContent=previous.length+" SoundCloud-Verlaufseinträge gelöscht. Du kannst die Songs wieder ziehen.";
    state("SoundCloud-Verlauf gelöscht · "+previous.length+" Einträge. Spotify ist unverändert.");
  }catch(error){
    history=previous;
    message.textContent="Verlauf konnte nicht gelöscht werden: "+error.message;
    state("SoundCloud-Verlauf nicht gelöscht: "+error.message);
  }
 };
 $("scReset").onclick=clearSoundCloudHistory;
 $("scHistoryReset").onclick=clearSoundCloudHistory;
 $("scClearAll").onclick=()=>{
  if(!window.confirm("Wirklich ALLE SoundCloud-Accounts, Quellen, Tracks, Verlauf und Statistiken löschen? Deine Spotify-Daten bleiben erhalten."))return;
  if(!window.confirm("Letzte Bestätigung: SoundCloud komplett von vorne beginnen? Diese Daten können ohne eigenes Backup nicht wiederhergestellt werden."))return;
  try{
   stopImport=true;pendingSourceImports.clear();
   clearAllSoundCloudStorage();
   location.reload();
  }catch(error){state("SoundCloud konnte nicht zurückgesetzt werden: "+error.message)}
 };
 $("scAutoCheck").onclick=async()=>{
  if(!selectedDiscoveryArtist){state("Zuerst einen Artist shufflen.");return}
  if(!selectedSources().length){state("Füge zuerst mindestens einen SoundCloud-Link für "+selectedDiscoveryArtist+" hinzu.");return}
  await batchImport(selectedDiscoveryArtist);
 };
}
bind();updateKPIs();renderSources();renderStats();setPanel("shuffle");renderDiscoveryArtist();
})();
