"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const score=require("../../bystander-salamander.json");

test("Bystander Salamander score has a complete, ordered 672-note transcription",()=>{
  assert.equal(score.bpm,110);
  assert.equal(score.meter,"4/4");
  assert.equal(score.keyShift,-5);
  assert.equal(score.notes.length,672);
  const ids=new Set();
  let previousStart=-Infinity;
  for(const note of score.notes){
    assert.ok(Number.isInteger(note.id)&&note.id>0,"note id must be a positive integer");
    assert.ok(!ids.has(note.id),"duplicate note id "+note.id);
    ids.add(note.id);
    assert.match(note.pitch,/^[A-G](?:#|b)?-?\\d+$/,"invalid pitch at note "+note.id);
    assert.ok(typeof note.lyric==="string"&&note.lyric.trim(),"empty lyric at note "+note.id);
    assert.ok(Number.isFinite(note.start)&&note.start>=0,"invalid start at note "+note.id);
    assert.ok(Number.isFinite(note.beats)&&note.beats>0,"invalid duration at note "+note.id);
    assert.ok(note.start>=previousStart,"notes must be time ordered");
    previousStart=note.start;
  }
  assert.equal(score.notes[0].lyric,"ア");
  assert.equal(score.notes[0].start,51.158333);
  assert.equal(score.notes.at(-1).lyric,"ー");
  assert.equal(score.notes.at(-1).start,400.425);
  assert.equal(score.notes.filter(note=>note.cutBefore).length,106);
});

test("Bystander Salamander score has no accidental note overlaps",()=>{
  const notes=score.notes;
  let overlaps=0;
  for(let i=1;i<notes.length;i++){
    const previous=notes[i-1],current=notes[i];
    const overlap=previous.start+previous.beats-current.start;
    if(overlap>0.002)overlaps++;
  }
  assert.equal(overlaps,0,"found unintended note overlaps");
});
