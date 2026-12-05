import { beforeEach, describe, expect, it } from 'vitest';

import {
  PLATFORM_PERMISSION_WILDCARD,
  readCurrentUsername,
  readPlatformPermissions,
} from '@/lib/auth';

function jwt(claims: Record<string, unknown>): string {
  const payload = btoa(JSON.stringify(claims))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
}

describe('平台菜单权限', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('SUPER_ADMIN 即使没有显式权限码也获得菜单通配权限', () => {
    localStorage.setItem('md.token', jwt({
      role: 'SUPER_ADMIN',
      platform_permissions: {},
    }));

    expect(readPlatformPermissions()).toEqual(
      new Set([PLATFORM_PERMISSION_WILDCARD]),
    );
  });

  it('普通用户严格读取 agent 平台权限码', () => {
    localStorage.setItem('md.token', jwt({
      role: 'VIEWER',
      platform_permissions: { agent: ['agent:use', 'approval:review'] },
    }));

    expect(readPlatformPermissions()).toEqual(
      new Set(['agent:use', 'approval:review']),
    );
  });

  it('优先使用门户用户快照中的用户名', () => {
    localStorage.setItem('md.user', JSON.stringify({ username: 'alice' }));
    localStorage.setItem('md.token', jwt({ preferred_username: 'fallback' }));
    expect(readCurrentUsername()).toBe('alice');
  });

  it('没有用户快照时从 JWT preferred_username 读取', () => {
    localStorage.setItem('md.token', jwt({ preferred_username: 'bob' }));
    expect(readCurrentUsername()).toBe('bob');
  });
});
