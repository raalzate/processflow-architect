import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { leerContexto } from "../context-files";

let raiz = "";
let repo = "";
beforeAll(() => {
  raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "contexto-")));
  repo = path.join(raiz, "repo");
  mkdirSync(path.join(repo, "src"), { recursive: true });
  mkdirSync(path.join(repo, "node_modules", "pagos"), { recursive: true });
  writeFileSync(path.join(repo, "src", "pagos.ts"), "export const cobrar = 1;");
  writeFileSync(path.join(repo, "src", "envios.ts"), "export const enviar = 1;");
  writeFileSync(path.join(repo, "node_modules", "pagos", "index.js"), "pagos");
  writeFileSync(path.join(repo, ".env"), "PAGOS_KEY=secreto");
  writeFileSync(path.join(repo, "pagos.pdf"), "%PDF-");
  writeFileSync(path.join(raiz, "pagos-afuera.md"), "pagos afuera");
  writeFileSync(path.join(raiz, "binario.bin"), Buffer.from([1, 0, 2]));
  symlinkSync(raiz, path.join(repo, "enlace"), "junction");
});
afterAll(() => rmSync(raiz, { recursive: true, force: true }));

describe("leerContexto", () => {
  it("de una carpeta trae el índice y sólo lo que tiene que ver con el pedido", async () => {
    const r = await leerContexto([repo], "revisá los pagos", undefined, new Set([repo]));
    expect(r.avisos).toEqual([]);
    expect(r.archivos.map((a) => a.name)).toEqual(["repo (índice de la carpeta)", "repo/src/pagos.ts", "repo/pagos.pdf"]);
    expect(r.archivos[0].text).toContain("src/envios.ts");
    expect(r.archivos[2].pdfBase64).toBeTruthy();
  });

  it("no lee secretos, dependencias ni sigue enlaces que salen de la carpeta", async () => {
    const todo = JSON.stringify(await leerContexto([repo], "pagos secreto afuera", undefined, new Set([repo])));
    expect(todo).not.toContain("PAGOS_KEY");
    expect(todo).not.toContain("node_modules");
    expect(todo).not.toContain("pagos-afuera");
  });

  it("una ruta que no salió del selector se rechaza con aviso", async () => {
    const r = await leerContexto([raiz], "pagos", undefined, new Set([repo]));
    expect(r.archivos).toEqual([]);
    expect(r.avisos[0]).toContain("no se eligió");
  });

  it("lee un archivo suelto; el binario y el que falta se avisan sin cortar el resto", async () => {
    const md = path.join(raiz, "pagos-afuera.md");
    const bin = path.join(raiz, "binario.bin");
    const falta = path.join(raiz, "no-esta.md");
    const r = await leerContexto([bin, falta, md], "", undefined, new Set([bin, falta, md]));
    expect(r.archivos).toEqual([{ name: "pagos-afuera.md", text: "pagos afuera" }]);
    expect(r.avisos).toHaveLength(2);
  });

  it("una entrada con otra forma no lee nada", async () => {
    expect(await leerContexto("x", null, "y", new Set())).toEqual({ archivos: [], avisos: [] });
  });
});
