"use client";

/**
 * @fileOverview Estado del Agente de Arquitectura: chat (ReAct), artefactos y versiones.
 *
 * Aislado de GraphDataProvider: persiste por proyecto en localStorage
 * (clave `agent_state_<fileId>`). Lee apiKey/modelName/graphData del GraphContext.
 */

import { projectStorage } from "@/lib/collaboration/project-storage";
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { mergeLocalFiles } from "@/lib/collaboration/local-files";
import { aiResultStillApplies } from "@/lib/mcp/branch-policy";
import { useGraphContext } from "@/context/GraphContext";
import { useViews } from "@/context/ViewsContext";
import { useToast } from "@/hooks/use-toast";
import {
  runLitertAgent,
  resumeLitertAgent,
  resolveNotations,
  type ResumeDecision,
} from "@/lib/ai/litert-agent";
import { releaseLitertContext, resetLitertEngine } from "@/lib/ai/litert-engine";
import { resolveArtifactRequest } from "@/lib/artifacts/request";
import { editedArtifactPayload } from "@/lib/artifacts/editing";
import type { Catalog } from "@/lib/ai/agent-retrieval";
import { inventadosEnRespuesta } from "@/lib/ai/agent-knowledge";
import { unknownPlanSources, describeStep } from "@/lib/ai/agent-run";
import {
  DEFAULT_AGENT_ID,
  avisoAgenteEquivocado,
  getAgentProfile,
  pideEscritura,
  readAgentId,
  saveAgentId,
  type AgentId,
} from "@/lib/ai/agent-profiles";
import { runBuilderAgent, answerBuilderAgent } from "@/lib/ai/builder-agent";
import { turnosPrevios } from "@/lib/ai/builder-intent";
import type { BuilderRunState } from "@/lib/ai/builder-run";
import { loadAiSettings, modelFor } from "@/lib/ai/remote-settings";
import { motorAnalista } from "@/lib/ai/analyst-engine";
import { rutaBaseLlamada, TOPE_CONTEXTO, TOPE_CONTEXTO_LOCAL } from "@/lib/context-resources";
import { safeGraphToToon } from "@/lib/ai/graph-toon";
import { extractDocumentText } from "@/lib/ai/document-extract";
import type { DocumentoDeContexto } from "@/lib/ai/builder-documentos";
import { useReference } from "@/context/ReferenceContext";
import { getSelectedLitertModelFile } from "@/lib/litert-models";
import { getGenerationConfig, setGenerationConfig, GEN_CONFIG_EVENT } from "@/lib/ai-config";
import { offerWiderWindow } from "@/lib/ai/window-retry";
import { DEFAULT_NOTATION_ID, type NotationId } from "@/lib/notations";
import {
  archiveLineage,
  attachToLineage,
  detachArtifact,
  ingestArtifacts,
  reviseArtifact,
  lineageHistory,
  lineageOf,
  migrateState,
  purgeLineage,
  resolveContextRevisions,
  restoreRevision,
  visibleArtifacts as visibleByLineage,
  type VersioningDeps,
} from "@/lib/artifacts/versioning";
import type {
  Artifact,
  ArtifactLineage,
  ArtifactVersion,
  ChatMessage,
  AgentArtifact,
  AgentDocument,
  ReactAgentOutput,
} from "@/lib/agent-types";
import { hostBridge } from "@/lib/host-bridge";

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `id_${Math.random().toString(36).slice(2)}_${performance.now()}`;

const nowIso = () => new Date().toISOString();

/** El reloj y los ids que consume la lógica pura de versionado (§P3). */
const versioningDeps: VersioningDeps = { uid, now: nowIso };

interface AgentState {
  versions: ArtifactVersion[];
  lineages: ArtifactLineage[];
  artifacts: Artifact[];
  messages: ChatMessage[];
  activeVersionId?: string;
}

function storageKey(fileId: string) {
  return `agent_state_${fileId}`;
}

function loadState(fileId: string): AgentState {
  try {
    const raw = projectStorage.getItem(storageKey(fileId));
    if (raw) {
      const parsed = JSON.parse(raw) as AgentState;
      // El estado anterior a 004 no tiene linajes: se normaliza al cargar
      // (idempotente, así que correrlo siempre no cuesta nada).
      const migrado = migrateState(
        { lineages: parsed.lineages ?? [], artifacts: parsed.artifacts ?? [] },
        versioningDeps
      );
      return { ...parsed, ...migrado };
    }
  } catch {
    /* ignore */
  }
  const v: ArtifactVersion = { id: uid(), label: "v1", createdAt: nowIso() };
  return { versions: [v], lineages: [], artifacts: [], messages: [] };
}

/**
 * Artefactos persistidos de CUALQUIER proyecto (no sólo el abierto). Lo usa el
 * puente MCP para responder `list_artifacts` / `get_artifact` sobre otro
 * proyecto sin obligar al usuario a cambiar de proyecto en el lienzo.
 */
export function readStoredArtifacts(fileId: string): Artifact[] {
  if (!fileId) return [];
  return loadState(fileId).artifacts ?? [];
}
export function readStoredSharedArtifacts(fileId: string): Pick<AgentState, "versions" | "lineages" | "artifacts"> {
  const { versions, lineages, artifacts } = loadState(fileId); return { versions, lineages, artifacts };
}
export function writeStoredSharedArtifacts(fileId: string, shared: Pick<AgentState, "versions" | "lineages" | "artifacts">) {
  projectStorage.setItem(storageKey(fileId), JSON.stringify({ ...loadState(fileId), ...shared }));
}

