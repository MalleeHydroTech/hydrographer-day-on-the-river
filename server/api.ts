import { createInitialVisitState } from "../src/domain/state";
import { calculateScore } from "../src/domain/score";
import { applyVisitAction, supportedActions, type VisitAction } from "../src/visit";
import { SITE, type SiteId } from "../src/site";
import { NameError, fallbackNickname, normaliseAlias, normaliseName, SAFE_NICKNAMES } from "./aliases";
import type { RunRow, ScoreDatabase, ScoreRow } from "./database";
import { RULES_VERSION, RUN_ID_PREFIX, RULES_UPDATE_MESSAGE } from "../src/rules-version";
import { LEVEL_SIGHTS, isWaterLevelSight } from '../src/field-survey';

export const MAX_BODY_BYTES = 96 * 1024;
export const MAX_ACTIONS = 600;
export const RUN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const READING_ACTIONS = new Set(["record-reading", "arrival-reading", "logger-reading", "gauge-reading", "departure-reading", "record-raw-head", "record-level-sight", "record-level-water-depth"]);
// Retain legacy IDs for saved-score retries and administrator moderation.
const ID_PATTERN = /^(?:rd\d{8}[a-z]?-)?[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export interface ScoreServiceOptions {
  database: ScoreDatabase;
  scope: "local" | "global";
  allowedOrigin: string;
  rateLimitSalt: string;
  adminSecret?: string;
  now?: () => number;
}

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfter?: number) { super(message); }
}

const json = (body: unknown, status = 200, retryAfter?: number): Response => Response.json(body, {
  status,
  headers: {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
  },
});

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantEqual(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index++) difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return difference === 0;
}

function record(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !allowed.includes(key))) throw new ApiError(400, "Invalid request fields.");
  return value as Record<string, unknown>;
}

async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") throw new ApiError(415, "Use application/json.");
  const length = request.headers.get("Content-Length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) throw new ApiError(413, "Request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "A JSON request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new ApiError(413, "Request is too large.");
      }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new ApiError(400, "Invalid JSON body."); }
}

