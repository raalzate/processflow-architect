"use client";

/**
 * @fileOverview Estado del Diseñador de Vistas DDD.
 *
 * Gestiona las vistas custom (diagramas), la vista activa y las vistas inyectadas
 * como contexto al agente. Persiste por proyecto en localStorage (`views_<fileId>`).
 */

import { projectStorage } from "@/lib/collaboration/project-storage";
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { useGraphContext } from "@/context/GraphContext";
import { useToast } from "@/hooks/use-toast";
import {
  NO_FILTERS,
  filterOptions,
  hasActiveFilters,
  reconcileFilters,
  toggleHidden,
  type FilterOptions,
  type GraphFilters,
} from "@/lib/graph-filters";
import { isNotationContainer } from "@/lib/notations";
import { processGraphData } from "@/lib/graph-processor";
import {
  BUILTIN_VIEWS,
  MAX_CUSTOM_VIEWS,
  MAX_INJECTED_VIEWS,
  emptyPersistedViews,
  type DesignView,
  type PersistedViews,
  type VinculoVistas,
} from "@/lib/views-types";
import { sanitizeVinculos } from "@/lib/board-file";
import { DEFAULT_NOTATION_ID, INITIAL_NOTATION_ID, type NotationId } from "@/lib/notations";
import { emptyGraphData } from "@/components/graph/designer/serialize";
import type { GraphData } from "@/lib/types";
import type { AppFocus } from "@/lib/mcp/app-state";
import { deleteCustomView, openTabIds, viewAfterClosing, type EmbedView } from "@/lib/view-embeds";
import { DEFAULT_MERMAID_CODE } from "@/lib/mermaid/templates";
import type { ViewKind } from "@/lib/views-types";

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `view_${Math.random().toString(36).slice(2)}`;

const nowIso = () => new Date().toISOString();

function storageKey(fileId: string) {
  return `views_${fileId}`;
}

function loadViews(fileId: string): PersistedViews {
  try {
    const raw = projectStorage.getItem(storageKey(fileId));
    if (raw) return JSON.parse(raw) as PersistedViews;
  } catch {
    /* ignore */
  }
  return emptyPersistedViews();
}

/**
 * Catálogo de vistas persistido de un proyecto (todas las vistas + estado de la
 * tira). Lo lee el export del tablero (`useFileHandlers`) para meter las vistas en
 * el archivo: al exportar, lo del proyecto activo ya está en `localStorage`.
 */
export function readStoredViews(fileId: string): PersistedViews {
  if (!fileId) return emptyPersistedViews();
  return loadViews(fileId);
}

/**
 * Escribe el catálogo de vistas de un proyecto. Lo usa el import del tablero para
 * sembrar las vistas del archivo ANTES de activar el proyecto nuevo, así el
 * `useEffect` de carga (que lee por `fileId`) las levanta como si siempre hubieran
 * estado. Sin esto, importar reconstruía sólo la vista «Modelo» (#428).
 */
export function writeStoredViews(fileId: string, vistas: PersistedViews): void {
  if (!fileId) return;
  try {
    projectStorage.setItem(storageKey(fileId), JSON.stringify(vistas));
  } catch {
    /* sin localStorage no hay dónde sembrarlas; el proyecto abre con el Modelo */
  }
}

/**
 * Vistas custom persistidas de CUALQUIER proyecto. Lo usa el puente MCP para
 * `list_views` / `get_view` sobre un proyecto que no es el activo: abrirlo para
 * leerlo le cambiaría el lienzo al usuario.
 */
export function readStoredCustomViews(fileId: string): DesignView[] {
  if (!fileId) return [];
  return loadViews(fileId).customViews ?? [];
}

