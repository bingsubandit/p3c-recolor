// Measures photos of plate v3 geometry A' with the app's own pipeline (measureV3, pair path) from corner clicks.
// Input CLICKS=<json [{key,file,view:'F'|'T',piece,clicks:[[x,y]*6],paper?:[[x,y]*4]}]> (px in the decoded, upright image
// of readDngFile(file, 2400)), OUT=<dir>. Per entry writes OUT/<key>.json: camera fit, readings (n set to 0 for readings
// that fail the registered readability gate: < 30 px or a pixel centre < 2 px inside its own part), paper-strip cells,
// the projected boxes (for overlays) and the quality issues. No scoring and no model here.
// PAPER_RULE=1: the paper strips are NOT the clicked quads but the registered-erratum rule (predictions.md, "Erratum
// of Dec 6"): plate mm at z = 0, x from the centre of the first pin to the centre of the last pin, y from 8 to 14 mm
// in front of the base front edge, 8 cells, projected with the fitted camera; a cell within 2 mm of any piece's
// projected base outline (pieces of the same file, each with its own camera) is dropped.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  parseClicksFile,
  toMeasureEntry,
} from '../src/lib/calibration/v3/clicks';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { clickTargets, layoutBoxes } from '../src/lib/calibration/v3/layout';
import {
  fitCamera,
  project,
  projectQuad,
} from '../src/lib/calibration/v3/camera';
import { qualityV3 } from '../src/lib/calibration/v3/quality';
import {
  checkRegistration,
  partOf,
} from '../src/lib/calibration/v3/registration';
import { windowGuards } from '../src/lib/calibration/v3/windowGuards';
import { statOf } from '../src/lib/calibration/v3/sample';
import { readPaperStrip } from '../src/lib/calibration/v3/paper';
import { quadPixels } from '../src/lib/calibration/v3/sample';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import type { V3Photo } from '../src/lib/calibration/v3/types';

const plan = cmykwPlan();

import { ruleStrip, type RuleCell } from './paperRule';

