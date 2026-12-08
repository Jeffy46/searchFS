import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

let parsePdfImpl: (filePath: string) => Promise<void> = async () => {};
let deletePagesImpl: (fileName: string) => Promise<void> = async () => {};
let listIndexedFilesImpl: () => Promise<string[]> = async () => [];

const parsePdfSpy = mock.fn(async (filePath: string) => parsePdfImpl(filePath));
const deletePagesSpy = mock.fn(async (fileName: string) =>
  deletePagesImpl(fileName)
);
const listIndexedFilesSpy = mock.fn(async () => listIndexedFilesImpl());

mock.module(new URL("../pdfService.js", import.meta.url).href, {
  namedExports: {
    parsePdf: parsePdfSpy,
    deletePages: deletePagesSpy,
    listIndexedFiles: listIndexedFilesSpy,
  },
});

const { startWatcher, syncFile, syncFolder } = await import(
  "../watcherService.js"
);

function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 2000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        reject(new Error("Timed out waiting for condition"));
        return;
      }
      setTimeout(check, 20);
    };
    check();
  });
}

describe("watcherService", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "searchfs-watcher-"));
    parsePdfImpl = async () => {};
    deletePagesImpl = async () => {};
    listIndexedFilesImpl = async () => [];
    parsePdfSpy.mock.resetCalls();
    deletePagesSpy.mock.resetCalls();
    listIndexedFilesSpy.mock.resetCalls();
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe("syncFolder", () => {
    it("parses new PDFs, removes deleted PDFs, and ignores non-PDF files", async () => {
      await fs.writeFile(path.join(tempDir, "already-indexed.pdf"), "pdf");
      await fs.writeFile(path.join(tempDir, "new-doc.pdf"), "pdf");
      await fs.writeFile(path.join(tempDir, "notes.txt"), "text");
      await fs.mkdir(path.join(tempDir, "nested.pdf"));

      listIndexedFilesImpl = async () => ["already-indexed.pdf", "deleted.pdf"];

      const result = await syncFolder(tempDir);

      assert.deepEqual(result, {
        added: ["new-doc.pdf"],
        removed: ["deleted.pdf"],
      });
      assert.equal(deletePagesSpy.mock.callCount(), 1);
      assert.deepEqual(deletePagesSpy.mock.calls[0]?.arguments, ["deleted.pdf"]);
      assert.equal(parsePdfSpy.mock.callCount(), 1);
      assert.deepEqual(parsePdfSpy.mock.calls[0]?.arguments, [
        path.join(tempDir, "new-doc.pdf"),
      ]);
    });
  });

  describe("syncFile", () => {
    it("parses an existing PDF file and removes a missing PDF file", async () => {
      const pdfPath = path.join(tempDir, "lecture.pdf");
      await fs.writeFile(pdfPath, "pdf");

      const addedResult = await syncFile(tempDir, "lecture.pdf");
      assert.equal(addedResult, "indexed");
      assert.equal(parsePdfSpy.mock.callCount(), 1);
      assert.deepEqual(parsePdfSpy.mock.calls[0]?.arguments, [pdfPath]);

      await fs.rm(pdfPath);

      const removedResult = await syncFile(tempDir, "lecture.pdf");
      assert.equal(removedResult, "removed");
      assert.equal(deletePagesSpy.mock.callCount(), 1);
      assert.deepEqual(deletePagesSpy.mock.calls[0]?.arguments, ["lecture.pdf"]);
    });

    it("ignores non-PDF files", async () => {
      await fs.writeFile(path.join(tempDir, "readme.md"), "hello");

      const result = await syncFile(tempDir, "readme.md");

      assert.equal(result, "ignored");
      assert.equal(parsePdfSpy.mock.callCount(), 0);
      assert.equal(deletePagesSpy.mock.callCount(), 0);
    });
  });

  describe("startWatcher", () => {
    it("indexes added PDFs and removes deleted PDFs", async () => {
      const events: Array<{ fileName: string; action: "indexed" | "removed" }> =
        [];
      const errors: unknown[] = [];

      const watcher = startWatcher(tempDir, {
        debounceMs: 30,
        onSync: (fileName, action) => {
          events.push({ fileName, action });
        },
        onError: (error) => {
          errors.push(error);
        },
      });

      try {
        const pdfPath = path.join(tempDir, "watched.pdf");
        await fs.writeFile(pdfPath, "pdf content");

        await waitForCondition(() =>
          events.some(
            (e) => e.fileName === "watched.pdf" && e.action === "indexed"
          )
        );

        await fs.rm(pdfPath);

        await waitForCondition(() =>
          events.some(
            (e) => e.fileName === "watched.pdf" && e.action === "removed"
          )
        );

        assert.deepEqual(errors, []);
        assert.equal(parsePdfSpy.mock.callCount(), 1);
        assert.equal(deletePagesSpy.mock.callCount(), 1);
      } finally {
        await watcher.close();
      }
    });
  });
});
