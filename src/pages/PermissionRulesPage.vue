<script setup lang="ts">
/*
 * PermissionRule 页面：维护工具调用的 ALLOW / ASK / DENY 规则。
 *
 * 规则是 Tool/ToolGroup 资源级配置，不直接绑定 Agent。Agent 详情后续会展示
 * 某个 Agent 的最终权限预览；本页只负责规则本身和目标关系。
 */
import { computed, ref } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { ElMessageBox } from 'element-plus';
import {
  createPermissionRule,
  deletePermissionRule,
  listPermissionRules,
  listToolCatalog,
  listToolGroups,
  savePermissionRule,
} from '@/api/controlplane';
import type {
  PermissionBehavior,
  PermissionRuleTargetRef,
  PermissionRuleUpsert,
  PermissionRuleView,
} from '@/api/controlplane/types';
import { notifyFailure, notifySuccess } from '@/features/controlplane/feedback';
import { formatRelative } from '@/lib/format';
import { queryKeys } from '@/lib/queryKeys';
import PageHeader from '@/components/ui/PageHeader.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import FilterField from '@/components/ui/FilterField.vue';
import FilterChips from '@/components/ui/FilterChips.vue';
import TableCard from '@/components/ui/TableCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import AppBadge from '@/components/ui/AppBadge.vue';
import AppNote from '@/components/ui/AppNote.vue';

const queryClient = useQueryClient();

const { data: rules, isLoading, error } = useQuery({
  queryKey: queryKeys.permissionRules,
  queryFn: listPermissionRules,
});
const { data: tools } = useQuery({
  queryKey: queryKeys.toolCatalog,
  queryFn: listToolCatalog,
});
const { data: toolGroups } = useQuery({
  queryKey: queryKeys.toolGroups,
  queryFn: listToolGroups,
});

const keyword = ref('');
const behaviorFilter = ref<'all' | PermissionBehavior>('all');
const list = computed(() => rules.value ?? []);

const chips = computed(() => [
  { key: 'all', label: '全部', count: list.value.length },
  { key: 'ALLOW', label: '允许', count: countBehavior('ALLOW') },
  { key: 'ASK', label: '询问', count: countBehavior('ASK') },
  { key: 'DENY', label: '拒绝', count: countBehavior('DENY') },
]);

function countBehavior(behavior: PermissionBehavior): number {
  return list.value.filter((rule) => rule.behavior === behavior).length;
}

const visible = computed(() => {
  const lower = keyword.value.trim().toLowerCase();
  return list.value.filter((rule) => {
    if (behaviorFilter.value !== 'all' && rule.behavior !== behaviorFilter.value) return false;
    if (!lower) return true;
    return [
      rule.ruleKey,
      rule.displayName,
      rule.description ?? '',
      rule.ruleContent ?? '',
      ...rule.targets.map((target) => `${target.targetType} ${target.targetKey}`),
    ]
      .join(' ')
      .toLowerCase()
      .includes(lower);
  });
});

const filtered = computed(() => behaviorFilter.value !== 'all' || Boolean(keyword.value.trim()));

function resetFilters() {
  keyword.value = '';
  behaviorFilter.value = 'all';
}

function behaviorLabel(value: PermissionBehavior): string {
  if (value === 'ALLOW') return '允许';
  if (value === 'ASK') return '需要确认';
  return '拒绝';
}

function behaviorTone(value: PermissionBehavior): 'ok' | 'rw' | 'err' {
  if (value === 'ALLOW') return 'ok';
  if (value === 'ASK') return 'rw';
  return 'err';
}

function targetText(rule: PermissionRuleView): string {
  return rule.targets
    .map((target) => `${target.targetType === 'TOOL' ? '工具' : '工具组'} ${target.targetKey}`)
    .join('、');
}

// ==================== 编辑 ====================

