
import { errors, json, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { requireMember } from "@/lib/server/services/access";
import { revalidateCredential } from "@/lib/server/services/credentials";
import { isProviderId } from "@/lib/providers/registry";

type P<T> = { params: Promise<T> };

export const POST = route<P<{ ws: string; provider: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, provider } = await params;
  await requireMember(user.id, ws, "admin");
  if (!isProviderId(provider)) throw errors.notFound("Unknown provider.");
  await enforceLimit(LIMITS.keyValidate, user.id);
  return json({ provider: await revalidateCredential(ws, provider) });
});
