import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { PalettePanel, type Row } from './components/PalettePanel'
import { Viewer, type ViewMode } from './components/Viewer'
import { DEFAULT_CONVERT, convertSource, exportP3C, extOf, isSupportedName, isTexturedName, load, loadSource, usingStub, type InputFile, type SourceMesh } from './lib/io'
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

const ACCEPT = '.3mf,.glb,.gltf,.bin,.obj,.mtl,.ply,.png,.jpg,.jpeg,.webp,.bmp'
const tick = () => new Promise<void>((r) => setTimeout(r, 30))

interface TexParams { sizeMm: number; paletteSize: number }
interface TexInfo { leaves: number; tris: number; warnings: string[] }

export default function App() {
  const [model, setModel] = useState<LoadedModel | null>(null)
  const [name, setName] = useState('model')
  const [rows, setRows] = useState<Record<number, RowState>>({})
  const [mode, setMode] = useState<ViewMode>('predicted')
  const [params, setParams] = useState<OptimizerParams>(DEFAULT_PARAMS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const [source, setSource] = useState<SourceMesh | null>(null)
  const [tex, setTex] = useState<TexParams>({ sizeMm: DEFAULT_CONVERT.sizeMm, paletteSize: DEFAULT_CONVERT.paletteSize })
  const [texInfo, setTexInfo] = useState<TexInfo | null>(null)
  const [processing, setProcessing] = useState(false)
  const texSeq = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)

  const setLoaded = useCallback((m: LoadedModel, n: string) => {
    setModel(m)
    setName(n.replace(/\.\w+$/i, ''))
    setRows(optimizeRows(m, DEFAULT_PARAMS))
    setParams(DEFAULT_PARAMS)
  }, [])

  const openBytes = useCallback(async (bytes: ArrayBuffer, n: string) => {
    setBusy(true); setError(null)
    try { setLoaded(await load(bytes), n) } catch (e) { setError(`Could not load model: ${(e as Error).message}`) }
    finally { setBusy(false) }
  }, [setLoaded])

  /** Run palette reduction + painting for a textured source and (re)optimize colors. */
  const runTextured = useCallback(async (src: SourceMesh, p: TexParams, n?: string) => {
    const seq = ++texSeq.current
    setProcessing(true); setError(null)
    await tick() // let "Processing…" paint before the synchronous work
    try {
      const r = convertSource(src, p)
      if (seq !== texSeq.current) return
      if (n !== undefined) setLoaded(r.model, n)
      else { setModel(r.model); setRows(optimizeRows(r.model, params)) }
      setTexInfo({ leaves: r.stats.leaves, tris: r.stats.sourceTris, warnings: src.warnings })
    } catch (e) { setError(`Could not process model: ${(e as Error).message}`) }
    finally { if (seq === texSeq.current) setProcessing(false) }
  }, [setLoaded, params])

  const openFiles = useCallback(async (files: File[]) => {
    const ok = files.filter((f) => isSupportedName(f.name))
    if (!ok.length) { setError('Unsupported file type. Use .3mf, .glb, .gltf, .obj (+ .mtl and texture images) or .ply.'); return }
    const threemf = ok.find((f) => extOf(f.name) === '3mf')
    if (threemf) { setSource(null); setTexInfo(null); await openBytes(await threemf.arrayBuffer(), threemf.name); return }
    const main = ok.find((f) => isTexturedName(f.name))
    if (!main) { setError('Drop the model file (.glb, .gltf, .obj or .ply) together with its texture files.'); return }
    setBusy(true); setProcessing(true); setError(null)
    try {
      await tick()
      const inputs: InputFile[] = await Promise.all(ok.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
      const src = await loadSource(inputs)
      const p = { sizeMm: DEFAULT_CONVERT.sizeMm, paletteSize: DEFAULT_CONVERT.paletteSize }
      setSource(src); setTex(p)
      await runTextured(src, p, main.name)
    } catch (e) { setError(`Could not load model: ${(e as Error).message}`); setProcessing(false) }
    finally { setBusy(false) }
  }, [openBytes, runTextured])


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

  // Re-run reduction when size / palette size change (debounced).
  const firstTex = useRef(true)
  useEffect(() => {
    if (!source) { firstTex.current = true; return }
    if (firstTex.current) { firstTex.current = false; return }
    const h = setTimeout(() => void runTextured(source, tex), 350)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex.sizeMm, tex.paletteSize])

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
              {processing && <div className="processing">Processing…</div>}
              <div className="toggle">
                <button className={mode === 'painted' ? 'on' : ''} onClick={() => setMode('painted')}>{source ? `Painted (${model.sourcePalette.length} colors)` : 'Painted colors'}</button>
                <button className={mode === 'predicted' ? 'on' : ''} onClick={() => setMode('predicted')}>Predicted print</button>
              </div>
            </>
          ) : (
            <div className={`drop ${drag ? 'drag' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const fs = [...e.dataTransfer.files]; if (fs.length) void openFiles(fs) }}>
              <p className="big">{processing ? 'Processing…' : busy ? 'Loading…' : 'Drop a painted .3mf, or a textured model (.glb .gltf .obj .ply)'}</p>
              <div className="actions">
                <button onClick={() => fileInput.current?.click()}>Choose file…</button>
                <button className="ghost" onClick={() => void loadExample()}>Load example</button>
              </div>
            </div>
          )}
          <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) void openFiles(fs); e.target.value = '' }} />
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
              {source && (
                <div className="panel controls">
                  <h2>Textured model</h2>
                  <label>Size (longest side, mm)
                    <input type="number" min={5} max={250} step={1} value={tex.sizeMm}
                      onChange={(e) => { const v = +e.target.value; if (v >= 5 && v <= 250) setTex({ ...tex, sizeMm: v }) }} />
                  </label>
                  <label>Palette colors: <b>{tex.paletteSize}</b>
                    <input type="range" min={2} max={16} step={1} value={tex.paletteSize}
                      onChange={(e) => setTex({ ...tex, paletteSize: +e.target.value })} />
                  </label>
                  {texInfo && <p className="note">{texInfo.tris.toLocaleString()} triangles, {texInfo.leaves.toLocaleString()} painted facets{processing ? ' (updating…)' : ''}</p>}
                  {texInfo?.warnings.map((w, i) => <p key={i} className="note">{w}</p>)}
                </div>
              )}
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
                  <button className="ghost" onClick={() => { texSeq.current++; setModel(null); setRows({}); setSource(null); setTexInfo(null); setProcessing(false) }}>Close model</button>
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
