'use client';

import { useRouter } from 'next/navigation';
import { UserRound } from 'lucide-react';

import { Select } from '@/components/ui/form-controls';
import { useWorkflowStore } from '@/hooks/use-workflow-store';
import type { Role } from '@/engine/types';

const ROLES: { value: Role; label: string }[] = [
  { value: 'ADMIN', label: 'Admin' },
  { value: 'SUPPORT', label: 'Support agent' },
  { value: 'VIEWER', label: 'Viewer' },
];

export function RoleSwitcher() {
  const router = useRouter();
  const role = useWorkflowStore((s) => s.role);
  const setRole = useWorkflowStore((s) => s.setRole);

  async function change(next: Role) {
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: next }),
    });
    if (res.ok) {
      setRole(next);
      router.refresh();
    }
  }

  return (
    <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
      <UserRound className="size-3.5" aria-hidden />
      <span className="sr-only md:not-sr-only">Acting as</span>
      <Select
        value={role ?? ''}
        onChange={(e) => void change(e.target.value as Role)}
        disabled={role === null}
        className="h-8 w-28 text-xs sm:w-36"
      >
        {role === null ? <option value="">...</option> : null}
        {ROLES.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </Select>
    </label>
  );
}
