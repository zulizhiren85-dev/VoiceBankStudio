# VoiceBankStudio — OpenUtau browser-local port

## Goal and fixed architecture

Build a Safari-first UTAU editor that uses Wi-Fi to load the hosted web app and fetch versioned assets, while doing voicebank handling, phonemizing, singing synthesis, audio analysis, playback preparation, and WAV generation on the iPad itself.

This is **not** an offline-first requirement. The app may require an internet connection to open or update. The requirement is that normal singing and analysis work does not upload voicebanks/audio or depend on a remote compute server.

```
Wi-Fi -> hosted Safari app + versioned JS/WASM assets
                         |
                 iPad Safari runtime
                 ├─ UI (main thread)
                 ├─ Web Worker(s): phonemize / render / analyze
                 ├─ WASM: portable DSP and synthesis
                 ├─ IndexedDB / OPFS: projects, voicebanks, cache
                 └─ Web Audio API: playback / monitoring
```

Keep all work on `feature/openutau-safari-rebuild`. Do not change `main`, the production analysis service, or deploy a remote singing engine. Existing server code may remain temporarily as a reference for compatibility tests, but it must not be the runtime dependency of the finished app.

## Porting principle

Preserve OpenUtau behavior and source as much as practical. Do not rewrite the whole synthesizer from scratch and do not attempt to run the Avalonia desktop application inside Safari.

Keep portable OpenUtau logic where possible:
- USTX project/note data and timing semantics.
- Voicebank metadata, oto.ini, prefix.map, alias resolution and pitch mapping.
- Japanese CV, VCV and CVVC phonemizer behavior.
- Phrase scheduling, oto timing, envelopes, overlap and renderer semantics.
- Upstream Worldline C++ DSP, compiled as WebAssembly.

Replace platform-specific boundaries with browser adapters:
- Desktop UI / Avalonia -> existing touch-friendly Safari UI.
- Desktop filesystem and absolute paths -> virtual voicebank file provider over IndexedDB/OPFS.
- Native DLL/P/Invoke -> a narrow JS-to-WASM bridge.
- Windows/Linux executable resampler or wavtool process launch -> supported in-process WASM/JS implementation; unsupported external executables must be reported as unsupported.
- Desktop audio-device APIs -> Web Audio API for playback/monitoring; offline WAV rendering stays deterministic in Worker/WASM.
- Desktop plugin discovery/global managers -> explicit browser-compatible registration and isolated render state.

## Current findings

The feature branch pins OpenUtau source revision `08222cb7c48c4ab47faa34a6efc34e2c00898a1e`.

Existing browser-side code already includes:
- ZIP voicebank import and oto.ini parsing in `voicebank.js`.
- IndexedDB persistence for the selected voicebank archive.
- Local audio preview of source WAV files.
- A browser Worldline WASM smoke test.

Existing OpenUtau code already proves, in Linux CI, that the pinned Core/Builtin projects can load synthetic voicebanks, run Japanese VCV/CVVC phonemizers, and render through Worldline-R. Keep this as a behavioral reference while building the local port.

Important gaps:
- `engine-dotnet/service/HeadlessOpenUtauHost.cs` is a server-side host, not an iPad engine. Do not treat it as portable to Safari.
- OpenUtau Core has desktop-oriented dependencies and process/filesystem assumptions. The full Core project must not be blindly compiled for the browser.
- `OpenUtau.Core/Render/Worldline.cs` uses native P/Invoke. Safari cannot load the desktop native library; these calls need a browser WASM adapter.
- `scripts/worldline-wasm-api.cpp` exposes upstream Worldline F0/spectral analysis, WORLD synthesis and expression-curve synthesis through a caller-owned-buffer C ABI. The pinned Emscripten build, 440 Hz analysis/synthesis check and expression-curve check passed in GitHub Actions; the generated JS/WASM bundle is published under `assets/worldline/`. This is a verified DSP foundation, not a full phrase renderer.
- The existing smoke WASM checks basic WORLD analysis/synthesis. Passing it does not prove voicebank-based singing.
- External Windows UTAU resampler/wavtool executables cannot run in Safari's sandbox. Support them only if a portable WASM/JS implementation and redistribution rights are established.

## Implementation plan

### 1. Portability inventory and adapter boundaries
- Audit the pinned Core/Builtin source for P/Invoke, Process.Start, desktop audio, absolute paths, UI dispatchers, plugin discovery and global mutable managers.
- Categorize each dependency: reusable as-is, needs a small adapter, needs a browser implementation, or unsupported.
- Create a minimal browser-targeted Core subset rather than importing the complete desktop Core dependency graph.
- Keep upstream source revision and license notices pinned; document every local patch.

### 2. Local voicebank filesystem
- Keep ZIP import local; never send the archive to a singing server.
- Read character metadata, oto.ini, prefix.map and referenced WAVs through a virtual file provider.
- Persist voicebanks and projects in IndexedDB; use OPFS for large temporary/render files where Safari supports it, with tested fallbacks.
- Avoid expanding a large multi-pitch archive fully into RAM. Extract/read files on demand and enforce archive/file-size limits.
- Handle CP932/Shift-JIS text and ZIP filename encodings correctly.

