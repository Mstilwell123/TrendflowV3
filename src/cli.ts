#!/usr/bin/env node
import { resolve } from "node:path";

import { deleteCapture } from "./captures.js";
import { loadConfig, type AppConfig } from "./config.js";
import { isCropVerdict, type CropVerdict } from "./crop.js";
import { ingest } from "./ingest.js";
import { redactSecrets } from "./redact.js";

interface ParsedArgs {
  command: string | undefined;
  positionals: string[];
  flags: Map<string, string | true>;
}

function main(): Promise<void> {
  const parsed = parseArgs(process.argv);
  if (!parsed.command || parsed.command === "help" || parsed.flags.has("help")) {
    printHelp();
    return Promise.resolve();
  }
  if (parsed.command === "ingest") return runIngest(parsed);
  if (parsed.command === "delete") return runDelete(parsed);
  console.error(`Unknown command "${parsed.command}".`);
  printHelp();
  process.exitCode = 2;
  return Promise.resolve();
}

async function runIngest(parsed: ParsedArgs): Promise<void> {
  const file = parsed.positionals[0];
  if (!file) {
    console.error("Give the path to an MKV: trendflow ingest <file.mkv> [--dry-run]");
    process.exitCode = 2;
    return;
  }

  const config = applyPathFlags(loadConfig(), parsed.flags);
  if (parsed.flags.has("dry-run")) config.mode = "dry-run";
  if (config.mode === "live" && !config.apiKey) {
    console.error("TF_OPUSCLIP_MODE=live but OPUSCLIP_API_KEY is empty. Staying in dry-run.");
    config.mode = "dry-run";
  }

  const verdictFlag = parsed.flags.get("crop-verdict");
  let cropVerdict: CropVerdict = "not_reviewed";
  if (typeof verdictFlag === "string") {
    if (!isCropVerdict(verdictFlag)) {
      console.error("crop-verdict must be kept, partial, lost, or not_reviewed.");
      process.exitCode = 2;
      return;
    }
    cropVerdict = verdictFlag;
  }

  const secret = config.apiKey;
  const say = (message: string) => console.log(redactSecrets(message, [secret]));
  const warn = (message: string) => console.error(redactSecrets(message, [secret]));

  if (config.mode === "live") {
    warn("Live mode. This spends OpusClip credits and counts against the monthly cap. Mark has to approve that before this runs.");
  } else {
    say("Dry-run. No network call. The OpusClip result is simulated.");
  }

  const result = await ingest({ inputPath: resolve(file), config, cropVerdict });
  say(`min_capture=${result.validation.min_capture}`);
  say(`accepted=${result.validation.accepted}`);
  for (const reason of result.validation.reasons) say(reason);
  if (result.prepare) say(`upload path: ${result.prepare.uploadPath}`);
  if (result.handoff) {
    say(`project: ${result.handoff.projectId} (${result.handoff.label})`);
    say(`network calls: ${result.handoff.networkCalls}`);
  }
  if (result.ledgerEntry) {
    say(`estimated credits: ${result.ledgerEntry.estimatedCredits}`);
    say(
      `ledger this month: ${result.ledgerEntry.cumulativeEstimatedCredits} of ${result.ledgerEntry.monthlyCapCredits} estimated credits`,
    );
  }
  say(`vertical_crop=${result.cropVerdict}`);
  say(`report: ${result.reportPath}`);
  if (!result.ok) {
    warn("Handoff was not completed.");
    process.exitCode = 1;
  }
}

async function runDelete(parsed: ParsedArgs): Promise<void> {
  const id = parsed.positionals[0];
  if (!id) {
    console.error("Give a capture id: trendflow delete <capture-id>");
    process.exitCode = 2;
    return;
  }
  const config = applyPathFlags(loadConfig(), parsed.flags);
  const result = await deleteCapture({
    capturesPath: config.capturesPath,
    workDir: config.workDir,
    id,
    secrets: [config.apiKey],
  });
  const say = (message: string) => console.log(redactSecrets(message, [config.apiKey]));
  say(`deleted=${result.deleted}`);
  for (const note of result.notes) say(note);
  for (const file of result.removed) say(`removed ${file}`);
  if (!result.deleted) process.exitCode = 1;
}

function applyPathFlags(config: AppConfig, flags: Map<string, string | true>): AppConfig {
  const work = flags.get("work-dir");
  const reports = flags.get("reports-dir");
  const data = flags.get("data-dir");
  if (typeof work === "string") config.workDir = resolve(work);
  if (typeof reports === "string") config.reportsDir = resolve(reports);
  if (typeof data === "string") {
    const dir = resolve(data);
    config.ledgerPath = resolve(dir, "usage-ledger.json");
    config.capturesPath = resolve(dir, "captures.json");
  }
  return config;
}

function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  const command = args[0];
  const flags = new Map<string, string | true>();
  const positionals: string[] = [];
  for (let index = 1; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--dry-run") {
      flags.set("dry-run", true);
      continue;
    }
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = args[index + 1];
      if (!next || next.startsWith("--")) flags.set(key, true);
      else {
        flags.set(key, next);
        index += 1;
      }
      continue;
    }
    positionals.push(arg);
  }
  return { command, positionals, flags };
}

function printHelp(): void {
  console.log(`TrendFlow Lane 1 ingest

Usage
  trendflow ingest <file.mkv> [--dry-run] [--crop-verdict kept|partial|lost|not_reviewed]
  trendflow delete <capture-id>

Live calls run only when TF_OPUSCLIP_MODE=live and OPUSCLIP_API_KEY is set.
They spend credits. Mark has to approve that first. --dry-run forces a simulated run.
`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Ingest failed";
  console.error(redactSecrets(message, [process.env.OPUSCLIP_API_KEY]));
  process.exitCode = 1;
});
