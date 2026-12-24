(() => {
"use strict";
const $=id=>document.getElementById(id);
const state={entries:new Map(),files:new Map(),rows:[],prefixMap:new Map(),audioUrl:null,archive:null};
let rowIndexes=null,currentWorkerPolicy="adaptive";
function resetRowIndexes(){rowIndexes=null;}
function buildRowIndexes(){
 const byAlias=new Map(),byPitchedAlias=new Map(),phonemizerOtos=new Map();
 for(const row of state.rows){
  if(!state.files.has(row.file)&&!state.entries.has(row.file))continue;
  const key=aliasKey(row.alias);
  if(!byAlias.has(key))byAlias.set(key,[]);
  byAlias.get(key).push(row);
  phonemizerOtos.set(row.alias,row);
  const match=String(row.alias||"").match(/^(.*?)([A-G])([#B]?)(-?\d)$/i);
  if(match){
   const base=aliasKey(match[1]);
   if(!byPitchedAlias.has(base))byPitchedAlias.set(base,[]);
   byPitchedAlias.get(base).push({row,root:pitchNumber(match[2]+match[3]+match[4])});
  }
 }
 const subbanks=[...state.prefixMap.entries()].map(([tone,mapped])=>({prefix:mapped.prefix,suffix:mapped.suffix,color:"",tones:[tone]}));
 rowIndexes={byAlias,byPitchedAlias,singer:{otos:phonemizerOtos,subbanks}};
}
function getRowIndexes(){if(!rowIndexes)buildRowIndexes();return rowIndexes;}
function closestRow(rows,midi){
 if(!rows||!rows.length)return null;
 if(rows.length===1)return rows[0].row||rows[0];
 let best=rows[0],bestDistance=Infinity;
 for(const item of rows){
  const row=item.row||item;
  let root=item.root;
  if(root===undefined){
   const match=row.file.match(/(?:^|\/)([A-G])([#B]?)(-?\d)(?:\/|$)/i);
   root=match?pitchNumber(match[1]+match[2]+match[3]):null;
  }
  const distance=midi===null||root===null?Infinity:Math.abs(root-midi);
  if(distance<bestDistance){best=item;bestDistance=distance;}
 }
 return bestDistance===Infinity?(rows[0].row||rows[0]):(best.row||best);
}
const MAX_ARCHIVE=800*1024*1024,MAX_ENTRIES=50000,MAX_TEXT=16*1024*1024;
const VOICEBANK_DB="VoiceBankStudioLocalBanks",VOICEBANK_STORE="banks";
function openVoicebankDB(){
 return new Promise((resolve,reject)=>{
  if(!("indexedDB" in window)){reject(Error("このブラウザでは端末内保存を利用できません。"));return;}
  const request=indexedDB.open(VOICEBANK_DB,1);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(VOICEBANK_STORE))db.createObjectStore(VOICEBANK_STORE);};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||Error("端末内保存を開けません。"));
 });
}
async function saveVoicebankArchive(file){
 if(navigator.storage&&navigator.storage.persist){
  try{await navigator.storage.persist();}catch(_){}
 }
 const db=await openVoicebankDB();
 try{await new Promise((resolve,reject)=>{const tx=db.transaction(VOICEBANK_STORE,"readwrite");tx.objectStore(VOICEBANK_STORE).put({blob:file,name:file.name,type:file.type||"application/zip",lastModified:file.lastModified||0,serverArchiveId:null,savedAt:Date.now()},"active");tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||Error("音源保存に失敗しました。"));tx.onabort=()=>reject(tx.error||Error("音源保存が中断されました。容量不足の可能性があります。"));});}
 finally{db.close();}
}
async function updateSavedServerArchiveId(archiveId){
 const db=await openVoicebankDB();
 try{await new Promise((resolve,reject)=>{const tx=db.transaction(VOICEBANK_STORE,"readwrite"),store=tx.objectStore(VOICEBANK_STORE),request=store.get("active");request.onsuccess=()=>{const record=request.result;if(record){record.serverArchiveId=archiveId||null;store.put(record,"active");}};request.onerror=()=>reject(request.error||Error("保存音源情報を読み込めません。"));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||Error("登録情報の保存に失敗しました。"));tx.onabort=()=>reject(tx.error||Error("登録情報の保存が中断されました。"));});}
 finally{db.close();}
}
async function getSavedServerArchiveId(){
 const record=await getVoicebankArchive();
 return record&&typeof record.serverArchiveId==="string"?record.serverArchiveId:null;
}
async function getVoicebankArchive(){
 const db=await openVoicebankDB();
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction(VOICEBANK_STORE,"readonly"),request=tx.objectStore(VOICEBANK_STORE).get("active");request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>reject(request.error||Error("保存音源を読み込めません。"));});}
 finally{db.close();}
}
async function deleteVoicebankArchive(){
 const db=await openVoicebankDB();
 try{await new Promise((resolve,reject)=>{const tx=db.transaction(VOICEBANK_STORE,"readwrite");tx.objectStore(VOICEBANK_STORE).delete("active");tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||Error("保存音源を削除できません。"));});}
 finally{db.close();}
}
const norm=s=>String(s||"").normalize("NFC").replace(/\\/g,"/").replace(/^\/+/, "");