interface FormState {
  ruleKey: string;
  displayName: string;
  description: string;
  behavior: PermissionBehavior;
  ruleContent: string;
  enabled: boolean;
  toolTargets: string[];
  groupTargets: string[];
}

function blankForm(): FormState {
  return {
    ruleKey: '',
    displayName: '',
    description: '',
    behavior: 'ASK',
    ruleContent: '',
    enabled: true,
    toolTargets: [],
    groupTargets: [],
  };
}

const dialogOpen = ref(false);
const editingKey = ref<string | null>(null);
const form = ref<FormState>(blankForm());
const formError = ref('');

function openCreate() {
  editingKey.value = null;
  form.value = blankForm();
  formError.value = '';
  dialogOpen.value = true;
}

function openEdit(rule: PermissionRuleView) {
  editingKey.value = rule.ruleKey;
  form.value = {
    ruleKey: rule.ruleKey,
    displayName: rule.displayName,
    description: rule.description ?? '',
    behavior: rule.behavior,
    ruleContent: rule.ruleContent ?? '',
    enabled: rule.enabled,
    toolTargets: rule.targets
      .filter((target) => target.targetType === 'TOOL')
      .map((target) => target.targetKey),
    groupTargets: rule.targets
      .filter((target) => target.targetType === 'TOOL_GROUP')
      .map((target) => target.targetKey),
  };
  formError.value = '';
  dialogOpen.value = true;
}

const toolOptions = computed(() =>
  (tools.value ?? []).map((tool) => ({
    value: tool.name,
    label: tool.name,
    note: tool.beanName,
  })),
);

const groupOptions = computed(() =>
  (toolGroups.value ?? []).map((group) => ({
    value: group.groupKey,
    label: group.displayName,
    note: `${group.groupKey} · ${group.skillName}`,
    disabled: !group.enabled,
  })),
);

const problems = computed(() => {
  const result: string[] = [];
  const key = form.value.ruleKey.trim();
  if (!key) result.push('rule-key 不能为空');
  else if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) {
    result.push('rule-key 只允许字母、数字、下划线、连字符，最长 128 位');
  }
  if (!form.value.displayName.trim()) result.push('展示名不能为空');
  if (form.value.toolTargets.length === 0 && form.value.groupTargets.length === 0) {
    result.push('至少绑定一个工具或工具组');
  }
  if (form.value.groupTargets.length > 0 && form.value.ruleContent.trim()) {
    result.push('包含工具组目标时不能配置参数匹配内容');
  }
  return result;
});

function targets(): PermissionRuleTargetRef[] {
  return [
    ...form.value.toolTargets.map((targetKey) => ({ targetType: 'TOOL' as const, targetKey })),
    ...form.value.groupTargets.map((targetKey) => ({
      targetType: 'TOOL_GROUP' as const,
      targetKey,
    })),
  ];
}

function payload(): PermissionRuleUpsert {
  return {
    ruleKey: form.value.ruleKey.trim(),
    displayName: form.value.displayName.trim(),
    description: form.value.description.trim() || null,
    behavior: form.value.behavior,
    ruleContent: form.value.ruleContent.trim() || null,
    enabled: form.value.enabled,
    targets: targets(),
  };
}

const saveMutation = useMutation({
  mutationFn: () => {
    const body = payload();
    return editingKey.value
      ? savePermissionRule(editingKey.value, body)
      : createPermissionRule(body);
  },
  onSuccess: (saved) => {
    dialogOpen.value = false;
    void queryClient.invalidateQueries({ queryKey: queryKeys.permissionRules });
    void queryClient.invalidateQueries({ queryKey: queryKeys.permissionRule(saved.ruleKey) });
    // Agent 的 PermissionContext 已由后端自动重载；同步失效列表、详情和权限预览缓存。
    void queryClient.invalidateQueries({ queryKey: queryKeys.agents });
    notifySuccess(editingKey.value ? '权限规则已保存' : '权限规则已创建');
  },
  onError: (err) => {
    formError.value = err instanceof Error ? err.message : String(err);
    notifyFailure(err, '保存权限规则失败');
  },
});

