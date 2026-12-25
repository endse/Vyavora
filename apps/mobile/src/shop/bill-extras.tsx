import { RotateCcw } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Field } from '../components/form';
import { Btn, Card, Notice } from './ui';
import { errorText, useShop } from './use-shop';

/** What can be done to a saved bill besides sharing it: take items back, and keep a note. */
export function BillExtras({ id, note, canReturn }: { id: string; note: string | null; canReturn: boolean }): ReactElement {
  const { api, go, toast } = useShop();
  const [saved, setSaved] = useState(note ?? '');
  const [text, setText] = useState(saved);
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      await api(`/commerce/sales/${id}/notes`, { method: 'PATCH', body: { description: text.trim() } });
      setSaved(text.trim());
      toast('Note saved');
    } catch (e) {
      setError(`The note was not saved. ${errorText(e)}`);
    }
  };
  return (
    <>
      {canReturn && <Btn label="Take back items" icon={RotateCcw} onPress={() => go({ name: 'sale-return', id })} />}
      <Card>
        <Field label="Note for yourself" hint="Not printed on the bill" multiline maxLength={500} value={text} onChangeText={setText} />
        {error !== '' && <Notice look="problem">{error}</Notice>}
        {text.trim() !== saved && <Btn label="Save note" onPress={() => void save()} />}
      </Card>
    </>
  );
}
