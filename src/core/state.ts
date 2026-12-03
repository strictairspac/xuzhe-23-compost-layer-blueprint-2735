import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { buildPlan, checkFinished, rateMap, targetFromRun } from '../domain/layering'
import { validateFields } from './validation'
import type { Item, LayeringSession, Parameters, PlacedLayer, Role, Snapshot, State } from './types'

export function createWorkspace() {
  let current: State = readState()
    ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], sessions: [], role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function sessionOf(runId: string): LayeringSession | undefined {
    return current.sessions.find(session => session.runId === runId)
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    startLayering(runId: string) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (sessionOf(runId)) return '这份演算已开始逐层称量。'
      const run = current.runs.find(entry => entry.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      const plan = buildPlan(run, current.items)
      if (!plan.length) return '演算输入里没有可铺的材料层。'
      const session: LayeringSession = {
        id: crypto.randomUUID(),
        runId,
        at: new Date().toISOString(),
        plan,
        sequence: plan.map(layer => layer.itemId),
        placed: [],
        status: 'active',
      }
      return commit({ ...current, sessions: [session, ...current.sessions] })
    },
    confirmLayer(runId: string, itemId: string, actual: number) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const session = sessionOf(runId)
      if (!session) return '请先开始逐层称量。'
      if (session.status !== 'active') return '本单逐层称量已结束，实称记录已保留。'
      if (session.placed.some(layer => layer.itemId === itemId)) return '这一层已经确认，铺好的层留在原地不能重称。'
      const nextIndex = session.placed.length
      if (session.sequence[nextIndex] !== itemId) return '请按当前铺法顺序确认下一层。'
      const layer = session.plan.find(entry => entry.itemId === itemId)
      if (!layer) return '铺法里找不到这层材料。'
      if (!Number.isFinite(actual) || actual < 0) return '请填写不小于 0 的实际重量。'
      const placedLayer: PlacedLayer = {
        itemId,
        name: layer.name,
        planned: layer.planned,
        actual,
        moistureRate: layer.moistureRate,
        at: new Date().toISOString(),
      }
      const sessions = current.sessions.map(entry =>
        entry.runId === runId ? { ...entry, placed: [...entry.placed, placedLayer] } : entry,
      )
      return commit({ ...current, sessions })
    },
    reorderPending(runId: string, order: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const session = sessionOf(runId)
      if (!session || session.status !== 'active') return '当前不能调整铺法顺序。'
      const locked = session.sequence.slice(0, session.placed.length)
      const pending = session.sequence.slice(session.placed.length)
      const sameSet = pending.length === order.length && order.every(id => pending.includes(id))
      if (!sameSet) return '只能调整还没铺的层，铺好的层留在原地。'
      const sessions = current.sessions.map(entry =>
        entry.runId === runId ? { ...entry, sequence: [...locked, ...order] } : entry,
      )
      return commit({ ...current, sessions })
    },
    finishLayering(runId: string) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const session = sessionOf(runId)
      if (!session) return '请先开始逐层称量。'
      if (session.status !== 'active') return '本单逐层称量已结束。'
      if (session.placed.length !== session.plan.length) return '还有材料层没有实称确认。'
      const run = current.runs.find(entry => entry.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      const rates = rateMap(current.items)
      const ordered = session.sequence
        .map(itemId => session.placed.find(layer => layer.itemId === itemId))
        .filter((layer): layer is PlacedLayer => Boolean(layer))
      const check = checkFinished(ordered, rates, targetFromRun(run))
      const sessions = current.sessions.map(entry =>
        entry.runId === runId
          ? { ...entry, status: 'complete' as const, finishedAt: new Date().toISOString(), passed: check.passed }
          : entry,
      )
      return commit({ ...current, sessions })
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(entry => entry.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const session = sessionOf(runId)
      if (!session || session.status !== 'complete') return '逐层称量尚未完工，不能签发交接凭证。'
      if (!session.passed) return '实铺指标未达试配目标或存在相邻高湿层，达标后才能签发。'
      const layers = session.sequence
        .map(itemId => session.placed.find(layer => layer.itemId === itemId))
        .filter((layer): layer is PlacedLayer => Boolean(layer))
      const handoffs = [{
        runId,
        at: new Date().toISOString(),
        note: note.trim(),
        layers,
        passed: true,
      }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
