import { PERMISSIONS, type Permission, type Role } from '@/engine/types';

export interface RolePolicy {
  allow: readonly Permission[];
  approval: readonly Permission[];
}

export const POLICY: Record<Role, RolePolicy> = {
  ADMIN: { allow: PERMISSIONS, approval: [] },
  SUPPORT: {
    allow: [
      'products:read',
      'orders:read',
      'orders:cancel',
      'payments:read',
      'payments:read_logs',
      'reports:read',
      'reports:create',
      'reports:export',
    ],
    approval: ['payments:refund'],
  },
  VIEWER: {
    allow: ['products:read', 'orders:read', 'payments:read', 'reports:read'],
    approval: [],
  },
};

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Admin',
  SUPPORT: 'Support agent',
  VIEWER: 'Viewer',
};
