// 同期境界（CWF-BD-001 C-04、CWF-DD-001 F-W06）。同期の起動と停止を差し替え可能にする。
// v0.1 は同期しない実装（local）だけを持つ。方式 A の実装は、ここに SyncEngine を使うものを追加する。
// この境界を参照してよいのは組み立て処理（apps/web/src/bootstrap）だけである（NFR-08）。

export interface SyncBoundary {
  readonly mode: string;
  /** 同期を始める。失敗したら例外を投げる。 */
  start(): Promise<void>;
  stop(): void;
}

export const SUPPORTED_SYNC_MODES: readonly string[] = ["local"];

export class UnsupportedSyncModeError extends Error {
  constructor(mode: string) {
    super(`対応していない同期方式です: ${mode}`);
    this.name = "UnsupportedSyncModeError";
  }
}

/** 同期を行わない実装（方式 B）。 */
const localSync: SyncBoundary = {
  mode: "local",
  start: () => Promise.resolve(),
  stop: () => undefined,
};

export function createSyncBoundary(mode: string): SyncBoundary {
  if (mode === "local") {
    return localSync;
  }
  throw new UnsupportedSyncModeError(mode);
}
