/** The fewest photos of one capture set of the calibration card (registration, amendment of Dec 31). */
export const MIN_SESSION_PHOTOS = 3;

/** Throws, naming the capture set, when one has fewer photos than registered. Every photo goes to the reader. */
export function requireSessionPhotos(
  sessions: readonly { id: string; photos: readonly unknown[] }[],
): void {
  for (const s of sessions)
    if (s.photos.length < MIN_SESSION_PHOTOS)
      throw new Error(
        `${s.id}: ${s.photos.length} photo(s), at least ${MIN_SESSION_PHOTOS} are registered`,
      );
}
