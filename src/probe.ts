import { stat } from "node:fs/promises";
import { extname } from "node:path";

import { CommandError, runCommand } from "./spawn.js";

export interface ProbeStream {
  codecType: string;
  codecName: string | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  attachedPic: boolean;
}

export interface MediaProbe {
  filePath: string;
  formatName: string;
  container: "mkv" | "mp4" | "webm" | "other";
  durationS: number | null;
  sizeBytes: number;
  streams: ProbeStream[];
  video: ProbeStream | null;
  hasAudio: boolean;
  videoTrackCount: number;
}

interface FfprobeJson {
  format?: {
    format_name?: string;
    duration?: string;
    size?: string;
  };
  streams?: Array<{
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    r_frame_rate?: string;
    avg_frame_rate?: string;
    disposition?: { attached_pic?: number };
  }>;
}

export function parseFrameRate(rate: string | undefined): number | null {
  if (!rate || rate === "0/0" || rate === "N/A") return null;
  if (rate.includes("/")) {
    const [numText, denText] = rate.split("/");
    const num = Number(numText);
    const den = Number(denText);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return num / den;
  }
  const value = Number(rate);
  return Number.isFinite(value) ? value : null;
}

export function classifyContainer(formatName: string, filePath: string): MediaProbe["container"] {
  const ext = extname(filePath).toLowerCase();
  const parts = formatName.toLowerCase().split(",").map((part) => part.trim());
  const matroska = parts.includes("matroska") || parts.includes("webm");
  const mp4 = parts.includes("mp4") || parts.includes("mov") || parts.includes("m4a");

  if (ext === ".mkv" && matroska) return "mkv";
  if (ext === ".webm") return "webm";
  if ((ext === ".mp4" || ext === ".m4v" || ext === ".mov") && mp4) return "mp4";
  if (ext === ".mkv") return "other";
  if (mp4) return "mp4";
  if (matroska) return "webm";
  return "other";
}

export async function probeMedia(filePath: string): Promise<MediaProbe> {
  let result;
  try {
    result = await runCommand("ffprobe", [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ]);
  } catch (error) {
    if (error instanceof CommandError && error.code === "ENOENT") {
      throw new CommandError("ffprobe is not installed or not on PATH", "ENOENT");
    }
    throw error;
  }

  if (result.code !== 0) {
    throw new CommandError(result.stderr.trim() || "ffprobe could not read this file");
  }

  let parsed: FfprobeJson;
  try {
    parsed = JSON.parse(result.stdout) as FfprobeJson;
  } catch {
    throw new CommandError("ffprobe returned data that was not JSON");
  }

  const fileStat = await stat(filePath);
  const formatName = parsed.format?.format_name ?? "";
  const durationRaw = parsed.format?.duration;
  const durationS = durationRaw === undefined ? null : Number(durationRaw);
  const streams = (parsed.streams ?? []).map(normalizeStream);
  const videoTracks = streams.filter((stream) => stream.codecType === "video" && !stream.attachedPic);
  const hasAudio = streams.some((stream) => stream.codecType === "audio");

  return {
    filePath,
    formatName,
    container: classifyContainer(formatName, filePath),
    durationS: durationS !== null && Number.isFinite(durationS) ? durationS : null,
    sizeBytes: fileStat.size,
    streams,
    video: videoTracks[0] ?? null,
    hasAudio,
    videoTrackCount: videoTracks.length,
  };
}

function normalizeStream(stream: NonNullable<FfprobeJson["streams"]>[number]): ProbeStream {
  const frameRate = parseFrameRate(stream.r_frame_rate) ?? parseFrameRate(stream.avg_frame_rate);
  return {
    codecType: stream.codec_type ?? "unknown",
    codecName: stream.codec_name ?? null,
    width: typeof stream.width === "number" ? stream.width : null,
    height: typeof stream.height === "number" ? stream.height : null,
    frameRate,
    attachedPic: stream.disposition?.attached_pic === 1,
  };
}
