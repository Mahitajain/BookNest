import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type TouchEvent } from "react";
import type { Book } from "../data/books";
import { coverAssetOf } from "../lib/coverAssets";
import { useResolvedCover } from "../hooks/useResolvedCover";
import { splitTitle } from "../lib/bookTitle";
import { faceFont, spineWidthOf, titleColorsFor, type SpineRect } from "./bookFaces";

type Props = {
  book: Book;
  /** The shelf being browsed; previous/next move within it. */
  books: Book[];
  rect: SpineRect;
  onClose: () => void;
  onChange: (index: number) => void;
};

const OPEN_MS = 950;
const CLOSE_MS = 460;
const TURN_MS = 560;
const LONG_TEXT = 320;
const SWIPE_PX = 60;

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How the open book rests: turned just enough to show its page edges. */
const REST_TURN = -20;
/** Orientation of a book pulled off the shelf, so the card picks up where the hover ends. */
const SHELF_TURN = 56;

/** Transform that places the 3D book over the spine it was pulled from. */
function spinePose(el: HTMLElement, rect: SpineRect): string {
  const box = el.getBoundingClientRect();
  const scale = rect.height / Math.max(box.height, 1);
  // Line up the spine rather than the middle of the cover.
  const toSpine = (box.width / 2) * scale * Math.cos((SHELF_TURN * Math.PI) / 180);
  const dx = rect.left + rect.width / 2 + toSpine - (box.left + box.width / 2);
  const dy = rect.top + rect.height / 2 - (box.top + box.height / 2);
  return `translate(${dx}px, ${dy}px) perspective(1400px) scale(${scale}) rotateY(${SHELF_TURN - REST_TURN}deg)`;
}

const RESTING = "translate(0px, 0px) perspective(1400px) scale(1) rotateY(0deg)";

/** Imported descriptions can carry Markdown; show the words, not the syntax. */
function plainText(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^\s)]*\)?/g, "$1").replace(/\*\*/g, "").trim();
}

function Stars({ rating }: { rating: number }) {
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  if (!full) return null;
  return (
    <p role="img" aria-label={`Rated ${full} out of 5`} className="text-lg leading-none tracking-[0.16em] text-[#a8742a]">
      {"★".repeat(full)}
      <span className="text-foreground/20">{"★".repeat(5 - full)}</span>
    </p>
  );
}

