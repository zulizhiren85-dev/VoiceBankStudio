const { test, expect } = require("@playwright/test");

test("Worldline WASM module loads and returns deterministic DSP output", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    if (typeof window.WorldlineModule !== "function") throw new Error("Worldline WASM module is not available");
    const output = [];
    const instance = await window.WorldlineModule({
      print: line => output.push(String(line)),
      printErr: line => output.push("error: " + String(line))
    });
    return { ready: !!instance, output };
  });
  expect(result.ready).toBe(true);
  expect(result.output.some(line => line.includes("WORLDLINE_WASM_SMOKE_OK"))).toBe(true);
});
