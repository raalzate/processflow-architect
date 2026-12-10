"use client";

import { leerRutaBase } from "@/lib/source-base";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import AppHeader from "@/components/layout/AppHeader";
import { OrgProjectsOverview } from "@/components/layout/OrgProjectsOverview";
import { ORG_TODAS, orgOf } from "@/lib/project-orgs";
import NodeModal from "@/components/modals/NodeModal";
import { Toaster } from "@/components/ui/toaster";
import { SidebarInset } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { FileJson, FileUp, Loader2, Plug } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { isJsonFile } from "@/lib/import-diagram";
import { parseBoardFile } from "@/lib/board-file";
import { readMcpPrefs } from "@/lib/mcp-settings";
import { describeAppState } from "@/lib/mcp/app-state";
import { resolveAppRead, sealAppReadContext, SEALED_PROJECT_ERROR, type AppReadContext } from "@/lib/mcp/app-read";
import { BorrowedLockOverlay } from "@/components/collaboration/BorrowedLockOverlay";
import { mergeProjectMeta, describeMetaAgregada } from "@/lib/mcp/project-meta";
import { buscarProyectoGuardado, claveProyecto, mergeProjectGraph, nombreVisible, resolveViewRef } from "@/lib/mcp/project-update";
import { fundir, reconciliarIds } from "@/lib/mcp/view-edit";
import {
  planAppAction,
  planCrearSubvista,
  planViewEdit,
  resolverSubvista,
  describeAccion,
  esAccionDeProyecto,
  esEdicionDeVista,
  puedeSenalar,
  type AppActionResult,
  type ExportProjectRequest,
} from "@/lib/mcp/app-actions";
import {
  mensajeEliminado,
  mensajeEntrega,
  mensajeMovido,
  planProjectAction,
  type ProjectActionRequest,
} from "@/lib/mcp/proyectos";
import { applyViewEdit } from "@/lib/mcp/view-edit";
import { planPointAt, presenciaDeEdicion, type AgentTarget } from "@/lib/mcp/agent-presence";
import { ordenarTrasEdicion, recorridoDeVistaNueva } from "@/lib/layout/agente/ordenar";
import { aplicarGestos, centroDe, estadoEn, gestosEntre, planDeGestos, type PlanDeGestos, type Punto } from "@/lib/layout/agente/gestos";
import { artifactBodyMarkdown } from "@/lib/artifacts/to-markdown";
import { readStoredArtifacts } from "@/context/AgentContext";
import { readStoredCustomViews } from "@/context/ViewsContext";
import { BUILTIN_VIEWS } from "@/lib/views-types";
import { MAX_CUSTOM_VIEWS } from "@/lib/views-types";
import { cn } from "@/lib/utils";
import { useGraphContext } from "@/context/GraphContext";
import type { GraphData } from "@/lib/types";
import { DEFAULT_NOTATION_ID, type NotationId } from "@/lib/notations";
import { notacionesDeVista } from "@/lib/multi-notation";
import { useViews } from "@/context/ViewsContext";
import { ComponentDesigner } from "@/components/graph/designer/ComponentDesigner";
import { ViewsTabBar } from "@/components/views/ViewsTabBar";
import { ViewsArchiveProvider } from "@/components/views/ViewsArchive";
import { assertAiHistoryAction } from "@/lib/mcp/collaboration-actions";
import { canEditBranch, scopeOptions } from "@/lib/collaboration/history";
import { CustomViewRenderer } from "@/components/views/CustomViewRenderer";
import { MermaidViewRenderer } from "@/components/mermaid/MermaidViewRenderer";
import { webgpuAvailable } from "@/lib/ai/litert-engine";
import {
  mensajeIaLocal,
  publicarEstadoIaLocal,
  razonarEstadoLocal,
} from "@/lib/ai/local-capability";
import { publicarEstadoCli } from "@/lib/agent-cli/capability";
import { harnessOf, loadAiSettings } from "@/lib/ai/remote-settings";
import { CommandPalette } from "@/components/CommandPalette";
import { capacidadesHost, hostBridge } from "@/lib/host-bridge";
import { useCollaboration } from "@/context/CollaborationContext";
import { aiBranchPolicy } from "@/lib/mcp/branch-policy";

// --- 1. Wrapper para el Header ---
// Este componente solo se volverá a renderizar si las props
// de archivos cambian. Los cambios de búsqueda (manejados internamente
// en AppHeader) no afectarán al resto de la app.
const MemoizedAppHeader = React.memo(() => {
  const {
    savedFiles,
    currentFileId,
    handleFileSelect,
    handleCreateProject,
    handleCreateProjectFromContent,
    handleFileDelete,
    handleRenameProject,
    handleDownloadJson,
    handleSearchSelect,
    orgFilter,
    setOrgFilter,
    setFileOrg,
    clearOrgFromProjects,
  } = useGraphContext();

  return (
    <AppHeader
      savedFiles={savedFiles}
      currentFileId={currentFileId}
      orgFilter={orgFilter}
      onOrgFilterChange={setOrgFilter}
      onFileOrgChange={setFileOrg}
      onOrgCleared={clearOrgFromProjects}
      onFileSelect={handleFileSelect}
      onCreateProject={handleCreateProject}
      onImportJson={(name, content, vistas, compartido) => handleCreateProjectFromContent(name, content, vistas, undefined, compartido)}
      onFileDelete={handleFileDelete}
      onRenameProject={handleRenameProject}
      onDownloadJson={handleDownloadJson}
      onSearchSelect={handleSearchSelect}
    />
  );
});