/** Serializa un artefacto a texto plano para inyectarlo como contexto. */
export function artifactToText(a: Artifact): string {
  if (a.render === "markdown") return a.payload?.markdown ?? "";
  if (a.render === "mermaid") return "```mermaid\n" + (a.payload?.code ?? "") + "\n```";
  try {
    return JSON.stringify(a.payload, null, 2).slice(0, 6000);
  } catch {
    return "";
  }
}

/** Serializa una vista del diseñador a texto plano para inyectarla como contexto. */
function viewToContext(view: any): { kind: string; title: string; content: string } {
  const notation = (view.notation ?? DEFAULT_NOTATION_ID) as string;
  let content = "";
  if (view.kind === "graph") {
    try {
      // TOON en vez de JSON: menos tokens y sin geometría del lienzo (graph-toon.ts).
      // safe*: si el grafo viniera mal formado, degrada a JSON en vez de romper.
      content =
        `Notación / grupo de componentes: ${notation}.\n` +
        "Grafo de la vista (formato TOON):\n" +
        safeGraphToToon(view.graph ?? {}).slice(0, 8000);
    } catch {
      content = "";
    }
  }
  // El kind incluye la notación para que el agente sepa en qué grupo está modelada.
  return { kind: `view:${notation}`, title: `${view.name} [${notation.toUpperCase()}]`, content };
}

export interface AgentContextType {
  replaceSharedArtifacts: (shared: Pick<AgentState, "versions" | "lineages" | "artifacts">) => void;
  versions: ArtifactVersion[];
  activeVersionId: string;
  lineages: ArtifactLineage[];
  artifacts: Artifact[]; // todas las revisiones
  versionArtifacts: Artifact[]; // todas las del snapshot activo
  visibleArtifacts: Artifact[]; // UNA por linaje: la revisión vigente (lo que ve el panel)
  messages: ChatMessage[];
  busy: boolean;
  contextArtifactIds: string[];
  attachments: AgentDocument[];
  /** Agente activo del panel: analista (lee) o constructor (escribe). */
  agentId: AgentId;
  setAgentId: (id: AgentId) => void;

  /** `requestedKind`: artefacto elegido en el menú «+» (salta el gate de intención). */
  sendMessage: (text: string, requestedKind?: string) => Promise<void>;
  /** Elige una opción de la pregunta del constructor y retoma la corrida (#321). */
  answerBuilderQuestion: (messageId: string, opcionId: string) => Promise<void>;
  /** Reanuda la corrida del mensaje con la decisión del humano (spec 005). */
  resumeRun: (messageId: string, decision: ResumeDecision) => Promise<void>;
  /**
   * Amplía la ventana del modelo y reenvía el mismo pedido. Es el botón del
   * mensaje que se quedó sin ventana: el usuario no tiene por qué saber que el
   * slider «Máx. tokens» existe (#358).
   */
  retryWithWiderWindow: (messageId: string) => Promise<void>;
  /** Descarta una corrida en espera sin generar nada. */
  cancelRun: (messageId: string) => void;
  /** Revisiones de un artefacto, ascendente (histórico del linaje). */
  historyOf: (artifactId: string) => Artifact[];
  /** Restaurar = crear una revisión nueva con el contenido de la elegida. */
  restoreArtifactRevision: (artifactId: string) => void;
  /** Edición manual: nueva revisión con el Markdown que escribió el humano. */
  editArtifact: (artifactId: string, markdown: string, title?: string) => void;
  /** Borrado definitivo del linaje entero: lo único que destruye histórico. */
  purgeArtifact: (artifactId: string) => void;
  /** Mueve una revisión al linaje de otro artefacto (título cambiado). */
  attachArtifactTo: (artifactId: string, targetArtifactId: string) => void;
  /** Saca una revisión a un linaje propio. */
  detachArtifactRevision: (artifactId: string) => void;
  /** Archiva el linaje (lo que hace el botón de borrar del panel). */
  deleteArtifact: (id: string) => void;
  clearVersionArtifacts: () => void;
  createVersion: (label?: string) => void;
  setActiveVersion: (id: string) => void;
  toggleContextArtifact: (id: string) => void;
  clearContextArtifacts: () => void;
  clearChat: () => void;
  addAttachments: (docs: AgentDocument[]) => void;
  removeAttachment: (name: string) => void;
  clearAttachments: () => void;
}

const AgentContext = createContext<AgentContextType | undefined>(undefined);