export function validateActions(input: unknown): VisitAction[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_ACTIONS) throw new ApiError(400, `Use between 1 and ${MAX_ACTIONS} visit actions.`);
  return input.map((raw) => {
    const action = record(raw, ["type", "site", "value", "rowId", "kind", "x", "z",
      'setup','instrumentHeightMm','upperMm','lowerMm',
      "referenceTemperatureC", "conductivityMicroSPerCm", "instrumentTemperatureC", "differenceC"]);
    if (typeof action.type !== "string" || !(supportedActions as readonly string[]).includes(action.type)
      || typeof action.site !== "string" || !Object.prototype.hasOwnProperty.call(SITE, action.site)
      || typeof action.x !== "number" || !Number.isFinite(action.x) || Math.abs(action.x) > 100
      || typeof action.z !== "number" || !Number.isFinite(action.z) || Math.abs(action.z) > 100) {
      throw new ApiError(400, "Invalid visit action.");
    }
    if(action.type==='place-survey-occupation'){
      if((action.setup!==1&&action.setup!==2)||!Number.isSafeInteger(action.instrumentHeightMm)
        ||(action.instrumentHeightMm as number)<1200||(action.instrumentHeightMm as number)>1800
        ||action.site!==(action.setup===1?'benchmark':'benchmark-2')||action.value!==undefined||action.rowId!==undefined||action.kind!==undefined
        ||action.upperMm!==undefined||action.lowerMm!==undefined)throw new ApiError(400,'Invalid survey occupation.');
    }else if(action.type==='record-level-distance'){
      if(!Number.isSafeInteger(action.upperMm)||!Number.isSafeInteger(action.lowerMm)
        ||(action.lowerMm as number)<0||(action.upperMm as number)>5000||(action.upperMm as number)<=(action.lowerMm as number)
        ||action.setup!==undefined||action.instrumentHeightMm!==undefined||action.value!==undefined||action.kind!==undefined)throw new ApiError(400,'Invalid survey distance.');
    }else if(action.setup!==undefined||action.instrumentHeightMm!==undefined||action.upperMm!==undefined||action.lowerMm!==undefined)
      throw new ApiError(400,'This action does not accept occupation or distance fields.');
    if(action.type==='record-battery') {
      if(typeof action.value!=='number'||!Number.isInteger(action.value)||action.value<0||action.value>30000)throw new ApiError(400,'Invalid battery voltage.');
    } else if (READING_ACTIONS.has(action.type)||action.type==='record-corrected-head'||action.type==='record-instrument-raw') {
      if (typeof action.value !== "number" || !Number.isInteger(action.value) || action.value < 0 || action.value > 10_000) throw new ApiError(400, "Invalid reading value.");
    } else if (action.type === 'adjust-level-screw') {
      if (typeof action.value !== 'number' || !Number.isInteger(action.value) || action.value < -12 || action.value > 12)
        throw new ApiError(400, 'Invalid level screw setting.');
    } else if (action.type === 'adjust-staff-fore' || action.type === 'adjust-staff-side') {
      if (typeof action.value !== 'number' || !Number.isInteger(action.value) || action.value < -50 || action.value > 50)
        throw new ApiError(400, 'Invalid staff angle.');
    } else if (action.type === "photo") {
      if (typeof action.value !== "string" || action.value.length > 48) throw new ApiError(400, "Invalid evidence view.");
    } else if (action.value !== undefined) throw new ApiError(400, "This action does not accept a value.");
    if (action.type === "record-reading" || action.type === "add-reading-row") {
      if (typeof action.rowId !== "string" || !/^(arrival|departure|intermediate-[1-9]\d{0,3})$/.test(action.rowId)) {
        throw new ApiError(400, "Invalid reading row.");
      }
      if (action.type === "record-reading" && action.kind !== "staff" && action.kind !== "logger") throw new ApiError(400, "Invalid reading instrument.");
      if (action.type === "add-reading-row" && action.kind !== undefined) throw new ApiError(400, "Adding a row does not record an instrument.");
    } else if (action.type === 'adjust-level-screw') {
      if (typeof action.rowId !== 'string' || !/^screw-[012]$/.test(action.rowId) || action.kind !== undefined)
        throw new ApiError(400, 'Invalid level screw.');
    } else if (action.type === 'record-level-sight' || action.type === 'record-level-water-depth' || action.type==='record-level-distance'|| action.type === 'check-level-bubble'
      || action.type === 'adjust-staff-fore' || action.type === 'adjust-staff-side' || action.type === 'check-staff-plumb') {
      if (typeof action.rowId !== 'string' || !LEVEL_SIGHTS.some(s => s.id === action.rowId)
        || (action.type === 'record-level-water-depth' && !isWaterLevelSight(action.rowId)) || action.kind !== undefined)
        throw new ApiError(400, 'Invalid survey observation.');
    } else if (action.rowId !== undefined || action.kind !== undefined) throw new ApiError(400, "This action does not accept reading fields.");
    const spotFields = ["referenceTemperatureC", "conductivityMicroSPerCm", "instrumentTemperatureC", "differenceC"] as const;
    if (action.type === 'record-spot-check') {
      if (spotFields.some(field => typeof action[field] !== 'number' || !Number.isFinite(action[field])))
        throw new ApiError(400, 'Invalid spot-check values.');
      if ((action.referenceTemperatureC as number) < 0 || (action.referenceTemperatureC as number) > 40
        || (action.instrumentTemperatureC as number) < 0 || (action.instrumentTemperatureC as number) > 40
        || (action.conductivityMicroSPerCm as number) < 0 || (action.conductivityMicroSPerCm as number) > 2000
        || (action.differenceC as number) < 0 || (action.differenceC as number) > 40)
        throw new ApiError(400, 'Spot-check values outside field range.');
    } else if (spotFields.some(field => action[field] !== undefined)) throw new ApiError(400, 'This action does not accept spot-check values.');
    return { type: action.type, site: action.site as SiteId, x: action.x, z: action.z,
      ...(action.value !== undefined ? { value: action.value as number | string } : {}),
      ...(action.rowId !== undefined ? { rowId: action.rowId as string } : {}),
      ...(action.kind !== undefined ? { kind: action.kind as "staff" | "logger" } : {}),
      ...(action.type==='place-survey-occupation'?{setup:action.setup as 1|2,instrumentHeightMm:action.instrumentHeightMm as number}:{}),
      ...(action.type==='record-level-distance'?{upperMm:action.upperMm as number,lowerMm:action.lowerMm as number}:{}),
      ...(action.type !== 'record-spot-check' ? {} : {
        referenceTemperatureC: action.referenceTemperatureC as number,
        conductivityMicroSPerCm: action.conductivityMicroSPerCm as number,
        instrumentTemperatureC: action.instrumentTemperatureC as number,
        differenceC: action.differenceC as number,
      }) };
  });
}

