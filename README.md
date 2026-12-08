# searchFS

A Node.js and TypeScript CLI tool that watches a directory of PDF files, extracts text per page, indexes it in PostgreSQL, and lets you search across PDF pages using PostgreSQL full-text search.

## Prerequisites

- **Node.js** (v20.11+ or v22+ — required for `import.meta.dirname`, native TypeScript ESM output, and `node --test` with module mocks)
- **PostgreSQL**

## Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Create a `.env` file in the project root based on [`.env.example`](.env.example):

   ```env
   DB_URL=postgres://user:password@localhost:5432/searchfs
   WATCH_DIR=/path/to/your/pdfs
   ```

   - `DB_URL` — PostgreSQL connection string used by `pg.Pool`.
   - `WATCH_DIR` — Path to an existing directory containing `.pdf` files to index and watch.

3. **Create the database table**

   Run the SQL schema from the [Database Table Structure](#database-table-structure) section against your PostgreSQL database.

4. **Build the project**

   ```bash
   npm run build
   ```

## Database Table Structure

The application reads and writes a single table named `pages` (see [`src/repository/pageRepository.ts`](src/repository/pageRepository.ts)).

### Schema

```sql
CREATE TABLE pages (
  id SERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  content TEXT NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(content, ''))
  ) STORED,
  UNIQUE (file_name, page_number)
);

CREATE INDEX pages_search_vector_idx ON pages USING GIN (search_vector);
```

### Columns & Constraints

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `SERIAL PRIMARY KEY` | Optional surrogate key (not queried directly by the app). |
| `file_name` | `TEXT NOT NULL` | Basename of the indexed PDF file (e.g. `notes.pdf`). |
| `page_number` | `INTEGER NOT NULL` | 1-based page number within the PDF. |
| `content` | `TEXT NOT NULL` | Extracted plain text for that page. |
| `search_vector` | `TSVECTOR` | Generated stored column built with the `'english'` text-search configuration. |

### Watch mode & interactive search

Syncs `WATCH_DIR` with the `pages` table on startup (adding new PDFs and removing entries for deleted PDFs), watches for `.pdf` changes, and opens an interactive search prompt when running in a TTY:

```bash
npm start
```

Or explicitly:

```bash
node dist/index.js --watch
```

Type a search query at the prompt to list matching files and page numbers, or `exit` / `quit` to stop.

### One-off CLI search

Pass a query directly as command-line arguments (builds first if needed):

```bash
npm run build
node dist/index.js "your search query"
# or
node dist/index.js search "your search query"
```

### Run tests

```bash
npm test
```
