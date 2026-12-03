'use client';

import '@xyflow/react/dist/style.css';

import {
  Background,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useMemo } from 'react';

import {
  StepStatusIcon,
  stepConfig,
} from '@/components/workflow/status-badges';
import type { StepView } from '@/hooks/workflow-reducer';
import { cn } from '@/lib/utils';

type StepNodeType = Node<{ step: StepView }, 'step'>;

const NODE_HEIGHT = 64;
const GAP = 28;

function StepNode({ data }: NodeProps<StepNodeType>) {
  const s = data.step;
  const denied = s.decision === 'deny';
  const tone =
    s.status === 'running'
      ? 'border-primary animate-step-running'
      : s.status === 'verified'
        ? 'border-success/60 bg-success-subtle/40'
        : s.status === 'failed' || denied
          ? 'border-destructive bg-destructive-subtle/40'
          : s.status === 'retrying'
            ? 'border-warning bg-warning-subtle/40'
            : s.status === 'rolled_back'
              ? 'border-warning bg-warning-subtle/40'
              : s.status === 'awaiting_approval'
                ? 'border-approval bg-approval-subtle/40'
                : 'border-border';

  return (
    <div
      className={cn(
        'flex w-67.5 items-center gap-2.5 rounded-xl border bg-card px-3 py-2 shadow-xs transition-colors',
        tone,
        denied && s.status === 'pending' && 'border-dashed',
      )}
      style={{ height: NODE_HEIGHT }}
    >
      <Handle
        type="target"
        position={Position.Top}
        isConnectable={false}
        className="opacity-0!"
      />
      <StepStatusIcon status={s.status} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium leading-tight">{s.label}</p>
        <p className="truncate font-mono text-[11px] text-muted-foreground">
          {s.action}
          <span className="sr-only"> ({stepConfig[s.status].label})</span>
        </p>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="opacity-0!"
      />
    </div>
  );
}

const nodeTypes = { step: StepNode };

export function PlanGraph({ steps }: { steps: StepView[] }) {
  const { nodes, edges } = useMemo(() => {
    const nodes: StepNodeType[] = steps.map((step, i) => ({
      id: `s${step.index}`,
      type: 'step',
      position: { x: 0, y: i * (NODE_HEIGHT + GAP) },
      data: { step },
      draggable: false,
      selectable: false,
    }));
    const edges: Edge[] = steps.slice(1).map((step, i) => {
      const prev = steps[i];
      const alt = step.viaFallback && prev.status === 'failed';
      return {
        id: `e${prev.index}-${step.index}`,
        source: `s${prev.index}`,
        target: `s${step.index}`,
        animated: prev.status === 'verified' && step.status === 'running',
        style: alt
          ? { stroke: 'var(--warning)', strokeDasharray: '5 4', strokeWidth: 2 }
          : undefined,
      };
    });
    return { nodes, edges };
  }, [steps]);

  const height = Math.min(steps.length * (NODE_HEIGHT + GAP) + 24, 380);

  return (
    <div
      className="overflow-hidden rounded-xl border"
      style={{ height }}
      role="img"
      aria-label={`Plan with ${steps.length} steps`}
    >
      <ReactFlow
        key={steps.length}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
        maxZoom={1}
        minZoom={0.3}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={false}
        zoomOnScroll={false}
        preventScrolling={false}
      >
        <Background gap={16} size={1} color="var(--canvas-dot)" />
      </ReactFlow>
    </div>
  );
}
