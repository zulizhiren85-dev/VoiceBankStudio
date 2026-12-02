const test = require("node:test");
const assert = require("node:assert/strict");

const { WorldlineWorkerClient } = require("../../openutau-browser/worldline-worker-client.js");

class FakeWorker {
  constructor() {
    this.messages = [];
    FakeWorker.instance = this;
  }
  postMessage(message, transfer) {
    this.messages.push({ message, transfer });
  }
  terminate() {}
}

test("Worldline synthesis transfers temporary copies and preserves cached source arrays", async () => {
  const originalWorker = global.Worker;
  global.Worker = FakeWorker;
  try {
    const client = new WorldlineWorkerClient();
    const f0 = new Float64Array([110, 112]);
    const spectralEnvelope = new Float64Array([1, 2, 3, 4]);
    const aperiodicity = new Float64Array([0.1, 0.2, 0.3, 0.4]);
    const curves = {
      gender: new Float64Array([0, 0]),
      tension: new Float64Array([0, 0]),
      breathiness: new Float64Array([0, 0]),
      voicing: new Float64Array([1, 1])
    };

    const pending = client.synthesize({
      frames: 2, bins: 2, sampleRate: 44100, hopSize: 441, fftSize: 2048,
      f0, spectralEnvelope, aperiodicity
    }, curves);

    const sent = FakeWorker.instance.messages[0];
    assert.equal(sent.message.type, "synthesize");
    assert.notEqual(sent.message.features.f0, f0.buffer);
    assert.notEqual(sent.message.features.spectralEnvelope, spectralEnvelope.buffer);
    assert.notEqual(sent.message.features.aperiodicity, aperiodicity.buffer);
    assert.notEqual(sent.message.features.gender, curves.gender.buffer);
    assert.deepEqual(Array.from(f0), [110, 112]);
    assert.deepEqual(Array.from(spectralEnvelope), [1, 2, 3, 4]);
    assert.deepEqual(Array.from(aperiodicity), [0.1, 0.2, 0.3, 0.4]);
    assert.deepEqual(Array.from(curves.gender), [0, 0]);
    assert.deepEqual(sent.transfer, [
      sent.message.features.f0, sent.message.features.spectralEnvelope,
      sent.message.features.aperiodicity, sent.message.features.gender,
      sent.message.features.tension, sent.message.features.breathiness,
      sent.message.features.voicing
    ]);

    const pcm = new Float64Array([0.25, -0.25]);
    FakeWorker.instance.onmessage({ data: {
      id: sent.message.id, ok: true, type: "pcm", pcm: pcm.buffer
    }});
    assert.deepEqual(Array.from(await pending), [0.25, -0.25]);
  } finally {
    global.Worker = originalWorker;
  }
});

test("Worldline synthesis safely copies a sliced feature view", async () => {
  const originalWorker = global.Worker;
  global.Worker = FakeWorker;
  try {
    const client = new WorldlineWorkerClient();
    const backing = new Float64Array([999, 110, 112, 999]);
    const view = backing.subarray(1, 3);
    const spectralEnvelope = new Float64Array([1, 2, 3, 4]);
    const aperiodicity = new Float64Array([0.1, 0.2, 0.3, 0.4]);
    const pending = client.synthesize({
      frames: 2, bins: 2, sampleRate: 44100, hopSize: 441, fftSize: 2048,
      f0: view, spectralEnvelope, aperiodicity
    });
    const sent = FakeWorker.instance.messages[0];
    assert.notEqual(sent.message.features.f0, backing.buffer);
    assert.deepEqual(Array.from(new Float64Array(sent.message.features.f0)), [110, 112]);
    const pcm = new Float64Array([0]);
    FakeWorker.instance.onmessage({ data: {
      id: sent.message.id, ok: true, type: "pcm", pcm: pcm.buffer
    }});
    await pending;
  } finally {
    global.Worker = originalWorker;
  }
});

test("Worldline synthesis transfers explicitly owned temporary arrays without copying", async () => {
  const originalWorker = global.Worker;
  global.Worker = FakeWorker;
  try {
    const client = new WorldlineWorkerClient();
    const f0 = new Float64Array([110, 112]);
    const spectralEnvelope = new Float64Array([1, 2, 3, 4]);
    const aperiodicity = new Float64Array([0.1, 0.2, 0.3, 0.4]);
    const curves = {
      gender: new Float64Array([0, 0]), tension: new Float64Array([0, 0]),
      breathiness: new Float64Array([0, 0]), voicing: new Float64Array([1, 1])
    };
    const pending = client.synthesize({
      frames: 2, bins: 2, sampleRate: 44100, hopSize: 441, fftSize: 2048,
      f0, spectralEnvelope, aperiodicity, transferOwnership: true
    }, curves);
    const sent = FakeWorker.instance.messages[0];
    assert.equal(sent.message.features.f0, f0.buffer);
    assert.equal(sent.message.features.spectralEnvelope, spectralEnvelope.buffer);
    assert.equal(sent.message.features.aperiodicity, aperiodicity.buffer);
    assert.equal(sent.message.features.gender, curves.gender.buffer);
    assert.equal(sent.transfer[0], f0.buffer);
    const pcm = new Float64Array([0.125]);
    FakeWorker.instance.onmessage({ data: { id: sent.message.id, ok: true, type: "pcm", pcm: pcm.buffer } });
    assert.deepEqual(Array.from(await pending), [0.125]);
  } finally {
    global.Worker = originalWorker;
  }
});
