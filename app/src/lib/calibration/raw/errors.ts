export type DngErrorCode =
  'not-dng' | 'unsupported-compression' | 'unsupported-format' | 'corrupt';

/** Message shown to the user for each failure kind. */
export const DNG_USER_MESSAGE: Record<DngErrorCode, string> = {
  'not-dng': 'This file is not a DNG. Use a normal photo or a DNG file.',
  'unsupported-compression':
    'This DNG uses an unsupported compression; shoot ProRAW as JPEG Lossless (Most Compatible), or use a normal photo.',
  'unsupported-format':
    'This DNG has a layout the reader does not support; use a normal photo, or shoot ProRAW (JPEG Lossless).',
  corrupt: 'This DNG file looks damaged or incomplete; try another copy.',
};

export class DngError extends Error {
  readonly code: DngErrorCode;
  /** what the reader hit, for logs */
  readonly detail: string;
  constructor(code: DngErrorCode, detail: string) {
    super(DNG_USER_MESSAGE[code]);
    this.name = 'DngError';
    this.code = code;
    this.detail = detail;
  }
}