async function readBlobArrayBuffer(blob,label){
 let lastError=null;
 for(let attempt=0;attempt<2;attempt++){
  try{return await blob.arrayBuffer();}
  catch(error){
   lastError=error;
   if(attempt===0){await new Promise(resolve=>setTimeout(resolve,100));continue;}
  }
 }
 const name=lastError&&lastError.name?lastError.name:"Error";
 const message=lastError&&lastError.message?lastError.message:String(lastError);
 throw new Error(label+"の読み込みに失敗しました ("+name+"): "+message);
}
function parseOto(text,prefix){
 const rows=[],lines=text.replace(/^\uFEFF/,"").split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim();if(!line||line.startsWith(";")||line.startsWith("#"))continue;
  const p=line.split(",");if(p.length<2)continue;
  const eq=p[0].indexOf("="),file=norm((eq>=0?p[0].slice(0,eq):p[0]).trim());
  const alias=(eq>=0?p[0].slice(eq+1):p[1]).trim();
  const base=eq>=0?p.slice(1):p.slice(2),values=base.slice(0,5).map(v=>v.trim()===""?0:Number(v));
  rows.push({alias:alias||file,file:norm(prefix+file),offset:values[0]||0,consonant:values[1]||0,cutoff:values[2]||0,preutterance:values[3]||0,overlap:values[4]||0,line:i+1,valid:values.length===5&&values.every(Number.isFinite)});
 }
 return rows;
}
async function inflateRaw(bytes){
 if(!("DecompressionStream" in window))throw Error("このブラウザはZIP展開機能に未対応です。フォルダ読み込みをお試しください。");
 try{return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();}
 catch(e){throw Error("ZIPの圧縮方式を展開できません。通常のZIP形式か確認してください。");}
}
async function readZip(blob){
 if(blob.size>MAX_ARCHIVE)throw Error("ZIPは800MB以下のものを選択してください。");
 const tail=await readBlobArrayBuffer(blob.slice(Math.max(0,blob.size-65557)),"ZIP末尾・目次"),v=new DataView(tail);let end=-1;
 for(let i=tail.byteLength-22;i>=0;i--)if(v.getUint32(i,true)===0x06054b50){end=i;break;}
 if(end<0)throw Error("ZIPの目次が見つかりません。破損または非対応形式の可能性があります。");
 const count=v.getUint16(end+10,true),size=v.getUint32(end+12,true),offset=v.getUint32(end+16,true);
 if(count===0xffff||size===0xffffffff||offset===0xffffffff)throw Error("64bit ZIPは現在未対応です。");
 if(count>MAX_ENTRIES)throw Error("ファイル数が多すぎます（上限50000件）。");
 const cd=await readBlobArrayBuffer(blob.slice(offset,offset+size),"ZIP中央ディレクトリ"),d=new DataView(cd),b=new Uint8Array(cd),decoder=new TextDecoder("utf-8"),entries=new Map();let p=0,total=0;
 for(let n=0;n<count;n++){
  if(d.getUint32(p,true)!==0x02014b50)throw Error("ZIPの目次データが不正です。");
  const flags=d.getUint16(p+8,true),method=d.getUint16(p+10,true),csize=d.getUint32(p+20,true),usize=d.getUint32(p+24,true),nl=d.getUint16(p+28,true),el=d.getUint16(p+30,true),cl=d.getUint16(p+32,true),local=d.getUint32(p+42,true);
  const nameBytes=b.slice(p+46,p+46+nl);let decodedName;
  if(flags&0x800){decodedName=new TextDecoder("utf-8",{fatal:true}).decode(nameBytes);}
  else{try{decodedName=new TextDecoder("utf-8",{fatal:true}).decode(nameBytes);}catch(_){decodedName=new TextDecoder("shift_jis").decode(nameBytes);}}
  const name=norm(decodedName);
  if(name&&!name.endsWith("/")){
   if(name.split("/").some(x=>x===".."||x==="."))throw Error("不正なファイルパスを含むZIPです。");
   if(flags&1)throw Error("暗号化ZIPには対応していません。");
   if(method!==0&&method!==8)throw Error("未対応の圧縮方式を含んでいます。");
   total+=usize;if(total>1024*1024*1024)throw Error("展開後の合計サイズが1GBを超えます。");
   entries.set(name,{name,method,csize,usize,local});
  }
  p+=46+nl+el+cl;
 }
 return entries;
}
async function zipFile(e){
 const archive=e.archive||state.archive;if(!archive)throw Error("ZIPアーカイブがありません。");const h=await readBlobArrayBuffer(archive.slice(e.local,e.local+30),"ZIPヘッダー "+e.name),d=new DataView(h);
 if(d.getUint32(0,true)!==0x04034b50)throw Error("ZIPファイルの位置情報が不正です。");
 const start=e.local+30+d.getUint16(26,true)+d.getUint16(28,true),compressed=await readBlobArrayBuffer(archive.slice(start,start+e.csize),"ZIP内ファイル "+e.name);
 const result=e.method===0?compressed:await inflateRaw(compressed);
 if(result.byteLength!==e.usize)throw Error("展開サイズが一致しません。ZIPが破損している可能性があります。");
 return new Blob([result]);
}
function render(){
 const root=$("vbRows");root.replaceChildren();const wavCount=state.files.size+[...state.entries.keys()].filter(x=>x.toLowerCase().endsWith(".wav")).length;
 $("vbSummary").textContent="oto.ini項目: "+state.rows.length+"件 / WAV: "+wavCount+"件";
 const frag=document.createDocumentFragment();
 state.rows.slice(0,500).forEach(r=>{
  const el=document.createElement("div");el.className="vb-entry";const info=document.createElement("div"),strong=document.createElement("strong"),small=document.createElement("small");
  strong.textContent=r.alias;small.textContent=r.file+" · offset "+r.offset+" / consonant "+r.consonant+" / cutoff "+r.cutoff+" / preutterance "+r.preutterance+" / overlap "+r.overlap;info.append(strong,small);
  const play=document.createElement("button");play.type="button";play.textContent="▶ 試聴";play.disabled=!state.files.has(r.file)&&!state.entries.has(r.file);play.addEventListener("click",()=>preview(r.file,play));
  const status=document.createElement("span");status.className="vb-state";status.textContent=play.disabled?"WAVなし":(r.valid?"OK":"数値要確認");el.append(info,status,play);frag.append(el);
 });
 root.append(frag);if(state.rows.length>500)$("vbSummary").textContent+=" / 一覧表示は先頭500件（歌唱用エイリアスは全件利用）";
}
async function preview(path,button){
 try{button.disabled=true;button.textContent="準備中…";let blob=state.files.get(path);if(!blob){const e=state.entries.get(path);if(!e)throw Error("WAVが見つかりません");blob=await zipFile(e);}
  if(state.audioUrl)URL.revokeObjectURL(state.audioUrl);state.audioUrl=URL.createObjectURL(blob);const audio=$("vbAudio");audio.src=state.audioUrl;audio.classList.remove("hidden");await audio.play();button.textContent="▶ 再試聴";
 }catch(e){$("vbStatus").textContent="試聴エラー: "+e.message;button.textContent="▶ 試聴";}finally{button.disabled=false;}
}
async function loadFiles(files,mode,options={}){
 if(typeof window!=="undefined")window.voiceBankDetectedPhonemizer=null;
 window.VoiceBankStudioVoicebank?.forceStop?.();decodedCache.clear();resetRowIndexes();state.entries.clear();state.files.clear();state.rows=[];state.prefixMap.clear();state.archive=null;$("vbStatus").textContent="音源を調べています…";$("vbRows").replaceChildren();
 const list=Array.from(files||[]);if(!list.length)throw Error("ファイルが選択されていません。");
 if(mode==="zip"){
  state.archive=list[0];state.entries=new Map();
  for(let archiveIndex=0;archiveIndex<list.length;archiveIndex++){
   const archive=list[archiveIndex],entries=await readZip(archive);
   // Give each selected pitch ZIP its own virtual root. Pitch ZIPs often reuse
   // identical internal paths such as oto.ini and あ.wav; without namespacing,
   // later archives silently overwrite earlier pitch layers.
   for(const e of entries.values()){
    e.archive=archive;
    e.name=norm("__vbs_zip_"+archiveIndex+"/"+e.name);
    state.entries.set(e.name,e);
   }
  }
  const oto=[...state.entries.values()].filter(e=>e.name.toLowerCase().endsWith("oto.ini"));
  if(!oto.length)throw Error("選択したZIP内にoto.iniが見つかりません。外側のまとめZIPではなく、A2/C3など各ピッチの中のZIPを複数選択してください。");
  const readText=async e=>{const raw=await readBlobArrayBuffer(await zipFile(e),"ZIP内テキスト "+e.name);try{return new TextDecoder("utf-8",{fatal:true}).decode(raw);}catch(_){return new TextDecoder("shift_jis").decode(raw);}};
  for(const e of oto){if(e.usize>MAX_TEXT)throw Error("oto.iniが大きすぎます（16MB上限）。");const txt=await readText(e),dir=e.name.slice(0,e.name.lastIndexOf("/")+1);state.rows.push(...parseOto(txt,dir));}
  const pm=[...state.entries.values()].filter(e=>e.name.toLowerCase().endsWith("/prefix.map")||e.name.toLowerCase()==="prefix.map").sort((a,b)=>a.name.length-b.name.length)[0];
  if(pm)parsePrefixMap(await readText(pm));
 }else{
  for(const f of list){const path=norm(f.webkitRelativePath||f.name);if(path.toLowerCase().endsWith(".wav"))state.files.set(path,f);}
  const oto=list.filter(f=>f.name.toLowerCase()==="oto.ini");if(!oto.length)throw Error("選択フォルダ内にoto.iniが見つかりません。音源の一番上のフォルダを選択してください。");
  const readText=async f=>{const raw=await readBlobArrayBuffer(f,"音源テキスト "+(f.webkitRelativePath||f.name));try{return new TextDecoder("utf-8",{fatal:true}).decode(raw);}catch(_){return new TextDecoder("shift_jis").decode(raw);}};
  for(const f of oto){const path=norm(f.webkitRelativePath||f.name),dir=path.slice(0,path.lastIndexOf("/")+1);state.rows.push(...parseOto(await readText(f),dir));}
  const pm=list.filter(f=>f.name.toLowerCase()==="prefix.map").sort((a,b)=>(a.webkitRelativePath||a.name).length-(b.webkitRelativePath||b.name).length)[0];
  if(pm)parsePrefixMap(await readText(pm));
 }
 if(!state.rows.length)throw Error("oto.iniは見つかりましたが、有効な設定行がありません。");
 const usableRows=state.rows.filter(r=>state.files.has(r.file)||state.entries.has(r.file)).length;
 if(!usableRows)throw Error("oto.iniは見つかりましたが、対応するWAVがありません。oto.iniのみのZIPではなく、WAV入りのピッチ別ZIPを選択してください。");
 buildRowIndexes();
 const missing=state.rows.length-usableRows;render();
 $("vbStatus").textContent="読み込み完了！ oto.ini "+state.rows.length+"件 / WAV "+(state.files.size+[...state.entries.keys()].filter(x=>x.toLowerCase().endsWith(".wav")).length)+"件 / WAV欠損参照 "+missing+"件（欠損参照は歌唱候補から除外）。音源データは端末内で処理され、サーバーには送信されません。\n診断コード: 20261202-debug1";
 if(mode==="zip"&&options.persist!==false&&list.length===1){
  $("vbStatus").textContent+="\n端末内ストレージへ音源ZIPを保存しています…";
  try{await saveVoicebankArchive(list[0]);$("vbStatus").textContent+="\n端末内保存完了。次回起動時に自動復元します。";}
  catch(error){$("vbStatus").textContent+="\n端末内保存は未完了（"+error.message+"）。この画面を閉じると再読み込みが必要です。";}
 }
}
$("vbZip").addEventListener("change",async e=>{try{await loadFiles(e.target.files,"zip");}catch(err){$("vbStatus").textContent="読み込みエラー: "+err.message;}e.target.value="";});
$("vbFolder").addEventListener("change",async e=>{try{await loadFiles(e.target.files,"folder");}catch(err){$("vbStatus").textContent="読み込みエラー: "+err.message;}e.target.value="";});
$("vbClear").addEventListener("click",async()=>{
 $("vbClear").disabled=true;
 $("vbStatus").textContent="端末内の保存音源を削除しています…";
 try{
  await deleteVoicebankArchive();
  window.VoiceBankStudioVoicebank?.forceStop?.();decodedCache.clear();resetRowIndexes();state.entries.clear();state.files.clear();state.rows=[];state.prefixMap.clear();state.archive=null;
  if(state.audioUrl)URL.revokeObjectURL(state.audioUrl);
  state.audioUrl=null;$("vbAudio").removeAttribute("src");$("vbAudio").classList.add("hidden");
  $("vbRows").replaceChildren();$("vbSummary").textContent="音源はまだ読み込まれていません。";
  $("vbStatus").textContent="端末内保存データを削除しました。";
 }catch(error){
  $("vbStatus").textContent="端末内保存データの削除に失敗しました: "+error.message;
 }finally{$("vbClear").disabled=false;}
});

