import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";

import { readCaptures, writeCaptures, type CaptureRecord } from "./captures.js";
import type { AppConfig } from "./config.js";
import { estimateCredits } from "./credits.js";
import { centerCrop9x16, writeCenterCropPreview, type CropVerdict } from "./crop.js";
import { buildLedgerEntry, readLedger, writeLedger, type LedgerEntry } from "./ledger.js";
import { createOpusClipClient } from "./opusclip/client.js";
import type { HandoffResult, OpusClipClient } from "./opusclip/types.js";
import { prepareForOpusClip, type PrepareResult } from "./prepare.js";
import { renderHandoffReport, writeHandoffReport } from "./report.js";
import { validateCapture, type CaptureValidation } from "./validate.js";

export interface IngestResult {
  ok: boolean;
  validation: CaptureValidation;
  prepare?: PrepareResult;
  previewPath?: string;
  handoff?: HandoffResult;
  ledgerEntry?: LedgerEntry;
  captureId?: string;
  reportPath: string;
  cropVerdict: CropVerdict;
}

export async function ingest(options: {
  inputPath: string;
  config: AppConfig;
  cropVerdict?: CropVerdict;
  now?: Date;
  client?: OpusClipClient;
}): Promise<IngestResult> {
  const now = options.now ?? new Date();
  const config = options.config;
  const secrets = [config.apiKey];
  const cropVerdict = options.cropVerdict ?? "not_reviewed";
  const mode = options.client?.mode ?? (config.mode === "live" && config.apiKey ? "live" : "dry-run");
  const validation = await validateCapture(options.inputPath, {
    maxBytes: config.maxCaptureBytes,
    maxDurationS: config.maxDurationS,
  });

  const base = {
    now,
    sourcePath: options.inputPath,
    validation,
    cropVerdict,
    mode,
    remuxConfigured: config.remuxToMp4,
    storageBucket: config.storageBucket,
    retentionDays: config.retentionDays,
  };

  if (!validation.handoff_allowed || validation.duration_s === null || validation.width === null || validation.height === null) {
    const reportPath = await writeHandoffReport({
      reportsDir: config.reportsDir,
      now,
      secrets,
      markdown: renderHandoffReport(base),
    });
    return { ok: false, validation, reportPath, cropVerdict };
  }

  const captureId = randomUUID();
  const captureDir = join(config.workDir, "captures", captureId);
  const storedFiles: string[] = [];
  let prepare: PrepareResult;
  try {
    prepare = await prepareForOpusClip({
      sourcePath: options.inputPath,
      remuxToMp4: config.remuxToMp4,
      outputPath: join(captureDir, "upload.mp4"),
    });
  } catch (error) {
    const reportPath = await writeHandoffReport({
      reportsDir: config.reportsDir,
      now,
      secrets,
      markdown: renderHandoffReport({
        ...base,
        error: error instanceof Error ? error.message : "Prepare failed",
      }),
    });
    return { ok: false, validation, reportPath, cropVerdict, captureId };
  }
  if (prepare.uploadFile !== prepare.originalFile) storedFiles.push(prepare.uploadFile);

  const intermediate = await validateCapture(prepare.uploadFile, {
    maxBytes: config.maxCaptureBytes,
    maxDurationS: config.maxDurationS,
    allowMp4Intermediate: prepare.uploadPath !== "direct MKV",
  });
  if (!intermediate.handoff_allowed) {
    const reportPath = await writeHandoffReport({
      reportsDir: config.reportsDir,
      now,
      secrets,
      markdown: renderHandoffReport({
        ...base,
        prepare,
        validation: intermediate,
        error: "The prepared file failed validation, so it was not handed off.",
      }),
    });
    await rememberCapture(config, secrets, captureRecord(captureId, now, options.inputPath, storedFiles, config.retentionDays, prepare.uploadPath));
    return { ok: false, validation: intermediate, prepare, reportPath, cropVerdict, captureId };
  }

  const crop = centerCrop9x16(validation.width, validation.height);
  const previewPath = join(captureDir, "crop-preview.png");
  let previewError: string | undefined;
  try {
    await writeCenterCropPreview(prepare.originalFile, crop, previewPath);
    storedFiles.push(previewPath);
  } catch (error) {
    previewError = error instanceof Error ? error.message : "Preview failed";
    const reportPath = await writeHandoffReport({
      reportsDir: config.reportsDir,
      now,
      secrets,
      markdown: renderHandoffReport({
        ...base,
        prepare,
        crop,
        previewError,
        error: "The crop preview failed, so the file was not handed off.",
      }),
    });
    await rememberCapture(config, secrets, captureRecord(captureId, now, options.inputPath, storedFiles, config.retentionDays, prepare.uploadPath));
    return { ok: false, validation, prepare, reportPath, cropVerdict, captureId };
  }

  await rememberCapture(config, secrets, captureRecord(captureId, now, options.inputPath, storedFiles, config.retentionDays, prepare.uploadPath));

  const client = options.client ?? createOpusClipClient(config);
  let handoff: HandoffResult;
  try {
    handoff = await client.handoff({
      uploadFile: prepare.uploadFile,
      originalFile: prepare.originalFile,
      uploadPath: prepare.uploadPath,
      durationS: validation.duration_s,
      width: validation.width,
      height: validation.height,
      title: basename(options.inputPath),
    });
  } catch (error) {
    const reportPath = await writeHandoffReport({
      reportsDir: config.reportsDir,
      now,
      secrets,
      markdown: renderHandoffReport({
        ...base,
        prepare,
        crop,
        previewPath,
        error: error instanceof Error ? error.message : "Handoff failed",
      }),
    });
    return { ok: false, validation, prepare, previewPath, reportPath, cropVerdict, captureId };
  }

  const estimate = estimateCredits(validation.duration_s);
  const ledger = await readLedger(config.ledgerPath);
  const ledgerEntry = buildLedgerEntry({
    id: captureId,
    at: now,
    sourceFile: options.inputPath,
    uploadPath: prepare.uploadPath,
    durationS: validation.duration_s,
    estimate,
    priorEntries: ledger.entries,
    simulated: handoff.simulated,
    mode: handoff.mode,
  });
  ledger.entries.push(ledgerEntry);
  await writeLedger(config.ledgerPath, ledger, secrets);

  const reportPath = await writeHandoffReport({
    reportsDir: config.reportsDir,
    now,
    secrets,
    markdown: renderHandoffReport({
      ...base,
      prepare,
      crop,
      previewPath,
      handoff,
      estimate,
      ledgerEntry,
      captureId,
    }),
  });

  return {
    ok: true,
    validation,
    prepare,
    previewPath,
    handoff,
    ledgerEntry,
    captureId,
    reportPath,
    cropVerdict,
  };
}

function captureRecord(
  id: string,
  now: Date,
  sourcePath: string,
  storedFiles: string[],
  retentionDays: number,
  uploadPath: string,
): CaptureRecord {
  return {
    id,
    createdAt: now.toISOString(),
    sourcePath,
    storedFiles,
    uploadPath,
    deleted: false,
    deleteNotes: [],
    retentionDays,
    personalData: {
      deletable: true,
      modelTraining: "never",
      advertising: "never",
    },
  };
}

async function rememberCapture(config: AppConfig, secrets: Array<string | undefined>, record: CaptureRecord): Promise<void> {
  const store = await readCaptures(config.capturesPath);
  store.captures.push(record);
  await writeCaptures(config.capturesPath, store, secrets);
}
