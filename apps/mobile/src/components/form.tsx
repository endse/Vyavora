import { useContext, type ReactElement, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { InViewContext } from '../shop/motion';
import { WindowContext } from '../shop/spots';
import { palette, themed } from '../theme';

/** A full screen with a title and a way back. The phone's back button works too. */
export function Screen({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }): ReactElement {
  // A notification can open another page while this shows, and that page must not stay beneath it.
  return (
    <Modal visible={useContext(InViewContext)} statusBarTranslucent animationType="slide" onRequestClose={onBack}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.back} onPress={onBack}>
            <ArrowLeft size={22} color={palette.text} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        </View>
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView style={styles.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <WindowContext.Provider value>{children}</WindowContext.Provider>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function Field({ label, hint, error, style, ...input }: TextInputProps & { label: string; hint?: string; error?: string | false | undefined }): ReactElement {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={palette.faint}
        style={[styles.input, input.multiline && styles.multiline, Boolean(error) && styles.wrong, style]}
        {...input}
      />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function SwitchRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void }): ReactElement {
  return (
    <View style={styles.switchRow}>
      <View style={styles.fill}>
        <Text style={styles.switchLabel}>{label}</Text>
        {hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: palette.surface3, true: palette.lime }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

export function SubmitButton({ label, busyLabel = 'Saving…', busy, disabled, onPress }: { label: string; busyLabel?: string; busy: boolean; disabled?: boolean; onPress: () => void }): ReactElement {
  const off = busy || disabled === true;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      style={[styles.submit, off && styles.off]}
      onPress={onPress}
    >
      <Text style={styles.submitText}>{busy ? busyLabel : label}</Text>
    </Pressable>
  );
}

export function FormError({ children }: { children: string | null }): ReactElement | null {
  return children ? <Text accessibilityRole="alert" style={styles.error}>{children}</Text> : null;
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg, paddingTop: StatusBar.currentHeight ?? 0 },
  fill: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1, borderColor: palette.lineSoft },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { color: palette.text, fontSize: 19, fontWeight: '700', flexShrink: 1 },
  body: { padding: 16, gap: 16, paddingBottom: 40 },
  field: { gap: 6 },
  label: { color: palette.text, fontSize: 15, fontWeight: '500' },
  input: { minHeight: 52, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line, borderRadius: 12, color: palette.text, paddingHorizontal: 14, paddingVertical: 10, fontSize: 17 },
  wrong: { borderColor: palette.red },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  hint: { color: palette.muted, fontSize: 14, lineHeight: 20 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  switchLabel: { color: palette.text, fontSize: 16, marginBottom: 2 },
  submit: { minHeight: 56, backgroundColor: palette.limeFill, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.6 },
  submitText: { color: palette.limeInk, fontSize: 18, fontWeight: '700' },
  error: { color: palette.red, fontSize: 15, lineHeight: 21 },
}));
