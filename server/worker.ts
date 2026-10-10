import { createScoreService } from "./api";
import { D1ScoreDatabase, type D1Binding } from "./d1";

export interface ScoreWorkerEnvironment {
  SCORES_DB: D1Binding;
  SCORE_ORIGIN: string;
  SCORE_RATE_LIMIT_SALT: string;
  SCORE_ADMIN_SECRET?: string;
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

/** Undeployed hosting adapter. Apply the SQL migration before binding a database. */
export default {
  async fetch(request: Request, env: ScoreWorkerEnvironment): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api/")) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
    }
    if (!env.SCORES_DB || !env.SCORE_ORIGIN || (env.SCORE_RATE_LIMIT_SALT?.length ?? 0) < 24) {
      return Response.json({ error: "The shared score service is not configured." }, { status: 503 });
    }
    const service = createScoreService({
      database: new D1ScoreDatabase(env.SCORES_DB), scope: "global",
      allowedOrigin: env.SCORE_ORIGIN, rateLimitSalt: env.SCORE_RATE_LIMIT_SALT,
      adminSecret: env.SCORE_ADMIN_SECRET,
    });
    // Cloudflare sets this header at its edge. Do not use browser-controlled X-Forwarded-For.
    return service.fetch(request, request.headers.get("CF-Connecting-IP") ?? "unidentified-client");
  },
};