export interface ViewsContextType {
  replaceSharedViews: (views: DesignView[]) => void;
  views: DesignView[]; // built-in + custom (en orden)
  customViews: DesignView[];
  activeViewId: string;
  activeView: DesignView | undefined;
  injectedViewIds: string[];
  injectedViews: DesignView[];
  canCreate: boolean;
  canInjectMore: boolean;
  /** Pila de vistas ancestro al entrar a subprocesos (para el breadcrumb). */
  drillStack: string[];
  /**
   * Las vistas con su grafo REAL, para razonar sobre subprocesos (`viewRef`).
   * La built-in «Modelo» no guarda grafo propio —vive en el documento activo—, así
   * que sin esto sus subprocesos serían invisibles para la jerarquía de la tira.
   */
  embedViews: EmbedView[];
  /**
   * Subprocesos abiertos como pestaña virtual: se pintan en la tira junto a las
   * raíces hasta que el usuario las cierre. Ya saneadas (sin vistas borradas ni
   * las que volvieron a ser raíz).
   */
  openViewIds: string[];
  /** Abre el subproceso como pestaña virtual y lo activa. */
  openViewTab: (id: string) => void;
  /** Cierra la pestaña virtual; si era la activa, deja activa otra vista. */
  closeViewTab: (id: string) => void;
  /** Vínculos entre vistas decididos por el humano (spec 027 · US6): viajan con el tablero. */
  vinculos: VinculoVistas[];
  setVinculos: (next: VinculoVistas[]) => void;

  setActiveView: (id: string) => void;
  /** Entra a una vista embebida apilando la actual (drill-down). */
  enterView: (childId: string) => void;
  /**
   * Entra directo a una ruta de vistas `[raíz, …, destino]`: la tira de pestañas
   * lista los subprocesos desde la pestaña raíz, así que se salta a un nivel
   * profundo sin pasar por cada vista intermedia, pero con el breadcrumb completo.
   */
  enterViewPath: (path: string[]) => void;
  /** Salta a la posición `index` del breadcrumb [...drillStack, activa]. */
  goToDrill: (index: number) => void;
  createView: (opts?: { name?: string; description?: string; graph?: GraphData; notation?: NotationId; kind?: ViewKind; mermaidCode?: string; activate?: boolean }) => string | null;
  cloneView: (id: string) => string | null;
  renameView: (id: string, name: string) => void;
  /**
   * Notación principal de la vista y, opcionalmente, las sumadas. `extras`
   * omitido deja las sumadas como están; `[]` las quita.
   */
  setViewNotation: (id: string, notation: NotationId, extras?: NotationId[]) => void;
  deleteView: (id: string) => void;
  updateViewGraph: (id: string, graph: GraphData) => void;
  updateViewMermaid: (id: string, code: string) => void;
  moveCustomView: (draggedId: string, targetId: string) => void;
  toggleInject: (id: string) => void;
  clearInjected: () => void;

  /* --- Filtros del lienzo (por VISTA, en memoria) ------------------------ */
  /** Opciones del menú: salen del grafo DIBUJADO y de la notación de la vista. */
  filterOptions: FilterOptions;
  /** Qué está oculto en la vista activa. */
  filters: GraphFilters;
  /** ¿Hay algo oculto ahora mismo? */
  filtersActive: boolean;
  setContainerVisible: (name: string, visible: boolean) => void;
  setTypeVisible: (type: string, visible: boolean) => void;
  /** Muestra todo en la vista activa. */
  clearFilters: () => void;
  /**
   * Destapa lo necesario para que un elemento sea visible. Lo usa el sidebar: si
   * hacés clic en un nodo que el filtro escondía, el lienzo tiene que mostrarlo
   * en vez de no reaccionar.
   */
  revealNode: (container: string | undefined, type: string | undefined) => void;

  /* --- Ficha abierta (feature 019) ------------------------------------- */
  /**
   * Elemento cuya ficha está abierta, con la vista en la que se abrió. Lo
   * publica `AppContent` al MCP (`get_app_state` → «Ficha abierta») para que un
   * agente externo sepa qué es «esta caja» sin que el humano se lo dicte. Es
   * estado de navegación: no se persiste.
   */
  focus: ElementFocus | null;
  setFocus: (focus: ElementFocus | null) => void;
}

/** La ficha abierta: qué caja, en qué vista, en qué tab. Es la misma forma que publica el MCP. */
export type ElementFocus = AppFocus;

const ViewsContext = createContext<ViewsContextType | undefined>(undefined);

export const useViews = () => {
  const ctx = useContext(ViewsContext);
  if (!ctx) throw new Error("useViews debe usarse dentro de ViewsProvider");
  return ctx;
};

