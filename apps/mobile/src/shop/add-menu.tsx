import { Camera, IndianRupee, ReceiptText, ShoppingCart, WalletCards, type LucideIcon } from 'lucide-react-native';
import { useEffect, type ReactElement } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { usePhotographPaper } from './paper-bills';
import { useShop, type Route } from './use-shop';

/** What the + button offers: the jobs done many times a day, from any section. */
export function AddMenu({ open, onClose }: { open: boolean; onClose: () => void }): ReactElement {
  const { go, toast } = useShop();
  const paper = usePhotographPaper();
  useEffect(() => {
    if (paper.error) toast(paper.error);
  }, [paper.error, toast]);

  const opens = (route: Route) => () => go(route);
  const jobs: Array<{ label: string; icon: LucideIcon; start: () => void; main?: boolean }> = [
    { label: 'Add expense', icon: WalletCards, start: opens({ name: 'new-expense' }) },
    { label: 'Add purchase', icon: ShoppingCart, start: opens({ name: 'new-purchase', kind: 'BILL' }) },
    { label: 'Receive payment', icon: IndianRupee, start: opens({ name: 'payment', kind: 'customer' }) },
    { label: 'Photograph paper bills', icon: Camera, start: () => void paper.add('camera') },
    { label: 'New bill', icon: ReceiptText, start: opens({ name: 'new-bill' }), main: true },
  ];
  return (
    <Modal visible={open} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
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
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.5)' },
    sheet: { margin: 12, marginBottom: 28, padding: 10, gap: 6, borderRadius: 24, backgroundColor: palette.surface },
    job: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingHorizontal: 18, borderRadius: 16, overflow: 'hidden' },
    main: { minHeight: 66, backgroundColor: palette.limeFill },
    text: { flexShrink: 1, color: palette.text, fontSize: 17, fontWeight: '600' },
    mainText: { color: palette.limeInk, fontSize: 19, fontWeight: '700' },
  }),
);
