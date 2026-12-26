import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft, ChevronRight, CircleHelp, ImageIcon, Play, Search } from 'lucide-react';
import { GUIDES, GUIDES_FOR, GUIDE_GROUPS, HELP_WORDS, guideOf, guideText, searchByWords, wordsFor, type Guide, type GuideId, type Picture, type PictureBlock, type Words } from '@vyavora/contracts';
import { useState } from 'react';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import { helpPlaceOf } from './help-places';
import { Btn, Card, Nothing, Page, SearchBox, spot } from './ui';
import { useWalk } from './walkthrough';

const say = (words: Words) => wordsFor(words, 'web');

/** A small drawn screen. The words beside it say the same, so screen readers skip it. */
export function MiniScreen({ picture }: { picture: Picture }) {
  return (
    <div aria-hidden className="w-full max-w-[280px] shrink-0 select-none overflow-hidden rounded-2xl border border-line bg-canvas text-[13px] text-ink">
      <div className="flex items-center gap-1.5 border-b border-linesoft bg-surface px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-bold">{say(picture.title)}</span>
        <span className="h-1.5 w-1.5 rounded-full bg-line" />
        <span className="h-1.5 w-1.5 rounded-full bg-line" />
      </div>
      <div className="grid gap-3 p-3">
        {picture.blocks.map((block, i) => (
          <div key={i} className={cn('rounded-lg', block.kind === 'button' && 'w-fit', block.lit ? 'outline-2 outline-offset-3 outline-lime' : 'opacity-55')}><Block block={block} /></div>
        ))}
      </div>
    </div>
  );
}

function Block({ block }: { block: PictureBlock }) {
  switch (block.kind) {
    case 'search':
      return <div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-2.5"><Search size={14} className="shrink-0 text-faint" /><span className="truncate">{say(block.text)}</span></div>;
    case 'button':
      return <div className={cn('flex min-h-9 w-fit min-w-9 items-center justify-center rounded-lg px-2.5 py-1 font-semibold', block.lit ? 'bg-limefill text-limeink' : 'border border-line bg-surface')}>{say(block.text)}</div>;
    case 'field':
      return (
        <div>
          <div className="mb-1 text-muted">{say(block.text)}</div>
          <div className="flex h-8 items-center rounded-lg border border-line bg-surface px-2.5">{block.value && say(block.value)}</div>
        </div>
      );
    case 'row':
    case 'total':
      return (
        <div className={cn('flex min-h-9 items-center justify-between gap-2 rounded-lg border border-linesoft bg-surface px-2.5 py-1.5', block.kind === 'total' && 'font-bold')}>
          <span className="min-w-0">{say(block.text)}</span>
          {block.value && <span className={cn('shrink-0', block.kind === 'row' && 'text-muted')}>{say(block.value)}</span>}
        </div>
      );
    case 'choices':
    case 'tabs':
      return (
        <div className={cn('flex flex-wrap gap-1.5', block.kind === 'tabs' && 'justify-between rounded-lg bg-surface p-1')}>
          {block.options.map((option, i) => (
            <span key={option} className={cn('rounded-lg px-2 py-1', block.kind === 'choices' && 'border', i === block.on ? 'border-lime bg-lime/12 font-semibold text-lime' : 'border-line')}>{option}</span>
          ))}
        </div>
      );
    case 'photo':
      return <div className="flex h-14 items-center justify-center rounded-lg border border-dashed border-line bg-surface2"><ImageIcon size={20} className="text-faint" /></div>;
  }
}

/** The steps of one guide, each with its picture. A major job can also be shown on its real page. */
export function GuideSteps({ guide, onShow }: { guide: Guide & { id: GuideId }; onShow?: () => void }) {
  const { start } = useWalk();
  return (
    <>
    {guide.walk && <Btn look="primary" big className="mb-4 w-full sm:w-fit" onClick={() => { onShow?.(); start(guide.id); }}><Play size={19} /> {HELP_WORDS.showMe}</Btn>}
    <ol aria-label={guide.title} className="m-0 grid list-none gap-4 p-0">
      {guide.steps.map((step, i) => (
        <li key={i} className="flex flex-col gap-4 rounded-2xl border border-linesoft bg-surface p-4 sm:flex-row sm:p-5">
          <div className="min-w-0 flex-1">
            <p className="m-0 mb-2 text-[14px] font-semibold text-lime">{HELP_WORDS.step(i + 1, guide.steps.length)}</p>
            <p className="m-0 text-[17px] font-semibold leading-snug">{say(step.say)}</p>
            {step.more && <p className="m-0 mt-2 text-[15px] leading-relaxed text-muted">{say(step.more)}</p>}
          </div>
          <MiniScreen picture={step.picture} />
        </li>
      ))}
    </ol>
    </>
  );
}

