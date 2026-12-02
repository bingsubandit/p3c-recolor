// One place for all downloads. Inside the sandboxed claude.ai frame, files go through
// window.claude.use('downloads').save({filename, data}); outside it is a normal anchor download.

interface Downloads {
  save: (r: { filename: string; data: Blob }) => Promise<unknown>;
}
interface Host {
  use: (name: string) => Promise<unknown>;
}

/** Extensions the claude.ai downloads capability rejects; they are saved with an extra ".zip". */
const FRAME_BLOCKED = ['3mf'];

export interface SaveResult {
  filename: string;
  /** Set when the file had to be saved under a different name; the user should rename it to this. */
  renameTo?: string;
  /** User-facing note, if any. */
  note?: string;
}

const host = (): Host | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { claude?: Host }).claude;

export async function saveFile(
  filename: string,
  data: Uint8Array | string | Blob,
  mime = 'application/octet-stream',
): Promise<SaveResult> {
  const blob =
    data instanceof Blob ? data : new Blob([data as BlobPart], { type: mime });
  const h = host();
  if (h) {
    const dl = (await h.use('downloads')) as Downloads | null;
    if (dl) {
      const ext = filename.split('.').pop()?.toLowerCase() ?? '';
      const framed = FRAME_BLOCKED.includes(ext) ? filename + '.zip' : filename;
      await dl.save({ filename: framed, data: blob });
      return framed === filename
        ? { filename }
        : {
            filename: framed,
            renameTo: filename,
            note: `Saved as ${framed}. Rename the file to end in .${ext} (remove ".zip"), then open it in Bambu Studio.`,
          };
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { filename };
}
