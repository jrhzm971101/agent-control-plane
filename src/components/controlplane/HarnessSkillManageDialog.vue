<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import type { TriState } from '@/api/controlplane/types';
import TriStateSelect from '@/components/ui/TriStateSelect.vue';

type JsonObject = Record<string, unknown>;

const props = defineProps<{
  modelValue: boolean;
  config: JsonObject | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  save: [value: JsonObject | null];
}>();

const form = reactive<{
  autoPromote: TriState;
  securityScan: TriState;
  draftsDir: string;
  mainDir: string;
}>({ autoPromote: null, securityScan: null, draftsDir: '', mainDir: '' });
const base = { value: {} as JsonObject };
const valid = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    base.value = { ...(props.config ?? {}) };
    form.autoPromote = triValue(base.value.autoPromote);
    form.securityScan = triValue(base.value.securityScan);
    form.draftsDir = str(base.value.draftsDir);
    form.mainDir = str(base.value.mainDir);
  },
  { immediate: true },
);

function triValue(value: unknown): TriState {
  return typeof value === 'boolean' ? value : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function submit() {
  const result = { ...base.value };
  set(result, 'autoPromote', form.autoPromote);
  set(result, 'securityScan', form.securityScan);
  set(result, 'draftsDir', form.draftsDir.trim());
  set(result, 'mainDir', form.mainDir.trim());
  emit('save', Object.keys(result).length ? result : null);
  valid.value = false;
}

function set(target: JsonObject, key: string, value: unknown) {
  if (value === null || value === '') delete target[key];
  else target[key] = value;
}
</script>

<template>
  <el-dialog v-model="valid" title="技能管理高级配置" width="620px" append-to-body>
    <AppNote>
      技能管理工具适合允许 Agent 自行起草和晋升技能的场景。普通 Agent
      不需要配置；字段留空时继续使用框架默认值。
    </AppNote>
    <el-form label-position="top" class="mt">
      <div class="f2">
        <el-form-item label="自动晋升草稿">
          <TriStateSelect v-model="form.autoPromote" />
        </el-form-item>
        <el-form-item label="安全扫描">
          <TriStateSelect v-model="form.securityScan" />
        </el-form-item>
        <el-form-item label="草稿目录">
          <el-input v-model="form.draftsDir" placeholder="例如 skills/drafts" />
        </el-form-item>
        <el-form-item label="正式目录">
          <el-input v-model="form.mainDir" placeholder="例如 skills" />
        </el-form-item>
      </div>
    </el-form>
    <template #footer>
      <el-button @click="valid = false">取消</el-button>
      <el-button type="primary" @click="submit">应用</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.f2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
@media (max-width: 640px) {
  .f2 {
    grid-template-columns: 1fr;
  }
}
</style>
