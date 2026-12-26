import { formatPaiseToInr, HELP_WORDS, type DrawingName } from '@vyavora/contracts';
import { ArrowLeft, CircleHelp, Search, X, type LucideIcon } from 'lucide-react-native';
import { useContext, useRef, type ReactElement, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent, type PressableProps, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { palette, themed } from '../theme';
import { Scroller, Spot } from './spots';
import { Drawing } from './touches';
import { HelpContext, SectionContext, ShopContext } from './use-shop';

export const money = formatPaiseToInr;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-25" → "25 Dec 2026" */
export const showDate = (iso: string): string => {
  const [year, month, day] = iso.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
};

type ButtonLook = 'primary' | 'secondary' | 'quiet' | 'danger';

export function Btn({ label, icon: Icon, look = 'secondary', big, style, disabled, ...props }: Omit<PressableProps, 'style' | 'children'> & { label: string; icon?: LucideIcon; look?: ButtonLook; big?: boolean; style?: StyleProp<ViewStyle> }): ReactElement {
  const ink = look === 'primary' ? palette.limeInk : look === 'danger' ? palette.red : look === 'quiet' ? palette.lime : palette.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      android_ripple={{ color: palette.limeSoft }}
      style={[styles.btn, big && styles.btnBig, look === 'primary' && styles.btnPrimary, look === 'quiet' && styles.btnQuiet, look === 'danger' && styles.btnDanger, disabled && styles.off, style]}
      {...props}
    >
      {Icon && <Icon size={big ? 22 : 19} color={look === 'secondary' ? palette.lime : ink} />}
      <Text style={[styles.btnText, big && styles.btnTextBig, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function IconBtn({ icon: Icon, label, onPress, color = palette.muted, boxed }: { icon: LucideIcon; label: string; onPress: () => void; color?: string; boxed?: boolean }): ReactElement {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress} style={[styles.iconBtn, boxed && styles.boxed]}>
      <Icon size={21} color={color} />
    </Pressable>
  );
}

/** The bar at the top of a screen. A section's own screens have no way back: they show the shop and the section's lists. */
export function Header({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }): ReactElement {
  const section = useContext(SectionContext);
  const shop = useContext(ShopContext);
  if (section) {
    return (
      <View>
        <View style={[styles.header, styles.headerPlain, styles.headerSection]}>
          <ShopBadge />
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.headerTitle, styles.headerBig]}>{title}</Text>
          <Spot name="search"><IconBtn icon={Search} label="Search" color={palette.text} onPress={() => shop?.go({ name: 'search' })} /></Spot>
          {children}
          {section.lists.length === 0 && <HelpBtn />}
        </View>
        {/* The title row of a list is already full on a small phone. */}
        {section.lists.length > 0 && <View style={styles.listsRow}><SectionLists /><HelpBtn /></View>}
      </View>
    );
  }
  return (
    <View style={[styles.header, !onBack && styles.headerPlain]}>
      {onBack && <IconBtn icon={ArrowLeft} label="Back" color={palette.text} onPress={onBack} />}
      <Text accessibilityRole="header" numberOfLines={1} style={[styles.headerTitle, !onBack && styles.headerBig]}>{title}</Text>
      {children}
      <HelpBtn />
    </View>
  );
}

/** The ? of a screen. */
function HelpBtn(): ReactElement | null {
  const place = useContext(HelpContext);
  const shop = useContext(ShopContext);
  if (!place || !shop) return null;
  return <Spot name="help"><IconBtn icon={CircleHelp} label={HELP_WORDS.button} onPress={() => shop.go({ name: 'help', place })} /></Spot>;
}

