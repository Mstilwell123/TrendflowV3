import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { createOpusClipClient } from "../src/opusclip/client.js";
import { isDeprecatedUploadLinksV1, UPLOAD_LINKS_V2_URL } from "../src/opusclip/plan.js";
import type { HandoffInput, HttpRequest, HttpResponse, HttpTransport } from "../src/opusclip/types.js";
import { UPLOAD_PATH } from "../src/prepare.js";

const SECRET = "sk-test-secret-do-not-leak";

const input: HandoffInput = {
  uploadFile: "session.mp4",
  originalFile: "session.mkv",
  uploadPath: UPLOAD_PATH.remuxCopy,
  durationS: 15,
  width: 1920,
  height: 1080,
  title: "session.mkv",
};

describe("opusclip dry-run", () => {
  it("builds the V2 sequence and does not touch the network", async () => {
    let calls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls += 1;
      throw new Error("network");
    }) as typeof fetch;
    try {
      const client = createOpusClipClient(
        { mode: "dry-run", apiKey: SECRET, orgId: "org_test" },
        {
          onNetwork: () => {
            calls += 1;
          },
          transport: async () => {
            calls += 1;
            throw new Error("network");
          },
        },
      );
      const result = await client.handoff(input);
      assert.equal(calls, 0);
      assert.equal(client.mode, "dry-run");
      assert.equal(result.simulated, true);
      assert.equal(result.label, "simulated");
      assert.equal(result.networkCalls, 0);
      assert.equal(result.clips[0]?.simulated, true);
      assert.match(result.clips[0]?.title ?? "", /simulated/i);
      assert.equal(result.plannedRequests.length, 5);

      const [link, start, put, project, clips] = result.plannedRequests;
      assert.equal(link?.method, "POST");
      assert.equal(link?.url, UPLOAD_LINKS_V2_URL);
      assert.deepEqual(link?.body, { usecase: "LocalUpload" });
      assert.equal(link?.headers.Authorization, "Bearer [REDACTED]");

      assert.equal(start?.method, "POST");
      assert.equal(start?.headers["x-goog-resumable"], "start");
      assert.equal(start?.headers["Content-Type"], "application/octet-stream");
      assert.equal(start?.headers["Content-Length"], "0");

      assert.equal(put?.method, "PUT");
      assert.equal(put?.headers["Content-Type"], "application/octet-stream");

      assert.equal(project?.method, "POST");
      assert.equal(project?.url, "https://api.opus.pro/api/clip-projects");
      const body = project?.body as { videoUrl: string; renderPref: { layoutAspectRatio: string } };
      assert.equal(body.videoUrl, result.uploadId);
      assert.equal(body.renderPref.layoutAspectRatio, "portrait");

      assert.equal(clips?.method, "GET");
      assert.match(clips?.url ?? "", /q=findByProjectId/);
      assert.match(clips?.url ?? "", /projectId=/);
      assert.equal(clips?.headers["x-opus-org-id"], "org_test");

      for (const request of result.plannedRequests) {
        assert.equal(isDeprecatedUploadLinksV1(request.url), false);
      }
      assert.equal(JSON.stringify(result).includes(SECRET), false);
      assert.equal(JSON.stringify(result).includes("/api/upload-links\""), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("stays on dry-run when live is requested without a key", () => {
    const client = createOpusClipClient({ mode: "live" });
    assert.equal(client.mode, "dry-run");
  });
});

describe("opusclip live client (mocked transport)", () => {
  it("sends the documented V2 calls and redacts the key in the recorded plan", async () => {
    const dir = await mkdtemp(join(tmpdir(), "trendflow-live-"));
    const file = join(dir, "upload.mp4");
    await writeFile(file, "fake-video-bytes");

    const calls: HttpRequest[] = [];
    let fetchCalls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error("network");
    }) as typeof fetch;

    const transport: HttpTransport = async (request) => {
      calls.push(request);
      return scripted(calls.length, request);
    };

    try {
      const client = createOpusClipClient(
        { mode: "live", apiKey: SECRET, orgId: "org_live" },
        { transport },
      );
      const result = await client.handoff({ ...input, uploadFile: file });
      assert.equal(fetchCalls, 0);
      assert.equal(calls.length, 5);
      assert.equal(result.simulated, false);
      assert.equal(result.networkCalls, 5);
      assert.equal(result.projectId, "Ptest");
      assert.equal(result.stage, "QUEUED");
      assert.equal(result.uploadAccepted, true);
      assert.equal(result.clips[0]?.title, "Hello");
      assert.equal(result.clips[0]?.simulated, false);

      assert.equal(calls[0]?.url, UPLOAD_LINKS_V2_URL);
      assert.equal(calls[0]?.headers.Authorization, `Bearer ${SECRET}`);
      assert.deepEqual(JSON.parse(Buffer.from(calls[0]?.body ?? []).toString("utf8")), { usecase: "LocalUpload" });

      assert.equal(calls[1]?.url, "https://storage.googleapis.com/signed-upload");
      assert.equal(calls[1]?.headers.Authorization, undefined);
      assert.equal(calls[1]?.headers["x-goog-resumable"], "start");
      assert.equal(calls[1]?.headers["x-custom-required"], "keep-me");
      assert.equal(calls[1]?.headers["Content-Length"], "0");

      assert.equal(calls[2]?.method, "PUT");
      assert.equal(calls[2]?.url, "https://storage.googleapis.com/session?upload_id=secret-session");
      assert.equal(calls[2]?.headers.Authorization, undefined);
      assert.equal(calls[2]?.filePath, file);
      assert.equal(calls[2]?.headers["Content-Type"], "application/octet-stream");

      const project = JSON.parse(Buffer.from(calls[3]?.body ?? []).toString("utf8")) as {
        videoUrl: string;
        renderPref: { layoutAspectRatio: string };
      };
      assert.equal(project.videoUrl, "upload_123");
      assert.equal(project.renderPref.layoutAspectRatio, "portrait");
      assert.equal(calls[3]?.headers["x-opus-org-id"], undefined);

      assert.match(calls[4]?.url ?? "", /exportable-clips\?q=findByProjectId&projectId=Ptest/);
      assert.equal(calls[4]?.headers["x-opus-org-id"], "org_live");
      assert.equal(calls[4]?.headers.Authorization, `Bearer ${SECRET}`);

      const recorded = JSON.stringify(result.plannedRequests);
      assert.equal(recorded.includes(SECRET), false);
      assert.equal(recorded.includes("secret-session"), false);
      assert.match(recorded, /Bearer \[REDACTED\]/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

function scripted(step: number, request: HttpRequest): HttpResponse {
  if (step === 1) {
    return json(200, {
      url: "https://storage.googleapis.com/signed-upload",
      uploadId: "upload_123",
      requiredHeaders: {
        "x-goog-resumable": "start",
        "Content-Type": "application/octet-stream",
        "x-custom-required": "keep-me",
      },
    });
  }
  if (step === 2) {
    return {
      status: 201,
      headers: { location: "https://storage.googleapis.com/session?upload_id=secret-session" },
      body: new Uint8Array(),
    };
  }
  if (step === 3) {
    assert.equal(request.method, "PUT");
    return { status: 200, headers: {}, body: new Uint8Array() };
  }
  if (step === 4) {
    return json(201, { id: "Ptest", projectId: "Ptest", stage: "QUEUED" });
  }
  return json(200, [{ id: "Ptest.C1", title: "Hello", durationMs: 15000 }]);
}

function json(status: number, value: unknown): HttpResponse {
  return {
    status,
    headers: { "content-type": "application/json" },
    body: Buffer.from(JSON.stringify(value)),
  };
}
