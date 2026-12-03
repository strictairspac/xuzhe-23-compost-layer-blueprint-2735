import {
  apply, epsilon, ingredients, minimumAdditions, moistureOf, ratioOf, zero,
  type Amounts, type Material,
} from './analysis'
import type { Item, LayerPlan, PlacedLayer, Snapshot } from '../core/types'

export type LayerTarget = {
  ratioLow: number
  ratioHigh: number
  waterLow: number
  waterHigh: number
  carbonCap: number
  nitrogenCap: number
}

export type LayeringRecommendation = { itemId: string; name: string; amount: number; cap: number }
export type RecomputeResult = {
  feasible: boolean
  reason: string
  additions: Amounts | undefined
  recommendations: LayeringRecommendation[]
  projection: { ratio: number | undefined; moisture: number | undefined; weight: number }
}

export type AdjacencyIssue = { index: number; upper: string; lower: string }
export type LayerCheck = {
  passed: boolean
  ratio: number | undefined
  moisture: number | undefined
  weight: number
  issues: string[]
}

const wetThreshold = 0.6
const finishEpsilon = 1e-4

export function rateMap(items: Item[]): Map<string, Material> {
  return new Map(items.map(item => [item.id, ingredients(item)]))
}

export function isWet(moistureRate: number): boolean {
  return moistureRate > wetThreshold
}

export function targetFromRun(run: Snapshot): LayerTarget {
  const p = run.parameters
  return {
    ratioLow: Number(p.ratioLow),
    ratioHigh: Number(p.ratioHigh),
    waterLow: Number(p.waterLow) / 100,
    waterHigh: Number(p.waterHigh) / 100,
    carbonCap: Number(p.carbonCap),
    nitrogenCap: Number(p.nitrogenCap),
  }
}

/** 用试配快照里的输入记录重建逐层铺设计划：固定层按底稿顺序，两种补料始终保留为可变量（可为 0）。 */
export function buildPlan(run: Snapshot, items: Item[]): LayerPlan[] {
  const target = targetFromRun(run)
  const used = new Set(run.inputs.map(entry => entry.split(' · ').pop() as string))
  const selected = items.filter(item => used.has(item.id))
  const fixed = selected.filter(item => item.values.role === '固定层')
  const carbon = selected.find(item => item.values.role === '碳料候选')
  const nitrogen = selected.find(item => item.values.role === '氮料候选')

  const plan: LayerPlan[] = fixed.map(item => ({
    itemId: item.id,
    name: item.name,
    planned: Number(item.values.weight),
    moistureRate: ingredients(item).water,
    role: '固定层',
  }))

  const base = fixed.reduce((total, item) => apply(total, ingredients(item), Number(item.values.weight)), zero)
  const amounts = new Map<string, number>()
  if (carbon && nitrogen) {
    const carbonRate = ingredients(carbon)
    const nitrogenRate = ingredients(nitrogen)
    const carbonLimit = Math.min(Number(carbon.values.weight), target.carbonCap)
    const nitrogenLimit = Math.min(Number(nitrogen.values.weight), target.nitrogenCap)
    const rule = (formula: (material: Material) => number) => ({
      a: formula(carbonRate), b: formula(nitrogenRate), upper: -formula(base),
    })
    const solution = minimumAdditions([
      { a: -1, b: 0, upper: 0 }, { a: 1, b: 0, upper: carbonLimit },
      { a: 0, b: -1, upper: 0 }, { a: 0, b: 1, upper: nitrogenLimit },
      rule(material => target.ratioLow * material.nitrogen - material.carbon),
      rule(material => material.carbon - target.ratioHigh * material.nitrogen),
      rule(material => target.waterLow * material.weight - material.water),
      rule(material => material.water - target.waterHigh * material.weight),
    ])
    amounts.set(carbon.id, solution?.carbonStock ?? 0)
    amounts.set(nitrogen.id, solution?.nitrogenStock ?? 0)
  }
  for (const candidate of [carbon, nitrogen]) {
    if (!candidate) continue
    plan.push({
      itemId: candidate.id,
      name: candidate.name,
      planned: amounts.get(candidate.id) ?? 0,
      moistureRate: ingredients(candidate).water,
      role: candidate.values.role as string,
    })
  }
  return plan
}

