import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { deleteCapture } from "../src/captures.js";
import { loadConfig, type AppConfig } from "../src/config.js";
import { ingest } from "../src/ingest.js";
import { probeMedia } from "../src/probe.js";
import { fixtures, SECRET } from "./fixtures.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

describe("ingest", () => {
  it("simulates a handoff, writes a ledger and an unverified report, and redacts the key", async () => {
    const files = await fixtures();
    const dir = await mkdtemp(join(tmpdir(), "trendflow-ingest-"));
    const config = testConfig(dir);
    let network = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      network += 1;
      throw new Error("network");
    }) as typeof fetch;
    try {
      const result = await ingest({
        inputPath: files.good15,
        config,
        now: new Date("2026-12-16T12:00:00.000Z"),
      });
      assert.equal(network, 0);
      assert.equal(result.ok, true);
      assert.equal(result.validation.min_capture, "passed");
      assert.equal(result.handoff?.simulated, true);
      assert.equal(result.handoff?.networkCalls, 0);
      assert.equal(result.prepare?.uploadPath, "remux copy");
      assert.equal(result.ledgerEntry?.estimatedCredits, 10);
      assert.equal(result.ledgerEntry?.minutesUsed, 1);
      assert.equal(result.cropVerdict, "not_reviewed");
      assert.ok(result.previewPath);

      const preview = await probeMedia(result.previewPath!);
      assert.ok((preview.video?.width ?? 0) > (preview.video?.height ?? 0));

      const report = await readFile(result.reportPath, "utf8");
      assert.equal(report.includes(SECRET), false);
      assert.match(report, /from docs only \/ unverified/);
      assert.match(report, /simulated/i);
      assert.match(report, /608x1080/);
      assert.match(report, /vertical_crop: not_reviewed/);
      assert.match(report, /upload-links-v2/);
      assert.equal(report.includes("Status: **verified by live test**"), false);

      const ledger = await readFile(config.ledgerPath, "utf8");
      assert.equal(ledger.includes(SECRET), false);
      assert.match(ledger, /remux copy/);

      const again = await ingest({
        inputPath: files.goodShort,
        config,
        now: new Date("2026-12-16T12:05:00.000Z"),
      });
      assert.equal(again.ledgerEntry?.cumulativeEstimatedCredits, 20);

      assert.ok(result.captureId);
      const removed = await deleteCapture({
        capturesPath: config.capturesPath,
        workDir: config.workDir,
        id: result.captureId,
        secrets: [SECRET],
      });
      assert.equal(removed.deleted, true);
      await assert.rejects(access(result.previewPath!));
      const original = await probeMedia(files.good15);
      assert.equal(original.container, "mkv");
      const store = JSON.parse(await readFile(config.capturesPath, "utf8")) as {
        captures: Array<{ id: string; deleted: boolean }>;
      };
      assert.equal(store.captures.find((item) => item.id === result.captureId)?.deleted, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("does not hand off a below-floor recording", async () => {
    const files = await fixtures();
    const dir = await mkdtemp(join(tmpdir(), "trendflow-floor-"));
    const result = await ingest({ inputPath: files.lowRes, config: testConfig(dir) });
    assert.equal(result.ok, false);
    assert.equal(result.validation.min_capture, "failed");
    assert.equal(result.handoff, undefined);
    const report = await readFile(result.reportPath, "utf8");
    assert.match(report, /min_capture: failed/);
    assert.match(report, /record again/i);
  });

  it("does not delete a stored path outside the work directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "trendflow-delete-"));
    const config = testConfig(dir);
    const outside = join(dir, "outside.mkv");
    await mkdir(join(dir, "data"), { recursive: true });
    await writeFile(outside, "keep-me");
    const work = join(dir, "work");
    await writeFile(config.capturesPath, JSON.stringify({
      captures: [
        {
          id: "cap-outside",
          createdAt: "2026-12-16T00:00:00.000Z",
          sourcePath: outside,
          storedFiles: [outside],
          deleted: false,
          deleteNotes: [],
          retentionDays: 30,
          personalData: { deletable: true, modelTraining: "never", advertising: "never" },
        },
      ],
    }));
    const result = await deleteCapture({
      capturesPath: config.capturesPath,
      workDir: work,
      id: "cap-outside",
    });
    assert.equal(result.deleted, true);
    assert.equal((await readFile(outside, "utf8")), "keep-me");
    assert.match(result.notes.join(" "), /outside the work directory/);
  });
});

describe("cli", () => {
  it("prints a dry-run summary without the API key", async () => {
    const files = await fixtures();
    const dir = await mkdtemp(join(tmpdir(), "trendflow-cli-"));
    const result = await runCli(
      [
        "--import",
        "tsx",
        "src/cli.ts",
        "ingest",
        files.goodShort,
        "--dry-run",
        "--reports-dir",
        join(dir, "reports"),
        "--work-dir",
        join(dir, "work"),
        "--data-dir",
        join(dir, "data"),
      ],
      {
        TF_OPUSCLIP_MODE: "live",
        OPUSCLIP_API_KEY: SECRET,
      },
    );
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Dry-run/);
    assert.match(result.stdout, /simulated/);
    assert.match(result.stdout, /estimated credits: 10/);
    assert.equal(result.stdout.includes(SECRET), false);
    assert.equal(result.stderr.includes(SECRET), false);
    const reportName = (await readFile(join(dir, "reports", (await listReports(dir))[0] ?? ""), "utf8"));
    assert.equal(reportName.includes(SECRET), false);
  });
});

function testConfig(dir: string): AppConfig {
  const config = loadConfig({
    env: {
      OPUSCLIP_API_KEY: SECRET,
      TF_OPUSCLIP_MODE: "dry-run",
      TF_STORAGE_BUCKET: "not-a-real-bucket",
    },
    cwd: dir,
  });
  config.reportsDir = join(dir, "reports");
  config.workDir = join(dir, "work");
  config.ledgerPath = join(dir, "data", "usage-ledger.json");
  config.capturesPath = join(dir, "data", "captures.json");
  return config;
}

async function listReports(dir: string): Promise<string[]> {
  const { readdir } = await import("node:fs/promises");
  return readdir(join(dir, "reports"));
}

function runCli(args: string[], env: Record<string, string>): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: repoRoot,
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}
