# OpenUtau iPad / Safari Port Investigation

Date: 2026-11-30
Target branch: feature/openutau-safari-rebuild

## Current target

Use Wi-Fi to open the hosted Safari app and retrieve versioned app/WASM assets. Voicebank loading, phonemizing, singing synthesis, audio analysis and WAV generation must run on the iPad. This does not require the app to work offline or require Wi-Fi to be disabled.

```
Hosted app/assets --Wi-Fi--> Safari
                              ├─ touch UI
                              ├─ Web Worker: phonemizing / render / analysis
                              ├─ WASM: portable DSP and synthesis
                              ├─ IndexedDB / OPFS: local projects and voicebanks
                              └─ Web Audio API: playback
```

No voicebank ZIP, source audio, or singing-render request should be uploaded to a remote compute server in the finished architecture. The current server-side implementation is retained only as a temporary reference/test oracle until browser parity is established. Do not modify production `main` or deploy a remote singing engine.

## What is reusable

- OpenUtau USTX/note/timing semantics.
- Voicebank metadata, oto.ini, prefix.map, alias selection and pitch mapping.
- Built-in Japanese CV / VCV / CVVC phonemizer behavior.
- Phrase scheduling, oto timing, envelopes and overlap logic where platform-independent.
- Upstream Worldline C++ DSP, compiled to WASM.

The pinned upstream revision is `08222cb7c48c4ab47faa34a6efc34e2c00898a1e`. The existing Linux CI host is useful as a reference implementation: it has loaded synthetic voicebanks, run Japanese VCV/CVVC phonemizers, and rendered WAV with Worldline-R. This is not evidence that the browser port is complete.

## Desktop-specific boundaries to replace

1. **Avalonia UI / desktop windows:** not portable to Safari. Keep the existing web UI.
2. **Native Worldline P/Invoke:** `OpenUtau.Core/Render/Worldline.cs` calls `DllImport("worldline")`. Replace this boundary with a JS/WASM adapter.
3. **Filesystem and absolute paths:** replace desktop path discovery and direct file access with a virtual voicebank filesystem backed by IndexedDB/OPFS.
4. **External resampler / wavtool processes:** Windows executables cannot run in Safari. Port selected algorithms to WASM/JS or report unsupported; do not silently substitute.
5. **Desktop audio device APIs:** use Web Audio API for playback/monitoring. Offline render must produce deterministic PCM/WAV in Worker/WASM.
6. **Global managers and plugin discovery:** isolate the minimal required Core/Builtin logic and register supported phonemizers explicitly rather than carrying desktop startup assumptions into the browser.

## Existing implementation inventory

- `voicebank.js` already reads UTAU ZIP central directories in the browser, parses oto.ini, reads prefix.map, previews source WAVs and stores the selected ZIP in IndexedDB.
- A JavaScript adaptation of OpenUtau's Japanese VCV alias-selection algorithm exists at `openutau-browser/japanese-vcv.js` and is used for local source-WAV preview alias selection. Alternate-alias precedence now follows the upstream `if/else-if` behavior.
- An initial Japanese CVVC browser adaptation exists at `openutau-browser/japanese-cvvc.js`. It implements phoneme/alias decisions and VC transition selection, with tick conversion injected by the caller. It is loaded by the app but is not yet connected to note playback/rendering.
- Japanese VCV/CVVC and Worldline adapter/resampler Node regression tests pass in GitHub Actions.
- The browser currently has a Worldline WASM smoke test.
- `scripts/worldline-wasm-api.cpp` exposes upstream Worldline F0/spectral analysis, WORLD synthesis and expression-curve synthesis through a caller-owned-buffer C ABI. The Emscripten build and 440 Hz analysis/synthesis plus expression-curve checks pass; generated JS/WASM assets are published under `assets/worldline/`.
- `openutau-browser/worldline-dsp.js`, `worldline-worker.js` and `worldline-worker-client.js` expose the DSP in a Worker with transferable buffers.
- `openutau-browser/worldline-resampler.js` is an initial non-HNSEP per-phoneme Worldline resampler port covering 44.1 kHz mono input, oto offset/cutoff, consonant/vowel stretch, pitch curves, expression curves, synthesis and gain. Deterministic unit tests pass. It is not yet connected to OpenUtau's note/phoneme timing and phrase mixing.
- `engine-dotnet/service/HeadlessOpenUtauHost.cs` hosts OpenUtau on the server. It is not a browser engine and must not be treated as the target runtime.
- The full OpenUtau Core project has a broad desktop-oriented dependency set. A reduced browser-targeted Core subset or a careful source-preserving fork is more realistic than compiling the entire project unchanged.
- Existing app UI still contains server upload/render calls. They must be replaced only after the local implementation works; do not claim local singing until then.