### 3. Browser phonemizer
- Port or isolate the existing Japanese CV/VCV/CVVC phonemizer code and only the minimal dependent data structures.
- Replace filesystem access with the virtual voicebank provider.
- Compare aliases, prefix-map selection and timing against the pinned OpenUtau reference fixtures.
- Do not infer phonemizer mode from a rough count of aliases when the actual OpenUtau logic can be reused.

### 4. Worldline WASM and renderer
- Build the upstream Worldline C++ and WORLD dependencies with Emscripten.
- Expose narrow, versioned C ABI functions and publish both JS and WASM artifacts.
- Expand beyond the current pitch-shift proof: implement the actual per-phoneme render path used by the selected OpenUtau renderer, including WORLD analysis/synthesis inputs, timing and output.
- Compare browser WASM output against native OpenUtau reference fixtures: sample rate, frame count, duration, non-silence, pitch and waveform tolerances.
- Do not label a primitive pitch-shift test as an OpenUtau singing engine.

### 5. Local render coordinator
- Run phonemizing and render scheduling in a Web Worker, never on the UI thread.
- Render one phoneme/phrase at a time initially; release temporary buffers promptly.
- Add cancellation, progress, resumable phrase checkpoints and bounded memory.
- Encode the completed PCM output to WAV and save it locally.
- Use AudioWorklet only for realtime playback/monitoring if needed; full-song offline rendering can run in a Worker/WASM module.
- Detect Safari capabilities and provide fallbacks. Do not make SharedArrayBuffer a hard dependency.

### 6. iPad validation
- Test on actual iPad Safari, not only Node or desktop browsers.
- Verify small Japanese VCV voicebank import, alias conversion, one phoneme render, one phrase render, WAV playback and save.
- Then test the user's multi-pitch voicebank and long songs under memory pressure.
- Handle Safari tab suspension/backgrounding: save progress between chunks and clearly report when a render was interrupted.
- Keep network use for app delivery/updates only; inspect requests to ensure voicebank and render payloads are not uploaded.

## Acceptance milestones

1. **Voicebank-local:** import and persist a ZIP, parse oto.ini/prefix.map and preview WAVs without network upload.
2. **Phonemizer-local:** reproduce OpenUtau Japanese CV/VCV/CVVC aliases from fixtures in the browser.
3. **WASM phoneme render:** render a real voicebank WAV segment through the browser DSP path.
4. **Single phrase:** phonemize and render a short phrase locally and save a valid WAV.
5. **Full song:** render multiple phrases with rests, oto timing and envelopes, chunked memory use and cancellation.
6. **iPad stability:** validate long renders, background suspension, persistence and memory behavior on the target iPad.

No milestone is complete merely because a WASM smoke test passes. Real voicebank audio must be rendered and listened to before claiming singing support.

## Current status (honest)

- Browser-side ZIP/oto parsing and IndexedDB archive persistence exist.
- A JavaScript adaptation of OpenUtau Japanese VCV alias selection is in `openutau-browser/japanese-vcv.js`; it is loaded by the app and used by local source-WAV preview alias selection. Alternate-alias precedence was corrected to match upstream `if/else-if` behavior, with a regression test added.
- A first JavaScript adaptation of OpenUtau Japanese CVVC phoneme/alias decisions is in `openutau-browser/japanese-cvvc.js`, loaded by the app. It covers initial aliases, wildcard/CV fallback, phonetic hints, VC alias selection, substitutions, oto preutterance/overlap and stretch. Tick conversion is injected by the caller; this module is not yet connected to note playback/rendering.
- Node regression tests for Japanese VCV/CVVC and the Worldline browser adapter/resampler pass in GitHub Actions. The browser adapter and Worker client use transferable typed-array buffers, keeping DSP work off the UI thread.
- Server-side OpenUtau Core/Builtin tests exist and can serve as compatibility references.
- `openutau-browser/worldline-dsp.js`, `worldline-worker.js`, and `worldline-worker-client.js` expose the compiled Worldline APIs to the app and a dedicated Worker.
- `openutau-browser/worldline-resampler.js` is an initial browser port of the non-HNSEP `Worldline.Resample` / `SynthSegment` path: 44.1 kHz mono input, source F0/spectral analysis, oto offset/cutoff trimming, consonant/vowel time mapping, pitch curve, expression curves, WORLD synthesis, duration trimming and gain. Its unit tests pass with deterministic DSP fixtures.
- Japanese VCV alias selection is connected to local source-WAV preview selection; CVVC alias/VC selection is implemented and loaded. The Worldline per-phoneme resampler is not yet connected to the app's note/phoneme timing pipeline. Remaining work: map OpenUtau `PhonemeSource`/`RenderPhone` timing and oto preutterance/overlap into resampler items, mix adjacent phonemes/phrases, produce WAV, and compare real voicebank renders against upstream fixtures. No real voicebank has yet been rendered by the browser port.
- The app UI still contains server-render requests; these must be replaced only after local rendering works. Do not silently leave a remote fallback that uploads user voicebanks.
- This document is the target architecture, not a claim that the port is finished.

## Upstream and license references

- OpenUtau: https://github.com/openutau/OpenUtau
- Pinned revision: `08222cb7c48c4ab47faa34a6efc34e2c00898a1e`
- OpenUtau license: MIT; audit transitive dependencies, native assets, resamplers, voicebanks and model assets separately.
- Preserve upstream copyright and license notices. Do not bundle third-party resamplers or voicebanks without confirming redistribution rights.
