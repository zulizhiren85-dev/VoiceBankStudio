/* Browser port of OpenUtau.Worldline.Resample + the non-HNSEP SynthSegment path.
 * Upstream: OpenUtau.Core/Render/Worldline.cs at 08222cb7c48c4ab47faa34a6efc34e2c00898a1e.
 * Input PCM must already be mono 44.1 kHz. Phrase scheduling/wavtool are separate.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VBSOpenUtauWorldline = Object.assign(root.VBSOpenUtauWorldline || {}, api);
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const FS = 44100, HOP = 441, FFT = 2048, F0_FLOOR = 40, PADDING = 2;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const maxAbs = samples => {
    let max = 0;
    for (const value of samples) max = Math.max(max, Math.abs(value));
    return max;
  };
  function flagValue(flags, name, fallback) {
    if (Array.isArray(flags)) {
      const entry = flags.find(flag => (Array.isArray(flag) ? flag[0] : flag.name) === name);
      if (!entry) return fallback;
      const value = Array.isArray(entry) ? entry[1] : entry.value;
      return value === null || value === undefined ? fallback : Number(value);
    }
    const value = flags && flags[name];
    return value === null || value === undefined ? fallback : Number(value);
  }
  function interpolateCurve(curve, index, fallback) {
    if (!curve || !curve.length) return fallback;
    const pos = clamp(index, 0, curve.length - 1);
    const lo = Math.floor(pos), hi = Math.min(lo + 1, curve.length - 1), t = pos - lo;
    return Number(curve[lo]) * (1 - t) + Number(curve[hi]) * t;
  }
  function interpolateFeatureRow(source, frames, bins, pos, target, targetFrame) {
    const bounded = clamp(pos, 0, frames - 1);
    const lo = Math.floor(bounded), hi = Math.min(lo + 1, frames - 1), t = bounded - lo;
    const loStart = lo * bins, hiStart = hi * bins, outStart = targetFrame * bins;
    for (let bin = 0; bin < bins; bin++) {
      target[outStart + bin] = source[loStart + bin] * (1 - t) + source[hiStart + bin] * t;
    }
  }
  function resampleAutoGain(outMax, wavMax, voicedRatio, peakComp) {
    const weight = 1 / (1 + Math.exp(5 - 10 * voicedRatio));
    const peak = outMax * weight + wavMax * (1 - weight);
    return peak === 0 ? 1 : Math.pow(0.5 / peak, peakComp * 0.01);
  }
  async function resampleWorldline(samples, item, dsp) {
    if (!(samples instanceof Float32Array) || !samples.length) {
      throw new TypeError("Worldline source must be a non-empty mono Float32Array.");
    }
    if (!dsp || typeof dsp.analyze !== "function" || typeof dsp.synthesize !== "function") {
      throw new TypeError("Worldline DSP adapter is required.");
    }
    if (!Number.isFinite(Number(item.tempo)) || Number(item.tempo) <= 0 ||
        !Number.isFinite(Number(item.durRequired)) || Number(item.durRequired) <= 0 ||
        !Number.isFinite(Number(item.tone)) || !Number.isFinite(Number(item.velocity ?? 100))) {
      throw new RangeError("Invalid Worldline resampler timing or pitch.");
    }
    const features = item.features || await dsp.analyze(samples, {
      sampleRate: FS, hopSize: HOP, fftSize: FFT, method: 2
    });
    const frameMs = HOP * 1000 / FS;
    const bins = FFT / 2 + 1;
    if (features.bins !== bins || features.f0.length !== features.frames ||
        features.spectralEnvelope.length !== features.frames * bins ||
        features.aperiodicity.length !== features.frames * bins) {
      throw new Error("Worldline analysis returned inconsistent feature dimensions.");
    }
    const wavMax = maxAbs(samples);
    let srcStartFrame = Math.max(0, Math.floor(Number(item.offset || 0) / frameMs));
    const offsetFracMs = Math.max(0, Number(item.offset || 0) - srcStartFrame * frameMs);
    const wavMs = samples.length / FS * 1000;
    const cutoff = Number(item.cutoff || 0), offset = Number(item.offset || 0);
    const srcEndMs = cutoff < 0 ? -cutoff + offset : wavMs - cutoff;
    if (srcEndMs > wavMs + 0.1) throw new Error("Worldline cutoff exceeds source duration.");
    let srcEndFrame = Math.min(features.frames, Math.ceil(srcEndMs / frameMs));
    if (srcEndFrame <= srcStartFrame) throw new Error("Worldline cutoff is before the source offset.");

    const trimStartFrame = Math.max(0, srcStartFrame - PADDING);
    const trimEndFrame = Math.min(features.frames, srcEndFrame + PADDING);
    srcStartFrame -= trimStartFrame;
    srcEndFrame -= trimStartFrame;
    const f0Src = features.f0.slice(trimStartFrame, trimEndFrame);
    const spSrc = features.spectralEnvelope.slice(trimStartFrame * bins, trimEndFrame * bins);
    const apSrc = features.aperiodicity.slice(trimStartFrame * bins, trimEndFrame * bins);
    const srcFrames = srcEndFrame - srcStartFrame;
    if (srcFrames <= 0 || !f0Src.length) throw new Error("Worldline source segment is empty.");

    const dstFrames = Math.ceil(Number(item.durRequired) / frameMs);
    if (dstFrames <= 0 || dstFrames > 60000) throw new RangeError("Worldline output duration is out of range.");
    const srcLengthMs = srcFrames * frameMs - offsetFracMs;
    const velocity = Number(item.velocity ?? 100);
    const consonantSpeed = Math.pow(0.5, 1 - velocity / 100);
    const srcConsonantMs = Number(item.consonant || 0);
    const srcVowelMs = srcLengthMs - srcConsonantMs;
    const dstLengthMs = dstFrames * frameMs;
    const dstConsonantMs = srcConsonantMs / consonantSpeed;
    const dstVowelMs = dstLengthMs - dstConsonantMs;
    const vowelSpeed = dstVowelMs > 0 ? clamp(srcVowelMs / dstVowelMs, 0.01, 1) : 1;

    const f0Dst = new Float64Array(dstFrames);
    const spDst = new Float64Array(dstFrames * bins);
    const apDst = new Float64Array(dstFrames * bins);
    for (let i = 0; i < dstFrames; i++) {
      const dstMs = i * frameMs;
      const srcMs = dstMs < dstConsonantMs
        ? dstMs * consonantSpeed
        : srcConsonantMs + (dstMs - dstConsonantMs) * vowelSpeed;
      const sourcePos = (srcMs + offsetFracMs) / frameMs + srcStartFrame;
      const bounded = clamp(sourcePos, 0, f0Src.length - 1);
      const lo = Math.floor(bounded), hi = Math.min(lo + 1, f0Src.length - 1), t = bounded - lo;
      f0Dst[i] = f0Src[lo] * (1 - t) + f0Src[hi] * t;
      interpolateFeatureRow(spSrc, f0Src.length, bins, bounded, spDst, i);
      interpolateFeatureRow(apSrc, f0Src.length, bins, bounded, apDst, i);
    }

    const total = dstFrames + 2 * PADDING;
    const f0 = new Float64Array(total);
    const sp = new Float64Array(total * bins);
    const ap = new Float64Array(total * bins);
    for (let i = 0; i < total; i++) {
      const sourceFrame = clamp(i - PADDING, 0, dstFrames - 1);
      f0[i] = f0Dst[sourceFrame];
      sp.set(spDst.subarray(sourceFrame * bins, (sourceFrame + 1) * bins), i * bins);
      ap.set(apDst.subarray(sourceFrame * bins, (sourceFrame + 1) * bins), i * bins);
    }

    const startMs = PADDING * frameMs + offsetFracMs;
    const stepMs = 60000 / Number(item.tempo) / 480 * 5;
    const pitches = item.pitches || [];
    for (let i = 0; i < total; i++) {
      if (f0[i] <= F0_FLOOR) continue;
      const pitchPos = stepMs > 0 ? clamp((i * frameMs - startMs) / stepMs, 0, Math.max(0, pitches.length - 1)) : 0;
      const pitch = interpolateCurve(pitches, pitchPos, 0);
      const hz = 440 * Math.pow(2, (Number(item.tone) + pitch * 0.01 - 69) / 12);
      f0[i] = hz;
    }

    const flags = item.flags || [];
    const flagG = flagValue(flags, "g", 0);
    const flagMt = flagValue(flags, "Mt", 0);
    const flagMb = flagValue(flags, "Mb", 0);
    const flagMv = flagValue(flags, "Mv", 100);
    const hasExpression =
      (item.gender && item.gender.length) ||
      (item.tension && item.tension.length) ||
      (item.breathiness && item.breathiness.length) ||
      (item.voicing && item.voicing.length) ||
      flagG !== 0 || flagMt !== 0 || flagMb !== 0 || flagMv !== 100;
    let curves = {};
    if (hasExpression) {
      const curve = (values, fallback, convert) => {
        const output = new Float64Array(total);
        for (let i = 0; i < total; i++) {
          const pos = stepMs > 0 ? (i * frameMs - startMs) / stepMs : 0;
          output[i] = convert(interpolateCurve(values, pos, fallback));
        }
        return output;
      };
      curves = {
        gender: curve(item.gender, 0, value => 0.5 + 0.005 * clamp(flagG + value, -100, 100)),
        tension: curve(item.tension, 0, value => 0.5 + 0.005 * clamp(flagMt + value, -100, 100)),
        breathiness: curve(item.breathiness, 0, value => 0.5 + 0.005 * clamp(flagMb + value, -100, 100)),
        voicing: curve(item.voicing, 100, value => 0.01 * clamp(flagMv + value - 100, 0, 100))
      };
    }
    let voicedCount = 0;
    for (const value of f0) if (value > F0_FLOOR) voicedCount++;
    const totalFrames = f0.length;
    const pcm = await dsp.synthesize({
      frames: total, bins, sampleRate: FS, hopSize: HOP, fftSize: FFT,
      f0, spectralEnvelope: sp, aperiodicity: ap, transferOwnership: true
    }, curves);
    const startSample = Math.min(pcm.length, Math.trunc(startMs * FS / 1000));
    const lengthSamples = Math.min(pcm.length - startSample, Math.trunc(Number(item.durRequired) * FS / 1000));
    const output = new Float32Array(Math.max(0, lengthSamples));
    for (let i = 0; i < output.length; i++) output[i] = pcm[startSample + i];

    const voicedRatio = voicedCount / Math.max(1, totalFrames);
    const outMax = maxAbs(output);
    const volume = item.phone && item.phone.direct ? 0 : Number(item.volume ?? 100) * 0.01;
    const autoGain = resampleAutoGain(outMax, wavMax, voicedRatio, flagValue(flags, "P", 86));
    const gain = autoGain * volume;
    if (gain !== 1) for (let i = 0; i < output.length; i++) output[i] *= gain;
    return { samples: output, sampleRate: FS, gain, autoGain, voicedRatio, startMs, frames: total };
  }
  return { resampleWorldline, resampleAutoGain };
});
