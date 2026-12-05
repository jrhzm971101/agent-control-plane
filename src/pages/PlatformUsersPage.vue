<script setup lang="ts">
import { computed, ref } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { platformGovernanceApi, type AgentMember } from '@/api/platformGovernance';
import { queryKeys } from '@/lib/queryKeys';
import PageHeader from '@/components/ui/PageHeader.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import FilterField from '@/components/ui/FilterField.vue';
import FilterChips from '@/components/ui/FilterChips.vue';
import TableCard from '@/components/ui/TableCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import AppBadge from '@/components/ui/AppBadge.vue';
import AppNote from '@/components/ui/AppNote.vue';

const { data, isLoading, isFetching, error, refetch } = useQuery({
  queryKey: queryKeys.platformMembers,
  queryFn: platformGovernanceApi.listMembers,
});

const rows = computed(() => data.value ?? []);
const keyword = ref('');
const status = ref<'all' | 'active' | 'disabled'>('all');
const drawerOpen = ref(false);
const selected = ref<AgentMember | null>(null);

const chips = computed(() => [
  { key: 'all', label: '全部', count: rows.value.length },
  {
    key: 'active',
    label: '启用',
    count: rows.value.filter((row) => row.status === 1).length,
  },
  {
    key: 'disabled',
    label: '停用',
    count: rows.value.filter((row) => row.status !== 1).length,
  },
]);

const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  return rows.value.filter((row) => {
    if (status.value === 'active' && row.status !== 1) return false;
    if (status.value === 'disabled' && row.status === 1) return false;
    if (!q) return true;
    return [row.username, row.displayName, row.globalRole, ...row.roleCodes, ...row.permissions]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
});

const isFiltered = computed(() => Boolean(keyword.value.trim()) || status.value !== 'all');

function reset() {
  keyword.value = '';
  status.value = 'all';
}

function open(row: AgentMember) {
  selected.value = row;
  drawerOpen.value = true;
}

</script>

<template>
  <PageHeader
    title="用户"
    subtitle="Agent 平台成员只读视图。账号与成员角色统一由 Personnel 管理，这里用于确认谁可以进入和调用 Agent。"
  >
    <template #actions>
      <el-button :loading="isFetching" @click="refetch()">刷新</el-button>
    </template>
  </PageHeader>

  <AppNote>
    用户列表来自 IAM 的 <span class="mono">/iam/members?platform=agent</span>。本页不提供新增、
    停用或改角色操作，避免与 Personnel 的账号主数据产生双写。
  </AppNote>

  <FilterBar :result="{ count: visible.length, total: rows.length, noun: '名成员' }">
    <template #chips>
      <FilterChips v-model="status" :items="chips" />
    </template>
    <FilterField label="关键字" width="300px">
      <el-input v-model="keyword" clearable placeholder="用户名 / 姓名 / 角色 / 权限" />
    </FilterField>
    <template #actions>
      <el-button :disabled="!isFiltered" @click="reset">重置</el-button>
    </template>
  </FilterBar>

  <TableCard :loading="isLoading">
    <EmptyState v-if="error" title="读不到 Agent 平台成员" :hint="(error as Error).message" />
    <EmptyState
      v-else-if="visible.length === 0"
      :title="rows.length === 0 ? '还没有 Agent 平台成员' : '没有符合条件的成员'"
      hint="成员关系由 Personnel 平台维护。"
    />
    <el-table v-else :data="visible" @row-click="open">
      <el-table-column label="用户" min-width="220">
        <template #default="{ row }">
          <div class="user">
            <b>{{ row.displayName || row.username }}</b>
            <span class="mono">{{ row.username }} · #{{ row.userId }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="全局身份" width="130">
        <template #default="{ row }">
          <AppBadge :variant="row.globalRole === 'SUPER_ADMIN' ? 'rw' : 'off'">
            {{ row.globalRole }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="Agent 角色" min-width="260">
        <template #default="{ row }">
          <div class="tags">
            <AppBadge v-for="role in row.roleCodes" :key="role" variant="react">
              {{ role }}
            </AppBadge>
            <span v-if="row.roleCodes.length === 0" class="muted">未分配角色</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="权限数" width="90" align="right">
        <template #default="{ row }">
          <span class="mono">{{ row.permissions.length }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <AppBadge :variant="row.status === 1 ? 'ok' : 'err'">
            {{ row.status === 1 ? '启用' : '停用' }}
          </AppBadge>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="90" align="right">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="open(row)">查看</el-button>
        </template>
      </el-table-column>
    </el-table>
  </TableCard>

  <el-drawer v-model="drawerOpen" size="620px" :with-header="false" destroy-on-close>
    <template v-if="selected">
      <header class="drawer-head">
        <div>
          <h2>{{ selected.displayName || selected.username }}</h2>
          <p class="mono">{{ selected.username }} · #{{ selected.userId }}</p>
        </div>
        <AppBadge :variant="selected.status === 1 ? 'ok' : 'err'">
          {{ selected.status === 1 ? '启用' : '停用' }}
        </AppBadge>
      </header>

      <section class="drawer-section">
        <h3>Agent 平台角色</h3>
        <div class="tags">
          <AppBadge v-for="role in selected.roleCodes" :key="role" variant="react">
            {{ role }}
          </AppBadge>
          <span v-if="selected.roleCodes.length === 0" class="muted">未分配角色</span>
        </div>
      </section>

      <section class="drawer-section">
        <h3>有效权限</h3>
        <div v-if="selected.permissions.length" class="perm-list">
          <code v-for="permission in selected.permissions" :key="permission">{{ permission }}</code>
        </div>
        <p v-else class="muted">当前没有 Agent 平台权限。</p>
      </section>
    </template>
  </el-drawer>
</template>

<style scoped>
.user {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.user b {
  font-size: 13.5px;
  font-weight: 600;
}
.user span {
  color: var(--t3);
  font-size: 12px;
}
.tags,
.perm-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.perm-list code {
  padding: 4px 7px;
  border: 1px solid var(--bd);
  border-radius: var(--r-sm);
  background: var(--panel-soft);
  color: var(--t2);
  font-family: var(--mono);
  font-size: 12px;
}
.drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s4);
  padding-bottom: var(--s4);
  border-bottom: 1px solid var(--bd);
}
.drawer-head h2 {
  margin: 0;
  font-size: 20px;
}
.drawer-head p {
  margin: 5px 0 0;
  color: var(--t3);
  font-size: 12px;
}
.drawer-section {
  padding-top: var(--s5);
}
.drawer-section h3 {
  margin: 0 0 var(--s3);
  font-size: 14px;
}
</style>
