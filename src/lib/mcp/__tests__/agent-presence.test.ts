import { describe, expect, it } from "vitest";
import type { GraphData } from "../../types";
import {
  AGENT_TTL_MS,
  agentLabel,
  agentSessionId,
  nombreDeAgente,
  planPointAt,
  presenciaDeEdicion,
} from "../agent-presence";

const grafo = (): GraphData =>
  ({
    nombre_proyecto: "Pedidos",
    version: "1",
    big_picture: {
      descripcion: "",
      hotspots: [],
      nodos: [
        { id: "n1", nombre: "Crear pedido", x: 100, y: 40, width: 200, height: 100 },
        { id: "n2", nombre: "Pedido creado", x: 400, y: 40 },
      ],
      aristas: [],
    },
    agregados: [
      {
        id: "c1",
        nombre_agregado: "Pedido",
        entidad_raiz: "",
        descripcion: "",
        x: 0,
        y: 300,
        width: 600,
        height: 300,
        nodos: [
          { id: "n3", nombre: "Pago", x: 20, y: 340 },
          { id: "n4", nombre: "Pago", x: 300, y: 340 },
        ],
        aristas: [],
      },
    ],
    politicas_inter_agregados: [],
    read_models: [],
  }) as unknown as GraphData;

describe("nombre del agente", () => {
  it("prefiere la cabecera propia, saneada y acotada", () => {
    expect(nombreDeAgente({ agente: "  claude-code \n", userAgent: "node" })).toBe("claude-code");
    expect(nombreDeAgente({ agente: "x".repeat(80) })).toHaveLength(24);
    expect(nombreDeAgente({ agente: "<b>Codex</b>" })).toBe("bCodex/b");
  });
  it("cae al producto del User-Agent y, sin nada, a «Agente»", () => {
    expect(nombreDeAgente({ userAgent: "claude-code/2.1.294 (darwin)" })).toBe("claude-code");
    expect(nombreDeAgente({ userAgent: "node" })).toBe("Agente");
    expect(nombreDeAgente({})).toBe("Agente");
  });
});

describe("a dónde va el cursor en cada edición", () => {
  it("agregar o cambiar un elemento señala su caja en el grafo resultante", () => {
    const despues = grafo();
    despues.big_picture.nodos.push({ id: "n9", nombre: "Enviar", x: 700, y: 40 } as never);
    const p = presenciaDeEdicion(grafo(), despues, { kind: "add-element", name: "Enviar", type: "Comando" });
    expect(p).toMatchObject({ anchorId: "n9", selectedIds: ["n9"], pointer: { x: 790, y: 80 } });
    expect(p.note).toBe("agregó «Enviar»");
  });
  it("renombrar sigue al nombre nuevo", () => {
    const despues = grafo();
    despues.big_picture.nodos[0].nombre = "Registrar pedido";
    const p = presenciaDeEdicion(grafo(), despues, {
      kind: "update-element",
      name: "Crear pedido",
      newName: "Registrar pedido",
    });
    expect(p.anchorId).toBe("n1");
    expect(p.pointer).toEqual({ x: 200, y: 90 });
  });
  it("una relación resalta los dos extremos y deja el cursor en el destino", () => {
    const p = presenciaDeEdicion(grafo(), grafo(), { kind: "add-edge", from: "Crear pedido", to: "Pedido creado" });
    expect(p.selectedIds).toEqual(["n1", "n2"]);
    expect(p.anchorId).toBe("n2");
    expect(p.note).toBe("conectó «Crear pedido» → «Pedido creado»");
  });
  it("quitar deja el cursor donde estaba el elemento, sin resaltar nada", () => {
    const despues = grafo();
    despues.big_picture.nodos.shift();
    const p = presenciaDeEdicion(grafo(), despues, { kind: "remove-element", name: "Crear pedido" });
    expect(p).toMatchObject({ pointer: { x: 200, y: 90 }, selectedIds: [] });
    expect(p.anchorId).toBeUndefined();
  });
  it("un contenedor también se señala", () => {
    const p = presenciaDeEdicion(grafo(), grafo(), { kind: "update-element", name: "Pedido", description: "x" });
    expect(p).toMatchObject({ anchorId: "c1", pointer: { x: 300, y: 450 } });
  });
  it("reemplazar la vista entera no inventa un objetivo: nota sin puntero", () => {
    const p = presenciaDeEdicion(grafo(), grafo(), { kind: "set-graph", graph: grafo() });
    expect(p).toMatchObject({ pointer: null, selectedIds: [], note: "reemplazó la vista" });
  });
});

describe("point_at", () => {
  it("señala un elemento de nombre único, sin distinguir mayúsculas ni acentos", () => {
    const r = planPointAt(grafo(), "crear PEDIDO", "voy a partirlo en dos");
    expect(r).toMatchObject({ ok: true, presence: { anchorId: "n1", note: "voy a partirlo en dos" } });
  });
  it("no adivina entre homónimos ni inventa uno que no está", () => {
    const dos = planPointAt(grafo(), "Pago");
    expect(dos.ok).toBe(false);
    expect(!dos.ok && dos.error).toContain("2 elementos");
    const ninguno = planPointAt(grafo(), "Factura");
    expect(!ninguno.ok && ninguno.error).toContain("«Crear pedido»");
  });
  it("sin elemento sólo anuncia la nota", () => {
    expect(planPointAt(grafo(), undefined, "revisando la vista")).toMatchObject({
      ok: true,
      presence: { pointer: null, note: "revisando la vista" },
    });
  });
});

describe("identidad y etiqueta", () => {
  it("la sesión del agente es distinta de la del humano y válida para el motor", () => {
    const s = agentSessionId("0b0e9a52-7c1d-4b53-9d3e-6a1f2c3d4e5f");
    expect(s).toMatch(/^[a-zA-Z0-9-]{1,64}$/);
    expect(s).not.toBe("0b0e9a52-7c1d-4b53-9d3e-6a1f2c3d4e5f");
  });
  it("la etiqueta une agente y nota, acotada", () => {
    expect(agentLabel("Claude", "agregó «Pago»")).toBe("Claude · agregó «Pago»");
    expect(agentLabel("Claude")).toBe("Claude");
    expect(agentLabel("Claude", "n".repeat(200)).length).toBeLessThanOrEqual(64);
  });
  it("caduca a los 15 s", () => expect(AGENT_TTL_MS).toBe(15_000));
});
