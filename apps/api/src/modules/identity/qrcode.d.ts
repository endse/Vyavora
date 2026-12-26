declare module 'qrcode' {
  interface Options {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    /** White edge, in squares. */
    margin?: number;
    width?: number;
  }
  export function toDataURL(text: string, options?: Options): Promise<string>;
  export function toBuffer(text: string, options?: Options): Promise<Buffer>;
}
