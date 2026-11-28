<script setup lang="ts">
import type { TicketDraft, TicketPriority } from '../tickets'
import { ElButton, ElDialog, ElInput, ElRadio, ElRadioGroup } from 'element-plus'
import { shallowRef, useId, useTemplateRef } from 'vue'

const emit = defineEmits<{ save: [draft: TicketDraft] }>()
const open = defineModel<boolean>({ required: true })
const fieldId = useId()
const titleInput = useTemplateRef('titleInput')
const title = shallowRef('')
const priority = shallowRef<TicketPriority>('normal')
const error = shallowRef('')

function resetForm() {
  title.value = ''
  priority.value = 'normal'
  error.value = ''
}

function save() {
  const trimmed = title.value.trim()
  if (!trimmed) {
    error.value = '请输入工单标题'
    titleInput.value?.focus()
    return
  }
  emit('save', { title: trimmed, priority: priority.value })
  open.value = false
}
</script>

<template>
  <ElDialog
    v-model="open"
    title="新建工单"
    width="min(30rem, calc(100% - 2rem))"
    :close-on-click-modal="false"
    @open="resetForm"
    @open-auto-focus="titleInput?.focus()"
  >
    <form class="ticket-form" novalidate @submit.prevent="save">
      <div class="field">
        <label :for="fieldId">工单标题（必填）</label>
        <ElInput
          :id="fieldId"
          ref="titleInput"
          v-model="title"
          name="title"
          placeholder="例如：校准会议室投影仪"
          :maxlength="60"
          required
          :aria-invalid="Boolean(error)"
          :aria-describedby="error ? `${fieldId}-error` : undefined"
          @input="error = ''"
        />
        <p :id="`${fieldId}-error`" class="error-message" aria-live="polite">
          {{ error }}
        </p>
      </div>

      <fieldset class="field">
        <legend>优先级</legend>
        <ElRadioGroup v-model="priority" name="priority" aria-label="优先级">
          <ElRadio value="normal">
            普通
          </ElRadio>
          <ElRadio value="high">
            高
          </ElRadio>
        </ElRadioGroup>
      </fieldset>

      <div class="form-actions">
        <ElButton @click="open = false">
          取消
        </ElButton>
        <ElButton type="primary" native-type="submit">
          创建工单
        </ElButton>
      </div>
    </form>
  </ElDialog>
</template>

<style scoped>
.ticket-form {
  display: grid;
  gap: 1rem;
}

.field {
  display: grid;
  gap: 0.375rem;
  margin: 0;
  padding: 0;
  border: 0;
  color: var(--ink);
}

.field label,
.field legend {
  font-weight: 600;
}

.error-message {
  color: #a32740;
}

.error-message:empty {
  display: none;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  margin-block-start: 0.5rem;
}
</style>
