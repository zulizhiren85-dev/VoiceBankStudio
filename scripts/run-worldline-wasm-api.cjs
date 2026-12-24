const path = require("node:path");

async function main() {
  const modulePath = path.resolve(process.argv[2] || "");
  if (!process.argv[2]) throw new Error("Pass the generated Worldline API module path.");
  const createModule = require(modulePath);
  const module = await createModule({ printErr: (line) => process.stderr.write(String(line) + "\n") });
  const capacityFor = module.cwrap("vbs_worldline_output_capacity", "number", ["number", "number"]);
  const render = module.cwrap("vbs_worldline_render_pitch_shift", "number",
    ["number", "number", "number", "number", "number", "number"]);

  const sampleRate = 44100;
  const sampleCount = sampleRate / 4;
  const inputPtr = module._malloc(sampleCount * Float32Array.BYTES_PER_ELEMENT);
  const capacity = capacityFor(sampleCount, sampleRate);
  if (!capacity) throw new Error("Worldline API returned an invalid output capacity.");
  const outputPtr = module._malloc(capacity * Float64Array.BYTES_PER_ELEMENT);
  if (!inputPtr || !outputPtr) throw new Error("WASM memory allocation failed.");

  try {
    const input = new Float32Array(module.HEAPF32.buffer, inputPtr, sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      input[i] = 0.2 * Math.sin(2 * Math.PI * 220 * i / sampleRate);
    }
    const rendered = render(inputPtr, sampleCount, sampleRate, 69, outputPtr, capacity);
    if (rendered <= 0 || rendered > capacity) {
      throw new Error("Worldline API render failed: " + rendered);
    }
    const output = new Float64Array(module.HEAPF64.buffer, outputPtr, rendered);
    let peak = 0;
    let crossings = 0;
    let previous = output[0];
    for (let i = 0; i < rendered; i++) {
      const value = output[i];
      if (!Number.isFinite(value)) throw new Error("Non-finite output PCM.");
      peak = Math.max(peak, Math.abs(value));
      if (i > sampleRate / 50 && i < rendered - sampleRate / 50 &&
          previous <= 0 && value > 0) crossings++;
      previous = value;
    }
    const duration = (rendered - 2 * (sampleRate / 50)) / sampleRate;
    const estimatedHz = crossings / duration;
    if (peak <= 1e-8) throw new Error("Worldline API returned silence.");
    if (estimatedHz < 390 || estimatedHz > 490) {
      throw new Error("Expected pitch near A4 (440 Hz), got " + estimatedHz.toFixed(1) + " Hz.");
    }
    // Exercise the same analysis -> WORLD synthesis primitives used by
    // OpenUtau's Worldline phrase renderer, independently of the pitch-shift helper.
    const sampleCount2 = sampleRate / 2;
    const hop = 441;
    const fftSize = 2048;
    const method = 0; // upstream WORLD default: DIO
    const frameCapacity = module.cwrap("vbs_worldline_analysis_frame_capacity", "number",
      ["number", "number", "number", "number", "number"]);
    const analyze = module.cwrap("vbs_worldline_analyze", "number",
      ["number", "number", "number", "number", "number", "number",
       "number", "number", "number", "number", "number"]);
    const synthesisCapacity = module.cwrap("vbs_worldline_synthesis_sample_capacity", "number",
      ["number", "number", "number"]);
    const synthesize = module.cwrap("vbs_worldline_synthesize", "number",
      ["number", "number", "number", "number", "number", "number", "number", "number", "number"]);
    const framesCapacity = frameCapacity(sampleCount2, sampleRate, hop, fftSize, method);
    const bins = fftSize / 2 + 1;
    if (!framesCapacity) throw new Error("Worldline analysis capacity is zero.");
    const input2Ptr = module._malloc(sampleCount2 * Float32Array.BYTES_PER_ELEMENT);
    const f0Ptr = module._malloc(framesCapacity * Float64Array.BYTES_PER_ELEMENT);
    const spPtr = module._malloc(framesCapacity * bins * Float64Array.BYTES_PER_ELEMENT);
    const apPtr = module._malloc(framesCapacity * bins * Float64Array.BYTES_PER_ELEMENT);
    if (!input2Ptr || !f0Ptr || !spPtr || !apPtr) throw new Error("WORLD analysis allocation failed.");
    let output2Ptr = 0;
    try {
      const input2 = new Float32Array(module.HEAPF32.buffer, input2Ptr, sampleCount2);
      for (let i = 0; i < sampleCount2; i++) {
        input2[i] = 0.2 * Math.sin(2 * Math.PI * 220 * i / sampleRate);
      }
      const analyzedFrames = analyze(input2Ptr, sampleCount2, sampleRate, hop, fftSize, method,
        f0Ptr, framesCapacity, spPtr, apPtr, framesCapacity * bins);
      if (analyzedFrames <= 0 || analyzedFrames > framesCapacity) {
        throw new Error("Worldline analysis failed: " + analyzedFrames);
      }
      const f0 = new Float64Array(module.HEAPF64.buffer, f0Ptr, analyzedFrames);
      for (let i = 0; i < analyzedFrames; i++) {
        f0[i] = Number.isFinite(f0[i]) && f0[i] >= 40 ? 440 : 0;
      }
      const output2Capacity = synthesisCapacity(analyzedFrames, sampleRate, hop);
      output2Ptr = module._malloc(output2Capacity * Float64Array.BYTES_PER_ELEMENT);
      if (!output2Capacity || !output2Ptr) throw new Error("WORLD synthesis allocation failed.");
      const synthesized = synthesize(f0Ptr, analyzedFrames, spPtr, apPtr, fftSize,
        sampleRate, hop, output2Ptr, output2Capacity);
      if (synthesized <= 0 || synthesized > output2Capacity) {
        throw new Error("Worldline synthesis failed: " + synthesized);
      }
      const synthesizedPcm = new Float64Array(module.HEAPF64.buffer, output2Ptr, synthesized);
      let synthPeak = 0;
      let synthCrossings = 0;
      let synthPrevious = synthesizedPcm[0];
      for (let i = 0; i < synthesized; i++) {
        const value = synthesizedPcm[i];
        if (!Number.isFinite(value)) throw new Error("Non-finite WORLD synthesis PCM.");
        synthPeak = Math.max(synthPeak, Math.abs(value));
        if (i > sampleRate / 20 && i < synthesized - sampleRate / 20 &&
            synthPrevious <= 0 && value > 0) synthCrossings++;
        synthPrevious = value;
      }
      const synthDuration = (synthesized - 2 * (sampleRate / 20)) / sampleRate;
      const synthHz = synthCrossings / synthDuration;
      if (synthPeak <= 1e-8 || synthHz < 390 || synthHz > 490) {
        throw new Error("WORLD analysis/synthesis check failed: peak=" +
          synthPeak.toFixed(6) + " estimatedHz=" + synthHz.toFixed(1));
      }
      const synthesizeCurves = module.cwrap("vbs_worldline_synthesize_with_curves", "number",
        ["number", "number", "number", "number", "number", "number", "number", "number",
         "number", "number", "number", "number", "number"]);
      const curvePtrs = Array.from({ length: 4 }, () =>
        module._malloc(analyzedFrames * Float64Array.BYTES_PER_ELEMENT));
      if (curvePtrs.some(ptr => !ptr)) throw new Error("WORLD curve allocation failed.");
      try {
        for (const ptr of curvePtrs) new Float64Array(module.HEAPF64.buffer, ptr, analyzedFrames).fill(0.5);
        const voicedPtr = curvePtrs[3];
        new Float64Array(module.HEAPF64.buffer, voicedPtr, analyzedFrames).fill(1.0);
        const curvedSamples = synthesizeCurves(f0Ptr, analyzedFrames, spPtr, apPtr,
          curvePtrs[0], curvePtrs[1], curvePtrs[2], curvePtrs[3],
          fftSize, sampleRate, hop, output2Ptr, output2Capacity);
        if (curvedSamples <= 0 || curvedSamples > output2Capacity) {
          throw new Error("Worldline expression-curve synthesis failed: " + curvedSamples);
        }
        const curvedPcm = new Float64Array(module.HEAPF64.buffer, output2Ptr, curvedSamples);
        let curvedPeak = 0;
        for (const value of curvedPcm) {
          if (!Number.isFinite(value)) throw new Error("Non-finite expression-curve PCM.");
          curvedPeak = Math.max(curvedPeak, Math.abs(value));
        }
        if (curvedPeak <= 1e-8) throw new Error("Expression-curve synthesis returned silence.");
        process.stdout.write("WORLDLINE_WASM_CURVES_OK samples=" + curvedSamples +
          " peak=" + curvedPeak.toFixed(6) + "\\n");
      } finally {
        for (const ptr of curvePtrs) module._free(ptr);
      }
      process.stdout.write("WORLDLINE_WASM_ANALYSIS_SYNTHESIS_OK frames=" + analyzedFrames +
        " samples=" + synthesized + " peak=" + synthPeak.toFixed(6) +
        " estimatedHz=" + synthHz.toFixed(1) + "\\n");
    } finally {
      if (output2Ptr) module._free(output2Ptr);
      module._free(apPtr);
      module._free(spPtr);
      module._free(f0Ptr);
      module._free(input2Ptr);
    }
    process.stdout.write("WORLDLINE_WASM_API_OK samples=" + rendered +
      " peak=" + peak.toFixed(6) + " estimatedHz=" + estimatedHz.toFixed(1) + "\n");
  } finally {
    module._free(outputPtr);
    module._free(inputPtr);
  }
}

main().catch((error) => {
  process.stderr.write((error && error.stack) || String(error));
  process.stderr.write("\n");
  process.exitCode = 1;
});
