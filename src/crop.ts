import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import { runCommand } from "./spawn.js";

export const CROP_VERDICTS = ["kept", "partial", "lost", "not_reviewed"] as const;
export type CropVerdict = (typeof CROP_VERDICTS)[number];

export function isCropVerdict(value: string): value is CropVerdict {
  return (CROP_VERDICTS as readonly string[]).includes(value);
}

export interface CenterCrop {
  sourceWidth: number;
  sourceHeight: number;
  cropWidth: number;
  cropHeight: number;
  cropX: number;
  cropY: number;
  /** Size after the documented upsample rule (either side under 1080 → 1080x1920). */
  outputWidth: number;
  outputHeight: number;
  upsampled: boolean;
}

/**
 * Center 9:16 crop.
 * Documented examples (get-clips FAQ): 1920x1080 → 608x1080, 3840x2160 → 1215x2160.
 * 1280x720 → 405x720 is the same ratio (height * 9/16), not a number printed in the FAQ.
 * 1080 * 9/16 = 607.5, and the FAQ rounds that to 608.
 */
export function centerCrop9x16(width: number, height: number): CenterCrop {
  const sourceRatio = width / height;
  const targetRatio = 9 / 16;
  let cropWidth: number;
  let cropHeight: number;

  if (sourceRatio > targetRatio + 1e-9) {
    cropHeight = height;
    cropWidth = Math.round((height * 9) / 16);
    if (cropWidth > width) cropWidth = width;
  } else if (sourceRatio < targetRatio - 1e-9) {
    cropWidth = width;
    cropHeight = Math.round((width * 16) / 9);
    if (cropHeight > height) cropHeight = height;
  } else {
    cropWidth = width;
    cropHeight = height;
  }

  const cropX = Math.floor((width - cropWidth) / 2);
  const cropY = Math.floor((height - cropHeight) / 2);
  const upsampled = cropWidth < 1080 || cropHeight < 1080;

  return {
    sourceWidth: width,
    sourceHeight: height,
    cropWidth,
    cropHeight,
    cropX,
    cropY,
    outputWidth: upsampled ? 1080 : cropWidth,
    outputHeight: upsampled ? 1920 : cropHeight,
    upsampled,
  };
}

export async function writeCenterCropPreview(inputPath: string, crop: CenterCrop, outputPath: string): Promise<void> {
  await mkdir(dirname(outputPath), { recursive: true });
  const filter = [
    "[0:v]split[full][strip]",
    "[full]scale=-2:540,format=rgb24[left]",
    `[strip]format=rgb24,crop=${crop.cropWidth}:${crop.cropHeight}:${crop.cropX}:${crop.cropY},scale=-2:540,format=rgb24[right]`,
    "[left][right]hstack=inputs=2",
  ].join(";");

  const result = await runCommand("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-filter_complex",
    filter,
    "-frames:v",
    "1",
    outputPath,
  ]);

  if (result.code !== 0) {
    const tail = result.stderr.trim().split("\n").slice(-8).join(" ");
    throw new Error(`Could not write the crop preview. ${tail}`.trim());
  }
}
