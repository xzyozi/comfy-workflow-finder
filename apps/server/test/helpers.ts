// テスト用の部品。Civitai へは通信しない（CWF-ENV-001 QG-003）。
import type { CivitaiClientOptions, Logger } from "../src/civitai/client.js";

export interface FakeClock {
  now(): number;
  sleep(ms: number): Promise<void>;
  advance(ms: number): void;
  readonly sleeps: number[];
}

/** sleep で時刻を進める時計。実際には待たない。 */
export function fakeClock(start = 1_000_000): FakeClock {
  let current = start;
  const sleeps: number[] = [];
  return {
    now: () => current,
    sleep: async (ms) => {
      sleeps.push(ms);
      current += ms;
    },
    advance: (ms) => {
      current += ms;
    },
    sleeps,
  };
}

export interface RecordingLogger extends Logger {
  readonly entries: Record<string, unknown>[];
}

export function recordingLogger(): RecordingLogger {
  const entries: Record<string, unknown>[] = [];
  return {
    entries,
    log(entry) {
      entries.push({ ...entry });
    },
  };
}

export interface FetchCall {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly redirect: string | undefined;
}

export type FakeHandler = (call: FetchCall, index: number) => Response | Promise<Response>;

/** 呼び出しを記録する fetch。応答は handler が返す。 */
export function fakeFetch(handler: FakeHandler): { fetch: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const impl = async (input: unknown, init?: { headers?: unknown; redirect?: string }): Promise<Response> => {
    const call: FetchCall = {
      url: String(input),
      headers: { ...((init?.headers ?? {}) as Record<string, string>) },
      redirect: init?.redirect,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return { fetch: impl as typeof fetch, calls };
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function clientOptions(overrides: Partial<CivitaiClientOptions> = {}): CivitaiClientOptions {
  return {
    baseUrl: new URL("https://civitai.com"),
    token: null,
    browsingLevel: 1,
    requestIntervalMs: 1_000,
    timeoutMs: 30_000,
    archiveTimeoutMs: 300_000,
    maxRetries: 3,
    downloadHosts: ["civitai.com"],
    ...overrides,
  };
}
