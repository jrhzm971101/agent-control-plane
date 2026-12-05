<script setup lang="ts">
import { computed, ref } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { ElMessageBox } from 'element-plus';
import {
  platformGovernanceApi,
  type AgentRole,
  type DataRole,
  type DataRoleResourceOption,
  type DataRoleResourceRef,
  type DataRoleResourceType,
  type DataRoleUpsert,
} from '@/api/platformGovernance';
import type { AgentMember } from '@/api/platformGovernance';
import { notifyFailure, notifySuccess } from '@/features/controlplane/feedback';
import { queryKeys } from '@/lib/queryKeys';
import PageHeader from '@/components/ui/PageHeader.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import FilterField from '@/components/ui/FilterField.vue';
import FilterChips from '@/components/ui/FilterChips.vue';
import TableCard from '@/components/ui/TableCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import AppBadge from '@/components/ui/AppBadge.vue';
import AppNote from '@/components/ui/AppNote.vue';

type RoleSection = 'platform' | 'data';

const RESOURCE_SECTIONS: Array<{ type: DataRoleResourceType; label: string }> = [
  { type: 'AGENT', label: 'Agent' },
  { type: 'PROMPT', label: 'Prompt' },
  { type: 'SKILL', label: 'Skill' },
  { type: 'MCP', label: 'MCP 服务' },
  { type: 'TOOL', label: 'Tool（代码扫描）' },
  { type: 'MIDDLEWARE', label: 'Middleware（代码扫描）' },
  { type: 'MODEL', label: '模型' },
  { type: 'WORKFLOW', label: '工作流' },
  { type: 'CHANNEL', label: '渠道' },
  { type: 'ENVIRONMENT', label: '环境' },
  { type: 'TOOL_GROUP', label: '工具组' },
];

const queryClient = useQueryClient();
const section = ref<RoleSection>('platform');
const keyword = ref('');

const {
  data: platformRoles,
  isLoading: platformLoading,
  error: platformError,
  refetch: refetchPlatform,
  isFetching: platformFetching,
} = useQuery({
  queryKey: queryKeys.platformRoles,
  queryFn: platformGovernanceApi.listRoles,
});

const {
  data: dataRoles,
  isLoading: dataLoading,
  error: dataError,
  refetch: refetchData,
  isFetching: dataFetching,
} = useQuery({
  queryKey: queryKeys.dataRoles,
  queryFn: platformGovernanceApi.listDataRoles,
});

const { data: resourceOptions } = useQuery({
  queryKey: queryKeys.dataRoleResources,
  queryFn: platformGovernanceApi.listDataRoleResources,
});
const { data: platformMembers } = useQuery({
  queryKey: queryKeys.platformMembers,
  queryFn: platformGovernanceApi.listMembers,
});

const sectionChips = computed(() => [
  {
    key: 'platform',
    label: '平台角色',
    count: platformRoles.value?.length ?? 0,
  },
  {
    key: 'data',
    label: '数据角色',
    count: dataRoles.value?.length ?? 0,
  },
]);

const platformVisible = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  const rows = platformRoles.value ?? [];
  if (!q) return rows;
  return rows.filter((role) =>
    [
      role.code,
      role.name,
      role.description ?? '',
      ...role.permissions.map((permission) => `${permission.code} ${permission.name}`),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
});

const dataVisible = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  const rows = dataRoles.value ?? [];
  if (!q) return rows;
  return rows.filter((role) =>
    [
      role.roleKey,
      role.displayName,
      role.description ?? '',
      ...role.resources.map((resource) => `${resource.resourceType} ${resource.resourceKey}`),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
});

function resetFilter() {
  keyword.value = '';
}

function roleCategory(role: AgentRole): { label: string; tone: 'off' | 'rw' | 'ok' | 'err' | 'wait' } {
  if (role.code.endsWith('_ADMIN')) return { label: '超级管理员', tone: 'err' };
  if (role.code.endsWith('_OPERATOR')) return { label: '管理者', tone: 'rw' };
  if (role.code.endsWith('_APPROVER')) return { label: '审批者', tone: 'wait' };
  return { label: '只读用户', tone: 'ok' };
}

function platformAccess(role: AgentRole): string {
  if (role.code.endsWith('_ADMIN') || role.code.endsWith('_OPERATOR')) return '读写';
  if (role.code.endsWith('_APPROVER')) return '只读 + 审批';
  const hasWrite = role.permissions.some(
    (permission) => permission.code.includes(':manage') || permission.code.includes(':write'),
  );
  return hasWrite ? '读写' : '只读';
}

