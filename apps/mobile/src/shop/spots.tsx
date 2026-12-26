import type { Box } from '@vyavora/contracts';
import { createContext, useContext, useEffect, useMemo, useRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';

/** The part of a screen that scrolls, so a walkthrough can bring a control into view. */
export interface Area {
  view: RefObject<View | null>;
  scroll: RefObject<ScrollView | null>;
  /** How far it is scrolled. */
  at: { current: number };
}
interface Mark {
  view: RefObject<View | null>;
  /** What was chosen in it, empty while nothing is. */
  done: { current: string };
  area: Area | null;
}
const marks = new Map<string, Set<Mark>>();
/** Every control with this name, also on screens behind the one in view. Those measure as nothing. */
export const marksOf = (name: string): Mark[] => [...(marks.get(name) ?? [])];

const AreaContext = createContext<Area | null>(null);
/** Set inside a window that opens over the screen: its controls belong to its own job. */
export const WindowContext = createContext(false);

/** Names a control for the walkthroughs. A new `done` moves the walkthrough on. */
export function Spot({ name, done, style, children }: { name: string; done?: string | null | undefined; style?: StyleProp<ViewStyle>; children: ReactNode }): ReactElement {
  const view = useRef<View>(null);
  const said = useRef('');
  said.current = done ?? '';
  const area = useContext(AreaContext);
  const inWindow = useContext(WindowContext);
  useEffect(() => {
    if (inWindow) return;
    const mark: Mark = { view, done: said, area };
    const all = marks.get(name) ?? new Set<Mark>();
    marks.set(name, all.add(mark));
    return () => void all.delete(mark);
  }, [name, area, inWindow]);
  // Android would leave out a view that only holds others, and then it cannot be measured.
  return <View ref={view} collapsable={false} style={style}>{children}</View>;
}

/** The scrolling part of a screen. */
export function Scroller({ scrollRef, children, ...props }: Omit<ScrollViewProps, 'style' | 'onScroll'> & { scrollRef?: RefObject<ScrollView | null> }): ReactElement {
  const view = useRef<View>(null);
  const own = useRef<ScrollView>(null);
  const scroll = scrollRef ?? own;
  const at = useRef(0);
  const area = useMemo<Area>(() => ({ view, scroll, at }), [scroll]);
  return (
    <View ref={view} collapsable={false} style={styles.area}>
      <ScrollView ref={scroll} style={styles.fill} scrollEventThrottle={32} onScroll={(e) => { at.current = e.nativeEvent.contentOffset.y; }} {...props}>
        <AreaContext.Provider value={area}>{children}</AreaContext.Provider>
      </ScrollView>
    </View>
  );
}

/** Where a view is in the window. Null when it is not there. */
export const measure = (view: View | null): Promise<Box | null> =>
  new Promise((done) => (view ? view.measureInWindow((left, top, width, height) => done({ left, top, width, height })) : done(null)));

const styles = StyleSheet.create({
  // Never without height, not even while the keyboard opens: Android would take the cursor out of the box being typed in.
  area: { flex: 1, minHeight: 1 },
  fill: { flex: 1 },
});
