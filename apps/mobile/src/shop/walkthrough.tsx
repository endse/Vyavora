import { HELP_WORDS, boxAround, cardTop, moveWalk, stepDone, walkOf, wordsFor, type Box, type Walk } from '@vyavora/contracts';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { MiniScreen } from './help';
import { isStill } from './motion';
import { marksOf, measure, type Area } from './spots';
import { Btn, IconBtn, styles as ui } from './ui';
import { useWalk } from './use-shop';

/** The dimming is one very wide border around the lit control, so the hole in it has round corners. */
const DIM = 2000;
const ROUND = 16;

/** The part of a box that shows inside its scrolling area. */
function inside(box: Box, area: Box | null): Box | null {
  if (!area) return box;
  const top = Math.max(box.top, area.top);
  const height = Math.min(box.top + box.height, area.top + area.height) - top;
  return height > 0 ? { ...box, top, height } : null;
}

/** A little larger than the control, but never past the edge of the screen. */
function frame(box: Box, view: { width: number; height: number }): Box {
  const left = Math.max(3, box.left - 5);
  const top = Math.max(3, box.top - 5);
  return { left, top, width: Math.min(view.width - 3, box.left + box.width + 5) - left, height: Math.min(view.height - 3, box.top + box.height + 5) - top };
}

/** Scrolls so the control is in view with room for the card. */
function bring(box: Box, area: Box, { scroll, at }: Area): void {
  const room = Math.max(12, (area.height - box.height) / 3);
  scroll.current?.scrollTo({ y: Math.max(0, at.current + box.top - area.top - room), animated: !isStill() });
}

interface Seen {
  box: Box | null;
  /** The control has not been on the screen for a while, so the drawn picture is shown. */
  missing: boolean;
  width: number;
  height: number;
}

/**
 * Lights up the real control of each step. The dimming is only to look at: everything can still be tapped.
 * With the keyboard up it is one line above the keyboard, because there is no room for more.
 */
