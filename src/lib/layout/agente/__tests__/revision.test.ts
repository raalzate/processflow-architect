/**
 * #835: el modelo revisa el lienzo con un informe de lo que se ve y propone
 * «mover X junto a Y». El parse no deja pasar cajas inventadas ni grupos.
 */
import { describe, expect, it } from "vitest";
import { addContainer, addEdge, addNode, emptyDiagram, toGraphData, type DiagramModel } from "../../../mcp/diagram-builder";
import { cajasMovibles, entradaDeRevision, informeVisual, leerPropuestas, MAX_PROPUESTAS } from "../revision";

function lienzo(): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "P", notation: "c4" });
  m = addContainer(m, { nombre: "Núcleo", tipo_elemento: "Límite de Sistema" }).model;
  for (const [id, en] of [["motor", "Núcleo"], ["memoria", "Núcleo"], ["api", undefined], ["equipo", undefined]] as const)
    m = addNode(m, { id, nombre: { motor: "Motor", memoria: "Memoria", api: "Claude API", equipo: "Equipo" }[id], tipo_elemento: "Componente", ...(en ? { container: en } : {}) }).model;
  m = addEdge(m, { fuente: "motor", destino: "memoria" });
  m = addEdge(m, { fuente: "motor", destino: "api" });
  m = addEdge(m, { fuente: "equipo", destino: "memoria" });
  const geo: Record<string, [number, number, number, number]> = {
    Núcleo: [0, 0, 400, 200],
    motor: [20, 60, 100, 50],
    memoria: [260, 60, 100, 50],
    api: [2000, 1200, 100, 50], // lejísimos de lo único que conecta
    equipo: [150, -200, 100, 50],
  };
  return {
    ...m,
    nodes: m.nodes.map((n) => {
      const g = geo[n.nombre] ?? geo[n.id];
      return g ? { ...n, x: g[0], y: g[1], width: g[2], height: g[3] } : n;
    }),
  };
}

describe("informeVisual (#835)", () => {
  it("cuenta dónde quedó cada grupo y cada caja suelta, con sus nombres", () => {
    const t = informeVisual(lienzo());
    expect(t).toMatch(/«Núcleo» \(.+\): Motor, Memoria/);
    expect(t).toContain("Cajas sueltas");
    expect(t).toMatch(/«Claude API» \(abajo a la derecha\)/);
  });

  it("nombra los problemas que se ven: la línea larga hasta la caja alejada", () => {
    expect(informeVisual(lienzo())).toMatch(/línea larga \([\d.]+ anchos de caja\): «Motor»→«Claude API»/);
  });

  it("el lienzo vacío no inventa nada", () => {
    expect(informeVisual(emptyDiagram({ nombre_proyecto: "P", notation: "c4" }))).toBe("El lienzo está vacío.");
  });
});

describe("leerPropuestas (#835)", () => {
  const cajas = cajasMovibles(lienzo());

  it("las cajas movibles son todo lo que no es un grupo", () => {
    expect(cajas.sort()).toEqual(["Claude API", "Equipo", "Memoria", "Motor"]);
  });

  it("lee una propuesta por línea con los nombres exactos", () => {
    expect(leerPropuestas("mover: Claude API | junto a: Motor\nmover: Equipo | junto a: Memoria", cajas)).toEqual([
      { mover: "Claude API", juntoA: "Motor" },
      { mover: "Equipo", juntoA: "Memoria" },
    ]);
  });

  it("tolera viñetas, comillas y mayúsculas; acepta un prefijo inequívoco", () => {
    expect(leerPropuestas("1. Mover: «claude api» | Junto a: \"Moto\"", cajas)).toEqual([]);
    expect(leerPropuestas("- mover: «Claude» | junto a: motor", cajas)).toEqual([{ mover: "Claude API", juntoA: "Motor" }]);
  });

  it("descarta cajas inventadas, grupos, una caja junto a sí misma y líneas sin formato", () => {
    const raw = [
      "mover: Base de datos | junto a: Motor",
      "mover: Núcleo | junto a: Motor",
      "mover: Motor | junto a: Motor",
      "acercá Claude API al motor",
    ].join("\n");
    expect(leerPropuestas(raw, cajas)).toEqual([]);
  });

  it("una caja se propone una vez y no pasa de MAX_PROPUESTAS", () => {
    const raw = ["mover: Equipo | junto a: Motor", "mover: Equipo | junto a: Memoria"].join("\n");
    expect(leerPropuestas(raw, cajas)).toEqual([{ mover: "Equipo", juntoA: "Motor" }]);
    const muchas = Array.from({ length: 10 }, (_, i) => `mover: C${i} | junto a: C${i + 1}`).join("\n");
    const nombres = Array.from({ length: 11 }, (_, i) => `C${i}`);
    expect(leerPropuestas(muchas, nombres)).toHaveLength(MAX_PROPUESTAS);
  });
});

describe("entradaDeRevision (#837)", () => {
  it("el chat y el menú Organizar le cuentan al modelo lo mismo", () => {
    const e = entradaDeRevision(toGraphData(lienzo()), "c4");
    expect(e.notation).toBe("c4");
    expect(e.informe).toContain("Cajas sueltas");
    expect(e.cajas).toEqual(expect.arrayContaining(["Motor", "Claude API", "Equipo"]));
    expect(e.cajas).not.toContain("Núcleo");
  });
});
