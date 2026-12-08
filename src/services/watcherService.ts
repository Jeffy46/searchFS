import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import * as pdfService from "./pdfService.js";

export interface SyncResult {
  added: string[];
  removed: string[];
}

export interface WatcherOptions {
  debounceMs?: number;
  onSync?: (fileName: string, action: "indexed" | "removed") => void;
  onError?: (error: unknown, fileName?: string) => void;
}

export interface WatcherHandle {
  close: () => Promise<void>;
}

function isPdfFile(fileName: string): boolean {
  return path.extname(fileName).toLowerCase() === ".pdf";
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}

/**
 * Reconciles PDFs in `watchDir` with the database so additions and removals
 * that occurred while the watcher was offline are applied on startup.
 */
export async function syncFolder(watchDir: string): Promise<SyncResult> {
  const entries = await fsPromises.readdir(watchDir, { withFileTypes: true });
  const diskFiles = new Set(
    entries
      .filter((entry) => entry.isFile() && isPdfFile(entry.name))
      .map((entry) => entry.name)
  );

  const indexedFiles = await pdfService.listIndexedFiles();
  const indexedSet = new Set(indexedFiles);

  const removed: string[] = [];
  for (const fileName of indexedSet) {
    if (!diskFiles.has(fileName)) {
      await pdfService.deletePages(fileName);
      removed.push(fileName);
    }
  }

  const added: string[] = [];
  for (const fileName of diskFiles) {
    if (!indexedSet.has(fileName)) {
      await pdfService.parsePdf(path.join(watchDir, fileName));
      added.push(fileName);
    }
  }

  return { added, removed };
}

/**
 * Indexes a single PDF if present on disk, or removes its pages if deleted.
 */
export async function syncFile(
  watchDir: string,
  fileName: string
): Promise<"indexed" | "removed" | "ignored"> {
  if (!isPdfFile(fileName)) {
    return "ignored";
  }

  const fullPath = path.join(watchDir, fileName);
  try {
    const stats = await fsPromises.stat(fullPath);
    if (!stats.isFile()) {
      return "ignored";
    }
    await pdfService.parsePdf(fullPath);
    return "indexed";
  } catch (error) {
    if (isEnoent(error)) {
      await pdfService.deletePages(fileName);
      return "removed";
    }
    throw error;
  }
}

/**
 * Watches `watchDir` for PDF additions, updates, and deletions.
 */
export function startWatcher(
  watchDir: string,
  options: WatcherOptions = {}
): WatcherHandle {
  const debounceMs = options.debounceMs ?? 250;
  const onError =
    options.onError ??
    ((error: unknown, fileName?: string) => {
      const target = fileName ? ` (${fileName})` : "";
      console.error(`Watcher error${target}:`, error);
    });

  const timers = new Map<string, NodeJS.Timeout>();
  const inFlight = new Map<string, Promise<void>>();
  let closed = false;

  const enqueueFileSync = (fileName: string) => {
    const previous = inFlight.get(fileName) ?? Promise.resolve();
    const next = previous
      .then(async () => {
        if (closed) {
          return;
        }
        const action = await syncFile(watchDir, fileName);
        if (action !== "ignored") {
          options.onSync?.(fileName, action);
        }
      })
      .catch((error: unknown) => {
        onError(error, fileName);
      })
      .finally(() => {
        if (inFlight.get(fileName) === next) {
          inFlight.delete(fileName);
        }
      });

    inFlight.set(fileName, next);
  };

  const watcher = fs.watch(watchDir, (_eventType, rawFileName) => {
    if (closed || !rawFileName) {
      return;
    }

    const fileName = rawFileName.toString();
    if (!isPdfFile(fileName)) {
      return;
    }

    const existingTimer = timers.get(fileName);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      timers.delete(fileName);
      if (!closed) {
        enqueueFileSync(fileName);
      }
    }, debounceMs);

    timers.set(fileName, timer);
  });

  watcher.on("error", (error) => {
    onError(error);
  });

  return {
    close: async () => {
      closed = true;
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      watcher.close();
      await Promise.allSettled(Array.from(inFlight.values()));
    },
  };
}