// --- Puente MCP ---
// 1) Recibe diagramas exportados por Claude Code vía el servidor MCP embebido:
//    export_to_app → proyecto nuevo; export_as_view → vista (pestaña) del
//    proyecto ACTIVO con su propia notación.
// 2) Re-arranca el servidor al abrir la app si el usuario lo dejó activado.
// 3) Publica el estado del lienzo (proyecto activo, notación, vistas) para que
//    `get_app_state` lo sirva al agente: sin esa ingesta previa, el agente
//    exporta a ciegas y duplica o pisa el trabajo del humano.
const NO_SEALED: readonly string[] = [];
/** Pausa entre dos decisiones del agente: lo justo para leer qué decidió (#833). */
const PAUSA_ETAPA_MS = 600;
/** Un cuadro del trabajo del agente: ~25 por segundo, como late el cursor de una persona. */
const CUADRO_MS = 40;
/** Una edición suelta (crear, renombrar) no se demora: la mano va y lo hace. */
const PRESUPUESTO_EDICION_MS = 1500;
/** Pedidos que esperan a la mano; con más, se adelanta para no quedar atrás del agente. */
const MAX_EN_COLA = 6;
/** Entre llegar a la caja y tomarla: lo que tarda una mano en cerrar los dedos. */
const PAUSA_EDICION_MS = 150;
const McpImportBridge = () => {
  const collaboration = useCollaboration();
  const {
    handleCreateProjectFromContent,
    handleDesignUpdate,
    handleFileSelect,
    currentFileId,
    graphData,
    savedFiles,
    allNodes,
    orgFilter,
    handleRenameProject,
    handleFileDelete,
    setFileOrg,
    sharedReadOnly,
  } = useGraphContext();
  const { createView, views, activeView, updateViewGraph, setViewNotation, setActiveView, deleteView, renameView, focus } =
    useViews();
  const { toast } = useToast();
  const status = collaboration?.status;
  const liveCollaboration = React.useRef(collaboration);
  liveCollaboration.current = collaboration;
  // El agente ordena y señala (#815): cajas que el agente creó hace poco (para
  // acercarlas a su vecina cuando la conecta) y el recorrido del cursor en curso.
  const creadasPorAgente = React.useRef(new Set<string>());
  const recorridoCursor = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  /**
   * El agente de disposición trabajando a la vista (#833): cada decisión se
   * aplica al lienzo con una pausa. Se recuerda el resultado final para que una
   * edición que llegue a mitad de camino no parta de un estado intermedio.
   */
  const animacion = React.useRef<{
    parar: () => void;
    destinoId: string;
    final: GraphData;
    guardar: (destinoId: string, graph: GraphData) => void;
  } | null>(null);
  /** Dónde dejó la mano el agente: el gesto siguiente sale de ahí, no de la nada. */
  const ultimoCursor = React.useRef<Punto | null>(null);
  /**
   * Lo que el agente pidió mientras la mano trabajaba: se hace después, en
   * orden, como haría una persona. La app ya respondió cada pedido (el main
   * reintenta a los 2,5 s y un «crear» repetido duplicaría la caja).
   */
  const cola = React.useRef<Parameters<typeof reproducir>[0][]>([]);
  /** Corta la animación en curso y lo encolado, dejando el resultado final; devuelve qué quedó. */
  const cortarAnimacion = React.useCallback(() => {
    const a = animacion.current;
    if (!a) return null;
    const ultimo = cola.current.at(-1);
    animacion.current = null;
    cola.current = [];
    a.parar();
    const final = ultimo?.final ?? a.final;
    a.guardar(a.destinoId, final);
    return { destinoId: a.destinoId, final };
  }, []);
  /** El grafo como quedará cuando la mano termine lo pendiente (sin cortarla). */
  const finalPendiente = () => {
    const a = animacion.current;
    return a ? { destinoId: a.destinoId, final: cola.current.at(-1)?.final ?? a.final } : null;
  };
  /**
   * El agente trabaja como una persona (gestos.ts): por cada paso va con el
   * cursor a la caja, la toma, la arrastra y la suelta; la caja real viaja con
   * él cuadro a cuadro por el canal de presencia. Sólo se guarda al soltar.
   */
  const reproducir = React.useCallback(
    (o: {
      agente: string;
      destinoId: string;
      base: GraphData;
      pasos: { graph: GraphData; parada?: AgentTarget }[];
      final: GraphData;
      cierre?: AgentTarget;
      presupuesto?: number;
      /** Respiro entre pasos: para leer una decisión del agente; una edición suelta no lo necesita. */
      pausa?: number;
      guardar: (destinoId: string, graph: GraphData) => void;
      alTerminar?: () => void;
    }): void => {
      if (animacion.current) {
        cola.current.push(o);
        return;
      }
      let avisado = false;
      const avisar = () => {
        if (avisado) return;
        avisado = true;
        o.alTerminar?.();
      };
      const anunciar = (t: AgentTarget | null) => liveCollaboration.current?.announceAgent(o.agente, o.destinoId, t);
      let i = 0;
      let anterior = o.base;
      let paso = o.pasos[0];
      let plan: PlanDeGestos | null = null;
      let t0 = 0;
      let listos = 0;
      let esperaHasta = 0;
      const tick = () => {
        const ahora = performance.now();
        if (ahora < esperaHasta) return;
        if (!plan) {
          if (i >= o.pasos.length) {
            clearInterval(reloj);
            animacion.current = null;
            o.guardar(o.destinoId, o.final);
            const fin = o.cierre ?? o.pasos.at(-1)?.parada;
            if (fin) anunciar({ ...fin, moving: [] });
            avisar();
            const siguiente = cola.current.shift();
            if (siguiente) reproducir(siguiente);
            return;
          }
          paso = o.pasos[i];
          const gestos = gestosEntre(anterior, paso.graph, ultimoCursor.current ?? undefined);
          const p = paso.parada;
          // La mano va a la caja donde está AHORA (para tomarla o editarla); si
          // todavía no existe, a donde aparecerá. Ir primero al destino y volver
          // a buscarla era un zigzag que ninguna persona hace.
          const dondeEsta = p?.anchorId ? centroDe(paso.graph, p.anchorId) ?? centroDe(anterior, p.anchorId) : undefined;
          const meta = dondeEsta ?? p?.pointer ?? (p?.anchorId ? centroDe(o.final, p.anchorId) : undefined);
          const desde = ultimoCursor.current ?? (gestos[0] ? { x: gestos[0].desde.x, y: gestos[0].desde.y } : meta) ?? { x: 0, y: 0 };
          plan = planDeGestos(gestos, desde, gestos.length ? undefined : meta, o.presupuesto);
          t0 = ahora;
          listos = 0;
        }
        const ms = ahora - t0;
        const e = estadoEn(plan, ms);
        if (e.listos > listos) {
          listos = e.listos;
          o.guardar(o.destinoId, aplicarGestos(anterior, plan.lotes.slice(0, listos).flat()));
        }
        ultimoCursor.current = e.pointer;
        anunciar({
          pointer: e.pointer,
          selectedIds: e.selectedIds,
          moving: e.moving,
          note: e.selectedIds.length ? e.nota : paso?.parada?.note ?? e.nota,
        });
        if (ms >= plan.duracion) {
          if (paso.graph !== anterior) o.guardar(o.destinoId, paso.graph);
          anterior = paso.graph;
          i++;
          plan = null;
          esperaHasta = ahora + (i < o.pasos.length ? o.pausa ?? PAUSA_ETAPA_MS : 0);
        }
      };
      const reloj = setInterval(tick, CUADRO_MS);
      animacion.current = {
        destinoId: o.destinoId,
        final: o.final,
        guardar: o.guardar,
        parar: () => {
          clearInterval(reloj);
          avisar();
        },
      };
      tick();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se llama a sí misma para seguir con la cola
    []
  );
  /** El cursor del agente pasa por cada parada; un recorrido nuevo corta el anterior. */
  const anunciarRecorrido = React.useCallback((agente: string, vistaId: string, paradas: AgentTarget[]) => {
    recorridoCursor.current.forEach(clearTimeout);
    recorridoCursor.current = paradas.map((p, i) =>
      setTimeout(() => liveCollaboration.current?.announceAgent(agente, vistaId, p), i * 900)
    );
  }, []);
  const branchName = collaboration?.workspace?.history.branches.find(b => b.id === collaboration.branchId)?.name;
  const aiContext = React.useMemo(() => status ? { branchId: collaboration?.branchId ?? "shared", branchName, owner: status.owner, role: status.role, canEdit: !sharedReadOnly && !collaboration?.readOnly, saved: status.saved, initialized: status.initialized, preview: !!collaboration?.previewCommitId } : undefined, [status?.owner, status?.role, status?.saved, status?.initialized, collaboration?.branchId, branchName, collaboration?.readOnly, collaboration?.previewCommitId, sharedReadOnly]);
  // #756: las copias prestadas sin permiso de exportar no salen por el MCP.
  const sealedIds = collaboration?.sealedFileIds ?? NO_SEALED;
  const activeSealed = !!currentFileId && sealedIds.includes(currentFileId);
  const assertAiEdit = (expected?: { projectId?: string | null; branchId?: string }) => {
    if (expected && ((expected.projectId !== undefined && expected.projectId !== currentFileId) || (expected.branchId !== undefined && expected.branchId !== collaboration?.branchId))) throw new Error("La ventana cambió de proyecto o rama. Consulta get_app_state y vuelve a intentar.");
    const policy = aiBranchPolicy(aiContext); if (!policy.allowed) throw new Error(policy.error);
  };

  useEffect(() => {
    const electron = hostBridge();
    if (!electron?.mcpPublishAppState) return;
    electron.mcpPublishAppState(
      describeAppState({
        graph: graphData,
        projectId: currentFileId,
        collaboration: aiContext,
        views,
        savedFiles: savedFiles.filter((f) => !sealedIds.includes(f.id)),
        sealed: activeSealed,
        viewsLimit: MAX_CUSTOM_VIEWS,
        now: new Date().toISOString(),
        // El agente ve lo mismo que el humano tiene filtrado: si el header está en
        // una organización, `get_app_state` no debe ofrecerle proyectos de otra.
        org: orgFilter === ORG_TODAS ? undefined : orgFilter,
        // La ficha abierta (feature 019): «esta caja» para el agente externo.
        focus,
        // En qué organización está lo que el humano tiene abierto (#534).
        projectOrg: savedFiles.find((f) => f.id === currentFileId)?.orgId ?? null,
      })
    );
  }, [graphData, views, savedFiles, orgFilter, focus, currentFileId, aiContext, sealedIds, activeSealed]);

  // Lectura bajo demanda (`list_artifacts`, `get_artifact`, `list_views`,
  // `get_view`): el main pregunta y este efecto contesta. El proyecto activo sale
  // de los contextos; los demás, de localStorage — leerlos NO cambia el lienzo.
  useEffect(() => {
    const electron = hostBridge();
    if (!electron?.onMcpAppRead) return;

    const proyectos = savedFiles.map((f) => ({
      id: f.id,
      name: f.name,
      // Para `list_projects` (#534).
      org: f.orgId ?? null,
      notation: f.content?.notation,
      fecha: f.content?.fecha_analisis,
    }));
    const activo =
      currentFileId && graphData
        ? { id: currentFileId, name: graphData.nombre_proyecto ?? "sin nombre" }
        : null;

    const ctx: AppReadContext = {
      active: activo,
      projects: proyectos,
      focus,
      // Ruta base de las fuentes (#670): local a esta máquina, por proyecto.
      sourceBaseOf: (projectId) => {
        try {
          return leerRutaBase(window.localStorage, projectId);
        } catch {
          return undefined;
        }
      },
      viewsOf: (projectId) => {
        // El proyecto activo ya tiene sus vistas resueltas en el contexto (con el
        // grafo vivo del lienzo, que puede diferir de lo persistido).
        if (projectId === currentFileId) {
          return views.map((v) => ({
            id: v.id,
            name: v.name,
            kind: v.kind,
            notation: v.notation,
            builtin: v.builtin,
            description: v.description,
            graph: v.kind === "design" ? graphData ?? undefined : v.graph,
            mermaidCode: v.mermaidCode,
          }));
        }
        const archivo = savedFiles.find((f) => f.id === projectId);
        const builtin = BUILTIN_VIEWS.map((v) => ({
          name: v.name,
          kind: v.kind,
          notation: archivo?.content?.notation ?? v.notation,
          builtin: true,
          graph: archivo?.content,
        }));
        const custom = readStoredCustomViews(projectId).map((v) => ({
          id: v.id,
          name: v.name,
          kind: v.kind,
          notation: v.notation,
          description: v.description,
          graph: v.graph,
          mermaidCode: v.mermaidCode,
        }));
        return [...builtin, ...custom];
      },
      artifactsOf: (projectId) =>
        readStoredArtifacts(projectId).map((a) => ({
          title: a.title,
          kind: a.kind,
          render: a.render,
          revision: a.revision,
          createdAt: a.createdAt,
          lineageId: a.lineageId,
          // `allNodes` sólo aplica al proyecto abierto: en otro proyecto las citas
          // de nodos no se resuelven y el cuerpo llega sin ellas (mejor que nada).
          markdown: artifactBodyMarkdown(a, projectId === currentFileId ? allNodes : []),
        })),
    };

    const off = electron.onMcpAppRead(({ id, request }) => {
      try {
        electron.mcpAppReadReply?.(id, resolveAppRead(request, sealAppReadContext(ctx, sealedIds)));
      } catch (e: any) {
        electron.mcpAppReadReply?.(id, {
          ok: false,
          error: `La app no pudo leer eso: ${String(e?.message ?? e)}`,
        });
      }
    });
    return off;
  }, [currentFileId, graphData, savedFiles, views, allNodes, focus, sealedIds]);

  // Acciones del agente sobre las pestañas del proyecto (borrar, renombrar). La
  // regla —qué vista toca y cuándo NO se hace nada— es pura y vive en
  // `app-actions.ts`; acá sólo se aplica y se contesta si ocurrió.
  useEffect(() => {
    const electron = hostBridge();
    if (!electron?.onMcpAppAction) return;

    // Lo que mira el humano en el header: `undefined` = «Todas».
    const orgApp = orgFilter === ORG_TODAS ? undefined : orgFilter;

    // Acciones sobre PROYECTOS (#534): no necesitan uno abierto, y la entrega
    // contesta con dónde quedó (antes era fire-and-forget).
    const atenderProyecto = async (id: number, request: ProjectActionRequest | ExportProjectRequest) => {
      const responder = (r: AppActionResult) => electron.mcpAppActionReply?.(id, r);
      if (request.kind === "export-project") {
        const { name, graph, mode, target, org } = request;
        if (mode === "update" && target) {
          const destino =
            buscarProyectoGuardado(savedFiles, target) ??
            (graphData && currentFileId && claveProyecto(graphData.nombre_proyecto) === claveProyecto(target)
              ? savedFiles.find((f) => f.id === currentFileId)
              : undefined);
          if (!destino) {
            // Crear una copia acá fue lo que dejaba proyectos duplicados: se avisa.
            return responder({
              ok: false,
              error: `No encontré el proyecto "${target}" en la app (¿se renombró o se borró?). No se creó ninguna copia: exportá con mode="new" si querés uno aparte.`,
            });
          }
          if (destino.id !== currentFileId) {
            const bound = await electron.collaborationCommand?.({ type: "open", fileId: destino.id, initial: { name: destino.name, content: destino.content, customViews: [], references: [], agent: { versions: [], artifacts: [], lineages: [] }, analysis: {} } });
            if (bound?.status) throw new Error("Abre ese proyecto compartido y selecciona su rama antes de editarlo con IA.");
          }
          const base = destino.id === currentFileId ? graphData ?? destino.content : destino.content;
          const { graph: fusion, resumen } = mergeProjectGraph(base, graph);
          handleDesignUpdate(destino.id, fusion);
          if (destino.id !== currentFileId) handleFileSelect(destino.id);
          return responder({
            ok: true,
            message: mensajeEntrega({
              accion: "actualizado",
              proyecto: destino.name,
              org: destino.orgId ?? null,
              orgApp,
              detalle: `${resumen.agregados} nuevos · ${resumen.conservados} conservados · ${resumen.quitados} que ya no están en el diseño. Es el proyecto activo.`,
            }),
          });
        }
        const nuevo = handleCreateProjectFromContent(name, graph, undefined, org);
        if (!nuevo) return responder({ ok: false, error: `La app no pudo crear el proyecto "${name}".` });
        return responder({
          ok: true,
          message: mensajeEntrega({ accion: "creado", proyecto: name, org, orgApp, detalle: "Es el proyecto activo." }),
        });
      }

      const orgs = ((await electron.mcpOrgsStatus?.())?.orgs ?? []).map((o) => o.slug);
      const plan = planProjectAction(request, savedFiles, orgs);
      if (!plan.ok) return responder({ ok: false, error: plan.error });
      if (plan.id !== currentFileId) {
        const target = savedFiles.find(f => f.id === plan.id)!;
        const bound = await electron.collaborationCommand?.({ type: "open", fileId: target.id, initial: { name: target.name, content: target.content, customViews: [], references: [], agent: { versions: [], artifacts: [], lineages: [] }, analysis: {} } });
        if (bound?.status) throw new Error("Abre ese proyecto compartido y selecciona su rama antes de modificarlo con IA.");
      }
      const visible = nombreVisible(plan.name);
      if (request.kind === "move-project") {
        setFileOrg(plan.id, plan.org ?? null);
        return responder({ ok: true, message: mensajeMovido(plan.name, plan.org ?? null, orgApp) });
      }
      if (request.kind === "rename-project") {
        if (!handleRenameProject(plan.id, plan.newName!)) {
          return responder({ ok: false, error: `La app no aceptó el nombre "${plan.newName}".` });
        }
        return responder({ ok: true, message: `Proyecto "${visible}" renombrado a "${plan.newName}".` });
      }
      const org = savedFiles.find((f) => f.id === plan.id)?.orgId ?? null;
      handleFileDelete(plan.id);
      return responder({ ok: true, message: mensajeEliminado(plan.name, org) });
    };

    const off = electron.onMcpAppAction(({ id, request, expectedContext, agent }) => {
      const agente = agent?.trim() || "Agente";
      try {
        if (request.kind === "collaboration") {
          const collaboration = liveCollaboration.current;
          const reply = (result: AppActionResult) => electron.mcpAppActionReply?.(id, result);
          void (async () => {
            if (!collaboration?.workspace || !collaboration.status || !currentFileId) throw new Error("Abre un proyecto vinculado para gestionar ramas y versiones.");
            if (expectedContext && (expectedContext.projectId !== currentFileId || expectedContext.branchId !== collaboration.branchId)) throw new Error("La ventana cambió de proyecto o rama. Consulta el estado y reintenta.");
            const w = collaboration.workspace, history = w.history;
            // #756: el contenido de una versión (o de una mezcla) de una copia prestada no sale por el MCP.
            if (!collaboration.canExport && ((request.command === "inspect" && request.commitId) || request.command === "preview-merge")) throw new Error(SEALED_PROJECT_ERROR);
            if (request.command === "inspect") return reply({ ok: true, message: "Ramas, versiones, solicitudes y alternativas de edición.", data: {
              branchId: collaboration.branchId, previewCommitId: collaboration.previewCommitId, actor: w.actor,
              branches: history.branches, commits: history.commits.map(({ snapshot: _snapshot, ...commit }) => commit), proposals: history.proposals, permissions: history.permissions,
              scopes: scopeOptions(...Object.values(w.snapshots)), vectors: w.vectors, participants: collaboration.status.participants,
              discardedEdits: w.discardedEdits, automaticResolution: collaboration.branchId !== "main",
              pendingConnections: w.pendingConnections,
              ...(request.commitId ? { snapshot: history.commits.find(c => c.id === request.commitId)?.snapshot } : {}),
            } });
            if (request.command === "return") { await collaboration.previewVersion(); return reply({ ok: true, message: "De vuelta en tu rama actual." }); }
            if (request.command === "switch") {
              if (!history.branches.some(b => b.id === request.branchId)) throw new Error("Indica el branchId de una rama existente.");
              await collaboration.selectBranch(request.branchId!); return reply({ ok: true, message: "Rama seleccionada. Consulta get_app_state antes de editar." });
            }
            if (request.command === "preview") {
              if (!history.commits.some(c => c.id === request.commitId)) throw new Error("Indica el commitId de una versión existente.");
              await collaboration.previewVersion(request.commitId); return reply({ ok: true, message: "Versión histórica abierta en solo lectura. Usa return para volver." });
            }
            if (request.command === "preview-merge") {
              if (!request.branchId || !request.commitId || !request.scopes?.length) throw new Error("Indica branchId, commitId y scopes para comparar.");
              const result = await collaboration.previewMerge(request.branchId, request.commitId, request.scopes, request.choices);
              return reply({ ok: true, message: "Vista previa; todavía no se aplicaron cambios.", data: result.preview });
            }
            if (!collaboration.status.saved || !collaboration.status.initialized || collaboration.previewCommitId) throw new Error("Vuelve al trabajo actual y espera a que termine el guardado antes de modificar el historial.");
            if (request.command === "repair-connection") {
              assertAiEdit(expectedContext);
              if (!request.viewId || !request.edgeId) throw new Error("Indica viewId y edgeId de una conexión incompleta.");
              await collaboration.repairConnection(request.viewId, request.edgeId, request.sourceId, request.targetId);
            } else if (request.command === "resolve-field") {
              assertAiEdit(expectedContext);
              if (!request.editId || !request.keep) throw new Error("Indica editId y keep (current o discarded).");
              await collaboration.resolveFieldConflict(request.editId, request.keep);
            } else {
              if (!request.action) throw new Error("Indica action con la operación de historial.");
              const action = assertAiHistoryAction(request.action, history, w.actor);
              const target = "branchId" in action ? action.branchId : undefined;
              if (target && action.type !== "branch" && !canEditBranch(history, target, w.actor, new Date().toISOString())) throw new Error("No tienes permiso para modificar esa rama.");
              await collaboration.historyAction(action, request.expectedVector);
            }
            return reply({ ok: true, message: "Operación aplicada. Consulta inspect para ver el historial actualizado." });
          })().catch((error: unknown) => reply({ ok: false, error: error instanceof Error ? error.message : String(error) }));
          return;
        }
        if (!(request.kind === "export-project" && request.mode === "new") && request.kind !== "point-at") assertAiEdit(expectedContext);
        if (esAccionDeProyecto(request)) {
          void atenderProyecto(id, request).catch((e: any) =>
            electron.mcpAppActionReply?.(id, { ok: false, error: e?.message ?? "Error inesperado en la app." })
          );
          return;
        }
        if (!currentFileId) {
          electron.mcpAppActionReply?.(id, {
            ok: false,
            error: "No hay un proyecto abierto en la app: abrí uno y volvé a intentar.",
          });
          return;
        }
        // Editar el GRAFO de una vista (feature 015): el destino por defecto es
        // la vista abierta, que es el «acá» del humano. El resultado se aplica
        // en el momento, así que el lienzo lo muestra al aplicarse y no al
        // final de la corrida (FR-009).
        // El grafo que se edita y su notación: la vista pedida, o la abierta.
        // Una edición nueva corta la animación de la anterior y parte de su
        // resultado final, no del cuadro intermedio que quedó en el estado (#833).
        // Si la mano está trabajando en la MISMA vista, lo nuevo parte de cómo
        // quedará y se encola; otra vista, o una cola que se atrasa, la corta.
        const pendiente = finalPendiente();
        const vistaPedida = "view" in request ? (request as { view?: string }).view : undefined;
        const destinoPedido = planViewEdit({ kind: "remove-element", name: "", view: vistaPedida }, views, activeView ?? undefined);
        const cortada =
          pendiente && destinoPedido.ok && destinoPedido.id === pendiente.destinoId && cola.current.length < MAX_EN_COLA
            ? pendiente
            : cortarAnimacion();
        const grafoDe = (pedido?: string) => {
          const destino = planViewEdit({ kind: "remove-element", name: "", view: pedido }, views, activeView ?? undefined);
          if (!destino.ok) return destino;
          const vista = views.find((v) => v.id === destino.id);
          const base = cortada?.destinoId === destino.id ? cortada.final : destino.id === "design" ? graphData : vista?.graph;
          if (!base) return { ok: false as const, error: `La vista "${destino.name}" no tiene un grafo que editar.` };
          const notacion = (vista?.notation ?? base.notation ?? DEFAULT_NOTATION_ID) as NotationId;
          // Todas las de la vista: en una multinotación la edición acepta los
          // tipos de cualquiera de ellas, no sólo los de la principal.
          const notaciones = notacionesDeVista(notacion, vista?.notacionesExtra ?? base.notacionesExtra);
          return { ok: true as const, destino, base, notacion, notaciones };
        };
        const guardar = (destinoId: string, graph: GraphData) => {
          // La vista del sistema ES el documento del proyecto; una vista propia
          // guarda su grafo aparte.
          if (destinoId === "design") handleDesignUpdate(currentFileId, graph);
          else updateViewGraph(destinoId, graph);
        };

        // El «+» de «Vista embebida (subproceso)» de la ficha, por MCP (#638): se
        // valida el elemento ANTES de crear la vista, para no dejar una pestaña
        // huérfana si el nombre no resuelve.
        if (request.kind === "create-subview") {
          const g = grafoDe(request.view);
          if (!g.ok) return void electron.mcpAppActionReply?.(id, { ok: false, error: g.error });
          const plan = planCrearSubvista(request, views, MAX_CUSTOM_VIEWS);
          if (!plan.ok) return void electron.mcpAppActionReply?.(id, { ok: false, error: plan.error });
          const prueba = applyViewEdit(g.base, { kind: "update-element", name: request.element, subviewId: "?" }, g.notaciones);
          if (!prueba.ok) return void electron.mcpAppActionReply?.(id, { ok: false, error: prueba.error });
          const notacionNueva = (request.notation ?? g.notacion) as NotationId;
          const nueva = createView({ name: plan.name, notation: notacionNueva, activate: false });
          if (!nueva) {
            return void electron.mcpAppActionReply?.(id, { ok: false, error: "Se alcanzó el límite de vistas del proyecto." });
          }
          const r = applyViewEdit(g.base, { kind: "update-element", name: request.element, subviewId: nueva }, g.notaciones);
          if (!r.ok) {
            deleteView(nueva);
            return void electron.mcpAppActionReply?.(id, { ok: false, error: r.error });
          }
          guardar(g.destino.id, r.graph);
          return void electron.mcpAppActionReply?.(id, {
            ok: true,
            message: `"${request.element}" ahora es un subproceso: entra a la vista nueva "${plan.name}" (${notacionNueva}). Llenala con add_view_element / add_view_edge pasando view: "${plan.name}".`,
          });
        }

        // El agente señala sin editar (feature 029): mismo cursor que deja una edición.
        if (request.kind === "point-at") {
          const reply = (r: AppActionResult) => electron.mcpAppActionReply?.(id, r);
          // #756: señalar nombra elementos; una copia prestada sellada no los entrega.
          if (!puedeSenalar(request, activeSealed)) return reply({ ok: false, error: SEALED_PROJECT_ERROR });
          if (request.hide) {
            liveCollaboration.current?.announceAgent(agente, activeView?.id ?? "design", null);
            return reply({ ok: true, message: "Cursor oculto." });
          }
          const g = grafoDe(request.view);
          if (!g.ok) return reply({ ok: false, error: g.error });
          const plan = planPointAt(g.base, request.element, request.note);
          if (!plan.ok) return reply({ ok: false, error: plan.error });
          liveCollaboration.current?.announceAgent(agente, g.destino.id, plan.presence);
          // Mirando una versión histórica no se dibujan cursores: decirlo, no fingir.
          if (liveCollaboration.current?.previewCommitId)
            return reply({ ok: true, message: "Cursor anotado, pero el humano está viendo una versión histórica y ahí no se dibujan cursores." });
          const abierta = g.destino.id === (activeView?.id ?? "design");
          return reply({
            ok: true,
            message: `Cursor en ${request.element ? `"${request.element}"` : "la vista"} (vista "${g.destino.name}")${abierta ? "" : ". El humano tiene abierta otra vista: no lo ve hasta que entre a ésta"}.`,
          });
        }

        if (esEdicionDeVista(request)) {
          const g = grafoDe(request.view);
          if (!g.ok) {
            electron.mcpAppActionReply?.(id, { ok: false, error: g.error });
            return;
          }
          const { destino, base, notacion, notaciones } = g;
          // El agente nombra la subvista; el enlace se guarda por id (#638).
          let edicion = request;
          if (request.kind === "update-element" && request.subview !== undefined) {
            const sub = resolverSubvista(request.subview, views, destino.id);
            if (!sub.ok) {
              electron.mcpAppActionReply?.(id, { ok: false, error: sub.error });
              return;
            }
            edicion = { ...request, subviewId: sub.id };
          }
          const r = applyViewEdit(base, edicion, notaciones);
          if (!r.ok) {
            electron.mcpAppActionReply?.(id, { ok: false, error: r.error });
            return;
          }
          // Lo nuevo se ubica junto a sus vecinas sin mover lo del humano (#815).
          // Una edición que ya decidió la geometría y su recorrido —el agente de
          // disposición, el trazo, deshacer— no se vuelve a reacomodar (031).
          const orden = r.paradas
            ? { graph: r.graph, paradas: r.paradas }
            : ordenarTrasEdicion(base, r.graph, notacion, { recientes: creadasPorAgente.current });
          const abierta = destino.id === (activeView?.id ?? "design");
          const etapas = r.etapas;
          if (etapas?.length && r.paradas?.length === etapas.length && abierta) {
            // El lienzo muestra el trabajo: cada decisión, con la mano del agente
            // arrastrando cada caja a su lugar (#833, gestos.ts).
            anunciarRecorrido(agente, destino.id, []);
            const paradas = r.paradas;
            reproducir({
              agente,
              destinoId: destino.id,
              base,
              pasos: etapas.map((graph, i) => ({ graph, parada: paradas[i] })),
              final: orden.graph,
              guardar,
            });
            electron.mcpAppActionReply?.(id, { ok: true, message: `${r.message} (vista "${destino.name}")` });
            return;
          }
          const idsBase = new Set([...(base.big_picture?.nodos ?? []), ...(base.agregados ?? []).flatMap((a) => a.nodos ?? [])].map((n) => n.id));
          for (const n of [...(orden.graph.big_picture?.nodos ?? []), ...(orden.graph.agregados ?? []).flatMap((a) => a.nodos ?? [])])
            if (!idsBase.has(n.id)) creadasPorAgente.current.add(n.id);
          // El humano ve QUIÉN lo hizo y DÓNDE, como con un colaborador (029); si
          // hubo reacomodo o se reemplazó la vista, el cursor recorre cada cambio.
          const aqui = presenciaDeEdicion(base, orden.graph, edicion);
          const responder = () =>
            electron.mcpAppActionReply?.(id, {
              ok: true,
              message: `${r.message} (vista "${destino.name}")`,
            });
          if (abierta) {
            // Como una persona: primero la mano va a donde está (o estará) lo que
            // edita, y recién ahí el cambio aparece; si hizo lugar corriendo a
            // las vecinas, las arrastra. Lo que el agente pida mientras tanto
            // espera su turno en la cola.
            anunciarRecorrido(agente, destino.id, []);
            reproducir({
              agente,
              destinoId: destino.id,
              base,
              pasos: [
                { graph: base, parada: aqui },
                { graph: orden.graph, parada: aqui },
              ],
              final: orden.graph,
              cierre: aqui,
              presupuesto: PRESUPUESTO_EDICION_MS,
              pausa: PAUSA_EDICION_MS,
              guardar,
            });
            responder();
            return;
          }
          guardar(destino.id, orden.graph);
          const resto = orden.paradas.filter((p) => !aqui.anchorId || p.anchorId !== aqui.anchorId);
          anunciarRecorrido(agente, destino.id, aqui.pointer || !resto.length ? [aqui, ...resto] : resto);
          responder();
          return;
        }

        const plan = planAppAction(request, views);
        if (!plan.ok) {
          electron.mcpAppActionReply?.(id, { ok: false, error: plan.error });
          return;
        }
        if (request.kind === "delete-view") deleteView(plan.id);
        else renameView(plan.id, request.newName);

        const propias = views.filter((v) => !v.builtin).length;
        const restantes = request.kind === "delete-view" ? propias - 1 : propias;
        electron.mcpAppActionReply?.(id, {
          ok: true,
          message: describeAccion(request, plan.name, restantes, MAX_CUSTOM_VIEWS),
        });
      } catch (e: any) {
        electron.mcpAppActionReply?.(id, {
          ok: false,
          error: `La app no pudo hacer eso: ${String(e?.message ?? e)}`,
        });
      }
    });
    return off;
  }, [
    currentFileId,
    views,
    activeView,
    graphData,
    handleDesignUpdate,
    updateViewGraph,
    deleteView,
    renameView,
    // El «+» del subproceso crea la vista (#638).
    createView,
    // Acciones sobre proyectos (#534).
    savedFiles,
    orgFilter,
    handleFileSelect,
    handleCreateProjectFromContent,
    handleRenameProject,
    handleFileDelete,
    setFileOrg,
    aiContext,
  ]);

  useEffect(() => {
    const electron = hostBridge();
    if (!electron?.onMcpImportDiagram) return;

    const off = electron.onMcpImportDiagram(({ name, content, view, mermaid, target, id: deliveryId, expectedContext }) => {
      let successful = false, failure: string | undefined;
      try {
        if (view || mermaid || target) assertAiEdit(expectedContext);
        if (mermaid) {
          // Vista Mermaid: content es el código. Requiere proyecto activo.
          if (!currentFileId) {
            toast({
              variant: "destructive",
              title: "Sin proyecto activo",
              description: `Abre o crea un proyecto antes de recibir la vista Mermaid "${name}".`,
            });
            return;
          }
          const id = createView({
            name,
            kind: "mermaid",
            mermaidCode: content as string,
            activate: true,
          });
          if (!id) throw new Error("Se alcanzó el límite de vistas del proyecto.");
          toast({
            title: "Diagrama Mermaid recibido por MCP",
            description: `"${name}" se añadió como pestaña del proyecto activo.`,
          });
          successful = true;
          return;
        }
        if (view) {
          // Vista del proyecto activo. Sin proyecto abierto no hay dónde
          // colgarla: cae a proyecto nuevo (y se avisa) en vez de perderse.
          if (!currentFileId) {
            handleCreateProjectFromContent(name, content as GraphData);
            toast({
              title: "Vista recibida sin proyecto activo",
              description: `"${name}" se cargó como proyecto nuevo porque no había ninguno abierto.`,
            });
            successful = true;
            return;
          }
          // `replace` ⇒ actualizar la pestaña que ya se llama así: entregar dos
          // veces el mismo rediseño dejaba dos pestañas iguales y, cerca del
          // cupo, la segunda ni siquiera entraba. No consume cupo.
          const ref = view.replace ? resolveViewRef(name, views) : null;
          const objetivo =
            ref?.existe ? views.find((v) => !v.builtin && v.name === ref.name) : undefined;
          if (view.replace && !objetivo) {
            toast({
              variant: "destructive",
              title: `No encontré la vista "${name}"`,
              description: "Se renombró o se borró: entregá sin `replace` para crearla.",
            });
            return;
          }
          let id: string | null;
          if (objetivo) {
            // La estructura la trae el diseño nuevo; la geometría, los trazos y
            // las anclas que el humano dibujó los conserva la vista. Es el mismo
            // camino que `set_view_graph` (#636): con `mergeProjectGraph` a secas
            // se perdían las anclas y la etiqueta de cada relación.
            const previo = objetivo.graph ?? (content as GraphData);
            const fundido = fundir(previo, reconciliarIds(previo, content as GraphData));
            const notacionVista = (view.notation ?? objetivo.notation ?? fundido.notation ?? DEFAULT_NOTATION_ID) as NotationId;
            // Refinar entrega por acá: lo nuevo trae posiciones de un layout que no
            // miró el lienzo. Se reubica junto a sus vecinas y el cursor lo recorre.
            const orden = ordenarTrasEdicion(previo, fundido, notacionVista);
            const graph = orden.graph;
            updateViewGraph(objetivo.id, graph);
            if (orden.paradas.length) anunciarRecorrido("Agente", objetivo.id, orden.paradas);
            if (view.notation) setViewNotation(objetivo.id, view.notation as NotationId);
            setActiveView(objetivo.id);
            id = objetivo.id;
          } else {
            id = createView({
              name,
              graph: content as GraphData,
              notation: view.notation as NotationId | undefined,
              // Una vista de detalle acompaña a la panorámica: no le saca la pestaña al humano (#824).
              activate: !view.background,
            });
            // La pestaña que el humano va a mirar se recorre como se armó: contenedor por contenedor (#824).
            if (id && !view.background) {
              const notacionNueva = (view.notation ?? (content as GraphData).notation ?? DEFAULT_NOTATION_ID) as NotationId;
              anunciarRecorrido("Agente", id, recorridoDeVistaNueva(content as GraphData, notacionNueva));
            }
          }
          if (!id) throw new Error("Se alcanzó el límite de vistas del proyecto.");
          // Una vista no tiene notas, hotspots ni responsables: son del PROYECTO.
          // Sin esto, las ambigüedades que el agente registró se quedaban en su
          // chat y el humano revisaba el diagrama sin saber qué quedó abierto.
          let extra = "";
          if (graphData) {
            const fusion = mergeProjectMeta(graphData, content as GraphData);
            if (fusion.cambio) {
              handleDesignUpdate(currentFileId, fusion.graph);
              extra = ` Se sumaron al proyecto: ${describeMetaAgregada(fusion.agregado)}.`;
            }
          }
          toast({
            title: objetivo ? "Vista actualizada por MCP" : "Vista recibida por MCP",
            description: objetivo
              ? `"${name}" se actualizó conservando la posición de los elementos que ya estaban.${extra}`
              : `"${name}" se añadió como pestaña del proyecto activo.${extra}`,
          });
          successful = true;
          return;
        }
        if (target?.project) {
          // Actualizar EN EL SITIO: el proyecto conserva su id, su historial y la
          // posición que el humano les dio a las cajas. Crear otro proyecto en
          // cada entrega es lo que dejaba tres copias y ninguna vigente.
          // Misma clave que usó el main para resolverlo: antes se buscaba sólo
          // `nombre_proyecto === "X.json"`, nunca coincidía y se creaba una copia (#533).
          const destino =
            buscarProyectoGuardado(savedFiles, target.project) ??
            (graphData && currentFileId && claveProyecto(graphData.nombre_proyecto) === claveProyecto(target.project)
              ? savedFiles.find((f) => f.id === currentFileId)
              : undefined);
          if (destino) {
            if (destino.id !== currentFileId) throw new Error("Selecciona el proyecto y su rama antes de actualizarlo desde esta ventana.");
            const base = destino.id === currentFileId ? graphData ?? destino.content : destino.content;
            const { graph, resumen } = mergeProjectGraph(base, content as GraphData);
            handleDesignUpdate(destino.id, graph);
            if (destino.id !== currentFileId) handleFileSelect(destino.id);
            toast({
              title: `Proyecto "${target.project}" actualizado por MCP`,
              description: `${resumen.agregados} nuevos · ${resumen.conservados} conservados · ${resumen.quitados} que ya no están en el diseño.`,
            });
            successful = true;
            return;
          }
          // El proyecto se renombró o se borró entre la resolución y la entrega.
          handleCreateProjectFromContent(name, content as GraphData);
          toast({
            variant: "destructive",
            title: `No encontré el proyecto "${target.project}"`,
            description: `"${name}" se cargó como proyecto nuevo para no perder el diseño.`,
          });
          successful = true;
          return;
        }
        handleCreateProjectFromContent(name, content as GraphData);
        toast({
          title: "Diagrama recibido por MCP",
          description: `"${name}" llegó desde tu agente y se cargó en el lienzo.`,
        });
        successful = true;
      } catch (e: any) {
        failure = e?.message ?? "La rama no aceptó el cambio.";
        toast({
          variant: "destructive",
          title: "No se pudo cargar el diagrama del MCP",
          description: e?.message,
        });
      } finally { if (deliveryId !== undefined) electron.mcpImportReply?.(deliveryId, successful, failure ?? (successful ? undefined : "La vista no pudo actualizarse. Consulta el proyecto y la rama activos.")); }
    });

    // Auto-arranque: respeta la preferencia persistida en Ajustes.
    const { enabled, port } = readMcpPrefs(localStorage);
    if (enabled) electron.mcpServerStart?.(port).catch(() => {});

    return off;
  }, [
    handleCreateProjectFromContent,
    handleDesignUpdate,
    handleFileSelect,
    createView,
    views,
    updateViewGraph,
    setViewNotation,
    setActiveView,
    currentFileId,
    graphData,
    savedFiles,
    toast,
    aiContext,
  ]);

  return null;
};

// --- Pantalla de bienvenida (sin proyecto activo) ---
// Accionable: acepta arrastrar un .json (GraphData) exportado por el MCP o por
// la propia app, tiene botón de importar y enlaza la guía MCP.
const WelcomeScreen = () => {
  const { handleCreateProjectFromContent } = useGraphContext();
  const { toast } = useToast();
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const importFile = async (file: File) => {
    try {
      if (!isJsonFile(file)) throw new Error("Arrastra un archivo .json (GraphData).");
      // Importa el TABLERO completo (proyecto + vistas). Un .json viejo (una sola
      // vista) sigue entrando: `parseBoardFile` devuelve las vistas vacías.
      const { name, content, vistas, compartido } = parseBoardFile(await file.text(), file.name);
      handleCreateProjectFromContent(name, content, vistas, undefined, compartido);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "No se pudo importar el diagrama",
        description: err?.message || "El archivo no es un JSON válido.",
      });
    }
  };

  return (
    <div
      className={cn(
        "absolute inset-0 flex flex-col items-center justify-center text-muted-foreground text-center p-4 transition-colors",
        dragging && "bg-primary/5"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) importFile(file);
      }}
    >
      <FileJson className={cn("w-16 h-16 mb-4 text-primary", dragging && "animate-bounce")} />
      <h2 className="text-2xl font-semibold text-foreground">
        Bienvenido a ProcessFlow Architect
      </h2>
      <p className="mt-2 text-lg max-w-xl">
        Crea un nuevo proyecto desde la barra superior y diséñalo en la pestaña{" "}
        <span className="font-medium text-primary">Modelo</span>, o{" "}
        <span className="font-medium text-foreground">arrastra aquí un .json</span>{" "}
        exportado (p. ej. por tu agente vía MCP).
      </p>

      <div className="mt-6 flex items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) importFile(f);
          }}
        />
        <Button onClick={() => inputRef.current?.click()}>
          <FileUp className="w-4 h-4 mr-2" /> Importar diagrama
        </Button>
        <Button asChild variant="outline">
          <Link href="/mcp">
            <Plug className="w-4 h-4 mr-2" /> Guía MCP
          </Link>
        </Button>
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-primary/60" />
      )}
    </div>
  );
};

