/**
 * El agente trabaja a la vista como una persona: va con el cursor a la caja, la
 * toma, la arrastra hasta su lugar y la suelta. Antes la caja se teletransportaba
 * y el cursor llegaba después, así que nadie veía a nadie mover nada.
 */
import { describe, expect, it } from "vitest";
import type { GraphData } from "../../../types";
import { aplicarGestos, centroDe, enPantalla, estadoEn, gestosEntre, planDeGestos, type Gesto } from "../gestos";

function grafo(pos: Record<string, [number, number]>, grupo?: [number, number]): GraphData {
  const nodo = (id: string) => ({ id, nombre: id.toUpperCase(), tipo_elemento: "Componente", x: pos[id][0], y: pos[id][1], width: 100, height: 50 });
  return {
    nombre_proyecto: "P",
    big_picture: { nodos: ["a", "b", "c"].filter((id) => pos[id]).map(nodo) },
    agregados: grupo
      ? [{ id: "g", nombre_agregado: "G", x: grupo[0], y: grupo[1], width: 400, height: 300, nodos: ["d"].filter((id) => pos[id]).map(nodo) }]
      : [],
  } as unknown as GraphData;
}

describe("gestosEntre", () => {
  it("una caja que cambió de lugar es un gesto, con su origen y su destino", () => {
    const g = gestosEntre(grafo({ a: [0, 0], b: [300, 0] }), grafo({ a: [0, 0], b: [600, 200] }));
    expect(g).toHaveLength(1);
    expect(g[0].ids).toEqual(["b"]);
    expect(g[0].desde).toMatchObject({ x: 300, y: 0 });
    expect(g[0].hasta).toMatchObject({ x: 600, y: 200 });
    expect(g[0].nombre).toBe("B");
  });

  it("nada que se movió, ningún gesto", () => {
    expect(gestosEntre(grafo({ a: [0, 0] }), grafo({ a: [0, 0] }))).toEqual([]);
  });

  it("mover un grupo arrastra sus cajas en el mismo gesto", () => {
    const g = gestosEntre(grafo({ d: [20, 20] }, [0, 0]), grafo({ d: [520, 20] }, [500, 0]));
    expect(g).toHaveLength(1);
    expect(g[0].ids).toEqual(["g", "d"]);
    expect(g[0].arrastra).toEqual([{ id: "d", dx: 20, dy: 20, width: 100, height: 50 }]);
  });

  it("el orden es el de una persona: la caja más cercana al cursor primero", () => {
    const g = gestosEntre(grafo({ a: [0, 0], b: [1000, 0], c: [100, 0] }), grafo({ a: [0, 300], b: [1000, 300], c: [100, 300] }), { x: 1000, y: 0 });
    expect(g.map((x) => x.ids[0])).toEqual(["b", "c", "a"]);
  });
});

