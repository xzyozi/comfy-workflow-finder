// 画像と配布 zip からのワークフローの追加（CWF-DD-001 F-W07）。
import type { ArchiveInspection, ImageWorkflowsQuery, ImageWorkflowsResponse } from "@cwf/shared";
import type { AppState, NewDocument } from "../state/types.js";

export interface AttachApi {
  imageWorkflows(query: ImageWorkflowsQuery, signal?: AbortSignal): Promise<ImageWorkflowsResponse>;
  inspectArchive(
    target: { readonly modelVersionId: number; readonly fileId: number },
    signal?: AbortSignal,
  ): Promise<ArchiveInspection>;
}

export interface AttachStore {
  readonly state: AppState;
  attachWorkflows(documents: readonly NewDocument[]): Promise<unknown>;
}

export function imageDocId(civitaiImageId: number): string {
  return `image:${civitaiImageId}`;
}

export function archiveDocId(modelVersionId: number, fileId: number, entryPath: string): string {
  return `archive:${modelVersionId}:${fileId}:${entryPath}`;
}

/** モデルバージョン ID を持つモデルのキー。見つからなければ null。 */
export function findItemKeyByVersion(state: AppState, modelVersionId: number | null): string | null {
  if (modelVersionId === null) {
    return null;
  }
  for (const [key, item] of Object.entries(state.items)) {
    if (item.versions.some((version) => version.modelVersionId === modelVersionId)) {
      return key;
    }
  }
  return null;
}

/** IF-002 を1ページ分呼び、取り出したワークフローを追加する。件数は表示用に返し、保存しない。 */
export async function attachImageWorkflows(
  api: AttachApi,
  store: AttachStore,
  query: ImageWorkflowsQuery,
  signal?: AbortSignal,
): Promise<{ readonly response: ImageWorkflowsResponse; readonly attachedCount: number }> {
  const response = await api.imageWorkflows(query, signal);
  const documents: NewDocument[] = response.workflows.map((workflow) => ({
    docId: imageDocId(workflow.civitaiImageId),
    itemKey: findItemKeyByVersion(store.state, workflow.civitaiModelVersionId),
    source: {
      kind: "image",
      civitaiImageId: workflow.civitaiImageId,
      imageUrl: workflow.imageUrl,
      modelVersionId: workflow.civitaiModelVersionId,
    },
    apiPrompt: workflow.apiPrompt,
    uiWorkflow: workflow.uiWorkflow,
  }));
  await store.attachWorkflows(documents);
  return { response, attachedCount: documents.length };
}

/** IF-003 を呼び、zip から取り出したワークフローを、呼び出し元のモデルに紐づけて追加する。 */
export async function attachArchiveWorkflows(
  api: AttachApi,
  store: AttachStore,
  target: { readonly itemKey: string; readonly modelVersionId: number; readonly fileId: number },
  signal?: AbortSignal,
): Promise<{ readonly inspection: ArchiveInspection; readonly attachedCount: number }> {
  const inspection = await api.inspectArchive(
    { modelVersionId: target.modelVersionId, fileId: target.fileId },
    signal,
  );
  const documents: NewDocument[] = inspection.workflows.map((workflow) => ({
    docId: archiveDocId(target.modelVersionId, target.fileId, workflow.entryPath),
    itemKey: target.itemKey,
    source: {
      kind: "archive",
      modelVersionId: target.modelVersionId,
      fileId: target.fileId,
      entryPath: workflow.entryPath,
    },
    apiPrompt: workflow.apiPrompt,
    uiWorkflow: workflow.uiWorkflow,
  }));
  await store.attachWorkflows(documents);
  return { inspection, attachedCount: documents.length };
}
