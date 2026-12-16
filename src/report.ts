import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { CaptureValidation } from "./validate.js";
import type { CenterCrop, CropVerdict } from "./crop.js";
import { DOC, DOCS_CHECKED, PLAN } from "./docs.js";
import type { CreditEstimate } from "./credits.js";
import type { LedgerEntry } from "./ledger.js";
import type { PrepareResult } from "./prepare.js";
import type { HandoffResult } from "./opusclip/types.js";
import { assertNoSecrets } from "./redact.js";

export type EvidenceLabel = "verified by live test" | "from docs only / unverified";

export function reportFileName(date: Date): string {
  const stamp = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `o8-handoff-${stamp}.md`;
}

export function renderHandoffReport(input: {
  now: Date;
  sourcePath: string;
  validation: CaptureValidation;
  prepare?: PrepareResult;
  crop?: CenterCrop;
  previewPath?: string;
  previewError?: string;
  cropVerdict: CropVerdict;
  handoff?: HandoffResult;
  estimate?: CreditEstimate;
  ledgerEntry?: LedgerEntry;
  captureId?: string;
  mode: "dry-run" | "live";
  remuxConfigured: boolean;
  storageBucket?: string;
  retentionDays: number;
  error?: string;
}): string {
  const uploadEvidence = evidenceForUpload(input.mode, input.handoff);
  const limitsEvidence: EvidenceLabel = "from docs only / unverified";
  const cropEvidence: EvidenceLabel = "from docs only / unverified";
  const simulated = input.mode !== "live" || !input.handoff || input.handoff.simulated;

  const lines: string[] = [
    "# O8 handoff report",
    "",
    "Lane 1 proof: OBS MKV → OpusClip. This file records the upload method, the plan limits, and the vertical crop.",
    "",
    `- Generated: ${input.now.toISOString()}`,
    `- Docs checked: ${DOCS_CHECKED} against ${DOC.index}`,
    `- Mode: ${input.mode}`,
    `- Simulated: ${simulated ? "yes" : "no"}`,
    `- Source: ${input.sourcePath}`,
    `- Capture id: ${input.captureId ?? "none"}`,
    "",
    "## (a) Upload method and accepted format",
    "",
    `Status: **${uploadEvidence}**`,
    "",
    ...uploadSection(input, uploadEvidence),
    "",
    "## (b) Plan limits and credits / hours",
    "",
    `Status: **${limitsEvidence}**`,
    "",
    ...limitsSection(input),
    "",
    "## (c) Vertical crop",
    "",
    `Status: **${cropEvidence}**`,
    "",
    ...cropSection(input),
    "",
    "## Resume behaviour",
    "",
    "The V2 guide starts a GCS resumable session: POST the signed `url` with the returned `requiredHeaders` and `Content-Length: 0`, then read the `location` header. The next step in that guide is one PUT of the whole file.",
    "",
    "The guide does not document a resume request (no Content-Range, no status query). This slice does not send one. Interrupted-upload resume is not verified. A full-length upload that resumes after a dropped connection still needs a live test.",
    "",
    "## Personal data",
    "",
    `Uploaded recordings are the creator's personal data. This slice stores working files only under the local work directory. They are deletable with \`trendflow delete <id>\`. Retention days recorded for this run: ${input.retentionDays}. Nothing here deletes files on a timer.`,
    "",
    "These files are not used for model training or advertising.",
    "",
    storageLine(input.storageBucket),
    "",
    "Only the owning creator should be able to read or delete a capture. That check is not in this slice, because there is no auth yet.",
    "",
    "## What is still unverified",
    "",
    "Producer slice work should not start until a live OpusClip run, approved by Mark, records these three:",
    "",
    "1. Whether the API accepts an OBS MKV, or only the remuxed MP4, or only a public MP4 URL.",
    "2. The credits and hours actually charged, including the 10-credit minimum on a short file, against the 15-hour / 900-credit monthly cap.",
    "3. Whether the portrait crop keeps a widescreen talking-head and a screen recording. The local preview is only the center strip.",
    "",
    "A dry-run does not close any of those. It is labelled simulated.",
    "",
  ];

  if (input.handoff) {
    lines.push("## Planned requests", "", "Auth headers are redacted. Signed URL query strings are redacted.");
    lines.push("");
    lines.push("```json");
    lines.push(JSON.stringify(input.handoff.plannedRequests, null, 2));
    lines.push("```");
    lines.push("");
  }

  if (input.error) {
    lines.push("## Error", "", input.error, "");
  }

  return lines.join("\n");
}

