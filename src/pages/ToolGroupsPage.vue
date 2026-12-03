<script setup lang="ts">
/*
 * 工具组页面：把一组 Spring 工具作为可复用能力绑定给 Agent。
 *
 * <p>工具组页面只负责组本身与组成员，不维护 Agent 绑定。Agent 可以直接挂工具，
 * 也可以在 Agent 新建/详情页选择工具组；装配时两条入口取并集。
 */
import { computed, ref } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { ElMessageBox } from 'element-plus';
import {
  createToolGroup,
  deleteToolGroup,
  listPermissionRules,
  listSkills,
  listToolCatalog,
  listToolGroups,
  saveToolGroup,
} from '@/api/controlplane';
import type { PermissionRuleView, ToolGroupUpsert, ToolGroupView } from '@/api/controlplane/types';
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

const { data: groups, isLoading, error } = useQuery({
  queryKey: queryKeys.toolGroups,
  queryFn: listToolGroups,
});

const { data: tools } = useQuery({
  queryKey: queryKeys.toolCatalog,
  queryFn: listToolCatalog,
});

const { data: skills } = useQuery({
  queryKey: queryKeys.skills,
  queryFn: listSkills,
});
const { data: permissionRules } = useQuery({
  queryKey: queryKeys.permissionRules,
  queryFn: listPermissionRules,
});

const list = computed(() => groups.value ?? []);

const keyword = ref('');
const state = ref<'all' | 'enabled' | 'disabled'>('all');

const chips = computed(() => [
  { key: 'all', label: '全部', count: list.value.length },
  { key: 'enabled', label: '启用', count: list.value.filter((row) => row.enabled).length },
  { key: 'disabled', label: '停用', count: list.value.filter((row) => !row.enabled).length },
]);

const visible = computed(() => {
  const lower = keyword.value.trim().toLowerCase();
  return list.value.filter((row) => {
    if (state.value === 'enabled' && !row.enabled) return false;
    if (state.value === 'disabled' && row.enabled) return false;
    if (!lower) return true;
    return [
      row.groupKey,
      row.displayName,
      row.description ?? '',
      ...row.tools.map((tool) => `${tool.toolName} ${tool.beanName}`),
      ...affectedRulesOfGroup(row).map((entry) => `${entry.rule.displayName} ${entry.source}`),
    ]
      .join(' ')
      .toLowerCase()
      .includes(lower);
  });
});

const filtered = computed(() => state.value !== 'all' || keyword.value.trim().length > 0);

function resetFilters() {
  keyword.value = '';
  state.value = 'all';
}

// ==================== 编辑 ====================

interface FormState {
  groupKey: string;
  displayName: string;
  description: string;
  skillName: string;
  enabled: boolean;
  toolBeanNames: string[];
}

