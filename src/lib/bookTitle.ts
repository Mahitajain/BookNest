/** Series whose name comes first in the title, e.g. "Diary of a Wimpy Kid: Dog Days". */
const SERIES_FIRST = ["Diary of a Wimpy Kid"];

export type TitleParts = { title: string; subtitle?: string; series?: string };

/**
 * Goodreads packs title, subtitle and series into one string:
 * "The Housemaid (The Housemaid, #1)". Split it so each can be set on its own line.
 */
export function splitTitle(full: string): TitleParts {
  let rest = full.trim();
  let series: string | undefined;

  const match = rest.match(/\s*\(([^()]*?),?\s*(?:#|Book\s+)(\d+)\)$/i);
  if (match && match.index) {
    series = `${match[1].trim()} · Book ${match[2]}`;
    rest = rest.slice(0, match.index).trim();
  }

  const colon = rest.indexOf(": ");
  if (colon < 0) return { title: rest, series };

  const head = rest.slice(0, colon).trim();
  const tail = rest.slice(colon + 2).trim();
  if (SERIES_FIRST.includes(head)) return { title: tail, series: series ?? head };
  return { title: head, subtitle: tail, series };
}
