// テスト用の自作データ（NFR-04）。
import { DomainStore, InMemoryStoragePort } from "@csu/core";
import type { JsonObject, WorkflowItem } from "@cwf/shared";
import { AppStore } from "../src/state/app-store.js";
import { reduceAppState } from "../src/state/reducer.js";
import { type AppState, INITIAL_STATE } from "../src/state/types.js";

export const UI_WORKFLOW: JsonObject = {
  nodes: [
    { id: 1, type: "CheckpointLoaderSimple", properties: { cnr_id: "comfy-core" }, widgets_values: ["base.safetensors"] },
    { id: 2, type: "SampleUpscaler", properties: { cnr_id: "sample-upscale-pack" } },
  ],
  links: [],
};

export const API_PROMPT: JsonObject = {
  "1": { class_type: "KSampler", inputs: {} },
};

export function sampleItem(id: number, overrides: Partial<WorkflowItem> = {}): WorkflowItem {
  return {
    civitaiModelId: id,
    name: `Workflow ${id}`,
    creatorUsername: "sample-user",
    descriptionHtml: `<p>description ${id}</p>`,
    tags: ["sample"],
    stats: { downloadCount: id, thumbsUpCount: 0 },
    thumbnailUrl: null,
    license: { allowCommercialUse: ["Image"], allowDerivatives: true },
    pageUrl: `https://civitai.com/models/${id}`,
    versions: [
      {
        modelVersionId: id * 10,
        name: "v1",
        baseModel: "SDXL 1.0",
        files: [{ fileId: id * 100, name: "workflow.zip", sizeBytes: 1_024, isZip: true }],
      },
    ],
    ...overrides,
  };
}

export interface TestStore {
  readonly storage: InMemoryStoragePort;
  readonly domain: DomainStore<AppState>;
  readonly store: AppStore;
}

/** InMemoryStoragePort を使う AppStore。時刻と eventId を固定する。 */
export function createTestStore(storage = new InMemoryStoragePort()): TestStore {
  let seq = 0;
  let tick = 0;
  const domain = new DomainStore<AppState>(storage, "local", reduceAppState, INITIAL_STATE, () => "2026-12-01T00:00:00.000Z");
  const store = new AppStore(domain, {
    newEventId: () => {
      seq += 1;
      return `event-${seq}`;
    },
    now: () => {
      tick += 1;
      return new Date(Date.UTC(2026, 11, 1, 0, 0, tick)).toISOString();
    },
  });
  return { storage, domain, store };
}