export async function writeHandoffReport(input: {
  reportsDir: string;
  now: Date;
  markdown: string;
  secrets: Array<string | undefined>;
}): Promise<string> {
  await mkdir(input.reportsDir, { recursive: true });
  assertNoSecrets(input.markdown, input.secrets, "the handoff report");
  const path = join(input.reportsDir, reportFileName(input.now));
  await writeFile(path, input.markdown, "utf8");
  return path;
}

function evidenceForUpload(mode: "dry-run" | "live", handoff: HandoffResult | undefined): EvidenceLabel {
  if (mode === "live" && handoff?.uploadAccepted && !handoff.simulated) return "verified by live test";
  return "from docs only / unverified";
}

function uploadSection(
  input: {
    validation: CaptureValidation;
    prepare?: PrepareResult;
    handoff?: HandoffResult;
    mode: "dry-run" | "live";
    remuxConfigured: boolean;
  },
  evidence: EvidenceLabel,
): string[] {
  const lines: string[] = [];
  lines.push(`- Container seen: ${input.validation.container ?? "unreadable"}`);
  lines.push(`- Validation accepted: ${input.validation.accepted ? "yes" : "no"}`);
  lines.push(`- Handoff allowed: ${input.validation.handoff_allowed ? "yes" : "no"}`);
  lines.push(`- min_capture: ${input.validation.min_capture}`);
  if (input.validation.reasons.length > 0) {
    lines.push("- Validation messages:");
    for (const reason of input.validation.reasons) lines.push(`  - ${reason}`);
  }
  lines.push(`- Remux configured: ${input.remuxConfigured ? "yes" : "no"}`);
  if (input.prepare) {
    lines.push(`- Upload path used: ${input.prepare.uploadPath}`);
    lines.push(`- File prepared for upload: ${input.prepare.uploadFile}`);
    lines.push(`- Original MKV kept: ${input.prepare.originalFile}`);
    for (const note of input.prepare.notes) lines.push(`- ${note}`);
  } else {
    lines.push("- No file was prepared. Handoff did not run.");
  }

  lines.push("");
  lines.push("Documented upload flow (V2 only):");
  lines.push("");
  lines.push(`1. POST https://api.opus.pro/api/upload-links-v2 with \`{"usecase":"LocalUpload"}\`. See ${DOC.uploadV2}.`);
  lines.push("2. POST the signed `url` with every `requiredHeaders` value, plus `Content-Length: 0`. Read `location`.");
  lines.push("3. PUT the file to `location` with `Content-Type: application/octet-stream`.");
  lines.push("4. POST https://api.opus.pro/api/clip-projects with `videoUrl` set to the `uploadId` and `renderPref.layoutAspectRatio` set to `portrait`.");
  lines.push("5. GET https://api.opus.pro/api/exportable-clips?q=findByProjectId&projectId=...");
  lines.push("");
  lines.push("V1 `POST /api/upload-links` is not used. The V2 page says it stops working on December 24, 2026.");
  lines.push("");
  lines.push("MKV on the API is unconfirmed. The upload guide's example file is `test.mp4`. Create-project says `videoUrl` may be a public link or any public S3 link of an MP4 file. The local-uploads help page says you add local MP4 files, up to 10 GB and 10 hours, and that non-integer frame rates are not supported. The video-sources page lists public .mp4 urls and local uploads up to 30 GB for Pro users. A marketing page is not API documentation and is not treated as confirmation.");
  lines.push("");
  if (evidence === "verified by live test" && input.prepare) {
    lines.push(`This live run created a project from the ${input.prepare.uploadPath} file. That does not speak for any path that was not sent.`);
  } else {
    lines.push("No live request was sent, so the accepted format is still unknown.");
  }
  if (input.handoff) {
    lines.push("");
    lines.push(`- Result label: ${input.handoff.label}`);
    lines.push(`- Project id: ${input.handoff.projectId}`);
    lines.push(`- Stage: ${input.handoff.stage}. ${input.handoff.stageNote}`);
    lines.push(`- Network calls: ${input.handoff.networkCalls}`);
  }
  return lines;
}

