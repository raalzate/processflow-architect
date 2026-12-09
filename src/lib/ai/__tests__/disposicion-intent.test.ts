/**
 * Feature 031 (#826): los pedidos sobre LÍNEAS y CRUCES son de geometría. Antes
 * «se cruzan líneas, evitar eso» iba a refinar con el modelo, que devolvía la
 * misma estructura: «me quedó igual».
 */
import { describe, it, expect } from "vitest";
import { pideDisposicion, pideTrazo } from "@/lib/ai/builder-intent";

describe("pideDisposicion: líneas y cruces (031)", () => {
  it.each([
    "puedes mejorar las lineas y la geometria",
    "estoy viendo que se cruzam lineas evitar eso",
    "estoy viendo que se cruzan lineas evitar eso",
    "hay muchos cruces",
    "las flechas están enredadas",
    "que no se crucen las relaciones",
    "mejorá el diseño del diagrama",
    "seguí mejorando la geometría",
    "pone las lineas escalonadas",
    "usá curvas para las relaciones",
  ])("«%s» pide geometría", (t) => expect(pideDisposicion(t)).toBe(true));

  it.each([
    "agregá un servicio de pagos",
    "conectá el gateway con la memoria",
    "quitá la relación entre Equipo y Senior",
    "¿qué hace el núcleo del agente?",
    "crear la arquitectura de ventas",
  ])("«%s» no", (t) => expect(pideDisposicion(t)).toBe(false));
});

describe("pideTrazo (031)", () => {
  it.each([
    ["pone las lineas escalonadas", "orthogonal"],
    ["quiero las relaciones en ángulo recto", "orthogonal"],
    ["usá curvas para las relaciones", "curved"],
    ["líneas curvas", "curved"],
    ["dejá las flechas rectas", "straight"],
    ["mejorá las líneas", null],
  ])("«%s» → %s", (t, r) => expect(pideTrazo(t)).toBe(r));
});
