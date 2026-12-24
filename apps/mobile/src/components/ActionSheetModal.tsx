import { useState, type ReactElement } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { palette } from '../theme';

export type QuickSheetKind = 'sale' | 'stock' | 'expense' | 'customer' | null;

export interface ActionSheetModalProps {
  kind: QuickSheetKind;
  busy: boolean;
  onClose: () => void;
  onSubmitSale: (qty: number, unitPricePaise: number) => Promise<void>;
  onSubmitStock: (qty: number, unitCostPaise: number) => Promise<void>;
  onSubmitExpense: (description: string, amountPaise: number) => Promise<void>;
  onSubmitCustomer: (displayName: string, phone: string) => Promise<void>;
}

export function ActionSheetModal({
  kind,
  busy,
  onClose,
  onSubmitSale,
  onSubmitStock,
  onSubmitExpense,
  onSubmitCustomer,
}: ActionSheetModalProps): ReactElement {
  const [field1, setField1] = useState('2');
  const [field2, setField2] = useState('200');
  const [text1, setText1] = useState('Store Tea & Snacks');
  const [text2, setText2] = useState('+919876500112');
  const [error, setError] = useState<string | null>(null);

  const title =
    kind === 'sale'
      ? 'New POS Sale'
      : kind === 'stock'
        ? 'Stock In (GRN)'
        : kind === 'expense'
          ? 'Record Expense'
          : 'Add Customer';

  const handleConfirm = async () => {
    setError(null);
    try {
      if (kind === 'sale') {
        const qty = Math.max(1, Math.round(Number(field1) || 1));
        const pricePaise = Math.max(100, Math.round((Number(field2) || 200) * 100));
        await onSubmitSale(qty, pricePaise);
      } else if (kind === 'stock') {
        const qty = Math.max(1, Math.round(Number(field1) || 5));
        const costPaise = Math.max(100, Math.round((Number(field2) || 120) * 100));
        await onSubmitStock(qty, costPaise);
      } else if (kind === 'expense') {
        const amountPaise = Math.max(100, Math.round((Number(field2) || 100) * 100));
        await onSubmitExpense(text1.trim() || 'Store Expense', amountPaise);
      } else if (kind === 'customer') {
        await onSubmitCustomer(text1.trim() || 'Walk-in Customer', text2.trim());
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal visible={kind !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          {(kind === 'sale' || kind === 'stock') && (
            <>
              <Text style={styles.label}>Quantity (PCS)</Text>
              <TextInput
                style={styles.input}
                value={field1}
                onChangeText={setField1}
                keyboardType="numeric"
                placeholderTextColor={palette.faint}
              />
              <Text style={styles.label}>
                {kind === 'sale' ? 'Unit Selling Price (₹)' : 'Unit Cost (₹)'}
              </Text>
              <TextInput
                style={styles.input}
                value={field2}
                onChangeText={setField2}
                keyboardType="numeric"
                placeholderTextColor={palette.faint}
              />
            </>
          )}

          {kind === 'expense' && (
            <>
              <Text style={styles.label}>Description</Text>
              <TextInput
                style={styles.input}
                value={text1}
                onChangeText={setText1}
                placeholderTextColor={palette.faint}
              />
              <Text style={styles.label}>Amount (₹)</Text>
              <TextInput
                style={styles.input}
                value={field2}
                onChangeText={setField2}
                keyboardType="numeric"
                placeholderTextColor={palette.faint}
              />
            </>
          )}

          {kind === 'customer' && (
            <>
              <Text style={styles.label}>Customer Name</Text>
              <TextInput
                style={styles.input}
                value={text1}
                onChangeText={setText1}
                placeholderTextColor={palette.faint}
              />
              <Text style={styles.label}>Phone</Text>
              <TextInput
                style={styles.input}
                value={text2}
                onChangeText={setText2}
                placeholderTextColor={palette.faint}
              />
            </>
          )}

          {error && <Text style={styles.error}>{error}</Text>}

          <Pressable
            style={[styles.submitBtn, busy && styles.disabled]}
            disabled={busy}
            onPress={() => {
              void handleConfirm();
            }}
          >
            <Text style={styles.submitText}>{busy ? 'Posting to PostgreSQL...' : 'Confirm & Post'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: palette.bgSubtle,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.line,
    padding: 20,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: { color: palette.text, fontSize: 18, fontWeight: '700' },
  closeBtn: {
    backgroundColor: palette.surface2,
    borderColor: palette.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  closeText: { color: palette.text, fontSize: 12, fontWeight: '600' },
  label: { color: palette.muted, fontSize: 12, marginTop: 2 },
  input: {
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.line,
    borderRadius: 10,
    color: palette.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  error: { color: palette.red, fontSize: 12, marginTop: 4 },
  submitBtn: {
    marginTop: 8,
    backgroundColor: palette.lime,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  disabled: { opacity: 0.6 },
  submitText: { color: palette.limeInk, fontSize: 14, fontWeight: '700' },
});
