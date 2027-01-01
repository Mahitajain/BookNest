import type { Book } from "../data/books";
import manifest from "../data/coverAssets.json";

/** A cover served from this site, with the spine colours already read from it. */
export type CoverAsset = { small: string; large: string; spine: string; band: string };

const ASSETS: Record<string, CoverAsset | undefined> = manifest;

/** Keyed by source URL, so changing a book's cover never shows the old copy. Built by `npm run covers`. */
export function coverAssetOf(book: Book): CoverAsset | undefined {
  return ASSETS[book.cover];
}