export function ViewsProvider({ children }: { children: React.ReactNode }) {
  const { currentFileId, graphData, handleDesignUpdate, sharedReadOnly, sharedStorageScope } = useGraphContext();
  const { toast } = useToast();

  const [customViews, setCustomViews] = useState<DesignView[]>([]);
  const [activeViewId, setActiveViewId] = useState<string>("design");
  const [injectedViewIds, setInjectedViewIds] = useState<string[]>([]);
  // Navegación en profundidad (subprocesos): ids de las vistas ancestro. No se
  // persiste: es estado de navegación efímero, no del documento.
  const [drillStack, setDrillStack] = useState<string[]>([]);
  const [rawOpenViewIds, setRawOpenViewIds] = useState<string[]>([]);
  const [vinculos, setVinculos] = useState<VinculoVistas[]>([]);
  // Ficha abierta (feature 019). Se limpia al cambiar de proyecto: la caja era
  // del anterior y publicarla sería mentirle al agente.
  const [focus, setFocus] = useState<ElementFocus | null>(null);

  // Carga al cambiar de proyecto.
  useEffect(() => {
    setDrillStack([]);
    setFocus(null);
    if (!currentFileId) {
      setCustomViews([]);
      setActiveViewId("design");
      setInjectedViewIds([]);
      setVinculos([]);
      return;
    }
    const s = loadViews(currentFileId);
    setCustomViews(s.customViews ?? []);
    setActiveViewId(s.activeViewId ?? "design");
    setInjectedViewIds(s.injectedViewIds ?? []);
    setRawOpenViewIds(s.openViewIds ?? []);
    setVinculos(sanitizeVinculos(s.vinculos));
  }, [currentFileId]);

  // Persiste.
  useEffect(() => {
    if (!currentFileId) return;
    try {
      projectStorage.setItem(
        storageKey(sharedStorageScope ?? currentFileId),
        JSON.stringify({
          customViews,
          activeViewId,
          injectedViewIds,
          openViewIds: rawOpenViewIds,
          // Sin vínculos, sin clave: el catálogo de un proyecto viejo no cambia de forma.
          ...(vinculos.length ? { vinculos } : {}),
        } as PersistedViews)
      );
    } catch {
      /* ignore quota */
    }
  }, [currentFileId, sharedStorageScope, customViews, activeViewId, injectedViewIds, rawOpenViewIds, vinculos]);

  // La notación de la vista built-in "Modelo" se deriva del documento activo
  // (graphData.notation), no del "ddd" cableado: así un proyecto BPMN se ve como
  // BPMN en su vista principal, sin necesidad de una vista anexa.
  const views = useMemo(() => {
    const docNotation = (graphData?.notation as NotationId | undefined);
    const docExtras = graphData?.notacionesExtra;
    const builtins = BUILTIN_VIEWS.map((v) =>
      v.id === "design"
        ? { ...v, notation: docNotation ?? v.notation, notacionesExtra: docExtras }
        : v
    );
    return [...builtins, ...customViews];
  }, [customViews, graphData?.notation, graphData?.notacionesExtra]);
  const embedViews = useMemo<EmbedView[]>(
    () =>
      views.map((v) => ({
        id: v.id,
        graph: v.id === "design" ? graphData ?? null : v.graph ?? null,
        builtin: v.builtin,
      })),
    [views, graphData]
  );
  // Saneo contra el estado real: la lista se persiste y el grafo cambia por debajo.
  const openViewIds = useMemo(
    () => openTabIds(embedViews, rawOpenViewIds),
    [embedViews, rawOpenViewIds]
  );

  const openViewTab = useCallback((id: string) => {
    setRawOpenViewIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setDrillStack([]);
    setActiveViewId(id);
  }, []);

  const closeViewTab = useCallback(
    (id: string) => {
      setRawOpenViewIds((prev) => prev.filter((x) => x !== id));
      // Sólo si se cierra la vista que se está mirando: cerrar otra pestaña no
      // debe sacar al usuario de donde está.
      setActiveViewId((actual) => {
        if (actual !== id) return actual;
        setDrillStack([]);
        return viewAfterClosing(embedViews, openViewIds, id) ?? "design";
      });
    },
    [embedViews, openViewIds]
  );

  const activeView = useMemo(
    () => views.find((v) => v.id === activeViewId),
    [views, activeViewId]
  );
  const injectedViews = useMemo(
    () => views.filter((v) => injectedViewIds.includes(v.id)),
    [views, injectedViewIds]
  );

  const canCreate = customViews.length < MAX_CUSTOM_VIEWS;
  const canInjectMore = injectedViewIds.length < MAX_INJECTED_VIEWS;

  // Navegación explícita (pestañas): reinicia el drill-down.
  const setActiveView = useCallback((id: string) => {
    setDrillStack([]);
    setActiveViewId(id);
  }, []);

  const enterView = useCallback(
    (childId: string) => {
      setDrillStack((prev) => [...prev, activeViewId]);
      setActiveViewId(childId);
    },
    [activeViewId]
  );

  const enterViewPath = useCallback((path: string[]) => {
    if (!path.length) return;
    setDrillStack(path.slice(0, -1));
    setActiveViewId(path[path.length - 1]);
  }, []);

  const goToDrill = useCallback(
    (index: number) => {
      const full = [...drillStack, activeViewId];
      const target = full[index];
      if (target === undefined) return;
      setDrillStack(full.slice(0, index));
      setActiveViewId(target);
    },
    [drillStack, activeViewId]
  );

  const createView = useCallback<ViewsContextType["createView"]>(
    (opts) => {
      if (customViews.length >= MAX_CUSTOM_VIEWS) {
        toast({
          variant: "destructive",
          title: "Límite de vistas",
          description: `Máximo ${MAX_CUSTOM_VIEWS} vistas custom.`,
        });
        return null;
      }
      const n = customViews.length + 1;
      const name = opts?.name?.trim() || `Vista ${n}`;
      const kind: ViewKind = opts?.kind ?? "graph";
      // Vista Mermaid: no lleva grafo; lleva código Mermaid libre.
      const isMermaid = kind === "mermaid";
      const view: DesignView = {
        id: uid(),
        name,
        kind,
        notation: opts?.notation ?? INITIAL_NOTATION_ID,
        graph: isMermaid ? undefined : opts?.graph ?? emptyGraphData(name, new Date().toISOString().slice(0, 10)),
        mermaidCode: isMermaid ? opts?.mermaidCode ?? DEFAULT_MERMAID_CODE : undefined,
        description: opts?.description,
        createdAt: nowIso(),
      };
      setCustomViews((prev) => [...prev, view]);
      // activate por defecto; al crear una sub-vista embebida se omite para no
      // desmontar el lienzo actual antes de persistir el viewRef del nodo.
      if (opts?.activate !== false) {
        setDrillStack([]);
        setActiveViewId(view.id);
      }
      return view.id;
    },
    [customViews.length, toast]
  );

  // Clona una vista a una NUEVA vista custom editable. Sirve para vistas custom
  // (incl. las generadas por agregado) y para el built-in "Modelo" (clona el
  // grafo del proyecto activo). Deep-clone del grafo para no compartir referencias.
  const cloneView = useCallback(
    (id: string): string | null => {
      if (customViews.length >= MAX_CUSTOM_VIEWS) {
        toast({
          variant: "destructive",
          title: "Límite de vistas",
          description: `Máximo ${MAX_CUSTOM_VIEWS} vistas custom.`,
        });
        return null;
      }
      const src = [...BUILTIN_VIEWS, ...customViews].find((v) => v.id === id);
      // Vista Mermaid: se clona su código (no tiene grafo).
      if (src?.kind === "mermaid") {
        const existingM = new Set(customViews.map((v) => v.name));
        let mName = `${src.name} (copia)`;
        let k = 2;
        while (existingM.has(mName)) mName = `${src.name} (copia ${k++})`;
        const mView: DesignView = {
          id: uid(),
          name: mName,
          kind: "mermaid",
          notation: src.notation ?? DEFAULT_NOTATION_ID,
          mermaidCode: src.mermaidCode ?? DEFAULT_MERMAID_CODE,
          description: src.description,
          createdAt: nowIso(),
        };
        setCustomViews((prev) => [...prev, mView]);
        setDrillStack([]);
        setActiveViewId(mView.id);
        return mView.id;
      }
      const sourceGraph: GraphData | undefined =
        (src as any)?.graph ?? (id === "design" ? graphData ?? undefined : undefined);
      if (!sourceGraph) {
        toast({
          variant: "destructive",
          title: "No se puede clonar",
          description: "Esta vista no tiene un grafo editable para clonar.",
        });
        return null;
      }
      const baseName = src?.name ?? "Vista";
      const existing = new Set(customViews.map((v) => v.name));
      let name = `${baseName} (copia)`;
      let i = 2;
      while (existing.has(name)) name = `${baseName} (copia ${i++})`;
      let graph: GraphData;
      try {
        graph = JSON.parse(JSON.stringify(sourceGraph));
      } catch {
        graph = sourceGraph;
      }
      const view: DesignView = {
        id: uid(),
        name,
        kind: "graph",
        notation: (src as any)?.notation ?? DEFAULT_NOTATION_ID,
        // El clon conserva la mezcla de notaciones: si no, pierde media paleta.
        ...((src as any)?.notacionesExtra?.length ? { notacionesExtra: (src as any).notacionesExtra } : {}),
        graph,
        description: (src as any)?.description,
        createdAt: nowIso(),
      };
      setCustomViews((prev) => [...prev, view]);
      setDrillStack([]);
      setActiveViewId(view.id);
      return view.id;
    },
    [customViews, graphData, toast]
  );

  const renameView = useCallback((id: string, name: string) => {
    setCustomViews((prev) =>
      prev.map((v) => (v.id === id ? { ...v, name: name.trim() || v.name } : v))
    );
  }, []);

  const setViewNotation = useCallback((id: string, notation: NotationId, extras?: NotationId[]) => {
    setCustomViews((prev) =>
      prev.map((v) => {
        if (v.id !== id) return v;
        if (extras === undefined) return { ...v, notation };
        // Sin sumadas no se guarda el campo: la vista vuelve a ser de una notación.
        const { notacionesExtra: _previas, ...resto } = v;
        void _previas;
        return extras.length ? { ...resto, notation, notacionesExtra: extras } : { ...resto, notation };
      })
    );
  }, []);

  const deleteView = useCallback(
    (id: string) => {
      const deleted = deleteCustomView(graphData, customViews, id);
      if (deleted.views === customViews) return;
      if (currentFileId && deleted.graph && deleted.graph !== graphData)
        handleDesignUpdate(currentFileId, deleted.graph);
      setCustomViews(deleted.views);
      setInjectedViewIds((prev) => prev.filter((x) => x !== id));
      setDrillStack((prev) => prev.filter((x) => x !== id));
      setRawOpenViewIds((prev) => prev.filter((x) => x !== id));
      setActiveViewId((cur) => (cur === id ? "design" : cur));
    },
    [currentFileId, graphData, customViews, handleDesignUpdate]
  );

  const updateViewGraph = useCallback((id: string, graph: GraphData) => {
    setCustomViews((prev) => prev.map((v) => (v.id === id ? { ...v, graph } : v)));
  }, []);

  const updateViewMermaid = useCallback((id: string, code: string) => {
    setCustomViews((prev) => prev.map((v) => (v.id === id ? { ...v, mermaidCode: code } : v)));
  }, []);

  const moveCustomView = useCallback((draggedId: string, targetId: string) => {
    setCustomViews((prev) => {
      const from = prev.findIndex((v) => v.id === draggedId);
      const to = prev.findIndex((v) => v.id === targetId);
      if (from < 0 || to < 0 || from === to) return prev;
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }, []);

  const toggleInject = useCallback(
    (id: string) => {
      setInjectedViewIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        if (prev.length >= MAX_INJECTED_VIEWS) {
          toast({
            variant: "destructive",
            title: "Límite de contexto",
            description: `Máximo ${MAX_INJECTED_VIEWS} vistas inyectadas a la vez.`,
          });
          return prev;
        }
        return [...prev, id];
      });
    },
    [toast]
  );

  const clearInjected = useCallback(() => setInjectedViewIds([]), []);

  /* ---------------------------------------------------------------------- */
  /* Filtros del lienzo                                                     */
  /* ---------------------------------------------------------------------- */
  // Por VISTA: el menú de una vista BPMN no puede ofrecer los tipos del C4 del
  // proyecto, y cambiar de pestaña no debe arrastrar lo que ocultaste en otra.
  // En memoria a propósito: un filtro persistido reabre la app con el lienzo
  // "vacío" y nadie recuerda por qué.
  const [filtersByView, setFiltersByView] = useState<Record<string, GraphFilters>>({});

  /** Grafo que se está dibujando: el del proyecto en «Modelo», el de la vista si no. */
  const activeGraph: GraphData | undefined =
    activeView?.kind === "design" ? graphData ?? undefined : activeView?.graph;

  const optionsForActive = useMemo<FilterOptions>(() => {
    // Las vistas Mermaid son código: no hay nodos que filtrar.
    if (!activeGraph || activeView?.kind === "mermaid") {
      return { containers: [], types: [], containerLabel: "Grupo" };
    }
    let nodes: { agregado?: string; tipo_elemento?: string }[] = [];
    try {
      nodes = processGraphData(activeGraph).nodes;
    } catch {
      nodes = []; // un grafo a medio escribir no rompe el menú
    }
    return filterOptions(nodes, activeView?.notation ?? activeGraph.notation, isNotationContainer);
  }, [activeGraph, activeView?.kind, activeView?.notation]);

  const filters = useMemo(
    () => reconcileFilters(filtersByView[activeViewId] ?? NO_FILTERS, optionsForActive),
    [filtersByView, activeViewId, optionsForActive]
  );

  const setContainerVisible = useCallback(
    (name: string, visible: boolean) =>
      setFiltersByView((prev) => {
        const actual = prev[activeViewId] ?? NO_FILTERS;
        return {
          ...prev,
          [activeViewId]: { ...actual, hiddenContainers: toggleHidden(actual.hiddenContainers, name, visible) },
        };
      }),
    [activeViewId]
  );

  const setTypeVisible = useCallback(
    (type: string, visible: boolean) =>
      setFiltersByView((prev) => {
        const actual = prev[activeViewId] ?? NO_FILTERS;
        return {
          ...prev,
          [activeViewId]: { ...actual, hiddenTypes: toggleHidden(actual.hiddenTypes, type, visible) },
        };
      }),
    [activeViewId]
  );

  const revealNode = useCallback(
    (container: string | undefined, type: string | undefined) =>
      setFiltersByView((prev) => {
        const actual = prev[activeViewId] ?? NO_FILTERS;
        return {
          ...prev,
          [activeViewId]: {
            hiddenContainers: container
              ? toggleHidden(actual.hiddenContainers, container, true)
              : actual.hiddenContainers,
            hiddenTypes: type ? toggleHidden(actual.hiddenTypes, type, true) : actual.hiddenTypes,
          },
        };
      }),
    [activeViewId]
  );

  const clearFilters = useCallback(
    () => setFiltersByView((prev) => ({ ...prev, [activeViewId]: NO_FILTERS })),
    [activeViewId]
  );

  const value: ViewsContextType = {
    replaceSharedViews: setCustomViews,
    views,
    customViews,
    activeViewId,
    activeView,
    injectedViewIds,
    injectedViews,
    canCreate,
    canInjectMore,
    drillStack,
    embedViews,
    openViewIds,
    openViewTab,
    closeViewTab,
    vinculos,
    setVinculos,
    setActiveView,
    enterView,
    enterViewPath,
    goToDrill,
    createView: (...args) => sharedReadOnly ? null : createView(...args),
    cloneView: (...args) => sharedReadOnly ? null : cloneView(...args),
    renameView: (...args) => { if (!sharedReadOnly) renameView(...args); },
    setViewNotation: (...args) => { if (!sharedReadOnly) setViewNotation(...args); },
    deleteView: (...args) => { if (!sharedReadOnly) deleteView(...args); },
    updateViewGraph: (...args) => { if (!sharedReadOnly) updateViewGraph(...args); },
    updateViewMermaid: (...args) => { if (!sharedReadOnly) updateViewMermaid(...args); },
    moveCustomView: (...args) => { if (!sharedReadOnly) moveCustomView(...args); },
    toggleInject,
    clearInjected,
    filterOptions: optionsForActive,
    filters,
    filtersActive: hasActiveFilters(filters),
    setContainerVisible,
    setTypeVisible,
    clearFilters,
    revealNode,
    focus,
    setFocus,
  };

  return <ViewsContext.Provider value={value}>{children}</ViewsContext.Provider>;
}