describe("planDeGestos y estadoEn", () => {
  const unGesto: Gesto[] = [{ ids: ["b"], nombre: "B", desde: { x: 300, y: 0, width: 100, height: 50 }, hasta: { x: 600, y: 200, width: 100, height: 50 }, arrastra: [] }];

  it("primero viaja el cursor, después toma la caja, la arrastra y la suelta", () => {
    const plan = planDeGestos(unGesto, { x: 0, y: 0 });
    expect(plan.tramos.map((t) => t.fase)).toEqual(["viaja", "toma", "arrastra", "suelta"]);
    expect(plan.duracion).toBeGreaterThan(800);
  });

  it("al empezar el cursor está donde estaba y la caja quieta", () => {
    const e = estadoEn(planDeGestos(unGesto, { x: 0, y: 0 }), 0);
    expect(e.pointer).toEqual({ x: 0, y: 0 });
    expect(e.moving).toEqual([]);
  });

  it("al tomarla, el cursor está sobre la caja y la caja se resalta", () => {
    const plan = planDeGestos(unGesto, { x: 0, y: 0 });
    const toma = plan.tramos.find((t) => t.fase === "toma")!;
    const e = estadoEn(plan, toma.inicio + 1);
    expect(e.pointer).toEqual({ x: 350, y: 25 });
    expect(e.selectedIds).toEqual(["b"]);
  });

  it("a mitad del arrastre la caja va con el cursor, entre su origen y su destino", () => {
    const plan = planDeGestos(unGesto, { x: 0, y: 0 });
    const t = plan.tramos.find((x) => x.fase === "arrastra")!;
    const e = estadoEn(plan, t.inicio + t.duracion / 2);
    const caja = e.moving[0];
    expect(caja.id).toBe("b");
    expect(caja.x).toBeGreaterThan(300);
    expect(caja.x).toBeLessThan(600);
    expect(e.pointer).toEqual({ x: caja.x + 50, y: caja.y + 25 });
  });

  it("al final la caja quedó en su destino y el cursor encima", () => {
    const plan = planDeGestos(unGesto, { x: 0, y: 0 });
    const e = estadoEn(plan, plan.duracion);
    expect(e.pointer).toEqual({ x: 650, y: 225 });
    expect(plan.fin).toEqual({ x: 650, y: 225 });
  });

  it("muchas cajas no se arrastran de a una: se toman juntas y no tarda para siempre", () => {
    const muchos: Gesto[] = Array.from({ length: 30 }, (_, i) => ({ ids: [`n${i}`], nombre: `N${i}`, desde: { x: i * 10, y: 0, width: 10, height: 10 }, hasta: { x: i * 10, y: 500, width: 10, height: 10 }, arrastra: [] }));
    const plan = planDeGestos(muchos, { x: 0, y: 0 });
    expect(plan.duracion).toBeLessThan(9000);
    const t = plan.tramos.at(-2)!;
    expect(estadoEn(plan, t.inicio + t.duracion / 2).moving.length).toBeGreaterThan(1);
  });

  it("sin gestos, el cursor sólo viaja al punto pedido", () => {
    const plan = planDeGestos([], { x: 0, y: 0 }, { x: 400, y: 300 });
    expect(plan.tramos.map((t) => t.fase)).toEqual(["viaja"]);
    expect(estadoEn(plan, plan.duracion).pointer).toEqual({ x: 400, y: 300 });
  });

  it("un grupo arrastrado lleva sus cajas", () => {
    const plan = planDeGestos(gestosEntre(grafo({ d: [20, 20] }, [0, 0]), grafo({ d: [520, 20] }, [500, 0])), { x: 0, y: 0 });
    const t = plan.tramos.find((x) => x.fase === "arrastra")!;
    const e = estadoEn(plan, t.inicio + t.duracion / 2);
    const g = e.moving.find((m) => m.id === "g")!;
    const d = e.moving.find((m) => m.id === "d")!;
    expect(d.x - g.x).toBe(20);
  });
});

describe("enPantalla", () => {
  it("el lienzo pinta la caja donde la lleva el agente, sin tocar el resto", () => {
    const nodos = new Map([["a", { x: 0, y: 0, n: 1 }], ["b", { x: 5, y: 5, n: 2 }]]);
    const r = enPantalla(nodos, [{ id: "b", x: 99, y: 77, width: 1, height: 1 }]);
    expect(r.get("b")).toEqual({ x: 99, y: 77, n: 2 });
    expect(r.get("a")).toBe(nodos.get("a"));
    expect(enPantalla(nodos, [])).toBe(nodos);
  });
});

describe("aplicarGestos", () => {
  it("lo que ya se soltó queda guardado; lo demás, como estaba", () => {
    const antes = grafo({ a: [0, 0], b: [300, 0], d: [20, 20] }, [0, 200]);
    const despues = grafo({ a: [0, 0], b: [600, 200], d: [520, 20] }, [500, 0]);
    const gs = gestosEntre(antes, despues);
    const soloB = aplicarGestos(antes, gs.filter((g) => g.ids[0] === "b"));
    expect(soloB.big_picture!.nodos!.find((n) => n.id === "b")).toMatchObject({ x: 600, y: 200 });
    expect(soloB.agregados![0]).toMatchObject({ x: 0, y: 200 });
    const todo = aplicarGestos(antes, gs);
    expect(todo.agregados![0]).toMatchObject({ x: 500, y: 0 });
    expect(aplicarGestos(antes, [])).toBe(antes);
  });
});

describe("ir a editar", () => {
  it("centroDe da el medio de la caja, o nada si no existe", () => {
    expect(centroDe(grafo({ a: [100, 100] }), "a")).toEqual({ x: 150, y: 125 });
    expect(centroDe(grafo({ a: [100, 100] }), "z")).toBeUndefined();
  });

  it("una edición suelta tiene su propio presupuesto, más corto", () => {
    const lejos: Gesto[] = [{ ids: ["b"], nombre: "B", desde: { x: 5000, y: 0, width: 10, height: 10 }, hasta: { x: 0, y: 5000, width: 10, height: 10 }, arrastra: [] }];
    expect(planDeGestos(lejos, { x: 0, y: 0 }, undefined, 1500).duracion).toBeCloseTo(1500);
  });
});
