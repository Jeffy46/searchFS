import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { pool } from "./config/db.js";
import { env } from "./config/env.js";
import { findPages } from "./services/pdfService.js";
import { startWatcher, syncFolder } from "./services/watcherService.js";

async function runSearch(keyword: string): Promise<void> {
  const trimmed = keyword.trim();
  if (!trimmed) {
    return;
  }

  const results = await findPages(trimmed);
  if (results.length === 0) {
    console.log("No matching pages found.");
    return;
  }

  const grouped = new Map<string, number[]>();

  for (const page of results) {
    const pages = grouped.get(page.fileName) ?? [];
    pages.push(page.pageNumber);
    grouped.set(page.fileName, pages);
  }

  for (const [fileName, pages] of grouped) {
    pages.sort((a, b) => a - b);
    console.log(`${fileName}: ${pages.join(", ")}`);
  }
}
async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length > 0 && args[0] !== "--watch") {
    // Support both `searchfs "test"` and `searchfs search "test"`
    const queryWords = args[0] === "search" ? args.slice(1) : args;
    const keyword = queryWords.join(" ").trim();

    if (!keyword) {
      console.error("Usage: searchfs <keyword>");
      process.exitCode = 1;
      return;
    }

    try {
      await runSearch(keyword);
    } finally {
      await pool.end();
    }
    return;
  }

  const watchDir = path.resolve(env.watchDir);
  const dirStats = await fs.stat(watchDir).catch((error: unknown) => {
    throw new Error(`WATCH_DIR is not accessible (${watchDir})`, {
      cause: error,
    });
  });
  if (!dirStats.isDirectory()) {
    throw new Error(`WATCH_DIR is not a directory: ${watchDir}`);
  }

  console.log(`Syncing PDFs in ${watchDir}...`);
  const { added, removed } = await syncFolder(watchDir);
  console.log(
    `Startup sync complete: ${added.length} added, ${removed.length} removed.`,
  );

  const watcher = startWatcher(watchDir, {
    onSync: (fileName, action) => {
      console.log(`[watcher] ${action}: ${fileName}`);
    },
  });
  console.log(`Watching ${watchDir} for PDF changes.`);

  let rl: readline.Interface | undefined;
  let shuttingDown = false;

  const shutdown = async () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    rl?.close();
    await watcher.close();
    await pool.end();
  };

  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });

  if (process.stdin.isTTY) {
    rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    console.log('Type a search query (or "exit" to quit):');
    try {
      for await (const line of rl) {
        const trimmed = line.trim();
        if (trimmed === "exit" || trimmed === "quit") {
          break;
        }
        if (trimmed.length > 0) {
          await runSearch(trimmed);
        }
      }
    } finally {
      await shutdown();
    }
  }
}

main().catch(async (error: unknown) => {
  console.error("Fatal error:", error);
  await pool.end().catch(() => {});
  process.exit(1);
});
