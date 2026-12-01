// HTTP ルーター（CWF-DD-001 F-S01、CWF-IF-001 §2〜4）。
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  ArchiveInspection,
  HealthResponse,
  ImageWorkflowsQuery,
  ImageWorkflowsResponse,
  WorkflowSearchQuery,
  WorkflowSearchResponse,
} from "@cwf/shared";
import type { Logger } from "../civitai/client.js";
import { ApiError } from "../errors.js";
import { contentTypeOf, resolveStaticFile } from "./static-files.js";
import { parseImageWorkflows, parsePositiveInteger, parseWorkflowSearch } from "./validate.js";

/** API の処理本体。テストでは差し替える。 */
export interface ApiServices {
  searchWorkflows(query: WorkflowSearchQuery, requestId: string): Promise<WorkflowSearchResponse>;
  collectImageWorkflows(query: ImageWorkflowsQuery, requestId: string): Promise<ImageWorkflowsResponse>;
  inspectArchive(
    target: { readonly modelVersionId: number; readonly fileId: number },
    requestId: string,
  ): Promise<ArchiveInspection>;
}

export interface RequestHandlerOptions {
  readonly services: ApiServices;
  readonly version: string;
  readonly syncMode: string;
  readonly staticDir: string;
  readonly logger: Logger;
  readonly newRequestId?: () => string;
  readonly now?: () => number;
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

const API_PREFIX = "/api/";
const ARCHIVE_PATH = /^\/api\/v1\/archives\/([^/]+)\/([^/]+)$/;

const COMMON_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
};

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  requestId: string,
  extraHeaders: Readonly<Record<string, string>> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...COMMON_HEADERS,
    ...extraHeaders,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "X-Request-Id": requestId,
  });
  res.end(payload);
}

function sendText(res: ServerResponse, status: number, text: string, requestId: string, extraHeaders: Readonly<Record<string, string>> = {}): void {
  res.writeHead(status, {
    ...COMMON_HEADERS,
    ...extraHeaders,
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "X-Request-Id": requestId,
  });
  res.end(text);
}

function sendError(res: ServerResponse, error: ApiError, requestId: string): void {
  const headers: Record<string, string> = {};
  if (error.code === "METHOD_NOT_ALLOWED") {
    headers.Allow = "GET";
  }
  if (error.code === "UPSTREAM_RATE_LIMITED" && error.retryAfterSec !== null) {
    headers["Retry-After"] = String(error.retryAfterSec);
  }
  sendJson(res, error.status, error.toBody(), requestId, headers);
}

async function handleApi(
  options: RequestHandlerOptions,
  method: string,
  url: URL,
  requestId: string,
): Promise<{ status: number; body: unknown }> {
  if (method !== "GET") {
    throw new ApiError("METHOD_NOT_ALLOWED", "GET 以外のメソッドは使えません");
  }
  const { pathname, searchParams } = url;

  if (pathname === "/api/v1/health") {
    const body: HealthResponse = { status: "ok", version: options.version, syncMode: options.syncMode };
    return { status: 200, body };
  }
  if (pathname === "/api/v1/workflows") {
    const query = parseWorkflowSearch(searchParams);
    return { status: 200, body: await options.services.searchWorkflows(query, requestId) };
  }
  if (pathname === "/api/v1/image-workflows") {
    const query = parseImageWorkflows(searchParams);
    return { status: 200, body: await options.services.collectImageWorkflows(query, requestId) };
  }
  const archive = ARCHIVE_PATH.exec(pathname);
  if (archive !== null) {
    if ([...searchParams.keys()].length > 0) {
      throw new ApiError("INVALID_PARAMETER", "このパスはクエリを受け付けません");
    }
    const modelVersionId = parsePositiveInteger(archive[1] ?? "", "modelVersionId");
    const fileId = parsePositiveInteger(archive[2] ?? "", "fileId");
    return { status: 200, body: await options.services.inspectArchive({ modelVersionId, fileId }, requestId) };
  }
  throw new ApiError("NOT_FOUND", "指定したパスはありません");
}

async function handleStatic(
  options: RequestHandlerOptions,
  method: string,
  url: URL,
  requestId: string,
  res: ServerResponse,
): Promise<number> {
  if (method !== "GET" && method !== "HEAD") {
    sendText(res, 405, "Method Not Allowed", requestId, { Allow: "GET, HEAD" });
    return 405;
  }
  const filePath = await resolveStaticFile(options.staticDir, url.pathname);
  if (filePath === null) {
    sendText(res, 404, "Not Found", requestId);
    return 404;
  }
  res.writeHead(200, {
    ...COMMON_HEADERS,
    "Content-Type": contentTypeOf(filePath),
    "X-Request-Id": requestId,
  });
  if (method === "HEAD") {
    res.end();
    return 200;
  }
  const stream = createReadStream(filePath);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
  return 200;
}

function parseRequestUrl(raw: string | undefined): URL | null {
  try {
    return new URL(raw ?? "/", "http://localhost");
  } catch {
    return null;
  }
}

/** リクエストを処理する関数を作る。CORS のヘッダーは返さない（同じオリジンだけで使う）。 */
export function createRequestHandler(options: RequestHandlerOptions): Handler {
  const newRequestId = options.newRequestId ?? randomUUID;
  const now = options.now ?? Date.now;

  return (req, res) => {
    const requestId = newRequestId();
    const startedAt = now();
    const method = req.method ?? "GET";
    const url = parseRequestUrl(req.url);
    if (url === null) {
      sendText(res, 400, "Bad Request", requestId);
      options.logger.log({ type: "request", requestId, method, path: null, status: 400, durationMs: now() - startedAt });
      return;
    }

    const finish = (status: number, errorCode: string | null = null): void => {
      // クエリ文字列は記録しない。
      options.logger.log({
        type: "request",
        requestId,
        method,
        path: url.pathname,
        status,
        errorCode,
        durationMs: now() - startedAt,
      });
    };

    const run = async (): Promise<void> => {
      if (!url.pathname.startsWith(API_PREFIX)) {
        finish(await handleStatic(options, method, url, requestId, res));
        return;
      }
      try {
        const result = await handleApi(options, method, url, requestId);
        sendJson(res, result.status, result.body, requestId);
        finish(result.status);
      } catch (error) {
        const apiError =
          error instanceof ApiError ? error : new ApiError("INTERNAL_ERROR", "中継サーバー内部でエラーが発生しました");
        if (!(error instanceof ApiError)) {
          options.logger.log({
            type: "internal-error",
            requestId,
            errorName: error instanceof Error ? error.name : typeof error,
          });
        }
        sendError(res, apiError, requestId);
        finish(apiError.status, apiError.code);
      }
    };

    run().catch(() => {
      if (!res.headersSent) {
        sendText(res, 500, "Internal Server Error", requestId);
      } else {
        res.destroy();
      }
      finish(500, "INTERNAL_ERROR");
    });
  };
}
