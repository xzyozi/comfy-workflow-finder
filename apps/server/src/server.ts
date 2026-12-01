// 中継サーバーの組み立て。設定から Civitai クライアントと API の処理本体を作り、HTTP サーバーにつなぐ。
import { once } from "node:events";
import { type Server, createServer } from "node:http";
import type { ImageWorkflowsQuery, WorkflowSearchQuery } from "@cwf/shared";
import { inspectArchive } from "./archive/inspect.js";
import { CivitaiClient, type CivitaiClientDeps, type Logger } from "./civitai/client.js";
import { normalizeImagesResponse, normalizeModelsResponse } from "./civitai/normalize.js";
import type { ServerConfig } from "./config.js";
import { type ApiServices, createRequestHandler } from "./http/router.js";
import { ARCHIVE_TIMEOUT_MS } from "./limits.js";

/** 標準出力へ1行の JSON で記録する。 */
export const stdoutLogger: Logger = {
  log(entry) {
    process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);
  },
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Civitai クライアントを使う API の処理本体（CWF-DD-001 F-S03〜F-S05）。 */
export function createApiServices(client: CivitaiClient, archiveMaxBytes: number): ApiServices {
  return {
    async searchWorkflows(query: WorkflowSearchQuery, requestId: string) {
      const body = await client.getJson(
        "IF-101",
        "/api/v1/models",
        {
          types: ["Workflows", "ComfyWorkflows"],
          query: query.query,
          baseModels: query.baseModels,
          sort: query.sort,
          period: query.period,
          tag: query.tag,
          username: query.username,
          nsfw: query.nsfw === undefined ? undefined : String(query.nsfw),
          cursor: query.cursor,
          limit: query.limit,
        },
        requestId,
      );
      return normalizeModelsResponse(body);
    },
    async collectImageWorkflows(query: ImageWorkflowsQuery, requestId: string) {
      const body = await client.getJson(
        "IF-102",
        "/api/v1/images",
        {
          withMeta: "true",
          modelId: query.modelId,
          modelVersionId: query.modelVersionId,
          baseModels: query.baseModels,
          browsingLevel: query.nsfw === undefined ? undefined : query.nsfw ? 31 : 1,
          cursor: query.cursor,
          limit: query.limit,
        },
        requestId,
      );
      return normalizeImagesResponse(body);
    },
    inspectArchive(target, requestId) {
      return inspectArchive(client, { ...target, maxBytes: archiveMaxBytes }, requestId);
    },
  };
}

export interface AppServerDeps {
  readonly fetch?: typeof fetch;
  readonly logger?: Logger;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly version?: string;
}

export function createCivitaiClient(config: ServerConfig, deps: AppServerDeps = {}): CivitaiClient {
  const clientDeps: CivitaiClientDeps = {
    fetch: deps.fetch ?? fetch,
    sleep: deps.sleep ?? sleep,
    now: deps.now ?? Date.now,
    logger: deps.logger ?? stdoutLogger,
  };
  return new CivitaiClient(
    {
      baseUrl: config.civitaiBaseUrl,
      token: config.civitaiApiToken,
      browsingLevel: config.browsingLevel,
      requestIntervalMs: config.requestIntervalMs,
      timeoutMs: config.timeoutMs,
      archiveTimeoutMs: ARCHIVE_TIMEOUT_MS,
      maxRetries: config.maxRetries,
      downloadHosts: config.downloadHosts,
    },
    clientDeps,
  );
}

export function createAppServer(config: ServerConfig, deps: AppServerDeps = {}): Server {
  const client = createCivitaiClient(config, deps);
  const handler = createRequestHandler({
    services: createApiServices(client, config.archiveMaxBytes),
    version: deps.version ?? "0.0.0",
    syncMode: config.syncMode,
    staticDir: config.staticDir,
    logger: deps.logger ?? stdoutLogger,
  });
  return createServer(handler);
}

/** 設定の HOST と PORT で待ち受けを始める（既定は 127.0.0.1、NFR-05）。 */
export async function startAppServer(config: ServerConfig, deps: AppServerDeps = {}): Promise<Server> {
  const server = createAppServer(config, deps);
  server.listen(config.port, config.host);
  await once(server, "listening");
  return server;
}
