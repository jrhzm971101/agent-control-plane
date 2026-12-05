<script setup lang="ts">
import { computed, ref } from 'vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import {
  platformGovernanceApi,
  type ToolApproval,
  type ToolApprovalTool,
} from '@/api/platformGovernance';
import { notifyFailure, notifySuccess } from '@/features/controlplane/feedback';
import { queryKeys } from '@/lib/queryKeys';
import PageHeader from '@/components/ui/PageHeader.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import FilterField from '@/components/ui/FilterField.vue';
import TableCard from '@/components/ui/TableCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import AppBadge from '@/components/ui/AppBadge.vue';
import AppNote from '@/components/ui/AppNote.vue';

const queryClient = useQueryClient();
const { data, isLoading, isFetching, error, refetch } = useQuery({
  queryKey: queryKeys.toolApprovals,
  queryFn: platformGovernanceApi.listToolApprovals,
  refetchInterval: 5000,
});

const rows = computed(() => data.value ?? []);
const keyword = ref('');
const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  if (!q) return rows.value;
  return rows.value.filter((row) =>
    [
      row.confirmationId,
      row.agentId,
      row.sessionId,
      row.userId,
      ...row.tools.map((tool) => tool.name),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
});

const drawerOpen = ref(false);
const selected = ref<ToolApproval | null>(null);
const decisions = ref<Record<string, boolean>>({});
const submitting = ref(false);
const resultText = ref('');

function open(row: ToolApproval) {
  selected.value = row;
  decisions.value = Object.fromEntries(row.tools.map((tool) => [tool.toolCallId, true]));
  resultText.value = '';
  drawerOpen.value = true;
}

function decideAll(approved: boolean) {
  if (!selected.value) return;
  decisions.value = Object.fromEntries(
    selected.value.tools.map((tool) => [tool.toolCallId, approved]),
  );
}

async function submit() {
  if (!selected.value || submitting.value) return;
  submitting.value = true;
  resultText.value = '';
  try {
    const result = await platformGovernanceApi.decideToolApproval(
      selected.value.confirmationId,
      selected.value.tools.map((tool) => ({
        toolCallId: tool.toolCallId,
        approved: decisions.value[tool.toolCallId] !== false,
      })),
    );
    resultText.value = result.output || '审批已提交，Agent 已从原会话继续执行。';
    notifySuccess('审批已处理', result.status ? `执行状态：${result.status}` : undefined);
    await queryClient.invalidateQueries({ queryKey: queryKeys.toolApprovals });
  } catch (error) {
    notifyFailure(error, '处理工具审批失败');
  } finally {
    submitting.value = false;
  }
}

function inputText(tool: ToolApprovalTool): string {
  try {
    return JSON.stringify(tool.input, null, 2);
  } catch {
    return String(tool.input);
  }
}

function expiresAt(value: number): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}
</script>

