import { usePathname, useRouter } from 'next/navigation';
import { HELP_WORDS, boxAround, cardTop, moveWalk, stepDone, walkOf, wordsFor, type Box, type GuideId, type Walk } from '@vyavora/contracts';
import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MiniScreen } from './help';
import { helpPlaceOf } from './help-places';
import { PAGES } from './sections';
import { still } from './touches';
import { Btn } from './ui';

const KEY = 'vyavora_tour';
const wasAnswered = () => {
  try {
    return window.localStorage.getItem(KEY) === 'answered';
  } catch {
    return false;
  }
};

interface Walks {
  start: (id: GuideId) => void;
  /** Ends it, for a save that stays on its page. */
  stop: () => void;
  /** Whether Today still offers the tour. */
  offered: boolean;
  answer: () => void;
}
const WalkContext = createContext<Walks>({ start: () => {}, stop: () => {}, offered: false, answer: () => {} });
export const useWalk = () => useContext(WalkContext);

/** Runs a walkthrough over the pages inside it. Leaving its page ends it. */
export function WalkProvider({ children }: { children: ReactNode }) {
  const place = helpPlaceOf(usePathname());
  const router = useRouter();
  const [walk, setWalk] = useState<Walk | null>(null);
  const [offered, setOffered] = useState(() => !wasAnswered());
  const here = walk !== null && walkOf(walk.id)?.place === place;
  useEffect(() => {
    if (walk && !here) setWalk(null);
  }, [walk, here]);

  const stop = useCallback(() => setWalk(null), []);
  const answer = useCallback(() => {
    setOffered(false);
    try {
      window.localStorage.setItem(KEY, 'answered');
    } catch {
      // Private browsing: it lasts as long as the page.
    }
  }, []);
  const go = useRef(router.push);
  go.current = router.push;
  const start = useCallback((id: GuideId) => {
    const to = walkOf(id);
    if (!to) return;
    if (id === 'tour') answer();
    setWalk({ id, at: 0 });
    // Already on its page: what is typed there stays.
    if (helpPlaceOf(window.location.pathname) !== to.place) go.current(to.place === 'today' ? '/' : PAGES[to.place]);
  }, [answer]);
  const walks = useMemo(() => ({ start, stop, offered, answer }), [start, stop, offered, answer]);
  return (
    <WalkContext.Provider value={walks}>
      {children}
      {here && <Walkthrough walk={walk} onMove={setWalk} />}
    </WalkContext.Provider>
  );
}

interface Seen {
  box: Box | null;
  /** The control has not been on the page for a while, so the drawn picture is shown. */
  missing: boolean;
  width: number;
  height: number;
  card: number;
}

/** The real controls of a step. One inside an open window belongs to that window's own job. */
const controls = (spot: string) => [...document.querySelectorAll<HTMLElement>(`[data-guide="${spot}"]`)].filter((e) => !e.closest('[role="dialog"]'));

