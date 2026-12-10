/* SoundCloud Account Discovery: compact, API-free search/navigation + local bookmarks. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const BOOKMARKS_KEY="scDiscoveryAccountsV1";
const MIGRATION_KEY="scDiscoveryMigratedSources20261210V1";
const QUERY_KEY="scDiscoveryLastQueryV1";
const read=(key,fallback)=>{try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw)}catch{return fallback}};
const save=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
const norm=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const clean=value=>String(value??"").trim().slice(0,160);
const banned=new Set(["search","discover","stream","you","upload","charts","settings","pro","premium","terms-of-use","pages","help","library","signin","login","home","genres","tags","feed","explore"]);
function parseProfile(raw){
 if(typeof raw!=="string")return null;
 try{
  const u=new URL(raw.trim());
  if(!["https:","http:"].includes(u.protocol))return null;
  if(!["soundcloud.com","www.soundcloud.com","m.soundcloud.com"].includes(u.hostname.toLowerCase()))return null;
  const segments=u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if(!segments.length||banned.has(segments[0].toLowerCase()))return null;
  const slug=segments[0];
  if(slug.length>100||/[\s/?#]/.test(slug))return null;
  return {url:"https://soundcloud.com/"+encodeURIComponent(slug),slug,detail:segments.length>1};
 }catch{return null}
}
function searchUrl(kind,query){
 const q=clean(query);
 if(!q)return null;
 if(kind==="accounts")return "https://soundcloud.com/search/people?q="+encodeURIComponent(q);
 if(kind==="archives")return "https://soundcloud.com/search/people?q="+encodeURIComponent(q+" archive");
 if(kind==="unreleased")return "https://soundcloud.com/search/sounds?q="+encodeURIComponent(q+" unreleased");
 if(kind==="playlists")return "https://soundcloud.com/search/sets?q="+encodeURIComponent(q);
 if(kind==="reuploads")return "https://soundcloud.com/search/sounds?q="+encodeURIComponent(q+" reupload");
 return null
}
let bookmarks=Array.isArray(read(BOOKMARKS_KEY,[]))?read(BOOKMARKS_KEY,[]):[];
bookmarks=bookmarks.filter(x=>x&&typeof x==="object"&&parseProfile(x.url)).map(x=>{
 const profile=parseProfile(x.url);
 return {url:profile.url,name:clean(x.name)||profile.slug,tag:clean(x.tag)||"",savedAt:Number(x.savedAt)||Date.now()}
});
bookmarks=[...new Map(bookmarks.map(x=>[norm(x.url),x])).values()];
/* Preserve links from the prior SoundCloud account-based generator once.
   Existing SoundCloud history/library/source data remains untouched. */
