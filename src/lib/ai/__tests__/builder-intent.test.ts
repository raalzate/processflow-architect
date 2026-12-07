import { describe, it, expect } from "vitest";
import { classifyIntent, destinoDe, nombreLibre, opcionesDeModo, parseIntencion, turnosPrevios } from "../builder-intent";
import { notationTypes } from "../../notations";

const vacia = { elementos: 0, tipos: notationTypes("c4", { includeContainers: true }) };
const conContenido = { ...vacia, elementos: 6 };

describe("classifyIntent · la tabla de pedidos reales", () => {
  const tabla: [string, "creativo" | "editor" | "consulta" | "ambiguo"][] = [
    ["crear un ejemplo MVC de un producto en Spring Boot", "creativo"],
    ["hacéme un diagrama C4 de la tienda", "creativo"],
    ["modelá el proceso de alta", "creativo"],
    ["completá esto con la capa de persistencia", "creativo"],
    ["agregá un elemento Persona llamado Cliente", "editor"],
    ["añadí una caja llamada Repositorio", "editor"],
    ["invertí la flecha entre Controlador y Servicio", "editor"],
    ["borrá el Servicio de Pagos", "editor"],
    ["renombrá Web a Portal", "editor"],
    ["conectá Web con la API", "editor"],
    // #800: un saludo y una pregunta se CONTESTAN; antes caían en «ambiguo» y el
    // agente preguntaba si proponer el diagrama o cambiar algo.
    ["hola", "consulta"],
    ["¿qué tiene esta vista?", "consulta"],
    ["para que dos alb?", "consulta"],
    ["el checkout", "ambiguo"],
  ];

  for (const [pedido, modo] of tabla) {
    it(`«${pedido}» → ${modo}`, () => {
      expect(classifyIntent(pedido, conContenido).modo).toBe(modo);
    });
  }
});

describe("classifyIntent · lo que extrae del pedido", () => {
  it("saca el tipo de la notación y el nombre que el humano dictó", () => {
    const i = classifyIntent("agregá un elemento Persona llamado Cliente", vacia);
    expect(i).toMatchObject({ modo: "editor", accion: "crear" });
    expect(i.objetivo).toMatchObject({ tipo: "Persona", nombre: "Cliente" });
  });

  it("saca los dos extremos de una relación", () => {
    const i = classifyIntent("invertí la flecha entre Controlador y Servicio", conContenido);
    expect(i).toMatchObject({ modo: "editor", accion: "modificar" });
    expect(i.objetivo).toMatchObject({ desde: "Controlador", hasta: "Servicio" });
  });

  it("prefiere el tipo más largo cuando uno contiene al otro", () => {
    const i = classifyIntent('agregá un Sistema Externo llamado "Pasarela"', vacia);
    expect(i.objetivo).toMatchObject({ tipo: "Sistema Externo", nombre: "Pasarela" });
  });

  it("el nombre entre comillas gana sobre el resto del texto", () => {
    const i = classifyIntent('borrá "Base de Datos"', conContenido);
    expect(i).toMatchObject({ modo: "editor", accion: "eliminar" });
    expect(i.objetivo?.nombre).toBe("Base de Datos");
  });

  it("el motivo del modo queda escrito (va a la traza, FR-001)", () => {
    expect(classifyIntent("hacé un diagrama del checkout", conContenido).motivo).toContain("ya hay");
    expect(classifyIntent("hacé un diagrama del checkout", vacia).motivo).toContain("vacía");
  });

  it("un pedido vacío no se adivina", () => {
    expect(classifyIntent("   ", vacia).modo).toBe("ambiguo");
  });
});

/**
 * El DESTINO del pedido (#431): «una nueva vista» es una pestaña nueva; el modo
 * creativo publicaba siempre sobre la activa y pedía confirmación para pisar
 * «Modelo» cuando el humano había dicho «nueva».
 */
