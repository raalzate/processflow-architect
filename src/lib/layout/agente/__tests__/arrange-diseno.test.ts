/**
 * 031 (#826): `arrange_view` con el agente de disposición, el trazo de la vista
 * y la restauración de la geometría, por la misma puerta que usa la app.
 */
// Corre la disposición entera sobre el diagrama de referencia: bajo la
// instrumentación de cobertura del gate tarda varias veces más que en vivo.
import { describe, it, expect } from "vitest";
import { AGENTE_C4 } from "./fixtures/agente-c4";
import { fromMermaid } from "../../../mcp/from-mermaid";
import { fromGraphData, toGraphData } from "../../../mcp/diagram-builder";
import { applyViewEdit } from "../../../mcp/view-edit";
import { medir } from "../geometria";
import { conTamanos } from "../ordenar";
import type { GraphData } from "../../../types";

const g0 = toGraphData(fromMermaid(AGENTE_C4, ["c4"], { nombre: "Modelo" }).model);
const coste = (g: GraphData) => medir(conTamanos(fromGraphData(g, "c4"), "c4")).coste;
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

  it("una segunda ronda sobre lo ya diseñado no empeora y lo dice", () => {
    const primera = ok(applyViewEdit(g0, { kind: "arrange", depth: "design" }, "c4"));
    const segunda = ok(applyViewEdit(primera.graph, { kind: "arrange", depth: "design", round: 2 }, "c4"));
    expect(coste(segunda.graph)).toBeLessThanOrEqual(coste(primera.graph) + 0.01);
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