function limitsSection(input: {
  estimate?: CreditEstimate;
  ledgerEntry?: LedgerEntry;
  mode: "dry-run" | "live";
}): string[] {
  const lines = [
    "API access is on Pro (Beta), Max, and Business. Auth is `Authorization: Bearer <API_KEY>`. The key is not written here.",
    "",
    "| Limit | Figure | Where it is written |",
    "| --- | --- | --- |",
    `| Plans with API | ${PLAN.plansWithApi.join(", ")} | ${DOC.overview} |`,
    `| Rate limit | ${PLAN.rateLimitPerMinute} requests / minute / API key | ${DOC.overview} |`,
    `| Max duration | ${PLAN.maxDurationHours} hours | ${DOC.overview} and ${DOC.limitations} |`,
    `| Max size (API overview) | ${PLAN.maxFileSizeGbApiOverview} GB | ${DOC.overview} |`,
    `| Max size (local uploads help) | ${PLAN.maxFileSizeGbLocalUploadsHelp} GB and 10 hours | ${DOC.localUploads} |`,
    `| Max size (video sources) | 30 GB for Pro users, local uploads | ${DOC.videoSources} |`,
    `| Concurrency | Pro Beta and Max ${PLAN.concurrencyProBetaAndMax}; Business ${PLAN.concurrencyBusiness} | ${DOC.limitations} |`,
    `| Monthly cap | Pro Beta and Max ${PLAN.monthlyHoursProBetaAndMax} hours / ${PLAN.monthlyCreditsProBetaAndMax} credits; Business per contract | ${DOC.limitations} |`,
    `| Credits | 1 credit = 1 minute. API projects minimum ${PLAN.apiProjectMinCredits} credits | ${DOC.overview} |`,
    `| Project storage | Expire after ${PLAN.projectExpireDays} days unless auto-save is on | ${DOC.overview} |`,
    "",
    "The two size caps disagree (10 GB on the local-uploads page, 30 GB on the API overview and the video-sources page). This slice defaults the local reject limit to 10 GB and records both figures.",
    "",
    "At the monthly cap the API returns HTTP 403 with code `API_MONTHLY_CAP_REACHED` (not 429). Over the concurrency limit it returns HTTP 429 with header `X-Cap-Reason: concurrent`.",
    "",
    "The documented clip-project response does not include credits consumed. This slice cannot read the account balance. Credit figures below are estimates from the source duration. They are not a charge.",
  ];

  if (input.estimate && input.ledgerEntry) {
    const entry = input.ledgerEntry;
    lines.push("");
    lines.push(`- Source minutes: ${entry.sourceMinutes}`);
    lines.push(`- Minutes used (ceil): ${entry.minutesUsed}`);
    lines.push(`- Estimated credits (minimum ${PLAN.apiProjectMinCredits} for an API project): ${entry.estimatedCredits}`);
    lines.push(`- Cumulative minutes used this UTC month in the local ledger: ${entry.cumulativeMinutesUsed}`);
    lines.push(`- Cumulative estimated credits this UTC month: ${entry.cumulativeEstimatedCredits} of ${entry.monthlyCapCredits} (${entry.monthlyCapHours} hours)`);
    lines.push(`- Cap remaining, if estimates were charges: ${entry.capRemainingCredits} credits`);
    lines.push(`- Upload path: ${entry.uploadPath}`);
    lines.push(`- Simulated ledger row: ${entry.simulated ? "yes" : "no"}`);
    lines.push(`- Concurrency: ${entry.concurrencyNote}`);
    lines.push("");
    lines.push("The cap comparison counts estimated credits, including the 10-credit minimum, because the cap is written as 15 hours / 900 credits. That billing assumption is not confirmed.");
  } else {
    lines.push("");
    lines.push("No ledger row was written. The file was not handed off.");
  }
  if (input.mode === "live") {
    lines.push("");
    lines.push("A live create still does not verify credits. Compare the dashboard balance before and after, with Mark's approval, to close this item.");
  }
  return lines;
}

