/**
 * #835: el agente de disposición decide con lo que ve una persona, mueve cajas
 * a huecos libres junto a lo que conectan, prueba las propuestas de la revisión
 * del modelo y corre varias simulaciones quedándose con la que mejor termina.
 */
import { describe, expect, it } from "vitest";
import { addContainer, addEdge, addNode, emptyDiagram, type DiagramModel } from "../../../mcp/diagram-builder";
import { modeloDeReferencia } from "./fixtures/agente-c4";
import { corta, disenarDisposicion } from "../disenador";
import { conTamanos } from "../ordenar";
import { cajas, centro } from "../geometria";

const reloj = () => 0;

/** Un grupo y una caja suelta en la otra punta del lienzo, conectada a él. */
function sueltaLejos(): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "P", notation: "c4" });
  m = addContainer(m, { nombre: "Núcleo", tipo_elemento: "Límite de Sistema" }).model;
  const nodos: [string, string, string?][] = [
    ["motor", "Motor", "Núcleo"],
    ["memoria", "Memoria", "Núcleo"],
    ["herr", "Herramientas", "Núcleo"],
    ["api", "Claude API"],
  ];
  for (const [id, nombre, en] of nodos)
    m = addNode(m, { id, nombre, tipo_elemento: "Componente", ...(en ? { container: en } : {}) }).model;
  m = addEdge(m, { fuente: "motor", destino: "memoria" });
  m = addEdge(m, { fuente: "motor", destino: "herr" });
  m = addEdge(m, { fuente: "motor", destino: "api" });
  const geo: Record<string, [number, number, number, number]> = {
    Núcleo: [0, 0, 760, 200],
    motor: [40, 60, 200, 100],
    memoria: [280, 60, 200, 100],
    herr: [520, 60, 200, 100],
    api: [2400, 1400, 200, 100],
  };
  return {
    ...m,
    nodes: m.nodes.map((n) => {
      const g = geo[n.nombre] ?? geo[n.id];
      return g ? { ...n, x: g[0], y: g[1], width: g[2], height: g[3] } : n;
    }),
  };
}

const distancia = (m: DiagramModel, a: string, b: string) => {
  const cs = new Map(cajas(m).map((c) => [c.id, c]));
  const p = centro(cs.get(a)!), q = centro(cs.get(b)!);
  return Math.hypot(p.x - q.x, p.y - q.y);
};

describe("disenarDisposicion con la medida perceptual (#835)", { timeout: 60_000 }, () => {
  it("acerca la caja suelta que quedó lejos de lo único que conecta", () => {
    const m = sueltaLejos();
    const d = disenarDisposicion(m, "c4", { ahora: reloj, profundidad: 2 });
    expect(d.mejoro).toBe(true);
    expect(distancia(d.model, "api", "motor")).toBeLessThan(distancia(m, "api", "motor") / 3);
    expect(d.despues.largo).toBeLessThan(d.antes.largo);
    expect(d.hipotesis.some((h) => h.decision === "adoptada" && /mover «Claude API»/.test(h.descripcion))).toBe(true);
  });

  it("con propuestas de la IA corre simulaciones con y sin ellas y adopta una sola", () => {
    const m = conTamanos(modeloDeReferencia(), "c4");
    const d = disenarDisposicion(m, "c4", {
      ahora: reloj,
      propuestas: [{ mover: "Claude API", juntoA: "Motor de Razonamiento" }],
    });
    const sims = d.hipotesis.filter((h) => h.tipo === "simulacion");
    expect(sims.some((h) => /con la revisión de la IA/.test(h.descripcion))).toBe(true);
    expect(sims.some((h) => !/con la revisión de la IA/.test(h.descripcion))).toBe(true);
    expect(sims.filter((h) => h.decision === "adoptada")).toHaveLength(1);
  });

  it("una propuesta mala no deja el lienzo peor que sin ella", () => {
    const m = conTamanos(modeloDeReferencia(), "c4");
    const sin = disenarDisposicion(m, "c4", { ahora: reloj });
    const con = disenarDisposicion(m, "c4", {
      ahora: reloj,
      propuestas: [{ mover: "Repositorio Remoto", juntoA: "Mentor Senior" }],
    });
    expect(con.despues.coste).toBeLessThanOrEqual(sin.despues.coste + 1e-9);
  });

  it("el costo que reporta es el de lo que ve una persona sobre el modelo que entrega", () => {
    const d = disenarDisposicion(sueltaLejos(), "c4", { ahora: reloj });
    expect(corta(d.model).coste).toBeCloseTo(d.despues.coste, 6);
  });
});
