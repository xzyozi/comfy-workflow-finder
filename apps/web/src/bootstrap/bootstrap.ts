// 組み立て処理（CWF-BD-001 C-00、CWF-DD-001 F-W06）。
// ロックの取得 → 保存領域を開く → DomainStore の復元 → 同期境界の起動、の順に行う。
import { DomainStore, type StoragePort } from "@csu/core";
import { IndexedDbStoragePort } from "@csu/storage-indexeddb";
import { AppStore } from "../state/app-store.js";
import { reduceAppState } from "../state/reducer.js";
import { type AppState, INITIAL_STATE } from "../state/types.js";
import { type SyncBoundary, createSyncBoundary } from "../sync/sync-boundary.js";

/** 同時に使えるタブを1つに限るロックの名前（CWF-DS-001 §3.2）。 */
export const LOCK_NAME = "comfy-workflow-finder";
/** IndexedDB の保存領域名（CWF-DS-001 §1.3）。 */
export const DB_NAME = "comfy-workflow-finder";
export const ROOM_ID = "local";

export type LockResult = "acquired" | "busy" | "unsupported";

export interface BootstrapDeps {
  acquireLock(): Promise<LockResult>;
  openStorage(): Promise<StoragePort>;
  readonly syncMode: string;
  requestPersist?(): Promise<unknown>;
}

export type BootstrapResult =
  | { readonly status: "ready"; readonly store: AppStore; readonly sync: SyncBoundary }
  | { readonly status: "locked" }
  | { readonly status: "unsupported" }
  | { readonly status: "failed"; readonly error: unknown };

/**
 * Web Locks API でロックの取得を試みる。取得できたロックはタブを閉じるまで保持する。
 * 待たずに結果を返す（ifAvailable）。
 */
export function acquireWebLock(locks: LockManager | undefined, name = LOCK_NAME): Promise<LockResult> {
  if (locks === undefined) {
    return Promise.resolve("unsupported");
  }
  return new Promise<LockResult>((resolve) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (lock === null) {
          resolve("busy");
          return undefined;
        }
        resolve("acquired");
        // 解決しない Promise を返し、タブを閉じるまでロックを保持する。
        return new Promise<never>(() => undefined);
      })
      .catch(() => resolve("unsupported"));
  });
}

/** 起動する。ロックを取得できない場合は、保存領域を開かず、状態を変更しない。 */
export async function bootstrapApp(deps: BootstrapDeps): Promise<BootstrapResult> {
  const lock = await deps.acquireLock();
  if (lock === "busy") {
    return { status: "locked" };
  }
  if (lock === "unsupported") {
    return { status: "unsupported" };
  }
  try {
    const sync = createSyncBoundary(deps.syncMode);
    const storage = await deps.openStorage();
    const domain = new DomainStore<AppState>(storage, ROOM_ID, reduceAppState, INITIAL_STATE);
    // 復元に失敗しても保存領域は削除しない（CWF-DD-001 F-W06）。
    await domain.restore();
    await sync.start();
    await deps.requestPersist?.().catch(() => undefined);
    return { status: "ready", store: new AppStore(domain), sync };
  } catch (error) {
    return { status: "failed", error };
  }
}

/** ブラウザで使う依存。 */
export function browserBootstrapDeps(syncMode: string): BootstrapDeps {
  return {
    acquireLock: () => acquireWebLock(globalThis.navigator?.locks),
    openStorage: () => IndexedDbStoragePort.open({ dbName: DB_NAME }),
    syncMode,
    requestPersist: () => globalThis.navigator?.storage?.persist() ?? Promise.resolve(false),
  };
}
