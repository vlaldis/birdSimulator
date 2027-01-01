/** What a page under `tests/preview/` hands to `tools/preview.mjs`. */
export interface Preview {
  /** Contact sheet as a PNG data URL. */
  picture: string;
  /** Measurements to print. */
  report: string[];
  /** Reasons to fail, such as an exceeded budget. */
  problems: string[];
}

declare global {
  interface Window {
    preview: Preview;
  }
}
