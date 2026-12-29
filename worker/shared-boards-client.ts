import type { BoardImportIdentity } from "./shared-boards.ts";

type ImportEntry = { importKey: string; snapshot: string };

export type AutomaticBoardImportDependencies<T> = {
  storage: Pick<Storage, "getItem" | "setItem">;
  // Must serialize calls from all tabs for this origin and project.
  withProjectLock: <R>(projectId: string, work: () => Promise<R>) => Promise<R>;
  send: (projectId: string, document: unknown, identity: BoardImportIdentity) => Promise<T>;
};

/**
 * Call automatically when opening a project. No local board is ever overwritten.
 * The original snapshot and IDs are persisted before sending, so a failed
 * response can be retried even if the local board subsequently changes.
 */
export async function importLocalBoardsAutomatically<T>(
  projectId: string,
  deps: AutomaticBoardImportDependencies<T>,
): Promise<{ sourceId: string; result: T; localChanged: boolean }[]> {
  if (!projectId) throw new Error("invalid_project");
  return deps.withProjectLock(projectId, async () => {
    const raw = deps.storage.getItem(`eureka-project-boards:${projectId}`);
    if (raw === null) return [];
    const boards: unknown = JSON.parse(raw);
    if (!Array.isArray(boards)) throw new Error("invalid_local_boards");
    const seen = new Set<string>();
    for (const board of boards) {
      if (!board || typeof board !== "object" || typeof board.id !== "string" ||
          !board.id || board.id.length > 200 || seen.has(board.id)) throw new Error("invalid_local_boards");
      seen.add(board.id);
    }

    const prefix = `eureka-shared-boards-import:${encodeURIComponent(projectId)}:`;
    const browserKey = `${prefix}browser`;
    let browserId = deps.storage.getItem(browserKey);
    if (browserId === null) {
      browserId = crypto.randomUUID();
      deps.storage.setItem(browserKey, browserId);
    }
    if (!browserId || browserId.length > 200) throw new Error("invalid_import_metadata");

    const results: { sourceId: string; result: T; localChanged: boolean }[] = [];
    for (const board of boards) {
      const sourceId: string = board.id;
      const key = `${prefix}board:${encodeURIComponent(sourceId)}`;
      const current = JSON.stringify(board);
      const stored = deps.storage.getItem(key);
      let entry: ImportEntry;
      if (stored === null) {
        entry = { importKey: crypto.randomUUID(), snapshot: current };
        deps.storage.setItem(key, JSON.stringify(entry));
      } else {
        entry = JSON.parse(stored) as ImportEntry;
        if (!entry || typeof entry.importKey !== "string" || !entry.importKey || entry.importKey.length > 200 ||
            typeof entry.snapshot !== "string") throw new Error("invalid_import_metadata");
      }
      const snapshot: unknown = JSON.parse(entry.snapshot);
      if (!snapshot || typeof snapshot !== "object" || !("id" in snapshot) || snapshot.id !== sourceId) {
        throw new Error("invalid_import_metadata");
      }
      const result = await deps.send(projectId, snapshot, { browserId, importKey: entry.importKey });
      results.push({ sourceId, result, localChanged: current !== entry.snapshot });
    }
    return results;
  });
}