/** 按已铺实称重量重算余下铺法：旧指引失效，未铺固定层仍按计划量，补料变量重新求解。 */
export function recompute(
  plan: LayerPlan[],
  placed: PlacedLayer[],
  rates: Map<string, Material>,
  target: LayerTarget,
): RecomputeResult {
  const placedIds = new Set(placed.map(layer => layer.itemId))
  let laid = zero
  for (const layer of placed) {
    const rate = rates.get(layer.itemId)
    if (rate) laid = apply(laid, rate, layer.actual)
  }

  const pending = plan.filter(layer => !placedIds.has(layer.itemId))
  const pendingFixed = pending.filter(layer => layer.role === '固定层')
  const fixedBase = pendingFixed.reduce(
    (total, layer) => apply(total, rates.get(layer.itemId) ?? zero, layer.planned),
    laid,
  )
  const base = fixedBase

  const carbonPlan = plan.find(layer => layer.role === '碳料候选')
  const nitrogenPlan = plan.find(layer => layer.role === '氮料候选')
  const cRate = carbonPlan ? rates.get(carbonPlan.itemId) : undefined
  const nRate = nitrogenPlan ? rates.get(nitrogenPlan.itemId) : undefined

  const usedCarbon = placed.filter(layer => layer.itemId === carbonPlan?.itemId).reduce((sum, layer) => sum + layer.actual, 0)
  const usedNitrogen = placed.filter(layer => layer.itemId === nitrogenPlan?.itemId).reduce((sum, layer) => sum + layer.actual, 0)
  const carbonLimit = carbonPlan ? Math.max(0, target.carbonCap - usedCarbon) : 0
  const nitrogenLimit = nitrogenPlan ? Math.max(0, target.nitrogenCap - usedNitrogen) : 0

  const recommendations: LayeringRecommendation[] = []
  let feasible = true
  let reason = ''
  let additions: Amounts | undefined

  if (cRate && nRate) {
    const rule = (formula: (material: Material) => number) => ({
      a: formula(cRate), b: formula(nRate), upper: -formula(base),
    })
    additions = minimumAdditions([
      { a: -1, b: 0, upper: 0 }, { a: 1, b: 0, upper: carbonLimit },
      { a: 0, b: -1, upper: 0 }, { a: 0, b: 1, upper: nitrogenLimit },
      rule(material => target.ratioLow * material.nitrogen - material.carbon),
      rule(material => material.carbon - target.ratioHigh * material.nitrogen),
      rule(material => target.waterLow * material.weight - material.water),
      rule(material => material.water - target.waterHigh * material.weight),
    ])
    if (!additions) {
      feasible = false
      reason = '按已铺实称重量，领料限额内凑不出同时满足碳氮比与含水率的铺法，实称记录仍保留。'
    } else {
      if (additions.carbonStock > epsilon && carbonPlan) {
        recommendations.push({ itemId: carbonPlan.itemId, name: carbonPlan.name, amount: additions.carbonStock, cap: carbonLimit })
      }
      if (additions.nitrogenStock > epsilon && nitrogenPlan) {
        recommendations.push({ itemId: nitrogenPlan.itemId, name: nitrogenPlan.name, amount: additions.nitrogenStock, cap: nitrogenLimit })
      }
    }
  } else {
    const ratio = ratioOf(base)
    const moisture = moistureOf(base)
    const ratioOk = ratio !== undefined && ratio >= target.ratioLow - finishEpsilon && ratio <= target.ratioHigh + finishEpsilon
    const moistureOk = moisture !== undefined && moisture / 100 >= target.waterLow - finishEpsilon && moisture / 100 <= target.waterHigh + finishEpsilon
    if (!ratioOk || !moistureOk) {
      feasible = false
      reason = '试配方案没有可用补料变量，余下固定层无法把指标拉回目标窗口。'
    }
  }

  let projected = base
  if (additions && cRate && nRate) {
    projected = apply(apply(base, cRate, additions.carbonStock), nRate, additions.nitrogenStock)
  }
  return {
    feasible,
    reason,
    additions,
    recommendations,
    projection: {
      ratio: ratioOf(projected),
      moisture: moistureOf(projected),
      weight: projected.weight,
    },
  }
}

/** 含水率过六成的料不能相邻。 */
export function checkAdjacency(sequence: { itemId: string; name: string; moistureRate: number }[]): AdjacencyIssue[] {
  const issues: AdjacencyIssue[] = []
  for (let index = 1; index < sequence.length; index += 1) {
    if (isWet(sequence[index - 1].moistureRate) && isWet(sequence[index].moistureRate)) {
      issues.push({ index, upper: sequence[index - 1].name, lower: sequence[index].name })
    }
  }
  return issues
}

/** 完工达标判定：实铺顺序、实称重量下的碳氮比、含水率与相邻约束。 */
export function checkFinished(
  ordered: PlacedLayer[],
  rates: Map<string, Material>,
  target: LayerTarget,
): LayerCheck {
  let mixed = zero
  for (const layer of ordered) {
    const rate = rates.get(layer.itemId)
    if (rate) mixed = apply(mixed, rate, layer.actual)
  }
  const ratio = ratioOf(mixed)
  const moisture = moistureOf(mixed)
  const issues: string[] = []
  const within = (value: number | undefined, low: number, high: number) =>
    value !== undefined && value >= low - finishEpsilon && value <= high + finishEpsilon
  const ratioOk = within(ratio, target.ratioLow, target.ratioHigh)
  const moistureOk = within(moisture, target.waterLow * 100, target.waterHigh * 100)
  if (!ratioOk) issues.push(`实铺碳氮比 ${ratio === undefined ? '无法计算' : ratio.toFixed(2) + ' : 1'} 不在目标 ${target.ratioLow}–${target.ratioHigh} : 1。`)
  if (!moistureOk) issues.push(`实铺含水率 ${moisture === undefined ? '无法计算' : moisture.toFixed(1) + '%'} 不在目标 ${(target.waterLow * 100).toFixed(1)}–${(target.waterHigh * 100).toFixed(1)}%。`)
  const adjacency = checkAdjacency(ordered.map(layer => ({ itemId: layer.itemId, name: layer.name, moistureRate: layer.moistureRate })))
  for (const issue of adjacency) {
    issues.push(`第 ${issue.index} 层与第 ${issue.index + 1} 层（${issue.upper}、${issue.lower}）含水率都超过六成，不能相邻。`)
  }
  return {
    passed: ratioOk && moistureOk && adjacency.length === 0,
    ratio,
    moisture,
    weight: mixed.weight,
    issues,
  }
}
