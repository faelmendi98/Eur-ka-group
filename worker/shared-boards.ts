/**
 * Standalone service. The caller supplies authenticated user IDs, project
 * authorization and parameterized SQL access; none of those come from a body.
 * SQL adapters must execute each statement atomically on the primary database.
 */
export interface SharedBoardsDatabase {
  first<T>(sql: string, params: (string | number)[]): Promise<T | null>;
  all<T>(sql: string, params: (string | number)[]): Promise<T[]>;
}

export type BoardDocument = {
  id: string;
  name: string;
  summary: string;
  pages: unknown[];
  [key: string]: unknown;
};

type BoardRow = {
  id: string;
  source_board_id: string;
  content_json: string;
  revision: number;
};

type ImportRow = BoardRow & { import_json: string; deleted: number };

export type BoardImportIdentity = { browserId: string; importKey: string };

export type SharedBoard = {
  id: string;
  sourceBoardId: string;
  document: BoardDocument;
  revision: number;
};

export class SharedBoardsError extends Error {
  readonly code: "forbidden" | "invalid" | "conflict";
  constructor(code: "forbidden" | "invalid" | "conflict") {
    super(code);
    this.code = code;
  }
}

export type SharedBoardsDependencies = {
  db: SharedBoardsDatabase;
  dialect: "sqlite" | "postgres";
  authorize: (userId: string, projectId: string, access: "read" | "write") => Promise<boolean>;
};

const columns = "id, source_board_id, content_json, revision";
const leaseSeconds = 120;
const maxBytes = 5 * 1024 * 1024;

function serializeBoard(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SharedBoardsError("invalid");
  const board = value as Record<string, unknown>;
  if (typeof board.id !== "string" || !board.id || board.id.length > 200 ||
      typeof board.name !== "string" || typeof board.summary !== "string" || !Array.isArray(board.pages)) {
    throw new SharedBoardsError("invalid");
  }
  let json: string;
  try { json = JSON.stringify(value); } catch { throw new SharedBoardsError("invalid"); }
  if (typeof json !== "string" || new TextEncoder().encode(json).length > maxBytes) throw new SharedBoardsError("invalid");
  return json;
}

function boardFromRow(row: BoardRow): SharedBoard {
  return { id: row.id, sourceBoardId: row.source_board_id, document: JSON.parse(row.content_json) as BoardDocument, revision: Number(row.revision) };
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : item,
  );
}

