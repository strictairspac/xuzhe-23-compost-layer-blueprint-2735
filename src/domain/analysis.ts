import type { Finding, Item, Parameters, Result } from '../core/types'

export type Material = { weight: number; water: number; carbon: number; nitrogen: number }
type Stock = { item: Item; limit: number; rate: Material }
export type Amounts = { carbonStock: number; nitrogenStock: number }
export type Bound = { a: number; b: number; upper: number }
export const epsilon = 1e-8

export const zero: Material = { weight: 0, water: 0, carbon: 0, nitrogen: 0 }

export function ingredients(item: Item): Material {
  const water = Number(item.values.water) / 100
  return {
    weight: 1, water,
    carbon: (1 - water) * Number(item.values.carbon) / 100,
    nitrogen: (1 - water) * Number(item.values.nitrogen) / 100,
  }
}

export function apply(sum: Material, rate: Material, weight: number): Material {
  return {
    weight: sum.weight + weight,
    water: sum.water + rate.water * weight,
    carbon: sum.carbon + rate.carbon * weight,
    nitrogen: sum.nitrogen + rate.nitrogen * weight,
  }
}

export function minimumAdditions(bounds: Bound[]): Amounts | undefined {
  let best: Amounts | undefined
  let bestWeight = Infinity
  for (const [index, first] of bounds.entries()) {
    for (const second of bounds.slice(index + 1)) {
      const det = first.a * second.b - first.b * second.a
      if (Math.abs(det) <= 1e-12) continue
      const x = (first.upper * second.b - first.b * second.upper) / det
      const y = (first.a * second.upper - first.upper * second.a) / det
      if (!bounds.every(bound => bound.a * x + bound.b * y <= bound.upper + epsilon)) continue
      const carbonStock = Math.max(0, x)
      const nitrogenStock = Math.max(0, y)
      const weight = carbonStock + nitrogenStock
      if (weight > bestWeight + epsilon || (Math.abs(weight - bestWeight) <= epsilon && best && carbonStock >= best.carbonStock)) continue
      best = { carbonStock, nitrogenStock }
      bestWeight = weight
    }
  }
  return best
}

function amount(value: number): string {
  return `${Number(value.toFixed(3))} kg`
}

export function ratioOf(state: Material): number | undefined {
  return state.nitrogen > 0 ? state.carbon / state.nitrogen : undefined
}

export function moistureOf(state: Material): number | undefined {
  return state.weight > 0 ? state.water / state.weight * 100 : undefined
}

