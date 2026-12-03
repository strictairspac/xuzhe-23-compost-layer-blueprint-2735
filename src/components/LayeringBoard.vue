<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useWorkspace, workspace } from '../store'
import { checkAdjacency, checkFinished, isWet, rateMap, recompute, targetFromRun } from '../domain/layering'
import { rowTime } from '../core/workspace'
import type { LayerPlan } from '../core/types'

const props = defineProps<{ runId: string }>()
const app = useWorkspace()
const draft = ref('')
const error = ref('')

const session = computed(() => app.state.sessions.find(entry => entry.runId === props.runId))
const run = computed(() => app.state.runs.find(entry => entry.id === props.runId))
const target = computed(() => (run.value ? targetFromRun(run.value) : undefined))
const rates = computed(() => rateMap(app.state.items))
const canEdit = computed(() => app.state.role !== 'reader')

const planById = computed(() => new Map((session.value?.plan ?? []).map(layer => [layer.itemId, layer])))
const placedById = computed(() => new Map((session.value?.placed ?? []).map(layer => [layer.itemId, layer])))

const rows = computed(() => {
  const current = session.value
  if (!current) return []
  return current.sequence.map((itemId, index) => {
    const plan = planById.value.get(itemId) as LayerPlan
    const placed = placedById.value.get(itemId)
    return {
      itemId,
      index,
      plan,
      placed,
      isPlaced: index < current.placed.length,
      isNext: index === current.placed.length,
      wet: isWet(plan.moistureRate),
      pendingIndex: index - current.placed.length,
    }
  })
})

const pendingRows = computed(() => rows.value.filter(row => !row.isPlaced))
const recalculation = computed(() => {
  const current = session.value
  if (!current || !target.value) return undefined
  return recompute(current.plan, current.placed, rates.value, target.value)
})

const adjacency = computed(() => {
  const current = session.value
  if (!current) return []
  return checkAdjacency(current.sequence.map(itemId => {
    const layer = planById.value.get(itemId) as LayerPlan
    return { itemId, name: layer.name, moistureRate: layer.moistureRate }
  }))
})

const finishCheck = computed(() => {
  const current = session.value
  if (!current || current.status !== 'complete' || !target.value) return undefined
  const ordered = current.sequence
    .map(itemId => placedById.value.get(itemId))
    .filter((layer): layer is NonNullable<typeof layer> => Boolean(layer))
  return checkFinished(ordered, rates.value, target.value)
})

const nextRow = computed(() => rows.value.find(row => row.isNext))
const nextItemId = computed(() => nextRow.value?.itemId ?? '')

watch(() => props.runId, () => { draft.value = ''; error.value = '' })
watch(nextItemId, itemId => {
  if (!itemId || !session.value) return
  const plan = planById.value.get(itemId)
  if (!plan) return
  const guide = recommended(itemId)
  draft.value = String(Number((guide ?? plan.planned).toFixed(3)))
})

function kg(value: number): string {
  return `${Number(value.toFixed(3))} kg`
}
function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}
function recommended(itemId: string): number | undefined {
  return recalculation.value?.recommendations.find(entry => entry.itemId === itemId)?.amount
}
function start() {
  error.value = workspace.startLayering(props.runId)
}
function confirmNext(itemId: string) {
  const value = Number(draft.value)
  const message = workspace.confirmLayer(props.runId, itemId, value)
  error.value = message
  if (!message) draft.value = ''
}
function movePending(localIndex: number, delta: -1 | 1) {
  const current = session.value
  if (!current) return
  const pending = current.sequence.slice(current.placed.length)
  const nextIndex = localIndex + delta
  if (nextIndex < 0 || nextIndex >= pending.length) return
  const next = [...pending]
  const [moved] = next.splice(localIndex, 1)
  next.splice(nextIndex, 0, moved)
  error.value = workspace.reorderPending(props.runId, next)
}
function finish() {
  error.value = workspace.finishLayering(props.runId)
}
</script>

