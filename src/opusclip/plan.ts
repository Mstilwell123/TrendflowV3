import { CLIP_PROJECTS_URL, EXPORTABLE_CLIPS_URL, UPLOAD_LINKS_V2_URL } from "../docs.js";

export const SIMULATED_UPLOAD_ID = "simulated-upload-id";
export const SIMULATED_PROJECT_ID = "simulated-project-id";
export const SIMULATED_SIGNED_URL = "https://storage.googleapis.com/simulated/upload";
export const SIMULATED_LOCATION_URL = "https://storage.googleapis.com/simulated/session";

/** Documented requiredHeaders example from the V2 upload guide, plus Content-Length: 0. */
export const DOCUMENTED_RESUMABLE_START_HEADERS: Record<string, string> = {
  "x-goog-resumable": "start",
  "Content-Type": "application/octet-stream",
  "Content-Length": "0",
};

export function clipProjectBody(uploadId: string, title: string): {
  videoUrl: string;
  uploadedVideoAttr: { title: string };
  renderPref: { layoutAspectRatio: "portrait" };
  importPref: { sourceLang: "auto" };
} {
  return {
    videoUrl: uploadId,
    uploadedVideoAttr: { title },
    renderPref: { layoutAspectRatio: "portrait" },
    importPref: { sourceLang: "auto" },
  };
}

export function exportableClipsUrl(projectId: string): string {
  const url = new URL(EXPORTABLE_CLIPS_URL);
  url.searchParams.set("q", "findByProjectId");
  url.searchParams.set("projectId", projectId);
  return url.toString();
}

export function isDeprecatedUploadLinksV1(url: string): boolean {
  return /\/api\/upload-links(?!-v2)(?:$|\?)/.test(url);
}

export { CLIP_PROJECTS_URL, UPLOAD_LINKS_V2_URL };
