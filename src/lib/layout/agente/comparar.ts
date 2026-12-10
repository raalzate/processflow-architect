/**
 * @fileOverview ¿Un reacomodo deja el lienzo peor? (PURO). #837.
 *
 * Organizar → «Sugerir con IA» rehacía el lienzo entero y lo aplicaba sin
 * mirarlo: con un diagrama real pasó de 13 cruces a 45. Toda opción de
 * Organizar se mide ahora con la misma vara del agente de disposición (lo que
 * ve una persona, `corta`) antes de tocar el lienzo; si empeora, no se aplica.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { compararMedidas, corta, type MedidaCorta } from "./disenador";

export interface Comparacion {
  antes: MedidaCorta;
  despues: MedidaCorta;
  /** El reacomodo deja el lienzo peor de lo que estaba. */
  empeora: boolean;
  /** «cruces 13→45 · largo de las líneas 86→163», sólo lo que cambió. */
  resumen: string;
}

/** Diferencia de costo por debajo de la cual dos disposiciones valen lo mismo. */
const TOLERANCIA = 0.05;

export function compararModelos(antes: DiagramModel, despues: DiagramModel): Comparacion {
  const a = corta(antes);
  const d = corta(despues);
  return { antes: a, despues: d, empeora: d.coste > a.coste + TOLERANCIA, resumen: compararMedidas(a, d) };
}
