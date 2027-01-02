import { describe, expect, it } from "vitest";
import { posix } from "node:path";
import ts from "typescript";
import { buildNativePlannerModules } from "../workers/build-native-planner.mjs";

describe("A21 native planner asset graph", () => {
  it("emits only explicit, local runtime module imports with their modules present", async () => {
    const output = await buildNativePlannerModules();
    expect(output.size).toBe(5);
    expect(output.has("planner/workers/planner.worker.mjs")).toBe(true);
    for (const [path,bytes] of output) {
      const file = ts.createSourceFile(path,bytes.toString("utf8"),ts.ScriptTarget.ESNext);
      expect(file.parseDiagnostics).toEqual([]);
      for (const node of file.statements) {
        if (!(ts.isImportDeclaration(node)||ts.isExportDeclaration(node)) || !node.moduleSpecifier) continue;
        expect(node.moduleSpecifier.text).toMatch(/^\.\.?\/.+\.mjs$/);
        expect(output.has(posix.normalize(posix.join(posix.dirname(path),node.moduleSpecifier.text)))).toBe(true);
      }
    }
  });
});
