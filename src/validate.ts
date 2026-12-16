import { formatBytes, formatDuration, formatFps } from "./format.js";
import { MAX_DURATION_S } from "./docs.js";
import { probeMedia, type MediaProbe } from "./probe.js";
import { CommandError } from "./spawn.js";

export type MinCapture = "passed" | "below_target" | "failed";

export interface CaptureValidation {
  accepted: boolean;
  reasons: string[];
  min_capture: MinCapture;
  width: number | null;
  height: number | null;
  fps: number | null;
  duration_s: number | null;
  size_bytes: number | null;
  has_audio: boolean;
  /** Extra context. `accepted` is the structural decision; this is whether the file may be handed off. */
  handoff_allowed: boolean;
  container: string | null;
}

export interface ValidateOptions {
  maxBytes: number;
  maxDurationS?: number;
  /** MP4 is allowed only for the remuxed intermediate, not as an OBS capture. */
  allowMp4Intermediate?: boolean;
}

const FLOOR_LONG = 1280;
const FLOOR_SHORT = 720;
const TARGET_LONG = 1920;
const TARGET_SHORT = 1080;

export async function validateCapture(filePath: string, options: ValidateOptions): Promise<CaptureValidation> {
  try {
    const probe = await probeMedia(filePath);
    return assessProbe(probe, options);
  } catch (error) {
    const reason =
      error instanceof CommandError && error.code === "ENOENT"
        ? "ffprobe is not available, so this file could not be checked."
        : "This file could not be read as a video. Check that the path is a finished OBS recording and try again.";
    return emptyResult([reason]);
  }
}

export function assessProbe(probe: MediaProbe, options: ValidateOptions): CaptureValidation {
  const maxDurationS = options.maxDurationS ?? MAX_DURATION_S;
  const reasons: string[] = [];
  let accepted = true;

  if (probe.container === "mkv") {
    // OBS capture container.
  } else if (probe.container === "mp4" && options.allowMp4Intermediate) {
    // Remuxed intermediate only.
  } else if (probe.container === "mp4") {
    accepted = false;
    reasons.push(
      "This file is an MP4, not an MKV. Record to MKV in OBS. MP4 is accepted only as the remuxed intermediate.",
    );
  } else if (probe.container === "webm") {
    accepted = false;
    reasons.push("This file is a WebM, not an MKV. Record to MKV in OBS and try again.");
  } else {
    accepted = false;
    const seen = probe.formatName || "an unknown container";
    reasons.push(`This file is ${seen}, not an MKV. Record to MKV in OBS and try again.`);
  }

  const video = probe.video;
  if (!video) {
    accepted = false;
    reasons.push("This file has no video track. Add a video source in OBS and record again.");
  }

  if (!probe.hasAudio) {
    accepted = false;
    reasons.push("This file has no audio track. Add a mic or desktop audio source in OBS and record again.");
  }

  if (probe.durationS === null || probe.durationS <= 0) {
    accepted = false;
    reasons.push("This file has no duration. Wait until OBS finishes the recording and try again.");
  } else if (probe.durationS > maxDurationS) {
    accepted = false;
    reasons.push(
      `This recording is ${formatDuration(probe.durationS)}. OpusClip accepts up to ${formatDuration(maxDurationS)}.`,
    );
  }

  if (probe.sizeBytes > options.maxBytes) {
    accepted = false;
    reasons.push(
      `This file is ${formatBytes(probe.sizeBytes)}, over the configured limit of ${formatBytes(options.maxBytes)}. The local-uploads help page caps local files at 10 GB. The API overview caps videos at 30 GB.`,
    );
  }

  const width = video?.width ?? null;
  const height = video?.height ?? null;
  const fps = video?.frameRate ?? null;
  let minCapture: MinCapture = "failed";
  if (video) {
    const quality = assessQuality(width, height, fps);
    if (!quality.ok) accepted = false;
    if (quality.reason) reasons.push(quality.reason);
    if (quality.note) reasons.push(quality.note);
    minCapture = quality.minCapture;
  }

  const roundedFps = fps === null ? null : Math.round(fps * 1000) / 1000;

  return {
    accepted,
    reasons,
    min_capture: minCapture,
    width,
    height,
    fps: roundedFps,
    duration_s: probe.durationS === null ? null : Math.round(probe.durationS * 1000) / 1000,
    size_bytes: probe.sizeBytes,
    has_audio: probe.hasAudio,
    handoff_allowed: accepted && minCapture !== "failed",
    container: probe.container,
  };
}

function assessQuality(
  width: number | null,
  height: number | null,
  fps: number | null,
): { ok: boolean; minCapture: MinCapture; reason: string; note?: string } {
  if (width === null || height === null || width <= 0 || height <= 0) {
    return {
      ok: false,
      minCapture: "failed",
      reason: "This file's video has no resolution. Record at 1280x720 or higher and try again.",
    };
  }
  if (fps === null || fps <= 0) {
    return {
      ok: false,
      minCapture: "failed",
      reason: "This file has no frame rate. Record at 30 or 60 fps and try again.",
    };
  }
  if (!isWholeNumberFps(fps)) {
    return {
      ok: false,
      minCapture: "failed",
      reason: `Frame rate is ${formatFps(fps)} fps, which is not a whole number. OpusClip does not accept non-integer frame rates on local uploads. Record at 30 or 60 fps and try again.`,
    };
  }

  const longSide = Math.max(width, height);
  const shortSide = Math.min(width, height);
  const resolutionMeetsFloor = longSide >= FLOOR_LONG && shortSide >= FLOOR_SHORT;
  const resolutionMeetsTarget = longSide >= TARGET_LONG && shortSide >= TARGET_SHORT;
  const fpsMeetsFloor = fps >= 30;
  const frame = `${width}x${height}`;

  if (!resolutionMeetsFloor && !fpsMeetsFloor) {
    return {
      ok: true,
      minCapture: "failed",
      reason: `Resolution is ${frame} and frame rate is ${formatFps(fps)} fps, under the 720p/30fps floor. Set the OBS output to 1920x1080 and Common FPS Values to 30, then record again.`,
    };
  }
  if (!resolutionMeetsFloor) {
    return {
      ok: true,
      minCapture: "failed",
      reason: `Resolution is ${frame}, under the 720p floor (1280x720). Set the OBS output to 1280x720 or higher (1920x1080 is the target) and record again.`,
    };
  }
  if (!fpsMeetsFloor) {
    return {
      ok: true,
      minCapture: "failed",
      reason: `Frame rate is ${formatFps(fps)} fps, under the 30 fps floor. Set OBS Common FPS Values to 30 or 60 and record again.`,
    };
  }
  if (!resolutionMeetsTarget) {
    return {
      ok: true,
      minCapture: "below_target",
      reason: "",
      note: `below target 1080p/30fps. This file is ${frame} at ${formatFps(fps)} fps, which meets the 720p/30 floor. The target is 1920x1080 at 30 fps.`,
    };
  }
  return { ok: true, minCapture: "passed", reason: "" };
}

function isWholeNumberFps(fps: number): boolean {
  return Math.abs(fps - Math.round(fps)) < 0.001;
}

function emptyResult(reasons: string[]): CaptureValidation {
  return {
    accepted: false,
    reasons,
    min_capture: "failed",
    width: null,
    height: null,
    fps: null,
    duration_s: null,
    size_bytes: null,
    has_audio: false,
    handoff_allowed: false,
    container: null,
  };
}
