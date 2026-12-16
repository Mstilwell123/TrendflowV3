import { createReadStream } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

import type { HttpRequest, HttpResponse, HttpTransport } from "./types.js";

export function createNodeTransport(): HttpTransport {
  return (req) =>
    new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error, response?: HttpResponse) => {
        if (settled) return;
        settled = true;
        if (error) reject(error);
        else if (response) resolve(response);
      };

      let url: URL;
      try {
        url = new URL(req.url);
      } catch {
        finish(new Error("The upload URL was not a valid URL"));
        return;
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        finish(new Error(`Unsupported URL protocol: ${url.protocol}`));
        return;
      }

      const lib = url.protocol === "https:" ? httpsRequest : httpRequest;
      const request = lib(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || undefined,
          path: `${url.pathname}${url.search}`,
          method: req.method,
          headers: req.headers,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const headers: Record<string, string> = {};
            for (const [key, value] of Object.entries(res.headers)) {
              if (value === undefined) continue;
              headers[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
            }
            finish(undefined, {
              status: res.statusCode ?? 0,
              headers,
              body: Buffer.concat(chunks),
            });
          });
          res.on("error", (error) => finish(error));
        },
      );
      request.on("error", (error) => finish(error));

      if (req.filePath) {
        const stream = createReadStream(req.filePath);
        stream.on("error", (error) => {
          request.destroy(error);
          finish(error);
        });
        stream.pipe(request);
        return;
      }
      if (req.body && req.body.length > 0) request.end(Buffer.from(req.body));
      else request.end();
    });
}
