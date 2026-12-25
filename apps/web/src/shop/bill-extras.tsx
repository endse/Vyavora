import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Btn, Card, LinkBtn, Notice } from './ui';
import { errorText, useShop } from './use-shop';

/** What can be done to a saved bill besides printing it: take items back, and keep a note. */
export function BillExtras({ id, note, canReturn }: { id: string; note: string | null; canReturn: boolean }) {
  const { api, pushToast } = useShop();
  const [saved, setSaved] = useState(note ?? '');
  const [text, setText] = useState(saved);
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      await api(`/commerce/sales/${id}/notes`, { method: 'PATCH', body: { description: text.trim() } });
      setSaved(text.trim());
      pushToast('Note saved', undefined, 'success');
    } catch (e) {
      setError(`The note was not saved. ${errorText(e)}`);
    }
  };
  return (
    <Card title="Note for yourself">
      <textarea
        aria-label="Note for yourself"
        rows={2}
        maxLength={500}
        value={text}
        placeholder="Not printed on the bill"
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[16px] text-ink outline-none placeholder:text-faint focus:border-lime focus:ring-2 focus:ring-lime/25"
      />
      {error && <Notice look="problem" className="mt-2">{error}</Notice>}
      <div className="mt-3 flex flex-wrap gap-2.5">
        {text.trim() !== saved && <Btn onClick={() => void save()}>Save note</Btn>}
        {canReturn && <LinkBtn href={`/bills/${id}/return`}><RotateCcw size={18} /> Take back items</LinkBtn>}
      </div>
    </Card>
  );
}
