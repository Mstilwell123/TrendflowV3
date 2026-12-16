import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

import { assertNoSecrets } from "./redact.js";

export interface CaptureRecord {
  id: string;
  createdAt: string;
  sourcePath: string;
  storedFiles: string[];
  uploadPath?: string;
  deleted: boolean;
  deletedAt?: string;
  deleteNotes: string[];
  retentionDays: number;
  personalData: {
    deletable: true;
    modelTraining: "never";
    advertising: "never";
  };
}

export interface CaptureStore {
  captures: CaptureRecord[];
}

export async function readCaptures(capturesPath: string): Promise<CaptureStore> {
  try {
    const raw = await readFile(capturesPath, "utf8");
    const parsed = JSON.parse(raw) as CaptureStore;
    if (!parsed || !Array.isArray(parsed.captures)) return { captures: [] };
    return parsed;
  } catch (error) {
    if (isNotFound(error)) return { captures: [] };
    throw error;
  }
}

export async function writeCaptures(
  capturesPath: string,
  store: CaptureStore,
  secrets: Array<string | undefined>,
): Promise<void> {
  await mkdir(resolve(capturesPath, ".."), { recursive: true });
  const text = `${JSON.stringify(store, null, 2)}\n`;
  assertNoSecrets(text, secrets, "the capture store");
  await writeFile(capturesPath, text, "utf8");
}

export interface DeleteResult {
  id: string;
  deleted: boolean;
  removed: string[];
  notes: string[];
}

/**
 * Removes working files this slice stored under workDir and marks the record deleted.
 * The creator's original recording is left in place when it lives outside workDir.
 * Ownership checks wait until auth exists.
 */
export async function deleteCapture(input: {
  capturesPath: string;
  workDir: string;
  id: string;
  secrets?: Array<string | undefined>;
  now?: Date;
}): Promise<DeleteResult> {
  const store = await readCaptures(input.capturesPath);
  const record = store.captures.find((item) => item.id === input.id);
  if (!record) {
    return { id: input.id, deleted: false, removed: [], notes: [`No capture named ${input.id}.`] };
  }
  if (record.deleted) {
    return { id: input.id, deleted: true, removed: [], notes: ["Already deleted."] };
  }

  const removed: string[] = [];
  const notes: string[] = [];
  for (const filePath of record.storedFiles) {
    if (!isInside(input.workDir, filePath)) {
      notes.push(`Left ${filePath} in place because it is outside the work directory.`);
      continue;
    }
    try {
      const info = await lstat(filePath);
      if (!info.isFile()) {
        notes.push(`Left ${filePath} in place because it is not a file.`);
        continue;
      }
      await rm(filePath, { force: true });
      removed.push(filePath);
    } catch (error) {
      if (isNotFound(error)) {
        notes.push(`Already gone: ${filePath}.`);
        continue;
      }
      notes.push(`Could not remove ${filePath}.`);
      record.deleteNotes = notes;
      await writeCaptures(input.capturesPath, store, input.secrets ?? []);
      return { id: input.id, deleted: false, removed, notes };
    }
  }

  record.deleted = true;
  record.deletedAt = (input.now ?? new Date()).toISOString();
  record.deleteNotes = notes;
  await writeCaptures(input.capturesPath, store, input.secrets ?? []);
  return { id: input.id, deleted: true, removed, notes };
}

export function isInside(parent: string, target: string): boolean {
  const base = resolve(parent);
  const child = resolve(target);
  const rel = relative(base, child);
  return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