describe("destinoDe", () => {
  it("«nueva vista» → pestaña nueva, con el nombre sacado del pedido", () => {
    expect(destinoDe("crear una nueva vista que hable sobre arquitectura hexagonal, usando spring boot y rabbitmq")).toEqual({
      kind: "nueva",
      nombre: "Arquitectura hexagonal, usando spring bo",
    });
    expect(destinoDe("hacé otra pestaña con el flujo de alta")).toEqual({ kind: "nueva", nombre: "El flujo de alta" });
    expect(destinoDe("creá una vista nueva")).toEqual({ kind: "nueva", nombre: "Propuesta" });
    expect(destinoDe("Una vista aparte de logística")).toEqual({ kind: "nueva", nombre: "Logística" });
  });

  it("«en la vista Pagos» → esa vista, con sus tildes; «en la vista actual» → la activa", () => {
    expect(destinoDe("agregá la capa de persistencia en la vista Pagos")).toEqual({ kind: "vista", nombre: "Pagos" });
    expect(destinoDe("completá en la vista Logística, por favor")).toEqual({ kind: "vista", nombre: "Logística" });
    expect(destinoDe("agrega un nuevo elemento en la vista actual, elemento persona")).toEqual({ kind: "activa" });
  });

  it("sin pista, la activa", () => {
    expect(destinoDe("crear un ejemplo MVC de Spring Boot")).toEqual({ kind: "activa" });
  });

  it("un texto en NFD da el mismo nombre que en NFC", () => {
    const nfd = "completá en la vista Logística".normalize("NFD");
    expect(destinoDe(nfd)).toEqual({ kind: "vista", nombre: "Logística" });
  });
});

describe("nombreLibre", () => {
  it("deja el nombre si está libre y numera si choca (sin mirar mayúsculas ni tildes)", () => {
    expect(nombreLibre("Pagos", ["Modelo"])).toBe("Pagos");
    expect(nombreLibre("Pagos", ["pagos"])).toBe("Pagos (2)");
    expect(nombreLibre("Logística", ["Logistica", "Logística (2)"])).toBe("Logística (3)");
  });
});

/** Lo que el modelo contesta cuando se le pide desempatar (#800). */
describe("parseIntencion", () => {
  it("lee la intención y el motivo, con texto alrededor del JSON", () => {
    expect(parseIntencion('Claro:\n{"intencion":"consulta","motivo":"evalúa una idea"}\n')).toEqual({
      modo: "consulta",
      motivo: "Lo decidió el modelo: evalúa una idea",
    });
    expect(parseIntencion('{"intencion":"Editor"}').modo).toBe("editor");
    expect(parseIntencion('{"intencion":"creativo","motivo":""}').motivo).toContain("sin motivo");
  });

  it("lo que no se puede leer, o una intención inventada, es «ambiguo»: nunca una escritura", () => {
    for (const raw of ["", "no sé", "{rota", '{"intencion":"crear"}', '{"intencion":42}', '{"otra":"cosa"}', '{"intencion":"ambiguo"}']) {
      expect(parseIntencion(raw).modo).toBe("ambiguo");
    }
  });
});

describe("opcionesDeModo", () => {
  it("la primera salida es la que no toca el lienzo", () => {
    expect(opcionesDeModo().map((o) => o.id)).toEqual(["consulta", "creativo", "editor"]);
    // Con algo dibujado se suma ajustar la vista con lo dicho (#806).
    expect(opcionesDeModo(true).map((o) => o.id)).toEqual(["consulta", "refinar", "creativo", "editor"]);
    expect(parseIntencion('{"intencion":"refinar","motivo":"corrige la base"}').modo).toBe("refinar");
  });
});

describe("turnosPrevios", () => {
  const hilo = [
    { id: "u1", role: "user", content: "hacé un diagrama de tres capas" },
    { id: "a1", role: "assistant", content: "Listo: publiqué el diagrama." },
    { id: "u2", role: "user", content: "¿y si agregamos una caché?" },
    { id: "a2", role: "assistant", content: "" },
  ];

  it("al enviar: todo lo dicho, sin los globos vacíos", () => {
    expect(turnosPrevios(hilo.slice(0, 2))).toEqual([
      { role: "user", content: "hacé un diagrama de tres capas" },
      { role: "assistant", content: "Listo: publiqué el diagrama." },
    ]);
  });

  it("al responder una pregunta del agente: corta en ese mensaje y saca el pedido que lo originó", () => {
    expect(turnosPrevios(hilo, "a2").map((t) => t.content)).toEqual([
      "hacé un diagrama de tres capas",
      "Listo: publiqué el diagrama.",
    ]);
  });

  it("acota la cantidad y el largo de cada turno", () => {
    const largo = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i} ${"x".repeat(3000)}` }));
    const t = turnosPrevios(largo);
    expect(t).toHaveLength(8);
    expect(t[7].content.startsWith("29 ")).toBe(true);
    expect(t.every((x) => x.content.length <= 1200)).toBe(true);
  });
});
