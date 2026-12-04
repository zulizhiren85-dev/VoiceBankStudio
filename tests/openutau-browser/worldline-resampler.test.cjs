const test = require('node:test');
const assert = require('node:assert/strict');
const { resampleWorldline } = require('../../openutau-browser/worldline-resampler.js');

function makeDsp() {
  let captured = null;
  return {
    get captured() { return captured; },
    async analyze(samples, config) {
      assert.equal(samples.length, 22050);
      assert.equal(config.sampleRate, 44100);
      assert.equal(config.method, 2);
      const frames = 51, bins = 1025;
      return {
        frames, bins, sampleRate: 44100, hopSize: 441, fftSize: 2048,
        f0: new Float64Array(frames).fill(220),
        spectralEnvelope: new Float64Array(frames * bins).fill(0.2),
        aperiodicity: new Float64Array(frames * bins).fill(0.1)
      };
    },
    async synthesize(features, curves) {
      captured = { features, curves };
      return new Float64Array(features.frames * 441).fill(0.2);
    }
  };
}
const item = extra => ({
  offset: 50, cutoff: 20, consonant: 50, durRequired: 200,
  velocity: 100, tone: 69, pitches: new Array(40).fill(0), tempo: 120,
  volume: 100, flags: { P: 0 }, phone: { direct: false }, ...extra
});

test('Worldline resampler preserves duration and applies pitch/expression curves', async () => {
  const dsp = makeDsp();
  const result = await resampleWorldline(new Float32Array(22050).fill(0.1), item({ gender: [0], tension: [0], breathiness: [0], voicing: [100] }), dsp);
  assert.equal(result.sampleRate, 44100);
  assert.equal(result.samples.length, 8820);
  assert.ok(Math.abs(result.samples[0] - 0.2) < 1e-6);
  assert.ok(Math.abs(result.gain - 1) < 1e-9);
  assert.ok(dsp.captured.features.f0.some(value => Math.abs(value - 440) < 0.01));
  for (const name of ['gender', 'tension', 'breathiness', 'voicing']) {
    assert.equal(dsp.captured.curves[name].length, dsp.captured.features.frames);
  }
});

test('Worldline resampler applies volume and direct-phone mute', async () => {
  const dsp = makeDsp();
  const reduced = await resampleWorldline(new Float32Array(22050).fill(0.1), item({ volume: 50 }), dsp);
  assert.ok(Math.abs(reduced.samples[0] - 0.1) < 1e-6);
  const direct = await resampleWorldline(new Float32Array(22050).fill(0.1), item({ phone: { direct: true } }), dsp);
  assert.equal(direct.samples[0], 0);
});

test('Worldline resampler rejects cutoff beyond the source audio', async () => {
  const dsp = makeDsp();
  await assert.rejects(
    resampleWorldline(new Float32Array(22050).fill(0.1), item({ cutoff: -600 }), dsp),
    /cutoff exceeds source duration/
  );
});
