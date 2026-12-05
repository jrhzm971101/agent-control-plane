import { ApiError, apiResponse } from '@/lib/apiClient';
import { authHeaders, renewSession } from '@/lib/auth';

export type AgentPermissionType = 'menu' | 'button' | 'api';

export interface AgentMember {
  userId: number;
  username: string;
  displayName: string;
  globalRole: string;
  status: number;
  roleCodes: string[];
  permissions: string[];
}

export interface AgentPermission {
  id: number;
  platform: 'agent';
  code: string;
  name: string;
  type: AgentPermissionType;
  parentId: number | null;
  sort: number;
  builtIn: boolean;
  status: number;
}

export interface AgentRole {
  id: number;
  platform: 'agent';
  code: string;
  name: string;
  description: string | null;
  builtIn: boolean;
  status: number;
  permissions: AgentPermission[];
}

export type DataRoleResourceType =
  | 'AGENT'
  | 'PROMPT'
  | 'SKILL'
  | 'MCP'
  | 'TOOL'
  | 'MIDDLEWARE'
  | 'MODEL'
  | 'WORKFLOW'
  | 'CHANNEL'
  | 'ENVIRONMENT'
  | 'TOOL_GROUP';

export interface DataRoleResourceRef {
  resourceType: DataRoleResourceType;
  resourceKey: string;
}

export interface DataRole {
  roleKey: string;
  displayName: string;
  description: string | null;
  enabled: boolean;
  resources: DataRoleResourceRef[];
  userIds: number[];
  createdAtMs: number;
  updatedAtMs: number;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface DataRoleUpsert {
  roleKey: string;
  displayName: string;
  description: string;
  enabled: boolean;
  resources: DataRoleResourceRef[];
  userIds: number[];
}

export interface DataRoleResourceOption extends DataRoleResourceRef {
  displayName: string;
  description: string | null;
  status: string | null;
  ownerId: string | null;
  defaultVisible: boolean;
  source: 'DATABASE' | 'CODE_SCAN';
}

export interface ToolApprovalTool {
  toolCallId: string;
  name: string;
  input: unknown;
  state: string | null;
}

export interface ToolApproval {
  confirmationId: string;
  agentId: string;
  sessionId: string;
  userId: string;
  replyId: string;
  tools: ToolApprovalTool[];
  createdAtMs: number;
  expiresAtMs: number;
}

interface R<T> {
  code: number;
  msg: string;
  data: T;
}

const IAM_BASE = (import.meta.env.VITE_IAM_BASE ?? '').trim().replace(/\/+$/, '');

async function iamJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await iamFetch(path, init, true);
  return parseIamResponse<T>(response);
}

async function iamFetch(path: string, init: RequestInit | undefined, allowRenew: boolean): Promise<Response> {
  const headers = new Headers(init?.headers);
  for (const [key, value] of Object.entries(authHeaders())) headers.set(key, value);
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${IAM_BASE}${path}`, { ...init, headers });
  if (response.status === 401 && allowRenew) {
    const renewed = await renewSession();
    if (renewed) return iamFetch(path, init, false);
  }
  return response;
}

async function parseIamResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  const contentType = response.headers.get('Content-Type') ?? '';
  if (contentType.includes('text/html')) {
    throw new ApiError('IAM 接口返回了 HTML 页面，请检查 /iam 开发代理', response.status);
  }
  if (!response.ok) {
    throw new ApiError(readError(text) ?? `请求失败 (${response.status})`, response.status);
  }
  let body: R<T>;
  try {
    body = JSON.parse(text) as R<T>;
  } catch {
    throw new ApiError('IAM 响应不是合法 JSON', response.status);
  }
  if (body.code !== 0) {
    throw new ApiError(body.msg || `请求失败 (code=${body.code})`, response.status);
  }
  return body.data;
}

function readError(text: string): string | null {
  try {
    const body = JSON.parse(text) as { msg?: unknown; message?: unknown; error?: unknown };
    for (const value of [body.msg, body.message, body.error]) {
      if (typeof value === 'string' && value) return value;
    }
  } catch {
    if (text && text.length < 400) return text;
  }
  return null;
}

function jsonBody(value: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(value) };
}

export const platformGovernanceApi = {
  listMembers(): Promise<AgentMember[]> {
    return iamJson<AgentMember[]>('/iam/members?platform=agent');
  },

  listRoles(): Promise<AgentRole[]> {
    return iamJson<AgentRole[]>('/iam/roles?platform=agent');
  },

  listDataRoles(): Promise<DataRole[]> {
    return apiResponse('/api/data-roles').then((response) => response.json() as Promise<DataRole[]>);
  },

  listDataRoleResources(): Promise<DataRoleResourceOption[]> {
    return apiResponse('/api/data-roles/resources').then(
      (response) => response.json() as Promise<DataRoleResourceOption[]>,
    );
  },

  createDataRole(input: DataRoleUpsert): Promise<DataRole> {
    return apiResponse('/api/data-roles', {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((response) => response.json() as Promise<DataRole>);
  },

  updateDataRole(roleKey: string, input: DataRoleUpsert): Promise<DataRole> {
    return apiResponse(`/api/data-roles/${encodeURIComponent(roleKey)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }).then((response) => response.json() as Promise<DataRole>);
  },

  deleteDataRole(roleKey: string): Promise<void> {
    return apiResponse(`/api/data-roles/${encodeURIComponent(roleKey)}`, {
      method: 'DELETE',
    }).then(() => undefined);
  },

  listToolApprovals(): Promise<ToolApproval[]> {
    return apiResponse('/api/tool-approvals').then((response) => response.json() as Promise<ToolApproval[]>);
  },

  async decideToolApproval(
    confirmationId: string,
    decisions: Array<{ toolCallId: string; approved: boolean }>,
  ): Promise<{ output: string; status: string }> {
    const response = await apiResponse(`/api/tool-approvals/${encodeURIComponent(confirmationId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decisions }),
    });
    const text = await response.text();
    let output = '';
    let status = 'unknown';
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      let frame: { type?: string; data?: Record<string, unknown> };
      try {
        frame = JSON.parse(line.slice(5).trim()) as typeof frame;
      } catch {
        continue;
      }
      if (frame.type === 'delta' && typeof frame.data?.text === 'string') {
        output += frame.data.text;
      }
      if (frame.type === 'error') {
        throw new ApiError(String(frame.data?.message ?? '审批恢复执行失败'), 500);
      }
      if (frame.type === 'done' && typeof frame.data?.status === 'string') {
        status = frame.data.status;
      }
    }
    return { output: output.trim(), status };
  },
};
