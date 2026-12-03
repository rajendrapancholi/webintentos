export type StepStatus =
  | 'pending'
  | 'running'
  | 'verified'
  | 'failed'
  | 'retrying'
  | 'awaiting_approval'
  | 'rolled_back'
  | 'skipped';

export type PermissionDecision = 'allow' | 'deny' | 'needs_approval';

export type RiskLevel = 'low' | 'medium' | 'high';
