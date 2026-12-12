/* Phrase-level timing adapter for local OpenUtau-style rendering.
 * Uses oto preutterance to align each phoneme before its note and the
 * following oto overlap to crossfade adjacent phonemes.
 */
(function(root,factory){
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 if(root)root.VBSOpenUtauPhraseTimeline=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
 function createPhraseTimeline(plans,bpm,sampleRate=44100){
  if(!Array.isArray(plans)||!plans.length)throw new TypeError("Phrase plans are required.");
  const tempo=Number(bpm),rate=Number(sampleRate);
  if(!Number.isFinite(tempo)||tempo<=0||!Number.isFinite(rate)||rate<=0)throw new RangeError("Invalid phrase tempo or sample rate.");
  const beatMs=60000/tempo;
  const raw=plans.map((plan,index)=>{
   const noteStart=Math.max(0,Number(plan.start)||0)*beatMs;
   const noteEnd=(Math.max(0,Number(plan.start)||0)+Math.max(.05,Number(plan.beats)||1))*beatMs;
   const preutterance=clamp(Number(plan.row?.preutterance)||0,0,500);
   const cutBefore=!!plan.n?.cutBefore;
   const overlap=clamp(Number(plan.row?.overlap)||0,0,250);
   return {noteStart,noteEnd,startMs:noteStart-preutterance,preutterance,overlap,cutBefore,index};
  });
  const originMs=Math.min(0,...raw.map(x=>x.startMs));
  const items=raw.map((item,index)=>{
   const next=raw[index+1];
   const gapMs=next?next.noteStart-item.noteEnd:Infinity;
   const connected=!!next&&!next.cutBefore&&Math.abs(gapMs)<=50;
   const overlapMs=connected?Math.min(next.overlap,Math.max(0,item.noteEnd-item.noteStart)*.25):0;
   const endMs=connected?Math.max(item.startMs+20,next.startMs+overlapMs):(next?.cutBefore?Math.max(item.startMs+20,next.startMs):item.noteEnd);
   const safeEnd=Math.max(item.startMs+20,endMs);
   return {
    offsetSamples:Math.max(0,Math.round((item.startMs-originMs)*rate/1000)),
    durationMs:safeEnd-item.startMs,
    fadeInMs:index===0||item.cutBefore?Math.min(8,safeEnd-item.startMs):(Math.abs(item.noteStart-raw[index-1].noteEnd)<=50?Math.min(item.overlap,Math.max(0,item.noteEnd-item.noteStart)*.25):Math.min(8,safeEnd-item.startMs)),
    fadeOutMs:overlapMs||Math.min(8,safeEnd-item.startMs),
    overlapMs
   };
  });
  const endMs=Math.max(...raw.map((item,index)=>{
   const next=raw[index+1],gap=next?next.noteStart-item.noteEnd:Infinity;
   return next&&!next.cutBefore&&Math.abs(gap)<=50?Math.max(item.noteEnd,next.startMs+items[index].overlapMs):(next?.cutBefore?Math.max(item.startMs+20,next.startMs):item.noteEnd);
  }));
  return {items,totalSamples:Math.max(1,Math.ceil((endMs-originMs)*rate/1000)),originMs,sampleRate:rate};
 }
 return {createPhraseTimeline};
});