export function createScoreService(options: ScoreServiceOptions) {
  const db = options.database;
  const now = options.now ?? Date.now;
  if (options.rateLimitSalt.length < 24) throw new Error("The score service needs a private rate-limit salt of at least 24 characters.");

  async function rateLimit(clientId: string, kind: string, limit: number, windowMs: number): Promise<void> {
    const current = now();
    const window = Math.floor(current / windowMs);
    const key = await digest(`${options.rateLimitSalt}:${kind}:${window}:${clientId}`);
    const expires = (window + 1) * windowMs;
    const result = await db.get<{ request_count: number }>(
      "INSERT INTO score_rate_limits (bucket_key, request_count, expires_at) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET request_count = request_count + 1 RETURNING request_count",
      [key, expires],
    );
    if (!result || result.request_count > limit) throw new ApiError(429, "Too many requests. Please try again later.", Math.max(1, Math.ceil((expires - current) / 1000)));
  }

  async function maintain(): Promise<void> {
    await db.run("DELETE FROM score_runs WHERE id IN (SELECT id FROM score_runs WHERE expires_at < ? AND id NOT IN (SELECT run_id FROM scores) LIMIT 100)", [now()]);
    await db.run("UPDATE scores SET requested_alias = NULL, moderation = 'rejected' WHERE run_id IN (SELECT run_id FROM scores WHERE moderation = 'pending' AND created_at < ? LIMIT 100)", [new Date(now() - 30 * RUN_LIFETIME_MS).toISOString()]);
  }

  async function admin(request: Request, path: string): Promise<Response> {
    if (!options.adminSecret || options.adminSecret.length < 32) throw new ApiError(404, "Not found.");
    const bearer = request.headers.get("Authorization") ?? "";
    if (!constantEqual(await digest(bearer), await digest(`Bearer ${options.adminSecret}`))) throw new ApiError(401, "Administrator authentication required.");
    if (path === "/api/admin/scores" && request.method === "GET") {
      const scores = await db.all("SELECT run_id AS runId, requested_alias AS requestedAlias, display_alias AS displayName, moderation, score, created_at AS createdAt FROM scores WHERE removed = 0 ORDER BY created_at DESC, run_id LIMIT 50");
      return json({ scores });
    }
    const runId = path.slice("/api/admin/scores/".length);
    if (!path.startsWith("/api/admin/scores/") || !ID_PATTERN.test(runId) || request.method !== "POST") throw new ApiError(404, "Not found.");
    const body = record(await readJson(request), ["action"]);
    if (!["approve", "reject", "remove"].includes(String(body.action))) throw new ApiError(400, "Choose approve, reject or remove.");
    const row = await db.get<ScoreRow>("SELECT * FROM scores WHERE run_id = ?", [runId]);
    if (!row) throw new ApiError(404, "Score not found.");
    if (body.action === "approve") {
      if (!row.requested_alias || row.moderation !== "pending" || row.removed) throw new ApiError(409, "This name is not awaiting review.");
      const approved = normaliseName(row.requested_alias);
      await db.run("UPDATE scores SET display_alias = ?, requested_alias = NULL, moderation = 'approved' WHERE run_id = ? AND moderation = 'pending' AND removed = 0", [approved, runId]);
    } else if (body.action === "reject") {
      if (row.moderation !== "pending" || row.removed) throw new ApiError(409, "Use remove for a published score.");
      await db.run("UPDATE scores SET display_alias = ?, requested_alias = NULL, moderation = 'rejected' WHERE run_id = ?", [fallbackNickname(runId), runId]);
    } else {
      await db.run("UPDATE scores SET removed = 1, requested_alias = NULL WHERE run_id = ?", [runId]);
    }
    await db.run("INSERT INTO score_moderation_events (id, run_id, action, created_at) VALUES (?, ?, ?, ?)", [crypto.randomUUID(), runId, String(body.action), new Date(now()).toISOString()]);
    return json({ ok: true });
  }

  return {
    /** clientId must come from the trusted transport, never a browser-supplied header. */
    async fetch(request: Request, clientId: string): Promise<Response> {
      try {
        const url = new URL(request.url);
        const origin = request.headers.get("Origin");
        if (url.origin !== options.allowedOrigin || (origin && origin !== options.allowedOrigin)) throw new ApiError(403, "This request must come from the game origin.");
        if (request.headers.get("Sec-Fetch-Site") === "cross-site") throw new ApiError(403, "Cross-site requests are not accepted.");
        await rateLimit(clientId, "requests", 180, 60_000);
        // Board-only traffic also creates buckets. Keep expiry independent of players starting visits.
        await db.run("DELETE FROM score_rate_limits WHERE rowid IN (SELECT rowid FROM score_rate_limits WHERE expires_at <= ? LIMIT 1000)", [now()]);
        if (url.pathname.startsWith("/api/admin/")) return await admin(request, url.pathname);
        if (url.pathname === "/api/nicknames" && request.method === "GET") return json({ names: SAFE_NICKNAMES });
        if (url.pathname === "/api/scores" && request.method === "GET") {
          const scores = await db.all("SELECT display_alias AS name, display_alias AS alias, score, created_at AS createdAt FROM scores WHERE removed = 0 ORDER BY score DESC, created_at, run_id LIMIT 30");
          return json({ scores, scope: options.scope });
        }
        if (url.pathname === "/api/runs" && request.method === "POST") {
          const body = record(await readJson(request), ["rulesVersion"]);
          if (body.rulesVersion !== RULES_VERSION) throw new ApiError(410, RULES_UPDATE_MESSAGE);
          await rateLimit(clientId, "runs", 120, 60 * 60_000);
          await maintain();
          const runId = RUN_ID_PREFIX + crypto.randomUUID();
          const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
          const startedAt = new Date(now()).toISOString();
          await db.run("INSERT INTO score_runs (id, token_hash, started_at, expires_at) VALUES (?, ?, ?, ?)", [runId, await digest(token), startedAt, now() + RUN_LIFETIME_MS]);
          return json({ runId, token, startedAt, rulesVersion: RULES_VERSION }, 201);
        }
        if (url.pathname === "/api/scores" && request.method === "POST") {
          await rateLimit(clientId, "submissions", 120, 60 * 60_000);
          const body = record(await readJson(request), ["runId", "token", "name", "alias", "actions", "rulesVersion"]);
          const hasName = Object.prototype.hasOwnProperty.call(body, "name");
          const hasAlias = Object.prototype.hasOwnProperty.call(body, "alias");
          if (hasName && hasAlias) throw new ApiError(400, "Send one name field.");
          if (typeof body.runId !== "string" || !ID_PATTERN.test(body.runId)
            || typeof body.token !== "string" || !/^[a-f0-9]{64}$/.test(body.token)) throw new ApiError(400, "Invalid run credentials.");
          const run = await db.get<RunRow>("SELECT * FROM score_runs WHERE id = ?", [body.runId]);
          if (!run || !constantEqual(run.token_hash, await digest(body.token))) throw new ApiError(403, "Run credentials were not accepted.");
          const name = hasName ? normaliseName(body.name) : normaliseAlias(body.alias).alias;
          const actions = validateActions(body.actions);
          // Keep the stored request format stable so valid retries from older clients still match.
          const requestHash = await digest(JSON.stringify({ alias: name, actions }));
          const existing = await db.get<ScoreRow>("SELECT * FROM scores WHERE run_id = ?", [run.id]);
          if (existing) {
            if (existing.removed) throw new ApiError(410, "This score has been removed.");
            if (!constantEqual(existing.request_hash, requestHash)) throw new ApiError(409, "This visit has already submitted a different record.");
            return json({ score: existing.score, name: existing.display_alias, alias: existing.display_alias, moderation: existing.moderation === "pending" ? "pending" : "approved" });
          }
          if (!run.id.startsWith(RUN_ID_PREFIX) || body.rulesVersion !== RULES_VERSION) throw new ApiError(410, RULES_UPDATE_MESSAGE);
          if (run.expires_at <= now()) throw new ApiError(410, "This run has expired. Start another visit.");
          let state = createInitialVisitState({ now: new Date(run.started_at), runId: run.id });
          try { for (const action of actions) state = applyVisitAction(state, action); }
          catch { throw new ApiError(422, "The visit record contains an unavailable or invalid field action."); }
          if (!state.finished) throw new ApiError(422, "Finish the site visit before submitting its score.");
          const score = calculateScore(state).total;
          if (!Number.isInteger(score) || score < 0 || score > 1000) throw new ApiError(422, "The visit score could not be verified.");
          await db.run("INSERT INTO scores (run_id, score, display_alias, requested_alias, moderation, request_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(run_id) DO NOTHING", [run.id, score, name, null, "approved", requestHash, new Date(now()).toISOString()]);
          const saved = await db.get<ScoreRow>("SELECT * FROM scores WHERE run_id = ?", [run.id]);
          if (!saved || !constantEqual(saved.request_hash, requestHash)) throw new ApiError(409, "This visit has already submitted a different record.");
          return json({ score: saved.score, name: saved.display_alias, alias: saved.display_alias, moderation: saved.moderation }, 201);
        }
        throw new ApiError(404, "Not found.");
      } catch (error) {
        if (error instanceof ApiError) return json({ error: error.message }, error.status, error.retryAfter);
        if (error instanceof NameError) return json({ error: error.message }, 400);
        // Do not expose SQL, request payloads, tokens or private names in errors.
        return json({ error: "The shared score service is temporarily unavailable." }, 503);
      }
    },
  };
}