function blankForm(): FormState {
  return {
    groupKey: '',
    displayName: '',
    description: '',
    skillName: '',
    enabled: true,
    toolBeanNames: [],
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

function openEdit(row: ToolGroupView) {
  editingKey.value = row.groupKey;
  form.value = {
    groupKey: row.groupKey,
    displayName: row.displayName,
    description: row.description ?? '',
    skillName: row.skillName,
    enabled: row.enabled,
    toolBeanNames: row.tools.map((tool) => tool.beanName),
  };
  formError.value = '';
  dialogOpen.value = true;
}

const toolOptions = computed(() =>
  (tools.value ?? []).map((tool) => ({
    value: tool.beanName,
    label: `${tool.name}（${tool.beanName}）`,
    description: tool.description?.trim() || '',
  })),
);

const skillOptions = computed(() =>
  [...(skills.value ?? [])]
    .filter((skill) => skill.enabled !== false)
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((skill) => ({
      value: skill.skillName,
      label: skill.displayName,
      note: skill.skillName,
    })),
);

const problems = computed(() => {
  const result: string[] = [];
  const key = form.value.groupKey.trim();
  if (!key) result.push('group-key 不能为空');
  else if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) {
    result.push('group-key 只允许字母、数字、下划线、连字符，最长 128 位');
  }
  if (!form.value.displayName.trim()) result.push('展示名不能为空');
  if (!form.value.skillName) result.push('必须绑定一个 Skill');
  if (form.value.toolBeanNames.length === 0) result.push('至少选择一个工具');
  return result;
});

function payload(): ToolGroupUpsert {
  return {
    groupKey: form.value.groupKey.trim(),
    displayName: form.value.displayName.trim(),
    description: form.value.description.trim() || null,
    skillName: form.value.skillName,
    enabled: form.value.enabled,
    toolBeanNames: [...form.value.toolBeanNames],
  };
}

const saveMutation = useMutation({
  mutationFn: () => {
    const body = payload();
    return editingKey.value
      ? saveToolGroup(editingKey.value, body)
      : createToolGroup(body);
  },
  onSuccess: (saved) => {
    dialogOpen.value = false;
    void queryClient.invalidateQueries({ queryKey: queryKeys.toolGroups });
    void queryClient.invalidateQueries({ queryKey: queryKeys.toolGroup(saved.groupKey) });
    notifySuccess(editingKey.value ? '工具组已保存' : '工具组已创建', '重载已绑定该组的 Agent 后生效');
  },
  onError: (err) => {
    formError.value = err instanceof Error ? err.message : String(err);
    notifyFailure(err, '保存工具组失败');
  },
});

const deleteMutation = useMutation({
  mutationFn: (groupKey: string) => deleteToolGroup(groupKey),
  onSuccess: () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.toolGroups });
    notifySuccess('工具组已删除');
  },
  onError: (err) => notifyFailure(err, '删除工具组失败'),
});

