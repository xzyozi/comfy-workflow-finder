// UI が使う部品の受け渡し。組み立て処理（bootstrap）が作って渡す。
// UI は同期境界・SyncEngine・@csu/transport-http を参照しない（NFR-08）。
import { createContext, useContext, useSyncExternalStore } from "react";
import type { ApiClient } from "../api/client.js";
import type { CollectionProgress, CollectionRunner } from "../app/collection-runner.js";
import type { CollectionSearcher } from "../app/search.js";
import type { AppStore } from "../state/app-store.js";
import type { AppState } from "../state/types.js";

export interface AppServices {
  readonly store: AppStore;
  readonly api: ApiClient;
  readonly runner: CollectionRunner;
  readonly searcher: CollectionSearcher;
  readonly appVersion: string;
}

export const ServicesContext = createContext<AppServices | null>(null);

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (services === null) {
    throw new Error("ServicesContext がありません");
  }
  return services;
}

/** 状態を購読する。状態の参照が変わったときだけ再描画する。 */
export function useAppState(): AppState {
  const { store } = useServices();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useCollectionProgress(): CollectionProgress {
  const { runner } = useServices();
  return useSyncExternalStore(runner.subscribe, runner.getSnapshot);
}

/** 例外を利用者向けの文に直す。 */
export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message !== "") {
    return error.message;
  }
  return "エラーが発生しました";
}
