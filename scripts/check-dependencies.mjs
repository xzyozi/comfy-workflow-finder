// 依存方向の検査（CWF-ENV-001 QG-006）。
//   - packages/shared/src: 外部パッケージと Node 組み込みモジュールに依存しない（CWF-BD-001 C-09）。
//   - apps/web/src/ui と apps/web/src/state: 同期処理を参照しない（NFR-08）。
// 対象のフォルダがまだない場合は、その検査を省略する。
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts"];
const SYNC_DIR = path.join(repoRoot, "apps", "web", "src", "sync");
const SYNC_PACKAGES = new Set(["@csu/transport-http", "@csu/relay"]);

function toPosix(filePath) {
  return filePath.split(path.sep).join("/");
}

function isRelative(specifier) {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

function packageName(specifier) {
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return parts[0] ?? specifier;
}

function isInside(dir, target) {
  const relative = path.relative(dir, target);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

async function listSourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(full)));
    } else if (
      entry.isFile() &&
      SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext))
    ) {
      files.push(full);
    }
  }
  return files;
}

function namesOf(elements) {
  return elements.map((element) => (element.propertyName ?? element.name).text);
}

function collectImports(fileName, text) {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.ESNext,
    true,
    kind,
  );
  const imports = [];
  const nonLiteralDynamicImportLines = [];
  const lineOf = (node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      const bindings = node.importClause?.namedBindings;
      const wholeModule =
        bindings !== undefined && ts.isNamespaceImport(bindings);
      const names =
        bindings !== undefined && ts.isNamedImports(bindings)
          ? namesOf(bindings.elements)
          : [];
      imports.push({
        specifier: node.moduleSpecifier.text,
        names,
        wholeModule,
        line: lineOf(node),
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      const clause = node.exportClause;
      const wholeModule = clause === undefined || ts.isNamespaceExport(clause);
      const names =
        clause !== undefined && ts.isNamedExports(clause)
          ? namesOf(clause.elements)
          : [];
      imports.push({
        specifier: node.moduleSpecifier.text,
        names,
        wholeModule,
        line: lineOf(node),
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const [argument] = node.arguments;
      if (argument !== undefined && ts.isStringLiteralLike(argument)) {
        imports.push({
          specifier: argument.text,
          names: [],
          wholeModule: true,
          line: lineOf(node),
        });
      } else {
        nonLiteralDynamicImportLines.push(lineOf(node));
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return { imports, nonLiteralDynamicImportLines };
}

function checkShared(entry, context) {
  if (isRelative(entry.specifier)) {
    const resolved = path.resolve(path.dirname(context.file), entry.specifier);
    return isInside(context.dir, resolved)
      ? null
      : "src の外を指す相対 import は禁止です";
  }
  return "外部パッケージと Node 組み込みモジュールへの依存は禁止です（CWF-BD-001 C-09）";
}

function checkUiAndState(entry, context) {
  if (isRelative(entry.specifier)) {
    const resolved = path.resolve(path.dirname(context.file), entry.specifier);
    return isInside(SYNC_DIR, resolved)
      ? "同期境界（apps/web/src/sync）の import は禁止です（NFR-08）"
      : null;
  }
  const name = packageName(entry.specifier);
  if (SYNC_PACKAGES.has(name)) {
    return `${name} の import は禁止です（NFR-08）`;
  }
  if (name === "@csu/core") {
    if (entry.wholeModule) {
      return "@csu/core の名前空間 import は SyncEngine を参照できるため禁止です（NFR-08）";
    }
    if (entry.names.includes("SyncEngine")) {
      return "@csu/core の SyncEngine の import は禁止です（NFR-08）";
    }
  }
  return null;
}

const RULES = [
  {
    label: "共有定義（packages/shared/src）",
    dirs: ["packages/shared/src"],
    check: checkShared,
  },
  {
    label: "UI と状態管理（apps/web/src/ui、apps/web/src/state）",
    dirs: ["apps/web/src/ui", "apps/web/src/state"],
    check: checkUiAndState,
  },
];

async function main() {
  const errors = [];
  const summaries = [];

  for (const rule of RULES) {
    let fileCount = 0;
    for (const relativeDir of rule.dirs) {
      const dir = path.join(repoRoot, relativeDir);
      if (!existsSync(dir)) {
        continue;
      }
      for (const file of await listSourceFiles(dir)) {
        fileCount += 1;
        const shownFile = toPosix(path.relative(repoRoot, file));
        const text = await readFile(file, "utf8");
        const { imports, nonLiteralDynamicImportLines } = collectImports(
          file,
          text,
        );
        for (const line of nonLiteralDynamicImportLines) {
          errors.push(
            `${shownFile}:${line}: 文字列リテラル以外の動的 import は検査できないため禁止です`,
          );
        }
        for (const entry of imports) {
          const message = rule.check(entry, { file, dir });
          if (message !== null) {
            errors.push(
              `${shownFile}:${entry.line}: ${message}（${entry.specifier}）`,
            );
          }
        }
      }
    }
    summaries.push(
      fileCount === 0
        ? `${rule.label}: 対象ファイルなし（省略）`
        : `${rule.label}: ${fileCount} ファイル`,
    );
  }

  for (const summary of summaries) {
    console.log(`[check-dependencies] ${summary}`);
  }
  if (errors.length > 0) {
    console.error("[check-dependencies] 依存方向の検査に失敗しました:");
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log("[check-dependencies] OK");
}

await main();
