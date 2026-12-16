import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { centerCrop9x16 } from "../src/crop.js";

describe("center crop", () => {
  it("matches the documented 1920x1080 center strip", () => {
    const crop = centerCrop9x16(1920, 1080);
    assert.equal(crop.cropWidth, 608);
    assert.equal(crop.cropHeight, 1080);
    assert.equal(crop.cropX, 656);
    assert.equal(crop.cropY, 0);
    assert.equal(crop.upsampled, true);
    assert.equal(crop.outputWidth, 1080);
    assert.equal(crop.outputHeight, 1920);
  });

  it("matches the documented 4K center strip", () => {
    const crop = centerCrop9x16(3840, 2160);
    assert.equal(crop.cropWidth, 1215);
    assert.equal(crop.cropHeight, 2160);
    assert.equal(crop.upsampled, false);
    assert.equal(crop.outputWidth, 1215);
    assert.equal(crop.outputHeight, 2160);
  });

  it("computes about 405x720 for a 720p frame", () => {
    const crop = centerCrop9x16(1280, 720);
    assert.equal(crop.cropWidth, 405);
    assert.equal(crop.cropHeight, 720);
    assert.equal(crop.upsampled, true);
    assert.equal(crop.outputWidth, 1080);
    assert.equal(crop.outputHeight, 1920);
  });
});