/** Lights up the real control of each step. The dimming is only to look at: everything can still be pressed. */
function Walkthrough({ walk, onMove }: { walk: Walk; onMove: (next: Walk | null) => void }) {
  const { steps } = walkOf(walk.id)!;
  const step = steps[walk.at]!;
  const last = walk.at === steps.length - 1;
  const card = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<Seen>({ box: null, missing: false, width: window.innerWidth, height: window.innerHeight, card: 0 });
  const move = useRef(onMove);
  move.current = onMove;

  useLayoutEffect(() => {
    let before: string | null = null;
    let scrolled = false;
    const began = Date.now();
    const look = () => {
      const found = controls(step.spot);
      const box = boxAround(found.map((e) => e.getBoundingClientRect()));
      if (found.length > 0) {
        const now = found.map((e) => e.dataset.done ?? '').join('');
        before ??= now;
        if (!last && stepDone(before, now)) return move.current(moveWalk(walk, 1));
        before = now;
      }
      // A phone's keyboard makes the part that can be seen smaller.
      const height = Math.round(window.visualViewport?.height ?? window.innerHeight);
      if (box && !scrolled) {
        scrolled = true;
        const first = found.find((e) => e.getBoundingClientRect().height > 0);
        first?.scrollIntoView?.({ block: box.height > height / 2 ? 'start' : 'center', behavior: still() ? 'auto' : 'smooth' });
      }
      const next: Seen = { box, missing: !box && Date.now() - began > 600, width: document.documentElement.clientWidth || window.innerWidth, height, card: card.current?.offsetHeight ?? 0 };
      setSeen((s) => (JSON.stringify(s) === JSON.stringify(next) ? s : next));
    };
    look();
    const timer = window.setInterval(look, 120);
    window.addEventListener('scroll', look, true);
    window.addEventListener('resize', look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('scroll', look, true);
      window.removeEventListener('resize', look);
    };
  }, [walk, step.spot, last]);

  // The card grows when the picture comes in; it must not hang off the page until the next look.
  useLayoutEffect(() => {
    const tall = card.current?.offsetHeight ?? 0;
    if (tall !== seen.card) setSeen((s) => ({ ...s, card: tall }));
  }, [seen, step]);

  useEffect(() => {
    // Before the page hears it, while an open window or menu can still be seen: Escape closes that first.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"], [aria-expanded="true"]')) move.current(null);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const { box, missing, height } = seen;
  const width = Math.min(360, seen.width - 24);
  const left = box ? Math.max(12, Math.min(box.left, seen.width - width - 12)) : (seen.width - width) / 2;
  const roomy = height > 460;
  return (
    <>
      {box && (
        <div
          aria-hidden
          data-testid="walk-light"
          className="pointer-events-none fixed z-50 rounded-2xl border-[3px] border-lime"
          style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12, boxShadow: '0 0 0 200vmax rgba(0, 0, 0, 0.5)' }}
        />
      )}
      <section ref={card} aria-label={HELP_WORDS.showMe} className="fixed z-[51] rounded-2xl border border-line bg-surface p-4 text-ink shadow-[var(--shadow)]" style={{ left, width, top: cardTop(box, seen.card, height) }}>
        <div className="flex items-start gap-2">
          <div aria-live="polite" className="min-w-0 flex-1">
            <p className="m-0 mb-1 text-[14px] font-semibold text-lime">{HELP_WORDS.step(walk.at + 1, steps.length)}</p>
            <p className="m-0 text-[17px] font-semibold leading-snug">{wordsFor(step.say, 'web')}</p>
            {step.more && roomy && <p className="m-0 mt-1.5 text-[15px] leading-relaxed text-muted">{wordsFor(step.more, 'web')}</p>}
          </div>
          <button type="button" aria-label={HELP_WORDS.stop} title={HELP_WORDS.stop} onClick={() => onMove(null)} className="focus-ring -mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface2 hover:text-ink">
            <X size={20} />
          </button>
        </div>
        {missing && roomy && <div className="mt-3"><MiniScreen picture={step.picture} /></div>}
        <div className="mt-3 flex justify-end gap-2.5">
          {walk.at > 0 && <Btn look="quiet" onClick={() => onMove(moveWalk(walk, -1))}>{HELP_WORDS.back}</Btn>}
          <Btn look="primary" onClick={() => onMove(moveWalk(walk, 1))}>{last ? HELP_WORDS.done : HELP_WORDS.next}</Btn>
        </div>
      </section>
    </>
  );
}

/** Offers the tour once on this device. Either answer removes it; the tour stays in Help. */
export function TourOffer() {
  const { offered, start, answer } = useWalk();
  if (!offered) return null;
  return (
    <section aria-label={HELP_WORDS.offer} className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-lime/40 bg-lime/8 px-5 py-3.5">
      <p className="m-0 text-[17px] font-semibold">{HELP_WORDS.offer}</p>
      <div className="flex gap-2.5">
        <Btn look="quiet" onClick={answer}>{HELP_WORDS.notNow}</Btn>
        <Btn look="primary" onClick={() => start('tour')}>{HELP_WORDS.showMe}</Btn>
      </div>
    </section>
  );
}
