import { Download, Printer, Share2 } from 'lucide-react';
import type { BillPaper } from '@vyavora/contracts';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { Btn, Notice } from './ui';
import { errorText, useShop } from './use-shop';

const PAPER_KEY = 'vyavora_bill_paper';
const savedPaper = (): BillPaper => {
  try {
    return window.localStorage.getItem(PAPER_KEY) === 'A5' ? 'A5' : 'A4';
  } catch {
    return 'A4';
  }
};

/** Prints or sends a PDF the server drew. `path` is without the paper size, which is chosen here. */
export function PdfFile({ path, name, what }: { path: string; name: string; what: string }) {
  const { file } = useShop();
  const [paper, setPaper] = useState<BillPaper>(savedPaper);
  const [pdf, setPdf] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);

  // Fetched ahead: browsers only allow sharing straight after a click.
  useEffect(() => {
    let current = true;
    setPdf(null);
    setError('');
    file(`${path}${path.includes('?') ? '&' : '?'}paper=${paper}`)
      .then((blob) => current && setPdf(new File([blob], `${name.replace(/[\\/:*?"<>|]/g, '-')}.pdf`, { type: 'application/pdf' })))
      .catch((e: unknown) => current && setError(`The ${what} PDF could not be made. ${errorText(e)}`));
    return () => {
      current = false;
    };
  }, [file, path, name, what, paper, round]);

  const choose = (next: BillPaper) => {
    setPaper(next);
    try {
      window.localStorage.setItem(PAPER_KEY, next);
    } catch {
      // Asked again next time.
    }
  };
  const print = () => {
    const url = URL.createObjectURL(pdf!);
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => {
      try {
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
      } catch {
        window.open(url, '_blank');
      }
    };
    frame.src = url;
    document.querySelectorAll('iframe[data-bill]').forEach((old) => old.remove());
    frame.dataset.bill = '';
    document.body.append(frame);
  };
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(pdf!);
    link.download = pdf!.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  const share = () => {
    navigator.share({ files: [pdf!], title: pdf!.name }).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError('Sharing did not work here. Download the PDF and send that instead.');
    });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Btn look="primary" big disabled={!pdf} onClick={print}><Printer size={20} /> Print</Btn>
        {pdf && navigator.canShare?.({ files: [pdf] }) && <Btn big onClick={share}><Share2 size={20} /> Share</Btn>}
        <Btn big disabled={!pdf} onClick={download}><Download size={20} /> Download PDF</Btn>
        <div role="group" aria-label="Paper size" className="flex rounded-xl border border-line p-1">
          {(['A4', 'A5'] as const).map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={paper === size}
              onClick={() => choose(size)}
              className={cn('focus-ring h-11 rounded-lg px-4 text-[15px] font-semibold', paper === size ? 'bg-lime/15 text-lime' : 'text-muted')}
            >
              {size}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <Notice look="problem" className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          {!pdf && <Btn onClick={() => setRound((n) => n + 1)}>Try again</Btn>}
        </Notice>
      )}
    </div>
  );
}
