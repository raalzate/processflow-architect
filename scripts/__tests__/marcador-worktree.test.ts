/**
 * #818 — En un `git worktree`, `.git` es un ARCHIVO (`gitdir: …`). Los marcadores del
 * arnés (`.git/gate-dirty`, `.git/harness-gate.json`…) se armaban con `path.join(raíz, ".git/…")`
 * y `mkdirSync` chocaba contra ese archivo: el self-test moría con EEXIST y el gate salía rojo
 * con el código sano.
 */
import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { carpetaGit, rutaDeMarcador } from "../../.claude/hooks/harness.mjs";

const tmp: string[] = [];
const dir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "marcador-"));
  tmp.push(d);
  return d;
};
afterEach(() => tmp.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe("marcadores del arnés", () => {
  it("en un clon, `.git/…` es la carpeta .git del repo", () => {
    const raiz = dir();
    fs.mkdirSync(path.join(raiz, ".git"));
    expect(carpetaGit(raiz)).toBe(path.join(raiz, ".git"));
    expect(rutaDeMarcador(".git/gate-dirty", raiz)).toBe(path.join(raiz, ".git", "gate-dirty"));
  });

  it("en un worktree, `.git/…` va a la carpeta que nombra `gitdir:` (absoluta o relativa)", () => {
    const raiz = dir();
    const real = path.join(dir(), "repo", ".git", "worktrees", "poc");
    fs.mkdirSync(real, { recursive: true });
    fs.writeFileSync(path.join(raiz, ".git"), `gitdir: ${real}\n`);
    expect(rutaDeMarcador(".git/gate-dirty", raiz)).toBe(path.join(real, "gate-dirty"));

    const relativa = dir();
    fs.mkdirSync(path.join(relativa, "git-real"));
    fs.writeFileSync(path.join(relativa, ".git"), "gitdir: git-real\n");
    expect(carpetaGit(relativa)).toBe(path.join(relativa, "git-real"));
  });

  it("se puede escribir el marcador en un worktree (lo que fallaba con EEXIST)", () => {
    const raiz = dir();
    const real = path.join(dir(), "wt");
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(raiz, ".git"), `gitdir: ${real}\n`);
    const marcador = rutaDeMarcador(".git/harness-gate.json", raiz);
    fs.mkdirSync(path.dirname(marcador), { recursive: true });
    fs.writeFileSync(marcador, "{}");
    expect(fs.readFileSync(path.join(real, "harness-gate.json"), "utf8")).toBe("{}");
  });

  it("una ruta fuera de `.git/` no cambia", () => {
    const raiz = dir();
    expect(rutaDeMarcador("tmp/marca", raiz)).toBe(path.join(raiz, "tmp", "marca"));
  });
});
