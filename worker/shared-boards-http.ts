import { createSharedBoardsService, SharedBoardsError } from "./shared-boards.ts";
import type { SharedBoardsDependencies } from "./shared-boards.ts";

export type SharedBoardsHttpDependencies = SharedBoardsDependencies & {
  // Return only a server-authenticated identity, or an authentication response.
  authenticate: (request: Request) => Promise<string | Response>;
  // Required for every mutation; implement CSRF/origin checks for the deployment.
  allowMutation: (request: Request, userId: string) => Promise<boolean>;
};

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const maxBodyBytes = 6 * 1024 * 1024;
const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

function reply(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, ...extra } });
}

function segment(value: string): string {
  try {
    const decoded = decodeURIComponent(value);
    if (decoded && decoded.length <= 200 && !/[\/\\\u0000-\u001f\u007f]/.test(decoded)) return decoded;
  } catch { /* Invalid percent encoding. */ }
  throw new HttpError(400, "invalid");
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if ((request.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new HttpError(415, "content_type");
  }
  const length = request.headers.get("content-length");
  if (length && /^\d+$/.test(length) && Number(length) > maxBodyBytes) throw new HttpError(413, "body_too_large");
  if (!request.body) throw new HttpError(400, "invalid");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBodyBytes) {
        void reader.cancel().catch(() => undefined);
        throw new HttpError(413, "body_too_large");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* Invalid JSON or UTF-8. */ }
  throw new HttpError(400, "invalid");
}

function text(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 200) throw new HttpError(400, "invalid");
  return value;
}

function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new HttpError(400, "invalid");
  return value;
}

/**
 * Returns null for unrelated paths, allowing a caller's existing router to run.
 * The supplied database must use primary, atomic parameterized statements.
 */
export function createSharedBoardsHttpHandler(deps: SharedBoardsHttpDependencies) {
  const service = createSharedBoardsService(deps);
  return async (request: Request): Promise<Response | null> => {
    const match = /^\/api\/v1\/global-projects\/([^/]+)\/boards(?:\/(.*))?$/.exec(new URL(request.url).pathname);
    if (!match) return null;
    try {
      const projectId = segment(match[1]);
      const tail = match[2] ? match[2].split("/") : [];
      let action: "list" | "import" | "acquire" | "renew" | "release" | "save" | "delete";
      let boardId = "";
      let allowed: string;
      if (tail.length === 0) { action = "list"; allowed = "GET"; }
      else if (tail.length === 1 && tail[0] === "import") { action = "import"; allowed = "POST"; }
      else if (tail.length === 1) {
        boardId = segment(tail[0]);
        action = request.method === "DELETE" ? "delete" : "save";
        allowed = "PUT, DELETE";
      } else if (tail.length === 2 && tail[1] === "lock") {
        boardId = segment(tail[0]); action = "acquire"; allowed = "POST";
      } else if (tail.length === 3 && tail[1] === "lock" && (tail[2] === "renew" || tail[2] === "release")) {
        boardId = segment(tail[0]); action = tail[2]; allowed = "POST";
      } else return reply({ error: "not_found", code: "not_found" }, 404);
      if (!allowed.split(", ").includes(request.method)) return reply({ error: "method_not_allowed", code: "method_not_allowed" }, 405, { allow: allowed });

      const authenticated = await deps.authenticate(request);
      if (authenticated instanceof Response) return authenticated;
      if (typeof authenticated !== "string" || !authenticated) throw new HttpError(401, "authentication_required");
      const userId = authenticated;
      if (action !== "list") {
        if (!await deps.allowMutation(request, userId)) throw new HttpError(403, "csrf_rejected");
        // Check before reading potentially large JSON; the service checks again.
        if (!await deps.authorize(userId, projectId, "write")) throw new SharedBoardsError("forbidden");
      }

      if (action === "list") return reply({ boards: await service.list(userId, projectId) });
      if (action === "acquire") return reply(await service.acquire(userId, projectId, boardId));
      const input = await jsonBody(request);
      if (action === "import") {
        const board = await service.importLocalBoard(userId, projectId, input.document, {
          browserId: text(input.browserId), importKey: text(input.importKey),
        });
        return reply({ board });
      }
      const token = text(input.token);
      if (action === "renew") return reply(await service.renew(userId, projectId, boardId, token));
      if (action === "release") { await service.release(userId, projectId, boardId, token); return reply({ ok: true }); }
      if (action === "delete") { await service.delete(userId, projectId, boardId, token, revision(input.revision)); return reply({ ok: true }); }
      return reply({ board: await service.save(userId, projectId, boardId, token, revision(input.revision), input.document) });
    } catch (error) {
      if (error instanceof HttpError) return reply({ error: error.code, code: error.code }, error.status);
      if (error instanceof SharedBoardsError) {
        const status = error.code === "invalid" ? 400 : error.code === "forbidden" ? 403 : 409;
        return reply({ error: error.code, code: error.code }, status);
      }
      return reply({ error: "internal_error", code: "internal_error" }, 500);
    }
  };
}
