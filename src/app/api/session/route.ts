import { ROLE_COOKIE, ROLES, getRole } from '@/lib/session';

export async function GET() {
  return Response.json({ role: await getRole(), roles: ROLES });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const role = ROLES.find((r: string) => r === body?.role);
  if (!role)
    return Response.json(
      { error: 'INVALID_ROLE', allowed: ROLES },
      { status: 400 },
    );

  const res = Response.json({ role });
  res.headers.append(
    'Set-Cookie',
    `${ROLE_COOKIE}=${role}; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`,
  );
  return res;
}
