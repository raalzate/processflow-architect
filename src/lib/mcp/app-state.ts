/**
 * @fileOverview Estado de la app visible para un agente externo (PURO).
 *
 * Un agente que diseña por MCP trabajaba a ciegas: no sabía si había un proyecto
 * abierto, con qué notación, ni qué vistas existían ya. Consecuencias reales:
 * vistas duplicadas, un BPMN colgado del proyecto equivocado y exportaciones que
 * pisan el trabajo del humano.
 *
 * Este módulo define el retrato del estado (lo arma el renderer, lo cachea el
 * proceso main y lo sirve la herramienta `get_app_state`) y su formato legible.
 * La INGESTA de este estado es el primer paso del skill: antes de subir algo,
 * mirar qué hay.
 */

import type { NotationId } from "../notations";
import type { GraphData, SavedFile } from "../types";
import type { DesignView } from "../views-types";
import type { AiBranchContext } from "./branch-policy";

export interface AppViewInfo {
  id: string;
  name: string;
  kind: DesignView["kind"];
  notation?: NotationId;
  /** true en las vistas del sistema (no cuentan para el límite). */
  builtin?: boolean;
  /** Elementos de la vista (0 en vistas Mermaid, que son código). */
  elements: number;
}

/**
 * Lo que el humano tiene ABIERTO en la ficha de un elemento (feature 019).
 *
 * Sin esto, «pulí esta caja» obliga al humano a dictarle al agente externo el
 * nombre del elemento y de la vista: el agente trabajaba a ciegas sobre lo que
 * el humano estaba mirando. Es el «acá» de la ficha, como `activeView` es el
 * «acá» del lienzo.
 */
export interface AppFocus {
  viewId: string;
  viewName: string;
  elementId: string;
  elementName: string;
  /** Tab visible de la ficha ("elemento" | "spec"), si la ficha lo informa. */
  tab?: string;
}

export interface AppState {
  projectId?: string | null;
  collaboration?: AiBranchContext;
  /** Proyecto ACTIVO en el lienzo (null = la app está en la pantalla de bienvenida). */
  projectName: string | null;
  /** Elemento con la ficha abierta, o null si no hay ninguna. */
  focus?: AppFocus | null;
  /** Notación del proyecto activo. */
  notation?: NotationId;
  counts: { containers: number; nodes: number; edges: number };
  /** Pestañas del proyecto activo (built-in + custom). */
  views: AppViewInfo[];
  /** Cupo de vistas custom del proyecto. */
  viewsLimit: number;
  /** Otros proyectos guardados (nombres), filtrados como los ve el humano en el header. */
  projects: string[];
  /**
   * Selector de organización del header: `undefined` = «Todas», `null` = «Sin
   * organización». Sin esto el agente veía la lista recortada y no sabía por qué (#534).
   */
  appOrg?: string | null;
  /** Organización del proyecto activo (null = sin organización). */
  projectOrg?: string | null;
  /** TODOS los proyectos con su organización, sin el filtro del header. */
  catalog?: { name: string; org: string | null }[];
  /** ISO del momento en que el renderer publicó el estado. */
  updatedAt: string;
  /** El proyecto activo es una copia prestada sin permiso de exportar (#756): su contenido no sale, tampoco como imagen. */
  sealed?: boolean;
}

/**
 * Conteo de un grafo (contenedores · nodos · aristas). Exportado porque el
 * inventario de vistas del agente (`src/lib/ai/agent-retrieval.ts`) necesita el
 * MISMO número que ve el humano en `get_app_state`: dos cuentas distintas del
 * mismo grafo es una discusión que nadie gana.
 */
export function countGraph(graph: GraphData | null | undefined): AppState["counts"] {
  if (!graph) return { containers: 0, nodes: 0, edges: 0 };
  const containers = graph.agregados?.length ?? 0;
  const nodes =
    (graph.big_picture?.nodos?.length ?? 0) +
    (graph.agregados ?? []).reduce((acc, a) => acc + (a.nodos?.length ?? 0), 0);
  const edges =
    (graph.big_picture?.aristas?.length ?? 0) +
    (graph.politicas_inter_agregados?.length ?? 0) +
    (graph.agregados ?? []).reduce((acc, a) => acc + (a.aristas?.length ?? 0), 0);
  return { containers, nodes, edges };
}

