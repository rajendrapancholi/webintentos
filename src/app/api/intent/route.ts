import { z } from 'zod';

import { interpretIntent } from '@/engine/intent/interpreter';
import {
  recordIntentOutcome,
  registerWorkflow,
} from '@/engine/executor/register';
import { prepareWorkflow } from '@/engine/pipeline';
import { getActor } from '@/lib/session';

const bodySchema = z.object({
  text: z.string().max(2000),
  currentUrl: z.string().max(2000).optional(),
  // Clarification ke jawab: { paymentRef: "PAY-1042", "product:Echo Beat": "<id>" }
  answers: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: Request) {
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      {
        error: 'INVALID_REQUEST',
        message: 'Send { text, currentUrl?, answers? }',
      },
      { status: 400 },
    );
  }

  // Sirf same-site path (query ke saath) maana jaata hai
  const currentUrl = body.data.currentUrl?.startsWith('/')
    ? body.data.currentUrl
    : '/dashboard';
  const actor = await getActor();
  const text = body.data.text.trim();

  const interpretation = await interpretIntent({
    text,
    currentUrl,
    answers: body.data.answers,
  });
  if (interpretation.status !== 'resolved') {
    await recordIntentOutcome({ actor, text, currentUrl, interpretation });
    const message =
      interpretation.status === 'needs_clarification'
        ? interpretation.clarifications[0].question
        : interpretation.message;
    return Response.json({
      role: actor.role,
      status: interpretation.status,
      message,
      interpretation,
    });
  }

  const prepared = prepareWorkflow({
    kind: interpretation.kind,
    entities: interpretation.entities,
    currentUrl,
    role: actor.role,
  });
  const stored = await registerWorkflow({
    actor,
    text,
    currentUrl,
    interpretation,
    prepared,
  });
  if (!stored)
    await recordIntentOutcome({
      actor,
      text,
      currentUrl,
      interpretation,
      prepared,
    });

  return Response.json({
    role: actor.role,
    interpretation,
    ...prepared,
    workflowId: stored?.workflowId,
    approvals: stored?.approvals,
  });
}