export function createSharedBoardsService(deps: SharedBoardsDependencies) {
  // Database time prevents clients or application nodes from extending leases via their clocks.
  const now = deps.dialect === "sqlite"
    ? "CAST(strftime('%s','now') AS INTEGER)"
    : "CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp())) AS BIGINT)";

  async function check(userId: string, projectId: string, access: "read" | "write") {
    if (!userId || !projectId) throw new SharedBoardsError("invalid");
    if (!await deps.authorize(userId, projectId, access)) throw new SharedBoardsError("forbidden");
  }

  return {
    async list(userId: string, projectId: string): Promise<SharedBoard[]> {
      await check(userId, projectId, "read");
      const rows = await deps.db.all<BoardRow>(`SELECT ${columns} FROM shared_boards WHERE project_id=? AND deleted=0 ORDER BY id`, [projectId]);
      return rows.map(boardFromRow);
    },

    async importLocalBoard(userId: string, projectId: string, document: unknown, identity: BoardImportIdentity): Promise<SharedBoard> {
      await check(userId, projectId, "write");
      if (!identity || typeof identity.browserId !== "string" || !identity.browserId || identity.browserId.length > 200 ||
          typeof identity.importKey !== "string" || !identity.importKey || identity.importKey.length > 200) throw new SharedBoardsError("invalid");
      const original = JSON.parse(serializeBoard(document)) as BoardDocument;
      const importJson = canonicalJson(original);
      const id = `board-${crypto.randomUUID()}`;
      const content = serializeBoard({ ...original, id });
      const row = await deps.db.first<BoardRow>(
        `INSERT INTO shared_boards (project_id,id,source_board_id,browser_id,import_key,import_json,content_json)
         VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING ${columns}`,
        [projectId, id, original.id, identity.browserId, identity.importKey, importJson, content],
      );
      if (row) return boardFromRow(row);
      const existing = await deps.db.first<ImportRow>(
        `SELECT ${columns}, import_json, deleted FROM shared_boards
         WHERE project_id=? AND browser_id=? AND source_board_id=? AND import_key=?`,
        [projectId, identity.browserId, original.id, identity.importKey],
      );
      if (!existing || Number(existing.deleted) !== 0 || existing.import_json !== importJson) throw new SharedBoardsError("conflict");
      return boardFromRow(existing);
    },

    async acquire(userId: string, projectId: string, boardId: string): Promise<{ token: string; expiresAt: number }> {
      await check(userId, projectId, "write");
      const token = crypto.randomUUID();
      const row = await deps.db.first<{ lock_expires_at: number }>(
        `UPDATE shared_boards SET lock_owner=?, lock_token=?, lock_expires_at=${now}+?
         WHERE project_id=? AND id=? AND deleted=0 AND (lock_token IS NULL OR lock_expires_at<=${now})
         RETURNING lock_expires_at`,
        [userId, token, leaseSeconds, projectId, boardId],
      );
      if (!row) throw new SharedBoardsError("conflict");
      return { token, expiresAt: Number(row.lock_expires_at) };
    },

    async renew(userId: string, projectId: string, boardId: string, token: string): Promise<{ expiresAt: number }> {
      await check(userId, projectId, "write");
      const row = await deps.db.first<{ lock_expires_at: number }>(
        `UPDATE shared_boards SET lock_expires_at=${now}+?
         WHERE project_id=? AND id=? AND deleted=0 AND lock_owner=? AND lock_token=? AND lock_expires_at>${now}
         RETURNING lock_expires_at`,
        [leaseSeconds, projectId, boardId, userId, token],
      );
      if (!row) throw new SharedBoardsError("conflict");
      return { expiresAt: Number(row.lock_expires_at) };
    },

    async save(userId: string, projectId: string, boardId: string, token: string, revision: number, document: unknown): Promise<SharedBoard> {
      await check(userId, projectId, "write");
      if (!Number.isSafeInteger(revision) || revision < 1) throw new SharedBoardsError("invalid");
      const content = serializeBoard(document);
      if ((JSON.parse(content) as BoardDocument).id !== boardId) throw new SharedBoardsError("invalid");
      const row = await deps.db.first<BoardRow>(
        `UPDATE shared_boards SET content_json=?, revision=revision+1
         WHERE project_id=? AND id=? AND deleted=0 AND lock_owner=? AND lock_token=? AND lock_expires_at>${now} AND revision=?
         RETURNING ${columns}`,
        [content, projectId, boardId, userId, token, revision],
      );
      if (!row) throw new SharedBoardsError("conflict");
      return boardFromRow(row);
    },

    async release(userId: string, projectId: string, boardId: string, token: string): Promise<void> {
      await check(userId, projectId, "write");
      const row = await deps.db.first<{ id: string }>(
        `UPDATE shared_boards SET lock_owner=NULL, lock_token=NULL, lock_expires_at=NULL
         WHERE project_id=? AND id=? AND deleted=0 AND lock_owner=? AND lock_token=? AND lock_expires_at>${now} RETURNING id`,
        [projectId, boardId, userId, token],
      );
      if (!row) throw new SharedBoardsError("conflict");
    },

    async delete(userId: string, projectId: string, boardId: string, token: string, revision: number): Promise<void> {
      await check(userId, projectId, "write");
      if (!Number.isSafeInteger(revision) || revision < 1) throw new SharedBoardsError("invalid");
      const row = await deps.db.first<{ id: string }>(
        `UPDATE shared_boards SET deleted=1, revision=revision+1, lock_owner=NULL, lock_token=NULL, lock_expires_at=NULL
         WHERE project_id=? AND id=? AND deleted=0 AND lock_owner=? AND lock_token=? AND lock_expires_at>${now} AND revision=?
         RETURNING id`,
        [projectId, boardId, userId, token, revision],
      );
      if (!row) throw new SharedBoardsError("conflict");
    },
  };
}
