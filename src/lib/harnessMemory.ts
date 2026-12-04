import type { AgentMemoryEntity } from '@/api/controlplane/types';

/**
 * HARNESS 的默认 Memory 行。
 *
 * <p>简化配置必须有一条 Memory 行才能落库；这里只给两个 NOT NULL 开关和推荐的
 * 10 分钟 Flush 策略，其余高级字段保持 null，让框架继续使用自己的默认值。
 */
export function createDefaultHarnessMemory(agentName: string): AgentMemoryEntity {
  return {
    agentName,
    compactionDisabled: false,
    triggerMessages: null,
    triggerTokens: null,
    reserved: null,
    keepMessages: null,
    keepTokens: null,
    keepTokensMin: null,
    keepTokensMax: null,
    keepTokensRatio: null,
    summaryPrompt: null,
    flushBeforeCompact: null,
    offloadBeforeCompact: null,
    compactionModelRef: null,
    truncateArgs: null,
    prune: null,
    memoryModelRef: null,
    flushPrompt: null,
    consolidationPrompt: null,
    consolidationMaxTokens: null,
    consolidationMinGapMs: null,
    dailyFileRetentionDays: null,
    sessionRetentionDays: null,
    flushTrigger: null,
    memoryFlushMode: 'THROTTLED',
    memoryFlushIntervalMs: null,
    evictDisabled: false,
    evictMaxResultChars: null,
    evictPreviewChars: null,
    evictPath: null,
    evictExcludedTools: null,
  };
}
