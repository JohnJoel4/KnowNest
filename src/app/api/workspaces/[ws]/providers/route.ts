
import { json, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { requireMember } from "@/lib/server/services/access";
import { listProviderStatus } from "@/lib/server/services/credentials";
import { PROVIDER_META } from "@/lib/providers/catalog";
import { embeddingProviders, getEmbeddingAdapter } from "@/lib/providers/embeddings";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await requireMember(user.id, ws);
  const providers = await listProviderStatus(ws);
  return json({
    providers: providers.map((p) => ({ ...p, meta: PROVIDER_META[p.provider] })),
    embeddingOptions: embeddingProviders().map((p) => ({ provider: p, model: getEmbeddingAdapter(p)!.model, label: getEmbeddingAdapter(p)!.label })),
  });
});