/** Arma el retrato desde lo que el renderer ya tiene en memoria. */
export function describeAppState(input: {
  projectId?: string | null;
  collaboration?: AiBranchContext;
  graph: GraphData | null;
  views: DesignView[];
  savedFiles?: Pick<SavedFile, "name" | "orgId">[];
  viewsLimit: number;
  now: string;
  /**
   * Organización que ve el agente. `undefined` = todas (comportamiento de antes);
   * `null` = sólo los proyectos sin organización. El recorte se hace ACÁ, donde se
   * arma el retrato: filtrar al formatear dejaría la fuga a un `console.log` de
   * distancia.
   */
  org?: string | null;
  /** Ficha abierta (feature 019). Ausente o null = ninguna. */
  focus?: AppFocus | null;
  /** Organización del proyecto activo (`SavedFile.orgId`). */
  projectOrg?: string | null;
  /**
   * El proyecto activo es una copia prestada sin permiso de exportar (#756): el
   * retrato no lleva su contenido. Los demás sellados ya vienen fuera de `savedFiles`.
   */
  sealed?: boolean;
}): AppState {
  const { savedFiles = [], viewsLimit, now, org, projectOrg } = input;
  const graph = input.sealed ? null : input.graph,
    views = input.sealed ? [] : input.views,
    focus = input.sealed ? null : input.focus;
  const visibles =
    org === undefined ? savedFiles : savedFiles.filter((f) => (f.orgId ?? null) === org);
  return {
    ...(input.sealed ? { sealed: true } : {}),
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    ...(input.collaboration ? { collaboration: input.collaboration } : {}),
    projectName: graph?.nombre_proyecto ?? null,
    focus: focus ?? null,
    notation: graph?.notation as NotationId | undefined,
    counts: countGraph(graph),
    views: views.map((v) => ({
      id: v.id,
      name: v.name,
      kind: v.kind,
      notation: v.notation,
      builtin: v.builtin,
      elements: v.graph ? countGraph(v.graph).nodes : 0,
    })),
    viewsLimit,
    projects: visibles.map((f) => f.name),
    appOrg: org,
    projectOrg: graph ? projectOrg ?? null : null,
    catalog: savedFiles.map((f) => ({ name: f.name, org: f.orgId ?? null })),
    updatedAt: now,
  };
}

/** Dónde queda algo, dicho como lo lee un humano. */
export const ubicacion = (org: string | null | undefined): string =>
  org ? `la organización "${org}"` : "sin organización";

/**
 * Aviso cuando lo que hizo el agente no está en lo que el humano mira. `orgApp`
 * es el selector del header: `undefined` = «Todas» (lo ve igual), `null` = «Sin
 * organización» (#534).
 */
export function avisoOrganizacion(org: string | null, orgApp: string | null | undefined): string {
  if (orgApp === undefined || (orgApp ?? null) === (org ?? null)) return "";
  return `⚠️ En la app el humano está viendo ${ubicacion(orgApp)}: no lo va a ver hasta cambiar el selector a ${ubicacion(org)}.`;
}

const sinJson = (n: string) => n.replace(/\.json$/i, "");

/** Nombres contra los que resolver `project`: todos, no sólo los del filtro (#534). */
export const nombresDeProyectos = (state: AppState | null | undefined): string[] =>
  state?.catalog?.map((p) => p.name) ?? state?.projects ?? [];

/**
 * Formato para la respuesta MCP. Además del retrato dice qué se PUEDE hacer con
 * ese estado: es la diferencia entre informar y evitar el error (exportar una
 * vista sin proyecto activo, duplicar una pestaña que ya existe).
 */
