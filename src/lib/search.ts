import type { Book } from "../data/books";

export async function performSearch(
  query: string,
  books: Book[],
  signal?: AbortSignal,
): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  try {
    const res = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: trimmed }),
      signal,
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.ids) && data.ids.length > 0) {
        // Validate IDs against real books array
        const validSet = new Set(books.map((b) => b.id));
        const filtered = data.ids.filter((id: string) => validSet.has(id));
        if (filtered.length > 0) {
          return filtered;
        }
      }
    }
  } catch (err: unknown) {
    if ((err as Error)?.name === "AbortError") {
      throw err;
    }
  }

  // Fallback to local smart search if API call fails or OPENAI_API_KEY is missing
  return localSearch(trimmed, books);
}

const STOP_WORDS = new Set(
  "a about an and any book books by find for i in me my of on or read show some something that the to want with".split(" "),
);

/** Everyday words for a genre, mapped to a word in that genre's name. */
const GENRE_SYNONYMS: Record<string, string> = {
  crime: "mystery",
  detective: "mystery",
  murder: "mystery",
  suspense: "thriller",
  novel: "fiction",
};

/** Lowercase words without accents or punctuation, with plurals reduced. */
function toWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/\bnon[\s-]+fiction\b/g, "nonfiction")
    .replace(/\b(science[\s-]+fiction|sci[\s-]*fi)\b/g, "scifi")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) =>
      word.length > 4 && word.endsWith("ies")
        ? `${word.slice(0, -3)}y`
        : word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word,
    );
}

/**
 * Keyword search. Terms match from the start of a word, so "fiction" finds
 * Fiction but not Nonfiction. Books matching every term win; if there are
 * none, any matching term counts. Best matches come first.
 */
export function localSearch(query: string, books: Book[]): string[] {
  const words = toWords(query);
  const meaningful = words.filter((word) => !STOP_WORDS.has(word));
  const terms = meaningful.length ? meaningful : words;

  const scored = books.map((book) => {
    const fields: [string[], number][] = [
      [toWords((book.genres ?? []).join(" ")), 10],
      [toWords(book.title), 6],
      [toWords(book.author), 5],
      [toWords(book.blurb), 2],
    ];
    let score = 0;
    let matched = 0;
    for (const term of terms) {
      const genreTerm = GENRE_SYNONYMS[term];
      let points = term === "short" && book.binding === "mass" ? 4 : 0;
      fields.forEach(([fieldWords, weight], index) => {
        const hit = fieldWords.some(
          (word) => word.startsWith(term) || (index === 0 && word === genreTerm),
        );
        if (hit) points += weight;
      });
      if (points) matched++;
      score += points;
    }
    return { id: book.id, score, matched };
  });

  const hits = scored.filter((item) => item.matched > 0);
  const complete = hits.filter((item) => item.matched === terms.length);
  return (complete.length ? complete : hits)
    .sort((a, b) => b.matched - a.matched || b.score - a.score)
    .map((item) => item.id);
}
