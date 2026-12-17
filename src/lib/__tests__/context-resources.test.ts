/** Contexto de referencia en disco: carpetas y archivos que el agente lee sólo si se lo llama. */
import { describe, expect, it } from "vitest";
import {
  CONTEXT_PATHS_KEY,
  abreMencion,
  archivoLegible,
  carpetaIgnorada,
  elegirArchivos,
  guardarRecursos,
  leerRecursos,
  nombreRecurso,
  puntajeDeArchivo,
  recortar,
  rutaBaseLlamada,
  sumarRecursos,
  terminosDe,
} from "../context-resources";

function memoria(datos: Record<string, string> = {}) {
  return { datos, getItem: (k: string) => datos[k] ?? null, setItem: (k: string, v: string) => void (datos[k] = v) };
}

describe("recursos por proyecto", () => {
  it("cada proyecto tiene los suyos", () => {
    const s = memoria();
    guardarRecursos(s, "p1", [{ ruta: "/repo", tipo: "carpeta" }]);
    guardarRecursos(s, "p2", [{ ruta: "/acta.md", tipo: "archivo" }]);
    expect(leerRecursos(s, "p1")).toEqual([{ ruta: "/repo", tipo: "carpeta" }]);
    expect(leerRecursos(s, "p2")).toEqual([{ ruta: "/acta.md", tipo: "archivo" }]);
    expect(leerRecursos(s, null)).toEqual([]);
  });

  it("sin lista propia hereda la ruta base y las carpetas del chat; con lista propia, no", () => {
    const s = memoria({
      source_base_by_project: JSON.stringify({ p1: "/repo" }),
      agent_cli_dirs: JSON.stringify(["/docs", "/repo", 7]),
    });
    expect(leerRecursos(s, "p1").map((r) => r.ruta)).toEqual(["/repo", "/docs"]);
    guardarRecursos(s, "p1", []);
    expect(leerRecursos(s, "p1")).toEqual([]);
  });

  it("un almacenamiento roto o con basura no rompe", () => {
    expect(leerRecursos(memoria({ [CONTEXT_PATHS_KEY]: "{no" }), "p1")).toEqual([]);
    expect(leerRecursos(memoria({ [CONTEXT_PATHS_KEY]: "[1]" }), "p1")).toEqual([]);
    const s = memoria({ [CONTEXT_PATHS_KEY]: JSON.stringify({ p1: [null, { ruta: "/a" }, { ruta: "/b", tipo: "archivo" }] }) });
    expect(leerRecursos(s, "p1")).toEqual([{ ruta: "/b", tipo: "archivo" }]);
    expect(leerRecursos(memoria(), "toString")).toEqual([]);
  });

  it("no repite rutas aunque difieran en la barra final", () => {
    expect(sumarRecursos([{ ruta: "/repo", tipo: "carpeta" }], [{ ruta: "/repo/", tipo: "carpeta" }])).toHaveLength(1);
  });

  it("el nombre es el último tramo, en Unix y en Windows", () => {
    expect(nombreRecurso("/Users/ana/repo")).toBe("repo");
    expect(nombreRecurso("C:\\docs\\acta.md")).toBe("acta.md");
    expect(nombreRecurso("/")).toBe("/");
  });
});

describe("selectivo", () => {
  it("la ruta base sólo viaja si se llamó a esa carpeta", () => {
    expect(rutaBaseLlamada("/repo", ["/docs"])).toBeUndefined();
    expect(rutaBaseLlamada("/repo", ["/docs", "/repo"])).toBe("/repo");
    expect(rutaBaseLlamada(undefined, ["/repo"])).toBeUndefined();
  });

  it("la @ abre el menú al empezar una palabra, no en un correo", () => {
    expect(abreMencion("@")).toBe(true);
    expect(abreMencion("mirá @")).toBe(true);
    expect(abreMencion("ana@")).toBe(false);
  });
});

describe("qué se lee de una carpeta", () => {
  it("saltea dependencias, derivados y ocultos", () => {
    expect(["node_modules", ".git", "dist"].every(carpetaIgnorada)).toBe(true);
    expect(carpetaIgnorada("src")).toBe(false);
  });

  it("nunca lee archivos con secretos", () => {
    for (const n of [".env", ".env.local", "id_rsa", "credentials.json", "secrets.yaml", "server.pem", "prod.tfvars"]) {
      expect(archivoLegible(n), n).toBe(false);
    }
  });

  it("lee código, documentos y PDF; no binarios", () => {
    for (const n of ["a.ts", "README.md", "contrato.yaml", "acta.pdf", "Dockerfile"]) expect(archivoLegible(n), n).toBe(true);
    for (const n of ["foto.png", "app.exe", "datos.sqlite"]) expect(archivoLegible(n), n).toBe(false);
  });

  it("los términos del pedido salen sin acentos, sin cortas y partiendo camelCase", () => {
    expect(terminosDe("¿Qué hace el PagoService de facturación?")).toEqual(["hace", "pago", "service", "facturacion"]);
  });

  it("la ruta pesa más que el contenido", () => {
    expect(puntajeDeArchivo(["pago"], "src/pago.ts", "")).toBeGreaterThan(puntajeDeArchivo(["pago"], "src/a.ts", "pago pago"));
  });

  it("elige lo que tiene que ver con el pedido, ordenado", () => {
    const r = elegirArchivos("revisá los pagos", [
      { ruta: "src/envios.ts", texto: "envío" },
      { ruta: "docs/a.md", texto: "los pagos se cobran" },
      { ruta: "src/pagos.ts", texto: "cobrar" },
    ], 1000);
    expect(r.map((x) => x.ruta)).toEqual(["src/pagos.ts", "docs/a.md"]);
  });

  it("si nada coincide, queda el README de la raíz", () => {
    const archivos = [{ ruta: "README.md", texto: "De qué trata" }, { ruta: "sub/README.md", texto: "x" }, { ruta: "a.ts", texto: "y" }];
    expect(elegirArchivos("zzzz", archivos, 1000).map((x) => x.ruta)).toEqual(["README.md"]);
  });

  it("respeta el tope y dice que recortó", () => {
    const r = elegirArchivos("pagos", [
      { ruta: "pagos1.ts", texto: "x".repeat(900) },
      { ruta: "pagos2.ts", texto: "y".repeat(900) },
    ], 1000);
    expect(r).toHaveLength(1);
    expect(recortar("abcdef", 3)).toBe("abc\n…(recortado: el archivo sigue)");
  });
});