/** The shop's first letter. Opens settings, other shops and signing out. */
function ShopBadge(): ReactElement | null {
  const shop = useContext(ShopContext);
  if (!shop) return null;
  const name = shop.session.businessName.trim();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}: settings and shops`} testID="shop-badge" hitSlop={6} onPress={() => shop.go({ name: 'settings' })} style={styles.badge}>
      <Text style={styles.badgeText}>{(Array.from(name)[0] ?? 'V').toUpperCase()}</Text>
    </Pressable>
  );
}

function SectionLists(): ReactElement {
  const section = useContext(SectionContext);
  const shop = useContext(ShopContext);
  const row = useRef<ScrollView>(null);
  // The row is narrower than the screen, because the ? stands beside it.
  const width = useRef(0);
  const openEnd = useRef(0);
  // Brings the open list into view when it is past the edge.
  const showOpen = () => {
    const past = openEnd.current + 16 - width.current;
    if (width.current > 0 && past > 0) row.current?.scrollTo({ x: past, animated: false });
  };
  const onRow = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    width.current = layout.width;
    showOpen();
  };
  const onOpen = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    openEnd.current = layout.x + layout.width;
    showOpen();
  };
  return (
    <ScrollView ref={row} horizontal onLayout={onRow} fadingEdgeLength={28} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.lists} contentContainerStyle={styles.listsBody}>
      {section?.lists.map(({ id, label }) => {
        const on = id === section.open;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            testID={`list-${id}`}
            onLayout={on ? onOpen : undefined}
            onPress={() => shop?.goList(id)}
            style={[styles.listTab, on && styles.listTabOn]}
          >
            <Text style={[styles.listTabText, on && styles.listTabTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A screen that scrolls, with an optional part that stays at the bottom. */
export function Page({ title, onBack, actions, footer, children }: { title: string; onBack?: () => void; actions?: ReactNode; footer?: ReactNode; children: ReactNode }): ReactElement {
  return (
    <View style={styles.page}>
      <Header title={title} {...(onBack ? { onBack } : {})}>{actions}</Header>
      <Scroller contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">{children}</Scroller>
      {footer}
    </View>
  );
}

export function Card({ title, children, style }: { title?: string; children: ReactNode; style?: StyleProp<ViewStyle> }): ReactElement {
  return (
    <View style={[styles.card, style]}>
      {title && <Text style={styles.cardTitle}>{title}</Text>}
      {children}
    </View>
  );
}

export function Notice({ look, children }: { look: 'good' | 'careful' | 'problem'; children: ReactNode }): ReactElement {
  const color = { good: palette.green, careful: palette.amber, problem: palette.red }[look];
  return (
    <View accessibilityRole={look === 'problem' ? 'alert' : 'text'} style={[styles.notice, { borderColor: color }]}>
      {typeof children === 'string' ? <Text style={[styles.noticeText, { color }]}>{children}</Text> : children}
    </View>
  );
}

export function SearchBox({ label, value, onChange, inputRef, ...input }: Omit<TextInputProps, 'onChange' | 'value' | 'style'> & { label: string; value: string; onChange: (text: string) => void; inputRef?: Ref<TextInput> }): ReactElement {
  return (
    <View style={styles.search}>
      <Search size={20} color={palette.muted} />
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={palette.muted}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={styles.searchInput}
        {...input}
      />
      {value !== '' && <IconBtn icon={X} label="Clear search" onPress={() => onChange('')} />}
    </View>
  );
}

/** One choice out of a few, all in view. */
export function Choices<T extends string>({ label, options, value, even, onChange }: { /** Same width, three to a row. */ even?: boolean; label: string; options: ReadonlyArray<{ value: T; label: string }>; /** Null while nothing is chosen. */ value: T | null; onChange: (value: T) => void }): ReactElement {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => onChange(o.value)} style={[styles.choice, even && styles.choiceEven, on && styles.choiceOn]}>
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Loading({ error, onRetry }: { error: string; onRetry: () => void }): ReactElement {
  if (!error) return <ActivityIndicator accessibilityLabel="Loading" color={palette.lime} style={styles.loading} />;
  return (
    <View style={styles.loading}>
      <Notice look="problem">{error}</Notice>
      <Btn label="Try again" onPress={onRetry} style={styles.retry} />
    </View>
  );
}

export const Nothing = ({ art, children }: { art?: DrawingName | undefined; children: string }): ReactElement => (
  <View style={[styles.nothing, art && styles.nothingArt]}>
    {art && <Drawing name={art} />}
    <Text style={styles.nothingText}>{children}</Text>
  </View>
);

/** A line in a list: something on the left, a figure on the right. */
export function Row({ title, sub, warn, right, rightSub, rightWarn, onPress, label, end: End, expanded }: { title: string; sub?: string | undefined; warn?: string | undefined; right?: string; rightSub?: string | undefined; rightWarn?: boolean; onPress?: () => void; label?: string; /** An arrow at the end of the line. */ end?: LucideIcon; /** Set when a tap opens something beneath the line. */ expanded?: boolean }): ReactElement {
  return (
    <Pressable accessibilityRole="button" {...(expanded === undefined ? {} : { accessibilityState: { expanded } })} {...(label ? { accessibilityLabel: label } : {})} disabled={!onPress} android_ripple={{ color: palette.surface2 }} onPress={onPress} style={styles.row}>
      <View style={styles.fill}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
        {warn ? <Text style={[styles.rowSub, { color: palette.amber }]}>{warn}</Text> : null}
      </View>
      {(right || rightSub) && (
        <View style={styles.rowRight}>
          {right ? <Text style={styles.rowTitle}>{right}</Text> : null}
          {rightSub ? <Text style={[styles.rowSub, rightWarn && { color: palette.amber }]}>{rightSub}</Text> : null}
        </View>
      )}
      {End && <End size={18} color={palette.faint} />}
    </Pressable>
  );
}

export const styles = themed(() =>
  StyleSheet.create({
    fill: { flex: 1 },
    page: { flex: 1, backgroundColor: palette.bg },
    body: { padding: 16, paddingBottom: 32, gap: 14 },
    header: { flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingHorizontal: 6, gap: 4, backgroundColor: palette.surface, borderBottomWidth: 1, borderColor: palette.lineSoft },
    headerPlain: { paddingLeft: 16, backgroundColor: palette.bg, borderBottomWidth: 0 },
    headerTitle: { flex: 1, color: palette.text, fontSize: 19, fontWeight: '700' },
    headerBig: { fontSize: 24 },
    headerSection: { gap: 4 },
    badge: { marginRight: 8, width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.limeFill },
    badgeText: { color: palette.limeInk, fontSize: 18, fontWeight: '800' },
    listsRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 6, paddingBottom: 10 },
    lists: { flex: 1 },
    listsBody: { paddingHorizontal: 16, gap: 6 },
    listTab: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 24, backgroundColor: palette.surface2 },
    listTabOn: { backgroundColor: palette.text },
    listTabText: { color: palette.muted, fontSize: 15, fontWeight: '600' },
    listTabTextOn: { color: palette.bg },
    iconBtn: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
    boxed: { height: 50, borderWidth: 1, borderColor: palette.line, borderRadius: 12, backgroundColor: palette.surface },
    btn: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface },
    btnBig: { minHeight: 56, borderRadius: 14 },
    btnPrimary: { backgroundColor: palette.limeFill, borderColor: palette.limeFill },
    btnQuiet: { backgroundColor: 'transparent', borderColor: 'transparent' },
    btnDanger: { borderColor: palette.redBorder },
    btnText: { fontSize: 16, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
    btnTextBig: { fontSize: 18, fontWeight: '700' },
    off: { opacity: 0.5 },
    card: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, padding: 16, gap: 12 },
    cardTitle: { color: palette.text, fontSize: 17, fontWeight: '600' },
    notice: { borderWidth: 1, borderRadius: 12, padding: 13, gap: 10, backgroundColor: palette.surface },
    noticeText: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
    search: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingLeft: 14, gap: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line, borderRadius: 14 },
    searchInput: { flex: 1, color: palette.text, fontSize: 17, paddingVertical: 10 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    choice: { minHeight: 46, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, borderRadius: 12, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface },
    choiceEven: { flexGrow: 1, flexBasis: '30%', minHeight: 50 },
    choiceOn: { borderColor: palette.lime, backgroundColor: palette.limeSoft },
    choiceText: { color: palette.text, fontSize: 16, fontWeight: '600' },
    choiceTextOn: { color: palette.lime },
    loading: { paddingVertical: 24, gap: 12 },
    retry: { alignSelf: 'flex-start' },
    nothing: { alignItems: 'center', gap: 12, paddingVertical: 36, paddingHorizontal: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: palette.line, borderRadius: 16 },
    nothingArt: { paddingVertical: 26 },
    nothingText: { color: palette.muted, fontSize: 16, lineHeight: 23, textAlign: 'center' },
    list: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.lineSoft, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 11, backgroundColor: palette.surface },
    rowTitle: { color: palette.text, fontSize: 16, fontWeight: '600' },
    rowSub: { color: palette.muted, fontSize: 14, lineHeight: 20 },
    rowRight: { alignItems: 'flex-end', maxWidth: '48%' },
    line: { height: 1, backgroundColor: palette.lineSoft },
    muted: { color: palette.muted, fontSize: 15, lineHeight: 21 },
    figure: { color: palette.text, fontSize: 30, fontWeight: '700' },
    heading: { color: palette.text, fontSize: 18, fontWeight: '600' },
    group: { gap: 8 },
    label: { color: palette.text, fontSize: 15, fontWeight: '500' },
    pair: { flexDirection: 'row', gap: 10 },
    start: { alignSelf: 'flex-start' },
    sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    sumText: { color: palette.text, fontSize: 15, flexShrink: 1, textAlign: 'right' },
    warnText: { color: palette.amber, fontSize: 15, lineHeight: 21, fontWeight: '500' },
    gstRow: { paddingHorizontal: 16, paddingVertical: 11, gap: 2 },
  }),
);
