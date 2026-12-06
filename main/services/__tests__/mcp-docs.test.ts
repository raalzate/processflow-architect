/**
 * El catálogo documentado es el que existe (feature 029, #780). El README del
 * servidor llegó a decir «30 en total» con más de sesenta registradas: nadie lo
 * notaba porque nada lo comparaba. Ahora una herramienta nueva sin documentar, o
 * una documentada que ya no existe, rompe el gate.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { registerProcessflowTools } from "../mcp-tools";

const readme = readFileSync(path.join(__dirname, "../../../mcp-server/README.md"), "utf8");

function registradas(opts: Record<string, unknown>): string[] {
  const nombres: string[] = [];
  registerProcessflowTools({ registerTool: (n: string) => nombres.push(n) } as never, { workspace: "/tmp/x", ...opts });
  return nombres;
}
const f = async () => ({ ok: true }) as never;
const locales = registradas({});
const conApp = registradas({
  exportToApp: f,
  exportViewToApp: f,
  exportMermaidToApp: f,
  getAppState: () => null,
  readApp: f,
  captureApp: f,
  captureScreen: f,
  actOnApp: f,
});

/** Filas `| `a` · `b` **app** | … |` de las tablas bajo «## Herramientas». */
function catalogo(): { nombre: string; app: boolean }[] {
  const desde = readme.indexOf("\n## Herramientas");
  const hasta = readme.indexOf("\n## Flujos típicos");
  const filas = readme.slice(desde, hasta).split("\n").filter((l) => l.startsWith("| `"));
  return filas.flatMap((fila) => {
    const celda = fila.split("|")[1];
    return [...celda.matchAll(/`([a-z_]+)`/g)].map((m) => ({ nombre: m[1], app: celda.includes("**app**") }));
  });
}

describe("README del servidor MCP ↔ herramientas registradas", () => {
  const documentadas = catalogo();
  const nombres = documentadas.map((d) => d.nombre);

  it("toda herramienta registrada está en el catálogo", () => {
    expect(conApp.filter((n) => !nombres.includes(n))).toEqual([]);
  });

  it("el catálogo no nombra herramientas que no existen, ni repite", () => {
    expect(nombres.filter((n) => !conApp.includes(n))).toEqual([]);
    expect(nombres.filter((n, i) => nombres.indexOf(n) !== i)).toEqual([]);
  });

  it("la marca «app» coincide con lo que de verdad exige la app", () => {
    const soloApp = conApp.filter((n) => !locales.includes(n)).sort();
    expect(documentadas.filter((d) => d.app).map((d) => d.nombre).sort()).toEqual(soloApp);
  });
});
