import type { UploadPath } from "../prepare.js";

export interface PlannedRequest {
  step: number;
  name: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  bodyNote?: string;
}

export interface HandoffClip {
  id: string;
  projectId: string;
  title: string;
  simulated: boolean;
  durationMs?: number;
}

export interface HandoffInput {
  uploadFile: string;
  originalFile: string;
  uploadPath: UploadPath;
  durationS: number;
  width: number;
  height: number;
  title: string;
}

export interface HandoffResult {
  mode: "dry-run" | "live";
  simulated: boolean;
  label: "simulated" | "live";
  projectId: string;
  stage: string;
  stageNote: string;
  clips: HandoffClip[];
  plannedRequests: PlannedRequest[];
  uploadId: string;
  networkCalls: number;
  uploadAccepted: boolean;
}

export interface OpusClipClient {
  readonly mode: "dry-run" | "live";
  handoff(input: HandoffInput): Promise<HandoffResult>;
}

export interface HttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: Uint8Array;
  filePath?: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}

export type HttpTransport = (request: HttpRequest) => Promise<HttpResponse>;