if(!read(MIGRATION_KEY,false)){
 const previous=read("scSourcesV2",[]);
 let imported=0;
 if(Array.isArray(previous))for(const entry of previous){
  const profile=parseProfile(entry?.url);
  if(!profile||bookmarks.some(x=>norm(x.url)===norm(profile.url)))continue;
  bookmarks.push({url:profile.url,name:profile.slug.replace(/[-_]+/g," "),tag:clean(entry.artist)||"",savedAt:Date.now()});
  imported++;
 }
 try{save(BOOKMARKS_KEY,bookmarks);save(MIGRATION_KEY,true)}catch(e){console.warn("SoundCloud profile migration",e)}
 if(imported)console.info("SoundCloud accounts kept:",imported)
}
const textNode=(tag,text,className="")=>{
 const el=document.createElement(tag);el.textContent=text;
 if(className)el.className=className;
 return el
};
const link=(label,url,cls="")=>{
 const el=document.createElement("a");el.href=url;el.target="_blank";el.rel="noopener noreferrer";el.textContent=label;
 if(cls)el.className=cls;
 return el
};
function status(value){$("scFindStatus").textContent=value}
function updateCounts(){
 $("scSavedCount").textContent=bookmarks.length.toLocaleString("de-CH");
}
function render(){
 const root=$("scSavedAccounts");root.replaceChildren();
 const needle=norm($("scSavedFilter").value);
 const items=bookmarks.filter(x=>norm(x.name+" "+x.tag+" "+x.url).includes(needle)).slice().sort((a,b)=>b.savedAt-a.savedAt);
 updateCounts();
 if(!items.length){root.append(textNode("p",bookmarks.length?"Keine passenden Profile.":"Noch keine Accounts gespeichert.","sc-empty"));return}
 for(const item of items){
  const row=document.createElement("div");row.className="sc-discovery-row";
  const meta=document.createElement("div");meta.className="sc-discovery-meta";
  meta.append(textNode("strong",item.name),textNode("small",item.tag?item.tag+" · "+item.url:item.url));
  const actions=document.createElement("div");actions.className="sc-discovery-actions";
  const followingUrl=item.url+"/following",likesUrl=item.url+"/likes",repostsUrl=item.url+"/reposts";
  actions.append(link("Profil",item.url,"sc-discovery-primary"),
    link("Following",followingUrl),
    link("Likes",likesUrl),
    link("Reposts",repostsUrl));
  const archive=link("Archive suchen",searchUrl("archives",item.tag||item.name));actions.append(archive);
  const remove=document.createElement("button");remove.type="button";remove.className="secondary sc-remove";remove.title="Account aus deiner Merkliste entfernen";remove.textContent="×";
  remove.addEventListener("click",()=>{
   if(!confirm(item.name+" aus deiner SoundCloud-Merkliste entfernen?"))return;
   bookmarks=bookmarks.filter(x=>norm(x.url)!==norm(item.url));
   save(BOOKMARKS_KEY,bookmarks);render();status("Account aus der Merkliste entfernt.");
  });
  actions.append(remove);row.append(meta,actions);root.append(row)
 }
}
function openSearch(kind){
 const query=clean($("scFindQuery").value);
 if(!query){status("Gib zuerst einen Artist, ein Kollektiv oder einen Szenenamen ein.");$("scFindQuery").focus();return}
 const url=searchUrl(kind,query);
 if(!url)return;
 try{save(QUERY_KEY,query)}catch{}
 window.open(url,"_blank","noopener,noreferrer");
 status("Suche auf SoundCloud geöffnet: "+query+". Gute Accounts kannst du unten mit ihrem Profil-Link speichern.")
}
function addBookmark(){
 const raw=$("scSaveProfileLink").value.trim();
 const profile=parseProfile(raw);
 if(!profile){status("Bitte einen vollständigen SoundCloud-Profil-Link einfügen (soundcloud.com/username).");return}
 if(bookmarks.some(x=>norm(x.url)===norm(profile.url))){status("Dieser SoundCloud-Account ist bereits gespeichert.");return}
 const title=clean($("scSaveProfileName").value)||profile.slug.replace(/[-_]+/g," ");
 const tag=clean($("scFindQuery").value);
 const record={url:profile.url,name:title,tag,savedAt:Date.now()};
 try{save(BOOKMARKS_KEY,[...bookmarks,record])}catch(e){status("Konnte nicht speichern: "+e.message);return}
 bookmarks.push(record);$("scSaveProfileLink").value="";$("scSaveProfileName").value="";
 render();
 status(title+" gespeichert. Über Following, Likes und Reposts kannst du von dort weitere Accounts entdecken.")
}
for(const button of document.querySelectorAll("[data-sc-search]")){
 button.addEventListener("click",()=>openSearch(button.dataset.scSearch));
}
$("scFindQuery").value=clean(read(QUERY_KEY,""));
$("scFindQuery").addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();openSearch("accounts")}});
for(const chip of document.querySelectorAll("[data-sc-seed]")){
 chip.addEventListener("click",()=>{$("scFindQuery").value=chip.dataset.scSeed;$("scFindQuery").focus()});
}
$("scSaveProfile").addEventListener("click",addBookmark);
$("scSaveProfileLink").addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();addBookmark()}});
$("scSavedFilter").addEventListener("input",render);
$("scExportAccounts").addEventListener("click",()=>{
 const doc={type:"soundcloud-account-discovery-v1",exportedAt:new Date().toISOString(),accounts:bookmarks};
 const blob=new Blob([JSON.stringify(doc,null,2)],{type:"application/json"});
 const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="soundcloud-accounts.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
});
$("scImportAccounts").addEventListener("change",async()=>{
 const file=$("scImportAccounts").files?.[0];if(!file)return;
 try{
  const doc=JSON.parse(await file.text());
  if(doc?.type!=="soundcloud-account-discovery-v1"||!Array.isArray(doc.accounts)||doc.accounts.length>10000)throw Error("Keine gültige SoundCloud-Account-Sicherung.");
  let added=0;
  for(const old of doc.accounts){
   const profile=parseProfile(old?.url);if(!profile||bookmarks.some(x=>norm(x.url)===norm(profile.url)))continue;
   bookmarks.push({url:profile.url,name:clean(old.name)||profile.slug,tag:clean(old.tag)||"",savedAt:Number(old.savedAt)||Date.now()});added++;
  }
  save(BOOKMARKS_KEY,bookmarks);render();status(added+" Accounts aus Backup hinzugefügt.")
 }catch(e){status("Backup nicht importiert: "+e.message)}
 finally{$("scImportAccounts").value=""}
});
render();
})();
