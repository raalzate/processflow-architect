/**
 * @fileOverview PARTIR un diagrama que excede el presupuesto de su notación (#824).
 *
 * La validación ya lo decía —«35 relaciones superan el presupuesto de 12…
 * partí el diagrama en una vista panorámica y vistas de detalle»— y el modo
 * creativo publicaba igual el diagrama entero, ilegible. Acá vive el corte, de
 * forma determinista (ADR 0002: la profundidad se da por vistas):
 *
 *  - **Panorámica:** los contenedores y lo que está afuera, con SÓLO lo que
 *    cruza de un contenedor a otro. Es lo que se lee de un vistazo.
 *  - **Detalle:** una vista por contenedor que se sostiene solo, con todo lo
 *    suyo y los vecinos de afuera con los que se relaciona.
 *
 * Nada se pierde: toda relación queda en la panorámica o en algún detalle. Las
 * vistas salen sin geometría para que cada una se disponga de nuevo.
 */

import { getNotation } from "../notations";
import { isContainerType } from "./catalog";
import type { BuilderEdge, BuilderNode, DiagramModel } from "./diagram-builder";

/** Elementos mínimos para que un contenedor merezca su propia vista. */
export const MIN_PARA_DETALLE = 3;
/** Tope de vistas de detalle: más pestañas que eso tampoco se recorren. */
export const MAX_DETALLES = 6;

export interface VistaDeDetalle {
  /** Nombre del contenedor del que sale (la pestaña se llama igual o parecido). */
  nombre: string;
  model: DiagramModel;
}

export interface Particion {
  panoramica: DiagramModel;
  detalles: VistaDeDetalle[];
  /** Por qué se partió, en una línea para el humano. */
  motivo: string;
}

const esContenedor = (n: BuilderNode) => isContainerType(n.tipo_elemento);

/** ¿Pasa el presupuesto de la notación en elementos o en relaciones? */
export function excedePresupuesto(model: DiagramModel): boolean {
  const b = getNotation(model.meta.notation).budget;
  if (!b) return false;
  const hojas = model.nodes.filter((n) => !esContenedor(n)).length;
  return hojas > b.nodos || model.edges.length > b.relaciones;
}

/** Sin geometría: cada vista se dispone de nuevo con su propio contenido. */
const sinGeometria = ({ x, y, width, height, ...n }: BuilderNode): BuilderNode => n;
const aristaSinGeometria = ({ sourceAnchor, targetAnchor, midpoint, ...e }: BuilderEdge): BuilderEdge => e;

/**
 * La panorámica y los detalles, o `null` si no hace falta (dentro del
 * presupuesto) o no hay por dónde cortar (ningún contenedor que se sostenga
 * solo). `null` deja el diagrama como venía: partir mal es peor que no partir.
 */
export function partirSiExcede(model: DiagramModel): Particion | null {
  if (!excedePresupuesto(model)) return null;

  const porNombre = new Map(model.nodes.filter(esContenedor).map((c) => [c.nombre, c]));
  // El contenedor de PRIMER nivel de cada nodo (los anidados suben hasta él).
  const raiz = (n: BuilderNode): string | undefined => {
    let actual = n.container;
    const vistos = new Set<string>();
    while (actual && !vistos.has(actual)) {
      vistos.add(actual);
      const padre = porNombre.get(actual)?.container;
      if (!padre || !porNombre.has(padre)) return actual;
      actual = padre;
    }
    return actual;
  };
  const porId = new Map(model.nodes.map((n) => [n.id, n]));
  const raizDe = new Map(model.nodes.map((n) => [n.id, esContenedor(n) && !n.container ? n.nombre : raiz(n)]));
  const hojas = model.nodes.filter((n) => !esContenedor(n));

  const detallesPosibles = [...porNombre.values()]
    .filter((c) => !c.container || !porNombre.has(c.container))
    .map((c) => ({ c, dentro: hojas.filter((n) => raizDe.get(n.id) === c.nombre) }))
    .filter((x) => x.dentro.length >= MIN_PARA_DETALLE)
    .sort((a, b) => b.dentro.length - a.dentro.length)
    .slice(0, MAX_DETALLES);
  if (!detallesPosibles.length) return null;

  // --- Panorámica ----------------------------------------------------------
  const cruza = (e: BuilderEdge) => {
    const a = raizDe.get(e.fuente);
    const b = raizDe.get(e.destino);
    return a !== b || a === undefined;
  };
  const aristasPano = model.edges.filter(cruza);
  const conCruce = new Set(aristasPano.flatMap((e) => [e.fuente, e.destino]));
  const hojasPano = hojas.filter((n) => !raizDe.get(n.id) || conCruce.has(n.id));
  // Un contenedor sin nada que cruce igual se muestra: con un representante,
  // porque un contenedor vacío se limpia al publicar y desaparecería.
  for (const c of porNombre.values()) {
    if (c.container && porNombre.has(c.container)) continue;
    if (hojasPano.some((n) => raizDe.get(n.id) === c.nombre)) continue;
    const uno = hojas.find((n) => raizDe.get(n.id) === c.nombre);
    if (uno) hojasPano.push(uno);
  }
  const panoramica = conSubconjunto(model, hojasPano, aristasPano, porNombre);

  // --- Detalles --------------------------------------------------------------
  const detalles = detallesPosibles.map(({ c, dentro }) => {
    const propios = new Set(dentro.map((n) => n.id));
    const aristas = model.edges.filter((e) => propios.has(e.fuente) || propios.has(e.destino));
    const vecinos = aristas
      .flatMap((e) => [e.fuente, e.destino])
      .filter((id) => !propios.has(id))
      .map((id) => porId.get(id))
      .filter((n): n is BuilderNode => Boolean(n) && !esContenedor(n!));
    // El vecino de afuera va sin su contenedor: acá sólo es contexto.
    const sueltos = [...new Map(vecinos.map((n) => [n.id, { ...n, container: undefined }])).values()];
    const validos = new Set([...propios, ...sueltos.map((n) => n.id)]);
    return {
      nombre: c.nombre,
      model: conSubconjunto(
        model,
        [...dentro, ...sueltos],
        aristas.filter((e) => validos.has(e.fuente) && validos.has(e.destino)),
        porNombre
      ),
    };
  });

  const b = getNotation(model.meta.notation).budget!;
  const motivo =
    `${hojas.length} elementos y ${model.edges.length} relaciones superan el presupuesto de la notación ` +
    `(${b.nodos} y ${b.relaciones}): lo partí en una vista panorámica con lo que conecta entre contenedores ` +
    `y ${detalles.length} vista(s) de detalle (${detalles.map((d) => `«${d.nombre}»`).join(", ")}).`;
  return { panoramica, detalles, motivo };
}

/** El modelo con esas hojas, los contenedores que las envuelven y esas relaciones. */
function conSubconjunto(
  model: DiagramModel,
  hojas: BuilderNode[],
  aristas: BuilderEdge[],
  porNombre: Map<string, BuilderNode>
): DiagramModel {
  const contenedores = new Map<string, BuilderNode>();
  for (const n of hojas) {
    let actual = n.container;
    while (actual && porNombre.has(actual) && !contenedores.has(actual)) {
      const c = porNombre.get(actual)!;
      contenedores.set(actual, c);
      actual = c.container;
    }
  }
  return {
    ...model,
    meta: { ...model.meta, layout: undefined },
    nodes: [...contenedores.values(), ...hojas].map(sinGeometria),
    edges: aristas.map(aristaSinGeometria),
  };
}
