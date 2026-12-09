import { describe, expect, it } from "vitest";
import { fromMermaid } from "../from-mermaid";
import { getNotation, notationTypes } from "../../notations";
import { excedePresupuesto, MAX_DETALLES, partirSiExcede } from "../particion";
import type { DiagramModel } from "../diagram-builder";

// Los tipos salen del REGISTRO (P6): el test no cablea literales de C4.
const NOTACION = "c4";
const hojas = notationTypes(NOTACION);
const CONTENEDOR = notationTypes(NOTACION, { includeContainers: true }).find((t) => !hojas.includes(t))!;
const HOJA = hojas[0];

/**
 * Tres contenedores de 4 elementos encadenados, cruces entre ellos y un actor
 * suelto: supera el presupuesto de C4 en elementos y en relaciones.
 */
function grande(contenedores = ["Ventas", "Cobros", "Despacho"]): DiagramModel {
  const l: string[] = ["flowchart LR", `  actor["Cliente<br><i>${HOJA}</i>"]`];
  contenedores.forEach((c, i) => {
    l.push(`  subgraph c${i}["${c}<br><i>${CONTENEDOR}</i>"]`);
    for (let j = 0; j < 4; j++) l.push(`    n${i}_${j}["${c} ${j}<br><i>${HOJA}</i>"]`);
    l.push("  end");
    for (let j = 0; j < 3; j++) l.push(`  n${i}_${j} -->|"paso"| n${i}_${j + 1}`);
  });
  for (let i = 0; i + 1 < contenedores.length; i++) {
    l.push(`  n${i}_3 -->|"entrega"| n${i + 1}_0`);
    l.push(`  n${i}_1 -->|"consulta"| n${i + 1}_2`);
  }
  l.push(`  actor -->|"compra"| n0_0`);
  return fromMermaid(l.join("\n"), [NOTACION], { nombre: "Modelo" }).model;
}

const nombres = (m: DiagramModel) => m.nodes.map((n) => n.nombre).sort();
const porNombre = (m: DiagramModel) => new Map(m.nodes.map((n) => [n.id, n.nombre]));
const relaciones = (m: DiagramModel) => {
  const n = porNombre(m);
  return m.edges.map((e) => `${n.get(e.fuente)}→${n.get(e.destino)}`).sort();
};

describe("partirSiExcede (#824)", () => {
  it("el fixture supera el presupuesto de la notación", () => {
    const m = grande();
    const b = getNotation(NOTACION).budget!;
    expect(m.edges.length).toBeGreaterThan(b.relaciones);
    expect(excedePresupuesto(m)).toBe(true);
  });

  it("parte en una panorámica con lo que cruza y una vista de detalle por contenedor", () => {
    const m = grande();
    const p = partirSiExcede(m)!;
    expect(p).not.toBeNull();
    expect(p.detalles.map((d) => d.nombre).sort()).toEqual(["Cobros", "Despacho", "Ventas"]);

    // Panorámica: los tres contenedores siguen, el actor sigue, y sólo las
    // relaciones que cruzan de un contenedor a otro (o desde afuera).
    const pano = nombres(p.panoramica);
    expect(pano).toEqual(expect.arrayContaining(["Ventas", "Cobros", "Despacho", "Cliente"]));
    expect(p.panoramica.edges.length).toBeLessThan(m.edges.length);
    expect(relaciones(p.panoramica)).not.toContain("Ventas 0→Ventas 1");
    expect(relaciones(p.panoramica)).toContain("Ventas 3→Cobros 0");
    expect(relaciones(p.panoramica)).toContain("Cliente→Ventas 0");

    // Detalle de Cobros: sus cuatro elementos, sus pasos internos y los vecinos
    // de afuera con los que se relaciona, sin su contenedor de origen.
    const cobros = p.detalles.find((d) => d.nombre === "Cobros")!.model;
    expect(nombres(cobros)).toEqual(expect.arrayContaining(["Cobros 0", "Cobros 1", "Cobros 2", "Cobros 3", "Ventas 3"]));
    expect(relaciones(cobros)).toContain("Cobros 0→Cobros 1");
    expect(relaciones(cobros)).toContain("Ventas 3→Cobros 0");
    const vecino = cobros.nodes.find((n) => n.nombre === "Ventas 3")!;
    expect(vecino.container).toBeUndefined();
  });

  it("no pierde nada: cada relación del original está en alguna vista", () => {
    const m = grande();
    const p = partirSiExcede(m)!;
    const todas = new Set([p.panoramica, ...p.detalles.map((d) => d.model)].flatMap(relaciones));
    for (const r of relaciones(m)) expect(todas.has(r)).toBe(true);
  });

  it("las vistas salen sin geometría: la disposición se calcula de nuevo para cada una", () => {
    const p = partirSiExcede(grande())!;
    for (const m of [p.panoramica, ...p.detalles.map((d) => d.model)]) {
      expect(m.nodes.every((n) => n.x === undefined && n.y === undefined)).toBe(true);
    }
  });

  it("dentro del presupuesto no parte", () => {
    const chico = fromMermaid(
      `flowchart LR\n  a["A<br><i>${HOJA}</i>"]\n  b["B<br><i>${HOJA}</i>"]\n  a -->|"usa"| b`,
      [NOTACION],
      { nombre: "Modelo" }
    ).model;
    expect(excedePresupuesto(chico)).toBe(false);
    expect(partirSiExcede(chico)).toBeNull();
  });

  it("sin contenedores que se sostengan solos no parte: no hay por dónde cortar", () => {
    const l = ["flowchart LR"];
    for (let i = 0; i < 14; i++) l.push(`  n${i}["N ${i}<br><i>${HOJA}</i>"]`);
    for (let i = 0; i < 13; i++) l.push(`  n${i} -->|"sigue"| n${i + 1}`);
    const plano = fromMermaid(l.join("\n"), [NOTACION], { nombre: "Modelo" }).model;
    expect(excedePresupuesto(plano)).toBe(true);
    expect(partirSiExcede(plano)).toBeNull();
  });

  it(`abre como mucho ${MAX_DETALLES} vistas de detalle, las más grandes`, () => {
    const muchos = Array.from({ length: MAX_DETALLES + 2 }, (_, i) => `Zona ${i}`);
    const p = partirSiExcede(grande(muchos))!;
    expect(p.detalles.length).toBe(MAX_DETALLES);
  });
});
