const test = require('node:test');
const assert = require('node:assert/strict');
const { phonemizeJapaneseVcv } = require('../../openutau-browser/japanese-vcv.js');
const singer = aliases => ({ otos: aliases.map(alias => ({ alias })), subbanks: [] });
const note = (lyric, tone = 60, extra = {}) => ({ lyric, tone, ...extra });

test('initial note prefers the OpenUtau "- lyric" alias', () => {
  const result = phonemizeJapaneseVcv(note('か'), null, singer(['か', '- か']));
  assert.equal(result.phoneme, '- か');
});
test('previous vowel selects VCV alias before wildcard and CV fallbacks', () => {
  const result = phonemizeJapaneseVcv(note('き'), note('あ'), singer(['a き', '* き', 'き', '- き']));
  assert.equal(result.phoneme, 'a き');
  assert.deepEqual(result.candidates, ['a き', '* き', 'き', '- き']);
});
test('previous small kana is treated as the final Unicode element', () => {
  const result = phonemizeJapaneseVcv(note('さ'), note('きゃ'), singer(['a さ']));
  assert.equal(result.phoneme, 'a さ');
});
test('phonetic hint takes priority over neighbor-derived VCV candidates', () => {
  const result = phonemizeJapaneseVcv(note('か', 60, { phoneticHint: 'が' }), note('あ'), singer(['が', 'a か']));
  assert.equal(result.phoneme, 'が');
  assert.equal(result.source, 'phoneticHint');
});
test('falls back to the original lyric when no alias exists', () => {
  const result = phonemizeJapaneseVcv(note('ぬ'), null, singer([]));
  assert.equal(result.phoneme, 'ぬ');
  assert.equal(result.oto, null);
});
test('uses tone subbank prefix and suffix before plain aliases', () => {
  const voice = { otos: [{ alias: 'C4_a き' }], subbanks: [{ prefix: 'C4_', suffix: '', color: '', tones: [60] }] };
  const result = phonemizeJapaneseVcv(note('き', 60), note('あ'), voice);
  assert.equal(result.phoneme, 'C4_a き');
});

test('alternate alias replaces the plain candidate when both are mapped', () => {
  const voice = { otos: [{ alias: '- か' }, { alias: '- か1' }], subbanks: [] };
  const result = phonemizeJapaneseVcv(note('か', 60, { phonemeAttributes: [{ index: 0, alternate: 1 }] }), null, voice);
  assert.equal(result.phoneme, '- か1');
});
