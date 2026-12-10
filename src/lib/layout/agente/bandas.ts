/**
 * @fileOverview Mover una franja entera (PURO). #841.
 *
 * Las disposiciones por flujo y en línea de tiempo apilan los grupos como
 * franjas. Si una franja quedó lejos de lo que conecta, ningún movimiento de
 * cajas acorta esas líneas: cada caja tiene que quedarse en su grupo. Una
 * persona agarra la franja y la lleva junto a la otra; esto es ese gesto.
 * El orden sugerido por la IA (`laneOrder`) es una de estas hipótesis; el
 * agente prueba las demás por su cuenta.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";

type Nodo = DiagramModel["nodes"][number];

const ubicado = (n: Nodo) => typeof n.x === "number" && typeof n.y === "number";

/**
 * Los grupos de primer nivel, de arriba abajo, si están apilados como franjas
 * (ninguno comparte altura con otro). Si no, `[]`: no hay franjas que mover.
 */
export function bandas(m: DiagramModel): Nodo[] {
  const gs = m.nodes.filter((n) => isContainerType(n.tipo_elemento) && !n.container && ubicado(n)).sort((a, b) => a.y! - b.y!);
  if (gs.length < 3) return [];
  for (let i = 1; i < gs.length; i++) if (gs[i].y! < gs[i - 1].y! + (gs[i - 1].height ?? 0)) return [];
  return gs;
}

/** Los nodos que viven dentro de un grupo (por nombre, a cualquier profundidad). */
function contenido(m: DiagramModel, g: Nodo): Set<string> {
  const ids = new Set([g.id]);
  const nombres = new Set([g.nombre]);
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const n of m.nodes)
      if (n.container && nombres.has(n.container) && !ids.has(n.id)) {
        ids.add(n.id);
        nombres.add(n.nombre);
        cambio = true;
      }
  }
  return ids;
}

/**
 * Lleva la franja `nombre` a la posición `destino` (0 = arriba) y reapila las
 * demás desde donde empezaba la primera. Los pasillos entre franjas se
 * conservan por posición: el dibujo no se estira ni se aprieta.
 */
export function moverBanda(m: DiagramModel, nombre: string, destino: number): DiagramModel {
  const bs = bandas(m);
  const i = bs.findIndex((b) => b.nombre === nombre);
  if (i < 0 || destino === i || destino < 0 || destino >= bs.length) return m;
  const pasillos = bs.slice(1).map((b, k) => b.y! - (bs[k].y! + (bs[k].height ?? 0)));
  const orden = [...bs];
  orden.splice(destino, 0, ...orden.splice(i, 1));
  const dy = new Map<string, number>();
  let y = bs[0].y!;
  orden.forEach((b, k) => {
    const d = y - b.y!;
    for (const id of contenido(m, b)) dy.set(id, d);
    y += (b.height ?? 0) + (pasillos[k] ?? 0);
  });
  const nodes = m.nodes.map((n) => (dy.has(n.id) && ubicado(n) ? { ...n, y: n.y! + dy.get(n.id)! } : n));
  // Los quiebres viejos de las líneas que tocan algo movido ya no sirven.
  const movidos = new Set([...dy].filter(([, d]) => d !== 0).map(([id]) => id));
  const edges = m.edges.map((e) => {
    if (!movidos.has(e.fuente) && !movidos.has(e.destino)) return e;
    const { midpoints, midpoint, sourceAnchor, targetAnchor, ...resto } = e as typeof e & Record<string, unknown>;
    void midpoints; void midpoint; void sourceAnchor; void targetAnchor;
    if ((resto as Record<string, unknown>).geometriaAuto) delete (resto as Record<string, unknown>).routing;
    return resto as typeof e;
  });
  return { ...m, nodes, edges };
}