const rowClass = 'focus-ring flex min-h-13 w-full items-center gap-3 px-5 py-2.5 text-left text-[16px] font-medium text-ink hover:bg-surface2';
const listClass = 'm-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0';
const Arrow = () => <ChevronRight size={18} className="shrink-0 text-faint" />;

/** Every guide in its group, or one guide. */
export function HelpPage({ id }: { id?: string | undefined }) {
  const [query, setQuery] = useState('');
  if (id) {
    const guide = guideOf(id);
    return (
      <Page title={guide?.title ?? HELP_WORDS.title} back={{ href: '/help', label: HELP_WORDS.all }}>
        {guide ? <div className="max-w-[760px]"><GuideSteps guide={guide} /></div> : <Nothing art="search">{HELP_WORDS.missing}</Nothing>}
      </Page>
    );
  }
  const found = searchByWords(GUIDES, query, guideText, GUIDES.length);
  const groups = query.trim() ? [{ label: '', guides: found }] : GUIDE_GROUPS.map((label) => ({ label, guides: GUIDES.filter((g) => g.group === label) }));
  return (
    <Page title={HELP_WORDS.title}>
      <div className="grid max-w-[760px] gap-5">
        <SearchBox label={HELP_WORDS.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        {found.length === 0 && <Nothing art="search">{HELP_WORDS.none}</Nothing>}
        {groups.filter((g) => g.guides.length > 0).map(({ label, guides }) => (
          <section key={label}>
            {label && <h2 className="m-0 mb-2.5 text-[17px] font-semibold">{label}</h2>}
            <ul className={listClass}>
              {guides.map((g) => (
                <li key={g.id}><Link href={`/help/${g.id}`} className={rowClass}><span className="min-w-0 flex-1">{g.title}</span><Arrow /></Link></li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}

/** The ? of a screen. Its help opens over the screen, so nothing typed there is lost. */
export function HelpButton() {
  const place = helpPlaceOf(usePathname());
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<GuideId | null>(null);
  if (!place) return null;
  const ids: readonly GuideId[] = GUIDES_FOR[place];
  const shown = chosen ?? (ids.length === 1 ? ids[0]! : null);
  const guide = shown ? guideOf(shown) : undefined;
  return (
    <>
      <button type="button" aria-label={HELP_WORDS.button} title={HELP_WORDS.button} {...spot('help')} onClick={() => { setChosen(null); setOpen(true); }} className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface2 hover:text-ink">
        <CircleHelp size={22} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={guide?.title ?? HELP_WORDS.forThis} width="max-w-2xl">
        <div className="grid gap-4 p-4 sm:p-5">
          {guide && ids.length > 1 && (
            <button type="button" onClick={() => setChosen(null)} className="focus-ring inline-flex w-fit items-center gap-1.5 rounded-lg py-1 text-[15px] font-medium text-muted hover:text-ink">
              <ArrowLeft size={17} /> {HELP_WORDS.forThis}
            </button>
          )}
          {guide ? (
            <div><GuideSteps key={guide.id} guide={guide} onShow={() => setOpen(false)} /></div>
          ) : (
            <ul className={listClass}>
              {ids.map((id) => (
                <li key={id}><button type="button" onClick={() => setChosen(id)} className={rowClass}><span className="min-w-0 flex-1">{guideOf(id)!.title}</span><Arrow /></button></li>
              ))}
            </ul>
          )}
          <Link href="/help" onClick={() => setOpen(false)} className="focus-ring w-fit rounded-lg py-1 text-[15px] font-semibold text-lime">{HELP_WORDS.all}</Link>
        </div>
      </Modal>
    </>
  );
}

/** The way to all help, on the Settings page. */
export const HelpCard = () => (
  <Card title={HELP_WORDS.title}>
    <p className="m-0 mb-3 text-[15px] text-muted">{HELP_WORDS.about}</p>
    <Link href="/help" className="focus-ring inline-flex h-11 items-center gap-2 rounded-xl border border-line px-4 text-[15px] font-semibold text-ink hover:bg-surface2"><CircleHelp size={18} /> {HELP_WORDS.open}</Link>
  </Card>
);
