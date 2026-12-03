'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChartColumn,
  CreditCard,
  LayoutDashboard,
  Package,
  ScrollText,
  ShoppingCart,
  UserCheck,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

import { ApprovalsBadge } from '@/components/shell/approvals-badge';
import { cn } from '@/lib/utils';

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: React.ReactNode;
};

const operate: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Products', href: '/products', icon: Package },
  { label: 'Orders', href: '/orders', icon: ShoppingCart },
  { label: 'Payments', href: '/payments', icon: CreditCard },
  { label: 'Reports', href: '/reports', icon: ChartColumn },
];

const govern: NavItem[] = [
  {
    label: 'Approvals',
    href: '/approvals',
    icon: UserCheck,
    badge: <ApprovalsBadge />,
  },
  { label: 'Audit trail', href: '/audit', icon: ScrollText },
];

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors',
        active
          ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
      )}
    >
      <Icon
        className={cn('size-4 shrink-0', active && 'text-sidebar-primary')}
        aria-hidden
      />
      {item.label}
      {item.badge}
    </Link>
  );
}

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden w-(--sidebar-width) shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
      <div className="flex h-(--header-height) items-center gap-2.5 border-b border-sidebar-border px-4">
        <span className="flex size-7 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
          <Workflow className="size-4" aria-hidden />
        </span>
        <span className="text-sm font-semibold tracking-tight">
          WebIntentOS
        </span>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-1 p-3">
        {operate.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}

        <div className="my-2 border-t border-sidebar-border" />

        {govern.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
    </aside>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="flex gap-1 overflow-x-auto border-b bg-background px-3 py-1.5 md:hidden"
    >
      {[...operate, ...govern].map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors',
              active
                ? 'bg-accent font-medium text-accent-foreground'
                : 'text-muted-foreground hover:bg-accent/60',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
