const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("voicebank.js", "utf8");
const start = source.indexOf("function spokenLyricForNote");
const end = source.indexOf("\nasync function playNotes", start);
if (start < 0 || end < 0) throw new Error("spokenLyricForNote was not found");
const spokenLyricForNote = vm.runInNewContext(
  source.slice(start, end) + "; spokenLyricForNote"
);

test("particle は after て is pronounced わ", () => {
  const notes = [{ lyric: "て", start: 0, beats: 1 }, { lyric: "は", start: 1, beats: 1 }];
  assert.equal(spokenLyricForNote(notes[1], 1, notes), "わ");
});

test("particle を is pronounced お", () => {
  const notes = [{ lyric: "を", start: 0, beats: 1 }];
  assert.equal(spokenLyricForNote(notes[0], 0, notes), "お");
});

test("は inside a word is preserved", () => {
  const notes = [{ lyric: "は", start: 0, beats: 1 }, { lyric: "な", start: 1, beats: 1 }];
  assert.equal(spokenLyricForNote(notes[0], 0, notes), "は");
});

test("explicit pronunciation override wins", () => {
  const notes = [{ lyric: "は", pronunciation: "わ", start: 0, beats: 1 }];
  assert.equal(spokenLyricForNote(notes[0], 0, notes), "わ");
});
