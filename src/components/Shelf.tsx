/* eslint-disable react-hooks/set-state-in-effect */
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { Book } from "../data/books";
import { useShelfInteraction } from "../hooks/useShelfInteraction";
import { spineHeightOf, spineWidthOf, BOOK_CONFIG, type SpineRect } from "./bookFaces";
import { BookSpine } from "./BookSpine";

type Props = {
  books: Book[];
  justAdded?: string;
  compact?: boolean;
  onOpenBook: (bookId: string, rect: SpineRect) => void;
};


function ShelfHinge({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 54 40" className={`shelf-hinge ${className}`}>
      <defs>
        <linearGradient id="hinge-leaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f3dca6" />
          <stop offset="0.5" stopColor="#d3a95c" />
          <stop offset="1" stopColor="#a87734" />
        </linearGradient>
        <linearGradient id="hinge-pin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c0934a" />
          <stop offset="0.35" stopColor="#fbecc4" />
          <stop offset="1" stopColor="#8f6228" />
        </linearGradient>
      </defs>
      <g fill="url(#hinge-leaf)" stroke="#7d5522" strokeWidth="0.8">
        <path d="M5 17V6a4 4 0 0 1 4-4h36a4 4 0 0 1 4 4v11Z" />
        <path d="M5 21v11a6 6 0 0 0 6 6h32a6 6 0 0 0 6-6V21Z" />
      </g>
      <g fill="url(#hinge-pin)" stroke="#7d5522" strokeWidth="0.8">
        <rect x="2" y="15" width="17" height="8" rx="2" />
        <rect x="19" y="15" width="16" height="8" rx="2" />
        <rect x="35" y="15" width="17" height="8" rx="2" />
      </g>
      {[[14, 8.5], [40, 8.5], [14, 30.5], [40, 30.5]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="3" fill="#8a5f28" />
          <path d={`M${x - 1.8} ${y + 1.2}l3.6-2.4`} stroke="#f6e2b2" strokeWidth="1" />
        </g>
      ))}
    </svg>
  );
}