export function Walkthrough({ walk, typing, onMove }: { walk: Walk; typing: boolean; onMove: (next: Walk | null) => void }): ReactElement {
  const { steps } = walkOf(walk.id)!;
  const step = steps[walk.at]!;
  const last = walk.at === steps.length - 1;
  const root = useRef<View>(null);
  const [seen, setSeen] = useState<Seen | null>(null);
  const [card, setCard] = useState(0);
  const move = useRef(onMove);
  move.current = onMove;
  const isTyping = useRef(typing);
  isTyping.current = typing;

  useEffect(() => {
    let over = false;
    let before: string | null = null;
    let scrolled = false;
    let missingSince = Date.now();
    const look = async () => {
      const found = marksOf(step.spot);
      const boxes = await Promise.all(found.map((m) => measure(m.view.current)));
      const shown = found.flatMap((mark, i) => (boxes[i] && boxes[i].width > 0 && boxes[i].height > 0 ? [{ mark, box: boxes[i] }] : []));
      const first = shown[0];
      const area = first?.mark.area ? await measure(first.mark.area.view.current) : null;
      const whole = await measure(root.current);
      if (over) return;
      if (first) {
        const now = shown.map((s) => s.mark.done.current).join('');
        before ??= now;
        if (!last && stepDone(before, now)) {
          over = true;
          return move.current(moveWalk(walk, 1));
        }
        before = now;
      }
      // The keyboard changes every size, so nothing is placed until it is gone.
      if (isTyping.current || !whole || !(whole.height > 0)) {
        missingSince = Date.now();
        return;
      }
      const all = boxAround(shown.map((s) => s.box));
      if (all && area && first?.mark.area && !scrolled) bring(all, area, first.mark.area);
      if (all) scrolled = true;
      const part = all && inside(all, area);
      const box = part && { ...part, left: part.left - whole.left, top: part.top - whole.top };
      if (box) missingSince = Date.now();
      const next: Seen = { box, missing: !box && Date.now() - missingSince > 700, width: whole.width, height: whole.height };
      setSeen((s) => (JSON.stringify(s) === JSON.stringify(next) ? s : next));
    };
    void look();
    const timer = setInterval(() => void look(), 200);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [walk, step.spot, last]);

  const next = () => onMove(moveWalk(walk, 1));
  const forward = last ? HELP_WORDS.done : HELP_WORDS.next;
  const say = wordsFor(step.say, 'phone');
  if (typing) {
    return (
      <View style={styles.bar}>
        <Text numberOfLines={2} style={[styles.barText, ui.fill]}>{say}</Text>
        <Btn label={forward} look="quiet" onPress={next} />
        <IconBtn icon={X} label={HELP_WORDS.stop} onPress={() => onMove(null)} />
      </View>
    );
  }
  const box = seen?.box && frame(seen.box, seen);
  const ready = seen !== null && card > 0;
  return (
    <View ref={root} collapsable={false} pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.clip]}>
      {box && (
        <>
          <View pointerEvents="none" style={[styles.dim, { left: box.left - DIM, top: box.top - DIM, width: box.width + 2 * DIM, height: box.height + 2 * DIM }]} />
          <View pointerEvents="none" style={[styles.light, box]} />
        </>
      )}
      <View onLayout={(e) => setCard(Math.round(e.nativeEvent.layout.height))} style={[styles.card, { top: cardTop(box ?? null, card, seen?.height ?? 0), opacity: ready ? 1 : 0 }]}>
        <View style={styles.head}>
          <View accessible accessibilityLiveRegion="polite" style={[ui.fill, styles.words]}>
            <Text style={styles.step}>{HELP_WORDS.step(walk.at + 1, steps.length)}</Text>
            <Text style={styles.say}>{say}</Text>
            {step.more && <Text style={ui.muted}>{wordsFor(step.more, 'phone')}</Text>}
          </View>
          <IconBtn icon={X} label={HELP_WORDS.stop} onPress={() => onMove(null)} />
        </View>
        {seen?.missing && <MiniScreen picture={step.picture} />}
        <View style={styles.buttons}>
          {walk.at > 0 && <Btn label={HELP_WORDS.back} look="quiet" onPress={() => onMove(moveWalk(walk, -1))} />}
          <Btn label={forward} look="primary" onPress={next} />
        </View>
      </View>
    </View>
  );
}

/** Offers the tour once on this phone. Either answer removes it; the tour stays in Help. */
export function TourOffer(): ReactElement | null {
  const { offered, start, answer } = useWalk();
  if (!offered) return null;
  return (
    <View style={[ui.card, styles.offer]}>
      <Text style={styles.say}>{HELP_WORDS.offer}</Text>
      <View style={styles.buttons}>
        <Btn label={HELP_WORDS.notNow} look="quiet" onPress={answer} />
        <Btn label={HELP_WORDS.showMe} look="primary" onPress={() => start('tour')} />
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    clip: { overflow: 'hidden' },
    dim: { position: 'absolute', borderWidth: DIM, borderColor: 'rgba(0, 0, 0, 0.5)', borderRadius: DIM + ROUND },
    light: { position: 'absolute', borderWidth: 3, borderColor: palette.lime, borderRadius: ROUND },
    card: { position: 'absolute', left: 12, right: 12, maxWidth: 460, padding: 14, gap: 12, borderRadius: 18, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, elevation: 8 },
    head: { flexDirection: 'row', alignItems: 'flex-start' },
    words: { gap: 4 },
    step: { color: palette.lime, fontSize: 14, fontWeight: '600' },
    say: { color: palette.text, fontSize: 17, lineHeight: 24, fontWeight: '600' },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
    offer: { borderColor: palette.lime },
    bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, backgroundColor: palette.surface2, borderTopWidth: 1, borderColor: palette.lime },
    barText: { color: palette.text, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  }),
);
