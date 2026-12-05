import { parse } from "acorn";
import { analyze } from "eslint-scope";
import { captureGoalWorkspace } from "./goal-workspace-evidence.js";

const TEST_GLOBALS = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  "arguments",
  "exports",
  "module",
  "require",
  "__dirname",
  "__filename",
  "afterAll",
  "afterEach",
  "assert",
  "beforeAll",
  "beforeEach",
  "bench",
  "describe",
  "expect",
  "it",
  "onTestFailed",
  "onTestFinished",
  "suite",
  "test",
  "vi",
  "vitest",
]);
const MAX_TEST_BYTES = 128 * 1024;
const MAX_ISSUES = 8;

function inspectSource(source, file) {
  const sourceType = file.endsWith(".cjs") ? "script" : "module";
  let ast;
  try {
    ast = parse(source, {
      ecmaVersion: 2024,
      sourceType,
      locations: true,
      ranges: true,
      allowHashBang: true,
      allowReturnOutsideFunction: sourceType === "script",
    });
  } catch (error) {
    if (error instanceof SyntaxError)
      return [{ code: "javascript-syntax", line: error.loc.line }];
    return [];
  }
  const { globalScope } = analyze(ast, {
    ecmaVersion: 2024,
    sourceType,
    ignoreEval: true,
    nodejsScope: sourceType === "script",
  });
  const missing = new Map();
  for (const { identifier } of globalScope.through) {
    const { name, loc } = identifier;
    if (!TEST_GLOBALS.has(name) && /^[a-zA-Z_$][\w$]{0,63}$/u.test(name)) {
      if (!missing.has(name)) missing.set(name, loc.start.line);
      if (missing.size === MAX_ISSUES) break;
    }
  }
  return [...missing].map(([name, line]) => ({
    code: "unbound-identifier",
    name,
    line,
  }));
}

/** Inspect only exact changed JS tests after a fenced, bounded workspace read. */
export async function inspectNativeCandidate(cwd, files, signal) {
  const issues = [];
  for (const file of files) {
    if (signal?.aborted || issues.length >= MAX_ISSUES) break;
    if (
      file.status !== "changed" ||
      !/\.(?:test|spec)\.[cm]?js$/u.test(file.path)
    )
      continue;
    try {
      const snapshot = await captureGoalWorkspace(
        cwd,
        { tool: "read_file", args: { path: file.path } },
        {
          signal,
          limits: { maxFileBytes: MAX_TEST_BYTES, maxMs: 1000 },
          retainArtifactBytes: true,
        },
      );
      if (snapshot.artifacts?.[0]?.digest !== file.digest) continue;
      const source = new TextDecoder("utf-8", { fatal: true }).decode(
        snapshot.artifactBytes,
      );
      const found = inspectSource(source, file.path);
      issues.push(...found.map((issue) => ({ path: file.path, ...issue })));
    } catch {
      // An unsupported or unstable file is left for independent acceptance.
    }
  }
  return issues.slice(0, MAX_ISSUES);
}