export const useAgent = () => {
  const ctx = useContext(AgentContext);
  if (!ctx) throw new Error("useAgent debe usarse dentro de AgentProvider");
  return ctx;
};

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { currentFileId, graphData, sharedReadOnly, sharedAiReadOnly, sharedStorageScope } = useGraphContext();
  const aiTarget = useRef({ fileId: currentFileId, scope: sharedStorageScope, readOnly: !!(sharedReadOnly || sharedAiReadOnly) });
  aiTarget.current = { fileId: currentFileId, scope: sharedStorageScope, readOnly: !!(sharedReadOnly || sharedAiReadOnly) };
  const { views, injectedViews, activeView } = useViews();
  const { toast } = useToast();

  const [versions, setVersions] = useState<ArtifactVersion[]>([]);
  const [activeVersionId, setActiveVersionId] = useState<string>("");
  const [lineages, setLineages] = useState<ArtifactLineage[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hydratedProject, setHydratedProject] = useState<string | null>(null);
  const lastLocalMessages = useRef<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [contextArtifactIds, setContextArtifactIds] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<AgentDocument[]>([]);
  // Contexto de referencia: selectivo, se lee sólo lo que el humano llamó.
  const { llamados, limpiarLlamados, leerLlamados, rutaBase } = useReference();
  // Adjuntos y contexto llamado ya leídos de cada corrida del Constructor, por id del mensaje del
  // agente: si la corrida se pausa en una pregunta, al retomarla siguen ahí.
  const adjuntosDeCorrida = useRef(new Map<string, DocumentoDeContexto[]>());
  // Qué agente atiende el chat. Vive por proyecto: el permiso de escribir no se
  // hereda al abrir otro modelo.
  const [agentId, setAgentIdState] = useState<AgentId>(DEFAULT_AGENT_ID);

  const setAgentId = useCallback(
    (id: AgentId) => {
      setAgentIdState(id);
      if (typeof window !== "undefined" && currentFileId) {
        saveAgentId(window.localStorage, currentFileId, id);
      }
    },
    [currentFileId]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    setAgentIdState(currentFileId ? readAgentId(window.localStorage, currentFileId) : DEFAULT_AGENT_ID);
  }, [currentFileId]);

  const addAttachments = useCallback((docs: AgentDocument[]) => {
    setAttachments((prev) => {
      const names = new Set(prev.map((d) => d.name));
      return [...prev, ...docs.filter((d) => !names.has(d.name))];
    });
  }, []);

  const removeAttachment = useCallback(
    (name: string) => setAttachments((prev) => prev.filter((d) => d.name !== name)),
    []
  );

  const clearAttachments = useCallback(() => setAttachments([]), []);

  // Cargar estado al cambiar de proyecto.
  useEffect(() => {
    if (!currentFileId) {
      setHydratedProject(null); lastLocalMessages.current = [];
      setVersions([]);
      setActiveVersionId("");
      setLineages([]);
      setArtifacts([]);
      setMessages([]);
      setContextArtifactIds([]);
      setAttachments([]);
      return;
    }
    const s = loadState(currentFileId);
    lastLocalMessages.current = s.messages; setHydratedProject(currentFileId);
    setVersions(s.versions);
    // Restaura la versión activa guardada si sigue existiendo; si no, la última.
    const savedActive =
      s.activeVersionId && s.versions.some((v) => v.id === s.activeVersionId)
        ? s.activeVersionId
        : s.versions[s.versions.length - 1]?.id ?? "";
    setActiveVersionId(savedActive);
    setLineages(s.lineages);
    setArtifacts(s.artifacts);
    setMessages(s.messages);
    setContextArtifactIds([]);
    setAttachments([]);
  }, [currentFileId]);

  // Persistir.
  useEffect(() => {
    if (!currentFileId || hydratedProject !== currentFileId) return;
    const before = lastLocalMessages.current; lastLocalMessages.current = messages;
    const persist = async () => { try {
      const stored = loadState(sharedStorageScope ?? currentFileId);
      const privateMessages = mergeLocalFiles(stored.messages ?? [], before, messages);
      projectStorage.setItem(
        storageKey(sharedStorageScope ?? currentFileId),
        JSON.stringify({ versions, lineages, artifacts, messages: privateMessages, activeVersionId } as AgentState)
      );
    } catch {
      /* ignore quota */
    } };
    if (navigator.locks) void navigator.locks.request(`processflow-agent-${currentFileId}`, persist).catch(console.error);
    else void persist();
  }, [currentFileId, sharedStorageScope, hydratedProject, versions, lineages, artifacts, messages, activeVersionId]);

  /**
   * Catálogo para las herramientas de LECTURA del agente (spec 005): el agente ya
   * no recibe un paquete de contexto armado de antemano, pide lo que necesita. La
   * vista «Modelo» aporta el grafo del proyecto; `pinned` marca lo que el humano
   * ya inyectó a mano para que no se relea.
   */
  // Ajustes → «Adjuntos al agente». Es ESTADO y no una lectura dentro del memo:
  // leerlo ahí lo congelaba hasta que cambiara una vista, así que apagar el
  // acceso al material no se aplicaba en la sesión en curso (revisión de #370).
  const [adjuntosPermitidos, setAdjuntosPermitidos] = useState(
    () => getGenerationConfig().adjuntos !== "nunca"
  );
  useEffect(() => {
    const sync = () => setAdjuntosPermitidos(getGenerationConfig().adjuntos !== "nunca");
    window.addEventListener(GEN_CONFIG_EVENT, sync);
    // `storage` cubre el cambio hecho en OTRA ventana de la app.
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(GEN_CONFIG_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const catalog: Catalog = useMemo(() => {
    const pineadas = new Set(injectedViews.map((v) => v.id));
    return {
      views: views.map((v) => ({
        name: v.name,
        notation: (v.notation ?? DEFAULT_NOTATION_ID) as string,
        kind: v.kind,
        graph: v.kind === "design" ? graphData ?? undefined : v.graph,
        mermaidCode: v.mermaidCode,
        pinned: pineadas.has(v.id),
      })),
      // Los documentos de los que salió el modelo: no van al contexto por
      // existir (no entran en la ventana), el agente los lee por trozos con
      // `read_source` y con ellos resuelve la cita de una caja (feature 012).
      sources: graphData?.source_docs ?? [],
      // El material adjunto a una caja NUNCA se inyecta: el digest sólo lo
      // marca `{docs:N}` y el agente lo pide con `read_element_doc`. Con
      // «Adjuntos al agente: nunca» en Ajustes no se marca ni se ofrece
      // (feature 016).
      docs: adjuntosPermitidos,
    };
  }, [views, injectedViews, graphData, adjuntosPermitidos]);

  const versionArtifacts = useMemo(
    () => artifacts.filter((a) => a.versionId === activeVersionId),
    [artifacts, activeVersionId]
  );

  // Lo que ve el panel: una entrada por linaje (su revisión vigente). El
  // histórico queda a un clic; no compite por espacio en la lista (FR-005).
  const visibleArtifacts = useMemo(
    () => visibleByLineage({ lineages, artifacts }, activeVersionId),
    [lineages, artifacts, activeVersionId]
  );

  const updateTokenUsage = useCallback((tokens?: number) => {
    if (!tokens) return;
    const current = parseInt(localStorage.getItem("token_usage") || "0", 10);
    localStorage.setItem("token_usage", String(current + tokens));
  }, []);

  const createVersion = useCallback(
    (label?: string) => {
      const v: ArtifactVersion = {
        id: uid(),
        label: label?.trim() || `v${versions.length + 1}`,
        createdAt: nowIso(),
      };
      setVersions((prev) => [...prev, v]);
      setActiveVersionId(v.id);
    },
    [versions.length]
  );

  const setActiveVersion = useCallback((id: string) => setActiveVersionId(id), []);

  const historyOf = useCallback(
    (artifactId: string) => {
      const art = artifacts.find((a) => a.id === artifactId);
      return art?.lineageId ? lineageHistory(artifacts, art.lineageId) : art ? [art] : [];
    },
    [artifacts]
  );

  /**
   * Borrar en la UI **archiva**: el artefacto sale de la lista y su histórico
   * queda recuperable (FR-009). Destruir es `purgeArtifact`, con confirmación.
   * Se mantiene el nombre `deleteArtifact` porque es el que llama el panel.
   */
  const deleteArtifact = useCallback(
    (id: string) => {
      const lineage = lineageOf({ lineages, artifacts }, id);
      if (!lineage) {
        // Artefacto sin linaje (estado raro): se retira igual, sin dejar basura.
        setArtifacts((prev) => prev.filter((a) => a.id !== id));
      } else {
        setLineages(archiveLineage({ lineages, artifacts }, lineage.id, versioningDeps).lineages);
      }
      setContextArtifactIds((prev) => prev.filter((x) => x !== id));
    },
    [lineages, artifacts]
  );

  const purgeArtifact = useCallback(
    (id: string) => {
      const lineage = lineageOf({ lineages, artifacts }, id);
      if (!lineage) return;
      const next = purgeLineage({ lineages, artifacts }, lineage.id);
      const purgados = new Set(
        artifacts.filter((a) => a.lineageId === lineage.id).map((a) => a.id)
      );
      setLineages(next.lineages);
      setArtifacts(next.artifacts);
      setContextArtifactIds((prev) => prev.filter((x) => !purgados.has(x)));
    },
    [lineages, artifacts]
  );

  const restoreArtifactRevision = useCallback(
    (artifactId: string) => {
      const next = restoreRevision({ lineages, artifacts }, artifactId, versioningDeps);
      setLineages(next.lineages);
      setArtifacts(next.artifacts);
    },
    [lineages, artifacts]
  );

  /**
   * Guarda la edición manual del visor. La traducción texto → payload vive en
   * `lib/artifacts/editing.ts`: acá sólo se persiste la revisión nueva.
   */
  const editArtifact = useCallback(
    (artifactId: string, markdown: string, title?: string) => {
      const art = artifacts.find((a) => a.id === artifactId);
      if (!art) return;
      const patch = editedArtifactPayload(art, markdown);
      const next = reviseArtifact({ lineages, artifacts }, artifactId, { ...patch, title }, versioningDeps);
      setLineages(next.lineages);
      setArtifacts(next.artifacts);
    },
    [lineages, artifacts]
  );

  const attachArtifactTo = useCallback(
    (artifactId: string, targetArtifactId: string) => {
      const target = lineageOf({ lineages, artifacts }, targetArtifactId);
      if (!target) return;
      const next = attachToLineage({ lineages, artifacts }, artifactId, target.id);
      setLineages(next.lineages);
      setArtifacts(next.artifacts);
    },
    [lineages, artifacts]
  );

  const detachArtifactRevision = useCallback(
    (artifactId: string) => {
      const next = detachArtifact({ lineages, artifacts }, artifactId, versioningDeps);
      setLineages(next.lineages);
      setArtifacts(next.artifacts);
    },
    [lineages, artifacts]
  );

  const clearVersionArtifacts = useCallback(() => {
    setArtifacts((prev) => prev.filter((a) => a.versionId !== activeVersionId));
    setLineages((prev) => prev.filter((l) => l.versionId !== activeVersionId));
  }, [activeVersionId]);

  const toggleContextArtifact = useCallback((id: string) => {
    setContextArtifactIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const clearContextArtifacts = useCallback(() => setContextArtifactIds([]), []);

  // Limpiar = arrancar de cero: se van los mensajes (y con ellos la corrida
  // pausada, que viaja en `msg.run`), los adjuntos del próximo envío y el
  // contexto que el motor local todavía tenía prefillado.
  const clearChat = useCallback(() => {
    setMessages([]);
    setAttachments([]);
    limpiarLlamados();
    releaseLitertContext();
  }, [limpiarLlamados]);

  /** Vistas tal como las conoce el MCP para resolver una acción sobre el proyecto. */
  const vistasConocidas = useMemo(
    () => views.map((v) => ({ id: v.id, name: v.name, builtin: v.builtin })),
    [views]
  );

  /**
   * Corrida del agente constructor: el bucle vive en `builder-agent.ts` y acá
   * sólo se le da el contexto de la app y se vuelca la traza en el mensaje. Si
   * la corrida se detiene en una confirmación, el estado queda EN el mensaje:
   * así el sí/no del humano retoma exactamente donde quedó.
   */
  const correrConstructor = useCallback(
    async (
      mensaje: string,
      assistantId: string,
      previo?: { estado: BuilderRunState; opcionId: string },
      historial?: { role: string; content: string }[]
    ) => {
      const ajustes = loadAiSettings();
      const entrada = {
        message: mensaje,
        // Lo conversado antes (#800): «hacelo» y «¿y por qué?» sólo se entienden con eso.
        history: historial,
        vistas: vistasConocidas,
        notation: (activeView?.notation ?? graphData?.notation) as string | undefined,
        // La vista ABIERTA con su contenido: es lo que decide el modo de la
        // corrida y el «acá» de los pedidos del humano (015). Sin esto el
        // constructor vuelve al bucle ReAct de siempre.
        vista: activeView
          ? {
              nombre: activeView.name,
              notation: (activeView.notation ?? graphData?.notation ?? DEFAULT_NOTATION_ID) as NotationId,
              notacionesExtra: activeView.notacionesExtra,
              graph: activeView.kind === "design" ? graphData : activeView.graph,
            }
          : undefined,
        allow: getAgentProfile("constructor").tools,
        mode: ajustes.mode,
        provider: ajustes.provider,
        model: modelFor(ajustes, ajustes.provider),
        // Dónde viven las fuentes que citan las cajas (#670), si llamó a esa carpeta.
        sourceBase: rutaBaseLlamada(rutaBase, llamados),
        // Lo que el humano le dio para leer en ESTE pedido (#822): los adjuntos y
        // lo que llamó del contexto de referencia.
        documentos: adjuntosDeCorrida.current.get(assistantId) ?? [],
        onStep: (step: any) =>
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, steps: [...(m.steps ?? []), step], content: describeStep(step) }
                : m
            )
          ),
      };

      const r = previo
        ? await answerBuilderAgent(entrada, previo.estado, previo.opcionId)
        : await runBuilderAgent(entrada);

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: r.reply,
                steps: [...(m.steps ?? []), ...r.steps.slice((m.steps ?? []).length)],
                builderRun: r.state,
                builderQuestion: r.state.pregunta
                  ? {
                      texto: r.state.pregunta.texto,
                      opciones: r.state.pregunta.opciones,
                      destructiva: Boolean(r.state.pregunta.call),
                    }
                  : undefined,
              }
            : m
        )
      );
      // El lienzo pudo cambiar (export_as_view, delete_view): las vistas las
      // refresca el puente MCP del renderer, igual que con un cliente externo.
    },
    [vistasConocidas, activeView, graphData, rutaBase, llamados]
  );

  /** La elección del humano: retoma la corrida guardada en el mensaje. */
  const answerBuilderQuestion = useCallback(
    async (messageId: string, opcionId: string) => {
      const mensaje = messages.find((m) => m.id === messageId);
      const estado = mensaje?.builderRun as BuilderRunState | undefined;
      if (!estado || busy) return;
      const pedidoOriginal =
        [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
      setBusy(true);
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, builderQuestion: undefined } : m))
      );
      try {
        await correrConstructor(pedidoOriginal, messageId, { estado, opcionId }, turnosPrevios(messages, messageId));
      } finally {
        setBusy(false);
      }
    },
    [messages, busy, correrConstructor]
  );

  const sendMessage = useCallback(
    async (text: string, requestedKind?: string) => {
      const startedTarget = { ...aiTarget.current };
      if (startedTarget.readOnly) return;
      const trimmed = text.trim();
      // Con un artefacto pedido del menú «+» el texto puede ir vacío: el pedido
      // ya dice qué generar.
      if ((!trimmed && !requestedKind) || busy) return;

      const api = hostBridge() as any;
      // El motor LiteRT-LM corre en el renderer (WebGPU) y carga el modelo .litertlm
      // local vía el protocolo litert-model:// (solo en la app de escritorio).
      if (!api) {
        toast({
          variant: "destructive",
          title: "No disponible",
          description: "El agente sólo está disponible en la app de escritorio.",
        });
        return;
      }

      // El analista NO escribe: pedirle un cambio y que conteste con un documento
      // que lo describe es peor que negarse, porque parece que pasó algo.
      if (agentId === "analista" && pideEscritura(trimmed)) {
        setMessages((prev) => [
          ...prev,
          { id: uid(), role: "user", content: trimmed, createdAt: nowIso() },
          { id: uid(), role: "assistant", content: avisoAgenteEquivocado(), createdAt: nowIso() },
        ]);
        return;
      }

      // Agente CONSTRUCTOR: otro bucle, otras herramientas (las del MCP).
      if (agentId === "constructor") {
        const userId = uid();
        const assistantId = uid();
        // Los adjuntos son de ESTE pedido (#822): se toman y se limpian del compositor,
        // igual que con el analista. Antes el Constructor ni los miraba.
        const adjuntos = [...attachments];
        setAttachments([]);
        setMessages((prev) => [
          ...prev,
          {
            id: userId,
            role: "user",
            content: trimmed,
            createdAt: nowIso(),
            attachments: adjuntos.length
              ? adjuntos.map((d) => ({ name: d.name, contentType: d.contentType }))
              : undefined,
          },
          { id: assistantId, role: "assistant", content: "", createdAt: nowIso() },
        ]);
        setBusy(true);
        try {
          const leidos: DocumentoDeContexto[] = [];
          for (const d of adjuntos) {
            const text = await extractDocumentText(d);
            if (text.trim()) leidos.push({ name: d.name, text, origen: "adjunto" });
          }
          leidos.push(...(await leerLlamados(llamados, trimmed, TOPE_CONTEXTO)));
          if (leidos.length) adjuntosDeCorrida.current.set(assistantId, leidos);
          await correrConstructor(trimmed, assistantId, undefined, turnosPrevios(messages));
        } catch (e: any) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: `No pude completar la construcción: ${e?.message ?? e}`, error: true }
                : m
            )
          );
        } finally {
          setBusy(false);
        }
        return;
      }

      // Con pedido del «+» y sin texto, la burbuja del usuario dice qué pidió
      // (una burbuja vacía no cuenta nada en el historial).
      const pedido = resolveArtifactRequest(requestedKind);
      const visible = trimmed || (pedido ? `Generá «${pedido.label}»` : "");

      const usedContextIds = [...contextArtifactIds];
      const usedDocs = [...attachments];
      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        content: visible,
        createdAt: nowIso(),
        contextArtifactIds: usedContextIds.length ? usedContextIds : undefined,
        attachments: usedDocs.length
          ? usedDocs.map((d) => ({ name: d.name, contentType: d.contentType }))
          : undefined,
      };
      setMessages((prev) => [...prev, userMsg]);
      setBusy(true);

      // Fuera del try para que el catch pueda convertir el placeholder en error.
      const assistantId = uid();
      try {
        const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.content }));
        // Se inyecta la revisión VIGENTE de cada linaje marcado, una sola vez:
        // marcar la v2 y que llegue la v3 es lo correcto, no un bug (FR-010).
        const resolvedContext = resolveContextRevisions(artifacts, usedContextIds);
        const resolvedContextIds = resolvedContext.map((a) => a.id);
        const artifactContext = resolvedContext.map((a) => ({
          kind: a.kind,
          title: a.revision && a.revision > 1 ? `${a.title} · v${a.revision}` : a.title,
          content: artifactToText(a),
        }));
        // Vistas inyectadas (pin en la barra inferior) → contexto del agente.
        const viewContext = injectedViews
          .map((v) => viewToContext(v))
          .filter((c) => c.content.trim());
        const contextArtifacts = [...artifactContext, ...viewContext];
        // Notación del turno: vistas pineadas > vista activa > notación del
        // documento. Antes solo se miraban las pineadas, así que preguntar sobre
        // un lienzo C4 sin pinear nada hacía razonar al agente en DDD.
        const notations = resolveNotations({
          // Una vista pineada multinotación aporta todas las suyas.
          injected: injectedViews.flatMap((v) => [v.notation ?? "", ...(v.notacionesExtra ?? [])] as string[]),
          activeNotation: activeView?.notation,
          activeExtras: activeView?.notacionesExtra,
          graphNotation: graphData?.notation,
        });

        // Adjuntos → texto (PDF/imagen con OCR / texto) como contexto del agente.
        const documents: { name: string; text: string }[] = [];
        for (const d of usedDocs) {
          const text = await extractDocumentText(d);
          if (text.trim()) documents.push({ name: d.name, text });
        }
        const motor = motorAnalista(loadAiSettings());
        // Sin CLI razona el modelo local: su ventana no aguanta el tope grande.
        const referencia = await leerLlamados(llamados, trimmed, motor ? TOPE_CONTEXTO : TOPE_CONTEXTO_LOCAL);
        documents.push(...referencia.map(({ name, text }) => ({ name: `${name} (referencia: sólo complementa)`, text })));

        // Placeholder del assistant: se inserta vacío ANTES de generar para poder
        // ir volcando el texto en vivo (streaming) a medida que el modelo escribe.
        let streamed = "";
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: "assistant", content: "", createdAt: nowIso() },
        ]);

        // Agente ReAct LOCAL en el renderer (LiteRT-LM / WebGPU). Sin genkit/main.
        const data = await runLitertAgent({
          modelFile: getSelectedLitertModelFile(),
          // Feature 030: en modo «Arnés» razona el CLI del usuario; si no, el motor local.
          motor,
          message: trimmed,
          // Pedido explícito del menú «+»: el agente genera ese kind sí o sí.
          requestedKind,
          history,
          graphData: graphData ?? undefined,
          views: views.map((v) => ({ name: v.name, kind: v.kind, notation: v.notation ?? DEFAULT_NOTATION_ID })),
          // Con catálogo el agente explora por partes y pide aprobación del plan.
          catalog,
          // La ventana del modelo acota el system y el presupuesto de lectura:
          // sin esto, el bucle llenaba el ring buffer y la corrida moría.
          maxTokens: getGenerationConfig().maxTokens,
          // Progreso en vivo: cada paso se pinta apenas ocurre. Con el modelo
          // local un turno tarda, y la burbuja vacía no distingue «leyendo» de
          // «colgado».
          onStep: (step) =>
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      steps: [...(m.steps ?? []), step],
                      content: streamed || describeStep(step),
                    }
                  : m
              )
            ),
          notations: notations.length ? notations : undefined,
          contextArtifacts: contextArtifacts.length ? contextArtifacts : undefined,
          documents: documents.length ? documents : undefined,
          systemPrompt: getGenerationConfig().systemPrompt || undefined,
          // Streaming: cada fragmento de la respuesta final se va escribiendo en el
          // mensaje placeholder. Al terminar, se reemplaza por el resultado completo.
          onReplyToken: (chunk) => {
            streamed += chunk;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: streamed } : m))
            );
          },
        });

        // IA 100% local: los errores se muestran como mensaje en el chat, sin redirigir.

        // El flujo captura sus errores y los devuelve como texto con este prefijo.
        const replyIsError =
          !data.artifacts?.length &&
          /^ocurrió un problema al ejecutar el agente/i.test(data.reply ?? "");

        // El ingreso decide linaje y revisión (versioning.ts): si el artefacto
        // ya existía, esto es su vN+1 y la anterior queda en el histórico.
        if (!aiResultStillApplies(startedTarget, aiTarget.current)) return;
        const incoming = (data.artifacts ?? []) as AgentArtifact[];
        const ingested = ingestArtifacts(
          { lineages, artifacts },
          incoming,
          {
            versionId: activeVersionId,
            sourceMessageId: assistantId,
            contextArtifactIds: resolvedContextIds,
          },
          versioningDeps
        );
        const newArtifacts = ingested.created;
        if (newArtifacts.length) {
          setLineages(ingested.lineages);
          setArtifacts(ingested.artifacts);
        }

        // Finaliza el placeholder con el resultado completo (fuente de verdad:
        // `data.reply` ya parseado; el texto streameado es solo el avance en vivo).
        const finalContent = data.reply || streamed || "Listo.";
        // #767: nombres que la respuesta da por elementos y el modelo no tiene.
        // No en un turno que produjo artefactos: un documento cita mucho más que el modelo.
        const inventados =
          !replyIsError && !newArtifacts.length ? inventadosEnRespuesta(catalog, finalContent) : [];
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: finalContent,
                  steps: data.steps,
                  producedArtifactIds: newArtifacts.map((a) => a.id),
                  error: replyIsError,
                  inventados: inventados.length ? inventados : undefined,
                  // Con `pause`, este mensaje ES la corrida esperando al humano
                  // (plan por aprobar o pregunta por responder).
                  run: data.run?.pause ? data.run : undefined,
                  // Cierre en vacío con arreglo conocido: el mensaje se lleva la
                  // causa y el pedido original para poder reintentar de un clic.
                  hint: data.hint,
                  retry: data.hint ? { text: trimmed, requestedKind } : undefined,
                }
              : m
          )
        );
        setContextArtifactIds([]);
        setAttachments([]);
      } catch (err: any) {
        const msg = err?.message || String(err) || "Ocurrió un error al ejecutar el agente.";
        // Reusa el placeholder ya insertado (si existe) convirtiéndolo en error;
        // si el fallo ocurrió antes de insertarlo, lo agrega. Evita mensajes dobles.
        setMessages((prev) => {
          const hasPlaceholder = prev.some((m) => m.id === assistantId);
          const errorMsg: ChatMessage = {
            id: assistantId,
            role: "assistant",
            content: msg,
            createdAt: nowIso(),
            error: true,
          };
          return hasPlaceholder
            ? prev.map((m) => (m.id === assistantId ? errorMsg : m))
            : [...prev, errorMsg];
        });
        // Local: el error se muestra en el chat; no se redirige a Ajustes.
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      messages,
      artifacts,
      lineages,
      contextArtifactIds,
      attachments,
      graphData,
      currentFileId,
      activeVersionId,
      injectedViews,
      views,
      activeView,
      catalog,
      toast,
      updateTokenUsage,
      // Sin estas dos, el callback queda con el agente que había al montar: el
      // selector decía «Constructor» y contestaba el analista (closure viejo).
      agentId,
      correrConstructor,
      llamados,
      leerLlamados,
    ]
  );


  /**
   * Reanuda una corrida detenida (el humano aprobó/ajustó el plan, respondió una
   * pregunta o canceló). La conversación con el modelo no se conserva: la memoria
   * de la corrida son sus NOTAS, así que reanudar sobrevive incluso a un reload.
   */
  const resumeRun = useCallback(
    async (messageId: string, decision: ResumeDecision) => {
      const startedTarget = { ...aiTarget.current };
      if (startedTarget.readOnly) return;
      if (busy) return;
      const msg = messages.find((m) => m.id === messageId);
      if (!msg?.run) return;

      // Una corrida puede haber sobrevivido a un reload o a un cambio de
      // proyecto. Se valida ACÁ, no al cargar: al cargar, las vistas del
      // proyecto todavía no están y el chequeo cancelaba corridas válidas.
      // Misma regla que al proponer el plan (`unknownPlanSources`).
      const plan = msg.run.pause?.kind === "plan" ? msg.run.pause : null;
      const perdidas = plan ? unknownPlanSources(plan, catalog) : [];
      if (perdidas.length) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  run: undefined,
                  content: `${m.content}\n\n_(corrida cancelada: el proyecto cambió y ya no existe ${perdidas.join(
                    ", "
                  )})_`,
                }
              : m
          )
        );
        return;
      }

      setBusy(true);
      // La pausa se quita YA (la tarjeta desaparece en cuanto se decide) pero se
      // deja escrito QUÉ se decidió: si no, el mensaje queda diciendo «revisá el
      // plan» sin plan ni rastro, y no se entiende de dónde salió lo que sigue.
      const rastro =
        decision.kind === "approve"
          ? "_(plan aprobado)_"
          : decision.kind === "adjust"
            ? `_(ajuste pedido: ${decision.feedback.trim()})_`
            : decision.kind === "answer"
              ? `_(respondiste: ${decision.answer === "__no-se__" ? "no sé" : decision.answer})_`
              : `_(cancelado)_`;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, run: undefined, content: `${m.content}\n\n${rastro}` } : m
        )
      );
      const assistantId = uid();
      try {
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: "assistant", content: "", createdAt: nowIso() },
        ]);
        let streamed = "";
        const data = await resumeLitertAgent({
          modelFile: getSelectedLitertModelFile(),
          motor: motorAnalista(loadAiSettings()),
          message: msg.run.goal,
          graphData: graphData ?? undefined,
          catalog,
          maxTokens: getGenerationConfig().maxTokens,
          // Progreso en vivo: cada paso se pinta apenas ocurre. Con el modelo
          // local un turno tarda, y la burbuja vacía no distingue «leyendo» de
          // «colgado».
          onStep: (step) =>
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      steps: [...(m.steps ?? []), step],
                      content: streamed || describeStep(step),
                    }
                  : m
              )
            ),
          run: msg.run,
          resume: decision,
          notations: resolveNotations({
            injected: injectedViews.flatMap((v) => [v.notation ?? "", ...(v.notacionesExtra ?? [])] as string[]),
            activeNotation: activeView?.notation,
            activeExtras: activeView?.notacionesExtra,
            graphNotation: graphData?.notation,
          }),
          systemPrompt: getGenerationConfig().systemPrompt || undefined,
          onReplyToken: (chunk) => {
            streamed += chunk;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: streamed } : m))
            );
          },
        });

        if (!aiResultStillApplies(startedTarget, aiTarget.current)) return;
        const ingested = ingestArtifacts(
          { lineages, artifacts },
          (data.artifacts ?? []) as AgentArtifact[],
          { versionId: activeVersionId, sourceMessageId: assistantId },
          versioningDeps
        );
        if (ingested.created.length) {
          setLineages(ingested.lineages);
          setArtifacts(ingested.artifacts);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: data.reply || streamed || "Listo.",
                  steps: data.steps,
                  producedArtifactIds: ingested.created.map((a) => a.id),
                  run: data.run?.pause ? data.run : undefined,
                }
              : m
          )
        );
      } catch (err: any) {
        const texto = err?.message || String(err) || "Error al reanudar la corrida.";
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: texto, error: true } : m))
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, messages, graphData, catalog, injectedViews, activeView, artifacts, lineages, activeVersionId]
  );

  /** Descarta una corrida en espera sin generar nada (botón «Cancelar»). */
  const cancelRun = useCallback((messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              run: undefined,
              content: `${m.content}\n\n_(cancelado: no se generó ningún artefacto)_`,
            }
          : m
      )
    );
  }, []);

  const retryWithWiderWindow = useCallback(
    async (messageId: string) => {
      if (busy) return;
      const mensaje = messages.find((m) => m.id === messageId);
      const pedido = mensaje?.retry;
      const oferta = offerWiderWindow(mensaje?.hint, getGenerationConfig().maxTokens);
      if (!pedido || !oferta) return;
      setGenerationConfig({ ...getGenerationConfig(), maxTokens: oferta.next });
      // El engine lee `maxNumTokens` al crearse: sin recrearlo, el reintento
      // volvería a correr con la ventana vieja.
      resetLitertEngine();
      // El botón no se ofrece dos veces sobre el mismo mensaje.
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, hint: undefined, retry: undefined } : m))
      );
      await sendMessage(pedido.text, pedido.requestedKind);
    },
    [busy, messages, sendMessage]
  );

  const value: AgentContextType = {
    replaceSharedArtifacts: (shared) => {
      setVersions(shared.versions); setLineages(shared.lineages); setArtifacts(shared.artifacts);
      setActiveVersionId(previous => shared.versions.some(v => v.id === previous) ? previous : shared.versions[0]?.id ?? "");
    },
    versions,
    activeVersionId,
    lineages,
    artifacts,
    versionArtifacts,
    visibleArtifacts,
    messages,
    busy,
    contextArtifactIds,
    attachments,
    agentId,
    setAgentId,
    sendMessage: async (...args) => { if (!sharedReadOnly && !sharedAiReadOnly) await sendMessage(...args); else toast({ title: "La IA no puede editar esta rama", description: "Cambia a una rama de trabajo. Solo el anfitrión puede usar IA para modificar Principal." }); },
    answerBuilderQuestion: async (...args) => { if (!sharedReadOnly && !sharedAiReadOnly) await answerBuilderQuestion(...args); },
    resumeRun: async (...args) => { if (!sharedReadOnly && !sharedAiReadOnly) await resumeRun(...args); },
    retryWithWiderWindow: async (...args) => { if (!sharedReadOnly && !sharedAiReadOnly) await retryWithWiderWindow(...args); },
    cancelRun,
    historyOf,
    restoreArtifactRevision: (...args) => { if (!sharedReadOnly) restoreArtifactRevision(...args); },
    editArtifact: (...args) => { if (!sharedReadOnly) editArtifact(...args); },
    purgeArtifact: (...args) => { if (!sharedReadOnly) purgeArtifact(...args); },
    attachArtifactTo: (...args) => { if (!sharedReadOnly) attachArtifactTo(...args); },
    detachArtifactRevision: (...args) => { if (!sharedReadOnly) detachArtifactRevision(...args); },
    deleteArtifact: (...args) => { if (!sharedReadOnly) deleteArtifact(...args); },
    clearVersionArtifacts: (...args) => { if (!sharedReadOnly) clearVersionArtifacts(...args); },
    createVersion: (...args) => { if (!sharedReadOnly) createVersion(...args); },
    setActiveVersion,
    toggleContextArtifact,
    clearContextArtifacts,
    clearChat,
    addAttachments,
    removeAttachment,
    clearAttachments,
  };

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}
