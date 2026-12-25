import { describe, expect, it } from 'vitest';
import { contentDisposition, sniffFileType } from './file-type';

describe('sniffFileType', () => {
  it('knows photos and PDFs by their content', () => {
    expect(sniffFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffFileType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffFileType(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffFileType(Buffer.from('\n\n%PDF-1.4'))).toBe('application/pdf');
  });
  it('refuses anything else', () => {
    for (const text of ['', '<svg onload="x()">', '<html>', 'RIFF\0\0\0\0WAVE', 'MZ']) {
      expect(sniffFileType(Buffer.from(text))).toBeNull();
    }
  });
});

describe('contentDisposition', () => {
  it('keeps a Hindi name and stays a valid header', () => {
    const header = contentDisposition('बिल "12".jpg', 'inline');
    expect(header).toMatch(/^[\x20-\x7e]+$/);
    expect(decodeURIComponent(header.split("UTF-8''")[1]!)).toBe('बिल "12".jpg');
  });
  it('cannot be broken out of', () => {
    expect(contentDisposition('a"\r\nX-Evil: 1', 'attachment')).not.toMatch(/[\r\n]/);
    expect(contentDisposition('cut\ud83d', 'inline')).toContain("UTF-8''cut_");
  });
});
