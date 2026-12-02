import tableJson from '../assets/recipes.json'
import { deltaE00, hexToLab, linToHex, linToLab, type Lab, type RGB } from './color'
import type { ColorAssignment, Recipe } from './types'

interface TableRecipe { c: number[]; r: number[]; lin: number[][] }
interface Table {
  version: string
  filaments: { slot: number; name: string; hex: string }[]
  angles_deg: number[]
  recipes: TableRecipe[]
}
export const table = tableJson as unknown as Table
export const TABLE_VERSION = table.version.trim()
export const FILAMENTS = table.filaments
export const OUT_OF_REACH = 6
const BLACK_SLOT = 4

interface Entry { recipe: Recipe; lin: RGB[]; lab90: Lab; black: number; colored: boolean }

// angles descending in table (90..10); keep ascending arrays for interpolation
const angles = [...table.angles_deg].reverse()
const entries: Entry[] = table.recipes.map((t) => {
  const lin = [...t.lin].reverse() as RGB[]
  const bi = t.c.indexOf(BLACK_SLOT)
  return {
    recipe: { slots: t.c.slice(), ratios: t.r.slice() },
    lin,
    lab90: linToLab(lin[lin.length - 1]),
    black: bi >= 0 ? t.r[bi] : 0,
    colored: t.c.some((c: number) => c <= 3),
  }
})

function interp(lin: RGB[], angleDeg: number): RGB {
  const a = Math.min(90, Math.max(10, angleDeg))
  let i = 0
  while (i < angles.length - 2 && a > angles[i + 1]) i++
  const t = (a - angles[i]) / (angles[i + 1] - angles[i])
  const p = lin[i], q = lin[i + 1]
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]
}

const sameRecipe = (a: Recipe, b: Recipe) =>
  a.slots.length === b.slots.length &&
  a.slots.every((s, i) => s === b.slots[i] && Math.abs(a.ratios[i] - b.ratios[i]) < 1e-6)

function find(recipe: Recipe): Entry | undefined {
  return entries.find((e) => sameRecipe(e.recipe, recipe))
}

/** Predicted linear-light sRGB of a recipe at a surface angle (deg from horizontal, clamped to [10,90]). */
export function predictedLin(recipe: Recipe, angleDeg: number): RGB {
  const e = find(recipe)
  if (!e) throw new Error('recipe not in table: ' + JSON.stringify(recipe))
  return interp(e.lin, effectiveAngle(angleDeg))
}

// Calibration check (Dec 2026): 45° roofs looked the same color as vertical walls, although the
// simulation predicted a visible shift. Until roofs are measured properly, treat every face
// steeper than 30° as a wall and only blend toward the flat-top prediction below that.
export function effectiveAngle(angleDeg: number): number {
  if (angleDeg >= 30) return 90
  if (angleDeg <= 10) return 10
  return 10 + (angleDeg - 10) / 20 * 80
}

export function previewHex(recipe: Recipe): string {
  return linToHex(predictedLin(recipe, 90))
}

// Black in colored (C/M/Y) mixes is predicted poorly (calibration check, Dec 2026: 5% K mixes
// printed neutral where the model expected blue/green), so by default it is only used for
// grays and near-blacks (K, K+W), which the model predicts well. maxBlack applies when enabled.
export interface OptimizerParams { maxBlack: number; simplicityPenalty: number; blackInColors: boolean }
export const DEFAULT_PARAMS: OptimizerParams = { maxBlack: 0.05, simplicityPenalty: 1.0, blackInColors: false }

export interface Scored { recipe: Recipe; cost: number; de: number; previewHex: string }
export interface OptimizeResult { best: Scored; alternatives: Scored[]; outOfReach: boolean }

/** `alternatives` has up to 12 distinct entries ranked by cost; alternatives[0] is `best`. */
export function optimizeColor(targetHex: string, params: Partial<OptimizerParams> = {}): OptimizeResult {
  const { maxBlack, simplicityPenalty, blackInColors } = { ...DEFAULT_PARAMS, ...params }
  const target = hexToLab(targetHex)
  const scored = entries.map((e) => {
    const de = deltaE00(target, e.lab90)
    const cost = de + simplicityPenalty * (e.recipe.slots.length - 1) + (e.black > 0 && e.colored && (!blackInColors || e.black > maxBlack + 1e-9) ? 1e3 : 0)
    return { e, de, cost }
  })
  scored.sort((a, b) => a.cost - b.cost)
  const picked: typeof scored = []
  for (const s of scored) {
    if (picked.length >= 12) break
    if (picked.every((p) => deltaE00(p.e.lab90, s.e.lab90) >= 0.75)) picked.push(s)
  }
  const out: Scored[] = picked.map((s) => ({
    recipe: s.e.recipe, cost: s.cost, de: s.de, previewHex: linToHex(s.e.lin[s.e.lin.length - 1]),
  }))
  return { best: out[0], alternatives: out, outOfReach: out[0].de > OUT_OF_REACH }
}

export function assignmentFor(sourceExtruder: number, recipe: Recipe): ColorAssignment {
  return { sourceExtruder, recipe, previewHex: previewHex(recipe) }
}

export function optimizeAll(
  targets: { sourceExtruder: number; hex: string }[],
  params: Partial<OptimizerParams> = {},
): (ColorAssignment & { de: number; outOfReach: boolean })[] {
  return targets.map((t) => {
    const r = optimizeColor(t.hex, params)
    return { ...assignmentFor(t.sourceExtruder, r.best.recipe), de: r.best.de, outOfReach: r.outOfReach }
  })
}

export function recipeText(recipe: Recipe): string {
  const names = ['', 'C', 'M', 'Y', 'K', 'W']
  return recipe.slots.map((s, i) => `${names[s]} ${Math.round(recipe.ratios[i] * 100)}%`).join(' · ')
}

export function deltaToHex(targetHex: string, recipe: Recipe): number {
  return deltaE00(hexToLab(targetHex), linToLab(predictedLin(recipe, 90)))
}
