import type { Scalars } from '@prisma/orm-postgres/family-contract/types';
import type { Models } from '../../prisma/contract.d';
import contractJson from '../../prisma/contract.json' with { type: 'json' };

export type Role = Scalars<Models.public_User>['role'];
export type OrderStatus = Scalars<Models.public_Order>['status'];
export type PaymentStatus = Scalars<Models.public_Payment>['status'];

export type PaymentMethod = Models.public_Payment['method'];
export type LogLevel = Models.public_GatewayLog['level'];
export type WorkflowStatus = Models.public_Workflow['status'];
export type ApprovalStatus = Models.public_Approval['status'];
export type JsonValue = Models.public_Workflow['plan'];

const valueSets = contractJson.storage.namespaces.public.entries.valueSet;

export const ORDER_STATUSES = valueSets.OrderStatus
  .values as readonly OrderStatus[];
export const PAYMENT_STATUSES = valueSets.PaymentStatus
  .values as readonly PaymentStatus[];

export const WORKFLOW_STATUSES = valueSets.WorkflowStatus
  .values as readonly WorkflowStatus[];
