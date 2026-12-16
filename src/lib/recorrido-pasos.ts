/**
 * @fileOverview Recorrido paso a paso de una vista (#846). PURO.
 *
 * La numeración (#618) dice QUÉ va primero, pero leer el flujo seguía siendo
 * cosa de seguir flechas con el dedo. El recorrido convierte la vista en una
 * lista ordenada de pasos que la UI avanza con «anterior/siguiente», y para
 * cada paso arma lo que hay que contar de él: quién lo envía, quién lo recibe,
 * qué entra, qué sale y lo que dicen las specs de los dos extremos.
 *
 * Qué es un paso:
 *
 *  - **Mensaje** (secuencia UML): toda arista con `orden`. Su número es el de
 *    la etiqueta (`"1. redirige a /entry"`) o, sin prefijo, el propio `orden`.
 *  - **Arista numerada** en cualquier otra notación: su etiqueta empieza con
 *    número.
 *  - **Elemento numerado**: una caja cuyo nombre empieza con número (los
 *    pasos de un BPMN que numeró `numerarPasos`).
 *
 * El orden sale del número (`2` < `2.1` < `2.10` < `3`), nunca de la posición
 * en el lienzo: la geometría la mueve el humano y el número es lo que se cita.
 */

import type { ElementSpec, SpecStep } from "./element-spec";
import { splitEdgeLabel } from "./edge-label";
import { numeroDe, sinNumero } from "./mcp/numeracion";

/** Lo que el recorrido necesita de una caja del lienzo. */
export interface NodoDelRecorrido {
  id: string;
  nombre: string;
  descripcion?: string;
  spec?: ElementSpec;
}

/** Lo que el recorrido necesita de una arista del lienzo. */
export interface EnlaceDelRecorrido {
  id: string;
  sourceId: string;
  targetId: string;
  descripcion: string;
  orden?: number;
}

/** Un extremo de un paso, con su nombre ya sin número. */
export interface ExtremoDelPaso {
  id: string;
  nombre: string;
}

/** Un paso del recorrido, listo para contar. */
export interface PasoDelRecorrido {
  /** Número que se ve en el círculo (`"3"`, `"2.1"`). */
  numero: string;
  tipo: "mensaje" | "elemento";
  /** Id de la arista (mensaje) o de la caja (elemento). */
  id: string;
  /** Qué pasa en este paso, sin número delante. */
  titulo: string;
  /** Nota técnica de la etiqueta (`JWT`, `HTTPS/JSON`), si la tiene. */
  nota?: string;
  /** Quién envía (sólo mensajes). */
  origen?: ExtremoDelPaso;
  /** Quién recibe (sólo mensajes). */
  destino?: ExtremoDelPaso;
  /** Qué entra a quien recibe (o a la caja, si el paso es un elemento). */
  entradas: string[];
  /** Qué sale de quien recibe hacia los pasos siguientes. */
  salidas: string[];
  /** Lo que dicen las specs y descripciones de los extremos sobre este paso. */
  notas: string[];
  /** Ids que la UI resalta: el paso y sus extremos. */
  resaltar: string[];
}

