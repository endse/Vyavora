import { Share2 } from 'lucide-react';
import { Btn } from './ui';

export function download(file: File) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Opens the device's own share window. Not shown where the browser cannot share this file. */
export function ShareBtn({ file, what, primary, onProblem }: { file: File | null; what: string; primary?: boolean; onProblem: (text: string) => void }) {
  if (!file || !navigator.canShare?.({ files: [file] })) return null;
  const share = () => {
    navigator.share({ files: [file], title: file.name }).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) onProblem(`Sharing did not work here. Download the ${what} and send that instead.`);
    });
  };
  return <Btn big look={primary ? 'primary' : 'secondary'} onClick={share}><Share2 size={20} /> Share</Btn>;
}
