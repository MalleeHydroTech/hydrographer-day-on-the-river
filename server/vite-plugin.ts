import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { createScoreService, MAX_BODY_BYTES } from "./api";
import { SqliteScoreDatabase } from "./sqlite";

export function localPreviewEndpoint(value = process.env.RIVER_DUTY_PREVIEW_PORT, host = process.env.RIVER_DUTY_PREVIEW_HOST ?? '127.0.0.1') {
  const raw = value ?? "4193";
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("RIVER_DUTY_PREVIEW_PORT must be an integer from 1024 to 65535.");
  }
  const octets = host.split('.').map(Number);
  const privateAddress = /^\d+\.\d+\.\d+\.\d+$/.test(host) && octets.every(part => part >= 0 && part <= 255)
    && (octets[0] === 10 || octets[0] === 192 && octets[1] === 168 || octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
  if (host !== '127.0.0.1' && !privateAddress) throw new Error('RIVER_DUTY_PREVIEW_HOST must be loopback or a private IPv4 address.');
  const expectedHost = `${host}:${port}`;
  return { port, expectedHost, origin: `http://${expectedHost}` };
}

function privateSalt(directory: string): string {
  const filename = resolve(directory, "rate-limit-salt.txt");
  try { return readFileSync(filename, "utf8").trim(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const salt = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    try { writeFileSync(filename, salt, { flag: "wx", mode: 0o600 }); }
    catch (writeError) { if ((writeError as NodeJS.ErrnoException).code !== "EEXIST") throw writeError; }
    return readFileSync(filename, "utf8").trim();
  }
}

async function requestBody(request: IncomingMessage): Promise<ArrayBuffer | undefined> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const raw of request) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new RangeError("Request is too large.");
    chunks.push(chunk);
  }
  return Uint8Array.from(Buffer.concat(chunks)).buffer;
}

export function scoreServicePlugin(): Plugin {
  let root = process.cwd();
  function attach(middlewares: { use(handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void): unknown }, httpServer: { once(event: "close", callback: () => void): unknown } | null) {
    const { expectedHost, origin } = localPreviewEndpoint();
    const filename = process.env.RIVER_DUTY_SCORE_DB ?? resolve(root, "server/.data/scores.sqlite");
    mkdirSync(dirname(filename), { recursive: true });
    const db = new SqliteScoreDatabase(filename);
    const service = createScoreService({ database: db, scope: "local", allowedOrigin: origin,
      rateLimitSalt: privateSalt(dirname(filename)), adminSecret: process.env.SCORE_ADMIN_SECRET });
    httpServer?.once("close", () => db.close());
    middlewares.use((request, response, next) => {
      if (!request.url?.startsWith("/api/")) { next(); return; }
      void (async () => {
        try {
          if (request.headers.host !== expectedHost) {
            response.writeHead(403, { "Content-Type": "application/json" }); response.end(JSON.stringify({ error: `Open the local preview at ${expectedHost}.` })); return;
          }
          const body = await requestBody(request);
          if(request.url==='/api/graphics-diagnostic'&&request.method==='POST'){
            if(request.headers.origin!==origin) { response.writeHead(403);response.end();return; }
            const data=JSON.parse(Buffer.from(body??new ArrayBuffer(0)).toString('utf8'));
            if(!['shader-failed','context-lost','render-failed','load-failed','graphics-probe'].includes(data.code)) { response.writeHead(400);response.end();return; }
            const reportDirectory=resolve(dirname(filename),'graphics-diagnostics');mkdirSync(reportDirectory,{recursive:true});
            const reportFile=resolve(reportDirectory,`graphics-${Date.now()}-${crypto.randomUUID()}.json`);
            writeFileSync(reportFile,JSON.stringify({receivedAt:new Date().toISOString(),...data},null,2),{flag:'wx'});
            response.writeHead(201,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify({saved:true}));return;
          }
          const headers = new Headers();
          for (const [name, value] of Object.entries(request.headers)) {
            if (typeof value === "string") headers.set(name, value);
            else if (Array.isArray(value)) headers.set(name, value.join(", "));
          }
          const result = await service.fetch(new Request(new URL(request.url!, origin), { method: request.method, headers, body }), request.socket.remoteAddress ?? "loopback");
          response.writeHead(result.status, Object.fromEntries(result.headers.entries()));
          response.end(Buffer.from(await result.arrayBuffer()));
        } catch (error) {
          if (response.writableEnded) return;
          response.writeHead(error instanceof RangeError ? 413 : 503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          response.end(JSON.stringify({ error: error instanceof RangeError ? "Request is too large." : "The shared score service is temporarily unavailable." }));
        }
      })();
    });
  }
  return {
    name: "river-duty-shared-scores",
    configResolved(config) { root = config.root; },
    configureServer(server) { attach(server.middlewares, server.httpServer); },
    configurePreviewServer(server) { attach(server.middlewares, server.httpServer); },
  };
}
