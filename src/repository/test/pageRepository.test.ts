import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";
import { pool } from "../../config/db.js";
import { create, listFiles, read, remove } from "../pageRepository.js";
import type { FoundPage, ParsedPage } from "../../types/page.js";

function mockPoolQuery(
  t: TestContext,
  impl: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }>
) {
  return t.mock.method(pool, "query", impl as unknown as typeof pool.query);
}

describe("pageRepository", () => {
  describe("create", () => {
    it("upserts a parsed page into the pages table", async (t) => {
      const queryMock = mockPoolQuery(t, async () => ({ rows: [] }));
      const page: ParsedPage = {
        fileName: "cheatsheet.pdf",
        pageNumber: 2,
        content: "ASCII table and bitwise operators",
      };

      await create(page);

      assert.equal(queryMock.mock.callCount(), 1);
      const args = queryMock.mock.calls[0]?.arguments as
        | [string, unknown[]]
        | undefined;
      assert.ok(args);
      const [sql, values] = args;
      assert.match(sql, /INSERT INTO pages \(file_name, page_number, content\)/i);
      assert.match(sql, /ON CONFLICT \(file_name, page_number\)/i);
      assert.match(sql, /DO UPDATE SET content = EXCLUDED\.content/i);
      assert.deepEqual(values, [
        "cheatsheet.pdf",
        2,
        "ASCII table and bitwise operators",
      ]);
    });

    it("propagates database errors from pool.query", async (t) => {
      mockPoolQuery(t, async () => {
        throw new Error("connection refused");
      });

      await assert.rejects(
        () =>
          create({
            fileName: "cheatsheet.pdf",
            pageNumber: 1,
            content: "sample",
          }),
        { message: "connection refused" }
      );
    });
  });

  describe("read", () => {
    it("searches pages with websearch_to_tsquery and returns matching rows", async (t) => {
      const expectedRows = [
        {
          fileName: "cheatsheet.pdf",
          pageNumber: 1,
        },
      ] satisfies FoundPage[];

      const queryMock = mockPoolQuery(t, async () => ({
        rows: expectedRows,
      }));

      const results = await read("binary search");

      assert.equal(queryMock.mock.callCount(), 1);
      const args = queryMock.mock.calls[0]?.arguments as
        | [string, unknown[]]
        | undefined;
      assert.ok(args);
      const [sql, values] = args;
      assert.match(sql, /file_name AS "fileName"/i);
      assert.match(sql, /page_number AS "pageNumber"/i);
      assert.match(sql, /ts_rank\(search_vector, query\) AS rank/i);
      assert.match(sql, /websearch_to_tsquery\('english', \$1\)/i);
      assert.match(sql, /WHERE search_vector @@ query/i);
      assert.match(sql, /ORDER BY rank DESC/i);
      assert.match(sql, /LIMIT 10/i);
      assert.doesNotMatch(sql, /,\s*FROM\s+pages/i);
      assert.deepEqual(values, ["binary search"]);
      assert.deepEqual(results, expectedRows);
    });

    it("returns an empty array when no rows match", async (t) => {
      mockPoolQuery(t, async () => ({ rows: [] }));

      const results = await read("nonexistent-keyword");

      assert.deepEqual(results, []);
    });

    it("propagates database errors from pool.query", async (t) => {
      mockPoolQuery(t, async () => {
        throw new Error("query failed");
      });

      await assert.rejects(() => read("ascii"), { message: "query failed" });
    });
  });

  describe("remove", () => {
    it("deletes all pages for a given file name", async (t) => {
      const queryMock = mockPoolQuery(t, async () => ({ rows: [] }));

      await remove("cheatsheet.pdf");

      assert.equal(queryMock.mock.callCount(), 1);
      const args = queryMock.mock.calls[0]?.arguments as
        | [string, unknown[]]
        | undefined;
      assert.ok(args);
      const [sql, values] = args;
      assert.match(sql, /DELETE FROM pages WHERE file_name = \$1/i);
      assert.deepEqual(values, ["cheatsheet.pdf"]);
    });
  });

  describe("listFiles", () => {
    it("returns distinct indexed file names", async (t) => {
      const queryMock = mockPoolQuery(t, async () => ({
        rows: [{ fileName: "a.pdf" }, { fileName: "b.pdf" }],
      }));

      const files = await listFiles();

      assert.equal(queryMock.mock.callCount(), 1);
      const args = queryMock.mock.calls[0]?.arguments as [string] | undefined;
      assert.ok(args);
      assert.match(args[0], /SELECT DISTINCT file_name AS "fileName" FROM pages/i);
      assert.deepEqual(files, ["a.pdf", "b.pdf"]);
    });
  });
});
