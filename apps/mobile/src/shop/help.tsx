import { GUIDES, GUIDES_FOR, GUIDE_GROUPS, HELP_WORDS, guideOf, guideText, searchByWords, wordsFor, type Guide, type GuideId, type HelpPlace, type Picture, type PictureBlock, type Words } from '@vyavora/contracts';
import { ChevronRight, Image, Play, Search } from 'lucide-react-native';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import { Btn, Nothing, Page, SearchBox, styles as ui } from './ui';
import { useShop, useWalk } from './use-shop';

const say = (words: Words) => wordsFor(words, 'phone');

/** A small drawn screen. The words beside it say the same, so screen readers skip it. */
export function MiniScreen({ picture }: { picture: Picture }): ReactElement {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.screen}>
      <View style={styles.bar}><Text numberOfLines={1} style={styles.barText}>{say(picture.title)}</Text></View>
      <View style={styles.blocks}>
        {picture.blocks.map((block, i) => (
          <View key={i} style={[styles.block, block.kind === 'button' && ui.start, block.lit ? styles.lit : styles.dim]}><Block block={block} /></View>
        ))}
      </View>
    </View>
  );
}

function Block({ block }: { block: PictureBlock }): ReactElement {
  switch (block.kind) {
    case 'search':
      return <View style={[styles.box, styles.line]}><Search size={14} color={palette.muted} /><Text numberOfLines={1} style={[styles.text, ui.fill]}>{say(block.text)}</Text></View>;
    case 'button':
      return <View style={[styles.button, block.lit && styles.buttonLit]}><Text style={[styles.strong, block.lit && styles.buttonText]}>{say(block.text)}</Text></View>;
    case 'field':
      return (
        <View style={styles.field}>
          <Text style={styles.label}>{say(block.text)}</Text>
          <View style={styles.box}><Text style={styles.text}>{block.value ? say(block.value) : ' '}</Text></View>
        </View>
      );
    case 'row':
    case 'total': {
      const strong = block.kind === 'total';
      return (
        <View style={[styles.box, styles.line]}>
          <Text style={[strong ? styles.strong : styles.text, ui.fill]}>{say(block.text)}</Text>
          {block.value && <Text style={strong ? styles.strong : styles.label}>{say(block.value)}</Text>}
        </View>
      );
    }
    case 'choices':
    case 'tabs':
      return (
        <View style={styles.options}>
          {block.options.map((option, i) => (
            <View key={option} style={[styles.option, i === block.on && styles.optionOn]}><Text style={[styles.text, i === block.on && styles.optionText]}>{option}</Text></View>
          ))}
        </View>
      );
    case 'photo':
      return <View style={[styles.box, styles.photo]}><Image size={22} color={palette.muted} /></View>;
  }
}

/** The steps of one guide. A major job can also be shown on its real screen. */
function GuideSteps({ guide }: { guide: Guide & { id: GuideId } }): ReactElement {
  const { start } = useWalk();
  return (
    <>
      {guide.walk && <Btn label={HELP_WORDS.showMe} icon={Play} look="primary" big onPress={() => start(guide.id)} />}
      {guide.steps.map((step, i) => (
        <View key={i} style={ui.card}>
          <View accessible style={styles.words}>
            <Text style={styles.step}>{HELP_WORDS.step(i + 1, guide.steps.length)}</Text>
            <Text style={styles.say}>{say(step.say)}</Text>
            {step.more && <Text style={ui.muted}>{say(step.more)}</Text>}
          </View>
          <MiniScreen picture={step.picture} />
        </View>
      ))}
    </>
  );
}

function GuideList({ guides }: { guides: ReadonlyArray<Guide & { id: GuideId }> }): ReactElement {
  const { go } = useShop();
  return (
    <View style={ui.list}>
      {guides.map((g, i) => (
        <Pressable key={g.id} accessibilityRole="button" accessibilityLabel={g.title} android_ripple={{ color: palette.surface2 }} style={[styles.link, i > 0 && styles.divided]} onPress={() => go({ name: 'help', guide: g.id })}>
          <Text style={[ui.rowTitle, ui.fill]}>{g.title}</Text>
          <ChevronRight size={20} color={palette.faint} />
        </Pressable>
      ))}
    </View>
  );
}

