import { Badge, type BadgeVariant } from '@/components/ui/badge';
import type { Scalars } from '@prisma/orm-postgres/family-contract/types';
import type { Models } from '../../../prisma/contract.d';

type OrderStatus = Scalars<Models.public_Order>['status'];
type PaymentStatus = Scalars<Models.public_Payment>['status'];

type Config = { label: string; variant: BadgeVariant };

const orders: Record<OrderStatus, Config> = {
  PENDING: { label: 'Pending', variant: 'neutral' },
  PAID: { label: 'Paid', variant: 'info' },
  SHIPPED: { label: 'Shipped', variant: 'primary' },
  DELIVERED: { label: 'Delivered', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
  REFUNDED: { label: 'Refunded', variant: 'warning' },
  PAYMENT_FAILED: { label: 'Payment failed', variant: 'destructive' },
};

const payments: Record<PaymentStatus, Config> = {
  PENDING: { label: 'Pending', variant: 'neutral' },
  CAPTURED: { label: 'Captured', variant: 'success' },
  FAILED: { label: 'Failed', variant: 'destructive' },
  REFUNDED: { label: 'Refunded', variant: 'warning' },
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge variant={orders[status].variant}>{orders[status].label}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <Badge variant={payments[status].variant}>{payments[status].label}</Badge>
  );
}

export const ORDER_STATUSES = Object.keys(orders) as OrderStatus[];
export const PAYMENT_STATUSES = Object.keys(payments) as PaymentStatus[];