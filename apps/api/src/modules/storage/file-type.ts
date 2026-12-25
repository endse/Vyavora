import type { AttachmentMimeType } from '@vyavora/contracts';

/** Works out the type from the first bytes: a file's name and claimed type can say anything. */
export function sniffFileType(bytes: Buffer): AttachmentMimeType | null {
  const ascii = (from: number, to: number) => bytes.subarray(from, to).toString('latin1');
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  // Some scanners write a few bytes before the PDF header.
  if (ascii(0, 1024).includes('%PDF-')) return 'application/pdf';
  return null;
}

/** Headers hold plain ASCII only, so a Hindi file name goes in the encoded form beside a safe one. */
export function contentDisposition(fileName: string, how: 'inline' | 'attachment'): string {
  const plain = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  // Half of a split emoji cannot be encoded.
  const encoded = encodeURIComponent(fileName.replace(/\p{Surrogate}/gu, '_')).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${how}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