it('measure', async () => {
  type Entry = {
    key: string;
    file: string;
    view: 'F' | 'T';
    piece: number;
    clicks: [number, number][];
    /** click noise per point, px (clicks.ts clickSigma) */
    sigmas?: number[];
    paper?: [number, number][];
    exclusions?: { id: string; reason: string; text?: string }[];
    /** click scheme and the plate points the clicks belong to (clicks JSON); absent: clickTargets (scheme v1) */
    scheme?: string;
    worlds?: [number, number, number][];
    /** held-out check corners (clicks JSON): px, plate points and click sigmas */
    checks?: [number, number][];
    checkWorlds?: [number, number, number][];
    checkSigmas?: number[];
  };
  // an entry is the old click record, or {clicksFile, file?}: a clicks JSON exported by the app's v3 photo marker
  // (lib/calibration/v3/clicks.ts: points, exclusions); `file` overrides the image path (the JSON holds the name)
  const entries = (
    JSON.parse(readFileSync(process.env.CLICKS!, 'utf8')) as (
      Entry | { clicksFile: string; file?: string; key?: string }
    )[]
  ).map((e): Entry => {
    if (!('clicksFile' in e)) return e;
    const f = parseClicksFile(readFileSync(e.clicksFile, 'utf8'));
    return { ...toMeasureEntry(f, e.file), key: e.key ?? f.slot } as Entry;
  });
  const out = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(out, { recursive: true });
  const cache = new Map<string, Awaited<ReturnType<typeof readDngFile>>>();
  for (const e of entries) {
    let dec = cache.get(e.file);
    if (!dec) {
      cache.clear();
      dec = await readDngFile(
        new Blob([
          new Uint8Array(
            readFileSync(
              e.file.startsWith('/')
                ? e.file
                : join(process.env.ROOT ?? '..', e.file),
            ),
          ),
        ]),
        2400,
      );
      cache.set(e.file, dec);
    }
    const image = dec.image;
    const targets = e.worlds ?? clickTargets(plan, e.view, e.piece);
    const photo: V3Photo = {
      id: e.view,
      piece: e.piece,
      image,
      raw: true,
      clicks: e.clicks.map((c, i) => ({
        px: { x: c[0], y: c[1] },
        world: targets[i],
        sigma: e.sigmas?.[i],
      })),
    };
    // measureV3's body (v3/measure.ts), with the principal point either the image centre (the app's default) or the
    // centre of the active sensor area (CAMERA=active: the decoder keeps the masked sensor border, 1512x2016 of 1512x2112)
    const principal =
      process.env.CAMERA === 'active'
        ? {
            x: e.view === 'T' ? image.width / 2 : 1008,
            y: e.view === 'T' ? 1008 : image.height / 2,
          }
        : { x: image.width / 2, y: image.height / 2 };
    const camera = fitCamera(photo.clicks, { principal });
    // registration acceptance (Amendment 5): G1 to G3 first; a photo that fails them is not measured at all
    const registration = checkRegistration(plan, {
      view: e.view,
      piece: e.piece,
      clicks: photo.clicks,
      checks: (e.checks ?? []).map((c, i) => ({
        px: { x: c[0], y: c[1] },
        world: e.checkWorlds![i],
        sigma: e.checkSigmas?.[i],
      })),
      camera,
    });
    if (!registration.accepted) {
      const { windows, ...g3 } = registration.g3;
      writeFileSync(
        join(out, e.key + '.json'),
        JSON.stringify({
          key: e.key,
          file: e.file,
          view: e.view,
          piece: e.piece,
          refused: true,
          reasons: registration.reasons,
          g1: registration.g1,
          g2: registration.g2,
          g3: { ...g3, failed: windows.filter((w) => !w.pass) },
        }),
      );
      console.log('REFUSED', e.key, registration.reasons.join('; '));
      continue;
    }
    const feats = layoutBoxes(plan, photo.id, camera, photo.piece);
    const rd = feats.map((f) => {
      const s = statOf(
        quadPixels(image, projectQuad(camera, f.corners3d)),
        f.stat,
        true,
      );
      return {
        id: f.id,
        lin: s.lin,
        n: s.n,
        clipFrac: s.clipFrac,
        crushFrac: s.crushFrac,
        spread: s.spread,
      };
    });
    const m = {
      piece: photo.piece,
      camera,
      readings: rd,
      features: feats,
      issues: qualityV3(plan, photo, camera, feats, rd),
      raw: true as const,
    };
    const gate: { id: string; reason: string }[] = [];
    const readings = m.readings.map((r, i) => {
      const f = feats[i];
      const win = projectQuad(m.camera, f.corners3d);
      const px = quadPixels(image, win);
      const ex = e.exclusions?.find((x) => x.id === r.id);
      // G4 and G5 of Amendment 5 (windows that straddle an edge or are clipped are unreadable); the old
      // "2 px inside its part" gate is now G3 of the registration, with the corner uncertainty
      const wpx = quadPixels(image, win, true);
      const wg = windowGuards(wpx, win, feats.length);
      const why = ex
        ? `excluded: ${ex.reason}${ex.text ? ` (${ex.text})` : ''}`
        : px.n < 30
          ? `${px.n} px`
          : !wg.g4.pass
            ? `straddles an edge (G4: t ${wg.g4.t.toFixed(1)} > ${wg.g4.z.toFixed(1)})`
            : !wg.g5.pass
              ? `clipped (G5: ${(100 * wg.g5.clipFrac).toFixed(0)} % > ${(100 * wg.g5.limit).toFixed(0)} %)`
              : '';
      if (why) gate.push({ id: r.id, reason: why });
      return why ? { ...r, n: 0, nRaw: r.n, gate: why } : { ...r };
    });
    let ruleCells: RuleCell[] | undefined;
    if (process.env.PAPER_RULE) {
      // pieces of the same file, each with its own camera (the same principal-point choice)
      const sibs = entries
        .filter((o) => o.file === e.file)
        .map((o) => ({
          piece: o.piece,
          camera:
            o === e
              ? camera
              : fitCamera(
                  o.clicks.map((c, i) => ({
                    px: { x: c[0], y: c[1] },
                    world: clickTargets(plan, o.view, o.piece)[i],
                  })),
                  { principal },
                ),
        }));
      ruleCells = ruleStrip(image, e.piece, m.camera, sibs);
    }
    const paper = ruleCells
      ? ruleCells
          .filter((c) => c.reading)
          .map((c) => ({ x: c.x, reading: c.reading! }))
      : e.paper
        ? readPaperStrip(
            image,
            { quad: e.paper.map(([x, y]) => ({ x, y })) as never },
            m.camera,
          )
        : undefined;
    const proj = (q: Parameters<typeof projectQuad>[1]) =>
      projectQuad(m.camera, q).map((p) => [+p.x.toFixed(1), +p.y.toFixed(1)]);
    writeFileSync(
      join(out, e.key + '.json'),
      JSON.stringify({
        key: e.key,
        file: e.file,
        view: e.view,
        piece: e.piece,
        clicks: e.clicks,
        rmsPx: (m.camera as { rmsPx: number }).rmsPx,
        camera: m.camera,
        readings,
        gate,
        exclusions: e.exclusions ?? [],
        issues: m.issues,
        paper,
        paperRule: ruleCells,
        features: feats,
        overlay: feats.map((f) => ({
          id: f.id,
          win: proj(f.corners3d),
          part: proj(partOf(plan, f)),
        })),
        clickReproj: targets.map((t) => {
          const p = project(m.camera, t);
          return [+p.x.toFixed(1), +p.y.toFixed(1)];
        }),
        size: [image.width, image.height],
      }),
    );
    console.log(
      'MEASURED',
      e.key,
      'rmsPx',
      (m.camera as { rmsPx: number }).rmsPx.toFixed(2),
      'gate',
      gate.length,
      'issues',
      m.issues.length,
    );
  }
}, 21_600_000);
