(() => {
"use strict";
const FORMAT="vbs.chart";
const VERSION=1;
function validate(chart){
 if(!chart||chart.format!==FORMAT||chart.version!==VERSION)throw new Error("未対応のchart形式です。vbs.chart v1を指定してください。");
 if(!chart.tempo||!Number.isFinite(Number(chart.tempo.bpm))||Number(chart.tempo.bpm)<40||Number(chart.tempo.bpm)>240)throw new Error("chartのBPMが不正です。");
 if(!Array.isArray(chart.events)||!chart.events.length)throw new Error("chartに歌唱イベントがありません。");
 let previous=-Infinity;
 for(let i=0;i<chart.events.length;i++){
  const e=chart.events[i],start=Number(e.startSec),duration=Number(e.durationSec);
  if(!e||!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0)throw new Error("chartイベント #"+(i+1)+" の時刻または長さが不正です。");
  if(start<previous)throw new Error("chartイベントは開始時刻順に並べてください。");
  previous=start;
  if(e.kind!=="rest"&&(!String(e.phoneme||"").trim()||!String(e.pitch||"").trim()))throw new Error("chartイベント #"+(i+1)+" に発音または音程がありません。");\n  if(e.kind!=="rest"&&(!String(e.alias||"").trim()))throw new Error("chartイベント #"+(i+1)+" に原音エイリアスがありません。発音を推測せず、chart側で明示してください。");
 }
 return true;
}
function toNotes(chart){
 validate(chart);
 const bpm=Number(chart.tempo.bpm),secondsPerBeat=60/bpm;
 return chart.events.map((e,i)=>({
  id:e.id??i+1,
  lyric:e.kind==="rest"?"":String(e.phoneme),
  pronunciation:e.kind==="rest"?"":String(e.pronunciation||e.phoneme),
  alias:e.alias||undefined,
  pitch:e.pitch||"C4",
  start:Number(e.startSec)/secondsPerBeat,
  beats:Number(e.durationSec)/secondsPerBeat,
  cutBefore:!!e.cutBefore,
  velocity:Number(e.velocity)||100,
  chartEvent:e
 }));
}
async function play(chart,options={}){
 validate(chart);
 const singer=window.VoiceBankStudioVoicebank;
 if(!singer||typeof singer.playNotes!=="function")throw new Error("歌唱エンジンが読み込まれていません。");
 const notes=toNotes(chart);
 return singer.playNotes(notes,{...options,transpose:options.transpose!==undefined?options.transpose:Number(chart.tempo.keyShift)||0,bpm:Number(chart.tempo.bpm),chartVersion:VERSION,chartMode:true});
}
async function load(file){
 const text=typeof file==="string"?file:await file.text();
 const chart=JSON.parse(text);
 validate(chart);
 return chart;
}
window.VBSChartEngine=Object.freeze({format:FORMAT,version:VERSION,validate,toNotes,play,load});
})();