function cropSection(input: {
  validation: CaptureValidation;
  crop?: CenterCrop;
  previewPath?: string;
  previewError?: string;
  cropVerdict: CropVerdict;
}): string[] {
  const lines = [
    `Decision (Mark, 2026-12-15): OBS records widescreen (16:9) and OpusClip crops to vertical (9:16). This run asks for \`renderPref.layoutAspectRatio = portrait\`.`,
    "",
    `Documented crop sizes (${DOC.cropFaq}):`,
    "",
    "- 1920x1080 → 608x1080, then upsampled to 1080x1920 because the width is under 1080.",
    "- 3840x2160 → 1215x2160.",
    "- If either side is under 1080, the output is upsampled to 1080x1920.",
    "- 1280x720 → 405x720 is this slice's math (720 × 9/16 = 405), using that same center-strip ratio. The FAQ does not print the 720p numbers.",
    "",
    "The crop keeps the center strip only. Layout flags such as fill, split, and screen are on the clip render-preference schema (`enableFillLayout`, `enableSplitLayout`, `enableScreenLayout`, and others). This request does not set them, so the account's default template would apply. Whether a screen recording survives is not known.",
    "",
    `vertical_crop: ${input.cropVerdict}`,
  ];
  if (input.crop) {
    lines.push("");
    lines.push(`- Source frame: ${input.crop.sourceWidth}x${input.crop.sourceHeight}`);
    lines.push(`- Center 9:16 strip: ${input.crop.cropWidth}x${input.crop.cropHeight} at x=${input.crop.cropX}, y=${input.crop.cropY}`);
    lines.push(
      `- Documented delivery size: ${input.crop.outputWidth}x${input.crop.outputHeight}${input.crop.upsampled ? " (upsampled)" : ""}`,
    );
  } else if (input.validation.width && input.validation.height) {
    lines.push("");
    lines.push("Crop math was skipped because the file was not handed off.");
  }
  if (input.previewPath) {
    lines.push(`- Local side-by-side preview: ${input.previewPath}`);
    lines.push("- The preview is an ffmpeg center crop for a person to look at. It is not an OpusClip render.");
  }
  if (input.previewError) lines.push(`- Preview error: ${input.previewError}`);
  lines.push("");
  if (input.cropVerdict === "not_reviewed") {
    lines.push("Nobody has judged whether the important content survived. Leave `vertical_crop` as `not_reviewed` until a person looks at a real OBS widescreen recording and a screen recording.");
  } else {
    lines.push(`A person set vertical_crop to ${input.cropVerdict} for the local preview. That is not a judgment of OpusClip's own render.`);
  }
  return lines;
}

function storageLine(bucket: string | undefined): string {
  if (!bucket) return "TF_STORAGE_BUCKET is unset. No bucket is created.";
  return `TF_STORAGE_BUCKET is set to a name only (${bucket}). No bucket is created and nothing is uploaded to one.`;
}