// --- 2. Wrapper para el Área del Grafo ---
// Este componente SÍ se volverá a renderizar en las búsquedas,
// porque depende de `filteredNodes`. Esto es correcto y deseado.
const GraphArea = React.memo(() => {
  const { currentFileId, graphData, handleDesignUpdate, savedFiles, orgOverview } = useGraphContext();
  const { activeView, views } = useViews();

  // Elegir organización en el header muestra sus proyectos en tarjetas.
  if (orgOverview) {
    return <OrgProjectsOverview />;
  }

  // Sin proyecto activo: pantalla de bienvenida. Con un proyecto activo
  // (aunque esté vacío) se muestran las pestañas para poder diseñar en "Design".
  if (!currentFileId) {
    return <WelcomeScreen />;
  }

  const kind = activeView?.kind ?? "design";

  return (
    <ViewsArchiveProvider graph={graphData} views={views}>
      <div className="relative flex h-full w-full flex-col">
        {/* Área de la vista activa */}
        <div className="relative flex-1 overflow-hidden">
          {kind === "design" && (
            // overflow-hidden (no -auto): el scroll debe vivir SOLO dentro del canvas
            // (canvasWrapperRef en ComponentDesigner). Si el wrapper externo scrollea,
            // arrastra header/toolbar/zoom fuera de vista.
            <div className="absolute inset-0 overflow-hidden">
              {/* La vista "Modelo" usa la notación del documento (no el "ddd" fijo):
                  un proyecto BPMN se dibuja con paleta/simbología BPMN aquí mismo. */}
              <ComponentDesigner
                notation={activeView?.notation}
                notacionesExtra={activeView?.notacionesExtra}
                // La organización del proyecto decide qué perfil de marca viste
                // la skin editorial (spec 023).
                orgId={orgOf(savedFiles.find((f) => f.id === currentFileId) ?? {})}
                onNotacionesChange={
                  currentFileId && graphData
                    ? (principal, extras) => {
                        // Sin sumadas, el documento no lleva el campo (como antes).
                        const { notacionesExtra: _previas, ...resto } = graphData;
                        void _previas;
                        handleDesignUpdate(currentFileId, {
                          ...resto,
                          notation: principal,
                          ...(extras?.length ? { notacionesExtra: extras } : {}),
                        });
                      }
                    : undefined
                }
              />
            </div>
          )}
          {kind === "graph" && activeView && <CustomViewRenderer view={activeView} />}
          {kind === "mermaid" && activeView && <MermaidViewRenderer view={activeView} />}
        </div>

        {/* Barra de vistas (tabs) abajo */}
        <ViewsTabBar />
      </div>
    </ViewsArchiveProvider>
  );
});

