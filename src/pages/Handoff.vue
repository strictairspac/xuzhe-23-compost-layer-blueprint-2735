<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import LayeringBoard from '../components/LayeringBoard.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const session = computed(() => (run.value ? app.state.sessions.find(item => item.runId === run.value?.id) : undefined))
const signed = computed(() => (run.value ? app.state.handoffs.find(item => item.runId === run.value?.id) : undefined))
const readyToSign = computed(() => session.value?.status === 'complete' && session.value.passed)

function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="逐层记录实称重量，按已铺重量重算余下铺法；完工达标后由复核员签发凭证。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : readyToSign ? 'neutral' : 'warn'">
            {{ signed ? '已签发' : readyToSign ? '可签发' : '待逐层完工' }}
          </StatusPill></div>
          <template v-if="signed">
            <p class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
            <p class="muted">凭证按实铺顺序记录 {{ signed.layers?.length ?? 0 }} 层实称重量。</p>
          </template>
          <template v-else>
            <label class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
            <p v-if="!readyToSign" class="muted">所有层实称确认、完工核验达标后才能签发；未达标或仍有冲突时按钮保持禁用。</p>
          </template>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer' || !readyToSign"
              @click="error = workspace.sign(run.id, note)">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>
      </div>
      <div class="result-stack">
        <LayeringBoard :run-id="run.id" />
        <ResultPanel :result="run.result" />
      </div>
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