/** One guide, the guides of one screen, or all of them. The screen it was opened from stays as it was underneath. */
export function HelpScreen({ guide: id, place }: { guide?: GuideId | undefined; place?: HelpPlace | undefined }): ReactElement {
  const { back, go } = useShop();
  const [query, setQuery] = useState('');
  const ids: readonly GuideId[] = place ? GUIDES_FOR[place] : [];
  const guide = guideOf(id ?? (ids.length === 1 ? ids[0] : undefined));
  const all = <Btn label={HELP_WORDS.all} look="quiet" style={ui.start} onPress={() => go({ name: 'help' })} />;
  if (guide) return <Page title={guide.title} onBack={back}><GuideSteps guide={guide} />{all}</Page>;
  if (place) return <Page title={HELP_WORDS.forThis} onBack={back}><GuideList guides={ids.map((g) => guideOf(g)!)} />{all}</Page>;
  const found = searchByWords(GUIDES, query, guideText, GUIDES.length);
  return (
    <Page title={HELP_WORDS.title} onBack={back}>
      <SearchBox label={HELP_WORDS.search} value={query} onChange={setQuery} />
      {found.length === 0 ? (
        <Nothing art="search">{HELP_WORDS.none}</Nothing>
      ) : query.trim() ? (
        <GuideList guides={found} />
      ) : (
        GUIDE_GROUPS.map((group) => (
          <View key={group} style={ui.group}>
            <Text accessibilityRole="header" style={ui.heading}>{group}</Text>
            <GuideList guides={GUIDES.filter((g) => g.group === group)} />
          </View>
        ))
      )}
    </Page>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    words: { gap: 6 },
    step: { color: palette.lime, fontSize: 14, fontWeight: '600' },
    say: { color: palette.text, fontSize: 18, lineHeight: 25, fontWeight: '600' },
    link: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 16, paddingVertical: 10 },
    divided: { borderTopWidth: 1, borderColor: palette.lineSoft },
    screen: { width: '100%', maxWidth: 300, alignSelf: 'center', borderWidth: 1, borderColor: palette.line, borderRadius: 16, overflow: 'hidden', backgroundColor: palette.bg },
    bar: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: palette.surface, borderBottomWidth: 1, borderColor: palette.lineSoft },
    barText: { color: palette.text, fontSize: 14, fontWeight: '700' },
    blocks: { padding: 9, gap: 6 },
    block: { padding: 3, borderWidth: 2, borderColor: 'transparent', borderRadius: 12 },
    lit: { borderColor: palette.lime },
    dim: { opacity: 0.55 },
    box: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: palette.line, borderRadius: 8, backgroundColor: palette.surface },
    line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    photo: { minHeight: 56, alignItems: 'center', borderStyle: 'dashed', backgroundColor: palette.surface2 },
    text: { color: palette.text, fontSize: 13 },
    strong: { color: palette.text, fontSize: 13, fontWeight: '700' },
    label: { color: palette.muted, fontSize: 13 },
    field: { gap: 4 },
    button: { alignSelf: 'flex-start', minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: palette.line, borderRadius: 8, backgroundColor: palette.surface },
    buttonLit: { borderColor: palette.limeFill, backgroundColor: palette.limeFill },
    buttonText: { color: palette.limeInk },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    option: { paddingHorizontal: 9, paddingVertical: 6, borderWidth: 1, borderColor: palette.line, borderRadius: 8, backgroundColor: palette.surface },
    optionOn: { borderColor: palette.lime, backgroundColor: palette.limeSoft },
    optionText: { color: palette.lime, fontWeight: '600' },
  }),
);
