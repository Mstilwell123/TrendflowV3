const BEARER = /Bearer\s+\S+/gi;

export function redactSecrets(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length > 0) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out.replace(BEARER, "Bearer [REDACTED]");
}

/** Drop query strings. Signed GCS upload URLs carry credentials in the query. */
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.search) {
      parsed.search = "";
      return `${parsed.toString()}?[REDACTED]`;
    }
    return url;
  } catch {
    return url;
  }
}

export function redactHeaders(
  headers: Record<string, string>,
  secrets: Array<string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "authorization") {
      out[key] = "Bearer [REDACTED]";
    } else {
      out[key] = redactSecrets(value, secrets);
    }
  }
  return out;
}

export function assertNoSecrets(text: string, secrets: Array<string | undefined>, label: string): void {
  for (const secret of secrets) {
    if (secret && secret.length > 0 && text.includes(secret)) {
      throw new Error(`Refusing to write ${label}: it still contains a secret`);
    }
  }
}
