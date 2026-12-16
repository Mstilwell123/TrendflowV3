import type { HandoffInput, HandoffResult, OpusClipClient, PlannedRequest } from "./types.js";
import {
  CLIP_PROJECTS_URL,
  DOCUMENTED_RESUMABLE_START_HEADERS,
  SIMULATED_LOCATION_URL,
  SIMULATED_PROJECT_ID,
  SIMULATED_SIGNED_URL,
  SIMULATED_UPLOAD_ID,
  UPLOAD_LINKS_V2_URL,
  clipProjectBody,
  exportableClipsUrl,
} from "./plan.js";

export interface DryRunOptions {
  orgId?: string;
  /** Present so tests can prove this client never touches the network. */
  onNetwork?: () => void;
}

export function createDryRunClient(options: DryRunOptions = {}): OpusClipClient {
  return {
    mode: "dry-run",
    async handoff(input: HandoffInput): Promise<HandoffResult> {
      // onNetwork is intentionally unused. Dry-run must not open a socket.
      void options.onNetwork;
      const plannedRequests = buildDryRunPlan(input, options.orgId);
      return {
        mode: "dry-run",
        simulated: true,
        label: "simulated",
        projectId: SIMULATED_PROJECT_ID,
        stage: "simulated",
        stageNote:
          "No project was created. Documented project stages include PENDING, QUEUED, IMPORT, CURATE, REFINE, RENDER, UPLOAD, COMPLETE, and STALLED. None of those were returned.",
        clips: [
          {
            id: `${SIMULATED_PROJECT_ID}.simulated-clip`,
            projectId: SIMULATED_PROJECT_ID,
            title: "Simulated clip (not an OpusClip result)",
            simulated: true,
            durationMs: Math.round(input.durationS * 1000),
          },
        ],
        plannedRequests,
        uploadId: SIMULATED_UPLOAD_ID,
        networkCalls: 0,
        uploadAccepted: false,
      };
    },
  };
}

export function buildDryRunPlan(input: HandoffInput, orgId?: string): PlannedRequest[] {
  const clipHeaders: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: "Bearer [REDACTED]",
  };
  const getHeaders: Record<string, string> = {
    Authorization: "Bearer [REDACTED]",
  };
  if (orgId) getHeaders["x-opus-org-id"] = orgId;

  return [
    {
      step: 1,
      name: "Generate upload link (V2)",
      method: "POST",
      url: UPLOAD_LINKS_V2_URL,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: "Bearer [REDACTED]",
      },
      body: { usecase: "LocalUpload" },
    },
    {
      step: 2,
      name: "Start resumable upload session",
      method: "POST",
      url: SIMULATED_SIGNED_URL,
      headers: { ...DOCUMENTED_RESUMABLE_START_HEADERS },
      bodyNote:
        "Empty body. Live mode sends every requiredHeaders entry exactly as upload-links-v2 returned it, plus Content-Length: 0. The signed URL is the url field from that response. This placeholder was not requested.",
    },
    {
      step: 3,
      name: "Upload file",
      method: "PUT",
      url: SIMULATED_LOCATION_URL,
      headers: { "Content-Type": "application/octet-stream" },
      bodyNote: `File bytes of ${input.uploadFile}. The location URL comes from the location response header in step 2. OpusClip's guide shows one PUT of the whole file. It does not document a resume request, so this slice does not send Content-Range.`,
    },
    {
      step: 4,
      name: "Create clip project",
      method: "POST",
      url: CLIP_PROJECTS_URL,
      headers: clipHeaders,
      body: clipProjectBody(SIMULATED_UPLOAD_ID, input.title),
    },
    {
      step: 5,
      name: "Get exportable clips",
      method: "GET",
      url: exportableClipsUrl(SIMULATED_PROJECT_ID),
      headers: getHeaders,
      bodyNote:
        "Fetched once. A project that just started often has no clips yet. No documented GET project-by-id endpoint was found in the API index on 2026-12-16, so this slice does not poll one.",
    },
  ];
}
