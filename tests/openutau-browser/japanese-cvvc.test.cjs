const test = require('node:test');
const assert = require('node:assert/strict');
const { phonemizeJapaneseCvvc } = require('../../openutau-browser/japanese-cvvc.js');

const singer = aliases => ({ otos: aliases.map(alias => ({ alias })), subbanks: [] });
const note = (lyric, duration = 480, extra = {}) => ({ lyric, duration, tone: 60, ...extra });

test('initial CVVC note prefers dash alias', () => {
  const result = phonemizeJapaneseCvvc([note('か')], null, null, singer(['か', '- か']));
  assert.deepEqual(result.phonemes, [{ phoneme: '- か' }]);
});

test('non-initial CVVC note prefers wildcard alias', () => {
  const result = phonemizeJapaneseCvvc([note('か')], note('あ'), null, singer(['か', '* か']));
  assert.equal(result.phonemes[0].phoneme, '* か');
});

test('inserts a VC transition before the next consonant when the oto exists', () => {
  const voice = singer(['- か', 'a ky', 'き']);
  voice.otos.find(o => o.alias === 'き').preutterance = 80;
  const result = phonemizeJapaneseCvvc([note('か', 480)], null, note('き'), voice, { msToTick: ms => ms * 2 });
  assert.equal(result.phonemes.length, 2);
  assert.equal(result.phonemes[1].phoneme, 'a ky');
  assert.equal(result.phonemes[1].position, 320);
});

test('does not insert a VC transition when no matching VC oto exists', () => {
  const result = phonemizeJapaneseCvvc([note('か')], null, note('き'), singer(['- か']));
  assert.equal(result.phonemes.length, 1);
});

test('a phonetic hint bypasses automatic VCV conversion', () => {
  const result = phonemizeJapaneseCvvc([note('か', 480, { phoneticHint: 'ga' })], null, null, singer(['ga', '- ga']));
  assert.equal(result.phonemes[0].phoneme, 'ga');
});
