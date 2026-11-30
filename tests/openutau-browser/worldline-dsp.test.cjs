const test = require('node:test');
const assert = require('node:assert/strict');

function fakeModule() {
  const memory = new ArrayBuffer(4 * 1024 * 1024);
  let next = 16;
  const heapF32 = new Float32Array(memory);
  const heapF64 = new Float64Array(memory);
  const api = {
    HEAPF32: heapF32,
    HEAPF64: heapF64,
    _malloc(bytes) {
      const ptr = next;
      next = (next + bytes + 7) & ~7;
      if (next >= memory.byteLength) return 0;
      return ptr;
    },
    _free() {},
    cwrap(name) {
      if (name === 'vbs_worldline_analysis_frame_capacity') return () => 2;
      if (name === 'vbs_worldline_analyze') return (...args) => {
        const [, , , , fftSize, , f0Ptr, , spPtr, apPtr] = args;
        new Float64Array(memory, f0Ptr, 2).set([220, 0]);
        new Float64Array(memory, spPtr, 2 * (fftSize / 2 + 1)).fill(0.5);
        new Float64Array(memory, apPtr, 2 * (fftSize / 2 + 1)).fill(0.1);
        return 2;
      };
      if (name === 'vbs_worldline_synthesis_sample_capacity') return () => 4;
      if (name === 'vbs_worldline_synthesize_with_curves') return (...args) => {
        const outputPtr = args[11];
        new Float64Array(memory, outputPtr, 4).fill(0.75);
        return 4;
      };
      if (name === 'vbs_worldline_synthesize') return (...args) => {
        const outputPtr = args[7];
        new Float64Array(memory, outputPtr, 4).fill(0.25);
        return 4;
      };
      if (name === 'vbs_worldline_output_capacity') return () => 4;
      if (name === 'vbs_worldline_render_pitch_shift') return (...args) => {
        const outputPtr = args[4];
        new Float64Array(memory, outputPtr, 4).fill(0.5);
        return 4;
      };
      throw new Error('Unexpected cwrap symbol: ' + name);
    }
  };
  return api;
}

test('Worldline DSP adapter copies analysis features and synthesizes PCM', async () => {
  const fake = fakeModule();
  let receivedOptions;
  global.WorldlineApiModule = async options => {
    receivedOptions = options;
    return fake;
  };
  const { create } = require('../../openutau-browser/worldline-dsp.js');
  const locateFile = path => '/assets/worldline/' + path;
  const dsp = await create({ locateFile });
  assert.equal(receivedOptions.locateFile, locateFile);
  const samples = new Float32Array(32).fill(0.1);
  const features = dsp.analyze(samples, { sampleRate: 44100, hopSize: 441, fftSize: 2048 });
  assert.equal(features.frames, 2);
  assert.equal(features.bins, 1025);
  assert.deepEqual([...features.f0], [220, 0]);
  assert.equal(features.spectralEnvelope.length, 2050);
  assert.equal(features.aperiodicity.length, 2050);
  const pcm = dsp.synthesize(features);
  assert.deepEqual([...pcm], [0.25, 0.25, 0.25, 0.25]);
  const curves = {
    gender: new Float64Array([0.5, 0.5]),
    tension: new Float64Array([0.5, 0.5]),
    breathiness: new Float64Array([0.5, 0.5]),
    voicing: new Float64Array([1, 1])
  };
  const curvedPcm = dsp.synthesize(features, curves);
  assert.deepEqual([...curvedPcm], [0.75, 0.75, 0.75, 0.75]);
  const shifted = dsp.renderPitchShift(samples, 69);
  assert.deepEqual([...shifted], [0.5, 0.5, 0.5, 0.5]);
  delete global.WorldlineApiModule;
});


test('Worldline DSP adapter forwards the WASM asset resolver to Emscripten', async () => {
  let receivedOptions;
  const fake = fakeModule();
  global.WorldlineApiModule = async options => {
    receivedOptions = options;
    return fake;
  };
  const { create } = require('../../openutau-browser/worldline-dsp.js');
  const locateFile = path => 'https://example.test/assets/worldline/' + path;
  await create({ locateFile });
  assert.equal(receivedOptions.locateFile('module.wasm'),
    'https://example.test/assets/worldline/module.wasm');
  delete global.WorldlineApiModule;
});
