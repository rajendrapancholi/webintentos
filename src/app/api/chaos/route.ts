import { CHAOS_MODES, getChaos, setChaos } from '@/services/gateway.mock';

export async function GET() {
  return Response.json({ mode: await getChaos(), allowed: CHAOS_MODES });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const mode = CHAOS_MODES.find((m) => m === body?.mode);
  if (!mode)
    return Response.json(
      { error: 'INVALID_MODE', allowed: CHAOS_MODES },
      { status: 400 },
    );
  await setChaos(mode);
  return Response.json({ mode });
}
