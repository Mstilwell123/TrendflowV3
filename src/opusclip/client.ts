import type { AppConfig } from "../config.js";
import { createDryRunClient } from "./dry-run.js";
import { createLiveClient } from "./live.js";
import { createNodeTransport } from "./transport.js";
import type { HttpTransport, OpusClipClient } from "./types.js";

export interface ClientDeps {
  transport?: HttpTransport;
  /** Hook used by tests to prove dry-run makes no network call. */
  onNetwork?: () => void;
}

/**
 * Live runs only when mode is live and an API key is set.
 * Any other combination stays on the dry-run client, which does not open a socket.
 */
export function createOpusClipClient(config: Pick<AppConfig, "mode" | "apiKey" | "orgId">, deps: ClientDeps = {}): OpusClipClient {
  if (config.mode === "live" && config.apiKey) {
    return createLiveClient({
      apiKey: config.apiKey,
      orgId: config.orgId,
      transport: deps.transport ?? createNodeTransport(),
    });
  }
  return createDryRunClient({ orgId: config.orgId, onNetwork: deps.onNetwork });
}
