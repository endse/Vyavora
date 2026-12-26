import { readFile } from 'node:fs/promises';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { invalid } from './commerce-errors';

/** A photo unpacks to four bytes a dot, so a small file could otherwise fill the memory. */
const MAX_DOTS = 25_000_000;

let ready: Promise<unknown> | undefined;
/** Loaded from this machine: left alone, the package would fetch it from the internet. */
async function prepare() {
  const file = await readFile(require.resolve('zxing-wasm/reader/zxing_reader.wasm'));
  const wasmBinary = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
}

/** How large a PNG or JPEG says it is. Null for anything else. */
export function photoSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) at += 1;
    // The frame headers. C4, C8 and CC share the range but are something else.
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    } else at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

/** What every QR in a photo says. */
export async function readQrs(photo: Buffer): Promise<string[]> {
  const size = photoSize(photo);
  if (!size) throw invalid('Choose a photo: JPG or PNG');
  if (size.width * size.height > MAX_DOTS) throw invalid('This photo is too large. Take a smaller one, or crop it to the QR');
  ready ??= prepare().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  await ready;
  const found = await readBarcodes(new Uint8Array(photo), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 5 });
  return found.filter((f) => f.isValid).map((f) => f.text);
}
