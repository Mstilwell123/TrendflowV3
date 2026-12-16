import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { DEFAULT_MAX_CAPTURE_MB, MAX_DURATION_S, PLAN } from "./docs.js";

export interface AppConfig {
  mode: "dry-run" | "live";
  apiKey?: string;
  orgId?: string;
  maxCaptureBytes: number;
  maxDurationS: number;
  remuxToMp4: boolean;
  retentionDays: number;
  storageBucket?: string;
  ledgerPath: string;
  capturesPath: string;
  reportsDir: string;
  workDir: string;
}

export function loadConfig(options?: { env?: NodeJS.ProcessEnv; cwd?: string }): AppConfig {
  const cwd = options?.cwd ?? process.cwd();
  // A passed-in env is used as-is so tests stay isolated. The CLI reads .env
  // without overriding variables that are already set, and never prints it.
  const env: NodeJS.ProcessEnv = options?.env ?? { ...readDotEnv(cwd), ...process.env };
  const dataDir = resolve(cwd, "data");
  const mode = env.TF_OPUSCLIP_MODE === "live" ? "live" : "dry-run";
  const apiKey = blankToUndefined(env.OPUSCLIP_API_KEY);
  const orgId = blankToUndefined(env.OPUSCLIP_ORG_ID);
  const storageBucket = blankToUndefined(env.TF_STORAGE_BUCKET);

  return {
    mode,
    apiKey,
    orgId,
    maxCaptureBytes: parsePositiveInt(env.TF_MAX_CAPTURE_MB, DEFAULT_MAX_CAPTURE_MB) * 1024 * 1024,
    maxDurationS: MAX_DURATION_S,
    remuxToMp4: parseBool(env.TF_OPUSCLIP_REMUX_TO_MP4, true),
    retentionDays: parsePositiveInt(env.TF_CAPTURE_RETENTION_DAYS, PLAN.projectExpireDays),
    storageBucket,
    ledgerPath: resolve(dataDir, "usage-ledger.json"),
    capturesPath: resolve(dataDir, "captures.json"),
    reportsDir: resolve(cwd, "reports"),
    workDir: resolve(cwd, "work"),
  };
}

function readDotEnv(cwd: string): Record<string, string> {
  try {
    const text = readFileSync(resolve(cwd, ".env"), "utf8");
    const out: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function blankToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}