function resourceCount(role: DataRole, type: DataRoleResourceType): number {
  return role.resources.filter((resource) => resource.resourceType === type).length;
}

function resourceCounts(role: DataRole): Array<{ type: DataRoleResourceType; count: number }> {
  return RESOURCE_SECTIONS.map((item) => ({
    type: item.type,
    count: resourceCount(role, item.type),
  })).filter((item) => item.count > 0);
}

// ==================== 数据角色编辑 ====================

interface DataRoleForm {
  roleKey: string;
  displayName: string;
  description: string;
  enabled: boolean;
  resources: Record<DataRoleResourceType, string[]>;
  userIds: number[];
}

function blankForm(): DataRoleForm {
  return {
    roleKey: '',
    displayName: '',
    description: '',
    enabled: true,
    userIds: [],
    resources: {
      AGENT: [],
      PROMPT: [],
      SKILL: [],
      MCP: [],
      TOOL: [],
      MIDDLEWARE: [],
      MODEL: [],
      WORKFLOW: [],
      CHANNEL: [],
      ENVIRONMENT: [],
      TOOL_GROUP: [],
    },
  };
}

const dialogOpen = ref(false);
const editing = ref<DataRole | null>(null);
const form = ref<DataRoleForm>(blankForm());

function optionsOf(type: DataRoleResourceType): DataRoleResourceOption[] {
  return (resourceOptions.value ?? []).filter((item) => item.resourceType === type);
}

function openCreateDataRole() {
  editing.value = null;
  form.value = blankForm();
  dialogOpen.value = true;
}

function openEditDataRole(role: DataRole) {
  editing.value = role;
  const next = blankForm();
  form.value = {
    roleKey: role.roleKey,
    displayName: role.displayName,
    description: role.description ?? '',
    enabled: role.enabled,
    userIds: [...role.userIds],
    resources: next.resources,
  };
  for (const resource of role.resources) {
    form.value.resources[resource.resourceType].push(resource.resourceKey);
  }
  dialogOpen.value = true;
}

const formProblems = computed(() => {
  const result: string[] = [];
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(form.value.roleKey.trim())) {
    result.push('数据角色编码只允许字母、数字、下划线、连字符');
  }
  if (!form.value.displayName.trim()) result.push('数据角色名称不能为空');
  if (RESOURCE_SECTIONS.every((item) => form.value.resources[item.type].length === 0)) {
    result.push('至少选择一个资源');
  }
  return result;
});

function resources(): DataRoleResourceRef[] {
  return RESOURCE_SECTIONS.flatMap((item) =>
    form.value.resources[item.type].map((resourceKey) => ({
      resourceType: item.type,
      resourceKey,
    })),
  );
}

function payload(): DataRoleUpsert {
  return {
    roleKey: form.value.roleKey.trim(),
    displayName: form.value.displayName.trim(),
    description: form.value.description.trim(),
    enabled: form.value.enabled,
    resources: resources(),
    userIds: [...form.value.userIds],
  };
}

const saveDataRole = useMutation({
  mutationFn: async () => {
    if (formProblems.value.length) throw new Error(formProblems.value.join('；'));
    return editing.value
      ? platformGovernanceApi.updateDataRole(editing.value.roleKey, payload())
      : platformGovernanceApi.createDataRole(payload());
  },
  onSuccess: async () => {
    dialogOpen.value = false;
    notifySuccess(editing.value ? '数据角色已保存' : '数据角色已创建');
    await queryClient.invalidateQueries({ queryKey: queryKeys.dataRoles });
  },
  onError: (error) => notifyFailure(error, '保存数据角色失败'),
});

const removeDataRole = useMutation({
  mutationFn: platformGovernanceApi.deleteDataRole,
  onSuccess: async () => {
    notifySuccess('数据角色已删除');
    await queryClient.invalidateQueries({ queryKey: queryKeys.dataRoles });
  },
  onError: (error) => notifyFailure(error, '删除数据角色失败'),
});

async function confirmDelete(role: DataRole) {
  try {
    await ElMessageBox.confirm(
      `确认删除数据角色 ${role.displayName}（${role.roleKey}）？`,
      '删除数据角色',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    );
    await removeDataRole.mutateAsync(role.roleKey);
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') notifyFailure(error, '删除数据角色失败');
  }
}

function resourceTypeLabel(type: DataRoleResourceType): string {
  return RESOURCE_SECTIONS.find((item) => item.type === type)?.label ?? type;
}

function resourceOptionLabel(item: DataRoleResourceOption): string {
  const source = item.source === 'CODE_SCAN' ? '代码扫描' : item.ownerId ? `创建人 ${item.ownerId}` : '共享';
  return `${item.displayName || item.resourceKey} · ${item.resourceKey} · ${source}`;
}