export const Shelf = memo(function Shelf({ books, justAdded, compact, onOpenBook }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(true);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [vp, setVp] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 0));
  const drag = useRef<{ x: number; sl: number; moved: boolean } | null>(null);

  const { measure } = useShelfInteraction({ scrollerRef, rowRef });

  /**
   * Tight packing: every book contributes its real rendered width minus the
   * seam overlap, so the row measurement matches what the browser lays out.
   */
  const totalWidth = useMemo(
    () =>
      books.reduce(
        (sum, book) => sum + spineWidthOf(book) - BOOK_CONFIG.seamOverlap,
        0,
      ),
    [books],
  );

  // Loop only when the books don't all fit; otherwise the copies show as duplicates.
  const loop = vp > 0 && totalWidth > vp;
  const copies = loop ? 3 : 1;
  const looped = useMemo(
    () => (copies === 1 ? books : [...books, ...books, ...books]),
    [books, copies],
  );

  /**
   * First paint builds only the books on screen; the rest follow once the
   * browser is idle. Their slots are always there, so nothing shifts.
   */
  const [filled, setFilled] = useState(false);
  const firstScreen = useMemo(() => {
    const from = copies === 3 ? books.length - 4 : 0;
    let to = Math.max(from, 0);
    for (let width = -120; to < looped.length && width < vp + 120; to++) {
      width += spineWidthOf(looped[to]);
    }
    return { from, to };
  }, [books.length, copies, looped, vp]);

  useEffect(() => {
    const fill = () => startTransition(() => setFilled(true));
    if (typeof window.requestIdleCallback !== "function") {
      const timer = window.setTimeout(fill, 150);
      return () => window.clearTimeout(timer);
    }
    const idle = window.requestIdleCallback(fill, { timeout: 500 });
    return () => window.cancelIdleCallback(idle);
  }, []);

  useEffect(() => {
    setOverflowing(loop);
  }, [loop]);

  useLayoutEffect(() => {
    measure();
  }, [measure, looped.length, vp, filled]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const nodes = [...scroller.querySelectorAll<HTMLElement>("[data-spine]")];
    const lefts = nodes.map((node) => node.offsetLeft);
    const far = nodes.map(() => false);
    // A 3D book is several layers, so only books near the viewport are drawn.
    // Read from the scroll position, before paint: an IntersectionObserver can
    // miss the loop's jump and leave a gap in the row.
    const cull = () => {
      const from = scroller.scrollLeft - 360;
      const to = scroller.scrollLeft + scroller.clientWidth + 360;
      nodes.forEach((node, i) => {
        const next = copies === 3 && (lefts[i] < from || lefts[i] > to);
        if (next === far[i]) return;
        far[i] = next;
        node.toggleAttribute("data-far", next);
      });
    };
    const sync = () => {
      if (copies === 3) {
        const seg = scroller.scrollWidth / 3;
        if (scroller.scrollLeft < seg * 0.5) scroller.scrollLeft += seg;
        else if (scroller.scrollLeft > seg * 1.5) scroller.scrollLeft -= seg;
      }
      cull();
    };
    if (copies === 3) {
      const firstW = spineWidthOf(books[0]) - BOOK_CONFIG.seamOverlap;
      scroller.scrollLeft = scroller.scrollWidth / 3 - firstW;
    }
    sync();
    scroller.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      scroller.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      nodes.forEach((node) => node.removeAttribute("data-far"));
    };
  }, [books, copies, looped.length]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(() => {
      setVp((current) => (current === scroller.clientWidth ? current : scroller.clientWidth));
      setOverflowing(loop || scroller.scrollWidth > scroller.clientWidth + 8);
      measure();
    });
    observer.observe(scroller);
    if (rowRef.current) observer.observe(rowRef.current);
    return () => observer.disconnect();
  }, [loop, measure, totalWidth]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      scroller.scrollLeft += e.deltaY;
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const scroller = scrollerRef.current;
      // Leave the arrows to the open book card, or to the cursor in a text field.
      if (!scroller || scroller.closest("[inert]")) return;
      if ((e.target as Element | null)?.closest?.("input, textarea")) return;
      e.preventDefault();
      scroller.scrollBy({ left: e.key === "ArrowLeft" ? -320 : 320, behavior: "smooth" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!justAdded) return;
    const scroller = scrollerRef.current;
    const target = scroller?.querySelector<HTMLElement>(
      `[data-book-id="${CSS.escape(justAdded)}"]`,
    );
    target?.scrollIntoView({ inline: "center", block: "nearest" });
    setFlashId(justAdded);
    const timer = window.setTimeout(() => setFlashId(null), 1100);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const skipClick = useRef(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, sl: scrollerRef.current?.scrollLeft ?? 0, moved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !scrollerRef.current) return;
    const dx = e.clientX - drag.current.x;
    if (Math.abs(dx) > 4) drag.current.moved = true;
    scrollerRef.current.scrollLeft = drag.current.sl - dx;
  };
  const endDrag = () => {
    if (drag.current?.moved) skipClick.current = true;
    drag.current = null;
    window.setTimeout(() => {
      skipClick.current = false;
    }, 0);
  };

  const openAt = useCallback(
    (i: number, rect: SpineRect) => {
      if (skipClick.current) return;
      const target = books[i % books.length];
      if (!target) return;
      onOpenBook(target.id, rect);
    },
    [books, onOpenBook],
  );

  if (!books.length) {
    return (
      <div className="px-6 py-20 text-center">
        <p className="font-display text-2xl italic text-foreground/70">No volumes found.</p>
        <p className="mt-2 font-sans text-sm text-muted-foreground">
          Try clearing your search query or genre filter.
        </p>
      </div>
    );
  }

  return (
    <section className={compact ? "pb-2" : "pb-1"}>
      <div className="bookshelf-scene relative">
        <div
          ref={scrollerRef}
          data-shelf-scroller
          className={`shelf-scroller no-scrollbar overflow-x-auto overflow-y-visible relative z-[6] pt-[46px] pb-[44px] transition-[opacity,transform] duration-300 ease-out ${overflowing ? "" : "flex"}`}
          style={{ opacity: books.length ? 1 : 0.72, transform: "translateY(0)" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
        >
          <div
            ref={rowRef}
            className={`relative flex items-end ${overflowing ? "w-max" : "mx-auto justify-center"}`}
            style={{ transformStyle: "preserve-3d" }}
          >
            {/* Shelf surface the books stand on, running back to the wall. */}
            <span aria-hidden="true" className="shelf-floor" />
            {looped.map((book, i) => (
              <div
                key={`${book.id}-${i}`}
                data-spine
                data-book-id={book.id}
                className="book-slot relative shrink-0"
                style={{
                  transformStyle: "preserve-3d",
                  width: spineWidthOf(book),
                  height: spineHeightOf(book),
                  marginRight: -BOOK_CONFIG.seamOverlap,
                }}
              >
                {filled || (i >= firstScreen.from && i < firstScreen.to) ? (
                  <BookSpine
                    book={book}
                    index={i}
                    justAdded={flashId === book.id}
                    onOpen={openAt}
                  />
                ) : null}
              </div>
            ))}
          </div>
        </div>

        {/* The plank: thick wooden shelf with a visible front edge and subtle side supports. */}
        <div aria-hidden="true" className="pointer-events-none relative z-[5] mt-[-44px]">
          {/* Before the plank, so it covers their upper halves. */}
          <ShelfHinge className="left-4 md:left-10" />
          <ShelfHinge className="right-4 md:right-10" />
          <div
            className="relative h-[18px] w-full overflow-hidden rounded-b-[4px]"
            style={{
              background:
                "linear-gradient(180deg, rgba(255,255,255,0.18), rgba(255,255,255,0.02) 12%, transparent 14%), linear-gradient(180deg, #9d9080 0%, #615146 28%, #483b32 100%)",
              boxShadow:
                "inset 0 1px 0 rgba(255,255,255,0.38), inset 0 -1px 0 rgba(42,27,18,0.32), 0 10px 18px -12px rgba(52,35,22,0.7)",
            }}
          >
            <div
              className="absolute inset-x-0 top-0 h-[8px]"
              style={{
                background: "linear-gradient(180deg, rgba(255,255,255,0.4), rgba(255,255,255,0.08))",
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 h-[10px]"
              style={{
                background: "linear-gradient(180deg, rgba(74,46,28,0.18), rgba(47,29,17,0.38))",
              }}
            />
          </div>
          <div className="mx-3 h-5 bg-[radial-gradient(ellipse_54%_100%_at_50%_0%,rgba(62,46,34,0.18),transparent_74%)] blur-[3px]" />
        </div>
      </div>

    </section>
  );
});
