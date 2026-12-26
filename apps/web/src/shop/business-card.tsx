import { CARD_WORDS, shopCardFile, shopCardMissing, shopCardShows, type ShopCard } from '@vyavora/contracts';
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ShareBtn, download } from './send-file';
import { Btn, LinkBtn, Loading, Notice, Page } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** One picture with the shop's name, phone, address and UPI QR. The person sends it. */
export function BusinessCardPage() {
  const { data, error, reload } = useLoad<{ card: ShopCard }>('/commerce/business-card');
  return (
    <Page title="Business card" back={{ href: '/settings', label: 'Settings' }}>
      {data ? <CardPicture card={data.card} /> : <Loading error={error} onRetry={reload} />}
    </Page>
  );
}

function CardPicture({ card }: { card: ShopCard }) {
  const { file } = useShop();
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState('');
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);

  // Fetched ahead: browsers only allow sharing straight after a click.
  useEffect(() => {
    let current = true;
    let url = '';
    setPicture(null);
    setFailed('');
    file('/commerce/business-card.png')
      .then((blob) => {
        if (!current) return;
        const made = new File([blob], shopCardFile(card.name), { type: 'image/png' });
        url = URL.createObjectURL(made);
        setPicture({ file: made, url });
      })
      .catch((e: unknown) => current && setFailed(errorText(e)));
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, card, round]);

  const missing = shopCardMissing(card);
  return (
    <div className="grid max-w-[560px] gap-4">
      <p className="m-0 text-[15px] text-muted">{CARD_WORDS.about}</p>
      {missing.length > 0 && (
        <Notice look="careful" className="flex flex-wrap items-center justify-between gap-3">
          <span>{missing.join(' ')}</span>
          <LinkBtn href="/settings">Add in Settings</LinkBtn>
        </Notice>
      )}
      {picture ? (
        <img src={picture.url} alt={`Business card with the ${shopCardShows(card).join(', ')}`} className="w-full max-w-[400px] rounded-2xl border border-line" />
      ) : (
        <Loading error={failed} onRetry={() => setRound((n) => n + 1)} />
      )}
      <div className="flex flex-wrap gap-2.5">
        <ShareBtn file={picture?.file ?? null} what="picture" primary onProblem={setProblem} />
        <Btn big disabled={!picture} onClick={() => download(picture!.file)}><Download size={20} /> Download picture</Btn>
      </div>
      {problem && <Notice look="problem">{problem}</Notice>}
      {card.qr === 'ON' && <p className="m-0 text-[15px] text-muted">{CARD_WORDS.any}</p>}
      <p className="m-0 text-[15px] text-muted">{CARD_WORDS.old}</p>
    </div>
  );
}
