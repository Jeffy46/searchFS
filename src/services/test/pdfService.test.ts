import assert from "node:assert/strict";
import path from "node:path";
import { beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { FoundPage, ParsedPage } from "../../types/page.js";

let createImpl: (page: ParsedPage) => Promise<void> = async () => {};
let readImpl: (keyword: string) => Promise<FoundPage[]> = async () => [];
let removeImpl: (fileName: string) => Promise<void> = async () => {};
let listFilesImpl: () => Promise<string[]> = async () => [];

const createSpy = mock.fn(async (page: ParsedPage) => createImpl(page));
const readSpy = mock.fn(async (keyword: string) => readImpl(keyword));
const removeSpy = mock.fn(async (fileName: string) => removeImpl(fileName));
const listFilesSpy = mock.fn(async () => listFilesImpl());

mock.module(new URL("../../repository/pageRepository.js", import.meta.url).href, {
  namedExports: {
    create: createSpy,
    read: readSpy,
    remove: removeSpy,
    listFiles: listFilesSpy,
  },
});

const { deletePages, findPages, listIndexedFiles, parsePdf } = await import(
  "../pdfService.js"
);

const cheatsheetPath = fileURLToPath(
  new URL("../../../cheatsheet.pdf", import.meta.url)
);

describe("pdfService", () => {
  beforeEach(() => {
    createImpl = async () => {};
    readImpl = async () => [];
    removeImpl = async () => {};
    listFilesImpl = async () => [];
    createSpy.mock.resetCalls();
    readSpy.mock.resetCalls();
    removeSpy.mock.resetCalls();
    listFilesSpy.mock.resetCalls();
  });

  describe("parsePdf", () => {
    it("extracts each page from cheatsheet.pdf and stores it in pageRepository", async () => {
      const savedPages: ParsedPage[] = [];
      createImpl = async (page) => {
        savedPages.push(page);
      };

      await parsePdf(cheatsheetPath);

      assert.equal(removeSpy.mock.callCount(), 1);
      assert.deepEqual(removeSpy.mock.calls[0]?.arguments, ["cheatsheet.pdf"]);
      assert.equal(createSpy.mock.callCount(), 4);
      assert.equal(savedPages.length, 4);
      savedPages.forEach((page, index) => {
        assert.equal(page.fileName, "cheatsheet.pdf");
        assert.equal(page.pageNumber, index + 1);
        assert.equal(typeof page.content, "string");
        assert.ok(page.content.trim().length > 0);
      });
      assert.match(savedPages[0]?.content ?? "", /CSE 220/i);
    });

    it("rejects and does not call pageRepository.create when the file does not exist", async () => {
      const missingPath = path.join(path.dirname(cheatsheetPath), "missing.pdf");

      await assert.rejects(() => parsePdf(missingPath), {
        code: "ENOENT",
      });
      assert.equal(removeSpy.mock.callCount(), 0);
      assert.equal(createSpy.mock.callCount(), 0);
    });

    it("propagates errors from pageRepository.create and stops saving subsequent pages", async () => {
      let calls = 0;
      createImpl = async () => {
        calls += 1;
        if (calls === 2) {
          throw new Error("insert failed");
        }
      };

      await assert.rejects(() => parsePdf(cheatsheetPath), {
        message: "insert failed",
      });
      assert.equal(createSpy.mock.callCount(), 2);
    });
  });

  describe("findPages", () => {
    it("delegates search to pageRepository.read and returns matching pages", async () => {
      const expected: FoundPage[] = [
        { fileName: "cheatsheet.pdf", pageNumber: 1 },
        { fileName: "cheatsheet.pdf", pageNumber: 3 },
      ];
      readImpl = async () => expected;

      const results = await findPages("ASCII");

      assert.equal(readSpy.mock.callCount(), 1);
      assert.deepEqual(readSpy.mock.calls[0]?.arguments, ["ASCII"]);
      assert.deepEqual(results, expected);
    });

    it("returns an empty array when no pages match", async () => {
      readImpl = async () => [];

      const results = await findPages("no-such-term");

      assert.equal(readSpy.mock.callCount(), 1);
      assert.deepEqual(results, []);
    });

    it("propagates errors thrown by pageRepository.read", async () => {
      readImpl = async () => {
        throw new Error("db error");
      };

      await assert.rejects(() => findPages("ASCII"), {
        message: "db error",
      });
    });
  });

  describe("deletePages", () => {
    it("delegates deletion to pageRepository.remove", async () => {
      await deletePages("cheatsheet.pdf");

      assert.equal(removeSpy.mock.callCount(), 1);
      assert.deepEqual(removeSpy.mock.calls[0]?.arguments, ["cheatsheet.pdf"]);
    });
  });

  describe("listIndexedFiles", () => {
    it("returns indexed file names from pageRepository.listFiles", async () => {
      listFilesImpl = async () => ["a.pdf", "b.pdf"];

      const files = await listIndexedFiles();

      assert.equal(listFilesSpy.mock.callCount(), 1);
      assert.deepEqual(files, ["a.pdf", "b.pdf"]);
    });
  });
});
