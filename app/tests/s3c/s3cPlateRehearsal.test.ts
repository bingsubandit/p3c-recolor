// Rehearsal of the see-through test on synthetic photos: a planted truth goes through the registered readout, fit,
// choice and score. Planted: smooth surface, a cloudy and slightly absorbing Clear, a tint stronger than the start.
import { describe, expect, it } from 'vitest';
import {
  defaultRig,
  materialsOf,
  predictPiece,
  transmissionAt,
  fitForm,
  type Params,
} from '../../src/lib/benchmark/s3cModel';
import { PIECES } from '../../src/lib/benchmark/s3cPlate';
import { judge, whiteUncertainty } from '../../src/lib/benchmark/s3cScore';
import { BACK_W } from '../../src/lib/lightmodel/v2/opacity';
import {
  plateSession,
  type PlateTruth,
} from '../../src/lib/calibration/s3c/s3cPlateSynth';
import { readSession } from '../../src/lib/calibration/s3c/s3cPlateReadout';
import type { RGB } from '../../src/lib/color';
import {
  estimate,
  predictH1,
  predictH2,
  predictH3,
  score,
} from '../../sims/lib/s3cPlateSteps';

const e = estimate();
const TRUE: Params = { muaClear: 0.04, musClear: 0.45, tint: 1.3 };
const RD: RGB = [0.72, 0.7, 0.66];
const opaque = { cyan: e.today.cyan, white: e.today.white };

function truth(mixShift = 1): PlateTruth {
  const pure = materialsOf(TRUE, e.hex, opaque);
  // a planted mixture failure: the cyan the mixtures really hold is `mixShift` times as strong
  const mats = {
    ...pure,
    cyan: {
      ...pure.cyan,
      mut: pure.cyan.mut.map((v) => v * mixShift) as RGB,
    },
  };
  const rig = defaultRig('S1', e.ri);
  const all = new Map(
    PIECES.map((p) => [p.id, predictPiece(mats, p, rig)] as const),
  );
  return {
    refl: (id, over) => all.get(id)![over],
    T: (id) => transmissionAt(all.get(id)!.T, RD),
    rd: RD,
  };
}
const unlock = { pure: 'rehearsal', mixtures: 'rehearsal' };

describe('see-through test rehearsal', () => {
  const session = plateSession(truth());
  const image = (p: { id: string }) => session.images.get(p.id)!;
  const locked = readSession(session.manifest, image);
  const open = readSession(session.manifest, image, unlock);

  it('reads no held-out piece without the frozen predictions', () => {
    expect(locked.reshoot).toEqual({});
    expect(Object.keys(locked.pieces).sort()).toEqual(
      PIECES.filter((p) => p.role === 'fit')
        .map((p) => p.id)
        .sort(),
    );
    const pureOnly = readSession(session.manifest, image, { pure: 'x' });
    expect(pureOnly.pieces['clear-3']).toBeDefined();
    expect(pureOnly.pieces.cyan10).toBeUndefined();
  });

  it('recovers the planted diffuser, readings, form and strengths, and passes', () => {
    for (let c = 0; c < 3; c++) expect(open.rd![c]).toBeCloseTo(RD[c], 2);
    const h1 = predictH1(e);
    const h2 = predictH2(h1, locked, {
      starts: [{ muaClear: 0.02, musClear: 0.2, tint: 1 }],
    });
    expect(h2.fit!.form).toBe('S1');
    expect(h2.fit!.cloudy).toBe(false);
    expect(h2.fit!.params.musClear).toBeGreaterThan(0.35);
    expect(h2.fit!.params.musClear).toBeLessThan(0.55);
    expect(h2.fit!.params.tint).toBeGreaterThan(1.15);
    expect(h2.fit!.params.tint).toBeLessThan(1.45);
    const h3 = predictH3(h2, opaque);
    const s = score(h1, h2, h3, open);
    for (const f of Object.values(s.families)) {
      expect(f.retake).toEqual([]);
      expect(f.verdict).toBe('pass');
    }
    expect(s.whiteBoard).toHaveLength(2);
    // the planted card is patch 1E under a board of the assumed level. 0.02 covers the noise of the light plane carried
    // to the card; a channel read against the wrong value of 1E would be off by more than 0.04.
    for (const v of open.greyWhite)
      for (let c = 0; c < 3; c++)
        expect(Math.abs(v[c] - BACK_W)).toBeLessThan(0.02);
  }, 120_000);

  it('goes on without a grey card and reports no white uncertainty', () => {
    const manifest = structuredClone(session.manifest);
    for (const photo of manifest.photos) delete photo.clicks.grey;
    const m = readSession(manifest, image, unlock);
    expect(m.greyWhite).toEqual([]);
    expect(m.pieces).toEqual(open.pieces);
    expect(whiteUncertainty(m, BACK_W)).toBeUndefined();
  });

  it('fails the mixtures when they do not behave like their filaments', () => {
    const bad = plateSession(truth(4), { seed: 2 });
    const m = readSession(bad.manifest, (p) => bad.images.get(p.id)!, unlock);
    const arm = Object.fromEntries(
      PIECES.map((p) => [
        p.id,
        predictPiece(
          materialsOf(TRUE, e.hex, opaque),
          p,
          defaultRig('S1', e.ri),
        ),
      ]),
    );
    expect(judge(m, arm, 'pure').verdict).toBe('pass');
    expect(judge(m, arm, 'mixture').verdict).toBe('fail');
  });

  it('flags a cloudy Clear, which reopens PETG', () => {
    const rig = defaultRig('S1', e.ri);
    const mats = materialsOf(
      { muaClear: 0.04, musClear: 1.2, tint: 1 },
      e.hex,
      opaque,
    );
    const m = structuredClone(locked);
    m.rd = RD;
    for (const p of PIECES.filter((x) => x.role === 'fit')) {
      const q = predictPiece(mats, p, rig);
      const two = (v: RGB) => [v, v];
      m.pieces[p.id] = {
        W: two(q.W),
        K: two(q.K),
        T: two(transmissionAt(q.T, RD)),
        lightError: [0, 0],
      };
    }
    const h2 = predictH2(predictH1(e), m, {
      starts: [{ muaClear: 0.02, musClear: 0.3, tint: 1 }],
    });
    expect(h2.fit!.cloudy).toBe(true);
  }, 120_000);

  it('asks for a retake when the glare on the mask is uneven, and refuses a held-out reading in the fit', () => {
    const m = structuredClone(open);
    m.pieces['clear-3'].lightError = [99, 0];
    const arm = predictH1(e).arms['unfitted-S1'];
    expect(judge(m, arm, 'pure').verdict).toBe('incomplete');
    expect(() =>
      fitForm(
        'S0',
        [{ piece: PIECES[1], bg: 'W', value: [0.5, 0.5, 0.5] }],
        e.hex,
        e.ri,
        RD,
      ),
    ).toThrow(/only fit/);
  });
});
