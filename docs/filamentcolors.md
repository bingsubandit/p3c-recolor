# filamentcolors.xyz TD values

Starting guesses for the filament picker (`components/FilamentPicker.tsx`) from the community swatch library at https://filamentcolors.xyz/.

## Licence and credit

- "All images, text, and data found on the production version of this app is licensed under Creative Commons Attribution 4.0" (https://filamentcolors.xyz/about/, read Dec 22 2026). Licence: https://creativecommons.org/licenses/by/4.0/. Author credit: filamentcolors.xyz, Joe Kaufeld. Owner (Maia) approved the use.
- The file states source, licence and URL, author, retrieval date and the changes in `meta`. The credits page (`components/Credits.tsx`, text in `lib/credits.ts`, test in `tests/component/Credits.test.tsx`) carries the name, the link, the licence link and "Changed: matched to our filament list and reduced to name, colour and TD."
- The values are community figures on the site's 0 to 100 scale; nothing here is checked by us.

## Files

- `tools/build_filamentcolors.py`: `fetch RAW.json` (one request at a time, generic User-Agent, follows `next`, about 8 requests of `https://filamentcolors.xyz/api/swatch/?td=0-100&page_size=100`) and `build RAW.json` (deterministic from the saved reply). The raw reply is not in the repo. Needs only the standard library; read the reply with `python3 -I`.
- `app/public/filamentcolors.json`: its own static file, served beside `index.html`, never inlined, not merged into the MIT file. `attach` rows `[brand, material, name, td, atLeast, swatch]` give a TD to the OpenPrintTag entry of that brand, material and name; `entries` rows `[brand, material, name, hex, td, atLeast, swatch, seeThrough]` are swatches with no counterpart; `seeThrough` is set from the name (`transparen*`, `translucen*`, or `clear` as the last word), since the source has no tags.
- `app/src/lib/filaments/filamentcolors.ts`: `loadFilamentColors()` (one same-origin fetch when the picker opens, after the full list; a failure is not cached and shows nothing: the picker works as before), `mergeFilamentColors()`, labels.
- Tests: `src/lib/filaments/filamentcolors.test.ts` (file, merge, the script on a synthetic reply), `tests/component/FilamentPickerColors.test.tsx`, the credits test, `e2e/filamentColors.spec.ts`.

## What is kept

Per swatch only manufacturer, colour name, filament type, the swatch's own hex, TD and swatch id are read. Pantone, PMS and RAL codes, images, notes and purchase links are not copied. The reply is untrusted: types and ranges are checked (TD in (0, 100]); a swatch without a TD is skipped. The Bambu "PLA Palette" is the project's sealed evaluation set: any swatch naming it is left out (none was in the reply).

## Rules for values

- Precedence per filament: the user's own value, then OpenPrintTag's TD, then filamentcolors. Never averaged. An entry that has an OpenPrintTag TD keeps it.
- A TD is attached to an OpenPrintTag entry only on an exact match of normalised brand (lower case, letters and digits only; the alias table `BRAND_ALIAS` in the script lists the two reviewed exceptions), material (the explicit table `MATERIAL`), and the sorted words of product line plus colour against the entry's name. No fuzzy score. If more than one entry or more than one swatch has the key, the TD stays unknown and the swatch is not offered either. An unmatched swatch is its own entry under filamentcolors' name (filament type and colour) and hex.
- TD 100 is the top of the site's scale: "at least 100". It is stored with `atLeast` and shown as "TD at least 100".
- In the UI the slot and the result row show "TD 4.2 · filamentcolors.xyz (community)". The source (`SetFilament.tdSource`, `tdAtLeast`) is held in memory only: the saved user state does not carry it (a field there is a format change), so after a reload the TD stays and the label is gone. Editing the TD by hand removes the label.
- Saved sets, the built-in set, `publishedFilaments.ts` and all predictions are unchanged; a TD applies only when a user picks an entry.

## What the estimate does with TD 100

`muPriorAt` (`lib/filaments.ts`) takes any TD above 10 / 1.25 = 8 mm as a number: from 12.5 mm it switches to the clear-filament rule `MU_OLD_RULE_NUM / td`, so 100 is used as an exact 100 mm, not as a lower bound. Nothing misbehaves (mu stays positive, bounded by `MU_MAX`), but "at least" is not modelled: the estimate for such a filament is the most transparent one. Reported, not changed.

## Result of the build (Dec 22 2026 reply)

731 swatches fetched (the API's `count`; 8 requests), 729 with a TD (2 without are skipped), 37 of them at 100. 219 TDs attached to OpenPrintTag entries that had none, 506 swatches added as entries of their own, 4 left out as ambiguous. Per brand (attached / own / ambiguous): SUNLU 20 / 29 / 0, Overture 28 / 9 / 0, BambuLab 14 / 3 / 2, Polymaker 7 / 25 / 0, ELEGOO 11 / 6 / 0, Hatchbox 6 / 12 / 0, Atomic Filament 37 / 84 / 2. The script prints the rest.

Disagreement with OpenPrintTag: no swatch matched an entry that already has an OpenPrintTag TD under the exact rule, so there is no distribution of ratios to report (the script prints median, quartiles and worst when there are pairs). Nothing was loosened to get one.

## Regenerate

```
python3 -I tools/build_filamentcolors.py fetch /tmp/fc-raw.json
python3 -I tools/build_filamentcolors.py build /tmp/fc-raw.json
```

If the site refuses (403 or 429) stop and ask; do not work around it.