export function formatAppState(state: AppState | null, extra: { mcpOrg?: string | null } = {}): string {
  if (!state) {
    return [
      "La app no ha publicado su estado (no está abierta, o este servidor MCP corre en modo repo/stdio).",
      "Implicaciones: `export_as_view` no está disponible y `export_to_app` sólo escribirá un .json que el usuario importa a mano.",
      "Pide al usuario abrir Processflow Architect con el servidor MCP activo (Ajustes → Servidor MCP) si quiere ver el diagrama en el lienzo.",
    ].join("\n");
  }

  const custom = state.views.filter((v) => !v.builtin);
  const lines: string[] = [];
  if (state.collaboration) {
    const c = state.collaboration;
    lines.push(`Rama activa: "${c.branchName ?? c.branchId}". Dispositivo: ${c.owner ? "anfitrión" : c.role === "viewer" ? "lectura" : "huésped editor"}.`);
    lines.push(c.branchId === "main" && !c.owner ? "La IA de este dispositivo no puede modificar Principal. Selecciona una rama de trabajo autorizada." : c.canEdit && !c.preview ? "La IA puede editar esta rama usando las herramientas MCP." : "Rama de solo lectura o versión histórica: no publicar modificaciones.");
  }

  // Dos organizaciones que antes no se veían (#534): la que mira el humano y la que
  // usa el MCP para crear. Si difieren, lo creado no aparece en la pantalla del humano.
  const enApp =
    state.appOrg === undefined
      ? "en la app el selector está en «Todas»"
      : `en la app el selector está en ${ubicacion(state.appOrg)}`;
  const enMcp = extra.mcpOrg === undefined ? "" : ` · el MCP tiene fijada ${ubicacion(extra.mcpOrg)}`;
  lines.push(`Organización: ${enApp}${enMcp}.`);
  if (extra.mcpOrg !== undefined) {
    const aviso = avisoOrganizacion(extra.mcpOrg ?? null, state.appOrg);
    if (aviso) lines.push(`${aviso} (lo que exportes va a ${ubicacion(extra.mcpOrg)}).`);
  }

  if (!state.projectName) {
    lines.push(
      "Proyecto activo: NINGUNO (la app está en la pantalla de bienvenida).",
      "Implicación: `export_to_app` creará el proyecto; `export_as_view` no tiene dónde colgar la pestaña."
    );
  } else {
    lines.push(
      `Proyecto activo: "${state.projectName}"${
        state.projectOrg === undefined ? "" : ` en ${ubicacion(state.projectOrg)}`
      } (notación ${state.notation ?? "ddd"}).`,
      `Contenido: ${state.counts.containers} contenedor(es) · ${state.counts.nodes} elemento(s) · ${state.counts.edges} relación(es).`,
      // Decía «REEMPLAZA»; desde el modo `update` (default) fusiona (#533).
      "`export_to_app` ACTUALIZA el proyecto activo: fusiona el diseño y conserva la posición y las notas de lo que ya estaba. Con `mode: \"new\"` crea otro proyecto. Para sumar una pestaña con otra notación, `export_as_view`."
    );
  }

  lines.push(
    custom.length
      ? `Vistas existentes (${custom.length}/${state.viewsLimit}): ${custom
          .map((v) => `"${v.name}" [${v.kind}${v.notation ? `/${v.notation}` : ""}, ${v.elements} elementos]`)
          .join(", ")}. No repitas un nombre: revisa si tu vista ya existe y actualízala en vez de duplicarla.`
      : `Sin vistas custom (cupo ${state.viewsLimit}).`
  );

  if (state.catalog?.length) {
    // Agrupados por organización y SIN el filtro del header: filtrar en silencio
    // hizo creer a un agente que sus proyectos nuevos no existían (#534).
    const grupos = new Map<string | null, string[]>();
    for (const p of state.catalog) grupos.set(p.org, [...(grupos.get(p.org) ?? []), sinJson(p.name)]);
    const partes = [...grupos.entries()]
      .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
      .map(([org, nombres]) => `${org ? `"${org}"` : "sin organización"}: ${nombres.join(", ")}`);
    lines.push(`Proyectos guardados por organización — ${partes.join(" · ")}. Detalle con list_projects.`);
  } else if (state.projects.length > 1) {
    lines.push(`Otros proyectos guardados: ${state.projects.join(", ")}.`);
  }

  // El foco va aunque no haya ficha abierta: «ninguna» también es información.
  // Es lo que evita que el agente pregunte «¿cuál caja?» cuando el humano la
  // tiene delante.
  if (state.focus) {
    lines.push(
      `Ficha abierta: el humano está mirando "${state.focus.elementName}" en la vista "${state.focus.viewName}"${
        state.focus.tab ? ` (tab ${state.focus.tab})` : ""
      }. Es «esta caja» cuando te pida pulirla: \`get_focused_element\` la trae entera y \`set_view_element_spec\` escribe su spec donde la ve.`
    );
  } else if (state.projectName) {
    lines.push("Ficha abierta: ninguna (si el humano habla de «esta caja», pedile que la abra o que la nombre).");
  }

  lines.push(`Estado publicado: ${state.updatedAt}.`);
  return lines.join("\n");
}
