/* Dedicated worker for CPU-heavy Worldline analysis/synthesis.
 * Terminating the worker cancels an in-flight synchronous WASM call.
 */
"use strict";
importScripts("../assets/worldline/worldline_wasm_api_binary.js", "worldline-dsp.js");

let adapterPromise = null;
function getAdapter() {
  if (!adapterPromise) {
    // importScripts() does not reliably populate Emscripten's scriptDirectory.
    // Resolve the companion .wasm from the worker URL explicitly; otherwise
    // Safari may request /worldline_wasm_api_binary.wasm at the site root and
    // receive the app's HTML fallback instead of the binary module.
    const locateFile = path => new URL("../assets/worldline/" + path, self.location.href).toString();
    adapterPromise = VBSWorldlineDSP.create({ locateFile });
  }
  return adapterPromise;
}
self.addEventListener("message", async event => {
  const message = event.data || {};
  const id = message.id;
  try {
    const adapter = await getAdapter();
    if (message.type === "analyze") {
      const samples = new Float32Array(message.samples);
      const result = adapter.analyze(samples, message.config || {});
      const transfer = [result.f0.buffer, result.spectralEnvelope.buffer, result.aperiodicity.buffer];
      self.postMessage({ id, ok: true, type: "analysis", result: {
        frames: result.frames, bins: result.bins, sampleRate: result.sampleRate,
        hopSize: result.hopSize, fftSize: result.fftSize,
        f0: result.f0.buffer,
        spectralEnvelope: result.spectralEnvelope.buffer,
        aperiodicity: result.aperiodicity.buffer
      } }, transfer);
      return;
    }
    if (message.type === "synthesize") {
      const source = message.features || {};
      const features = {
        frames: source.frames, bins: source.bins,
        sampleRate: source.sampleRate, hopSize: source.hopSize, fftSize: source.fftSize,
        f0: new Float64Array(source.f0),
        spectralEnvelope: new Float64Array(source.spectralEnvelope),
        aperiodicity: new Float64Array(source.aperiodicity)
      };
      const curves = {};
      for (const name of ["gender", "tension", "breathiness", "voicing"]) {
        if (source[name]) curves[name] = new Float64Array(source[name]);
      }
      const pcm = adapter.synthesize(features, curves);
      self.postMessage({ id, ok: true, type: "pcm", pcm: pcm.buffer }, [pcm.buffer]);
      return;
    }
    throw new Error("Unsupported Worldline worker operation: " + String(message.type));
  } catch (error) {
    self.postMessage({ id, ok: false, error: error && error.message ? error.message : String(error) });
  }
});
