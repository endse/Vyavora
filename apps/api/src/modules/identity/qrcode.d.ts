declare module 'qrcode' {
  interface Options {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    /** White edge, in squares. */
    margin?: number;
    width?: number;
  }
  export function toDataURL(text: string, options?: Options): Promise<string>;
  /** The squares themselves: `data` holds them row by row. */
  export function create(text: string, options?: Pick<Options, 'errorCorrectionLevel'>): { modules: { size: number; data: Uint8Array } };
  export function toBuffer(text: string, options?: Options): Promise<Buffer>;
}
