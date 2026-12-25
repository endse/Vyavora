import { useEffect, useState, type ReactElement } from 'react';
import { Text } from 'react-native';
import { getShopDetailsMobile, saveShopDetailsMobile, type MobileSession, type ShopDetails } from '../api/mobile-store';
import { palette } from '../theme';
import { Field, FormError, Screen, SubmitButton, SwitchRow } from './form';

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The shop's own details, printed on its bills. Same job as "Shop details" in the web settings. */
export function ShopDetailsScreen({
  apiBaseUrl,
  session,
  onBack,
  onSaved,
}: {
  apiBaseUrl: string;
  session: MobileSession;
  onBack: () => void;
  onSaved: (details: ShopDetails) => void;
}): ReactElement {
  const [details, setDetails] = useState<ShopDetails | null>(null);
  const [savedGstin, setSavedGstin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Loads once: a renewed sign-in must not replace what is being typed.
  useEffect(() => {
    getShopDetailsMobile(apiBaseUrl, session)
      .then((loaded) => {
        setDetails(loaded);
        setSavedGstin(loaded.gstin);
      })
      .catch((e: unknown) => setError(`Could not load the shop details. ${e instanceof Error ? e.message : String(e)}`));
  }, [apiBaseUrl, session.businessId]);

  const save = async () => {
    if (!details) return;
    const gstin = details.gstin?.trim() ?? '';
    if (!details.displayName.trim() || !details.legalName.trim()) return setError('Enter the shop name and the legal name.');
    if (gstin && !GSTIN.test(gstin)) return setError('The GSTIN should have 15 characters, like 27ABCDE1234F1Z5.');
    if (!gstin && savedGstin) return setError('The GSTIN can be changed but not removed.');
    setError(null);
    setSaving(true);
    try {
      onSaved(
        await saveShopDetailsMobile(apiBaseUrl, session, {
          displayName: details.displayName.trim(),
          legalName: details.legalName.trim(),
          address: details.address?.trim() || null,
          phone: details.phone?.trim() || null,
          ...(gstin ? { gstin } : {}),
          billTrialCopy: details.billTrialCopy,
        }),
      );
    } catch (e) {
      setError(`The details were not saved. ${e instanceof Error ? e.message : String(e)}`);
      setSaving(false);
    }
  };

  const change = (patch: Partial<ShopDetails>) => setDetails((current) => (current ? { ...current, ...patch } : current));

  return (
    <Screen title="Shop details" onBack={onBack}>
      {details ? (
        <>
          <Text style={{ color: palette.muted, fontSize: 13 }}>Printed on every bill.</Text>
          <Field label="Shop name" value={details.displayName} maxLength={200} onChangeText={(displayName) => change({ displayName })} />
          <Field label="Legal name (as registered for GST)" value={details.legalName} maxLength={200} onChangeText={(legalName) => change({ legalName })} />
          <Field label="Address" value={details.address ?? ''} maxLength={500} multiline onChangeText={(address) => change({ address })} />
          <Field label="Phone" value={details.phone ?? ''} maxLength={40} keyboardType="phone-pad" onChangeText={(phone) => change({ phone })} />
          <Field
            label="GSTIN"
            value={details.gstin ?? ''}
            maxLength={15}
            autoCapitalize="characters"
            autoCorrect={false}
            onChangeText={(gstin) => change({ gstin: gstin.toUpperCase() })}
          />
          <SwitchRow
            label="Print “Trial copy” on bills"
            hint="Keep this on while the shop still gives customers bills from its current system."
            value={details.billTrialCopy}
            onChange={(billTrialCopy) => change({ billTrialCopy })}
          />
          <FormError>{error}</FormError>
          <SubmitButton label="Save shop details" busy={saving} onPress={() => void save()} />
        </>
      ) : error ? (
        <FormError>{error}</FormError>
      ) : (
        <Text style={{ color: palette.muted }}>Loading…</Text>
      )}
    </Screen>
  );
}