const deleteMutation = useMutation({
  mutationFn: (ruleKey: string) => deletePermissionRule(ruleKey),
  onSuccess: () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.permissionRules });
    void queryClient.invalidateQueries({ queryKey: queryKeys.agents });
    notifySuccess('权限规则已删除');
  },
  onError: (err) => notifyFailure(err, '删除权限规则失败'),
});

async function confirmDelete(rule: PermissionRuleView) {
  try {
    await ElMessageBox.confirm(
      `删除权限规则「${rule.displayName}」？目标关系会一并删除。`,
      '删除权限规则',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
      },
    );
  } catch {
    return;
  }
  deleteMutation.mutate(rule.ruleKey);
}
</script>

<template>
  <PageHeader
    title="权限规则"
    subtitle="定义工具调用的默认决策：允许、询问或拒绝。规则作用于 Tool/ToolGroup，不直接绑定 Agent。"
  >
    <template #actions>
      <el-button type="primary" @click="openCreate">+ 新建规则</el-button>
    </template>
  </PageHeader>

  <FilterBar :result="{ count: visible.length, total: list.length, noun: '条权限规则' }">
    <template #chips>
      <FilterChips v-model="behaviorFilter" :items="chips" />
    </template>
    <FilterField label="关键字" width="300px">
      <el-input v-model="keyword" placeholder="规则名 / 目标 / rule-content" clearable />
    </FilterField>
    <template #actions>
      <el-button :disabled="!filtered" @click="resetFilters">重置</el-button>
    </template>
  </FilterBar>

  <TableCard :loading="isLoading">
    <EmptyState v-if="error" title="读不到权限规则" :hint="(error as Error).message" />
    <EmptyState
      v-else-if="visible.length === 0"
      :title="list.length === 0 ? '还没有权限规则' : '没有符合条件的权限规则'"
    >
      <template #action>
        <el-button v-if="list.length === 0" type="primary" @click="openCreate">+ 新建规则</el-button>
        <el-button v-else @click="resetFilters">重置筛选</el-button>
      </template>
    </EmptyState>
    <el-table v-else :data="visible" row-key="ruleKey">
      <el-table-column label="规则" min-width="240">
        <template #default="{ row }">
          <div class="rule-name">
            <b>{{ row.displayName }}</b>
            <span class="mono muted">{{ row.ruleKey }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="行为" width="120">
        <template #default="{ row }">
          <AppBadge :variant="behaviorTone(row.behavior)">
            {{ behaviorLabel(row.behavior) }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="目标" min-width="300">
        <template #default="{ row }">
          <span :title="targetText(row)">{{ targetText(row) || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="参数匹配" min-width="220">
        <template #default="{ row }">
          <span v-if="row.ruleContent" class="mono content">{{ row.ruleContent }}</span>
          <span v-else class="muted">所有调用</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <AppBadge :variant="row.enabled ? 'ok' : 'off'">
            {{ row.enabled ? '启用' : '停用' }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="最近修改" width="120">
        <template #default="{ row }">
          <span class="muted">{{ formatRelative(row.updatedAtMs) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="140" align="right">
        <template #default="{ row }">
          <el-button text size="small" @click="openEdit(row)">编辑</el-button>
          <el-button text size="small" type="danger" @click="confirmDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </TableCard>

  <el-dialog
    v-model="dialogOpen"
    :title="editingKey ? '编辑权限规则' : '新建权限规则'"
    width="min(780px, calc(100vw - 32px))"
    destroy-on-close
    :close-on-click-modal="false"
  >
    <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
    <el-form label-position="top" @submit.prevent>
      <div class="form-2col">
        <el-form-item label="rule-key" required>
          <el-input
            v-model="form.ruleKey"
            class="mono"
            placeholder="例如 deny-prod-delete"
            :disabled="Boolean(editingKey)"
          />
          <div class="field-help">创建后不可修改。</div>
        </el-form-item>
        <el-form-item label="展示名" required>
          <el-input v-model="form.displayName" placeholder="例如 禁止生产环境删除" />
        </el-form-item>
      </div>

      <el-form-item label="说明">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="2"
          resize="vertical"
          placeholder="说明规则用途、影响范围和风险"
        />
      </el-form-item>

      <div class="form-2col">
        <el-form-item label="决策行为" required>
          <el-select v-model="form.behavior" style="width: 100%">
            <el-option label="允许（ALLOW）" value="ALLOW" />
            <el-option label="需要确认（ASK）" value="ASK" />
            <el-option label="拒绝（DENY）" value="DENY" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-switch v-model="form.enabled" active-text="启用" inactive-text="停用" />
        </el-form-item>
      </div>

      <el-form-item label="绑定工具">
        <el-select
          v-model="form.toolTargets"
          multiple
          filterable
          clearable
          placeholder="选择一个或多个模型侧工具名"
          style="width: 100%"
        >
          <el-option
            v-for="item in toolOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          >
            <span class="option-row">
              <span>{{ item.label }}</span>
              <span class="spacer" />
              <span class="hint mono option-note">{{ item.note }}</span>
            </span>
          </el-option>
        </el-select>
      </el-form-item>

      <el-form-item label="绑定工具组">
        <el-select
          v-model="form.groupTargets"
          multiple
          filterable
          clearable
          placeholder="选择一个或多个工具组"
          style="width: 100%"
        >
          <el-option
            v-for="item in groupOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
            :disabled="item.disabled"
          >
            <span class="option-row">
              <span>{{ item.label }}</span>
              <span class="spacer" />
              <span class="hint mono option-note">{{ item.note }}</span>
            </span>
          </el-option>
        </el-select>
      </el-form-item>

      <el-form-item label="参数匹配内容（rule-content）">
        <el-input
          v-model="form.ruleContent"
          type="textarea"
          :rows="4"
          resize="vertical"
          :disabled="form.groupTargets.length > 0"
          placeholder="留空表示匹配该目标的全部调用"
        />
        <div class="field-help">
          参数级匹配只允许绑定具体工具；包含工具组时必须留空。
        </div>
      </el-form-item>

      <AppNote>
        规则是全局资源级配置。当前页面负责配置与校验，运行期 PermissionContext 编译将在下一阶段接入。
      </AppNote>

      <ul v-if="problems.length > 0" class="problems" role="alert">
        <li v-for="item in problems" :key="item">{{ item }}</li>
      </ul>
    </el-form>

    <template #footer>
      <el-button @click="dialogOpen = false">取消</el-button>
      <el-button
        type="primary"
        :loading="saveMutation.isPending.value"
        :disabled="problems.length > 0"
        @click="saveMutation.mutate()"
      >
        {{ editingKey ? '保存' : '创建' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.rule-name {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.rule-name b {
  color: var(--t1);
  font-size: 14px;
  font-weight: 600;
}
.content {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.form-2col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--s4);
}
.field-help {
  margin-top: 5px;
  color: var(--t3);
  font-size: 12px;
  line-height: 1.5;
}
.option-row {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}
.option-note {
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.form-error,
.problems {
  margin: 0 0 var(--s4);
  padding: 10px 12px 10px 30px;
  border: 1px solid color-mix(in srgb, var(--red) 35%, var(--bd));
  border-radius: var(--r-md);
  background: color-mix(in srgb, var(--red) 6%, var(--panel));
  color: var(--red);
  font-size: 13px;
  line-height: 1.7;
}
.problems {
  margin-top: var(--s3);
}
@media (max-width: 900px) {
  .form-2col {
    grid-template-columns: 1fr;
  }
}
</style>
