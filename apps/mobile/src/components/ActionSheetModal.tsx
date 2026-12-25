import { useState, type ReactElement } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { newIdempotencyKey, parsePaise, parseQuantity } from '../lib/input';
import { palette } from '../theme';
import { Field, FormError, SubmitButton } from './form';

export type QuickSheetKind = 'sale' | 'stock' | 'expense' | 'customer' | null;

export interface ActionSheetModalProps {
  kind: QuickSheetKind;
  onClose: () => void;
  onSubmitSale: (quantity: string, unitPricePaise: number, key: string) => Promise<void>;
  onSubmitStock: (quantity: string, unitCostPaise: number, key: string) => Promise<void>;
  onSubmitExpense: (description: string, amountPaise: number, key: string) => Promise<void>;
  onSubmitCustomer: (displayName: string, phone: string) => Promise<void>;
}

const TITLES = { sale: 'New sale', stock: 'Stock in', expense: 'Record expense', customer: 'Add customer' };

export function ActionSheetModal(props: ActionSheetModalProps): ReactElement {
  return (
    <Modal visible={props.kind !== null} transparent animationType="slide" onRequestClose={props.onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>{props.kind && <QuickForm key={props.kind} {...props} kind={props.kind} />}</View>
      </View>
    </Modal>
  );
}

/** Mounted fresh each time the sheet opens, so it starts empty and with its own key. */
function QuickForm({
  kind,
  onClose,
  onSubmitSale,
  onSubmitStock,
  onSubmitExpense,
  onSubmitCustomer,
}: ActionSheetModalProps & { kind: Exclude<QuickSheetKind, null> }): ReactElement {
  const [quantity, setQuantity] = useState('');
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Every retry of this form sends the same key, so the server saves it only once.
  const [key] = useState(newIdempotencyKey);

  const submit = async () => {
    const paise = parsePaise(amount);
    const qty = parseQuantity(quantity);
    if ((kind === 'sale' || kind === 'stock') && !qty) return setError('Enter a quantity greater than zero.');
    if (kind !== 'customer' && !paise) return setError('Enter an amount in rupees, like 96.50.');
    if (kind === 'expense' && !name.trim()) return setError('Enter what the expense was for.');
    if (kind === 'customer' && !name.trim()) return setError("Enter the customer's name.");
    setError(null);
    setBusy(true);
    try {
      if (kind === 'sale') await onSubmitSale(qty!, paise!, key);
      else if (kind === 'stock') await onSubmitStock(qty!, paise!, key);
      else if (kind === 'expense') await onSubmitExpense(name.trim(), paise!, key);
      else await onSubmitCustomer(name.trim(), phone.trim());
      onClose();
    } catch (e) {
      setError(`Not saved. ${e instanceof Error ? e.message : String(e)}`);
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{TITLES[kind]}</Text>
        <Pressable accessibilityRole="button" style={styles.closeBtn} disabled={busy} onPress={onClose}>
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
      {kind === 'expense' && <Field label="What was it for?" value={name} onChangeText={setName} />}
      {kind === 'customer' && (
        <>
          <Field label="Customer name" value={name} onChangeText={setName} />
          <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        </>
      )}
      {(kind === 'sale' || kind === 'stock') && (
        <Field label="Quantity" value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
      )}
      {kind !== 'customer' && (
        <Field
          label={kind === 'sale' ? 'Price per unit (₹)' : kind === 'stock' ? 'Cost per unit (₹)' : 'Amount (₹)'}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
        />
      )}
      <FormError>{error}</FormError>
      <SubmitButton label="Save" busy={busy} onPress={() => void submit()} />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: palette.bgSubtle, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: palette.line, padding: 20, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: palette.text, fontSize: 18, fontWeight: '700' },
  closeBtn: { minHeight: 44, justifyContent: 'center', backgroundColor: palette.surface2, borderColor: palette.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16 },
  closeText: { color: palette.text, fontSize: 13, fontWeight: '600' },
});
