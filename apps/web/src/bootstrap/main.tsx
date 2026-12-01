// ブラウザの起動（CWF-BD-001 C-00、CWF-DD-001 F-W06）。
// 組み立てた部品を UI に渡す。UI は同期境界を参照しない（NFR-08）。
import { createRoot } from "react-dom/client";
import { ApiClient } from "../api/client.js";
import { CollectionRunner } from "../app/collection-runner.js";
import { CollectionSearcher } from "../app/search.js";
import { App } from "../ui/App.js";
import { StartupMessage } from "../ui/StartupMessage.js";
import "../ui/styles.css";
import { bootstrapApp, browserBootstrapDeps } from "./bootstrap.js";

async function start(): Promise<void> {
  const container = document.getElementById("root");
  if (container === null) {
    throw new Error("#root がありません");
  }
  const root = createRoot(container);
  root.render(<StartupMessage status="loading" />);

  const result = await bootstrapApp(browserBootstrapDeps(__SYNC_MODE__));
  if (result.status !== "ready") {
    root.render(<StartupMessage status={result.status} />);
    return;
  }
  const api = new ApiClient();
  root.render(
    <App
      services={{
        store: result.store,
        api,
        runner: new CollectionRunner(api, result.store),
        searcher: new CollectionSearcher(),
        appVersion: __APP_VERSION__,
      }}
    />,
  );
}

void start();
