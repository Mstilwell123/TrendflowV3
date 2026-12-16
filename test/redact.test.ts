import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadConfig } from "../src/config.js";
import { assertNoSecrets, redactHeaders, redactSecrets, redactUrl } from "../src/redact.js";

const SECRET = "sk-test-secret-do-not-leak";

describe("redaction", () => {
  it("strips the key and bearer tokens", () => {
    const text = `Authorization: Bearer ${SECRET} and again ${SECRET}`;
    const redacted = redactSecrets(text, [SECRET]);
    assert.equal(redacted.includes(SECRET), false);
    assert.match(redacted, /Bearer \[REDACTED\]/);
  });

  it("redacts the authorization header even when the value is the key", () => {
    const headers = redactHeaders({ Authorization: `Bearer ${SECRET}`, Accept: "application/json" }, [SECRET]);
    assert.equal(headers.Authorization, "Bearer [REDACTED]");
    assert.equal(JSON.stringify(headers).includes(SECRET), false);
  });

  it("drops signed URL query strings", () => {
    const url = redactUrl("https://storage.googleapis.com/bucket/upload?X-Goog-Signature=secret-sig");
    assert.equal(url.includes("secret-sig"), false);
    assert.match(url, /\[REDACTED\]/);
  });

  it("refuses to write a file that still contains the key", () => {
    assert.throws(() => assertNoSecrets(`token ${SECRET}`, [SECRET], "the report"), /secret/);
  });

  it("defaults to dry-run and does not require a key", () => {
    const config = loadConfig({
      env: { OPUSCLIP_API_KEY: SECRET },
      cwd: "/tmp",
    });
    assert.equal(config.mode, "dry-run");
    assert.equal(config.apiKey, SECRET);
    assert.equal(config.remuxToMp4, true);
    assert.equal(config.maxCaptureBytes, 10 * 1024 * 1024 * 1024);
  });
});