// --- 3. Wrapper para el Modal ---
// Este componente NO se volverá a renderizar durante una búsqueda,
// ya que no consume `filteredNodes`. Solo lo hará si `selectedNode` cambia.
const MemoizedNodeModal = React.memo(() => {
  const {
    selectedNode,
    allNodes,
    allLinks,
    modalHistory,
    graphData,
    setSelectedNode,
    handleNodeUpdate,
    handleNodeSelectFromModal,
    handleModalBack,
  } = useGraphContext();

  return (
    <NodeModal
      node={selectedNode}
      allNodes={allNodes}
      allLinks={allLinks}
      historyCount={modalHistory.length}
      notation={graphData?.notation}
      onClose={() => setSelectedNode(null)}
      onNodeUpdate={handleNodeUpdate}
      onNodeSelect={handleNodeSelectFromModal}
      onBack={handleModalBack}
    />
  );
});


export function AppContent() {
  // La IA local corre en el renderer con LiteRT-LM (WebGPU). El modelo se carga de
  // forma perezosa en el primer uso del chat (no bloqueamos el arranque). Acá sólo
  // se AVERIGUA si el equipo puede con ella, y el resultado se publica para que el
  // router y la UI lo consulten (`local-capability.ts`).
  //
  // Sin WebGPU la app entra IGUAL: antes se quedaba para siempre en el spinner y
  // ese equipo perdía el lienzo, el merger, el MCP y la IA de nube por una
  // capacidad opcional (#202). La ausencia degrada, no bloquea.
  const [detectando, setDetectando] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    let mounted = true;
    (async () => {
      // El motor local carga el modelo de disco (`litert-model://`): lo que hace
      // falta es un host que gestione modelos, no «estar en Electron».
      const enElectron = capacidadesHost().modelosLocales;
      const webgpu = await webgpuAvailable();
      if (!mounted) return;
      const estado = razonarEstadoLocal({ enElectron, webgpu });
      publicarEstadoIaLocal(estado);
      // Qué CLI de agente hay (feature 021): el router lo lee en sincrónico para
      // el modo «Claude Code». Sin Electron no hay CLI que publicar.
      hostBridge()?.agentCliStatus?.()
        .then((s: Parameters<typeof publicarEstadoCli>[0]) => mounted && publicarEstadoCli(s))
        .catch(() => {});
      setDetectando(false);
      // La llave vive en el main: sin preguntarle, "modo remoto" no significa que
      // la nube funcione, y el aviso prometería una salida que no existe.
      const ajustes = loadAiSettings();
      const llaves = await (hostBridge() as any)?.getAiKeyStatus?.().catch(() => ({}));
      if (!mounted) return;
      const aviso = mensajeIaLocal(estado, {
        modo: ajustes.mode,
        conLlave: !!llaves?.[ajustes.provider],
        arnes: harnessOf(ajustes),
      });
      // Persiste sólo cuando el equipo se queda sin ninguna IA: ahí es una
      // limitación, no un evento. Si la nube cubre el hueco, se va solo.
      if (aviso)
        toast({
          title: aviso.titulo,
          description: aviso.detalle,
          duration: aviso.persistente ? Infinity : undefined,
        });
    })();
    return () => {
      mounted = false;
    };
  }, [toast]);

  // Pantalla de carga: sólo mientras se AVERIGUA (es un instante). Ya no hay
  // camino sin salida — cualquier resultado de la detección deja entrar.
  if (detectando) {
    return (
      <div className="flex flex-col items-center justify-center h-screen w-full bg-background font-body gap-4">
        <div className="flex items-center gap-2 text-primary">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
        <p className="text-muted-foreground text-sm animate-pulse">Iniciando…</p>
      </div>
    );
  }

  return (
    // `min-w-0`: sin esto la columna de la app no puede encogerse (es un ítem flex
    // al lado del panel), el header la empuja más ancha que la pantalla y aparece
    // un scroll horizontal de TODA la app. `overflow-x-hidden` es el cinturón:
    // ningún hijo puede volver a arrastrar la pantalla entera.
    <SidebarInset className="min-w-0 overflow-x-hidden">
      <div className="flex h-screen min-w-0 flex-col overflow-x-hidden bg-background font-body">
        <McpImportBridge />
        <CommandPalette />
        <MemoizedAppHeader />

        <main className="grow relative graph-visualization-container">
          <GraphArea />
          <BorrowedLockOverlay />
        </main>

        <MemoizedNodeModal />

        <Toaster />
      </div>
    </SidebarInset>
  );
}
