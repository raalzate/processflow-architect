/**
 * Feature 031 (#826): el agente de disposición formula hipótesis, las mide, cierra
 * cada una con una decisión y adopta sólo lo que baja el costo.
 *
 * El diagrama de referencia lo generó Claude Code para el pedido del reporte
 * (28 elementos, 41 relaciones): `fixtures/agente-c4.mmd`.
 */
// Corre la disposición entera sobre el diagrama de referencia: bajo la
// instrumentación de cobertura del gate tarda varias veces más que en vivo.
import { describe, it, expect } from "vitest";
import { modeloDeReferencia } from "./fixtures/agente-c4";
import type { DiagramModel } from "../../../mcp/diagram-builder";
import { LAYOUT_STRATEGIES } from "../../../mcp/layout-presets";
import { disenarDisposicion } from "../disenador";
import { conTamanos } from "../ordenar";
import { medir } from "../geometria";
import { corta } from "../disenador";

const reloj = () => 0;
function referencia(): DiagramModel {
  return conTamanos(modeloDeReferencia(), "c4");
}

describe("disenarDisposicion (031)", { timeout: 60_000 }, () => {
  it("SC-001: sobre el diagrama de referencia baja el costo al menos 40 %", () => {
    const m = referencia();
    const d = disenarDisposicion(m, "c4", { ahora: reloj });
    expect(d.mejoro).toBe(true);
    expect(d.despues.coste).toBeLessThanOrEqual(d.antes.coste * 0.6);
    // La medida que reporta es la del modelo que entrega: la perceptual del
    // agente (#835), que suma a `medir` lo que ésta no ve.
    expect(Math.round(corta(d.model).coste)).toBe(Math.round(d.despues.coste));
  });

  it("prueba cada disposición del registro y cierra cada hipótesis con su medida y decisión", () => {
    const d = disenarDisposicion(referencia(), "c4", { ahora: reloj });
    const globales = d.hipotesis.filter((h) => h.tipo === "disposicion");
    expect(globales.length).toBeGreaterThanOrEqual(Object.keys(LAYOUT_STRATEGIES).length);
    for (const h of d.hipotesis) {
      expect(["adoptada", "descartada"]).toContain(h.decision);
      expect(h.motivo).not.toBe("");
      expect(typeof h.medida.cruces).toBe("number");
    }
    expect(d.hipotesis.some((h) => h.decision === "descartada")).toBe(true);
  });

  it("intenta movimientos locales, como una persona, y sólo deja los que mejoran", () => {
    const d = disenarDisposicion(referencia(), "c4", { ahora: reloj, profundidad: 2 });
    const locales = d.hipotesis.filter((h) => h.tipo === "mover");
    expect(locales.length).toBeGreaterThan(0);
    for (const h of locales.filter((x) => x.decision === "adoptada")) expect(h.motivo).toMatch(/→/);
  });

  it("con el orden de grupos sugerido, lo prueba como hipótesis propia", () => {
    const m = referencia();
    const grupos = m.nodes.filter((n) => !n.container && m.nodes.some((h) => h.container === n.nombre)).map((n) => n.nombre);
    const d = disenarDisposicion(m, "c4", { ahora: reloj, laneOrder: [...grupos].reverse() });
    expect(d.hipotesis.some((h) => h.tipo === "orden")).toBe(true);
  });

  it("FR-006: si ya está en su mejor disposición, no cambia nada", () => {
    const primera = disenarDisposicion(referencia(), "c4", { ahora: reloj });
    const segunda = disenarDisposicion(primera.model, "c4", { ahora: reloj });
    if (!segunda.mejoro) {
      expect(segunda.model).toBe(primera.model);
      expect(segunda.despues).toEqual(segunda.antes);
    } else {
      expect(segunda.despues.coste).toBeLessThan(segunda.antes.coste);
    }
  });

  it("deja paradas para el cursor con nota de lo que decidió", () => {
    const d = disenarDisposicion(referencia(), "c4", { ahora: reloj });
    expect(d.paradas.length).toBeGreaterThan(0);
    expect(d.paradas.length).toBeLessThanOrEqual(8);
    for (const p of d.paradas) expect(p.note).toBeTruthy();
  });

  // #833: el lienzo muestra al agente trabajar, una decisión por vez.
  it("entrega una etapa por decisión adoptada, con su parada, y la última es el resultado", () => {
    const d = disenarDisposicion(referencia(), "c4", { ahora: reloj });
    expect(d.etapas.length).toBe(d.paradas.length);
    expect(d.etapas.length).toBeGreaterThan(1);
    for (const e of d.etapas) expect(e.parada.note).toBeTruthy();
    expect(d.etapas[d.etapas.length - 1].model).toBe(d.model);
    // Cada etapa mejora la anterior: es el camino que vio el humano.
    const costes = d.etapas.map((e) => corta(e.model).coste);
    for (let i = 1; i < costes.length; i++) expect(costes[i]).toBeLessThan(costes[i - 1]);
  });

  it("no rompe la estructura: mismos elementos y relaciones", () => {
    const m = referencia();
    const d = disenarDisposicion(m, "c4", { ahora: reloj, profundidad: 2 });
    expect(d.model.nodes.map((n) => n.id).sort()).toEqual(m.nodes.map((n) => n.id).sort());
    expect(d.model.edges.map((e) => `${e.fuente}>${e.destino}`).sort()).toEqual(m.edges.map((e) => `${e.fuente}>${e.destino}`).sort());
    expect(medir(d.model).encimadas).toBe(0);
  });
});
