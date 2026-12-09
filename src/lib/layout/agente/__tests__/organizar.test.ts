import { describe, expect, it } from "vitest";
import { addContainer, addEdge, addNode, emptyDiagram, fromGraphData, toGraphData, type DiagramModel } from "../../../mcp/diagram-builder";
import { applyViewEdit } from "../../../mcp/view-edit";
import { pideDisposicion } from "../../../ai/builder-intent";
import { organizarVista } from "../organizar";
import { blobs, cajas, interseccion, medir } from "../geometria";
import { conTamanos } from "../ordenar";

/**
 * La vista del reporte del humano: contextos (óvalos) mucho más anchos que lo
 * que guardan, encimados, y cajas en la esquina del rectángulo, afuera del óvalo.
 */
function vistaConOvalosRotos(): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "Tienda", notation: "ddd" });
  const capas = ["Presentación", "Lógica", "Agregado Pedido", "Datos"];
  for (const c of capas) m = addContainer(m, { nombre: c, tipo_elemento: "Contexto Delimitado" }).model;
  const filas: [string, string, string][] = [
    ["catalogo", "Catálogo", "Presentación"], ["carrito", "Carrito", "Presentación"],
    ["crear", "Crear Pedido", "Lógica"], ["stock", "Stock suficiente", "Lógica"], ["fabrica", "Fábrica de Pedidos", "Lógica"],
    ["creado", "Pedido Creado", "Lógica"], ["pagar", "Procesar Pago", "Lógica"],
    ["pedido", "Pedido", "Agregado Pedido"], ["linea", "Línea de Pedido", "Agregado Pedido"],
    ["repo", "Repositorio de Pedidos", "Datos"],
  ];
  for (const [id, nombre, en] of filas) m = addNode(m, { id, nombre, tipo_elemento: "Comando", container: en }).model;
  m = addEdge(m, { fuente: "catalogo", destino: "carrito" });
  m = addEdge(m, { fuente: "carrito", destino: "crear" });
  m = addEdge(m, { fuente: "crear", destino: "creado" });
  m = addEdge(m, { fuente: "creado", destino: "pagar" });
  m = addEdge(m, { fuente: "fabrica", destino: "pedido" });
  m = addEdge(m, { fuente: "pedido", destino: "linea" });
  m = addEdge(m, { fuente: "pedido", destino: "repo" });
  const geo: Record<string, [number, number, number?, number?]> = {
    // Óvalos de 1700 de ancho, los del medio encimados.
    Presentación: [40, 130, 1720, 95], Lógica: [40, 250, 1720, 170], "Agregado Pedido": [40, 400, 1720, 90], Datos: [40, 560, 1720, 95],
    catalogo: [230, 160], carrito: [385, 160],
    crear: [540, 280], stock: [695, 280], fabrica: [60, 355], creado: [1000, 280], pagar: [1160, 355],
    pedido: [850, 470], linea: [1000, 470], repo: [1000, 590],
  };
  return {
    ...m,
    nodes: m.nodes.map((n) => {
      const g = geo[n.nombre] ?? geo[n.id];
      return g ? { ...n, x: g[0], y: g[1], ...(g[2] ? { width: g[2], height: g[3] } : { width: 92, height: 46 }) } : n;
    }),
  };
}

describe("organizarVista — «mejorá los óvalos»", () => {
  it("deja cada caja DENTRO de su óvalo y ningún óvalo encimado", () => {
    const g = toGraphData(vistaConOvalosRotos());
    const antes = medir(conTamanos(fromGraphData(g, "ddd"), "ddd"));
    expect(antes.fuera + antes.encimadas).toBeGreaterThan(0);

    const o = organizarVista(g, "ddd");
    const m = conTamanos(fromGraphData(o.graph, "ddd"), "ddd");
    const despues = medir(m);
    expect(despues.fuera).toBe(0);
    expect(despues.encimadas).toBe(0);

    const ovalos = cajas(m).filter((c) => blobs(m).has(c.id));
    for (let i = 0; i < ovalos.length; i++)
      for (let j = i + 1; j < ovalos.length; j++) expect(interseccion(ovalos[i], ovalos[j])).toBe(0);
    // Ajustados al contenido: ninguno conserva el ancho de 1720.
    expect(Math.max(...ovalos.map((c) => c.width))).toBeLessThan(1720);
  });

  it("llega como edición de vista `arrange` y no toca la estructura", () => {
    const g = toGraphData(vistaConOvalosRotos());
    const r = applyViewEdit(g, { kind: "arrange" }, "ddd");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a = fromGraphData(g, "ddd"), d = fromGraphData(r.graph, "ddd");
    expect(d.nodes.map((n) => n.id).sort()).toEqual(a.nodes.map((n) => n.id).sort());
    expect(d.edges.length).toBe(a.edges.length);
  });
});

describe("pideDisposicion", () => {
  it.each(["mejorar los ovalos", "mejorá los óvalos", "ordená el lienzo", "las cajas se enciman", "acomodá las capas", "organizá"])(
    "«%s» pide geometría",
    (t) => expect(pideDisposicion(t)).toBe(true)
  );
  it.each(["agregá un comando Pagar en Lógica", "usar Postgres para la base", "mejorá la descripción de Pedido", "¿qué hace el Pedido?"])(
    "«%s» no",
    (t) => expect(pideDisposicion(t)).toBe(false)
  );
});