export function evaluate(items: Item[], p: Parameters): Result {
  const ratioLow = Number(p.ratioLow)
  const ratioHigh = Number(p.ratioHigh)
  const waterLow = Number(p.waterLow) / 100
  const waterHigh = Number(p.waterHigh) / 100
  const carbonCap = Number(p.carbonCap)
  const nitrogenCap = Number(p.nitrogenCap)
  const pool = items.filter(item => item.values.role === '固定层')
  const carbonCandidates = items.filter(item => item.values.role === '碳料候选')
  const nitrogenCandidates = items.filter(item => item.values.role === '氮料候选')
  const base = pool.reduce((total, item) => apply(total, ingredients(item), Number(item.values.weight)), zero)

  const blank = (headline: string, summary: string): Result => ({
    headline, summary, metrics: [], findings: [],
    plot: { title: '固定层与添加料称量', unit: 'kg', variant: 'stack', marks: [] },
  })
  if (!(ratioLow > 0 && ratioHigh >= ratioLow && waterLow >= 0 && waterHigh <= 1 && waterHigh >= waterLow
      && carbonCap >= 0 && nitrogenCap >= 0)) {
    return blank('请核对试配上下限', '碳氮比与含水率的下限须小于或等于上限，领料限额不得为负。')
  }
  if (!items.every(item => {
    const rate = ingredients(item)
    return Number(item.values.weight) >= 0 && rate.water >= 0 && rate.water <= 1
      && rate.carbon >= 0 && rate.nitrogen >= 0 && rate.carbon + rate.nitrogen <= 1 - rate.water + epsilon
  })) {
    return blank('请核对材料成分', '湿重和各项比例须有效，干基碳氮总量不能超过干物质。')
  }
  if (!(base.weight > 0 && base.nitrogen > 0)) {
    return blank('请补录有氮的固定层', '当前基料无法计算干基碳氮比，需要至少一笔有湿重和氮含量的固定层。')
  }
  if (carbonCandidates.length !== 1 || nitrogenCandidates.length !== 1) {
    return blank('请选择两种备选料', '各保留一种碳料和氮料候选，以便明确两个称量变量。')
  }
  const makeStock = (item: Item, max: number): Stock => ({
    item, rate: ingredients(item), limit: Math.min(Number(item.values.weight), max),
  })
  const [carbonItem] = carbonCandidates
  const [nitrogenItem] = nitrogenCandidates
  if (!carbonItem || !nitrogenItem) return blank('请选择两种备选料', '各保留一种碳料和氮料候选。')
  const carbon = makeStock(carbonItem, carbonCap)
  const nitrogen = makeStock(nitrogenItem, nitrogenCap)
  const rule = (formula: (material: Material) => number): Bound => ({
    a: formula(carbon.rate), b: formula(nitrogen.rate), upper: -formula(base),
  })
  const bounds: Bound[] = [
    { a: -1, b: 0, upper: 0 }, { a: 1, b: 0, upper: carbon.limit },
    { a: 0, b: -1, upper: 0 }, { a: 0, b: 1, upper: nitrogen.limit },
    rule(material => ratioLow * material.nitrogen - material.carbon),
    rule(material => material.carbon - ratioHigh * material.nitrogen),
    rule(material => waterLow * material.weight - material.water),
    rule(material => material.water - waterHigh * material.weight),
  ]
  const solution = minimumAdditions(bounds)
  const mixed = solution ? apply(apply(base, carbon.rate, solution.carbonStock), nitrogen.rate, solution.nitrogenStock) : base
  const ratio = ratioOf(mixed)
  const moisture = moistureOf(mixed)
  const fixedFindings: Finding[] = pool.map(item => {
    const weight = Number(item.values.weight)
    const rate = ingredients(item)
    return {
      id: item.id, title: item.name, value: amount(weight),
      detail: `固定层，含水 ${amount(weight * rate.water)}，干物质 ${amount(weight * (1 - rate.water))}。`,
      tone: 'neutral',
    }
  })
  const stocks = [{ stock: carbon, value: solution?.carbonStock }, { stock: nitrogen, value: solution?.nitrogenStock }]
  const stockFindings: Finding[] = stocks.map(({ stock, value }) => ({
    id: stock.item.id, title: stock.item.name,
    value: value === undefined ? '待重配' : amount(value),
    detail: `本轮上限 ${amount(stock.limit)}，每 kg 湿料含水 ${amount(stock.rate.water)}。`,
    tone: value === undefined ? 'warn' : 'good',
  }))
  return {
    headline: solution ? '已找到最低加料量' : '领料限额下无可行组合',
    summary: solution ? `需增称 ${amount(mixed.weight - base.weight)}，添加后总湿重 ${amount(mixed.weight)}。称量显示保留三位小数，现场可按秤分度复核。`
      : '需调整领料限额或重新核对样本窗口。下列指标显示原固定层，未计入备选料。',
    metrics: [
      { label: '干基碳氮比', value: ratio === undefined ? '—' : `${ratio.toFixed(2)} : 1`, detail: `目标 ${ratioLow}–${ratioHigh} : 1` },
      { label: '湿基含水率', value: moisture === undefined ? '—' : `${moisture.toFixed(1)}%`, detail: `目标 ${Number(p.waterLow)}–${Number(p.waterHigh)}%` },
      { label: '总湿重', value: amount(mixed.weight), detail: `固定层 ${amount(base.weight)}` },
    ],
    findings: [...stockFindings, ...fixedFindings],
    plot: {
      title: '固定层与添加料称量', unit: 'kg', variant: 'stack',
      marks: [
        ...pool.map(item => ({ label: item.name, value: Number(item.values.weight), group: '固定层' })),
        ...stocks.map(({ stock, value }) => ({ label: stock.item.name, value: value ?? 0, limit: stock.limit, group: '补料' })),
      ],
    },
  }
}
