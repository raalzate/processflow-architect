/**
 * 031 (#826): `arrange_view` con el agente de disposición, el trazo de la vista
 * y la restauración de la geometría, por la misma puerta que usa la app.
 */
// Corre la disposición entera sobre el diagrama de referencia: bajo la
// instrumentación de cobertura del gate tarda varias veces más que en vivo.
import { describe, it, expect } from "vitest";
import { grafoDeReferencia } from "./fixtures/agente-c4";
import { fromGraphData } from "../../../mcp/diagram-builder";
import { applyViewEdit } from "../../../mcp/view-edit";
import { medir } from "../geometria";
import { conTamanos } from "../ordenar";
import { corta } from "../disenador";
import type { GraphData } from "../../../types";

const g0 = grafoDeReferencia();
const coste = (g: GraphData) => medir(conTamanos(fromGraphData(g, "c4"), "c4")).coste;
/** La vara con la que DECIDE el agente: la única que promete no empeorar. */
const costeDelAgente = (g: GraphData) => corta(conTamanos(fromGraphData(g, "c4"), "c4")).coste;
const ok = (r: ReturnType<typeof applyViewEdit>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("arrange depth design (031)", { timeout: 60_000 }, () => {
  it("diseña: baja el costo, informa antes → después y cierra cada hipótesis", () => {
    const r = ok(applyViewEdit(g0, { kind: "arrange", depth: "design" }, "c4"));
    expect(coste(r.graph)).toBeLessThan(coste(g0) * 0.6);
    expect(r.message).toMatch(/cruces \d+→\d+/);
    expect(r.message).toMatch(/hipótesis/);
    expect(r.message).toMatch(/^✗ /m);
    expect(r.message).toMatch(/^✓ /m);
    expect(r.paradas?.length).toBeGreaterThan(0);
  });

  it("#835: las propuestas de la revisión se simulan y quedan en el informe", () => {
    const r = ok(
      applyViewEdit(
        g0,
        { kind: "arrange", depth: "design", proposals: [{ mover: "Claude API", juntoA: "Motor de Razonamiento" }] },
        "c4"
      )
    );
    expect(r.message).toMatch(/simulación .*con la revisión de la IA/);
  });

  it("#833: trae las etapas alineadas con las paradas, y la última es la vista final", () => {
    const r = ok(applyViewEdit(g0, { kind: "arrange", depth: "design" }, "c4"));
    expect(r.etapas?.length).toBe(r.paradas?.length);
    expect(coste(r.etapas![r.etapas!.length - 1])).toBeCloseTo(coste(r.graph), 5);
  });

  it("una segunda ronda sobre lo ya diseñado no empeora y lo dice", () => {
    const primera = ok(applyViewEdit(g0, { kind: "arrange", depth: "design" }, "c4"));
    const segunda = ok(applyViewEdit(primera.graph, { kind: "arrange", depth: "design", round: 2 }, "c4"));
    // Con `medir` a secas fallaba en una máquina cargada: con poca búsqueda, una
    // ronda baja el costo del agente y a la vez sube el de esa otra medida.
    expect(costeDelAgente(segunda.graph)).toBeLessThanOrEqual(costeDelAgente(primera.graph) + 0.01);
    expect(segunda.message).toMatch(/hipótesis/);
  });

  it("restore repone la geometría exacta", () => {
    const disenada = ok(applyViewEdit(g0, { kind: "arrange", depth: "design" }, "c4"));
    const repuesta = ok(applyViewEdit(disenada.graph, { kind: "arrange", restore: g0 }, "c4"));
    expect(coste(repuesta.graph)).toBeCloseTo(coste(g0), 5);
    expect(repuesta.paradas).toEqual([]);
  });

  it("routing cambia el trazo de toda la vista", () => {
    const r = ok(applyViewEdit(g0, { kind: "arrange", routing: "curved" }, "c4"));
    const todas = [...(r.graph.big_picture?.aristas ?? []), ...(r.graph.agregados ?? []).flatMap((a) => a.aristas ?? [])];
    expect(todas.every((e) => e.routing === "curved")).toBe(true);
    expect(r.message).toMatch(/curva/);
  });

  it("sin parámetros se comporta como antes (orden local)", () => {
    const r = ok(applyViewEdit(g0, { kind: "arrange" }, "c4"));
    expect(r.message).not.toMatch(/hipótesis/);
  });
});
