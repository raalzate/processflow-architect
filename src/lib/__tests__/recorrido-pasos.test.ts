import { describe, expect, it } from "vitest";
import { emptySpec, nuevoEscenario, nuevoPaso, type ElementSpec } from "../element-spec";
import {
  compararNumeros,
  partesDeEtiqueta,
  pasosDelRecorrido,
  type EnlaceDelRecorrido,
  type NodoDelRecorrido,
} from "../recorrido-pasos";

const spec = (parcial: Partial<ElementSpec>): ElementSpec => ({ ...emptySpec(), ...parcial });

describe("compararNumeros (#846)", () => {
  it("ordena por partes, no como texto", () => {
    const xs = ["10", "2.10", "2", "2.9", "1", "3"];
    expect(xs.sort(compararNumeros)).toEqual(["1", "2", "2.9", "2.10", "3", "10"]);
  });
});

describe("partesDeEtiqueta", () => {
  it("separa número, acción y nota técnica", () => {
    expect(partesDeEtiqueta("1. redirige a /entry [JWT]")).toEqual({
      numero: "1",
      texto: "redirige a /entry",
      nota: "JWT",
    });
  });

  it("sin número deja el texto como está", () => {
    expect(partesDeEtiqueta("consulta")).toEqual({ numero: undefined, texto: "consulta" });
  });
});

describe("pasosDelRecorrido — secuencia", () => {
  const nodos: NodoDelRecorrido[] = [
    { id: "web", nombre: "Portal" },
    { id: "orq", nombre: "bupa-onlineservice-mr-orchestrator", descripcion: "Orquesta el alta" },
    { id: "db", nombre: "Base de clientes" },
  ];
  const enlaces: EnlaceDelRecorrido[] = [
    { id: "m2", sourceId: "orq", targetId: "db", descripcion: "2. busca al cliente", orden: 2 },
    { id: "m1", sourceId: "web", targetId: "orq", descripcion: "1. redirige a /entry [JWT]", orden: 1 },
    { id: "m3", sourceId: "db", targetId: "orq", descripcion: "", orden: 3 },
  ];

  it("ordena los mensajes por número aunque lleguen desordenados", () => {
    expect(pasosDelRecorrido(nodos, enlaces).map((p) => p.numero)).toEqual(["1", "2", "3"]);
  });

  it("sin número en la etiqueta usa el orden del mensaje", () => {
    const p3 = pasosDelRecorrido(nodos, enlaces)[2];
    expect(p3.numero).toBe("3");
    expect(p3.titulo).toBe("(sin etiqueta)");
  });

  it("cuenta quién envía, quién recibe, qué entra y qué sale después", () => {
    const [p1] = pasosDelRecorrido(nodos, enlaces);
    expect(p1).toMatchObject({
      tipo: "mensaje",
      titulo: "redirige a /entry",
      nota: "JWT",
      origen: { id: "web", nombre: "Portal" },
      destino: { id: "orq", nombre: "bupa-onlineservice-mr-orchestrator" },
      resaltar: ["m1", "web", "orq"],
    });
    expect(p1.entradas[0]).toBe("redirige a /entry [JWT] — desde Portal");
    expect(p1.salidas).toEqual(["2. busca al cliente → Base de clientes"]);
    expect(p1.notas).toContain("bupa-onlineservice-mr-orchestrator: Orquesta el alta");
  });

  it("no anota la descripción que sólo repite el nombre de la caja", () => {
    // Un contenedor sin descripción hereda su nombre en `entidad_raiz` al
    // exportarse: la nota salía «Base de clientes: Base de clientes».
    const eco = nodos.map((n) => (n.id === "db" ? { ...n, descripcion: " Base de clientes " } : n));
    expect(pasosDelRecorrido(eco, enlaces)[1].notas).toEqual([]);
    const caja = [{ id: "a", nombre: "1. Validar", descripcion: "Validar" }];
    expect(pasosDelRecorrido(caja, [])[0].notas).toEqual([]);
  });

  it("trae lo que dicen las specs de los dos extremos sobre ESE mensaje", () => {
    const salida = { ...nuevoPaso("salida"), ref: "orq", hace: "envía el token" };
    const entrada = {
      ...nuevoPaso("entrada"),
      ref: "web",
      hace: "valida el JWT",
      detalle: ["rechaza tokens vencidos"],
      escenarios: [{ ...nuevoEscenario(), given: "token vencido", when: "llega", then: "responde 401" }],
    };
    const otra = { ...nuevoPaso("entrada"), ref: "db", hace: "no es de este paso" };
    const conSpecs = nodos.map((n) =>
      n.id === "web"
        ? { ...n, spec: spec({ stories: [salida] }) }
        : n.id === "orq"
          ? { ...n, spec: spec({ stories: [entrada, otra] }) }
          : n
    );
    const [p1] = pasosDelRecorrido(conSpecs, enlaces);
    expect(p1.entradas).toContain("valida el JWT");
    expect(p1.notas).toEqual(
      expect.arrayContaining([
        "Portal: envía el token",
        "bupa-onlineservice-mr-orchestrator: valida el JWT",
        "rechaza tokens vencidos",
        "Dado token vencido, cuando llega, entonces responde 401",
      ])
    );
    expect(p1.notas.join(" ")).not.toContain("no es de este paso");
  });

  it("ignora aristas cuyos extremos no están en la vista", () => {
    const sueltas = [...enlaces, { id: "x", sourceId: "web", targetId: "fuera", descripcion: "4. x", orden: 4 }];
    expect(pasosDelRecorrido(nodos, sueltas)).toHaveLength(3);
  });
});

describe("pasosDelRecorrido — elementos numerados", () => {
  it("recorre las cajas numeradas con sus entradas y salidas", () => {
    const nodos: NodoDelRecorrido[] = [
      { id: "i", nombre: "Inicio" },
      { id: "a", nombre: "2. Aprobar", spec: spec({ requirements: [{ id: "r", texto: "Requiere firma" }] }) },
      { id: "v", nombre: "1. Validar cliente", descripcion: "Revisa listas" },
    ];
    const enlaces: EnlaceDelRecorrido[] = [
      { id: "e1", sourceId: "i", targetId: "v", descripcion: "" },
      { id: "e2", sourceId: "v", targetId: "a", descripcion: "aprobado" },
    ];
    const pasos = pasosDelRecorrido(nodos, enlaces);
    expect(pasos.map((p) => [p.numero, p.titulo])).toEqual([
      ["1", "Validar cliente"],
      ["2", "Aprobar"],
    ]);
    expect(pasos[0]).toMatchObject({ entradas: ["Inicio"], salidas: ["Aprobar (aprobado)"], notas: ["Revisa listas"] });
    expect(pasos[1].notas).toEqual(["Requiere firma"]);
  });

  it("una vista sin nada numerado no tiene recorrido", () => {
    expect(pasosDelRecorrido([{ id: "a", nombre: "A" }], [])).toEqual([]);
  });
});
