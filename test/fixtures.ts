import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runCommand } from "../src/spawn.js";

export interface Fixtures {
  dir: string;
  good15: string;
  goodShort: string;
  silent: string;
  noVideo: string;
  mp4: string;
  lowRes: string;
  lowFps: string;
  p720: string;
  fractional: string;
  ffv1: string;
}

let pending: Promise<Fixtures> | null = null;

export function fixtures(): Promise<Fixtures> {
  if (!pending) pending = build();
  return pending;
}

async function build(): Promise<Fixtures> {
  const dir = await mkdtemp(join(tmpdir(), "trendflow-fixtures-"));
  const good15 = join(dir, "good-15s.mkv");
  const goodShort = join(dir, "good-short.mkv");
  const silent = join(dir, "silent.mkv");
  const noVideo = join(dir, "no-video.mkv");
  const mp4 = join(dir, "clip.mp4");
  const lowRes = join(dir, "low-res.mkv");
  const lowFps = join(dir, "low-fps.mkv");
  const p720 = join(dir, "720p30.mkv");
  const fractional = join(dir, "fractional.mkv");
  const ffv1 = join(dir, "ffv1.mkv");

  await Promise.all([
    encode(good15, ["-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "15", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(goodShort, ["-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(silent, ["-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-an"]),
    encode(noVideo, ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:a", "aac"]),
    encode(mp4, ["-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(lowRes, ["-f", "lavfi", "-i", "testsrc=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(lowFps, ["-f", "lavfi", "-i", "testsrc=size=1280x720:rate=24", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(p720, ["-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(fractional, ["-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30000/1001", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]),
    encode(ffv1, ["-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "0.4", "-c:v", "ffv1", "-c:a", "pcm_s16le", "-shortest"]),
  ]);

  return { dir, good15, goodShort, silent, noVideo, mp4, lowRes, lowFps, p720, fractional, ffv1 };
}

async function encode(output: string, args: string[]): Promise<void> {
  const result = await runCommand("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args, output]);
  if (result.code !== 0) {
    throw new Error(`fixture encode failed for ${output}: ${result.stderr}`);
  }
}

export const SECRET = "sk-test-secret-do-not-leak";
