const test = require("node:test");
const assert = require("node:assert/strict");
const { createPhraseTimeline } = require("../../openutau-browser/phrase-timeline.js");

function plans(cutBefore) {
  return [
    { start: 0, beats: 1, row: { preutterance: 0, overlap: 40 }, n: { cutBefore: false } },
    { start: 1, beats: 1, row: { preutterance: 100, overlap: 40 }, n: { cutBefore } },
  ];
}

test("adjacent notes crossfade when the next note is connected", () => {
  const timeline = createPhraseTimeline(plans(false), 120, 44100);
  assert.equal(timeline.items[0].overlapMs, 40);
  assert.ok(timeline.items[0].durationMs > 400);
});

test("cutBefore trims the previous note and disables crossfade", () => {
  const timeline = createPhraseTimeline(plans(true), 120, 44100);
  assert.equal(timeline.items[0].overlapMs, 0);
  assert.equal(timeline.items[0].durationMs, 400);
  assert.ok(timeline.items[0].fadeOutMs <= 8);
  assert.ok(timeline.items[1].fadeInMs <= 8);
});
