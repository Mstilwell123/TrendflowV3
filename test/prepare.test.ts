import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { probeMedia } from "../src/probe.js";
import { prepareForOpusClip, UPLOAD_PATH } from "../src/prepare.js";
import { fixtures } from "./fixtures.js";

describe("prepare", () => {
  it("remuxes MKV to MP4 by stream copy and keeps the original", async () => {
    const files = await fixtures();
    const dir = await mkdtemp(join(tmpdir(), "trendflow-remux-"));
    const output = join(dir, "upload.mp4");
    const before = await probeMedia(files.goodShort);
    const result = await prepareForOpusClip({
      sourcePath: files.goodShort,
      remuxToMp4: true,
      outputPath: output,
    });
    assert.equal(result.uploadPath, UPLOAD_PATH.remuxCopy);
    assert.equal(result.originalFile, files.goodShort);
    assert.equal(result.commands.length, 1);
    assert.ok(result.commands[0]?.includes("copy"));
    assert.equal(result.commands[0]?.includes("libx264"), false);

    const after = await probeMedia(output);
    assert.equal(after.container, "mp4");
    assert.equal(after.hasAudio, true);
    assert.equal(after.video?.codecName, before.video?.codecName);
    assert.equal(after.video?.width, 1920);
    assert.equal(after.video?.height, 1080);
    const stillThere = await probeMedia(files.goodShort);
    assert.equal(stillThere.container, "mkv");
  });

  it("re-encodes when stream copy cannot make an MP4", async () => {
    const files = await fixtures();
    const dir = await mkdtemp(join(tmpdir(), "trendflow-encode-"));
    const output = join(dir, "upload.mp4");
    const result = await prepareForOpusClip({
      sourcePath: files.ffv1,
      remuxToMp4: true,
      outputPath: output,
    });
    assert.equal(result.uploadPath, UPLOAD_PATH.reEncode);
    assert.equal(result.commands.length, 2);
    assert.ok(result.commands[0]?.includes("copy"));
    assert.ok(result.commands[1]?.includes("libx264"));
    const after = await probeMedia(output);
    assert.equal(after.container, "mp4");
    assert.equal(after.video?.codecName, "h264");
    assert.equal(after.hasAudio, true);
  });

  it("keeps the MKV when remux is off", async () => {
    const files = await fixtures();
    const result = await prepareForOpusClip({
      sourcePath: files.goodShort,
      remuxToMp4: false,
      outputPath: join(tmpdir(), "unused.mp4"),
    });
    assert.equal(result.uploadPath, UPLOAD_PATH.directMkv);
    assert.equal(result.uploadFile, files.goodShort);
    assert.deepEqual(result.commands, []);
  });
});
