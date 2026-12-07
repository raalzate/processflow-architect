import { describe, expect, it } from "vitest";
import { classifyIntent } from "../builder-intent";
import { notationTypes } from "../../notations";
import { BANCO_DE_INTENCIONES, RESERVA_DE_INTENCIONES, type IntencionEsperada } from "./intent-bank";

/**
 * Evaluación de intenciones en el gate (#800): las REGLAS, sin modelo. Mide dos
 * cosas distintas a propósito:
 *
 *  - errores PELIGROSOS, con tolerancia cero: una pregunta que termina en una
 *    escritura sobre el lienzo, o un pedido de trabajo que se contesta con charla;
 *  - acierto exacto, con umbral: lo que no se acierta tiene que caer en
 *    «ambiguo» (lo desempata el modelo), no en la intención equivocada.
 */
const vista = { elementos: 6, tipos: notationTypes("c4", { includeContainers: true }), nombre: "Modelo" };
const resultados = BANCO_DE_INTENCIONES.map((c) => ({ ...c, obtenida: classifyIntent(c.frase, vista).modo as IntencionEsperada }));
// Refinar también escribe: rehace la vista con la corrección (#806).
const escribe = (m: IntencionEsperada) => m === "creativo" || m === "editor" || m === "refinar";

/** Umbral de acierto exacto de las reglas. Sólo sube. */
const ACIERTO_MINIMO = 0.95;

describe("banco de intenciones · reglas sin modelo", () => {
  it("el banco tiene tamaño y variedad para medir algo", () => {
    const por = (m: IntencionEsperada) => BANCO_DE_INTENCIONES.filter((c) => c.esperada === m).length;
    expect(BANCO_DE_INTENCIONES.length).toBeGreaterThanOrEqual(120);
    expect(por("consulta")).toBeGreaterThanOrEqual(60);
    expect(por("creativo")).toBeGreaterThanOrEqual(15);
    expect(por("editor")).toBeGreaterThanOrEqual(20);
    expect(por("refinar")).toBeGreaterThanOrEqual(20);
    expect(por("ambiguo")).toBeGreaterThanOrEqual(10);
    expect(new Set(BANCO_DE_INTENCIONES.map((c) => c.frase)).size).toBe(BANCO_DE_INTENCIONES.length);
  });

  it("NINGUNA pregunta termina en una escritura sobre el lienzo", () => {
    const peligrosas = resultados.filter((r) => r.esperada === "consulta" && escribe(r.obtenida));
    expect(peligrosas.map((r) => `${r.frase} → ${r.obtenida}`)).toEqual([]);
  });

  it("NINGÚN pedido de trabajo se contesta como si fuera charla", () => {
    const perdidos = resultados.filter((r) => escribe(r.esperada) && r.obtenida === "consulta");
    expect(perdidos.map((r) => `${r.frase} → ${r.obtenida}`)).toEqual([]);
  });

  it("lo que la frase sola no decide NO se adivina como escritura", () => {
    const adivinadas = resultados.filter((r) => r.esperada === "ambiguo" && escribe(r.obtenida));
    expect(adivinadas.map((r) => `${r.frase} → ${r.obtenida}`)).toEqual([]);
  });

  it("no confunde un diagrama entero con un cambio puntual", () => {
    const cruzadas = resultados.filter((r) => escribe(r.esperada) && escribe(r.obtenida) && r.esperada !== r.obtenida);
    expect(cruzadas.map((r) => `${r.frase} → ${r.obtenida}`)).toEqual([]);
  });

  it(`acierta la intención exacta en al menos el ${ACIERTO_MINIMO * 100}% del banco`, () => {
    const fallos = resultados.filter((r) => r.esperada !== r.obtenida);
    const acierto = 1 - fallos.length / resultados.length;
    expect(acierto, `fallos:\n${fallos.map((r) => `  ${r.frase} → ${r.obtenida} (esperada ${r.esperada})`).join("\n")}`).toBeGreaterThanOrEqual(
      ACIERTO_MINIMO
    );
  });

  it("la retroalimentación sobre lo dibujado no se confunde con una pregunta ni con un diagrama nuevo (#806)", () => {
    const i = classifyIntent("para esa vista usar ECS con fargate y postgres", vista);
    expect(i.modo).toBe("refinar");
    // «no, que…»: ese «que» no pregunta nada.
    expect(classifyIntent("no, que la base sea postgres", vista).modo).toBe("refinar");
    // Sin nada dibujado no hay qué corregir: es pedir el diagrama.
    expect(classifyIntent("usar ECS con fargate y postgres", { ...vista, elementos: 0 }).modo).toBe("creativo");
  });

  it("el caso que originó el banco", () => {
    const i = classifyIntent("para que dos alb?", vista);
    expect(i.modo).toBe("consulta");
    expect(i.motivo).toMatch(/pregunta/i);
  });
});

/**
 * La reserva no se afina: mide cuánto generalizan las reglas. Sin umbral de
 * acierto exacto —lo que no saben lo deciden el modelo o el humano—, pero con la
 * misma tolerancia cero para el error caro.
 */
describe("reserva de intenciones · frases que las reglas no vieron", () => {
  const vistos = RESERVA_DE_INTENCIONES.map((c) => ({ ...c, obtenida: classifyIntent(c.frase, vista).modo as IntencionEsperada }));

  it("no repite frases del banco", () => {
    const banco = new Set(BANCO_DE_INTENCIONES.map((c) => c.frase));
    expect(RESERVA_DE_INTENCIONES.filter((c) => banco.has(c.frase))).toEqual([]);
  });

  it("ninguna pregunta termina en una escritura, ni un pedido en charla", () => {
    const malas = vistos.filter(
      (r) => (r.esperada === "consulta" && escribe(r.obtenida)) || (escribe(r.esperada) && r.obtenida === "consulta")
    );
    expect(malas.map((r) => `${r.frase} → ${r.obtenida}`)).toEqual([]);
  });

  it("lo que no acierta cae en «ambiguo», nunca en la intención equivocada", () => {
    const equivocadas = vistos.filter((r) => r.obtenida !== r.esperada && r.obtenida !== "ambiguo");
    expect(equivocadas.map((r) => `${r.frase} → ${r.obtenida}`)).toEqual([]);
  });
});
