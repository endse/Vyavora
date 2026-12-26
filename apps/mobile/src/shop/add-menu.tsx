import { Camera, IndianRupee, Plus, ReceiptText, ShoppingCart, WalletCards, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, type ReactElement } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { buzz, isStill } from './motion';
import { usePhotographPaper } from './paper-bills';
import { useShop, type Route } from './use-shop';

/** Moves to `to` like a spring, or at once when the phone removes animations. */
const spring = (value: Animated.Value, to: number) => {
  if (isStill()) value.setValue(to);
  else Animated.spring(value, { toValue: to, friction: 6, tension: 130, useNativeDriver: true }).start();
};

/** The + in the middle of the bar. It gives a little when pressed and turns while its menu is open. */
export function AddButton({ open, onPress }: { open: boolean; onPress: () => void }): ReactElement {
  const size = useRef(new Animated.Value(1)).current;
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => spring(turn, open ? 1 : 0), [open, turn]);
  return (
    // The ripple is drawn in place of the button's own colour, so the lime sits behind it.
    <Animated.View style={[styles.add, { transform: [{ scale: size }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add"
        testID="add"
        hitSlop={6}
        style={styles.addPress}
        android_ripple={{ color: palette.lime }}
        onPressIn={() => spring(size, 0.88)}
        onPressOut={() => spring(size, 1)}
        onPress={() => {
          buzz();
          onPress();
        }}
      >
        <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }}>
          <Plus size={30} color={palette.limeInk} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/** What the + button offers: the jobs done many times a day, from any section. */
export function AddMenu({ open, onClose }: { open: boolean; onClose: () => void }): ReactElement {
  const { go, toast } = useShop();
  const paper = usePhotographPaper();
  useEffect(() => {
    if (paper.error) toast(paper.error, true);
  }, [paper.error, toast]);
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!open) return;
    rise.setValue(0);
    spring(rise, 1);
  }, [open, rise]);

  const opens = (route: Route) => () => go(route);
  const jobs: Array<{ label: string; icon: LucideIcon; start: () => void; main?: boolean }> = [
    { label: 'Add expense', icon: WalletCards, start: opens({ name: 'new-expense' }) },
    { label: 'Add purchase', icon: ShoppingCart, start: opens({ name: 'new-purchase', kind: 'BILL' }) },
    { label: 'Receive payment', icon: IndianRupee, start: opens({ name: 'payment', kind: 'customer' }) },
    { label: 'Photograph paper bills', icon: Camera, start: () => void paper.add('camera') },
    { label: 'New bill', icon: ReceiptText, start: opens({ name: 'new-bill' }), main: true },
  ];
  return (
    <Modal visible={open} transparent statusBarTranslucent animationType={isStill() ? 'none' : 'fade'} onRequestClose={onClose}>
      <View style={styles.wrap}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View style={[styles.sheet, { transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [90, 0] }) }] }]}>
          {jobs.map(({ label, icon: Icon, start, main }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              android_ripple={{ color: palette.surface3 }}
              style={[styles.job, main && styles.main]}
              onPress={() => {
                onClose();
                start();
              }}
            >
              <Icon size={24} color={main ? palette.limeInk : palette.lime} />
              <Text style={[styles.text, main && styles.mainText]}>{label}</Text>
            </Pressable>
          ))}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    add: { width: 56, height: 56, borderRadius: 20, overflow: 'hidden', backgroundColor: palette.limeFill },
    addPress: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    wrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.5)' },
    sheet: { margin: 12, marginBottom: 28, padding: 10, gap: 6, borderRadius: 24, backgroundColor: palette.surface },
    job: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingHorizontal: 18, borderRadius: 16, overflow: 'hidden' },
    main: { minHeight: 66, backgroundColor: palette.limeFill },
    text: { flexShrink: 1, color: palette.text, fontSize: 17, fontWeight: '600' },
    mainText: { color: palette.limeInk, fontSize: 19, fontWeight: '700' },
  }),
);
