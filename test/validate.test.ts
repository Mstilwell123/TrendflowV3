import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_MAX_CAPTURE_MB, MAX_DURATION_S } from "../src/docs.js";
import { validateCapture } from "../src/validate.js";
import { fixtures } from "./fixtures.js";

const limits = { maxBytes: DEFAULT_MAX_CAPTURE_MB * 1024 * 1024 };

describe("validateCapture", () => {
  it("accepts a 15 second 1080p30 MKV with video and audio", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.good15, limits);
    assert.equal(result.accepted, true);
    assert.equal(result.handoff_allowed, true);
    assert.equal(result.min_capture, "passed");
    assert.equal(result.has_audio, true);
    assert.equal(result.width, 1920);
    assert.equal(result.height, 1080);
    assert.equal(result.fps, 30);
    assert.ok(result.duration_s !== null && result.duration_s >= 14.5 && result.duration_s <= 16);
    assert.ok((result.size_bytes ?? 0) > 0);
    assert.deepEqual(result.reasons, []);
    assert.equal(MAX_DURATION_S, 10 * 60 * 60);
  });

  it("rejects a silent file", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.silent, limits);
    assert.equal(result.accepted, false);
    assert.equal(result.handoff_allowed, false);
    assert.match(result.reasons.join(" "), /no audio track/i);
  });

  it("rejects a file with no video", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.noVideo, limits);
    assert.equal(result.accepted, false);
    assert.match(result.reasons.join(" "), /no video track/i);
  });

  it("rejects a non-MKV file", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.mp4, limits);
    assert.equal(result.accepted, false);
    assert.match(result.reasons.join(" "), /MP4, not an MKV/);
  });

  it("accepts MP4 only as the remuxed intermediate", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.mp4, { ...limits, allowMp4Intermediate: true });
    assert.equal(result.accepted, true);
    assert.equal(result.container, "mp4");
    assert.equal(result.min_capture, "passed");
  });

  it("rejects an oversized file", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.goodShort, { maxBytes: 100 });
    assert.equal(result.accepted, false);
    assert.match(result.reasons.join(" "), /over the configured limit/);
  });

  it("flags under 720p as min_capture=failed with a fix step", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.lowRes, limits);
    assert.equal(result.min_capture, "failed");
    assert.equal(result.handoff_allowed, false);
    assert.match(result.reasons.join(" "), /640x360/);
    assert.match(result.reasons.join(" "), /720p floor/);
    assert.match(result.reasons.join(" "), /record again/i);
  });

  it("flags under 30fps as min_capture=failed with a fix step", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.lowFps, limits);
    assert.equal(result.min_capture, "failed");
    assert.equal(result.fps, 24);
    assert.match(result.reasons.join(" "), /under the 30 fps floor/);
    assert.match(result.reasons.join(" "), /30 or 60/);
  });

  it("allows 720p30 with a below-target note", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.p720, limits);
    assert.equal(result.accepted, true);
    assert.equal(result.handoff_allowed, true);
    assert.equal(result.min_capture, "below_target");
    assert.match(result.reasons.join(" "), /below target 1080p\/30fps/);
  });

  it("rejects a non-integer frame rate for local upload", async () => {
    const files = await fixtures();
    const result = await validateCapture(files.fractional, limits);
    assert.equal(result.accepted, false);
    assert.equal(result.handoff_allowed, false);
    assert.equal(result.min_capture, "failed");
    assert.match(result.reasons.join(" "), /not a whole number/);
    assert.match(result.reasons.join(" "), /30 or 60 fps/);
  });
});