<template>
  <section class="panel layering-board" data-testid="layering">
    <div class="actions">
      <h2>逐层称量交接</h2>
      <StatusPill v-if="session" :tone="session.status === 'complete' ? (session.passed ? 'good' : 'warn') : 'neutral'">
        {{ session.status === 'complete' ? (session.passed ? '完工达标' : '完工未达标') : `已铺 ${session.placed.length} / ${session.plan.length} 层` }}
      </StatusPill>
    </div>

    <template v-if="!session">
      <p>按试配铺法逐层记录秤上实称重量。铺好的层留在原地锁定，没铺的层可以调整先后顺序；每层确认后都会按已铺重量重算余下铺法。</p>
      <div class="actions action-row">
        <AppButton primary :disabled="!canEdit" @click="start">开始逐层称量</AppButton>
      </div>
      <p v-if="!canEdit" class="muted">访客身份只能查看，请切换到录入员或复核员。</p>
    </template>

    <template v-else>
      <section class="recompute-card" :data-feasible="recalculation?.feasible !== false">
        <h3>按已铺重量重算的余下铺法</h3>
        <p v-if="recalculation?.feasible" class="muted">
          实称偏差已计入，未铺固定层仍按计划量，补料按下列重算值称量。
        </p>
        <p v-else class="feedback" role="alert">{{ recalculation?.reason }}</p>
        <ul v-if="recalculation?.recommendations.length" class="recompute-list">
          <li v-for="entry in recalculation.recommendations" :key="entry.itemId">
            <strong>{{ entry.name }}</strong>
            <span>还需称 <b>{{ kg(entry.amount) }}</b><small>剩余可领 {{ kg(entry.cap) }}</small></span>
          </li>
        </ul>
        <dl v-if="recalculation" class="mini-metrics">
          <div><dt>预计完工碳氮比</dt><dd>{{ recalculation.projection.ratio === undefined ? '—' : recalculation.projection.ratio.toFixed(2) + ' : 1' }}</dd></div>
          <div><dt>预计完工含水率</dt><dd>{{ recalculation.projection.moisture === undefined ? '—' : recalculation.projection.moisture.toFixed(1) + '%' }}</dd></div>
          <div><dt>预计总湿重</dt><dd>{{ kg(recalculation.projection.weight) }}</dd></div>
        </dl>
        <p v-if="target" class="muted target-line">
          试配目标：碳氮比 {{ target.ratioLow }}–{{ target.ratioHigh }} : 1，含水率 {{ percent(target.waterLow) }}–{{ percent(target.waterHigh) }}
        </p>
      </section>

      <section v-if="adjacency.length" class="warn-card" role="alert">
        <h3>相邻高湿层冲突</h3>
        <ul>
          <li v-for="issue in adjacency" :key="issue.index">
            第 {{ issue.index }} 层「{{ issue.upper }}」与第 {{ issue.index + 1 }} 层「{{ issue.lower }}」含水率都超过六成，不能相邻；请调整还没铺的层顺序。
          </li>
        </ul>
      </section>

      <ol class="layer-list">
        <li v-for="row in rows" :key="row.itemId" class="layer-row" :data-placed="row.isPlaced" :data-next="row.isNext" :data-wet="row.wet">
          <div class="layer-head">
            <span class="layer-index">第 {{ row.index + 1 }} 层</span>
            <strong>{{ row.plan.name }}</strong>
            <StatusPill :tone="row.wet ? 'warn' : 'neutral'">含水 {{ percent(row.plan.moistureRate) }}<template v-if="row.wet"> · 过六成</template></StatusPill>
            <small class="layer-role">{{ row.plan.role }}</small>
          </div>
          <div class="layer-body">
            <div class="layer-figures">
              <span>计划 <b>{{ kg(row.plan.planned) }}</b></span>
              <template v-if="row.placed">
                <span>实称 <b>{{ kg(row.placed.actual) }}</b></span>
                <span :class="['deviation', Math.abs(row.placed.actual - row.plan.planned) < 1e-9 ? 'flat' : 'shift']">
                  偏差 {{ kg(row.placed.actual - row.plan.planned) }}
                </span>
                <small>确认于 {{ rowTime(row.placed.at) }}</small>
              </template>
              <template v-else>
                <span>重算指引 <b>{{ recommended(row.itemId) === undefined ? kg(row.plan.planned) : kg(recommended(row.itemId)!) }}</b></span>
              </template>
            </div>
            <div class="layer-actions">
              <template v-if="!row.isPlaced">
                <div class="pending-moves">
                  <AppButton class="small-button" :disabled="!canEdit || row.pendingIndex === 0" @click="movePending(row.pendingIndex, -1)" :aria-label="'上移 ' + row.plan.name">上移</AppButton>
                  <AppButton class="small-button" :disabled="!canEdit || row.pendingIndex === pendingRows.length - 1" @click="movePending(row.pendingIndex, 1)" :aria-label="'下移 ' + row.plan.name">下移</AppButton>
                </div>
                <template v-if="row.isNext">
                  <label class="inline-weight"><span>实称重量 kg</span>
                    <input v-model="draft" type="number" min="0" step="0.01" inputmode="decimal" :disabled="!canEdit" />
                  </label>
                  <AppButton primary class="small-button" :disabled="!canEdit" @click="confirmNext(row.itemId)">确认本层</AppButton>
                </template>
                <small v-else class="muted">待铺，可换顺序</small>
              </template>
              <StatusPill v-else tone="good">已锁定</StatusPill>
            </div>
          </div>
        </li>
      </ol>

      <section v-if="finishCheck" class="finish-card" :data-passed="finishCheck.passed">
        <h3>{{ finishCheck.passed ? '实铺达标，可以签发交接凭证' : '实铺未达标，凭证暂不签发' }}</h3>
        <dl class="mini-metrics">
          <div><dt>实铺碳氮比</dt><dd>{{ finishCheck.ratio === undefined ? '—' : finishCheck.ratio.toFixed(2) + ' : 1' }}</dd></div>
          <div><dt>实铺含水率</dt><dd>{{ finishCheck.moisture === undefined ? '—' : finishCheck.moisture.toFixed(1) + '%' }}</dd></div>
          <div><dt>实铺总湿重</dt><dd>{{ kg(finishCheck.weight) }}</dd></div>
        </dl>
        <ul v-if="finishCheck.issues.length" class="issue-list">
          <li v-for="(issue, index) in finishCheck.issues" :key="index">{{ issue }}</li>
        </ul>
      </section>

      <div v-else class="actions action-row">
        <AppButton primary :disabled="!canEdit || session.placed.length !== session.plan.length" @click="finish">
          {{ session.placed.length === session.plan.length ? '完工核验' : `还剩 ${session.plan.length - session.placed.length} 层待称` }}
        </AppButton>
        <small class="muted">凑不出合格铺法也会保留全部实称记录，可继续调整未铺层顺序后再核验。</small>
      </div>

      <p v-if="error" class="feedback" role="alert">{{ error }}</p>
    </template>
  </section>
</template>
