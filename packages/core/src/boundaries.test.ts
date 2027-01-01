import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Architecture rules enforced as tests (Day-One Contract #7, §3.1):
 *  - the domain imports nothing outside itself except a pure hashing library;
 *  - application services and the domain never import a database, runtime,
 *    provider SDK or OS API: they talk to ports only;
 *  - ports import only the domain.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function sources(pkg: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.endsWith(".d.ts") && !name.startsWith("test-helpers")) {
        out.push({ file: p, text: readFileSync(p, "utf8") });
      }
    }
  };
  walk(join(root, pkg, "src"));
  return out;
}

const importsOf = (text: string) =>
  [...text.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)].map((m) => m[1] as string);

const FORBIDDEN = [/^node:/, /^electron/, /sqlite/i, /^fs$/, /^path$/, /^crypto$/, /^react/, /openai|anthropic|@google|@aws|llama|ollama/i];

describe("architecture boundaries", () => {
  it("domain: only relative imports and @noble/hashes", () => {
    for (const { file, text } of sources("domain")) {
      for (const imp of importsOf(text)) {
        const ok = imp.startsWith(".") || imp.startsWith("@noble/hashes/");
        expect(ok, `${file} imports ${imp}`).toBe(true);
      }
    }
  });

  it("domain and core never import I/O, runtimes or provider SDKs", () => {
    for (const pkg of ["domain", "core"]) {
      for (const { file, text } of sources(pkg)) {
        for (const imp of importsOf(text)) {
          for (const bad of FORBIDDEN) expect(bad.test(imp), `${file} imports ${imp}`).toBe(false);
        }
      }
    }
  });

  it("core depends only on domain and ports", () => {
    for (const { file, text } of sources("core")) {
      for (const imp of importsOf(text)) {
        const ok = imp.startsWith(".") || imp === "@kos/domain" || imp === "@kos/domain/search" || imp === "@kos/ports";
        expect(ok, `${file} imports ${imp}`).toBe(true);
      }
    }
  });

  it("ports depend only on the domain", () => {
    for (const { file, text } of sources("ports")) {
      for (const imp of importsOf(text)) {
        const ok = imp.startsWith(".") || imp === "@kos/domain" || (file.includes("contract") && imp === "vitest");
        expect(ok, `${file} imports ${imp}`).toBe(true);
      }
    }
  });
});
