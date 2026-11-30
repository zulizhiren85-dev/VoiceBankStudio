"use strict";
const assert=require("node:assert/strict");
const {createPhraseTimeline}=require("../../openutau-browser/phrase-timeline.js");
const adjacent=createPhraseTimeline([
 {start:0,beats:1,row:{preutterance:80,overlap:30}},
 {start:1,beats:1,row:{preutterance:80,overlap:30}}
],120);
assert.equal(adjacent.items.length,2);
assert.equal(adjacent.items[0].offsetSamples,0);
assert.equal(adjacent.items[0].durationMs,530);
assert.equal(adjacent.items[0].overlapMs,30);
assert.equal(adjacent.items[1].offsetSamples,22050);
assert.equal(adjacent.items[1].fadeInMs,30);
assert.ok(adjacent.totalSamples>44100);
const separated=createPhraseTimeline([
 {start:0,beats:1,row:{preutterance:40,overlap:20}},
 {start:1.5,beats:1,row:{preutterance:60,overlap:20}}
],120);
assert.equal(separated.items[0].overlapMs,0);
assert.equal(separated.items[0].durationMs,460);
assert.equal(separated.items[1].fadeInMs,20);
assert.ok(separated.items[1].offsetSamples>0);
console.log("phrase timeline tests passed");
