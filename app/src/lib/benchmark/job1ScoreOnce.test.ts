// runJob1Score on the synthetic inputs of tests/helpers/job1ScoreSetup.ts: once, committed, verified.
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePng } from '../../../tests/helpers/platePhoto';
import {
  ROOT,
  photos,
  plateDir,
  freezeDir,
  useJob1Fixture,
} from '../../../tests/helpers/job1ScoreSetup';
import { runJob1Score } from './job1Score';
import { sha256Hex } from './registrationCache';

useJob1Fixture();

describe('runJob1Score: once, committed, verified', () => {
  const photoDir = () => {
    const d = mkdtempSync(join(tmpdir(), 'job1score-photos-'));
    for (const p of photos) writeFileSync(join(d, p.name), p.bytes);
    return d;
  };
  it('refuses a real run outside a repository checkout, and a rehearsal run is written once', () => {
    const base = {
      freezeDir,
      plateDir,
      photoDir: photoDir(),
      decode: decodePng,
      extensions: ['.png'],
    };
    expect(() => runJob1Score({ ...base, repoRoot: null })).toThrow(
      /needs repoRoot/,
    );
    expect(() => runJob1Score({ ...base, repoRoot: ROOT })).toThrow(
      /outside the repository|REHEARSAL|not committed/,
    );
    // the synthetic freeze is not a rehearsal manifest here: the scoring runs and writes into <freeze>/../score
    const r = runJob1Score({
      ...base,
      repoRoot: null,
      allowRehearsal: true,
      sensitivityFreezeDir: freezeDir,
      sensitivityV2FreezeDir: freezeDir,
    });
    const res = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    expect(res.schema).toBe('job1-score-v1');
    expect(res.freezeManifestSha256).toBe(
      sha256Hex(readFileSync(join(freezeDir, 'manifest.json'), 'utf8')),
    );
    expect(sha256Hex(readFileSync(r.resultFile, 'utf8'))).toBe(r.resultSha256);
    // Amendment 5: the white-only check of every photo, and the sensitivity with card-rel-v1 beside the result
    expect(res.whiteCheck).toHaveLength(photos.length);
    for (const c of res.whiteCheck) {
      expect(c.n).toBe(8);
      // an evenly lit synthetic card: both lines predict a left-out strip within 2 %
      expect(c.newLine.rms).toBeLessThan(0.02);
      expect(c.oldLine.rms).toBeLessThan(0.02);
    }
    const old = JSON.parse(
      readFileSync(
        join(r.resultFile, '..', 'job1_score_oldreader.json'),
        'utf8',
      ),
    );
    expect(old.estimate).toHaveLength(28);
    // Amendment 7: the report on the black reference, and the sensitivity with card-rel-v2
    expect(res.blackCheck.strips).toHaveLength(photos.length);
    for (const c of res.blackCheck.strips) expect(c.n).toBe(6);
    for (const r of Object.values(res.blackCheck.repeats))
      expect(Object.keys(r as object).sort()).toEqual(['ends', 'others']);
    const v2 = JSON.parse(
      readFileSync(
        join(r.resultFile, '..', 'job1_score_v2reader.json'),
        'utf8',
      ),
    );
    expect(v2.estimate).toHaveLength(28);
    expect(v2.blackCheck).toBeNull();
    // a second run, even with other photos or another folder name for the photos, refuses
    expect(() =>
      runJob1Score({
        ...base,
        photoDir: photoDir(),
        repoRoot: null,
        allowRehearsal: true,
      }),
    ).toThrow(/done once/);
    mkdirSync(join(freezeDir, '..', 'unused'), { recursive: true });
  }, 600_000);
});