/** Compara dos números de paso por sus partes: `2.10` va después de `2.9`. */
export function compararNumeros(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

/** Etiqueta de una arista partida en número, acción y nota técnica. */
export function partesDeEtiqueta(descripcion: string): { numero?: string; texto: string; nota?: string } {
  const { texto, nota } = splitEdgeLabel(descripcion);
  return { numero: numeroDe(texto), texto: sinNumero(texto), ...(nota ? { nota } : {}) };
}

/** Cómo se cuenta un paso de spec: qué hace, su detalle y sus escenarios. */
function contarPasoDeSpec(quien: string, paso: SpecStep): string[] {
  const out: string[] = [];
  if (paso.hace.trim()) out.push(`${quien}: ${paso.hace.trim()}`);
  for (const d of paso.detalle) if (d.trim()) out.push(d.trim());
  for (const e of paso.escenarios) {
    const partes = [
      e.given.trim() && `Dado ${e.given.trim()}`,
      e.when.trim() && `cuando ${e.when.trim()}`,
      e.then.trim() && `entonces ${e.then.trim()}`,
    ].filter(Boolean);
    if (partes.length) out.push(partes.join(", "));
  }
  return out;
}

/** Pasos de la spec de `nodo` de un tipo dado que apuntan a `ref`. */
function pasosDeSpec(nodo: NodoDelRecorrido | undefined, tipo: SpecStep["tipo"], ref: string): SpecStep[] {
  return (nodo?.spec?.stories ?? []).filter((p) => p.tipo === tipo && p.ref === ref);
}

/**
 * La descripción de una caja, si dice algo. Un contenedor sin descripción
 * hereda su propio nombre al exportarse, y repetirlo no es una nota.
 */
function descripcionUtil(nodo: NodoDelRecorrido | undefined): string | undefined {
  const d = nodo?.descripcion?.trim();
  return d && d !== nodo?.nombre.trim() && d !== sinNumero(nodo?.nombre ?? "").trim() ? d : undefined;
}

const sinDuplicados = (xs: string[]) => [...new Set(xs)];

/**
 * Los pasos de la vista, en orden. Vacío si la vista no tiene nada numerado:
 * recorrer en el orden del arreglo sería inventar un flujo que nadie declaró.
 */
export function pasosDelRecorrido(
  nodos: readonly NodoDelRecorrido[],
  enlaces: readonly EnlaceDelRecorrido[]
): PasoDelRecorrido[] {
  const porId = new Map(nodos.map((n) => [n.id, n]));
  const nombre = (id: string) => sinNumero(porId.get(id)?.nombre ?? id);

  // Número de cada arista que cuenta como paso.
  const numerados: { enlace: EnlaceDelRecorrido; numero: string; texto: string; nota?: string }[] = [];
  for (const e of enlaces) {
    if (!porId.has(e.sourceId) || !porId.has(e.targetId)) continue;
    const { numero, texto, nota } = partesDeEtiqueta(e.descripcion);
    const n = numero ?? (e.orden !== undefined ? String(e.orden) : undefined);
    if (n) numerados.push({ enlace: e, numero: n, texto, nota });
  }
  numerados.sort((a, b) => compararNumeros(a.numero, b.numero));

  const pasos: PasoDelRecorrido[] = [];

  numerados.forEach(({ enlace: e, numero, texto, nota }, i) => {
    const origen = porId.get(e.sourceId);
    const destino = porId.get(e.targetId);
    const titulo = texto || "(sin etiqueta)";

    const entradas = [`${titulo}${nota ? ` [${nota}]` : ""} — desde ${nombre(e.sourceId)}`];
    for (const p of pasosDeSpec(destino, "entrada", e.sourceId)) if (p.hace.trim()) entradas.push(p.hace.trim());

    // Lo que sale después: los pasos siguientes que nacen en quien recibe.
    const salidas = numerados
      .slice(i + 1)
      .filter((s) => s.enlace.sourceId === e.targetId)
      .map((s) => `${s.numero}. ${s.texto || "(sin etiqueta)"} → ${nombre(s.enlace.targetId)}`);
    for (const p of destino?.spec?.stories ?? []) {
      if (p.tipo === "salida" && p.hace.trim()) salidas.push(`${p.hace.trim()} → ${nombre(p.ref)}`);
    }

    const notas = [
      ...pasosDeSpec(origen, "salida", e.targetId).flatMap((p) => contarPasoDeSpec(nombre(e.sourceId), p)),
      ...pasosDeSpec(destino, "entrada", e.sourceId).flatMap((p) => contarPasoDeSpec(nombre(e.targetId), p)),
    ];
    const descripcion = descripcionUtil(destino);
    if (descripcion) notas.push(`${nombre(e.targetId)}: ${descripcion}`);

    pasos.push({
      numero,
      tipo: "mensaje",
      id: e.id,
      titulo,
      ...(nota ? { nota } : {}),
      origen: { id: e.sourceId, nombre: nombre(e.sourceId) },
      destino: { id: e.targetId, nombre: nombre(e.targetId) },
      entradas: sinDuplicados(entradas),
      salidas: sinDuplicados(salidas),
      notas: sinDuplicados(notas),
      resaltar: sinDuplicados([e.id, e.sourceId, e.targetId]),
    });
  });

  for (const n of nodos) {
    const numero = numeroDe(n.nombre);
    if (!numero) continue;
    const entrantes = enlaces.filter((e) => e.targetId === n.id && porId.has(e.sourceId));
    const salientes = enlaces.filter((e) => e.sourceId === n.id && porId.has(e.targetId));
    const rotulo = (e: EnlaceDelRecorrido) => partesDeEtiqueta(e.descripcion).texto;
    const entradas = [
      ...entrantes.map((e) => `${nombre(e.sourceId)}${rotulo(e) ? ` (${rotulo(e)})` : ""}`),
      ...(n.spec?.stories ?? [])
        .filter((p) => p.tipo === "entrada" && p.hace.trim())
        .map((p) => `${p.hace.trim()} ← ${nombre(p.ref)}`),
    ];
    const salidas = [
      ...salientes.map((e) => `${nombre(e.targetId)}${rotulo(e) ? ` (${rotulo(e)})` : ""}`),
      ...(n.spec?.stories ?? [])
        .filter((p) => p.tipo === "salida" && p.hace.trim())
        .map((p) => `${p.hace.trim()} → ${nombre(p.ref)}`),
    ];
    const descripcion = descripcionUtil(n);
    const notas = [
      ...(descripcion ? [descripcion] : []),
      ...(n.spec?.requirements ?? []).map((r) => r.texto.trim()).filter(Boolean),
    ];
    pasos.push({
      numero,
      tipo: "elemento",
      id: n.id,
      titulo: sinNumero(n.nombre),
      entradas: sinDuplicados(entradas),
      salidas: sinDuplicados(salidas),
      notas: sinDuplicados(notas),
      resaltar: [n.id],
    });
  }

  // Mensajes y elementos comparten la numeración: un orden estable entre los
  // dos (a igual número, el mensaje primero) para que el recorrido no salte.
  return pasos
    .map((p, i) => ({ p, i }))
    .sort((a, b) => compararNumeros(a.p.numero, b.p.numero) || a.i - b.i)
    .map(({ p }) => p);
}
