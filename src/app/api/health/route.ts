import { loadLlmConfig } from '@/engine/intent/llm-client';
import { db } from '@/lib/db';
import { isDemoMode } from '@/lib/demo';

export async function GET() {
  let dbOk = false;
  try {
    await db.orm.public.User.limit(1).first();
    dbOk = true;
  } catch {
    /* db down */
  }
  const llm = loadLlmConfig();
  return Response.json(
    {
      ok: dbOk,
      db: dbOk,
      demoMode: isDemoMode(),
      llm: llm.config
        ? {
            enabled: true,
            provider: llm.config.provider,
            model: llm.config.model,
          }
        : { enabled: false, reason: llm.reason },
      time: new Date().toISOString(),
    },
    { status: dbOk ? 200 : 503 },
  );
}
