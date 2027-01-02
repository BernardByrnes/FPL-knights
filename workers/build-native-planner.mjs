/** Build the same audited TypeScript worker as a browser-native module graph.
 * Turbopack deliberately turns import.meta.url Worker bundles into classic
 * workers. Explicit staged modules preserve the required native module mode.
 */
import { readFile } from "node:fs/promises";
import { posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const graph = new Set([
  "workers/planner.worker.ts", "lib/optimizer-engine.ts", "lib/optimizer-validation.ts",
  "lib/planning-lineup.ts", "lib/planning.ts",
]);

function explicitImportSpecifiers(filename) {
  return context => source => {
    const visit = node => {
      const isImport = ts.isImportDeclaration(node), isExport = ts.isExportDeclaration(node);
      if ((isImport || isExport) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        if ((isImport && node.importClause?.isTypeOnly) || (isExport && node.isTypeOnly)) return node;
        const specifier = node.moduleSpecifier.text;
        const relative = posix.normalize(posix.join(posix.dirname(filename), specifier + ".ts"));
        if (!specifier.startsWith(".") || !graph.has(relative))
          throw Error("Unlisted native planner runtime import: " + filename + " → " + specifier);
        const explicit = ts.factory.createStringLiteral(specifier + ".mjs");
        return isImport ? ts.factory.updateImportDeclaration(node, node.modifiers, node.importClause, explicit, node.attributes)
          : ts.factory.updateExportDeclaration(node, node.modifiers, node.isTypeOnly, node.exportClause, explicit, node.attributes);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return ts.visitNode(source, visit);
  };
}

export async function buildNativePlannerModules() {
  const output = new Map();
  for (const source of graph) {
    const compiled = ts.transpileModule(await readFile(resolve(root, source), "utf8"), {
      fileName: source,
      compilerOptions: { module:ts.ModuleKind.ESNext, target:ts.ScriptTarget.ES2020, isolatedModules:true },
      transformers: { before:[explicitImportSpecifiers(source)] }, reportDiagnostics:true,
    });
    if (compiled.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error))
      throw Error("Native planner compilation failed: " + source);
    output.set("planner/" + source.replace(/\.ts$/,".mjs"),Buffer.from(compiled.outputText));
  }
  return output;
}
