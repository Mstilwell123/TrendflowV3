# TrendFlow V3 — Lane 1, first slice

This slice proves the handoff from an OBS recording to OpusClip. It is Lane 1 (Live Capture) only. Lane 2 (AI UGC) is not in this repo.

The creator records once in OBS as widescreen (16:9) MKV. This tool checks the file, optionally remuxes it to MP4, and prepares an OpusClip project that asks for a vertical (9:16) crop. The default run is a dry-run: nothing is uploaded and the OpusClip result is simulated.

Spec item **O8** is the point of the slice. Producer work should not start until a live OpusClip run, approved by Mark, records three things: the upload method OpusClip actually accepts, the credits and hours charged, and whether the vertical crop keeps the picture (including a screen recording).

Docs below were checked on **2026-12-16** against [https://help.opus.pro/llms.txt](https://help.opus.pro/llms.txt). Anything not on those pages is called out as unknown.

## What you need

- Node.js 22 or newer
- `ffmpeg` and `ffprobe` on `PATH`

No database, object store, or OpusClip account is created here.

## Run a dry-run

```bash
npm install
npx tsx src/cli.ts ingest path/to/recording.mkv --dry-run
```

That runs validate → prepare → simulated handoff → report.

Outputs:

- `reports/o8-handoff-<timestamp>.md` — the O8 report. In a dry-run every O8 item is **from docs only / unverified**.
- `data/usage-ledger.json` — estimated credits and minutes. Gitignored.
- `work/captures/<id>/` — remuxed MP4 (when remux is on) and a side-by-side crop preview. Gitignored.

After you look at the preview you can record a human verdict. This is a judgment of the local preview, not of an OpusClip render:

```bash
npx tsx src/cli.ts ingest path/to/recording.mkv --dry-run --crop-verdict kept
```

`kept`, `partial`, `lost`, or `not_reviewed` (the default).

Delete the working files this slice stored (the original recording is left alone when it sits outside `work/`):

```bash
npx tsx src/cli.ts delete <capture-id>
```

## Tests

```bash
npm test
```

Tests are offline. They build short MKV fixtures with ffmpeg (`testsrc` / `sine`) and they do not call OpusClip. `npm run typecheck` runs the TypeScript checker.

## Dry-run and live

| | Dry-run | Live |
| --- | --- | --- |
| When | Default. Also when you pass `--dry-run`. | `TF_OPUSCLIP_MODE=live` **and** `OPUSCLIP_API_KEY` is set, and you did not pass `--dry-run`. |
| Network | None. | V2 upload, then create project, then one fetch of exportable clips. |
| Result | Labelled **simulated**. | A real project. This spends credits. |
| Report | **from docs only / unverified** | Upload acceptance can be marked **verified by live test** for the file that was sent. Credits and crop quality stay unverified: the documented create response has no credits-used field, and a local preview is not OpusClip's crop. |

**A live test needs Mark's explicit yes first.** It spends OpusClip credits (minimum 10 per API project) and counts toward the monthly cap. Do not set `TF_OPUSCLIP_MODE=live` until he says so.

The API key is read from the environment or from a local `.env` (see `.env.example`). It is not printed, not written into the report, and not written into the ledger. `.env` is gitignored.

If live mode is set and the key is empty, the CLI stays in dry-run.

## What the ingest checks

`validateCapture` uses ffprobe:

- Container is MKV. Anything else is rejected with a plain reason. MP4 is accepted only as the remuxed intermediate.
- Duration is present and at most 10 hours.
- An audio track is present.
- Size is within `TF_MAX_CAPTURE_MB` (default 10240, which is 10 × 1024 MB).
- Resolution and frame rate. 720p (at least 1280×720 in either orientation) at 30 fps is the floor. 1080p (at least 1920×1080) at 30 fps is the target. No camera brand or model is hardcoded.

Local uploads must use a whole-number frame rate. OpusClip's local-uploads page says non-integer frame rates are not supported. A file at 29.97 fps is rejected. 30 and 60 are the rates OBS should use.

Below the floor, the result is `min_capture=failed`, with a warning that names what fell short and one fix step. The file is not handed off. Between the floor and the target, the file is allowed with the note `below target 1080p/30fps` and `min_capture=below_target`. At or above the target, `min_capture=passed`.

## Prepare

`TF_OPUSCLIP_REMUX_TO_MP4` defaults to on, because MKV acceptance is unconfirmed.

1. `ffmpeg -i in.mkv -map 0:v:0 -map 0:a:0 -c copy out.mp4` (stream copy, no re-encode).
2. If that fails, re-encode with libx264 and AAC. That path is lossy and is only the fallback.
3. The original MKV is kept.

The ledger records the path: `direct MKV`, `remux copy`, or `re-encode`.

## OpusClip client

The client implements the documented **V2** flow only. V1 (`POST /api/upload-links`) is not called. The V2 page says V1 stops working on **December 24, 2026**.

1. `POST https://api.opus.pro/api/upload-links-v2` with `{"usecase":"LocalUpload"}`.
2. `POST` the signed `url` with every `requiredHeaders` value, plus `Content-Length: 0`. The resumable URL is the `location` response header.
3. `PUT` the file to `location` with `Content-Type: application/octet-stream`.
4. `POST https://api.opus.pro/api/clip-projects` with `videoUrl` set to the `uploadId`, `renderPref.layoutAspectRatio` set to `portrait`, `importPref.sourceLang` set to `auto`, and `uploadedVideoAttr.title` set to the file name.
5. `GET https://api.opus.pro/api/exportable-clips?q=findByProjectId&projectId=...` once. `x-opus-org-id` is sent on this call when `OPUSCLIP_ORG_ID` is set.

Node's HTTP client sends header names in lowercase. Values are copied unchanged. In the V2 guide, `x-goog-resumable` is already lowercase.

The dry-run client is the default. It records those requests with the auth header set to `Bearer [REDACTED]` and returns a project and a clip labelled **simulated**. It does not open a socket.

Resume: step 2 starts a GCS resumable session. The published guide then shows one PUT of the whole file. It does not document a resume request, so this slice does not send `Content-Range`. An interrupted upload is not verified. Acceptance check 2 (full-length upload, resume, status `ready`) needs a later live test.

No `GET /api/clip-projects/{id}` (or similar) was in the API index on 2026-12-16. The create response includes a `stage` (`PENDING`, `QUEUED`, `IMPORT`, `CURATE`, `REFINE`, `RENDER`, `UPLOAD`, `COMPLETE`, `STALLED`). This slice does not poll an undocumented URL. Clips are fetched once; an empty list means processing has not finished.

`conclusionActions` (`EMAIL` or `WEBHOOK`) are documented and not sent. Webhook deliveries are signed with `X-Opus-Signature`, `X-Opus-Salt`, and `X-Opus-Timestamp`. See the [webhook page](https://help.opus.pro/api-reference/webhook).

One create-project example uses the field name `importPreference`. The upload guide, the quickstart, and the playground schema use `importPref`. This client sends `importPref`.

One get-clips curl example writes `Authorization: <API_KEY>` without `Bearer`. The overview, the quickstart, and the OpenAPI bearer scheme use `Authorization: Bearer <API_KEY>`. This client sends `Bearer`.

## Plan limits

These are from the docs. They are not a reading of an account.

| Limit | Figure | Source |
| --- | --- | --- |
| Who can call the API | Pro (Beta), Max, Business | [Overview](https://help.opus.pro/api-reference/overview) |
| Auth | `Authorization: Bearer <API_KEY>` | [Overview](https://help.opus.pro/api-reference/overview) |
| Rate limit | 30 requests / minute / API key | [Overview](https://help.opus.pro/api-reference/overview) |
| Max duration | 10 hours | [Overview](https://help.opus.pro/api-reference/overview), [Limitations](https://help.opus.pro/api-reference/limitation) |
| Max size | **30 GB** on the API overview and on [video sources](https://help.opus.pro/docs/article/video-sources-supported) ("30GB for Pro Users"). **10 GB** and 10 hours on [local file uploads](https://help.opus.pro/docs/article/local-file-uploads). | Both figures are real. They disagree. |
| Concurrency | Pro Beta and Max: 4. Business: 50. Over the limit: HTTP 429, header `X-Cap-Reason: concurrent`. | [Limitations](https://help.opus.pro/api-reference/limitation) |
| Monthly cap | Pro Beta and Max: 15 hours / 900 credits per workspace. Business: per contract. At the cap: HTTP 403, code `API_MONTHLY_CAP_REACHED` (not 429). | [Limitations](https://help.opus.pro/api-reference/limitation) |
| Credits | 1 credit = 1 minute of source video. API projects have a **10 credit minimum**. Web uploads do not. | [Overview](https://help.opus.pro/api-reference/overview) |
| Storage | Projects expire after 30 days unless auto-save is on. | [Overview](https://help.opus.pro/api-reference/overview) |

The local ledger estimates credits as `max(10, ceil(minutes))`. A 30 second video is **10 credits**. A 30 minute video is **30 credits**. The running total compares estimated credits with the 900-credit cap, because the cap is written as "15 hours / 900 credits". That assumes the 10-credit minimum also consumes 10 minutes of the cap. **That assumption is not confirmed.** The documented project response does not include credits used, and this slice does not call a balance endpoint (none was found in the index). Dry-run rows are simulated and were not charged.

The default size reject is the stricter 10 GB figure. Set `TF_MAX_CAPTURE_MB` to change it. The report repeats both documented caps.

## MKV is unconfirmed

The API upload example is `test.mp4`. Create-project says a `videoUrl` can be a public link (YouTube, Google Drive, Dropbox, and others) or "any public video S3 link of an MP4 file". The local-uploads page talks about local **MP4** files. [Video sources](https://help.opus.pro/docs/article/video-sources-supported) lists "Public .mp4 urls" and local uploads.

A marketing page (`https://www.opus.pro/tools/crop-mkv`) is not API documentation. This slice does not treat it as proof that the API accepts MKV.

Until a live test says otherwise, the safe path is the lossless remux to MP4. Direct MKV upload is available by setting `TF_OPUSCLIP_REMUX_TO_MP4=false`, and the report will say that path is unverified.

## Vertical crop

Decision (Mark, 2026-12-15): **OBS records 16:9, OpusClip crops to 9:16.** The create call sets `renderPref.layoutAspectRatio` to `portrait`. Documented values also include `landscape` and `square`.

From [Why is my clip resolution low?](https://help.opus.pro/docs/article/get-clips-faq-2):

- 1920×1080 cropped to 9:16 is **608×1080**, then upsampled to 1080×1920 because the width is under 1080.
- 3840×2160 cropped to 9:16 is **1215×2160**.
- If either side is under 1080, the output is upsampled to 1080×1920.

720p is the same center-strip ratio: 720 × 9/16 = **405**, so 1280×720 → about **405×720**, then the upsample rule would deliver 1080×1920. The FAQ does not print the 720p numbers. The crop keeps the center of the frame. A speaker or a screen at the edge can be cut off.

The clip render-preference schema also has `enableFillLayout`, `enableSplitLayout`, `enableScreenLayout`, and related flags. This request does not set them, so a live project would use the account's default template. Screen-recording layout is unverified.

The tool writes a side-by-side PNG: full frame on the left, ffmpeg center crop on the right. `vertical_crop` is `kept`, `partial`, `lost`, or `not_reviewed`. The default is `not_reviewed`. The PNG is a local picture for a person to judge. It is not an OpusClip render.

## Personal data

Recordings are the creator's personal data (O5). This slice keeps working copies under `work/` and a JSON capture record under `data/`. Delete removes those working files and marks the record deleted. There is no timer. `TF_CAPTURE_RETENTION_DAYS` is stored on the record (default 30, matching the documented OpusClip project expiry) and is not enforced.

Files are not used for model training or advertising. `TF_STORAGE_BUCKET` is a name only. No bucket is created.

Only the owning creator should be able to read or delete a capture. That is not enforced here. There is no auth yet.

## Acceptance checks

| Check | In this slice |
| --- | --- |
| 1. A 15 second MKV with video and audio is accepted. A silent or video-less file is rejected with a reason. | Covered by offline tests. |
| 2. A full-length upload completes, resumes after a dropped connection, and shows status `ready`. | The client uses the V2 resumable session (signed URL, `location`, one PUT). Resume of an interrupted PUT is not implemented, because the OpusClip guide does not document it. Live verification needs Mark's yes. |
| 3. Deleting a capture removes the stored file and marks the record deleted. | Local working files only. The original MKV outside `work/` is not deleted. OpusClip-side deletion is later. |
| 4. Only the owning creator can read or delete a capture. | Out of scope until auth exists. |
| 5. 720p/30 gets a below-target note. Under 720p/30 gets a warning, a fix step, and `min_capture=failed`. No camera brand is hardcoded. | Covered by the file check. |
| 6. The MKV → OpusClip handoff is recorded: format, credits and plan limit, and whether the crop kept the content. | The report is written. A dry-run does not verify any of the three. **If a live run fails one of them, Producer slice work does not start.** |

## Out of scope

Lane 2 (AI UGC), a Windows helper, live-stream capture, mobile capture, multi-camera mixing, VidBot, the approve-before-post queue, publishing, billing, auth, and any hosted database or storage. Do not create provider accounts from this repo.

## Environment

Copy `.env.example` to `.env` if you want the CLI to read it. Names only in git. Values stay empty until Mark approves a live test.

| Name | Meaning |
| --- | --- |
| `OPUSCLIP_API_KEY` | Bearer token. Never commit it. |
| `OPUSCLIP_ORG_ID` | Sent as `x-opus-org-id` on get-clips when set. |
| `TF_OPUSCLIP_MODE` | `dry-run` (default) or `live`. |
| `TF_MAX_CAPTURE_MB` | Reject files over this size. Default 10240 (10 GB, 1024-based). |
| `TF_OPUSCLIP_REMUX_TO_MP4` | Default on. `false` plans a direct MKV upload. |
| `TF_CAPTURE_RETENTION_DAYS` | Recorded on the capture. Default 30. Not a timer. |
| `TF_STORAGE_BUCKET` | Name only. Unused. |

## Library

The CLI is the way to run a handoff. The same functions are exported from `src/index.ts` for tests: `validateCapture`, `prepareForOpusClip`, `estimateCredits`, `centerCrop9x16`, and `createOpusClipClient`.
