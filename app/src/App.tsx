import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { PalettePanel, type Row } from './components/PalettePanel'
import { Viewer, type ViewMode } from './components/Viewer'
import { exportP3C, load, usingStub } from './lib/io'
import { makeStubModel } from './lib/stubModel'
import {
  DEFAULT_PARAMS, TABLE_VERSION, assignmentFor, deltaToHex, optimizeColor, type OptimizerParams,
} from './lib/optimizer'
import type { ColorAssignment, LoadedModel, Recipe } from './lib/types'

interface RowState { target: string; recipe: Recipe }

function optimizeRows(model: LoadedModel, params: OptimizerParams, targets?: Record<number, string>): Record<number, RowState> {
  const out: Record<number, RowState> = {}
  for (const e of model.usedExtruders) {
    const target = targets?.[e] ?? model.sourcePalette[e - 1] ?? '#808080'
    out[e] = { target, recipe: optimizeColor(target, params).best.recipe }
  }
  return out
}

export default function App() {
  const [model, setModel] = useState<LoadedModel | null>(null)
  const [name, setName] = useState('model')
  const [rows, setRows] = useState<Record<number, RowState>>({})
  const [mode, setMode] = useState<ViewMode>('predicted')
  const [params, setParams] = useState<OptimizerParams>(DEFAULT_PARAMS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const setLoaded = useCallback((m: LoadedModel, n: string) => {
    setModel(m)
    setName(n.replace(/\.3mf$/i, ''))
    setRows(optimizeRows(m, DEFAULT_PARAMS))
    setParams(DEFAULT_PARAMS)
  }, [])

  const openBytes = useCallback(async (bytes: ArrayBuffer, n: string) => {
    setBusy(true); setError(null)
    try { setLoaded(await load(bytes), n) } catch (e) { setError(`Could not load model: ${(e as Error).message}`) }
    finally { setBusy(false) }
  }, [setLoaded])

  const openFile = useCallback(async (f: File) => openBytes(await f.arrayBuffer(), f.name), [openBytes])

  const loadExample = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(import.meta.env.BASE_URL + 'examples/sea_slug.3mf')
      const ct = res.headers.get('content-type') ?? ''
      if (!res.ok || ct.includes('text/html')) throw new Error('not found')
      await openBytes(await res.arrayBuffer(), 'sea_slug.3mf')
    } catch {
      setError('No bundled example found (public/examples/sea_slug.3mf). Drop your own .3mf instead.')
    }
  }, [openBytes])

  useEffect(() => {
    if (new URLSearchParams(location.search).has('stub')) setLoaded(makeStubModel(), 'stub_model.3mf')
  }, [setLoaded])

  const reoptimizeAll = (p: OptimizerParams) => setRows((r) => optimizeRows(model!, p, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.target]))))

  const rowList: Row[] = useMemo(
    () => Object.entries(rows).map(([k, v]) => {
      const a = assignmentFor(+k, v.recipe)
      return { sourceExtruder: +k, target: v.target, recipe: v.recipe, previewHex: a.previewHex, de: deltaToHex(v.target, v.recipe) }
    }).sort((a, b) => a.sourceExtruder - b.sourceExtruder),
    [rows],
  )
  const assignments: ColorAssignment[] = useMemo(() => rowList.map((r) => assignmentFor(r.sourceExtruder, r.recipe)), [rowList])

  const doExport = async () => {
    if (!model) return
    setError(null)
    try {
      const bytes = await exportP3C(model, assignments)
      const blob = new Blob([bytes as BlobPart], { type: 'model/3mf' })
      // Inside a claude.ai artifact, downloads go through the platform's save capability,
      // which does not allow the .3mf extension: save as .3mf.zip and ask the user to rename.
      const host = (window as unknown as { claude?: { use: (n: string) => Promise<unknown> } }).claude
      if (host) {
        const dl = (await host.use('downloads')) as { save: (r: { filename: string; data: Blob }) => Promise<unknown> } | null
        if (dl) {
          await dl.save({ filename: `${name}_P3C.3mf.zip`, data: blob })
          setError('Saved. Rename the file to end in .3mf (remove ".zip"), then open it in Bambu Studio.')
          return
        }
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `${name}_P3C.3mf`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e) { const er = e as { message?: string; code?: string }; setError(er.code === 'declined' ? 'Export cancelled.' : `Export failed: ${er.message ?? String(e)}`) }
  }

  return (
    <div className="app">
      <header>
        <h1>P3C Recolor</h1>
        <span className="sub">Match painted colors to your 5 filaments and preview the print</span>
        {usingStub && <span className="stubnote">stub 3mf I/O</span>}
      </header>
      <main>
        <section className="stage">
          {model ? (
            <>
              <Viewer model={model} mode={mode} assignments={assignments} />
              <div className="toggle">
                <button className={mode === 'painted' ? 'on' : ''} onClick={() => setMode('painted')}>Painted colors</button>
                <button className={mode === 'predicted' ? 'on' : ''} onClick={() => setMode('predicted')}>Predicted print</button>
              </div>
            </>
          ) : (
            <div className={`drop ${drag ? 'drag' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) void openFile(f) }}>
              <p className="big">{busy ? 'Loading…' : 'Drop a painted .3mf here'}</p>
              <div className="actions">
                <button onClick={() => fileInput.current?.click()}>Choose file…</button>
                <button className="ghost" onClick={() => void loadExample()}>Load example</button>
              </div>
            </div>
          )}
          <input ref={fileInput} type="file" accept=".3mf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = '' }} />
        </section>
        <aside>
          {error && <div className="error">{error}</div>}
          {model ? (
            <>
              <div className="panel">
                <h2>Colors</h2>
                <PalettePanel rows={rowList} params={params}
                  onPick={(e, recipe) => setRows((r) => ({ ...r, [e]: { ...r[e], recipe } }))}
                  onTarget={(e, hex) => setRows((r) => ({ ...r, [e]: { target: hex, recipe: optimizeColor(hex, params).best.recipe } }))} />
              </div>
              <div className="panel controls">
                <label className="check">
                  <input type="checkbox" checked={params.blackInColors}
                    onChange={(e) => setParams({ ...params, blackInColors: e.target.checked })} />
                  Allow black in colored mixes <span className="hint">(less accurate; black is always used for grays)</span>
                </label>
                {params.blackInColors && (
                  <label>Max black in colors: <b>{Math.round(params.maxBlack * 100)}%</b>
                    <input type="range" min={0} max={20} step={1} value={Math.round(params.maxBlack * 100)}
                      onChange={(e) => setParams({ ...params, maxBlack: +e.target.value / 100 })} />
                  </label>
                )}
                <label>
                  <span className="two"><span>Fewer filament switches</span><span>Closer color</span></span>
                  <input type="range" min={0} max={6} step={0.25} value={6 - params.simplicityPenalty}
                    onChange={(e) => setParams({ ...params, simplicityPenalty: 6 - +e.target.value })} />
                </label>
                <div className="actions">
                  <button onClick={() => reoptimizeAll(params)}>Re-optimize all</button>
                  <button className="ghost" onClick={() => { setModel(null); setRows({}) }}>Close model</button>
                </div>
              </div>
              <div className="panel">
                <button className="primary" onClick={() => void doExport()}>Export {name}_P3C.3mf</button>
                <p className="note">Open in Bambu Studio with the P3C profile. Mixed filaments are set up automatically.</p>
              </div>
            </>
          ) : (
            <p className="note intro">Load a model to see its colors matched to Cyan, Magenta, Yellow, Black and White filaments.</p>
          )}
        </aside>
      </main>
      <footer>
        Color table {TABLE_VERSION}. Predictions assume 3+ walls and the calibrated filaments (Snapmaker C/M/Y, Overture Black, Bambu White).
      </footer>
    </div>
  )
}
