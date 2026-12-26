import path from 'node:path';
import { renderAsync } from '@resvg/resvg-js';
import { showPhone, upiShopText, type ShopCard, type ShopUpiDto } from '@vyavora/contracts';
import * as fontkit from 'fontkit';
import * as QRCode from 'qrcode';
import { FONT_DIR } from './pdf-layout';

const WIDTH = 1080;
const EDGE = 90;
const INK = '#14231b';
const SOFT = '#4d5c53';
const GREEN = '#14603a';
const QR = 620;
/** The white border a QR needs, in its own squares. */
const QUIET = 4;
type Weight = 'regular' | 'bold';
const open = (file: string) => fontkit.openSync(path.join(FONT_DIR, file)) as fontkit.Font;
const FONTS: Record<Weight, fontkit.Font> = { regular: open('Mukta-Regular.ttf'), bold: open('Mukta-Bold.ttf') };

const widthOf = (text: string, weight: Weight, size: number) => (FONTS[weight].layout(text).advanceWidth * size) / FONTS[weight].unitsPerEm;

const inFont = (letter: string) => FONTS.bold.hasGlyphForCodePoint(letter.codePointAt(0)!);
/** Without what can be left out, such as small pictures. */
const clean = (text: string) =>
  [...text.replace(/[\uFE00-\uFE0F]/g, '').replace(/\t/g, ' ')].filter((c) => c === '\n' || inFont(c) || /[\p{L}\p{M}\p{N}]/u.test(c)).join('');
/** Whether the card's letters, English and Hindi, can say this. */
export function canWrite(text: string): boolean {
  const words = clean(text).replace(/\s/g, '');
  return words !== '' && [...words].every(inFont);
}

const letters = (text: string) => [...new Intl.Segmenter().segment(text)].map((s) => s.segment);

/** Lines that fit. A word longer than a line is cut, and nothing is left out. */
export function wrap(text: string, weight: Weight, size: number, width: number): string[] {
  const fits = (line: string) => widthOf(line, weight, size) <= width;
  const lines: string[] = [];
  for (const part of text.split(/\r?\n/)) {
    let line = '';
    for (const word of part.split(/\s+/).filter(Boolean)) {
      if (fits(line ? `${line} ${word}` : word)) {
        line = line ? `${line} ${word}` : word;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const letter of letters(word)) {
        if (line && !fits(line + letter)) {
          lines.push(line);
          line = '';
        }
        line += letter;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** One line as shapes, around the middle. The drawing program places Hindi letters wrongly by itself. */
function drawLine(text: string, weight: Weight, size: number, y: number, colour: string): string {
  const font = FONTS[weight];
  const { glyphs, positions, advanceWidth } = font.layout(text);
  const scale = size / font.unitsPerEm;
  let x = 0;
  const shapes = glyphs.map((glyph, i) => {
    const at = positions[i]!;
    const shape = glyph.path.translate(x + at.xOffset, at.yOffset).toSVG();
    x += at.xAdvance;
    return shape;
  });
  return `<path transform="translate(${WIDTH / 2 - (advanceWidth * scale) / 2} ${y}) scale(${scale} ${-scale})" fill="${colour}" d="${shapes.join('')}"/>`;
}

function drawQr(text: string, x: number, y: number): string {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
  let squares = '';
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (data[row * size + col]) squares += `M${col} ${row}h1v1h-1z`;
  const scale = QR / (size + QUIET * 2);
  return `<path transform="translate(${x + QUIET * scale} ${y + QUIET * scale}) scale(${scale})" fill="#000" shape-rendering="crispEdges" d="${squares}"/>`;
}

/** The card as a drawing. It grows with what is on it. */
export function cardSvg(card: Pick<ShopCard, 'name' | 'phone' | 'address'>, upi: ShopUpiDto | null): string {
  const room = WIDTH - EDGE * 2;
  const parts: string[] = [];
  let y = 0;
  const write = (text: string, weight: Weight, size: number, colour: string, lineHeight = 1.25) => {
    for (const line of wrap(clean(text), weight, size, room)) {
      y += size * lineHeight;
      parts.push(drawLine(line, weight, size, y, colour));
    }
  };

  const nameSize = [92, 78, 66].find((size) => wrap(clean(card.name), 'bold', size, room).length <= 2) ?? 54;
  y = 50;
  write(card.name, 'bold', nameSize, '#ffffff', 1.15);
  const band = y + 60;
  y = band + 20;
  if (card.phone) write(showPhone(card.phone), 'bold', 60, INK);
  if (card.address) {
    y += 8;
    write(card.address, 'regular', 38, SOFT);
  }
  if (upi) {
    y += 40;
    parts.push(drawQr(upiShopText(upi), (WIDTH - QR) / 2, y));
    y += QR - 10;
    write('Scan to pay with any UPI app', 'bold', 40, INK);
    // Who the payer's app will name, so they can compare.
    write(upi.name, 'regular', 34, SOFT);
    write(upi.upiId, 'regular', 34, SOFT);
  }
  const height = Math.ceil(y + 70);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}"><rect width="${WIDTH}" height="${height}" fill="#fff"/><rect width="${WIDTH}" height="${band}" fill="${GREEN}"/>${parts.join('')}</svg>`;
}

export async function cardPicture(card: Pick<ShopCard, 'name' | 'phone' | 'address'>, upi: ShopUpiDto | null): Promise<Buffer> {
  const drawn = await renderAsync(cardSvg(card, upi), { font: { loadSystemFonts: false } });
  return drawn.asPng();
}
