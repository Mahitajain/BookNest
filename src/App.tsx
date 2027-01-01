import { useCallback, useEffect, useRef, useState } from "react";
import { books, type Book } from "./data/books";
import { BookDetail } from "./components/BookDetail";
import { LibraryFilter } from "./components/LibraryFilter";
import { RecommendBookDialog } from "./components/RecommendBookDialog";
import { Shelf } from "./components/Shelf";
import { TypedTitle } from "./components/TypedTitle";
import { useRecommendations } from "./hooks/useRecommendations";
import type { SpineRect } from "./components/bookFaces";

type Selection = { id: string; rect: SpineRect; from: "library" | "recommendations" };

export default function App() {
  const [displayedBooks, setDisplayedBooks] = useState<Book[]>(books);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const openedFrom = useRef<HTMLElement | null>(null);

  const { recommendations, justAdded, recommend } = useRecommendations();

  // Previous/next stay within the shelf (and filter) the book was opened from.
  const shelf = selection?.from === "recommendations" ? recommendations : displayedBooks;
  const selectedBook = selection ? shelf.find((book) => book.id === selection.id) : undefined;

  // Stable, so opening a card doesn't re-render every book on both shelves.
  const openLibraryBook = useCallback((id: string, rect: SpineRect) => {
    openedFrom.current = document.activeElement as HTMLElement | null;
    setSelection({ id, rect, from: "library" });
  }, []);
  const openRecommendedBook = useCallback((id: string, rect: SpineRect) => {
    openedFrom.current = document.activeElement as HTMLElement | null;
    setSelection({ id, rect, from: "recommendations" });
  }, []);

  const handleClose = useCallback(() => setSelection(null), []);

  // Runs after the shelf stops being inert, so the spine can take focus again.
  const isOpen = Boolean(selectedBook);
  useEffect(() => {
    if (isOpen) return;
    openedFrom.current?.focus({ preventScroll: true });
    openedFrom.current = null;
  }, [isOpen]);

  const handleChange = useCallback(
    (index: number) => {
      const next = shelf[index];
      if (next) setSelection((current) => (current ? { ...current, id: next.id } : current));
    },
    [shelf],
  );

  return (
    <>
      {/* Stays mounted behind the card so the filter, search and scroll position survive. */}
      <div
        inert={isOpen}
        className="flex min-h-svh flex-col overflow-x-hidden bg-background text-foreground"
      >
        <TypedTitle volumeCount={books.length} showButton onRecommendClick={() => setIsDialogOpen(true)} />

        <div className="relative z-10 mt-4">
          <LibraryFilter books={books} onFilterChange={setDisplayedBooks} />
        </div>

        <main className="relative z-[1] mt-1">
          <Shelf books={displayedBooks} onOpenBook={openLibraryBook} />

          {recommendations.length > 0 ? (
            <section className="mt-12 border-t border-border/60 pb-10 pt-8">
              <div className="mx-auto flex max-w-4xl flex-col items-center px-6 pb-4 text-center">
                <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
                  Visitor contributions
                </p>
                <h2 className="mt-1 font-display text-xl italic text-foreground/85">
                  Recommended to me
                </h2>
              </div>
              <Shelf
                books={recommendations}
                justAdded={justAdded}
                compact
                onOpenBook={openRecommendedBook}
              />
            </section>
          ) : null}
        </main>

        <RecommendBookDialog
          isOpen={isDialogOpen}
          onClose={() => setIsDialogOpen(false)}
          onRecommend={recommend}
        />
      </div>

      {selection && selectedBook ? (
        <BookDetail
          book={selectedBook}
          books={shelf}
          rect={selection.rect}
          onClose={handleClose}
          onChange={handleChange}
        />
      ) : null}
    </>
  );
}
