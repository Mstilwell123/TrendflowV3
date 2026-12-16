import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { MONTHLY_CAP_CREDITS, type CreditEstimate } from "./credits.js";
import { PLAN } from "./docs.js";
import type { UploadPath } from "./prepare.js";
import { assertNoSecrets } from "./redact.js";

export interface LedgerEntry {
  id: string;
  at: string;
  month: string;
  sourceFile: string;
  uploadPath: UploadPath;
  durationS: number;
  sourceMinutes: number;
  minutesUsed: number;
  estimatedCredits: number;
  cumulativeMinutesUsed: number;
  cumulativeEstimatedCredits: number;
  monthlyCapCredits: number;
  monthlyCapHours: number;
  capRemainingCredits: number;
  concurrencyNote: string;
  simulated: boolean;
  mode: "dry-run" | "live";
}

export interface LedgerFile {
  entries: LedgerEntry[];
}

export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function concurrencyNote(): string {
  return `Pro Beta and Max: up to ${PLAN.concurrencyProBetaAndMax} projects in parallel. Business: up to ${PLAN.concurrencyBusiness}. Going over the limit returns HTTP 429 with header X-Cap-Reason: concurrent. This slice records the note and does not track in-flight projects.`;
}

export function totalsForMonth(entries: LedgerEntry[], month: string): { minutesUsed: number; estimatedCredits: number } {
  return entries
    .filter((entry) => entry.month === month)
    .reduce(
      (sum, entry) => ({
        minutesUsed: sum.minutesUsed + entry.minutesUsed,
        estimatedCredits: sum.estimatedCredits + entry.estimatedCredits,
      }),
      { minutesUsed: 0, estimatedCredits: 0 },
    );
}

export function buildLedgerEntry(input: {
  id: string;
  at: Date;
  sourceFile: string;
  uploadPath: UploadPath;
  durationS: number;
  estimate: CreditEstimate;
  priorEntries: LedgerEntry[];
  simulated: boolean;
  mode: "dry-run" | "live";
}): LedgerEntry {
  const month = monthKey(input.at);
  const prior = totalsForMonth(input.priorEntries, month);
  const cumulativeEstimatedCredits = prior.estimatedCredits + input.estimate.estimatedCredits;
  return {
    id: input.id,
    at: input.at.toISOString(),
    month,
    sourceFile: input.sourceFile,
    uploadPath: input.uploadPath,
    durationS: input.durationS,
    sourceMinutes: round3(input.estimate.sourceMinutes),
    minutesUsed: input.estimate.minutesUsed,
    estimatedCredits: input.estimate.estimatedCredits,
    cumulativeMinutesUsed: prior.minutesUsed + input.estimate.minutesUsed,
    cumulativeEstimatedCredits,
    monthlyCapCredits: MONTHLY_CAP_CREDITS,
    monthlyCapHours: PLAN.monthlyHoursProBetaAndMax,
    capRemainingCredits: MONTHLY_CAP_CREDITS - cumulativeEstimatedCredits,
    concurrencyNote: concurrencyNote(),
    simulated: input.simulated,
    mode: input.mode,
  };
}

export async function readLedger(ledgerPath: string): Promise<LedgerFile> {
  try {
    const raw = await readFile(ledgerPath, "utf8");
    const parsed = JSON.parse(raw) as LedgerFile;
    if (!parsed || !Array.isArray(parsed.entries)) return { entries: [] };
    return parsed;
  } catch (error) {
    if (isNotFound(error)) return { entries: [] };
    throw error;
  }
}

export async function writeLedger(ledgerPath: string, ledger: LedgerFile, secrets: Array<string | undefined>): Promise<void> {
  await mkdir(dirname(ledgerPath), { recursive: true });
  const text = `${JSON.stringify(ledger, null, 2)}\n`;
  assertNoSecrets(text, secrets, "the usage ledger");
  await writeFile(ledgerPath, text, "utf8");
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
