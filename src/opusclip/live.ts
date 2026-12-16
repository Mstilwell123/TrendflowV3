import { stat } from "node:fs/promises";

import { redactHeaders, redactSecrets, redactUrl } from "../redact.js";
import { CLIP_PROJECTS_URL, UPLOAD_LINKS_V2_URL, clipProjectBody, exportableClipsUrl } from "./plan.js";
import type { HandoffClip, HandoffInput, HandoffResult, HttpRequest, HttpResponse, HttpTransport, OpusClipClient, PlannedRequest } from "./types.js";

export interface LiveClientOptions {
  apiKey: string;
  orgId?: string;
  transport: HttpTransport;
}

export function createLiveClient(options: LiveClientOptions): OpusClipClient {
  return {
    mode: "live",
    handoff(input: HandoffInput): Promise<HandoffResult> {
      return runLiveHandoff(options, input);
    },
  };
}

async function runLiveHandoff(options: LiveClientOptions, input: HandoffInput): Promise<HandoffResult> {
  const secrets = [options.apiKey];
  const planned: PlannedRequest[] = [];
  let networkCalls = 0;

  const linkResponse = await send(options, planned, secrets, () => {
    networkCalls += 1;
    const body = JSON.stringify({ usecase: "LocalUpload" });
    const payload = new TextEncoder().encode(body);
    return {
      method: "POST",
      url: UPLOAD_LINKS_V2_URL,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Length": String(payload.byteLength),
      },
      body: payload,
    };
  });
  const link = parseJson(linkResponse.body) as {
    url?: string;
    uploadId?: string;
    requiredHeaders?: Record<string, string>;
  };
  if (!link.url || !link.uploadId || !link.requiredHeaders) {
    throw new Error("upload-links-v2 did not return url, uploadId, and requiredHeaders");
  }

  const startHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(link.requiredHeaders)) {
    startHeaders[key] = value;
  }
  startHeaders["Content-Length"] = "0";

  const startResponse = await send(options, planned, secrets, () => {
    networkCalls += 1;
    return {
      method: "POST",
      url: link.url!,
      headers: startHeaders,
      body: new Uint8Array(0),
    };
  });
  const location = startResponse.headers["location"];
  if (!location) {
    throw new Error("The resumable upload response had no location header");
  }

  const fileSize = (await stat(input.uploadFile)).size;
  await send(options, planned, secrets, () => {
    networkCalls += 1;
    return {
      method: "PUT",
      url: location,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(fileSize),
      },
      filePath: input.uploadFile,
    };
  });

  const projectPayload = new TextEncoder().encode(JSON.stringify(clipProjectBody(link.uploadId, input.title)));
  const projectResponse = await send(options, planned, secrets, () => {
    networkCalls += 1;
    return {
      method: "POST",
      url: CLIP_PROJECTS_URL,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Length": String(projectPayload.byteLength),
      },
      body: projectPayload,
    };
  });
  const project = parseJson(projectResponse.body) as { projectId?: string; id?: string; stage?: string };
  const projectId = project.projectId || project.id;
  if (!projectId) throw new Error("clip-projects did not return a project id");

  const clipHeaders: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
  };
  if (options.orgId) clipHeaders["x-opus-org-id"] = options.orgId;
  const clipsResponse = await send(options, planned, secrets, () => {
    networkCalls += 1;
    return {
      method: "GET",
      url: exportableClipsUrl(projectId),
      headers: clipHeaders,
    };
  });
  const clips = readClips(parseJson(clipsResponse.body), projectId);

  return {
    mode: "live",
    simulated: false,
    label: "live",
    projectId,
    stage: typeof project.stage === "string" ? project.stage : "unknown",
    stageNote:
      "Stage is the value returned by POST /api/clip-projects. Clips were fetched once with GET /api/exportable-clips. No documented GET project-by-id endpoint was found, so this run did not poll one. An empty clip list means processing has not finished.",
    clips,
    plannedRequests: planned,
    uploadId: link.uploadId,
    networkCalls,
    uploadAccepted: true,
  };
}

async function send(
  options: LiveClientOptions,
  planned: PlannedRequest[],
  secrets: string[],
  build: () => HttpRequest,
): Promise<HttpResponse> {
  const request = build();
  planned.push({
    step: planned.length + 1,
    name: request.method + " " + safeUrl(request.url),
    method: request.method,
    url: redactUrl(request.url),
    headers: redactHeaders(request.headers, secrets),
    body: request.body && request.body.byteLength > 0 ? safeBody(request.body) : undefined,
    bodyNote: request.filePath ? `Streamed file ${request.filePath}` : request.body?.byteLength === 0 ? "Empty body" : undefined,
  });
  let response: HttpResponse;
  try {
    response = await options.transport(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "request failed";
    throw new Error(redactSecrets(`OpusClip request failed: ${message}`, secrets));
  }
  if (response.status < 200 || response.status >= 300) {
    const snippet = redactSecrets(Buffer.from(response.body).toString("utf8"), secrets).slice(0, 500);
    throw new Error(`OpusClip request returned HTTP ${response.status} for ${safeUrl(request.url)}. ${snippet}`.trim());
  }
  return response;
}

function safeUrl(url: string): string {
  return redactUrl(url);
}

function safeBody(body: Uint8Array): unknown {
  try {
    return JSON.parse(Buffer.from(body).toString("utf8"));
  } catch {
    return undefined;
  }
}

function parseJson(body: Uint8Array): unknown {
  const text = Buffer.from(body).toString("utf8").trim();
  if (!text) return null;
  return JSON.parse(text) as unknown;
}

function readClips(payload: unknown, projectId: string): HandoffClip[] {
  if (!Array.isArray(payload)) return [];
  return payload.map((item, index) => {
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const id = typeof record.id === "string" ? record.id : `${projectId}.clip-${index + 1}`;
    const title = typeof record.title === "string" ? record.title : "Untitled clip";
    const durationMs = typeof record.durationMs === "number" ? record.durationMs : undefined;
    return { id, projectId, title, simulated: false, durationMs };
  });
}
