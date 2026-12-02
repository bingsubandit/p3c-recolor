import { useMemo, useState } from 'react';
import { isCorrected } from '../lib/corrections';
import { saveFile } from '../lib/download';
import { recipeText } from '../lib/optimizer';
import { buildStrip, planStrip, stripLegendMarkdown } from '../lib/strip';
import type { ColorAssignment } from '../lib/types';

export function StripDialog({
  assignments,
  name,
  onClose,
}: {
  assignments: ColorAssignment[];
  name: string;
  onClose: () => void;
}) {
  const plan = useMemo(() => planStrip(assignments), [assignments]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const note = (e: unknown) => {
    const er = e as { code?: string; message?: string };
    setMsg(
      er.code === 'declined'
        ? 'Download cancelled.'
        : `Failed: ${er.message ?? String(e)}`,
    );
  };
  const get3mf = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = await buildStrip(assignments);
      const r = await saveFile(`${name}_palette_strip.3mf`, bytes, 'model/3mf');
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      note(e);
    } finally {
      setBusy(false);
    }
  };
  const getMd = async () => {
    setMsg(null);
    try {
      const r = await saveFile(
        `${name}_palette_strip_legend.md`,
        stripLegendMarkdown(plan, name),
        'text/markdown',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      note(e);
    }
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-label="Palette strip legend"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dhead">
          <h3>Palette strip legend</h3>
          <button className="ghost small" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="note">
          {plan.nubs.length} nubs on a {plan.width.toFixed(0)} x{' '}
          {plan.depth.toFixed(0)} mm plate, in order left to right
          {plan.rows > 1 ? ', row by row' : ''}. Print it with the same
          filaments, then use "Adjust to print" on each color.
        </p>
        <table className="legend">
          <thead>
            <tr>
              <th>#</th>
              <th></th>
              <th>Recipe</th>
              <th>Slot</th>
              <th>Hex</th>
              <th>Lab</th>
            </tr>
          </thead>
          <tbody>
            {plan.nubs.map((n) => (
              <tr key={n.index}>
                <td>{n.index + 1}</td>
                <td>
                  <span className="sw" style={{ background: n.hex }} />
                </td>
                <td>
                  {n.kind === 'white'
                    ? 'White reference'
                    : n.kind === 'black'
                      ? 'Black reference'
                      : recipeText(n.recipe)}
                  {isCorrected(n.key) && (
                    <span className="badge corr">corrected</span>
                  )}
                </td>
                <td>{n.slot}</td>
                <td>{n.hex}</td>
                <td>{n.lab.map((v) => v.toFixed(1)).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {msg && <p className="note">{msg}</p>}
        <div className="actions">
          <button disabled={busy} onClick={() => void get3mf()}>
            {busy ? 'Building…' : 'Download strip .3mf'}
          </button>
          <button className="ghost" onClick={() => void getMd()}>
            Download legend .md
          </button>
        </div>
      </div>
    </div>
  );
}
