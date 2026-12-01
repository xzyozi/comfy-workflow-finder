import { InMemoryStoragePort } from "@csu/core";
import { describe, expect, it } from "vitest";
import { type BootstrapDeps, acquireWebLock, bootstrapApp } from "../src/bootstrap/bootstrap.js";
import { createTestStore, sampleItem } from "./fixtures.js";

function deps(overrides: Partial<BootstrapDeps> = {}): BootstrapDeps & { opened: number } {
  const result = {
    opened: 0,
    acquireLock: () => Promise.resolve("acquired" as const),
    openStorage: () => {
      result.opened += 1;
      return Promise.resolve(new InMemoryStoragePort());
    },
    syncMode: "local",
    ...overrides,
  };
  return result;
}

describe("bootstrapApp", () => {
  // CWF-DD-001 TR-24
  it("ロックを取得できなければ、保存領域を開かずに locked を返す", async () => {
    const target = deps({ acquireLock: () => Promise.resolve("busy") });

    const result = await bootstrapApp(target);

    expect(result.status).toBe("locked");
    expect(target.opened).toBe(0);
  });

  it("保存済みのイベントから状態を復元して起動する", async () => {
    const existing = createTestStore();
    await existing.store.upsertItems([sampleItem(1)]);

    const result = await bootstrapApp(deps({ openStorage: () => Promise.resolve(existing.storage) }));

    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.store.state).toEqual(existing.store.state);
      expect(result.sync.mode).toBe("local");
    }
  });

  it("保存領域を開けない場合と、対応していない同期方式では failed を返す", async () => {
    const broken = await bootstrapApp(deps({ openStorage: () => Promise.reject(new Error("UnsupportedStorageVersion")) }));
    expect(broken.status).toBe("failed");

    const target = deps({ syncMode: "relay" });
    const unsupported = await bootstrapApp(target);
    expect(unsupported.status).toBe("failed");
    expect(target.opened).toBe(0);
  });

  it("Web Locks を使えない場合は unsupported を返す", async () => {
    expect((await bootstrapApp(deps({ acquireLock: () => Promise.resolve("unsupported") }))).status).toBe("unsupported");
  });
});

describe("acquireWebLock", () => {
  function fakeLocks(available: boolean): LockManager {
    return {
      request: (_name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
        const held = callback(available ? ({ name: "comfy-workflow-finder", mode: "exclusive" } as Lock) : null);
        return Promise.resolve(held);
      },
      query: () => Promise.resolve({ held: [], pending: [] }),
    } as unknown as LockManager;
  }

  it("取得できたら acquired、ほかのタブが持っていれば busy、API がなければ unsupported", async () => {
    expect(await acquireWebLock(fakeLocks(true))).toBe("acquired");
    expect(await acquireWebLock(fakeLocks(false))).toBe("busy");
    expect(await acquireWebLock(undefined)).toBe("unsupported");
  });
});
