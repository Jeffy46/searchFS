import path from "node:path";
import { config } from "dotenv";

config({
  path: path.resolve(import.meta.dirname, "../../.env"),
  quiet: true,
});

if (!process.env.DB_URL) throw new Error("Missing DB_URL in .env");
if (!process.env.WATCH_DIR) throw new Error("Missing WATCH_DIR in .env");

export const env = {
  dbUrl: process.env.DB_URL,
  watchDir: process.env.WATCH_DIR,
};