function memberLabel(member: AgentMember): string {
  return `${member.displayName || member.username} · ${member.username} · #${member.userId}`;
}
</script>

<template>
  <PageHeader
    title="角色"
    subtitle="平台角色来自 IAM，负责平台准入和读写能力；数据角色由 Agent 平台维护，精确控制可访问的 Agent、Prompt 和 Tool。"
  >
    <template #actions>
      <el-button
        :loading="section === 'platform' ? platformFetching : dataFetching"
        @click="section === 'platform' ? refetchPlatform() : refetchData()"
      >
        刷新
      </el-button>
      <el-button v-if="section === 'data'" type="primary" @click="openCreateDataRole">
        新建数据角色
      </el-button>
    </template>
  </PageHeader>

  <AppNote>
    <b>平台角色：</b>IAM 定义，只读展示。它决定用户能否进入 Agent 平台、能看哪些菜单、是否具备读写或审批能力。<br>
    <b>数据角色：</b>Agent 本地定义，可增删改查。它只回答“这个角色能访问哪些 Agent、Prompt、工具”，不参与平台准入。
  </AppNote>

  <FilterBar
    :result="{
      count: section === 'platform' ? platformVisible.length : dataVisible.length,
      total: section === 'platform' ? platformRoles?.length ?? 0 : dataRoles?.length ?? 0,
      noun: '个角色',
    }"
  >
    <template #chips>
      <FilterChips v-model="section" :items="sectionChips" />
    </template>
    <FilterField label="关键字" width="320px">
      <el-input v-model="keyword" clearable placeholder="角色名 / 编码 / 资源" />
    </FilterField>
    <template #actions>
      <el-button :disabled="!keyword" @click="resetFilter">重置</el-button>
    </template>
  </FilterBar>

  <TableCard v-if="section === 'platform'" :loading="platformLoading">
    <EmptyState
      v-if="platformError"
      title="读不到 IAM 平台角色"
      :hint="(platformError as Error).message"
    />
    <EmptyState
      v-else-if="platformVisible.length === 0"
      :title="platformRoles?.length ? '没有符合条件的平台角色' : 'IAM 还没有 Agent 平台角色'"
    />
    <el-table v-else :data="platformVisible">
      <el-table-column label="平台角色" min-width="220">
        <template #default="{ row }">
          <div class="role-name">
            <b>{{ row.name }}</b>
            <span class="mono">{{ row.code }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="分类" width="120">
        <template #default="{ row }">
          <AppBadge :variant="roleCategory(row).tone">{{ roleCategory(row).label }}</AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="能力" width="120">
        <template #default="{ row }">
          <AppBadge :variant="platformAccess(row) === '只读' ? 'ok' : 'rw'">
            {{ platformAccess(row) }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="平台权限" min-width="350">
        <template #default="{ row }">
          <div class="tags">
            <AppBadge v-for="permission in row.permissions" :key="permission.id" variant="off">
              {{ permission.code }}
            </AppBadge>
            <span v-if="row.permissions.length === 0" class="muted">无权限</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="说明" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="{ muted: !row.description }">{{ row.description || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <AppBadge :variant="row.status === 1 ? 'ok' : 'err'">
            {{ row.status === 1 ? '启用' : '停用' }}
          </AppBadge>
        </template>
      </el-table-column>
    </el-table>
  </TableCard>

  <TableCard v-else :loading="dataLoading">
    <EmptyState v-if="dataError" title="读不到数据角色" :hint="(dataError as Error).message" />
    <EmptyState
      v-else-if="dataVisible.length === 0"
      :title="dataRoles?.length ? '没有符合条件的数据角色' : '还没有数据角色'"
      hint="新建数据角色，并绑定可访问的 Agent、Prompt 和 Tool。"
    >
      <template #action>
        <el-button type="primary" @click="openCreateDataRole">新建数据角色</el-button>
      </template>
    </EmptyState>
    <el-table v-else :data="dataVisible">
      <el-table-column label="数据角色" min-width="220">
        <template #default="{ row }">
          <div class="role-name">
            <b>{{ row.displayName }}</b>
            <span class="mono">{{ row.roleKey }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="资源分布" min-width="260">
        <template #default="{ row }">
          <div class="tags">
            <AppBadge
              v-for="item in resourceCounts(row)"
              :key="item.type"
              variant="off"
            >
              {{ resourceTypeLabel(item.type) }} {{ item.count }}
            </AppBadge>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="绑定用户" width="100" align="right">
        <template #default="{ row }">
          <span class="mono">{{ row.userIds.length }}</span>
        </template>
      </el-table-column>
      <el-table-column label="资源范围" min-width="330">
        <template #default="{ row }">
          <div class="tags">
            <AppBadge
              v-for="resource in row.resources.slice(0, 8)"
              :key="`${resource.resourceType}:${resource.resourceKey}`"
              variant="off"
            >
              {{ resourceTypeLabel(resource.resourceType) }} · {{ resource.resourceKey }}
            </AppBadge>
            <span v-if="row.resources.length > 8" class="muted">
              +{{ row.resources.length - 8 }} 项
            </span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <AppBadge :variant="row.enabled ? 'ok' : 'err'">
            {{ row.enabled ? '启用' : '停用' }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="140" align="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEditDataRole(row)">编辑</el-button>
          <el-button link type="danger" @click="confirmDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </TableCard>

  <el-dialog
    v-model="dialogOpen"
    :title="editing ? `编辑数据角色 · ${editing.roleKey}` : '新建数据角色'"
    width="760px"
    destroy-on-close
  >
    <el-form label-position="top">
      <div class="form-grid">
        <el-form-item label="角色编码" required>
          <el-input
            v-model="form.roleKey"
            :disabled="Boolean(editing)"
            placeholder="例如 CODEFIX_OPERATOR"
          />
        </el-form-item>
        <el-form-item label="角色名称" required>
          <el-input v-model="form.displayName" placeholder="例如 代码修复操作员" />
        </el-form-item>
      </div>
      <el-form-item label="说明">
        <el-input v-model="form.description" type="textarea" :rows="2" placeholder="该角色负责什么" />
      </el-form-item>
      <el-form-item label="资源访问范围">
        <div class="resource-pickers">
          <div
            v-for="resourceSection in RESOURCE_SECTIONS"
            :key="resourceSection.type"
            class="resource-picker"
          >
            <div class="resource-picker__hd">
              <b>{{ resourceSection.label }}</b>
              <span>已选 {{ form.resources[resourceSection.type].length }}</span>
            </div>
            <el-select
              v-model="form.resources[resourceSection.type]"
              multiple
              filterable
              collapse-tags
              collapse-tags-tooltip
              style="width: 100%"
              :placeholder="`选择可访问的 ${resourceSection.label}`"
            >
              <el-option
                v-for="item in optionsOf(resourceSection.type)"
                :key="item.resourceKey"
                :label="resourceOptionLabel(item)"
                :value="item.resourceKey"
                :disabled="item.status === 'DISABLED'"
              />
            </el-select>
          </div>
        </div>
      </el-form-item>
      <p class="resource-hint">
        Tool 和 Middleware 是代码扫描资源，普通用户默认不可见；只有在这里显式绑定后，才由数据角色授予访问。
      </p>
      <el-form-item label="绑定用户">
        <el-select
          v-model="form.userIds"
          multiple
          filterable
          collapse-tags
          collapse-tags-tooltip
          style="width: 100%"
          placeholder="选择拥有该数据角色的 Agent 平台用户"
        >
          <el-option
            v-for="member in platformMembers ?? []"
            :key="member.userId"
            :label="memberLabel(member)"
            :value="member.userId"
            :disabled="member.status !== 1"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="状态">
        <el-switch v-model="form.enabled" active-text="启用" inactive-text="停用" />
      </el-form-item>
      <p v-if="formProblems.length" class="form-error">{{ formProblems.join('；') }}</p>
    </el-form>
    <template #footer>
      <el-button @click="dialogOpen = false">取消</el-button>
      <el-button type="primary" :loading="saveDataRole.isPending.value" @click="saveDataRole.mutate()">
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.role-name {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.role-name b {
  font-size: 13.5px;
}
.role-name span {
  color: var(--t3);
  font-size: 12px;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s4);
}
.form-error {
  margin: 0;
  color: var(--err);
  font-size: 12.5px;
}
.resource-pickers {
  display: grid;
  gap: var(--s3);
  width: 100%;
}
.resource-picker {
  padding: 10px 12px 12px;
  border: 1px solid var(--bd);
  border-radius: var(--r-md);
  background: var(--panel-soft);
}
.resource-picker__hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin-bottom: 7px;
}
.resource-picker__hd b {
  font-size: 12.5px;
  font-weight: 600;
}
.resource-picker__hd span {
  color: var(--t3);
  font-size: 11.5px;
}
.resource-hint {
  margin: -4px 0 var(--s3);
  color: var(--t3);
  font-size: 12px;
  line-height: 1.6;
}
@media (max-width: 720px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
