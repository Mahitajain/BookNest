import { useCallback, useEffect, useState } from "react";
import type { Book } from "../data/books";
import { coverAssetOf } from "../lib/coverAssets";
import {
  coverAtSize,
  getCachedCover,
  invalidateCover,
  isDeadCover,
  isStableCover,
  resolveCover,
} from "../lib/coverResolver";

type Options = {
  /** Skip network work until the book is actually near the viewport. */
  active?: boolean;
  size?: "S" | "M" | "L";
};

/**
 * Returns the best known cover URL for a book plus an error handler that
 * demotes a dead URL and re-resolves once.
 *
 * Books whose recorded cover is already a stable https asset resolve
 * synchronously from cache and never touch the network.
 */
export function useResolvedCover(book: Book, { active = true, size = "M" }: Options = {}) {
  const asset = coverAssetOf(book);
  const local = asset && (size === "L" ? asset.large : asset.small);
  const initial =
    (local && !isDeadCover(local) ? local : null) ??
    getCachedCover(book.id)?.url ??
    (isStableCover(book.cover) ? coverAtSize(book.cover, size) : null);

  const [url, setUrl] = useState<string | null>(initial);
  const [failed, setFailed] = useState(false);
  const [shownId, setShownId] = useState(book.id);

  // The detail view swaps books without remounting; without this reset the
  // previous book's cover would stay on screen beside the new title.
  if (shownId !== book.id) {
    setShownId(book.id);
    setUrl(initial);
    setFailed(false);
  }

  useEffect(() => {
    if (!active) return;
    if (url && !failed) return;
    let cancelled = false;
    resolveCover(book).then((resolved) => {
      if (cancelled) return;
      setUrl(resolved.url ? coverAtSize(resolved.url, size) : null);
      setFailed(false);
    });
    return () => {
      cancelled = true;
    };
  }, [active, book, failed, size, url]);

  const onError = useCallback(() => {
    if (url) invalidateCover(book.id, url);
    setUrl(null);
    setFailed(true);
  }, [book.id, url]);

  return { coverUrl: url, onCoverError: onError };
}
