import { pool } from "../config/db.js";
import type { FoundPage, ParsedPage } from "../types/page.js";

export async function create(page: ParsedPage): Promise<void> {
  const query = `
    INSERT INTO pages (file_name, page_number, content)
    VALUES ($1, $2, $3)
    ON CONFLICT (file_name, page_number)
    DO UPDATE SET content = EXCLUDED.content;
  `;
  const values = [page.fileName, page.pageNumber, page.content];
  await pool.query(query, values);
}
export async function read(keyword: string): Promise<FoundPage[]> {
  const query = `
    WITH ranked AS (
      SELECT
        file_name AS "fileName",
        page_number AS "pageNumber",
        ts_rank(search_vector, query) AS rank
      FROM pages,
        websearch_to_tsquery('english', $1) AS query
      WHERE search_vector @@ query
    )
    SELECT "fileName", "pageNumber"
    FROM ranked
    ORDER BY rank DESC
  `;
  const result = await pool.query<FoundPage>(query, [keyword]);
  return result.rows;
}

export async function remove(fileName: string): Promise<void> {
  const query = `DELETE FROM pages WHERE file_name = $1`;
  await pool.query(query, [fileName]);
}

export async function listFiles(): Promise<string[]> {
  const query = `SELECT DISTINCT file_name AS "fileName" FROM pages;`;
  const result = await pool.query<{ fileName: string }>(query);
  return result.rows.map((row) => row.fileName);
}
