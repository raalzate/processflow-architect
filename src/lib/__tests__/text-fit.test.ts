import { describe, expect, it } from "vitest";
import { anchoPorCaracter, partirEnLineas } from "../text-fit";

describe("partirEnLineas (#845)", () => {
  it("un texto que cabe queda en una sola línea, intacto", () => {
    expect(partirEnLineas("Pedido", 100, 8, 2)).toEqual(["Pedido"]);
  });

  it("parte un nombre con guiones por el guion, no a mitad de palabra", () => {
    // 184 px / 8 px = 23 caracteres por línea.
    expect(partirEnLineas("bupa-onlineservice-mr-orchestrator", 184, 8, 2)).toEqual([
      "bupa-onlineservice-mr-",
      "orchestrator",
    ]);
  });

  it("parte por espacios y no deja el espacio al final de la línea", () => {
    expect(partirEnLineas("Servicio de cotización de pólizas", 120, 8, 3)).toEqual([
      "Servicio de",
      "cotización de",
      "pólizas",
    ]);
  });

  it("una palabra más larga que la línea se corta a la fuerza", () => {
    expect(partirEnLineas("abcdefghij", 40, 8, 3)).toEqual(["abcde", "fghij"]);
  });

  it("lo que no entra en el tope de líneas termina en «…» sin pasarse del ancho", () => {
    const lineas = partirEnLineas("uno dos tres cuatro cinco seis siete", 64, 8, 2);
    expect(lineas).toHaveLength(2);
    expect(lineas[1].endsWith("…")).toBe(true);
    for (const l of lineas) expect(l.length).toBeLessThanOrEqual(8);
  });

  it("sin ancho útil devuelve la elipsis sola, nunca el texto desbordado", () => {
    expect(partirEnLineas("Pedido", 0, 8, 2)).toEqual(["…"]);
  });

  it("un texto vacío no produce líneas", () => {
    expect(partirEnLineas("   ", 100, 8, 2)).toEqual([]);
  });
});

describe("anchoPorCaracter", () => {
  it("escala con el tamaño de letra elegido por el usuario", () => {
    expect(anchoPorCaracter(14)).toBeCloseTo(8.4);
    expect(anchoPorCaracter(28)).toBeCloseTo(16.8);
  });
});