<template>
  <PageHeader
    title="工具审批"
    subtitle="集中处理权限规则要求 ASK 的工具调用。审批后会以原申请人身份、在原 Agent 会话中继续执行。"
  >
    <template #actions>
      <el-button :loading="isFetching" @click="refetch()">刷新</el-button>
    </template>
  </PageHeader>

  <AppNote>
    当前审批队列属于本运行实例，确认请求默认 10 分钟过期，服务重启后未处理请求会失效并需要重新发起。
    工具参数只能查看，不能在这里修改。
  </AppNote>

  <FilterBar :result="{ count: visible.length, total: rows.length, noun: '条待审批' }">
    <FilterField label="关键字" width="360px">
      <el-input v-model="keyword" clearable placeholder="Agent / 用户 / 会话 / 工具" />
    </FilterField>
  </FilterBar>

  <TableCard :loading="isLoading">
    <EmptyState
      v-if="error"
      title="读不到待审批工具调用"
      :hint="(error as Error).message"
    />
    <EmptyState
      v-else-if="visible.length === 0"
      :title="rows.length === 0 ? '当前没有待审批的工具调用' : '没有符合条件的审批'"
      hint="权限规则命中 ASK 且 Agent 发起工具调用后，请求会出现在这里。"
    />
    <el-table v-else :data="visible" @row-click="open">
      <el-table-column label="审批请求" min-width="190">
        <template #default="{ row }">
          <span class="mono strong">{{ row.confirmationId }}</span>
        </template>
      </el-table-column>
      <el-table-column label="Agent" min-width="150">
        <template #default="{ row }">
          <span class="mono">{{ row.agentId }}</span>
        </template>
      </el-table-column>
      <el-table-column label="申请人" min-width="130">
        <template #default="{ row }">
          <span class="mono">{{ row.userId }}</span>
        </template>
      </el-table-column>
      <el-table-column label="工具" min-width="250">
        <template #default="{ row }">
          <div class="tags">
            <AppBadge v-for="tool in row.tools" :key="tool.toolCallId" variant="rw">
              {{ tool.name }}
            </AppBadge>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="过期时间" width="180">
        <template #default="{ row }">
          <span class="mono muted">{{ expiresAt(row.expiresAtMs) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="90" align="right">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="open(row)">处理</el-button>
        </template>
      </el-table-column>
    </el-table>
  </TableCard>

  <el-drawer v-model="drawerOpen" size="760px" :with-header="false" destroy-on-close>
    <template v-if="selected">
      <header class="approval-head">
        <div>
          <h2>工具调用审批</h2>
          <p class="mono">{{ selected.confirmationId }}</p>
        </div>
        <AppBadge variant="rw">{{ selected.tools.length }} 个工具</AppBadge>
      </header>

      <dl class="meta">
        <div><dt>Agent</dt><dd class="mono">{{ selected.agentId }}</dd></div>
        <div><dt>申请人</dt><dd class="mono">{{ selected.userId }}</dd></div>
        <div><dt>会话</dt><dd class="mono">{{ selected.sessionId }}</dd></div>
        <div><dt>过期时间</dt><dd class="mono">{{ expiresAt(selected.expiresAtMs) }}</dd></div>
      </dl>

      <div class="decision-bar">
        <span>批量设置</span>
        <el-button size="small" @click="decideAll(true)">全部允许</el-button>
        <el-button size="small" @click="decideAll(false)">全部拒绝</el-button>
      </div>

      <section
        v-for="tool in selected.tools"
        :key="tool.toolCallId"
        class="tool-card"
      >
        <header>
          <div>
            <b class="mono">{{ tool.name }}</b>
            <span class="mono">{{ tool.toolCallId }}</span>
          </div>
          <el-radio-group v-model="decisions[tool.toolCallId]" size="small">
            <el-radio-button :value="true">允许</el-radio-button>
            <el-radio-button :value="false">拒绝</el-radio-button>
          </el-radio-group>
        </header>
        <pre>{{ inputText(tool) }}</pre>
      </section>

      <el-alert
        v-if="resultText"
        :title="resultText"
        type="success"
        :closable="false"
        show-icon
      />

      <footer class="approval-actions">
        <el-button @click="drawerOpen = false">关闭</el-button>
        <el-button type="primary" :loading="submitting" @click="submit">
          提交审批并恢复执行
        </el-button>
      </footer>
    </template>
  </el-drawer>
</template>

<style scoped>
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.approval-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s4);
  padding-bottom: var(--s4);
  border-bottom: 1px solid var(--bd);
}
.approval-head h2 {
  margin: 0;
  font-size: 20px;
}
.approval-head p {
  margin: 5px 0 0;
  color: var(--t3);
  font-size: 12px;
}
.meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  margin: var(--s5) 0;
  overflow: hidden;
  border: 1px solid var(--bd);
  border-radius: var(--r-md);
  background: var(--bd);
}
.meta div {
  padding: 12px;
  background: var(--panel);
}
.meta dt {
  color: var(--t3);
  font-size: 11.5px;
}
.meta dd {
  margin: 5px 0 0;
  font-size: 12.5px;
}
.decision-bar {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-bottom: var(--s3);
  color: var(--t3);
  font-size: 12.5px;
}
.tool-card {
  margin-bottom: var(--s3);
  overflow: hidden;
  border: 1px solid var(--bd);
  border-radius: var(--r-md);
}
.tool-card header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: 12px var(--s4);
  border-bottom: 1px solid var(--bd-soft);
  background: var(--panel-soft);
}
.tool-card header div:first-child {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.tool-card header b {
  font-size: 13px;
}
.tool-card header span {
  color: var(--t3);
  font-size: 11.5px;
}
.tool-card pre {
  max-height: 260px;
  margin: 0;
  padding: var(--s4);
  overflow: auto;
  background: var(--panel);
  color: var(--t2);
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}
.approval-actions {
  position: sticky;
  bottom: -20px;
  display: flex;
  justify-content: flex-end;
  gap: var(--s2);
  margin: var(--s5) -20px -20px;
  padding: var(--s4) var(--s5);
  border-top: 1px solid var(--bd);
  background: var(--panel);
}
</style>
