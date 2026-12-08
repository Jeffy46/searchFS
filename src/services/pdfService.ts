import fs from "node:fs/promises";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import type { FoundPage, ParsedPage } from "../types/page.js";
import * as pageRepository from "../repository/pageRepository.js";

export async function parsePdf(filePath: string): Promise<void> {
  const buffer = await fs.readFile(filePath);
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const rawName = path.basename(filePath);
  const { text } = await extractText(pdf, { mergePages: false });

  const pages: ParsedPage[] = text.map((content, index) => ({
    fileName: rawName,
    pageNumber: index + 1,
    content,
  }));
  await pageRepository.remove(rawName);
  for (const p of pages) {
    await pageRepository.create(p);
  }
}

export async function findPages(keyword: string): Promise<FoundPage[]> {
  const result = await pageRepository.read(keyword);
  return result;
}

export async function deletePages(fileName: string): Promise<void> {
  await pageRepository.remove(fileName);
}

export async function listIndexedFiles(): Promise<string[]> {
  return pageRepository.listFiles();
}