## Port sequence

### A. Inventory and isolate
- Audit pinned Core/Builtin source for P/Invoke, Process.Start, desktop audio, absolute paths, UI dispatchers, plugin discovery and global mutable state.
- Classify each dependency as reusable, adapter-required, browser-reimplementation-required or unsupported.
- Preserve upstream source and license notices; record local patches separately.

### B. Voicebank storage and virtual filesystem
- Keep ZIP import entirely local.
- Provide on-demand reads for character metadata, oto.ini, prefix.map and referenced WAV files.
- Use IndexedDB for project/voicebank persistence and OPFS for large temporary audio where supported, with Safari fallbacks.
- Avoid extracting large multi-pitch archives fully into memory.
- Preserve CP932/Shift-JIS text and ZIP filename decoding.

### C. Japanese phonemizer
- Port/isolate the actual OpenUtau CV/VCV/CVVC phonemizer code and its minimal data dependencies.
- Replace its filesystem boundary with the virtual voicebank provider.
- Compare aliases, prefix-map decisions and timing against pinned OpenUtau fixtures.
- Avoid heuristic phonemizer selection where OpenUtau's real selection logic can be reused.

### D. Worldline WASM
- Compile upstream Worldline C++ and its WORLD dependencies with Emscripten.
- Expose narrow versioned C ABI functions and publish JS/WASM artifacts.
- Expand beyond F0/pitch-shift proof to the actual per-phoneme renderer path.
- Compare browser output against native fixtures for sample rate, frame count, duration, pitch and waveform tolerance.
- A smoke test or simple pitch-shift test is not a singing-engine acceptance test.

### E. Local render coordinator
- Run phonemizing and render scheduling in Web Worker(s), not the UI thread.
- Start with one phrase at a time and promptly release temporary buffers.
- Add cancellation, progress, resumable phrase checkpoints and bounded memory.
- Encode PCM to WAV and save locally.
- Use AudioWorklet only where realtime monitoring is needed; full-song offline rendering can run in Worker/WASM.
- Detect Safari capabilities. SharedArrayBuffer must not be a hard dependency.

### F. iPad validation
- Test on actual iPad Safari.
- Start with a small Japanese VCV fixture: import, phonemize, render one phoneme, render one phrase, play/save WAV.
- Then test the multi-pitch voicebank and long songs under memory pressure.
- Handle Safari background suspension by checkpointing between chunks and reporting interrupted work.
- Network may remain enabled for app access and updates; verify that voicebank and render payloads are not sent to remote compute services.

## Acceptance milestones

1. Local voicebank import, oto.ini/prefix.map parsing, IndexedDB persistence and WAV preview.
2. Browser phonemizer reproduces OpenUtau Japanese aliases on fixtures.
3. WASM renders a real voicebank WAV segment.
4. One phrase renders locally and saves as a valid WAV.
5. Multi-phrase/full-song render handles rests, oto timing, envelopes, cancellation and memory limits.
6. Actual iPad Safari passes long-render, suspension and persistence tests.

## License and redistribution

OpenUtau is MIT-licensed, but audit transitive NuGet/native dependencies, third-party resamplers, voicebanks and model assets separately. Preserve upstream notices. Do not bundle external executables or voicebanks without verifying redistribution rights.

## Honesty boundary

The browser ZIP/oto layer and IndexedDB persistence exist. Japanese VCV/CVVC alias logic and the Worldline WASM DSP/resampler foundation are now in the browser branch. The remaining major work is OpenUtau `PhonemeSource`/`RenderPhone` timing, preutterance/overlap scheduling, phrase mixing, WAV export, and verification with a real voicebank. No browser-generated real voicebank song has been validated yet.


## iPad device-test page

A standalone device check is available at `/ipad-test.html` on the preview static site. It checks browser capabilities, runs the Worldline WASM analysis + synthesis through the actual Web Worker client, generates a local WAV for playback, and verifies local WAV file selection. It does not upload the generated test tone or selected WAV. This is a device/runtime test only; it does not yet test real voicebank rendering or the complete OpenUtau phrase pipeline.

After the feature branch is deployed to the preview site, open `https://voicebankstudio-preview.onrender.com/ipad-test.html` in iPad Safari, tap **端末内テストを開始**, and check that the success message appears and the generated sound plays. Then choose a small WAV in section 3. Report the full result text, whether sound is audible, and any error. Do not use the old server-render button for this device test.
