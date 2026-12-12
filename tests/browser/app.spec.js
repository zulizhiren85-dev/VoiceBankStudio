const { test, expect } = require("@playwright/test");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("chart-first interface loads without uncaught page errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.reload();
  await expect(page.locator("#chartRunner")).toBeVisible();
  await expect(page.locator("#chartFile")).toBeAttached();
  await expect(page.locator("#chartRun")).toBeDisabled();
  await expect(page.locator("#octaveShift")).toHaveValue("0");
  await expect(page.locator("#workerMode")).toHaveValue("auto");
  await expect(page.locator("#voicebankBeta")).toBeVisible();
  await expect(page.locator("#legacySongSettings")).toBeHidden();
  expect(errors).toEqual([]);
});

test("chart file loads only when every note has explicit timing, pitch and alias", async ({ page }) => {
  const valid = {
    format: "vbs.chart", version: 1, title: "chart fixture",
    tempo: { bpm: 120, meter: "4/4", keyShift: 0 },
    events: [
      { id: 1, kind: "note", startSec: 0, durationSec: 0.25, phoneme: "あ", pitch: "C4", alias: "- あA3", cutBefore: true },
      { id: 2, kind: "rest", startSec: 0.25, durationSec: 0.25 }
    ]
  };
  await page.locator("#chartFile").setInputFiles({
    name: "valid.chart.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(valid))
  });
  await expect(page.locator("#chartInfo")).toContainText("読み込み完了");
  await expect(page.locator("#chartInfo")).toContainText("発音イベント 1件");
  await expect(page.locator("#chartRun")).toBeEnabled();

  const missingAlias = structuredClone(valid);
  delete missingAlias.events[0].alias;
  await page.locator("#chartFile").setInputFiles({
    name: "missing-alias.chart.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(missingAlias))
  });
  await expect(page.locator("#chartInfo")).toContainText("原音エイリアスがありません");
  await expect(page.locator("#chartRun")).toBeDisabled();
});

test("chart runner refuses to sing until a voicebank is loaded", async ({ page }) => {
  const chart = {
    format: "vbs.chart", version: 1, title: "no bank",
    tempo: { bpm: 120, keyShift: 0 },
    events: [{ kind: "note", startSec: 0, durationSec: 0.2, phoneme: "あ", pitch: "C4", alias: "- あA3" }]
  };
  await page.locator("#chartFile").setInputFiles({
    name: "no-bank.chart.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(chart))
  });
  await page.locator("#chartRun").click();
  await expect(page.locator("#chartInfo")).toContainText("先に原音ライブラリ");
});

test("single voicebank ZIP loads and status remains readable after force stop", async ({ page }) => {
  const zipPath = require("node:path").join(__dirname, "fixtures", "test-voicebank.zip");
  await page.locator("#vbZip").setInputFiles(zipPath);
  await expect(page.locator("#vbStatus")).toContainText("読み込み完了", { timeout: 15000 });
  await expect(page.locator("#vbRows .vb-entry")).toHaveCount(2);
  const before = await page.evaluate(() => window.VoiceBankStudioVoicebank.getStatus());
  expect(before.scriptVersion).toBe("20261204-chart-worker-control1");
  expect(before.otoEntries).toBe(2);
  expect(before.zipLoaded).toBe(true);
  expect(before.workerPolicy).toBe("adaptive");
  await page.evaluate(() => window.VoiceBankStudioVoicebank.forceStop());
  const after = await page.evaluate(() => window.VoiceBankStudioVoicebank.getStatus());
  expect(after.zipLoaded).toBe(true);
  expect(after.otoEntries).toBe(2);
  expect(after.workerActive).toBe(false);
});

test("multiple pitch ZIPs with identical internal filenames are merged without collisions", async ({ page }) => {
  const path = require("node:path");
  const files = [
    path.join(__dirname, "fixtures", "pitch-a3.zip"),
    path.join(__dirname, "fixtures", "pitch-c4.zip")
  ];
  await page.locator("#vbZip").setInputFiles(files);
  await expect(page.locator("#vbStatus")).toContainText("読み込み完了", { timeout: 15000 });
  await expect(page.locator("#vbRows .vb-entry")).toHaveCount(2);
  await expect(page.locator("#vbRows .vb-state")).toHaveText(["OK", "OK"]);
  const api = await page.evaluate(() => ({
    aliases: window.VoiceBankStudioVoicebank.getAliases(),
    status: window.VoiceBankStudioVoicebank.getStatus()
  }));
  expect(api.aliases).toEqual(["- あA3", "- あC4"]);
  expect(api.status.otoEntries).toBe(2);
  expect(api.status.zipLoaded).toBe(true);
  await expect(page.locator("#vbStatus")).toContainText("WAV欠損参照 0件");
});

test("chart synthesizes notes from separate pitch ZIPs and exports WAV", async ({ page }) => {
  test.setTimeout(90000);
  const path = require("node:path");
  await page.locator("#vbZip").setInputFiles([
    path.join(__dirname, "fixtures", "pitch-a3.zip"),
    path.join(__dirname, "fixtures", "pitch-c4.zip")
  ]);
  await expect(page.locator("#vbStatus")).toContainText("読み込み完了", { timeout: 15000 });

  const chart = {
    format: "vbs.chart", version: 1, title: "multi-pitch-chart",
    tempo: { bpm: 120, meter: "4/4", keyShift: 0 },
    events: [
      { id: 1, kind: "note", startSec: 0, durationSec: 0.3, phoneme: "あ", pitch: "A3", alias: "- あA3", cutBefore: true },
      { id: 2, kind: "note", startSec: 0.3, durationSec: 0.3, phoneme: "あ", pitch: "C4", alias: "- あC4", cutBefore: true }
    ]
  };
  await page.locator("#chartFile").setInputFiles({
    name: "multi-pitch.chart.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(chart))
  });
  await page.locator("#chartRun").click();
  await expect(page.locator("#chartInfo")).toContainText("chart歌唱が完了しました", { timeout: 75000 });
  await expect(page.locator("#chartDownload")).toBeEnabled();

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#chartDownload").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("multi-pitch-chart.wav");
  const fs = require("node:fs");
  const wav = fs.readFileSync(await download.path());
  expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
  expect(wav.subarray(8, 12).toString("ascii")).toBe("WAVE");
  expect(wav.length).toBeGreaterThan(44);
});

test("octave shift exposes the supported -2 to +2 range", async ({ page }) => {
  const values = await page.locator("#octaveShift option").evaluateAll(nodes => nodes.map(node => node.value));
  expect(values).toEqual(["-2", "-1", "0", "1", "2"]);
  await page.locator("#octaveShift").selectOption("1");
  await expect(page.locator("#octaveShift")).toHaveValue("1");
});
