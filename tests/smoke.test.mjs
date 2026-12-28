import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const repoRoot = path.resolve(import.meta.dirname, "..");

test("Python DSP, TTS, captions, and contact sheet modules compile cleanly", () => {
  const py = process.platform === "win32" ? "python" : "python3";
  const files = [
    "engine/core/tts_and_sync.py",
    "engine/core/audio_mixer.py",
    "engine/core/captions.py",
    "engine/core/sheet.py",
  ].map((f) => path.join(repoRoot, f));
  execFileSync(py, ["-m", "py_compile", ...files], { stdio: "pipe" });
});

test("Studio Control Dashboard API, security boundaries, and atomic overrides", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-dash-test-"));
  process.env.OVERRIDES_PATH = path.join(tmpDir, "overrides.json");
  delete process.env.RELEASES_DIR;

  const { createDashboardServer } = await import("../dashboard/server.mjs");
  const server = createDashboardServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Overview endpoint returns demo telemetry & KPIs
    const ovRes = await fetch(`${base}/api/overview`);
    assert.equal(ovRes.status, 200);
    const ov = await ovRes.json();
    assert.equal(ov.mode, "demo");
    assert.equal(ov.totals.releases, 6);
    assert.ok(ov.totals.avgRenderFps > 30);

    // 2. Releases endpoint returns 6 procedural style releases
    const relRes = await fetch(`${base}/api/releases`);
    assert.equal(relRes.status, 200);
    const releases = await relRes.json();
    assert.equal(Array.isArray(releases), true);
    assert.equal(releases.length, 6);

    // 3. Media endpoint serves permitted QA contact sheet
    const imgRes = await fetch(`${base}/api/media?root=assets&rel=sheet_01_2d_modern.jpg`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("content-type"), "image/jpeg");

    // 4. Path-traversal attack is rejected with 403
    const travRes = await fetch(`${base}/api/media?root=assets&rel=../../package.json`);
    assert.equal(travRes.status, 403);

    // 5. Atomic QA override persists and reflects on subsequent read
    const ovPost = await fetch(`${base}/api/override`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "06_2d_thai_spooky_comedy",
        qaStatus: "approved",
        notes: "Verified via automated smoke test",
      }),
    });
    assert.equal(ovPost.status, 200);
    const updated = await (await fetch(`${base}/api/releases`)).json();
    const target = updated.find((r) => r.id === "06_2d_thai_spooky_comedy");
    assert.equal(target.qaStatus, "approved");
    assert.equal(target.notes, "Verified via automated smoke test");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
