import { mkdir, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";

import { runCommand } from "./spawn.js";

export const UPLOAD_PATH = {
  directMkv: "direct MKV",
  remuxCopy: "remux copy",
  reEncode: "re-encode",
} as const;

export type UploadPath = (typeof UPLOAD_PATH)[keyof typeof UPLOAD_PATH];

export interface PrepareResult {
  uploadPath: UploadPath;
  uploadFile: string;
  originalFile: string;
  commands: string[][];
  notes: string[];
}

export async function prepareForOpusClip(input: {
  sourcePath: string;
  remuxToMp4: boolean;
  outputPath: string;
}): Promise<PrepareResult> {
  if (!input.remuxToMp4) {
    return {
      uploadPath: UPLOAD_PATH.directMkv,
      uploadFile: input.sourcePath,
      originalFile: input.sourcePath,
      commands: [],
      notes: [
        "Remux is off. The planned upload is the original MKV. The OpusClip API docs do not confirm that MKV is accepted.",
      ],
    };
  }

  await mkdir(dirname(input.outputPath), { recursive: true });
  const copyArgs = ["-y", "-hide_banner", "-loglevel", "error", "-i", input.sourcePath, "-map", "0:v:0", "-map", "0:a:0", "-c", "copy", input.outputPath];
  const copy = await runCommand("ffmpeg", copyArgs);
  const copyOk = copy.code === 0 && (await fileNonEmpty(input.outputPath));

  if (copyOk) {
    return {
      uploadPath: UPLOAD_PATH.remuxCopy,
      uploadFile: input.outputPath,
      originalFile: input.sourcePath,
      commands: [ffmpegCommand(copyArgs)],
      notes: [
        "Stream copy (ffmpeg -c copy). The original MKV was kept. Video and audio were not re-encoded.",
      ],
    };
  }

  await rm(input.outputPath, { force: true });
  const encodeArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    input.sourcePath,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    input.outputPath,
  ];
  const encoded = await runCommand("ffmpeg", encodeArgs);
  if (encoded.code !== 0 || !(await fileNonEmpty(input.outputPath))) {
    const tail = (encoded.stderr || copy.stderr).trim().split("\n").slice(-6).join(" ");
    throw new Error(`Could not remux or re-encode this recording to MP4. ${tail}`.trim());
  }

  return {
    uploadPath: UPLOAD_PATH.reEncode,
    uploadFile: input.outputPath,
    originalFile: input.sourcePath,
    commands: [ffmpegCommand(copyArgs), ffmpegCommand(encodeArgs)],
    notes: [
      "Stream copy failed (often an incompatible codec in the MP4 container). Fell back to a lossy re-encode with libx264 and AAC. The original MKV was kept.",
    ],
  };
}

async function fileNonEmpty(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.size > 0;
  } catch {
    return false;
  }
}

function ffmpegCommand(args: string[]): string[] {
  return ["ffmpeg", ...args];
}
