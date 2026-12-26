/** Studio's limits at the pinned tag (Model.hpp 718-721): 32 physical and 64 mixed filaments in one project. */
export const MAX_PHYSICAL_SLOTS = 32;
export const MAX_STUDIO_MIXED = 64;
export const MAX_STUDIO_TOTAL = 96;

/** Bambu stores most project settings as one-element lists: the value itself, or the first element of a list. */
export const firstValue = (v: unknown): unknown =>
  Array.isArray(v) ? v[0] : v;
