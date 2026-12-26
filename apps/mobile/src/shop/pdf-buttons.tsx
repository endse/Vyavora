import type { BillPaper } from '@vyavora/contracts';
import { Printer, Share2 } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { themed } from '../theme';
import { printPdf, sharePdf } from './bill-pdf';
import { keepPaper, savedPaper } from './prefs';
import { Btn, Choices, Notice, styles as ui } from './ui';
import { errorText, useShop } from './use-shop';

/** Shares or prints a PDF the server draws. `fetch` brings it to the phone. */
export function PdfButtons({ what, fetch }: { what: string; fetch: (baseUrl: string, paper: BillPaper) => Promise<string> }): ReactElement {
  const { apiBaseUrl } = useShop();
  const [paper, setPaper] = useState<BillPaper>(savedPaper);
  const [busy, setBusy] = useState<'share' | 'print' | null>(null);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [paper]);

  const send = async (how: 'share' | 'print') => {
    setBusy(how);
    setError('');
    try {
      const uri = await fetch(apiBaseUrl, paper);
      await (how === 'share' ? sharePdf(uri, `Share the ${what}`) : printPdf(uri));
    } catch (e) {
      setError(`This did not work. ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.file}>
      <View style={styles.row}>
        <Btn label={busy === 'share' ? 'Opening…' : 'Share'} icon={Share2} look="primary" big disabled={busy !== null} style={ui.fill} onPress={() => void send('share')} />
        <Btn label={busy === 'print' ? 'Opening…' : 'Print'} icon={Printer} big disabled={busy !== null} style={ui.fill} onPress={() => void send('print')} />
      </View>
      <View style={styles.row}>
        <Text style={ui.muted}>Paper</Text>
        <Choices
          label="Paper size"
          value={paper}
          options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }]}
          onChange={(next) => {
            setPaper(next);
            keepPaper(next);
          }}
        />
      </View>
      {error !== '' && <Notice look="problem">{error}</Notice>}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    file: { gap: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  }),
);