async function confirmDelete(row: ToolGroupView) {
  try {
    await ElMessageBox.confirm(
      `删除工具组「${row.displayName}」？组内工具与 Agent 绑定关系会一起删除，工具本身不受影响。`,
      '删除工具组',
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
  deleteMutation.mutate(row.groupKey);
}

function toolSummary(row: ToolGroupView): string {
  const names = row.tools.map((tool) => tool.toolName);
  if (names.length <= 3) return names.join('、');
  return `${names.slice(0, 3).join('、')} 等 ${names.length} 个`;
}

function toolTitle(row: ToolGroupView): string {
  return row.tools.map((tool) => `${tool.toolName}（${tool.beanName}）`).join('\n');
}

// ==================== 影响规则（只读） ====================

interface ImpactedRule {
  rule: PermissionRuleView;
  source: string;
}

function affectedRulesOfGroup(group: ToolGroupView): ImpactedRule[] {
  const memberToolNames = new Set(group.tools.map((tool) => tool.toolName));
  const result: ImpactedRule[] = [];
  for (const rule of permissionRules.value ?? []) {
    const groupTarget = rule.targets.some(
      (target) => target.targetType === 'TOOL_GROUP' && target.targetKey === group.groupKey,
    );
    const memberTargets = rule.targets
      .filter((target) => target.targetType === 'TOOL' && memberToolNames.has(target.targetKey))
      .map((target) => target.targetKey);
    if (!groupTarget && memberTargets.length === 0) continue;
    const sources: string[] = [];
    if (groupTarget) sources.push('工具组级规则');
    if (memberTargets.length > 0) sources.push(`成员工具：${memberTargets.join('、')}`);
    result.push({ rule, source: sources.join('；') });
  }
  return result;
}

function ruleBehaviorLabel(rule: PermissionRuleView): string {
  if (rule.behavior === 'ALLOW') return '允许';
  if (rule.behavior === 'ASK') return '需要确认';
  return '拒绝';
}

function ruleBehaviorTone(rule: PermissionRuleView): 'ok' | 'rw' | 'err' {
  if (rule.behavior === 'ALLOW') return 'ok';
  if (rule.behavior === 'ASK') return 'rw';
  return 'err';
}

const ruleImpactOpen = ref(false);
const ruleImpactGroup = ref<ToolGroupView | null>(null);

function openRuleImpact(group: ToolGroupView) {
  ruleImpactGroup.value = group;
  ruleImpactOpen.value = true;
}
</script>

<template>
  <PageHeader
    title="工具组"
    subtitle="把常用工具编排成可复用集合，供 Agent 在新建或详情页选择绑定。Agent 直接绑定的工具仍会保留，两者按并集装配。"
  >
    <template #actions>
      <el-button type="primary" @click="openCreate">+ 新建工具组</el-button>
    </template>
  </PageHeader>

  <FilterBar :result="{ count: visible.length, total: list.length, noun: '个工具组' }">
    <template #chips>
      <FilterChips v-model="state" :items="chips" />
    </template>
    <FilterField label="关键字" width="300px">
      <el-input v-model="keyword" placeholder="组名 / group-key / 工具 / Agent" clearable />
    </FilterField>
    <template #actions>
      <el-button :disabled="!filtered" @click="resetFilters">重置</el-button>
    </template>
  </FilterBar>

  <TableCard :loading="isLoading">
    <EmptyState v-if="error" title="读不到工具组" :hint="(error as Error).message" />
    <EmptyState
      v-else-if="visible.length === 0"
      :title="list.length === 0 ? '还没有工具组' : '没有符合条件的工具组'"
    >
      <template #action>
        <el-button v-if="list.length === 0" type="primary" @click="openCreate">+ 新建工具组</el-button>
        <el-button v-else @click="resetFilters">重置筛选</el-button>
      </template>
    </EmptyState>
    <el-table v-else :data="visible" row-key="groupKey">
      <el-table-column label="工具组" min-width="220">
        <template #default="{ row }">
          <div class="group-name">
            <b>{{ row.displayName }}</b>
            <span class="mono muted">{{ row.groupKey }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="工具" min-width="300">
        <template #default="{ row }">
          <span :title="toolTitle(row)">{{ toolSummary(row) || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="激活 Skill" min-width="180">
        <template #default="{ row }">
          <span class="mono">{{ row.skillName }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <AppBadge :variant="row.enabled ? 'ok' : 'off'">
            {{ row.enabled ? '启用' : '停用' }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="影响规则" width="110" align="center">
        <template #default="{ row }">
          <button
            type="button"
            class="rule-count"
            :aria-label="`查看 ${row.displayName} 的影响规则`"
            @click="openRuleImpact(row)"
          >
            {{ affectedRulesOfGroup(row).length }}
          </button>
        </template>
      </el-table-column>
      <el-table-column label="最近修改" width="120">
        <template #default="{ row }">
          <span class="muted">{{ formatRelative(row.updatedAtMs) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="180" align="right">
        <template #default="{ row }">
          <el-button text size="small" @click="openEdit(row)">编辑</el-button>
          <el-button text size="small" @click="openRuleImpact(row)">规则</el-button>
          <el-button
            text
            size="small"
            type="danger"
            @click="confirmDelete(row)"
          >删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </TableCard>

  <el-dialog
    v-model="dialogOpen"
    :title="editingKey ? '编辑工具组' : '新建工具组'"
    width="min(760px, calc(100vw - 32px))"
    destroy-on-close
    :close-on-click-modal="false"
  >
    <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
    <el-form label-position="top" @submit.prevent>
      <div class="form-2col">
        <el-form-item label="group-key" required>
          <el-input
            v-model="form.groupKey"
            class="mono"
            placeholder="例如 k8s_write_tools"
            :disabled="Boolean(editingKey)"
          />
          <div class="field-help">创建后不可修改；Agent 引用的是这个稳定键。</div>
        </el-form-item>
        <el-form-item label="展示名" required>
          <el-input v-model="form.displayName" placeholder="例如 Kubernetes 写操作" />
        </el-form-item>
      </div>

      <el-form-item label="说明">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          resize="vertical"
          placeholder="说明这组工具的共同用途、能力边界和典型使用场景"
        />
      </el-form-item>

      <el-form-item label="激活 Skill" required>
        <el-select
          v-model="form.skillName"
          filterable
          placeholder="加载哪个 Skill 时激活本组工具"
          style="width: 100%"
        >
          <el-option
            v-for="item in skillOptions"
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
        <div class="field-help">
          装配时创建 SkillToolGroup；Agent 加载该 Skill 后，组内工具才会出现在模型工具清单中。
        </div>
      </el-form-item>

      <el-form-item label="组内工具" required>
        <el-select
          v-model="form.toolBeanNames"
          multiple
          filterable
          clearable
          placeholder="从工具目录选择"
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
              <span class="hint mono option-note">{{ item.value }}</span>
            </span>
          </el-option>
        </el-select>
        <div class="field-help">工具身份使用 Spring bean 名，与 Agent 直接挂工具时的口径一致。</div>
      </el-form-item>

      <el-form-item label="状态">
        <el-switch v-model="form.enabled" active-text="启用" inactive-text="停用" />
      </el-form-item>

      <AppNote>
        工具组只定义能力资源和激活 Skill。请在 Agent 新建或详情页把本组绑定给 Agent；保存工具组后，重载相关 Agent 即可按最新成员重新装配。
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

  <el-dialog
    v-model="ruleImpactOpen"
    :title="ruleImpactGroup ? `影响规则 · ${ruleImpactGroup.displayName}` : '影响规则'"
    width="min(720px, calc(100vw - 32px))"
  >
    <template v-if="ruleImpactGroup">
      <div class="impact-head">
        <span>
          汇总工具组级规则和成员工具规则。本页只读展示，规则维护统一在权限规则页完成。
        </span>
        <router-link class="impact-link" to="/permission-rules">去维护规则</router-link>
      </div>
      <p v-if="affectedRulesOfGroup(ruleImpactGroup).length === 0" class="impact-empty">
        暂无影响规则。
      </p>
      <div v-else class="impact-list">
        <div
          v-for="entry in affectedRulesOfGroup(ruleImpactGroup)"
          :key="entry.rule.ruleKey"
          class="impact-item"
        >
          <div class="impact-item__main">
            <b>{{ entry.rule.displayName }}</b>
            <span class="mono muted">{{ entry.rule.ruleKey }}</span>
            <span class="impact-source">{{ entry.source }}</span>
          </div>
          <AppBadge :variant="ruleBehaviorTone(entry.rule)">
            {{ ruleBehaviorLabel(entry.rule) }}
          </AppBadge>
        </div>
      </div>
    </template>
    <template #footer>
      <el-button type="primary" @click="ruleImpactOpen = false">关闭</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.group-name {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.group-name b {
  font-size: 14px;
  font-weight: 600;
  color: var(--t1);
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
.rule-count {
  min-width: 28px;
  padding: 2px 7px;
  border: 1px solid var(--pri-line);
  border-radius: var(--r-sm);
  background: var(--pri-soft);
  color: var(--pri-ink);
  font: 600 12.5px/20px var(--mono);
  cursor: pointer;
}
.rule-count:focus-visible,
.impact-link:focus-visible {
  outline: 2px solid var(--pri-line);
  outline-offset: 2px;
}
.impact-head {
  display: flex;
  align-items: baseline;
  gap: var(--s4);
  margin-bottom: var(--s4);
  color: var(--t2);
  font-size: 13px;
  line-height: 1.65;
}
.impact-link {
  flex: 0 0 auto;
  margin-left: auto;
  color: var(--pri-ink);
}
.impact-empty {
  margin: 0;
  padding: var(--s6);
  border: 1px dashed var(--bd);
  border-radius: var(--r-md);
  color: var(--t3);
  text-align: center;
}
.impact-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.impact-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--s3);
  padding: 12px;
  border: 1px solid var(--bd-soft);
  border-radius: var(--r-md);
  background: var(--panel-soft);
}
.impact-item__main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.impact-source {
  color: var(--t3);
  font-size: 12.5px;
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
