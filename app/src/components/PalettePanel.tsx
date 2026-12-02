import { useMemo, useState } from 'react'
import { optimizeColor, recipeText, type OptimizerParams } from '../lib/optimizer'
import type { Recipe } from '../lib/types'

export interface Row {
  sourceExtruder: number
  target: string
  recipe: Recipe
  previewHex: string
  de: number
}

export function deNote(de: number): { label: string; cls: string } {
  if (de <= 2) return { label: 'excellent match', cls: 'ok' }
  if (de <= 4) return { label: 'close match', cls: 'good' }
  if (de <= 6) return { label: 'noticeable difference', cls: 'warn' }
  return { label: 'out of reach', cls: 'bad' }
}

function Badge({ de }: { de: number }) {
  const n = deNote(de)
  return (
    <span className={`badge ${n.cls}`} title={n.label}>
      ΔE {de.toFixed(1)} · {n.label}
    </span>
  )
}

interface Props {
  rows: Row[]
  params: OptimizerParams
  onPick: (ext: number, recipe: Recipe) => void
  onTarget: (ext: number, hex: string) => void
}

export function PalettePanel({ rows, params, onPick, onTarget }: Props) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="palette">
      {rows.map((r) => (
        <div key={r.sourceExtruder} className={`row ${open === r.sourceExtruder ? 'open' : ''}`}>
          <div className="rowhead" onClick={() => setOpen(open === r.sourceExtruder ? null : r.sourceExtruder)}>
            <div className="sw-pair">
              <label className="sw big" style={{ background: r.target }} title="Target color (click to edit)" onClick={(e) => e.stopPropagation()}>
                <input type="color" value={r.target} onChange={(e) => onTarget(r.sourceExtruder, e.target.value.toUpperCase())} />
              </label>
              <span className="sw big" style={{ background: r.previewHex }} title="Predicted print" />
            </div>
            <div className="rowtext">
              <div className="recipe">
                <span className="ext">#{r.sourceExtruder}</span> {recipeText(r.recipe)}
              </div>
              <Badge de={r.de} />
            </div>
          </div>
          {open === r.sourceExtruder && <Alternatives row={r} params={params} onPick={onPick} />}
        </div>
      ))}
    </div>
  )
}

function Alternatives({ row, params, onPick }: { row: Row; params: OptimizerParams; onPick: Props['onPick'] }) {
  const alts = useMemo(() => optimizeColor(row.target, params).alternatives, [row.target, params])
  const key = (r: Recipe) => r.slots.join() + '|' + r.ratios.join()
  return (
    <ul className="alts">
      {alts.map((a) => (
        <li key={key(a.recipe)} className={key(a.recipe) === key(row.recipe) ? 'sel' : ''} onClick={() => onPick(row.sourceExtruder, a.recipe)}>
          <span className="sw" style={{ background: a.previewHex }} />
          <span className="recipe">{recipeText(a.recipe)}</span>
          <Badge de={a.de} />
        </li>
      ))}
    </ul>
  )
}