const decodedCache=new Map();
const DECODED_CACHE_LIMIT=24*1024*1024;
function getDecodedBuffer(path){
 const value=decodedCache.get(path);
 if(value){decodedCache.delete(path);decodedCache.set(path,value);}
 return value||null;
}
function cacheDecodedBuffer(path,buffer){
 decodedCache.delete(path);decodedCache.set(path,buffer);
 let bytes=0;
 for(const item of decodedCache.values())bytes+=item.length*item.numberOfChannels*4;
 while(bytes>DECODED_CACHE_LIMIT&&decodedCache.size>1){
  const oldestKey=decodedCache.keys().next().value,oldest=decodedCache.get(oldestKey);
  decodedCache.delete(oldestKey);bytes-=oldest.length*oldest.numberOfChannels*4;
 }
}
let synthContext=null,synthSources=[],worldlineClient=null,worldlineSynthesisClients=[],synthesisGeneration=0;
function assertSynthesisActive(runToken){if(runToken!==synthesisGeneration)throw Error("歌唱処理は強制停止されました。");}
function getWorldlineClient(){
 if(!window.VBSWorldlineWorkerClient?.WorldlineWorkerClient)throw Error("端末内WASM音声エンジンが読み込まれていません。ページを再読み込みしてください。");
 if(!worldlineClient)worldlineClient=new window.VBSWorldlineWorkerClient.WorldlineWorkerClient();
 return worldlineClient;
}
// Worker pool grows only when the current device/run can use more parallelism.
function getWorldlineSynthesisClient(index){
 if(!Number.isInteger(index)||index<0||index>=8)throw new RangeError("Unsupported Worldline worker slot.");
 if(index===0)return getWorldlineClient();
 while(worldlineSynthesisClients.length<index){
  worldlineSynthesisClients.push(new window.VBSWorldlineWorkerClient.WorldlineWorkerClient());
 }
 return worldlineSynthesisClients[index-1];
}
function getWorkerLimits(options={}){
 const requested=Math.floor(Number(options.workerCount)||0);
 if(options.workerMode!=="auto"&&requested>=1)return {min:requested,max:requested,fixed:true};
 const cores=Math.max(1,Number(navigator.hardwareConcurrency)||4);
 const memory=Number(navigator.deviceMemory)||0;
 // Safari/iPad may omit deviceMemory; begin with a stronger pool and adapt
 // from measured latency so fast devices can use more parallel workers.
 let max=Math.min(8,Math.max(1,cores-1));
 if(memory>0)max=Math.min(max,memory<=2?1:memory<=4?4:8);
 return {min:1,max};
}
function adjustWorkerCount(current,batchMs,noteCount,limits){
 if(noteCount<=0)return current;
 if(batchMs>3200)return Math.max(limits.min,current-1);
 if(batchMs<1100)return Math.min(limits.max,current+1);
 return Math.min(limits.max,Math.max(limits.min,current));
}
function audioBufferToMono44100(buffer){
 const channels=buffer.numberOfChannels,ratio=buffer.sampleRate/44100,length=Math.max(1,Math.ceil(buffer.length/ratio));
 const source=Array.from({length:channels},(_,i)=>buffer.getChannelData(i)),mono=new Float32Array(length);
 for(let i=0;i<length;i++){
  const pos=i*ratio,lo=Math.min(buffer.length-1,Math.floor(pos)),hi=Math.min(buffer.length-1,lo+1),t=pos-lo;
  let sum=0;for(let c=0;c<channels;c++)sum+=source[c][lo]*(1-t)+source[c][hi]*t;
  mono[i]=sum/channels;
 }
 return mono;
}
function noteHz(p){const m=String(p||"").trim().toUpperCase().match(/^([A-G])([#B]?)(-?\d)$/);if(!m)return 0;const sem={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[m[1]]+(m[2]==="#"?1:m[2]==="B"?-1:0);return 440*Math.pow(2,((Number(m[3])+1)*12+sem-69)/12);}
function vowelOf(s){
 const t=String(s||"").trim().normalize("NFC").toLowerCase();
 if(!t)return "";
 if(t==="ng")return "N";
 const last=t.slice(-1);
 const kana={
  a:"ぁあかがさざただなはばぱまゃやらわァアカガサザタダナハバパマャヤラワ",
  e:"ぇえけげせぜてでねへべぺめれゑェエケゲセゼテデネヘベペメレヱ",
  i:"ぃいきぎしじちぢにひびぴみりゐィイキギシジチヂニヒビピミリヰ",
  o:"ぉおこごそぞとどのほぼぽもょよろをォオコゴソゾトドノホボポモョヨロヲ",
  u:"ぅうくぐすずつづぬふぶぷむゅゆるゔゥウクグスズツヅヌフブプムュユルヴ"
 };
 for(const [v,chars] of Object.entries(kana))if(chars.includes(last))return v;
 if(last==="ん")return "n";
 if(last==="ン")return "N";
 const roman=t.match(/[aiueo]$/);return roman?roman[0]:"";
}
function aliasKey(s){
 return kanaToHiragana(String(s||"").normalize("NFC")).trim().toLowerCase()
  .replaceAll("\t"," ").replaceAll("\r"," ").replaceAll("\n"," ")
  .split(" ").filter(Boolean).join(" ");
}
function pitchNumber(p){
 const m=String(p||"").trim().toUpperCase().match(/^([A-G])([#B]?)(-?\d)$/);if(!m)return null;
 const sem={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[m[1]]+(m[2]==="#"?1:m[2]==="B"?-1:0);
 return (Number(m[3])+1)*12+sem;
}
function parsePrefixMap(text){
 state.prefixMap.clear();
 for(const line of String(text||"").replace(/^\uFEFF/,"").split(/\r?\n/)){
  if(!line.trim()||line.trim().startsWith(";"))continue;
  const fields=line.split("\t");
  const note=(fields[0]||"").trim(),m=note.match(/^([A-G])([#B]?)(-?\d)$/i);
  if(!m)continue;
  const prefix=String(fields[1]||"").trim(),suffix=String(fields[2]||"").trim();
  state.prefixMap.set(pitchNumber(note),{prefix,suffix,note});
 }
}
function kanaToHiragana(value){
  return String(value||"").normalize("NFC").replace(/[ァ-ヶ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0x60));
 }

 function chooseRow(lyric,previous,first,pitch){
  const originalLyric=String(lyric||"").trim().normalize("NFC");
  const originalPrevious=String(previous||"").trim().normalize("NFC");
  lyric=kanaToHiragana(originalLyric);
  previous=kanaToHiragana(originalPrevious);
  const midi=pitchNumber(pitch),browserPhonemizer=window.VBSOpenUtauPhonemizers;
  const indexes=getRowIndexes();
  if(browserPhonemizer&&midi!==null){
   const previousNeighbour=first?null:{lyric:previous};
   const mode=$("phonemizer")?.value||"ja-vcv";
   let phoneme=null;
   if(mode==="ja-cvvc"&&typeof browserPhonemizer.phonemizeJapaneseCvvc==="function"){
    const result=browserPhonemizer.phonemizeJapaneseCvvc([{lyric,tone:midi,duration:480}],previousNeighbour,null,indexes.singer);
    phoneme=result.phonemes?.[0]?.phoneme||null;
   }else if(typeof browserPhonemizer.phonemizeJapaneseVcv==="function"){
    const result=browserPhonemizer.phonemizeJapaneseVcv({lyric,tone:midi},previousNeighbour,indexes.singer);
    phoneme=result.phoneme;
   }
   const exact=phoneme&&indexes.byAlias.get(aliasKey(phoneme))?.[0];
   if(exact)return exact;
  }
  const target=String(lyric||"").trim().normalize("NFC"),prev=vowelOf(previous);
  if(!target)return null;
  const candidates=prev?[prev+" "+target,"* "+target,target,"- "+target,prev+target,prev+"-"+target,prev+"_"+target]:["- "+target,target,"-"+target,"_ "+target,"_"+target];
  const mapped=midi===null?null:state.prefixMap.get(midi),variants=[];
  if(mapped)for(const candidate of candidates)variants.push(mapped.prefix+candidate+mapped.suffix);
  for(const candidate of candidates)variants.push(candidate);
  for(const candidate of variants){
   const rows=indexes.byAlias.get(aliasKey(candidate));
   if(rows&&rows.length)return closestRow(rows,midi);
   const pitched=indexes.byPitchedAlias.get(aliasKey(candidate));
   if(pitched&&pitched.length)return closestRow(pitched,midi);
  }
  return null;
}
async function sampleBuffer(path){
 const cached=getDecodedBuffer(path);if(cached)return cached;
 let blob=state.files.get(path);if(!blob){const entry=state.entries.get(path);if(!entry)throw Error("原音WAVが見つかりません: "+path);blob=await zipFile(entry);}
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("このブラウザは音声合成に対応していません。");
 synthContext=synthContext||new AC();if(synthContext.state==="suspended")await synthContext.resume();
 const raw=await readBlobArrayBuffer(blob,"原音WAV "+path);let buffer;try{buffer=await synthContext.decodeAudioData(raw);}catch(error){throw new Error("原音WAV "+path+" の音声デコードに失敗しました ("+(error&&error.name||"Error")+"): "+(error&&error.message||String(error)));}
 cacheDecodedBuffer(path,buffer);
 return buffer;
}
function noteEdgeEnvelope(index,count,fadeIn,fadeOut){
 if(count<=0)return 0;
 const inProgress=fadeIn<=1?1:Math.max(0,Math.min(1,index/(fadeIn-1)));
 const outProgress=fadeOut<=1?1:Math.max(0,Math.min(1,(count-1-index)/(fadeOut-1)));
 // Sine fade-in + cosine fade-out form an equal-power pair for legato overlaps.
 const value=Math.min(1,Math.sin(inProgress*Math.PI*.5),Math.sin(outProgress*Math.PI*.5));
 return value<1e-12?0:value;
}
function spokenLyricForNote(note,index,ordered){
 const text=String(note.lyric||"").trim().normalize("NFC");
 if(!text)return text;
 if(note.pronunciation)return String(note.pronunciation).trim().normalize("NFC");
 // 長音記号は直前の発音の母音を引き継ぎ、母音だけを伸ばす。
 if(text==="ー"||text==="ｰ"){
  for(let i=index-1;i>=0;i--){
   let previousText=String(ordered[i]?.pronunciation||ordered[i]?.lyric||"").trim().normalize("NFC");
   if(!previousText||/^[っッーｰんン]+$/u.test(previousText))continue;
   // 語末の長音記号も飛ばして、その直前にある実際の母音を拾う。
   previousText=kanaToHiragana(previousText.replace(/[ーｰ]+$/u,""));
   const vowel=vowelOf(previousText);
   const kana={a:"あ",i:"い",u:"う",e:"え",o:"お"}[vowel];
   if(kana)return kana;
  }
  return text;
 }
 // 「っ／ッ」は音源を鳴らさない促音区間として再生ループ側で処理する。
 if(text==="っ"||text==="ッ")return text;
 // 「を」は助詞としての発音が常に「お」。
 if(text==="を")return "お";
 const previous=ordered[index-1];
 const next=ordered[index+1];
 const isPhraseEnd=!next||!!next.cutBefore||
  Math.abs((Number(next.start)||0)-(Number(note.start)||0)-(Number(note.beats)||1))>.05;
 // 「しては」のように、動詞の連用形＋ての後ろに来る「は」は助詞の「わ」。
 if(text==="は"&&previous&&["て","で"].includes(String(previous.lyric||"").trim()))return "わ";
 // フレーズ末尾の単独助詞は「わ」「え」として歌う。
 if(isPhraseEnd&&text==="は")return "わ";
 if(isPhraseEnd&&text==="へ")return "え";
 return text;
}
function rowForNote(note,lyric,previous,first,pitch){
 // chartにaliasが明記されている場合は完全一致で解決し、推測フォールバックを禁止する。
 if(note&&typeof note.alias==="string"&&note.alias.trim()){
  const exact=getRowIndexes().byAlias.get(aliasKey(note.alias))||[];
  return exact.find(row=>row.alias===note.alias.trim())||exact[0]||null;
 }
 return chooseRow(lyric,previous,first,pitch);
}
async function playNotes(notes,options={}){
 const runToken=synthesisGeneration;
 if(!state.rows.length)throw Error("先にUTAU音源を読み込んでください。");
 if(!Array.isArray(notes)||!notes.length)throw Error("曲に音符がありません。");
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("音声再生に対応していません。");
 if(!window.VBSOpenUtauWorldline?.resampleWorldline)throw Error("Worldlineリサンプラーが読み込まれていません。");
 synthContext=synthContext||new AC();await synthContext.resume();assertSynthesisActive(runToken);
 synthSources.forEach(s=>{try{s.stop()}catch(_){}});synthSources=[];
 const transposeRaw=options.transpose!==undefined?Number(options.transpose):Number(options.octave||0)*12;
 const transpose=Math.max(-24,Math.min(24,Number.isFinite(transposeRaw)?Math.round(transposeRaw):0));
 const transposePitch=p=>{const midi=pitchNumber(p);if(midi===null)return p;const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'],value=midi+transpose;return names[((value%12)+12)%12]+(Math.floor(value/12)-1);};
 const ordered=notes.slice().sort((a,b)=>Number(a.start)-Number(b.start)),plans=[],missing=[];let previous="",previousEnd=-Infinity,forceNextCut=false;
 const describeMissing=(note,reason)=>`#${note.id??"?"}「${String(note.lyric??"").trim()||"（空欄）"}」 ${note.pitch||"音程不明"}：${reason}`;
 for(let noteIndex=0;noteIndex<ordered.length;noteIndex++){
  const n=ordered[noteIndex],start=Math.max(0,Number(n.start)||0),beats=Math.max(.05,Number(n.beats)||1);
  const rawLyric=String(n.lyric||"").normalize("NFC").replace(/[\\s　]/gu,"");
  // 空欄・空白だけの音符は休符として扱い、前後の発音を接続しない。
  if(!rawLyric){previous="";previousEnd=start+beats;forceNextCut=true;continue;}
  const normalizedLyric=kanaToHiragana(rawLyric);
  // 小さい「っ」は原音を検索せず、音符の時間だけを無音として確保する。
  if(/^っ+$/u.test(normalizedLyric)&&!(options.chartMode&&n.alias)){
   previous="";previousEnd=start+beats;forceNextCut=true;continue;
  }
  // 長音記号は独立した原音を検索しない。直前の発音を同じ音程で伸ばす。
  const playPitch=transposePitch(n.pitch);
  const isLongVowel=/^[ーｰ]+$/u.test(rawLyric);
  const first=!!n.cutBefore||start-previousEnd>.2||forceNextCut;
  if(isLongVowel){
   const spokenLyric=spokenLyricForNote(n,noteIndex,ordered);
   const prior=plans[plans.length-1];
   // 同じ音程・隙間なしなら前の母音を延長。音程が変わる長音は、
   // 直前の母音を新しい音程で別プランとして必ず発音する。
   if(prior&&!first&&Math.abs((prior.start+prior.beats)-start)<.08&&pitchNumber(prior.playPitch)===pitchNumber(playPitch)){
    prior.beats+=beats;
    prior.n.beats=(Number(prior.n.beats)||1)+beats;
   }else{
    const row=rowForNote(n,spokenLyric,first?"":previous,first,playPitch);
    if(!row||!row.valid){missing.push(describeMissing(n,"長音の母音に対応する原音なし"));}
    else if(state.files.has(row.file)||state.entries.has(row.file))plans.push({n,row,start,beats,playPitch});
    else missing.push(describeMissing(n,"対応するWAVを読み込めない"));
   }
   previous=spokenLyric;
   previousEnd=start+beats;
   forceNextCut=false;
   continue;
  }
  const spokenLyric=spokenLyricForNote(n,noteIndex,ordered);
  const row=rowForNote(n,spokenLyric,first?"":previous,first,playPitch);
  previous=spokenLyric;
  previousEnd=start+beats;
  forceNextCut=false;
  if(!row||!row.valid){missing.push(describeMissing(n,"対応する原音エイリアスなし"));continue;}
  if(state.files.has(row.file)||state.entries.has(row.file))plans.push({n,row,start,beats,playPitch});
  else missing.push(describeMissing(n,"対応するWAVを読み込めない"));
 }
 if(missing.length)throw Error("対応する原音が見つからない音符があります：\n"+[...new Set(missing)].slice(0,8).join("\n"));
 if(!plans.length)throw Error("再生できる原音がありません。");
 const bpm=Math.max(40,Math.min(240,Number(options.bpm)||120)),unit=60/bpm;
 const volume=Math.max(0,Math.min(100,Number(options.volume??35)))/100*.65;
 const invalidPitch=plans.filter(p=>pitchNumber(p.playPitch)===null);
 if(invalidPitch.length)throw Error("音程の形式を確認してください。例：C4 / D#4 / F#3");
 const client=getWorldlineClient();
 const featuresByPath=new Map(),monoByPath=new Map(),lastUse=new Map(),aliases=[];
 plans.forEach((plan,index)=>lastUse.set(plan.row.file,index));
 const timeline=window.VBSOpenUtauPhraseTimeline?.createPhraseTimeline(plans,bpm,44100);
 if(!timeline)throw Error("フレーズタイミング処理が読み込まれていません。ページを再読み込みしてください。");
 const mix=new Float32Array(timeline.totalSamples);
 const clock=()=>typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():Date.now();
 const renderStarted=clock();
 const timingStats={decodeMs:0,analysisMs:0,synthesisMs:0,mixMs:0,finalizeMs:0,maxNoteMs:0};
 const progress=typeof options.onProgress==="function"?options.onProgress:null;
 const workerLimits=getWorkerLimits(options);
 currentWorkerPolicy=workerLimits.fixed?"fixed":"adaptive";
 let parallelism=workerLimits.fixed?workerLimits.max:Math.min(workerLimits.max,Math.max(1,Math.min(4,plans.length)));
 let maxWorkersUsed=parallelism;
 if(progress){try{progress({completed:0,total:plans.length,stage:"start",workers:parallelism,maxWorkers:workerLimits.max});}catch(_){}}

 // Synthesize independent notes concurrently. Adapt the pool between batches
 // from observed latency; mixing always follows chart order for deterministic output.
 for(let batchStart=0;batchStart<plans.length;){
  assertSynthesisActive(runToken);
  const batch=[];
  const batchSize=Math.min(parallelism,plans.length-batchStart);
  const batchPlans=Array.from({length:batchSize},(_,slot)=>({planIndex:batchStart+slot,plan:plans[batchStart+slot]}));
  // Prepare distinct source WAVs concurrently instead of serial decode/analyze.
  const neededByPath=new Map();
  for(const item of batchPlans)if(!neededByPath.has(item.plan.row.file))neededByPath.set(item.plan.row.file,item);
  await Promise.all([...neededByPath.entries()].map(async([path,item])=>{
   if(monoByPath.has(path)&&featuresByPath.has(path))return;
   const decodeStarted=clock();
   const buffer=await sampleBuffer(path);
   const mono=audioBufferToMono44100(buffer);
   timingStats.decodeMs+=clock()-decodeStarted;
   monoByPath.set(path,mono);
   // Analysis previously went through one coordinator worker, serializing the
   // heaviest stage. Use the note's synthesis worker for independent analyses.
   const slot=batchPlans.findIndex(candidate=>candidate.planIndex===item.planIndex);
   const worker=getWorldlineSynthesisClient(Math.max(0,slot));
   const analyzeStarted=clock();
   const features=await worker.analyze(mono,{sampleRate:44100,hopSize:441,fftSize:2048,method:2});
   timingStats.analysisMs+=clock()-analyzeStarted;
   featuresByPath.set(path,features);
  }));
  for(const {planIndex,plan} of batchPlans){
   const {row,n,playPitch}=plan;
   const slot=batchPlans.findIndex(candidate=>candidate.planIndex===planIndex);
   batch.push({planIndex,plan,row,n,playPitch,worker:getWorldlineSynthesisClient(Math.max(0,slot)),mono:monoByPath.get(row.file),features:featuresByPath.get(row.file),timing:timeline.items[planIndex]});
  }
  const synthesisBatchStarted=clock();
  const results=await Promise.all(batch.map(async(entry,slot)=>{
   const {row,n,playPitch,mono,features,timing}=entry;
   const duration=Math.max(.02,timing.durationMs/1000),midi=pitchNumber(playPitch);
   const worker=entry.worker||getWorldlineSynthesisClient(slot);
   const started=clock();
   const result=await window.VBSOpenUtauWorldline.resampleWorldline(
    mono,
    {offset:row.offset,cutoff:row.cutoff,consonant:row.consonant,
     durRequired:duration*1000,velocity:Number(n.velocity)||100,tone:midi,
     pitches:Array(2).fill(0),tempo:bpm,volume:100,flags:{P:86},
     phone:{direct:false}},
    {analyze:async()=>features,synthesize:(f,curves)=>worker.synthesize(f,curves)}
   );
   return {entry,result,noteMs:clock()-started};
  }));
  for(const {entry,result,noteMs} of results){
   assertSynthesisActive(runToken);
   const {planIndex,plan,row,timing}=entry;
   const duration=Math.max(.02,timing.durationMs/1000);
   timingStats.synthesisMs+=noteMs;
   timingStats.maxNoteMs=Math.max(timingStats.maxNoteMs,noteMs);
   const mixStarted=clock();
   const offset=timing.offsetSamples;
   const count=Math.min(result.samples.length,mix.length-offset);
   const fadeIn=Math.max(1,Math.round(Math.min(timing.fadeInMs/1000,duration*.2)*44100));
   const fadeOut=Math.max(1,Math.round(Math.min(timing.fadeOutMs/1000,duration*.2)*44100));
   for(let i=0;i<count;i++){
    const envelope=noteEdgeEnvelope(i,count,fadeIn,fadeOut);
    mix[offset+i]+=result.samples[i]*volume*envelope;
   }
   timingStats.mixMs+=clock()-mixStarted;
   aliases.push(row.alias);
   if(lastUse.get(row.file)===planIndex){
    featuresByPath.delete(row.file);
    monoByPath.delete(row.file);
    decodedCache.delete(row.file);
   }
  }
  const completed=Math.min(batchStart+batch.length,plans.length);
  const batchMs=clock()-synthesisBatchStarted;
  if(!workerLimits.fixed)parallelism=adjustWorkerCount(parallelism,batchMs,batch.length,workerLimits);
  maxWorkersUsed=Math.max(maxWorkersUsed,batch.length,parallelism);
  if(progress){
   try{progress({completed,total:plans.length,stage:"synthesis",elapsedMs:clock()-renderStarted,synthesisMs:timingStats.synthesisMs,workers:batch.length,nextWorkers:parallelism,maxWorkers:maxWorkersUsed});}catch(_){}
  }
  batchStart=completed;
 }
 const finalizeStarted=clock();
 for(let i=0;i<mix.length;i++)mix[i]=Math.max(-1,Math.min(1,mix[i]));
 const audio=synthContext.createBuffer(1,mix.length,44100);
 audio.copyToChannel(mix,0);
 const source=synthContext.createBufferSource();source.buffer=audio;
 source.connect(synthContext.destination);
 source.start(synthContext.currentTime+.12);synthSources.push(source);
 timingStats.finalizeMs=clock()-finalizeStarted;
 timingStats.totalMs=clock()-renderStarted;
 timingStats.averageNoteMs=timingStats.synthesisMs/Math.max(1,plans.length);
 timingStats.maxWorkersUsed=maxWorkersUsed;
 timingStats.finalWorkerCount=parallelism;
 return {scheduled:aliases.length,aliases,engine:"独自処理",samples:mix,sampleRate:44100,performance:timingStats};
}
function stopPlayback(){synthSources.forEach(s=>{try{s.stop()}catch(_){}});synthSources=[];}
function forceStopSinging(){
 synthesisGeneration++;
 stopPlayback();
 for(const worker of [worldlineClient,...worldlineSynthesisClients]){if(worker){try{worker.terminate("歌唱処理を強制停止しました。");}catch(_){}}}
 worldlineClient=null;worldlineSynthesisClients=[];
}
window.VoiceBankStudioVoicebank={isReady:()=>state.rows.length>0,getArchiveFile:()=>state.archive,getAliases:()=>state.rows.map(row=>row.alias),playNotes,stopPlayback,forceStop:forceStopSinging,noteEdgeEnvelope,setSavedServerArchiveId:updateSavedServerArchiveId,getSavedServerArchiveId,getStatus:()=>({scriptVersion:"20261204-chart-worker-control1",otoEntries:state.rows.length,prefixMapEntries:state.prefixMap.size,zipLoaded:!!state.archive,workerActive:!!(worldlineClient||worldlineSynthesisClients.length),workerCount:Number(!!worldlineClient)+worldlineSynthesisClients.length,workerPending:(worldlineClient?.pending?.size||0)+worldlineSynthesisClients.reduce((sum,w)=>sum+(w?.pending?.size||0),0),workerPolicy:currentWorkerPolicy})};
(async()=>{
 try{
  const saved=await getVoicebankArchive();if(!saved||!saved.blob||!saved.blob.size)return;
  if(state.rows.length)return;
  $("vbStatus").textContent="端末内に保存されたUTAU音源を復元しています…";
  const file=new File([saved.blob],saved.name||"saved-voicebank.zip",{type:saved.type||"application/zip",lastModified:saved.lastModified||0});
  await loadFiles([file],"zip",{persist:false});
  $("vbStatus").textContent+="\n保存済み音源を復元しました。再アップロードは不要です。";
 }catch(error){$("vbStatus").textContent="保存済み音源の自動復元に失敗しました: "+error.message+"。必要ならZIPを再選択してください。";}
})();

})();