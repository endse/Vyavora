import { CARD_WORDS, shopCardMissing, shopCardShows, type ShopCard } from '@vyavora/contracts';
import { Share2 } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text } from 'react-native';
import { palette, themed } from '../theme';
import { fetchCard, shareCard } from './bill-pdf';
import { Btn, Loading, Notice, Page, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

/** One picture with the shop's name, phone, address and UPI QR. The person sends it. */
export function BusinessCardScreen(): ReactElement {
  const { back } = useShop();
  const { data, error, reload } = useLoad<{ card: ShopCard }>('/commerce/business-card');
  return (
    <Page title="Business card" onBack={back}>
      {data ? <CardPicture card={data.card} /> : <Loading error={error} onRetry={reload} />}
    </Page>
  );
}

function CardPicture({ card }: { card: ShopCard }): ReactElement {
  const { apiBaseUrl } = useShop();
  const [uri, setUri] = useState('');
  const [shape, setShape] = useState(0.8);
  const [failed, setFailed] = useState('');
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);

  useEffect(() => {
    let current = true;
    setUri('');
    setFailed('');
    fetchCard(apiBaseUrl, card.name)
      .then((made) => current && setUri(made))
      .catch((e: unknown) => current && setFailed(errorText(e)));
    return () => {
      current = false;
    };
  }, [apiBaseUrl, card, round]);

  const share = () => {
    setProblem('');
    shareCard(uri).catch((e: unknown) => setProblem(`Sharing did not work. ${errorText(e)}`));
  };
  const missing = shopCardMissing(card);
  return (
    <>
      <Text style={ui.muted}>{CARD_WORDS.about}</Text>
      {missing.length > 0 && <Notice look="careful">{`${missing.join(' ')} You can add this in Settings.`}</Notice>}
      {uri ? (
        <Image
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Business card with the ${shopCardShows(card).join(', ')}`}
          source={{ uri }}
          resizeMode="contain"
          style={[styles.picture, { aspectRatio: shape }]}
          onLoad={({ nativeEvent: { source } }) => source.height > 0 && setShape(source.width / source.height)}
        />
      ) : (
        <Loading error={failed} onRetry={() => setRound((n) => n + 1)} />
      )}
      <Btn label="Share" icon={Share2} look="primary" big disabled={!uri} onPress={share} />
      {problem !== '' && <Notice look="problem">{problem}</Notice>}
      {card.qr === 'ON' && <Text style={ui.muted}>{CARD_WORDS.any}</Text>}
      <Text style={ui.muted}>{CARD_WORDS.old}</Text>
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    picture: { width: '100%', borderRadius: 16, borderWidth: 1, borderColor: palette.line, backgroundColor: '#fff' },
  }),
);
