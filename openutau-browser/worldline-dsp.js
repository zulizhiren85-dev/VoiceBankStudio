/* Thin browser adapter for the upstream Worldline WASM C ABI.
 * The caller owns PCM/feature buffers; every WASM allocation is released per call.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VBSWorldlineDSP = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  let modulePromise = null;
  async function getModule(options = {}) {
    if (typeof root.WorldlineApiModule !== "function") {
      throw new Error("Worldline WASM API module is not loaded.");
    }
    if (!modulePromise) {
      modulePromise = root.WorldlineApiModule(options).catch(error => {
        modulePromise = null;
        throw error;
      });
    }
    return modulePromise;
  }
  function alloc(module, bytes, owned) {
    const ptr = module._malloc(bytes);
    if (!ptr) throw new Error("Worldline WASM memory allocation failed.");
    owned.push(ptr);
    return ptr;
  }
  function release(module, owned) {
    for (let i = owned.length - 1; i >= 0; i--) module._free(owned[i]);
  }
  async function create(options = {}) {
    const module = await getModule(options);
    const analysisCapacity = module.cwrap("vbs_worldline_analysis_frame_capacity", "number",
      ["number", "number", "number", "number", "number"]);
    const analyzeCall = module.cwrap("vbs_worldline_analyze", "number",
      ["number", "number", "number", "number", "number", "number",
       "number", "number", "number", "number", "number"]);
    const synthesisCapacity = module.cwrap("vbs_worldline_synthesis_sample_capacity", "number",
      ["number", "number", "number"]);
    const synthesizeCall = module.cwrap("vbs_worldline_synthesize", "number",
      ["number", "number", "number", "number", "number", "number", "number", "number", "number"]);
    const synthesizeCurvesCall = module.cwrap("vbs_worldline_synthesize_with_curves", "number",
      ["number", "number", "number", "number", "number", "number", "number", "number",
       "number", "number", "number", "number", "number"]);
    const pitchShiftCall = module.cwrap("vbs_worldline_render_pitch_shift", "number",
      ["number", "number", "number", "number", "number", "number"]);

    function analyze(samples, config = {}) {
      if (!(samples instanceof Float32Array) || !samples.length) {
        throw new TypeError("samples must be a non-empty Float32Array.");
      }
      const sampleRate = Number(config.sampleRate || 44100);
      const hopSize = Number(config.hopSize || 441);
      const fftSize = Number(config.fftSize || 2048);
      const method = Number(config.method ?? 0);
      const capacity = analysisCapacity(samples.length, sampleRate, hopSize, fftSize, method);
      if (!capacity) throw new Error("Worldline returned an invalid analysis frame capacity.");
      const bins = fftSize / 2 + 1;
      const owned = [];
      try {
        const inputPtr = alloc(module, samples.length * 4, owned);
        const f0Ptr = alloc(module, capacity * 8, owned);
        const spPtr = alloc(module, capacity * bins * 8, owned);
        const apPtr = alloc(module, capacity * bins * 8, owned);
        new Float32Array(module.HEAPF32.buffer, inputPtr, samples.length).set(samples);
        const frames = analyzeCall(inputPtr, samples.length, sampleRate, hopSize, fftSize,
          method, f0Ptr, capacity, spPtr, apPtr, capacity * bins);
        if (frames <= 0 || frames > capacity) {
          throw new Error("Worldline analysis failed with code " + frames + ".");
        }
        return {
          frames, bins, sampleRate, hopSize, fftSize,
          f0: new Float64Array(module.HEAPF64.buffer, f0Ptr, frames).slice(),
          spectralEnvelope: new Float64Array(module.HEAPF64.buffer, spPtr, frames * bins).slice(),
          aperiodicity: new Float64Array(module.HEAPF64.buffer, apPtr, frames * bins).slice()
        };
      } finally {
        release(module, owned);
      }
    }

    function synthesize(features, curves = {}) {
      if (!features || !(features.f0 instanceof Float64Array) ||
          !(features.spectralEnvelope instanceof Float64Array) ||
          !(features.aperiodicity instanceof Float64Array)) {
        throw new TypeError("Valid Worldline analysis features are required.");
      }
      const frames = features.f0.length;
      const { sampleRate = 44100, hopSize = 441, fftSize = 2048, bins = fftSize / 2 + 1 } = features;
      if (!frames || bins !== fftSize / 2 + 1 ||
          features.spectralEnvelope.length !== frames * bins ||
          features.aperiodicity.length !== frames * bins) {
        throw new Error("Worldline feature dimensions do not match.");
      }
      const capacity = synthesisCapacity(frames, sampleRate, hopSize);
      if (!capacity) throw new Error("Worldline returned an invalid synthesis capacity.");
      const owned = [];
      try {
        const f0Ptr = alloc(module, frames * 8, owned);
        const spPtr = alloc(module, frames * bins * 8, owned);
        const apPtr = alloc(module, frames * bins * 8, owned);
        const outputPtr = alloc(module, capacity * 8, owned);
        new Float64Array(module.HEAPF64.buffer, f0Ptr, frames).set(features.f0);
        new Float64Array(module.HEAPF64.buffer, spPtr, frames * bins).set(features.spectralEnvelope);
        new Float64Array(module.HEAPF64.buffer, apPtr, frames * bins).set(features.aperiodicity);
        const curveNames = ["gender", "tension", "breathiness", "voicing"];
        const suppliedCurves = curveNames.map(name => curves[name]);
        const hasAnyCurve = suppliedCurves.some(value => value !== undefined && value !== null);
        const hasAllCurves = suppliedCurves.every(value => value instanceof Float64Array && value.length === frames);
        if (hasAnyCurve && !hasAllCurves) throw new Error("All four Worldline expression curves must match the frame count.");
        let rendered;
        if (hasAllCurves) {
          const curvePtrs = suppliedCurves.map(values => {
            const ptr = alloc(module, frames * 8, owned);
            new Float64Array(module.HEAPF64.buffer, ptr, frames).set(values);
            return ptr;
          });
          rendered = synthesizeCurvesCall(f0Ptr, frames, spPtr, apPtr,
            curvePtrs[0], curvePtrs[1], curvePtrs[2], curvePtrs[3],
            fftSize, sampleRate, hopSize, outputPtr, capacity);
        } else {
          rendered = synthesizeCall(f0Ptr, frames, spPtr, apPtr, fftSize,
            sampleRate, hopSize, outputPtr, capacity);
        }
        if (rendered <= 0 || rendered > capacity) {
          throw new Error("Worldline synthesis failed with code " + rendered + ".");
        }
        return new Float64Array(module.HEAPF64.buffer, outputPtr, rendered).slice();
      } finally {
        release(module, owned);
      }
    }

    function renderPitchShift(samples, targetMidi, sampleRate = 44100) {
      if (!(samples instanceof Float32Array) || !samples.length) {
        throw new TypeError("samples must be a non-empty Float32Array.");
      }
      const capacity = Number(module.cwrap("vbs_worldline_output_capacity", "number",
        ["number", "number"])(samples.length, sampleRate));
      if (!capacity) throw new Error("Worldline returned an invalid output capacity.");
      const owned = [];
      try {
        const inputPtr = alloc(module, samples.length * 4, owned);
        const outputPtr = alloc(module, capacity * 8, owned);
        new Float32Array(module.HEAPF32.buffer, inputPtr, samples.length).set(samples);
        const rendered = pitchShiftCall(inputPtr, samples.length, sampleRate,
          Number(targetMidi), outputPtr, capacity);
        if (rendered <= 0 || rendered > capacity) {
          throw new Error("Worldline pitch shift failed with code " + rendered + ".");
        }
        return new Float64Array(module.HEAPF64.buffer, outputPtr, rendered).slice();
      } finally {
        release(module, owned);
      }
    }
    return Object.freeze({ analyze, synthesize, renderPitchShift });
  }
  return { create };
});