function Description({ text, quoted }: { text: string; quoted: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > LONG_TEXT;
  return (
    <div>
      <p
        className={`whitespace-pre-line break-words font-sans text-[15.5px] leading-[1.7] text-foreground/85 ${long && !expanded ? "line-clamp-5" : ""}`}
      >
        {quoted ? `“${text}”` : text}
      </p>
      {long ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 min-h-9 font-sans text-sm font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}

export function BookDetail({ book, books, rect, onClose, onChange }: Props) {
  const [leaving, setLeaving] = useState(false);
  const coverRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openedId = useRef(book.id);
  const shownId = useRef(book.id);
  const direction = useRef(1);
  const [ratio, setRatio] = useState(2 / 3);
  const closing = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const { coverUrl, onCoverError } = useResolvedCover(book, { size: "L" });
  // The shelf already has the small copy, so it can stand in while the large one loads.
  const preview = coverAssetOf(book)?.small;

  const { title, subtitle, series } = splitTitle(book.title);
  const { wash, ink } = titleColorsFor(book.spine);
  const recommended = Boolean(book.recommender);
  const description = plainText(book.blurb);
  const index = books.findIndex((item) => item.id === book.id);
  const canBrowse = index >= 0 && books.length > 1;

  useEffect(() => {
    for (const step of [1, -1]) {
      const near = books[(index + step + books.length) % books.length];
      const url = near && coverAssetOf(near)?.large;
      if (url) new Image().src = url;
    }
  }, [books, index]);

  const facts = [
    { label: "Genre", value: recommended ? "" : book.genres?.join(", ") },
    { label: "Published", value: book.year ? String(book.year) : "" },
    { label: "Publisher", value: book.publisher },
    { label: "Finished", value: recommended ? "" : book.finished },
  ].filter((fact) => fact.value);

  const step = useCallback(
    (delta: number) => {
      if (!canBrowse || closing.current) return;
      direction.current = delta;
      onChange((index + delta + books.length) % books.length);
    },
    [books.length, canBrowse, index, onChange],
  );

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    setLeaving(true);
    const cover = coverRef.current;
    // Only fly back to the spine if this is still the book that came off it.
    if (cover && openedId.current === book.id) {
      cover.animate([{ transform: RESTING }, { transform: spinePose(cover, rect) }], {
        duration: CLOSE_MS,
        easing: "cubic-bezier(0.5, 0, 0.3, 1)",
        fill: "forwards",
      });
    }
    window.setTimeout(onClose, CLOSE_MS);
  }, [book.id, onClose, rect]);

  // Pull the cover off the shelf once, on open.
  useLayoutEffect(() => {
    const cover = coverRef.current;
    if (!cover || prefersReducedMotion()) return;
    const animation = cover.animate(
      [{ transform: spinePose(cover, rect) }, { transform: RESTING }],
      { duration: OPEN_MS, easing: "cubic-bezier(0.3, 0, 0.1, 1)" },
    );
    return () => animation.cancel();
  }, [rect]);

  // Swing the next book in from the side it comes from.
  useLayoutEffect(() => {
    if (shownId.current === book.id) return;
    shownId.current = book.id;
    const cover = coverRef.current;
    if (!cover || prefersReducedMotion()) return;
    const side = direction.current;
    const animation = cover.animate(
      [
        {
          transform: `translate(${side * 60}px, 0px) perspective(1400px) scale(0.9) rotateY(${side * 62}deg)`,
        },
        { transform: RESTING },
      ],
      { duration: TURN_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
    return () => animation.cancel();
  }, [book.id]);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [book.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, step]);

  // The book turns with the mouse. Written straight to the node: no re-render per move.
  const onTilt = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || prefersReducedMotion()) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width - 0.5;
    const y = (e.clientY - box.top) / box.height - 0.5;
    coverRef.current?.style.setProperty("--turn", `${REST_TURN + x * 44}deg`);
    coverRef.current?.style.setProperty("--tip", `${y * -12}deg`);
  };
  const onTiltEnd = () => {
    coverRef.current?.style.removeProperty("--turn");
    coverRef.current?.style.removeProperty("--tip");
  };

  const onTouchStart = (e: TouchEvent) => {
    touch.current =
      e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!touch.current) return;
    const dx = e.changedTouches[0].clientX - touch.current.x;
    const dy = e.changedTouches[0].clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  };

  const navButton =
    "flex min-h-11 items-center gap-2 rounded-full border border-foreground/20 px-4 font-sans text-sm text-foreground transition-colors hover:border-foreground/45 hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center md:p-8">
      <div
        aria-hidden="true"
        onClick={close}
        className={`absolute inset-0 bg-[#2d2d2a]/35 backdrop-blur-md transition-opacity duration-300 ${leaving ? "opacity-0" : "animate-fade"}`}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="book-detail-title"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        className="relative flex h-full w-full max-w-[940px] flex-col md:h-[min(600px,100%)]"
      >
        {/* The card surface is its own layer so the cover can fly in from outside it. */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-card shadow-[0_40px_90px_-30px_rgba(40,28,16,0.6)] transition-opacity duration-300 md:rounded-2xl ${leaving ? "opacity-0" : "animate-fade"}`}
        />

        <button
          ref={closeRef}
          type="button"
          aria-label="Close and return to the shelf"
          onClick={close}
          className={`absolute right-3 top-3 z-20 flex size-11 items-center justify-center rounded-full bg-card/85 text-lg text-foreground transition-[background-color,opacity] hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring ${leaving ? "opacity-0" : ""}`}
        >
          <span aria-hidden="true">✕</span>
        </button>

        <div
          ref={scrollRef}
          className={`relative min-h-0 flex-1 md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:overflow-visible ${leaving ? "overflow-visible" : "overflow-y-auto"}`}
        >
          <div
            onPointerMove={onTilt}
            onPointerLeave={onTiltEnd}
            className="relative z-10 flex h-[44svh] min-h-[260px] items-center justify-center p-7 md:h-auto md:min-h-0 md:p-12"
          >
            <div
              aria-hidden="true"
              className={`absolute inset-0 transition-[background-color,opacity] duration-300 ${canBrowse ? "md:rounded-tl-2xl" : "md:rounded-l-2xl"} ${leaving ? "opacity-0" : "animate-fade"}`}
              style={{ backgroundColor: `color-mix(in srgb, ${book.spine} 38%, #f3d6cd)` }}
            />
            <div className="book3d-stage relative h-full w-full">
              <div
                ref={coverRef}
                className="book3d"
                style={{
                  ["--ratio" as string]: ratio,
                  ["--thick" as string]: `${Math.round(22 + spineWidthOf(book) * 0.75)}px`,
                  ["--board" as string]: book.spine,
                  transform: RESTING,
                }}
              >
                <div className="book3d__turn">
                  <span aria-hidden="true" className="book3d__shadow" />
                  <span aria-hidden="true" className="book3d__back" />
                  <span aria-hidden="true" className="book3d__pages" />
                  <span aria-hidden="true" className="book3d__top" />
                  <span aria-hidden="true" className="book3d__spine" style={{ color: ink, background: wash }}>
                    <span className={`truncate ${faceFont[book.face]}`}>{title}</span>
                  </span>
                  <div
                    className="book3d__front bg-cover bg-center"
                    style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
                  >
                    {coverUrl ? (
                      <img
                        key={book.id}
                        src={coverUrl}
                        alt={`Cover of ${title}`}
                        onLoad={(e) => {
                          const { naturalWidth, naturalHeight } = e.currentTarget;
                          if (naturalHeight) setRatio(naturalWidth / naturalHeight);
                        }}
                        onError={onCoverError}
                        draggable={false}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div
                        className="flex h-full flex-col justify-between p-5 text-left"
                        style={{ color: ink, background: wash }}
                      >
                        <p className={`text-xl leading-tight ${faceFont[book.face]}`}>{title}</p>
                        <p className="font-sans text-xs">{book.author}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div
            key={book.id}
            className={`relative px-6 pb-8 pt-7 text-left transition-opacity duration-200 md:min-h-0 md:overflow-y-auto md:px-10 md:pt-14 ${leaving ? "opacity-0" : "animate-rise"}`}
          >
            {recommended ? (
              <p className="mb-2 font-sans text-sm text-foreground/70">Recommended by {book.recommender}</p>
            ) : series ? (
              <p className="mb-2 font-sans text-sm text-foreground/70">{series}</p>
            ) : null}
            <h2
              id="book-detail-title"
              className="text-balance break-words font-display text-[clamp(2rem,4vw,2.75rem)] font-medium leading-[1.05] text-foreground"
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-2 text-pretty font-display text-xl leading-snug text-foreground/75">{subtitle}</p>
            ) : null}
            <p className="mt-3 font-sans text-base text-foreground/80">by {book.author}</p>
            {book.rating && !recommended ? (
              <div className="mt-4">
                <Stars rating={book.rating} />
              </div>
            ) : null}

            {description ? (
              <div className="mt-6">
                <Description text={description} quoted={recommended} />
              </div>
            ) : null}

            {book.thoughts ? (
              <div className="mt-6 rounded-lg bg-secondary/45 px-4 py-3">
                <h3 className="font-sans text-sm font-medium text-foreground">My thoughts</h3>
                <p className="mt-1 whitespace-pre-line font-display text-lg italic leading-snug text-foreground/85">
                  {book.thoughts}
                </p>
              </div>
            ) : null}

            {facts.length ? (
              <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-5">
                {facts.map((fact) => (
                  <div key={fact.label} className="min-w-0">
                    <dt className="font-sans text-[13px] text-foreground/65">{fact.label}</dt>
                    <dd className="mt-0.5 break-words font-sans text-[15px] text-foreground">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </div>

        {canBrowse ? (
          <nav
            aria-label="Browse books"
            className={`relative flex items-center justify-between border-t border-border px-4 py-3 transition-opacity duration-200 md:px-6 ${leaving ? "opacity-0" : "animate-fade"}`}
          >
            <button type="button" onClick={() => step(-1)} aria-label="Previous book" className={navButton}>
              <span aria-hidden="true">←</span> Previous
            </button>
            <p aria-live="polite" className="font-sans text-sm tabular-nums text-foreground/70">
              {index + 1} of {books.length}
            </p>
            <button type="button" onClick={() => step(1)} aria-label="Next book" className={navButton}>
              Next <span aria-hidden="true">→</span>
            </button>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
