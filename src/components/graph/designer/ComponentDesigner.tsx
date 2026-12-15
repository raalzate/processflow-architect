"use client";
import { useCollaboration } from "@/context/CollaborationContext";
import { exportAllowed } from "@/lib/export-gate";
import { SEALED_PROJECT_ERROR } from "@/lib/mcp/app-read";
import { applyRecordDelta } from "@/lib/collaboration/canvas-merge";
import { PresenceLayer } from "@/components/collaboration/PresenceLayer";
import { enPantalla } from "@/lib/layout/agente/gestos";

import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  Trash2,
  AlertTriangle,
  Edit,
  Settings2,
  Plus,
  KeyRound,
  Link,
  X,
  Workflow,
  Undo2,
  Redo2,
  Trash,
  HelpCircle,
  Check,
  Loader2,
  Keyboard,
  Sparkles,
  ZoomIn,
  ZoomOut,
  Maximize,
  ListOrdered,
  Layers,
  ExternalLink,
  ArrowLeft,
  ChevronRight,
  Library,
  Download,
  Filter,
  Copy,
  Scissors,
  ClipboardPaste,
  RotateCcw,
  CopyPlus,
  BoxSelect,
  ChevronUp,
  ChevronsLeftRight,
  ChevronDown,
  Link2,
  SlidersHorizontal,
  FileText,
  Paperclip,
  Eye,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  Plug,
  Newspaper,
} from "lucide-react";
import { pasosDelRecorrido } from "@/lib/recorrido-pasos";
import { RecorridoPasos } from "./RecorridoPasos";
import {
  PLANO_CATEGORIES,
  PLANO_CATEGORY_IDS,
  PLANO_LEGEND,
  SKIN_LIST,
  boundsConLeyenda,
  categoriaDe,
  categoriasPresentes,
  leerSkin,
  planoLegend,
  type PlanoCategory,
  type SkinId,
} from "@/lib/skin";
import { AVISO_TAMANO_BYTES, PRESETS, PRESET_LIST, slugDeProyecto, type PresetId } from "@/lib/export/html-page";
import { cssVarsDePerfil, perfilVigente } from "@/lib/brand/profile";
import { CATEGORIAS, buscarIconos, iconoDeCatalogo, iconoPorTecnologia } from "@/lib/icons/catalog";
import { useBrandProfiles } from "@/hooks/use-brand-profiles";
import { Button } from "@/components/ui/button";
import { IconAction } from "@/components/ui/icon-action";
import { PredicateSelect } from "./PredicateSelect";
import {
  PROYECTO_SUELTO,
  construirConocimiento,
  exportarConocimiento,
  type FormatoConocimiento,
} from "@/lib/ontology";
import type { DesignView } from "@/lib/views-types";
import { VinculosSection } from "./VinculosSection";
import { ColumnsField } from "./ColumnsField";
import {
  agregarColumna,
  MAX_COLUMNAS_POR_TABLA,
  type TableColumn,
} from "@/lib/mer/table-box";
import { accion } from "@/lib/action-labels";
import { debeResembrar } from "@/lib/designer-reseed";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import * as DrawerPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import {
  MAX_METADATA_POR_CAJA,
  METADATA_TIPOS,
  enlaceDe,
  moverMetadata,
  quitarMetadata,
  upsertMetadata,
  validarMetadata,
  problemaDeValorEditado,
  type ElementMetadata,
  type MetadataTipo,
} from "@/lib/element-metadata";
import {
  VALOR_PENDIENTE,
  perfilDeTipo,
  propiedadesSugeridas,
  type PropiedadCanonica,
} from "@/lib/element-properties";
import { hasPlatformModifier, modifierLabel } from "@/lib/platform";
import {
  INSPECTOR_WIDTHS,
  INSPECTOR_WIDTH_KEY,
  inspectorMaxWidth,
  nextInspectorWidth,
  readInspectorWidth,
  type InspectorWidthId,
} from "@/lib/panel-size";
import {
  EDGE_MARKER_SHAPES,
  EDGE_RELATIONS,
  EDGE_RELATION_LIST,
  relationStyle,
  type EdgeRelationKind,
} from "@/lib/edge-relations";
import { useToast } from "@/hooks/use-toast";
import { focoEn, opacidadEnFoco } from "@/lib/canvas-focus";
import { useAi } from "@/hooks/useAi";
import { orderLanesTask, reviewLayoutTask } from "@/lib/ai/tasks";
import { entradaDeRevision } from "@/lib/layout/agente/revision";
import { applyViewEdit } from "@/lib/mcp/view-edit";
import {
  anotarSugerencia,
  olvidarSugerencia,
  tieneRevert,
  valorPrevio,
  SIN_PREVIOS,
  type PreviosIA,
} from "@/lib/ai/suggestion-undo";
import { arrangeGraphData, laneNames, laneSummary, recommendArrangement } from "@/lib/mcp/arrange";
import { aplicarRecorridos } from "./link-arrange";
import {
  DEFAULT_DENSITY,
  defaultStrategyFor,
  type LayoutDensity,
  type LayoutStrategy,
} from "@/lib/mcp/layout-presets";
import { ArrangeMenu } from "./ArrangeMenu";
import { canvasWorldSize, canvasPixelSize } from "./minimap-geom";
import {
  describeNodeTask,
  linkLabelTask,
  bigPictureDescTask,
  classifyTypeTask,
  suggestNameTask,
  suggestTagsTask,
  suggestNextTask,
  suggestSpecTask,
} from "@/lib/ai/tasks";
import {
  getNotation,
  isTableType,
  sizeOfType,
  DEFAULT_NOTATION_ID,
  type NotationId,
} from "@/lib/notations";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useGraphContext } from "@/context/GraphContext";
import { fuenteDelElemento, resolveCita, type SourceDoc } from "@/lib/source-docs";
import { guardarRutaBase, leerRutaBase } from "@/lib/source-base";
import { cajaBajoPunto, sustituirTipo } from "@/lib/replace-on-drop";
import {
  attachElementDoc,
  removeElementDoc,
  MAX_DOCS_POR_CAJA,
  MAX_TEXTO_DOC,
  type ElementDoc,
} from "@/lib/element-docs";
import { ACCEPTED_REFERENCE_TYPES, extractFileText } from "@/lib/pdf-text";
import { applyGraphFilters, hasActiveFilters } from "@/lib/graph-filters";
import { DownloadViewsMenuItem } from "@/components/views/ViewsArchive";
import { useViews } from "@/context/ViewsContext";
import { useReference } from "@/context/ReferenceContext";
import { readMcpPrefs } from "@/lib/mcp-settings";
import { handoffPrompt } from "@/lib/mcp/handoff";
import { AgentCliChat } from "./AgentCliChat";
import { buildEmbedMap, wouldCreateCycle } from "@/lib/view-embeds";
import { ReferenceContextDialog } from "./ReferenceContextDialog";
import { ProposeFactsDialog } from "./ProposeFactsDialog";
import { fromGraphData, toGraphData, type DiagramModel } from "@/lib/mcp/diagram-builder";
import { fusionarEnLienzo } from "@/lib/canvas-merge";
import { CanvasContextMenu, type CanvasMenuItem } from "./CanvasContextMenu";
import { adoptarExternos, draftPatch, hasDraftChanges, parseTagList } from "./inspector-draft";
import { CANVAS_CHROME } from "@/lib/canvas-chrome";
import {
  FUENTES,
  TAMANO_MAX,
  TAMANO_MIN,
  clampTamano,
  estiloParaGuardar,
  type AlineacionH,
  type AlineacionV,
  type ElementStyle,
} from "@/lib/element-style";
import {
  copySelection,
  getSharedClipboard,
  pasteClipboard,
  setSharedClipboard,
  type CanvasClipboard,
} from "./clipboard";
import { AiProvenanceBadge } from "@/components/ai-panel/AiProvenanceBadge";
import type { GraphData, ReadModel } from "@/lib/types";
import {
  Toolbox,
  SkinContext,
  IconoDeElemento,
  iconForType,
  DesignerNodeComponent,
  DesignerLinkComponent,
  LinkEndpointHandles,
  CHANGE_STATES,
  type CampoEnLienzo,
} from "./DesignerCanvas";
import { styleLinks, styleLinksSummary, type LinkStylePatch } from "./link-style";
import { nodeAtPoint, reconnectLink } from "./link-reconnect";
import { containerOf, reassignContainers } from "./containment";
import {
  linkEndpoints,
  linkGeometry,
  routingOf,
  flipCurveApex,
  nodeBox,
  shapeForType,
  AGGREGATE_DEFAULT_WIDTH,
  AGGREGATE_DEFAULT_HEIGHT,
} from "./link-geom";
import {
  type DesignerNode,
  type DesignerLink,
  canvasToGraphData,
  graphDataToCanvas,
  findIsolatedNodes,
  isContainerType,
  computeContentBounds,
} from "./serialize";
import { NotationLegend } from "./NotationLegend";
import { Minimap } from "./Minimap";
import {
  captureRegion,
  downloadDataUrl,
  colorDeToken,
  downloadText,
  exportCanvasHtml,
  exportCanvasSvg,
  waitForFloatingLayersGone,
} from "./export-canvas";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SpecTab } from "./SpecTab";
import { isSpecEmpty, specToMarkdown, type ElementSpec } from "@/lib/element-spec";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DesignerActionId } from "@/lib/designer-actions";
import { isNudgeKey, nudgeForKey } from "@/lib/canvas-nudge";
import { isFragmentContainer, isLifelineContainer } from "@/lib/notations";
import { neighborhoodOf } from "@/lib/graph-neighbors";
import { migrarMensajes, necesitaMigracion } from "@/lib/sequence/migrate";
import { activacionesDe } from "@/lib/sequence/activations";
import { alturaDeMensaje, ordenarParticipantes } from "@/lib/sequence/layout";
import { esTeclaDePaneo, iniciaPaneo, ruedaHorizontal, scrollTrasArrastre, type InicioPaneo } from "@/lib/canvas-pan";
import {
  rangoPorGeometria,
  repartirOperandos,
  type FragmentPart,
} from "@/lib/sequence/fragments";
import {
  esMensajeDeSecuencia,
  ordenParaNuevo,
  renumerar,
  reordenarPorArrastre,
} from "@/lib/sequence/canvas";
import { FRAGMENT_OPS, FRAGMENT_OPS_LIST, esOperador, type FragmentOp } from "@/lib/sequence/fragments";
import {
  SEQUENCE_MESSAGES,
  SEQUENCE_MESSAGE_DEFAULT,
  SEQUENCE_MESSAGE_KINDS,
  estiloDeMensaje,
  type SequenceMessageKind,
} from "@/lib/sequence/messages";
import { capacidadesHost, hostBridge } from "@/lib/host-bridge";

/** Orden en que se ofrecen los enrutados (el mismo que la ficha del enlace). */
const ROUTING_ORDER = ["straight", "curved", "orthogonal"] as const;

/** Rótulo de cada enrutado: lo comparten la barra de relaciones y los avisos. */
const ROUTING_LABEL: Record<"straight" | "curved" | "orthogonal", string> = {
  straight: "Recta",
  curved: "Curva",
  orthogonal: "Escalonada",
};

// Metadatos del proyecto que no se expresan geométricamente en el lienzo.
interface DesignerMeta {
  nombre_proyecto: string;
  version: string;
  /** Enrutado con el que nacen las relaciones de esta vista (issue #128). */
  defaultRouting?: "straight" | "curved" | "orthogonal";
  /** Skin con que se dibuja el proyecto (spec 022); viaja con el documento. */
  skin: SkinId;
  fecha_analisis: string;
  bigPictureDescripcion: string;
  hotspots: string[];
  read_models: ReadModel[];
  responsables: string[];
  notas: string;
  transcript: string;
}

function metaFromContent(content: GraphData): DesignerMeta {
  return {
    nombre_proyecto: content.nombre_proyecto || "Proyecto sin nombre",
    version: content.version || "1.0.0",
    defaultRouting: content.defaultRouting,
    skin: leerSkin(content.skin),
    fecha_analisis: content.fecha_analisis || "",
    bigPictureDescripcion: content.big_picture?.descripcion || "",
    hotspots: content.big_picture?.hotspots || [],
    read_models: content.read_models || [],
    responsables: content.responsables || [],
    notas: content.notas || "",
    transcript: content.transcript || "",
  };
}

function buildContent(
  nodes: Map<string, DesignerNode>,
  links: Map<string, DesignerLink>,
  meta: DesignerMeta,
  /** Notación activa del lienzo: se re-sella en el documento en cada guardado. */
  notation?: NotationId,
  /** Notaciones sumadas (vista multinotación): se re-sellan igual que la principal. */
  notacionesExtra?: NotationId[]
): GraphData {
  return canvasToGraphData(nodes, links, {
    notacionesExtra,
    nombre_proyecto: meta.nombre_proyecto,
    version: meta.version,
    defaultRouting: meta.defaultRouting,
    // La canónica no se escribe: un documento sin `skin` sigue siendo canónico
    // y así un archivo que nunca cambió de skin no cambia de bytes.
    ...(meta.skin !== "canon" ? { skin: meta.skin } : {}),
    notation,
    fecha_analisis: meta.fecha_analisis,
    big_picture: {
      descripcion: meta.bigPictureDescripcion,
      hotspots: meta.hotspots,
      nodos: [],
      aristas: [],
    },
    read_models: meta.read_models,
    responsables: meta.responsables,
    notas: meta.notas,
    transcript: meta.transcript,
  });
}

// =============================================================================
// Diálogos de edición
// =============================================================================

// Paleta rápida + selector libre de color (fondo de nodos / línea de enlaces).
const COLOR_PRESETS = [
  "#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4",
  "#3b82f6", "#8b5cf6", "#ec4899", "#64748b", "#1f2937",
];

/**
 * Campo «Tecnologías / etiquetas».
 *
 * Tiene su propio texto a propósito. Antes el value era `tags.join(", ")` y cada
 * tecla re-parseaba: al escribir la coma que separa la SEGUNDA etiqueta, el
 * elemento vacío se filtraba y la coma desaparecía del input — no había forma de
 * agregar más de una. Acá se escribe libre y la lista se deriva al vuelo.
 */
const TagsField: React.FC<{
  /** Etiquetas del borrador (las puede cambiar la IA con "Sugerir"). */
  value?: string[] | null;
  onChange: (tags: string[]) => void;
  children?: React.ReactNode;
}> = ({ value, onChange, children }) => {
  const lista = value || [];
  const [texto, setTexto] = useState(lista.join(", "));
  // Cambio venido de AFUERA (sugerencia de IA, otro elemento): se adopta. Se
  // compara la LISTA, no el texto, para no pisar la coma que se está tecleando.
  useEffect(() => {
    const externo = (value || []).join(", ");
    if (parseTagList(texto).join(", ") !== externo) setTexto(externo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div>
      <div className="flex items-center justify-between">
        <Label htmlFor="node-tags">Tecnologías / etiquetas</Label>
        {children}
      </div>
      <Input
        id="node-tags"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          onChange(parseTagList(e.target.value));
        }}
        placeholder="Angular, PostgreSQL, Kafka…"
      />
      {/* Se muestra cómo quedó la lista: separar por coma es la única regla, y
          verla evita el «¿lo tomó como una etiqueta o como dos?». */}
      {lista.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {lista.map((t) => (
            <span key={t} className="rounded-full border bg-muted px-2 py-0.5 text-2xs text-muted-foreground">
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Campo «Referencias» (metadatos de la caja): dónde vive de verdad el elemento
 * —repositorio, wiki, tablero, dueño—. Lo escribe casi siempre el agente por
 * MCP; esta ficha es la red para corregir a mano una url mal puesta.
 *
 * Todo lo que DECIDE (validar, deduplicar por clave, qué url es enlazable) vive
 * en `src/lib/element-metadata.ts`: acá sólo se orquesta. En particular
 * `esEnlaceExterno` es la frontera de seguridad — un metadato lo escribe un
 * agente y termina en un `href`, así que `javascript:`/`data:`/`file://` se
 * muestran como texto y nunca como enlace.
 */
/**
 * Una FILA de la tabla de referencias. Tiene texto propio a propósito: si el
 * valor se guardara en cada tecla, un `numero` a medio escribir («2» camino a
 * «24») o una url incompleta se rechazarían mientras se teclea y el campo
 * quedaría pegado. Acá se escribe libre, la fila muestra por qué no vale, y el
 * modelo sólo recibe el último valor VÁLIDO — que es también lo que sobrevive a
 * recargar, porque `normalizarLista` descarta al abrir lo que no cumple su tipo.
 */
const MetadataRow: React.FC<{
  m: ElementMetadata;
  indice: number;
  total: number;
  onPatch: (parche: Partial<ElementMetadata>) => void;
  onMover: (desde: number, hasta: number) => void;
  onQuitar: () => void;
}> = ({ m, indice, total, onPatch, onMover, onQuitar }) => {
  const [texto, setTexto] = useState(m.valor);
  // Cambio venido de AFUERA (otro elemento, el agente): se adopta.
  useEffect(() => setTexto(m.valor), [m.valor, m.clave]);
  const tipo: MetadataTipo = m.tipo ?? "texto";
  // La fila entera, no (texto, tipo): así no hay url heredada que olvidar, que
  // es exactamente el bug que marcaba en rojo un metadato válido (#253).
  const problema = problemaDeValorEditado(m, texto);
  const enlace = enlaceDe({ ...m, valor: texto });

  // Un booleano no se teclea: la casilla es el único valor posible y así no hay
  // forma de escribir «quizás».
  const esBool = tipo === "booleano";
  const marcado = ["true", "sí", "si"].includes(texto.trim().toLowerCase());

  const escribir = (v: string) => {
    setTexto(v);
    if (!problemaDeValorEditado(m, v)) onPatch({ valor: v });
  };

  return (
    <>
      <tr className="border-t align-top">
        <td className="w-40 p-0">
          <Input
            value={m.clave}
            onChange={(e) => onPatch({ clave: e.target.value })}
            className="h-8 rounded-none border-0 bg-transparent px-2 text-xs focus-visible:ring-1"
            placeholder="propiedad"
          />
        </td>
        <td className="w-24 border-l p-0">
          <Select value={tipo} onValueChange={(v) => onPatch({ tipo: v as MetadataTipo })}>
            <SelectTrigger className="h-8 rounded-none border-0 bg-transparent px-2 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METADATA_TIPOS.map((t) => (
                <SelectItem key={t.value} value={t.value} className="text-xs">
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </td>
        <td className="border-l p-0">
          <div className="flex items-center gap-1 px-1">
            {esBool ? (
              <input
                type="checkbox"
                checked={marcado}
                onChange={(e) => escribir(e.target.checked ? "true" : "false")}
                className="mx-1 h-3.5 w-3.5 accent-primary"
                title={marcado ? "Sí" : "No"}
              />
            ) : (
              <Input
                value={texto}
                onChange={(e) => escribir(e.target.value)}
                type={tipo === "fecha" ? "date" : "text"}
                className="h-8 rounded-none border-0 bg-transparent px-1 text-xs focus-visible:ring-1"
                placeholder={tipo === "url" ? "https://…" : tipo === "numero" ? "24" : "valor"}
              />
            )}
            {/* El enlace se ABRE desde acá; la celda sigue siendo editable. La
                frontera es `enlaceDe`: sólo http(s) llega a un href. */}
            {enlace && (
              <a
                href={enlace}
                target="_blank"
                rel="noreferrer"
                title={enlace}
                className="shrink-0 rounded p-1 text-primary hover:bg-primary/10"
              >
                <Link2 className="h-3 w-3" />
              </a>
            )}
          </div>
        </td>
        <td className="w-18 border-l p-0">
          <div className="flex items-center justify-end gap-0.5 px-1">
            <button
              type="button"
              title="Subir"
              disabled={indice === 0}
              onClick={() => onMover(indice, indice - 1)}
              className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
            >
              <ChevronUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Bajar"
              disabled={indice === total - 1}
              onClick={() => onMover(indice, indice + 1)}
              className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
            >
              <ChevronDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              title={`Quitar "${m.clave}"`}
              onClick={onQuitar}
              className="rounded p-1 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </td>
      </tr>
      {problema && (
        <tr>
          <td colSpan={4} className="border-t bg-destructive/5 px-2 py-1 text-2xs text-destructive">
            {problema}
          </td>
        </tr>
      )}
    </>
  );
};

const MetadataField: React.FC<{
  value?: ElementMetadata[];
  /** Tipo del elemento: decide qué propiedades se sugieren (#643). */
  tipoElemento?: string;
  onChange: (lista: ElementMetadata[] | undefined) => void;
}> = ({ value, tipoElemento, onChange }) => {
  const lista = value ?? [];
  const [clave, setClave] = useState("");
  const [valor, setValor] = useState("");
  const [tipo, setTipo] = useState<MetadataTipo>("texto");
  const [error, setError] = useState<string | null>(null);
  // Lo que le falta a ESTA caja según su tipo (#643): a una base de datos no se
  // le propone `repo`, y lo que ya está no se vuelve a proponer.
  const sugeridas = useMemo(
    () => propiedadesSugeridas(lista, perfilDeTipo(tipoElemento)),
    [lista, tipoElemento]
  );
  const proxima = sugeridas[0];
  // Con la clave vacía, el tipo de la fila de alta sigue a la sugerencia: así
  // Enter sobre el placeholder no guarda un puerto como texto.
  const tipoAlta: MetadataTipo = !clave.trim() && proxima ? proxima.tipo : tipo;

  const elegirSugerida = (p: PropiedadCanonica) => {
    setClave(p.clave);
    setTipo(p.tipo);
    setError(null);
  };

  const agregar = () => {
    const entrada: ElementMetadata = { clave: clave.trim() || proxima?.clave || "", valor, tipo: tipoAlta };
    const problema = validarMetadata(entrada);
    if (problema) return setError(problema);
    try {
      onChange(upsertMetadata(lista, entrada));
    } catch (e) {
      return setError(e instanceof Error ? e.message : String(e));
    }
    setClave("");
    setValor("");
    setTipo("texto");
    setError(null);
  };

  /**
   * Cambio de una fila. Se reescribe EN SU POSICIÓN (no `upsertMetadata`, que
   * cotejaría por clave y movería la fila al renombrarla) y una clave repetida
   * se marca en vez de fusionar filas a mitad del tecleo.
   */
  const parchear = (i: number, parche: Partial<ElementMetadata>) => {
    const siguiente = lista.map((m, j) => (j === i ? { ...m, ...parche } : m));
    onChange(siguiente);
  };

  const quitar = (k: string) => {
    const quedan = quitarMetadata(lista, [k]);
    onChange(quedan.length ? quedan : undefined);
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <Label htmlFor="meta-clave">Referencias</Label>
        <span className="text-2xs text-muted-foreground">
          {lista.length}/{MAX_METADATA_POR_CAJA}
        </span>
      </div>
      <p className="mb-1.5 mt-0.5 text-xs text-muted-foreground">
        Propiedades de la caja: dónde vive (repo, wiki, tablero, dueño) y los datos que la
        enriquecen. El tipo decide cómo se valida el valor; las urls http(s) se abren en el
        navegador.
      </p>

      <div className="overflow-hidden rounded-md border">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead>
            <tr className="bg-muted/60 text-left text-2xs uppercase tracking-wide text-muted-foreground">
              <th className="w-40 px-2 py-1 font-medium">Propiedad</th>
              <th className="w-24 border-l px-2 py-1 font-medium">Tipo</th>
              <th className="border-l px-2 py-1 font-medium">Valor</th>
              <th className="w-18 border-l px-2 py-1" />
            </tr>
          </thead>
          <tbody>
            {lista.map((m, i) => (
              <MetadataRow
                key={`${m.clave}-${i}`}
                m={m}
                indice={i}
                total={lista.length}
                onPatch={(parche) => parchear(i, parche)}
                onMover={(desde, hasta) => onChange(moverMetadata(lista, desde, hasta))}
                onQuitar={() => quitar(m.clave)}
              />
            ))}
            {/* Fila de alta: siempre visible al pie, como en un panel de propiedades. */}
            <tr className="border-t bg-muted/20 align-top">
              <td className="w-40 p-0">
                <Input
                  id="meta-clave"
                  value={clave}
                  onChange={(e) => setClave(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && agregar()}
                  placeholder={proxima?.clave ?? "propiedad"}
                  className="h-8 rounded-none border-0 bg-transparent px-2 text-xs focus-visible:ring-1"
                />
              </td>
              <td className="w-24 border-l p-0">
                <Select value={tipoAlta} onValueChange={(v) => setTipo(v as MetadataTipo)}>
                  <SelectTrigger className="h-8 rounded-none border-0 bg-transparent px-2 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {METADATA_TIPOS.map((t) => (
                      <SelectItem key={t.value} value={t.value} className="text-xs">
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
              <td className="border-l p-0">
                <Input
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && agregar()}
                  type={tipoAlta === "fecha" ? "date" : "text"}
                  placeholder={
                    tipoAlta === "url"
                      ? "https://github.com/acme/pagos-svc"
                      : tipoAlta === "numero"
                        ? "5432"
                        : `valor o "${VALOR_PENDIENTE}"`
                  }
                  className="h-8 rounded-none border-0 bg-transparent px-2 text-xs focus-visible:ring-1"
                />
              </td>
              <td className="w-18 border-l p-0">
                <div className="flex justify-end px-1">
                  <IconAction
                    type="button"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={agregar}
                    label={accion("agregar", "metadato")}
                    icon={<Plus className="h-3.5 w-3.5" />}
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      {sugeridas.length > 0 && lista.length < MAX_METADATA_POR_CAJA && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="text-2xs text-muted-foreground">Sugeridas para este tipo:</span>
          {sugeridas.map((p) => (
            <button
              key={p.clave}
              type="button"
              title={`${p.tipo}${p.obligatoria ? " · obligatoria" : ""}: ${p.porQue}`}
              onClick={() => elegirSugerida(p)}
              className={cn(
                "rounded-full border px-2 py-0.5 text-2xs hover:bg-muted",
                p.obligatoria ? "border-primary/50 text-foreground" : "text-muted-foreground"
              )}
            >
              + {p.clave}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const ColorField: React.FC<{
  label: string;
  value?: string;
  onChange: (c?: string) => void;
}> = ({ label, value, onChange }) => (
  <div>
    <Label>{label}</Label>
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      {COLOR_PRESETS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          style={{ backgroundColor: c }}
          title={c}
          className={cn(
            "h-6 w-6 rounded-full border border-black/10 transition hover:scale-110",
            value === c && "ring-2 ring-blue-500 ring-offset-1"
          )}
        />
      ))}
      {/* Selector libre */}
      <label
        className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-black/10"
        title="Color personalizado"
        style={value && !COLOR_PRESETS.includes(value) ? { backgroundColor: value } : undefined}
      >
        <input
          type="color"
          value={value || "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
          className="absolute -left-1 -top-1 h-8 w-8 cursor-pointer p-0 opacity-0"
        />
        {!(value && !COLOR_PRESETS.includes(value)) && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-2xs text-gray-500">
            +
          </span>
        )}
      </label>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => onChange(undefined)}
        >
          Restablecer
        </Button>
      )}
    </div>
  </div>
);

/** Botón de dos estados del bloque «Estilo» (negrita, alineación…). */
const EstiloToggle: React.FC<{
  activo: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ activo, title, onClick, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={activo}
    onClick={onClick}
    className={cn(
      "flex h-7 w-7 items-center justify-center rounded border transition",
      activo ? "border-blue-500 bg-blue-500/10 text-blue-600" : "border-input hover:bg-accent"
    )}
  >
    {children}
  </button>
);

/**
 * Bloque «Estilo» de la ficha: cómo se DIBUJA la caja cuando lo que decidió la
 * notación no alcanza —un nombre largo que no entra, una caja que hay que
 * resaltar en la lámina del cliente—.
 *
 * Cada control apaga su propio valor al volver a pulsarlo, y lo que queda
 * vacío no se guarda: así «restablecer» no es un botón aparte y la caja vuelve
 * sola al estilo de su tipo. Los colores de fondo y borde viven acá y, al
 * tocarlos, limpian los campos sueltos que traía el proyecto (`color`,
 * `borderColor`) para que el estilo sea la única fuente.
 */
/**
 * El campo Tamaño (font-size). Mantiene el texto CRUDO mientras se escribe y sólo
 * normaliza (clampea a [8,72]) al salir del campo o con Enter. Clampear en cada
 * tecla pisaba lo tecleado —un dígito intermedio < 8 se volvía 8 al instante— y no
 * dejaba escribir un valor (#413). Vacío al salir → `undefined`: la caja vuelve al
 * tamaño de su tipo.
 */
const TamanoInput: React.FC<{
  value?: number;
  onCommit: (n: number | undefined) => void;
}> = ({ value, onCommit }) => {
  const [texto, setTexto] = useState(value != null ? String(value) : "");
  // Re-sembrar cuando cambia el elemento seleccionado o se restablece el estilo.
  useEffect(() => setTexto(value != null ? String(value) : ""), [value]);

  const confirmar = () => {
    const n = clampTamano(texto);
    onCommit(n);
    setTexto(n != null ? String(n) : ""); // refleja lo ya normalizado
  };

  return (
    <div className="mt-1 flex items-center gap-1">
      <Input
        type="number"
        min={TAMANO_MIN}
        max={TAMANO_MAX}
        placeholder="auto"
        className="h-8 w-20"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <span className="text-xs text-muted-foreground">px</span>
    </div>
  );
};

/**
 * Icono de TECNOLOGÍA de la caja (spec 025): buscador sobre el catálogo,
 * categorías, cuadrícula con vista previa y «Quitar». Escribe `draft.icono`;
 * sin icono la caja dibuja el de su tipo.
 */
const IconoField: React.FC<{
  value?: string;
  tipo: string;
  /** Tecnologías de la caja: de ahí sale el logo que se sugiere (#643). */
  tags?: string[] | null;
  onChange: (icono: string | undefined) => void;
}> = ({ value, tipo, tags, onChange }) => {
  const [consulta, setConsulta] = useState("");
  const [categoria, setCategoria] = useState<string | undefined>(undefined);
  const [abierto, setAbierto] = useState(false);
  const actual = iconoDeCatalogo(value);
  // Sugerencia, nunca automático: un icono puesto a mano no se pisa.
  const sugerido = useMemo(() => iconoDeCatalogo(iconoPorTecnologia(tags)), [tags]);
  const resultados = useMemo(() => buscarIconos(consulta, categoria).slice(0, 48), [consulta, categoria]);
  const Fallback = iconForType(tipo);
  return (
    <div className="rounded-md border p-3">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold">Icono</Label>
        <div className="flex items-center gap-1">
          {value && (
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onChange(undefined)}>
              Quitar
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => setAbierto((a) => !a)}>
            {abierto ? "Cerrar" : "Elegir…"}
          </Button>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <span className="flex h-7 w-7 items-center justify-center rounded border">
          <IconoDeElemento icono={value} Fallback={Fallback} fondo className="h-6 w-6" />
        </span>
        <span className="text-muted-foreground">
          {actual ? `${actual.nombre} · ${actual.categoria}` : value ? `«${value}» no está en el catálogo: se dibuja el icono del tipo` : "El icono del tipo. Elegí el logo de la tecnología si la caja es una."}
        </span>
      </div>
      {sugerido && sugerido.id !== value && (
        <button
          type="button"
          onClick={() => onChange(sugerido.id)}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-primary/50 px-2 py-0.5 text-xs hover:bg-primary/10"
          title="Sale de «Tecnologías / etiquetas»"
        >
          <IconoDeElemento icono={sugerido.id} Fallback={Fallback} className="h-4 w-4" />
          Usar {sugerido.nombre}
        </button>
      )}
      {abierto && (
        <div className="mt-3 space-y-2">
          <Input
            placeholder="Buscar: postgres, kafka, nube, slack…"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            autoFocus
          />
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setCategoria(undefined)}
              className={cn("rounded-full border px-2 py-0.5 text-2xs", !categoria && "border-primary bg-primary/10")}
            >
              Todas
            </button>
            {CATEGORIAS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoria(categoria === c.id ? undefined : c.id)}
                className={cn("rounded-full border px-2 py-0.5 text-2xs", categoria === c.id && "border-primary bg-primary/10")}
              >
                {c.label}
              </button>
            ))}
          </div>
          {resultados.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nada coincide. Probá otro nombre o un genérico (nube, servidor, base de datos).</p>
          ) : (
            <div className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto">
              {resultados.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  title={`${i.nombre} · ${i.categoria} · ${i.licencia}`}
                  onClick={() => {
                    onChange(i.id);
                    setAbierto(false);
                  }}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded border p-1.5 hover:bg-accent/20",
                    value === i.id && "border-primary bg-primary/10"
                  )}
                >
                  <IconoDeElemento icono={i.id} Fallback={Fallback} className="h-6 w-6" />
                  <span className="w-full truncate text-center text-2xs">{i.nombre}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const EstiloField: React.FC<{
  value?: ElementStyle;
  /** Colores sueltos del proyecto guardado, que este bloque reemplaza. */
  legado: { color?: string; borderColor?: string };
  /**
   * Recibe el PARCHE (o `null` para borrar todo el estilo), no el estilo
   * entero. Dos controles pulsados antes de que React repinte compartían el
   * mismo `value` y el segundo pisaba al primero: se vio en la app, negrita +
   * alinear a la derecha dejaba sólo lo último. Con el parche, el que aplica es
   * el `setDraft` del padre, que sí ve el estado vigente.
   */
  onChange: (parche: Partial<ElementStyle> | null, limpiarLegado: boolean) => void;
}> = ({ value, legado, onChange }) => {
  const estilo = value ?? {};
  const set = (parche: Partial<ElementStyle>, limpiarLegado = false) =>
    onChange(parche, limpiarLegado);
  /** Un valor que ya está puesto se quita al volver a elegirlo. */
  const alternar = <K extends keyof ElementStyle>(clave: K, valor: ElementStyle[K]) =>
    set({ [clave]: estilo[clave] === valor ? undefined : valor } as Partial<ElementStyle>);

  const fuenteActual = FUENTES.find((f) => f.css === (estilo.fuente ?? ""))?.id ?? "heredada";
  const horizontales: { id: AlineacionH; label: string; Icon: typeof AlignLeft }[] = [
    { id: "izquierda", label: "Alinear a la izquierda", Icon: AlignLeft },
    { id: "centro", label: "Centrar", Icon: AlignCenter },
    { id: "derecha", label: "Alinear a la derecha", Icon: AlignRight },
  ];
  const verticales: { id: AlineacionV; label: string; Icon: typeof AlignLeft }[] = [
    { id: "arriba", label: "Arriba", Icon: AlignVerticalJustifyStart },
    { id: "medio", label: "Al medio", Icon: AlignVerticalJustifyCenter },
    { id: "abajo", label: "Abajo", Icon: AlignVerticalJustifyEnd },
  ];

  return (
    <div className="rounded-md border p-3">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold">Estilo</Label>
        {!!value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => onChange(null, false)}
          >
            Restablecer
          </Button>
        )}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Lo que no toques lo sigue decidiendo la notación. Con una letra grande el nombre puede
        no entrar: la caja no crece sola, se agranda con el tirador de su esquina.
      </p>

      <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-2">
        <div>
          <Label className="text-xs">Fuente</Label>
          <Select
            value={fuenteActual}
            onValueChange={(id) =>
              set({ fuente: FUENTES.find((f) => f.id === id)?.css || undefined })
            }
          >
            <SelectTrigger className="mt-1 h-8">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FUENTES.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Tamaño</Label>
          <TamanoInput value={estilo.tamano} onCommit={(n) => set({ tamano: n })} />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <EstiloToggle
            // Sin estilo propio el nombre ya se pinta en negrita: el botón nace
            // encendido y lo que hace es APAGARLA (y eso sí se guarda).
            activo={estilo.negrita !== false}
            title="Negrita"
            onClick={() => set({ negrita: estilo.negrita === false ? undefined : false })}
          >
            <Bold className="h-3.5 w-3.5" />
          </EstiloToggle>
          <EstiloToggle
            activo={!!estilo.cursiva}
            title="Cursiva"
            onClick={() => set({ cursiva: !estilo.cursiva })}
          >
            <Italic className="h-3.5 w-3.5" />
          </EstiloToggle>
          <EstiloToggle
            activo={!!estilo.subrayado}
            title="Subrayado"
            onClick={() => set({ subrayado: !estilo.subrayado })}
          >
            <Underline className="h-3.5 w-3.5" />
          </EstiloToggle>
        </div>
        <div className="flex items-center gap-1">
          {horizontales.map(({ id, label, Icon }) => (
            <EstiloToggle
              key={id}
              activo={estilo.alineacion === id}
              title={label}
              onClick={() => alternar("alineacion", id)}
            >
              <Icon className="h-3.5 w-3.5" />
            </EstiloToggle>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {verticales.map(({ id, label, Icon }) => (
            <EstiloToggle
              key={id}
              activo={estilo.alineacionVertical === id}
              title={label}
              onClick={() => alternar("alineacionVertical", id)}
            >
              <Icon className="h-3.5 w-3.5" />
            </EstiloToggle>
          ))}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        <ColorField
          label="Color de letra"
          value={estilo.colorTexto}
          onChange={(c) => set({ colorTexto: c })}
        />
        <ColorField
          label="Color de fondo"
          value={estilo.fondo ?? legado.color}
          onChange={(c) => set({ fondo: c }, true)}
        />
        <ColorField
          label="Color de borde"
          value={estilo.borde ?? legado.borderColor}
          onChange={(c) => set({ borde: c }, true)}
        />
      </div>
    </div>
  );
};

/**
 * El fragmento del documento que sostiene esta caja. La cita («Fuente:
 * docs/pagos.md:36») venía siendo un puntero a un archivo que la app no tiene:
 * quien revisaba sin el repo delante leía un nombre y nada más (feature 012).
 *
 * Los tres desenlaces son los de `resolveCita` y ninguno miente: sin cita de
 * archivo no se dibuja nada, con el documento ausente se dice que falta, y con
 * el documento adjunto se muestran las líneas citadas con su contexto.
 */
/**
 * Campo «Adjuntos»: el material con el que se CONSTRUYE la caja (contrato,
 * ejemplo, decisión). Distinto de «Referencias», que dice dónde vive, y de la
 * fuente citada, que dice de dónde salió el modelo.
 *
 * Todo lo que decide —tope, recorte, tipo, unicidad del nombre— vive en
 * `src/lib/element-docs.ts`; acá sólo se orquesta y se AVISA del recorte, que
 * es lo que no puede quedar escondido.
 */
const AdjuntosField: React.FC<{
  value?: ElementDoc[];
  onChange: (lista: ElementDoc[] | undefined) => void;
}> = ({ value, onChange }) => {
  const lista = value ?? [];
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [cargando, setCargando] = useState(false);
  const [viendo, setViendo] = useState<string | null>(null);

  const agregar = async (files: FileList | null) => {
    if (!files?.length) return;
    setCargando(true);
    let acumulado = lista;
    try {
      for (const file of Array.from(files)) {
        try {
          const texto = await extractFileText(file);
          acumulado = attachElementDoc(acumulado, {
            nombre: file.name,
            texto,
            bytes: file.size,
            origen: "adjuntado en la ficha",
          });
          const doc = acumulado.find((d) => d.nombre === file.name);
          if (doc?.truncado)
            toast({
              title: `«${file.name}» se recortó`,
              description: `Se guardaron los primeros ${MAX_TEXTO_DOC.toLocaleString()} caracteres. El original sigue siendo tuyo.`,
            });
        } catch (e: any) {
          toast({
            variant: "destructive",
            title: `No pude adjuntar «${file.name}»`,
            description: String(e?.message ?? e),
          });
        }
      }
      onChange(acumulado.length ? acumulado : undefined);
    } finally {
      setCargando(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const quitar = (nombre: string) => {
    const quedan = removeElementDoc(lista, nombre);
    onChange(quedan.length ? quedan : undefined);
    if (viendo === nombre) setViendo(null);
  };

  const abierto = lista.find((d) => d.nombre === viendo);

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void agregar(e.dataTransfer.files);
      }}
    >
      <div className="flex items-center justify-between">
        <Label htmlFor="adjunto-file">Adjuntos</Label>
        <span className="text-2xs text-muted-foreground">
          {lista.length}/{MAX_DOCS_POR_CAJA}
        </span>
      </div>
      <p className="mb-1.5 mt-0.5 text-xs text-muted-foreground">
        El material con el que se construye esta caja: contrato OpenAPI, ejemplo JSON, la
        decisión en Markdown, el texto del PDF. Viaja dentro del proyecto y quien la implemente
        —persona o agente— lo lee sin salir del diagrama.
      </p>

      {lista.length > 0 && (
        <div className="overflow-hidden rounded-md border">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-muted/60 text-left text-2xs uppercase tracking-wide text-muted-foreground">
                <th className="px-2 py-1 font-medium">Adjunto</th>
                <th className="w-24 border-l px-2 py-1 font-medium">Tipo</th>
                <th className="w-28 border-l px-2 py-1 font-medium">Tamaño</th>
                <th className="w-18 border-l px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {lista.map((d) => (
                <tr key={d.nombre} className="border-t align-top">
                  <td className="truncate px-2 py-1" title={d.nombre}>
                    {d.nombre}
                    {d.truncado && (
                      <span className="ml-1 text-2xs text-amber-600 dark:text-amber-400">
                        (recortado)
                      </span>
                    )}
                  </td>
                  <td className="border-l px-2 py-1">{d.tipo}</td>
                  <td className="border-l px-2 py-1">{(d.bytes / 1024).toFixed(1)} kB</td>
                  <td className="border-l p-0">
                    <div className="flex justify-end gap-0.5 px-1">
                      <IconAction
                        type="button"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => setViendo(viendo === d.nombre ? null : d.nombre)}
                        label={accion("abrir", "adjunto")}
                        icon={<Eye className="h-3.5 w-3.5" />}
                      />
                      <IconAction
                        type="button"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => quitar(d.nombre)}
                        label={accion("quitar", "adjunto")}
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {abierto && (
        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap wrap-break-word rounded-md border bg-muted/40 p-2 text-xs leading-relaxed text-foreground/80">
          {abierto.texto || "(sin texto extraído: es material binario)"}
        </pre>
      )}

      <div className="mt-2 flex items-center gap-2">
        <input
          id="adjunto-file"
          ref={fileRef}
          type="file"
          multiple
          accept={ACCEPTED_REFERENCE_TYPES}
          className="hidden"
          onChange={(e) => void agregar(e.target.files)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={cargando || lista.length >= MAX_DOCS_POR_CAJA}
          onClick={() => fileRef.current?.click()}
        >
          <Paperclip className="mr-1.5 h-3.5 w-3.5" />
          {cargando ? "Leyendo…" : accion("agregar", "adjunto")}
        </Button>
        <span className="text-2xs text-muted-foreground">o soltá los archivos acá</span>
      </div>
    </div>
  );
};

const FuenteCitada: React.FC<{ cita?: string; docs: SourceDoc[] }> = ({ cita, docs }) => {
  const resuelta = useMemo(() => resolveCita(docs, cita), [docs, cita]);
  if (!cita || resuelta.estado === "sin-cita") return null;
  return (
    <div className="mt-2 rounded-md border border-border bg-muted/40 p-2">
      <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
        <FileText className="h-3.5 w-3.5" />
        <span className="truncate">{cita}</span>
      </div>
      {resuelta.estado === "falta" ? (
        <p className="text-xs text-muted-foreground">
          El documento no está adjunto al proyecto: la cita no se puede abrir desde acá.
        </p>
      ) : (
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap wrap-break-word text-xs leading-relaxed text-foreground/80">
          {resuelta.fragmento}
        </pre>
      )}
    </div>
  );
};

const EditNodeDialog: React.FC<{
  node: DesignerNode | null;
  /** Todos los nodos del lienzo: resuelven el nombre de las entradas/salidas de
   * cada paso de la spec (que se guardan por id). */
  nodes: Map<string, DesignerNode>;
  /** Todas las aristas: de acá salen los vecinos que el picker de flujo ofrece. */
  links: Map<string, DesignerLink>;
  /** Tipos de elemento de la notación activa (para el Select de tipo). */
  elementTypes: string[];
  /** Notación de la vista: dirige las sugerencias de IA (tipos, rol, nombres). */
  notation: NotationId;
  /** Vistas que se pueden embeber como subproceso (todas menos la actual). */
  subViews: { id: string; name: string }[];
  /** Abre (entra a) la vista embebida. */
  onOpenSubView: (viewId: string) => void;
  /** Crea una nueva vista para embeber y devuelve su id (sin activarla). */
  onCreateSubView: (name: string) => string | null;
  /** Contexto de referencia del proyecto (documentos subidos) para la IA. */
  referencia: string;
  /** Documentos fuente del proyecto: resuelven la cita de la caja (feature 012). */
  sourceDocs: SourceDoc[];
  onClose: () => void;
  /** Autoguardado: llega el PARCHE (sólo los campos editados) del elemento `id`. */
  onSave: (id: string, cambios: Partial<DesignerNode>) => void;
  onCreateNext: (fromNode: DesignerNode, sug: { tipo: string; nombre: string; relacion: string }) => void;
  /** Nombre del proyecto: contexto del chat con el agente externo (feature 020). */
  projectName?: string;
  /** Enfoca en el lienzo la caja de una entrada/salida de la spec (#617). */
  onEnfocar?: (id: string) => void;
  /** ¿Hay foco activo? Lo consulta Escape para no cerrar la ficha con él. */
  focoActivo?: () => boolean;
  /** Ruta base de las fuentes del proyecto en esta máquina (#670). */
  rutaBase?: string;
}> = ({ node, nodes, links, elementTypes, notation, subViews, onOpenSubView, onCreateSubView, referencia, sourceDocs, onClose, onSave, onCreateNext, projectName, onEnfocar, focoActivo, rutaBase }) => {
  // El chat con un agente externo y el botón de entrega dependen de capacidades
  // distintas del host: el CLI y el servidor MCP corren hoy en el proceso main, y
  // una edición web puede tener uno sin el otro.
  // El chat también levanta el servidor MCP para que el agente lea la ficha.
  const host = capacidadesHost();
  const puedeChatear = host.chatCli && host.mcpServidor;
  const puedeEntregar = host.mcpServidor;
  const [draft, setDraft] = useState<DesignerNode | null>(null);
  const { run, busy } = useAi();
  const { toast } = useToast();
  // Ficha abierta → foco publicado al MCP (feature 019). El nombre de la vista
  // sale del contexto: la ficha no sabe en qué pestaña vive y el agente externo
  // necesita las dos cosas para encontrar la caja.
  const { setFocus, views: vistasDelProyecto, activeViewId: vistaActivaId, vinculos, setVinculos } = useViews();
  const vistaActivaNombre = vistasDelProyecto.find((v) => v.id === vistaActivaId)?.name ?? "Modelo";

  // Nombre de cualquier caja por su id, para los chips y el markdown de la spec.
  const resolveNodeName = useCallback((id: string) => nodes.get(id)?.nombre ?? id, [nodes]);
  // Vecinos de ESTA caja: entrantes = quién la llama (aristas → node); salientes =
  // a quién llama (aristas node →). Es lo único que el picker de flujo ofrece: la
  // spec describe conexiones que ya existen en el lienzo, no las inventa. Se
  // deduplica por id (varias aristas al mismo vecino cuentan una vez) y se ignora
  // el bucle a sí mismo.
  const flujoVecinos = useMemo(() => {
    const id = node?.id;
    if (!id) return { entrantes: [], salientes: [] };
    const entrantes = new Map<string, string>();
    const salientes = new Map<string, string>();
    for (const l of links.values()) {
      if (l.targetId === id && l.sourceId !== id) entrantes.set(l.sourceId, resolveNodeName(l.sourceId));
      if (l.sourceId === id && l.targetId !== id) salientes.set(l.targetId, resolveNodeName(l.targetId));
    }
    const aLista = (m: Map<string, string>) => [...m].map(([id, nombre]) => ({ id, nombre }));
    return { entrantes: aLista(entrantes), salientes: aLista(salientes) };
  }, [node?.id, links, resolveNodeName]);
  // Campo cuya sugerencia se está ejecutando: sólo ESE botón muestra el spinner.
  const [busyField, setBusyField] = useState<string | null>(null);
  // Tab visible. Vive FUERA del borrador a propósito: al saltar de un elemento
  // a otro sin cerrar la ficha se sigue viendo el mismo tab (si se reiniciara,
  // revisar la spec de cinco cajas obligaría a volver a entrar cinco veces).
  const [tab, setTab] = useState<"elemento" | "spec" | "agente">("elemento");
  // Borrador de spec propuesto por la IA, en espera de «Aplicar»/«Descartar».
  // Nunca se escribe solo: pisar lo que el usuario redactó a mano sería el peor
  // resultado posible de un botón de sugerencia.
  const [specPropuesta, setSpecPropuesta] = useState<ElementSpec | null>(null);
  // Lo que había en cada campo ANTES de que la IA escribiera (#352). Es la
  // única vuelta atrás que funciona con la ficha abierta: el ⌘Z del lienzo se
  // corta cuando el foco está en un input y el autoguardado repone el borrador.
  const [previos, setPrevios] = useState<PreviosIA>(SIN_PREVIOS);
  /**
   * Ancho de la ficha (#187). Arranca en lo que el usuario dejó elegido: una
   * ficha que vuelve a los 448 px en cada sesión obliga a re-ensancharla cada
   * vez que se trabaja una spec. El catálogo y los topes están en `panel-size.ts`.
   */
  const [ancho, setAncho] = useState<InspectorWidthId>("normal");
  useEffect(() => {
    setAncho(readInspectorWidth(window.localStorage.getItem(INSPECTOR_WIDTH_KEY)));
  }, []);
  const ciclarAncho = () => {
    const siguiente = nextInspectorWidth(ancho);
    setAncho(siguiente);
    try {
      window.localStorage.setItem(INSPECTOR_WIDTH_KEY, siguiente);
    } catch {
      // Sin localStorage (modo privado) el ancho vale para esta sesión y basta.
    }
  };
  // AUTOGUARDADO: la ficha no tiene "Guardar". Cada cambio se escribe solo con
  // un rebote de 400 ms (sin él, el historial se llenaría con una entrada por
  // tecla) y lo pendiente se vacía al cerrar o al saltar a otro elemento. La
  // vuelta atrás es Deshacer (⌘/Ctrl+Z), que es la del resto del lienzo.
  // Se guarda el DIFF (ver inspector-draft.ts): si el nodo se arrastró mientras
  // la ficha estaba abierta, guardar el borrador entero lo devolvería al sitio
  // que tenía al abrirla.
  const draftRef = useRef<DesignerNode | null>(null);
  draftRef.current = draft;
  const originalRef = useRef<DesignerNode | null>(null);
  const nodeRef = useRef<DesignerNode | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const flush = useCallback(() => {
    const borrador = draftRef.current;
    const original = originalRef.current;
    if (!borrador || !original || !hasDraftChanges(original, borrador)) return;
    originalRef.current = { ...borrador };
    onSaveRef.current(borrador.id, draftPatch(original, borrador));
  }, []);
  useEffect(() => {
    // El mismo elemento re-renderizado (p. ej. por el propio autoguardado o por
    // un arrastre) NO reinicia el borrador: eso descartaría lo que se está
    // tecleando. Sólo se reinicia al cambiar de elemento o al cerrar.
    if (node && nodeRef.current && node.id === nodeRef.current.id) {
      nodeRef.current = node;
      // Cambios hechos desde AFUERA con la ficha abierta (un agente por
      // `set_view_element_spec` o `update_view_element`, #643): se adopta todo
      // campo que el humano no tocó en el borrador. Si no, la ficha seguiría
      // mostrando lo viejo y el próximo autoguardado pisaría lo del agente.
      const original = originalRef.current;
      const borrador = draftRef.current;
      const adoptado = original && borrador ? adoptarExternos(original, borrador, node) : null;
      if (adoptado) {
        originalRef.current = adoptado.original;
        draftRef.current = adoptado.borrador;
        setDraft(adoptado.borrador);
      }
      return;
    }
    flush();
    nodeRef.current = node;
    originalRef.current = node ? { ...node } : null;
    setDraft(node ? { ...node } : null);
    // Otro elemento: lo anotado era de la caja anterior y ya no aplica.
    setPrevios(SIN_PREVIOS);
  }, [node, flush]);
  useEffect(() => {
    if (!draft || !originalRef.current || draft.id !== originalRef.current.id) return;
    if (!hasDraftChanges(originalRef.current, draft)) return;
    const t = setTimeout(flush, 400);
    return () => clearTimeout(t);
  }, [draft, flush]);
  // Publica qué caja está abierta (y en qué tab); al cerrar, o al desmontar la
  // ficha, el foco se va: un agente que lea «ficha abierta» con la ficha cerrada
  // escribiría sobre una caja que el humano ya no mira. Se sigue el nombre del
  // NODO (no del borrador) para no republicar por tecla.
  useEffect(() => {
    if (!node) {
      setFocus(null);
      return;
    }
    setFocus({
      viewId: vistaActivaId,
      viewName: vistaActivaNombre,
      elementId: node.id,
      elementName: node.nombre,
      tab,
    });
    // Dependencias por PRIMITIVOS: el autoguardado devuelve un `node` nuevo tras
    // cada edición y por identidad republicaría el foco en cada rebote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node?.id, node?.nombre, tab, vistaActivaId, vistaActivaNombre, setFocus]);
  useEffect(() => () => setFocus(null), [setFocus]);

  /**
   * «Enviar al agente» (feature 019): la app no puede abrir Claude Code ni
   * empujarle un prompt, así que el tope es dejar todo listo en un clic:
   * servidor MCP encendido (con el puerto que el humano eligió en Ajustes) y
   * el prompt de entrega en el portapapeles.
   */
  const enviarAlAgente = async () => {
    const electron = hostBridge();
    const actual = draftRef.current;
    if (!actual) return;
    if (!electron?.mcpServerStatus || !electron.mcpServerStart) {
      toast({ title: "Sólo en la app de escritorio", description: "El servidor MCP corre dentro de la app Electron." });
      return;
    }
    try {
      let estado = await electron.mcpServerStatus();
      if (!estado.running) {
        const { port } = readMcpPrefs(window.localStorage);
        const arranque = await electron.mcpServerStart(port);
        if (!arranque.running) {
          toast({ variant: "destructive", title: "No se pudo encender el servidor MCP", description: arranque.error });
          return;
        }
        // §P4 (#461): encendido para esta sesión; el auto-arranque persistente
        // lo decide el humano en Ajustes, no un botón de la ficha.
        estado = arranque;
      }
      const prompt = handoffPrompt({
        // El nombre GUARDADO (#461): el del borrador puede no existir todavía.
        elementName: nodeRef.current?.nombre ?? actual.nombre,
        viewName: vistaActivaNombre,
        url: estado.url,
        hasSpec: !isSpecEmpty(actual.spec),
        rutaBase,
      });
      await navigator.clipboard.writeText(prompt);
      toast({
        title: "Listo para el agente",
        description: `Servidor MCP activo en ${estado.url}. El prompt está en el portapapeles: pegalo en tu agente (Claude Code, Codex, Antigravity…).`,
      });
    } catch (e: any) {
      toast({ variant: "destructive", title: "No se pudo preparar la entrega", description: String(e?.message ?? e) });
    }
  };
  if (!draft) return null;

  // El tipo del nodo puede venir de OTRA notación (p. ej. diagrama BPMN/C4
  // importado por MCP abierto en una vista DDD): inclúyelo en las opciones o
  // el Select quedaría vacío al no encontrar su valor en la lista.
  const typeOptions =
    draft.tipo_elemento && !elementTypes.includes(draft.tipo_elemento)
      ? [draft.tipo_elemento, ...elementTypes]
      : elementTypes;

  // Ejecuta una sugerencia marcando su campo como ocupado (spinner localizado).
  const withField = async <T,>(field: string, fn: () => Promise<T>): Promise<T> => {
    setBusyField(field);
    try {
      return await fn();
    } finally {
      setBusyField(null);
    }
  };

  const suggestDesc = () =>
    withField("desc", async () => {
      const text = await run(describeNodeTask, {
        tipo: draft.tipo_elemento,
        nombre: draft.nombre,
        descripcion: draft.descripcion,
        referencia,
        notation,
      });
      if (text) {
        setPrevios((p) => anotarSugerencia(p, "desc", draft.descripcion, text));
        setDraft((d) => (d ? { ...d, descripcion: text } : d));
      }
    });
  const suggestName = () =>
    withField("name", async () => {
      const text = await run(suggestNameTask, { tipo: draft.tipo_elemento, descripcion: draft.descripcion, referencia, notation });
      if (text) {
        setPrevios((p) => anotarSugerencia(p, "name", draft.nombre, text));
        setDraft((d) => (d ? { ...d, nombre: text } : d));
      }
    });
  const suggestType = () =>
    withField("type", async () => {
      const t = await run(classifyTypeTask, { nombre: draft.nombre, descripcion: draft.descripcion, referencia, notation });
      if (t) {
        setPrevios((p) => anotarSugerencia(p, "type", draft.tipo_elemento, t));
        setDraft((d) => (d ? { ...d, tipo_elemento: t as DesignerNode["tipo_elemento"] } : d));
      }
    });
  const suggestTags = () =>
    withField("tags", async () => {
      const tags = await run(suggestTagsTask, {
        tipo: draft.tipo_elemento,
        nombre: draft.nombre,
        descripcion: draft.descripcion,
        referencia,
      });
      if (tags && tags.length) {
        setPrevios((p) => anotarSugerencia(p, "tags", draft.tags_tecnologia, tags));
        setDraft((d) => (d ? { ...d, tags_tecnologia: tags } : d));
      }
    });
  const suggestNext = () =>
    withField("next", async () => {
      const sug = await run(suggestNextTask, {
        tipo: draft.tipo_elemento,
        nombre: draft.nombre,
        descripcion: draft.descripcion,
        referencia,
        notation,
      });
      if (sug && sug.nombre) {
        flush(); // el nodo actual ya se guarda solo; se vacía lo pendiente antes de encadenar
        onCreateNext(draft, sug);
        onClose();
      }
    });

  /**
   * Pide un borrador de especificación. Si la ficha no tiene spec escrita se
   * aplica directo; si tiene, queda como PROPUESTA y decide el usuario (FR-024).
   * Un fallo avisa y no toca nada de lo escrito (FR-026).
   */
  const suggestSpec = () =>
    withField("spec", async () => {
      const spec = await run(suggestSpecTask, {
        tipo: draft.tipo_elemento,
        nombre: draft.nombre,
        descripcion: draft.descripcion,
        referencia,
        notation,
      });
      if (!spec) {
        toast({
          title: "Sin borrador",
          description:
            "La IA no devolvió una especificación utilizable. Lo que escribiste sigue intacto.",
          variant: "destructive",
        });
        return;
      }
      if (isSpecEmpty(draft.spec)) setDraft((d) => (d ? { ...d, spec } : d));
      else setSpecPropuesta(spec);
    });

  // Botón "Sugerir" reutilizable (IA local). Sólo gira el del campo activo; los
  // demás quedan deshabilitados mientras corre una sugerencia.
  const SugBtn = ({ field, onClick, disabled }: { field: string; onClick: () => void; disabled?: boolean }) => (
    <IconAction
      type="button"
      variant="ghost"
      className="h-7 w-7 text-ai hover:bg-ai/10 hover:text-ai"
      onClick={onClick}
      disabled={busy || disabled}
      label={accion("sugerir")}
      icon={
        busyField === field ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Sparkles className="w-4 h-4" />
        )
      }
    />
  );

  /**
   * «Deshacer sugerencia» (#352): aparece pegado al ✨ sólo si esa sugerencia
   * pisó algo, y devuelve el campo a lo que había. Se va al primer tecleo del
   * humano en ese campo: desde ahí el texto es suyo y restaurar sería el bug al
   * revés. Como escribe en el borrador, el autoguardado se lleva la vuelta
   * atrás igual que se llevó la sugerencia.
   */
  const RevertBtn = ({ field, aplicar }: { field: string; aplicar: (valor: any) => void }) => {
    if (!tieneRevert(previos, field)) return null;
    return (
      <IconAction
        type="button"
        variant="ghost"
        className="h-7 w-7"
        onClick={() => {
          aplicar(valorPrevio(previos, field));
          setPrevios((p) => olvidarSugerencia(p, field));
        }}
        label="Deshacer la sugerencia: vuelve a lo que había antes"
        icon={<Undo2 className="w-4 h-4" />}
      />
    );
  };

  /** Editar a mano vale por aceptación: deja de ofrecerse la vuelta atrás. */
  const tocado = (field: string) => setPrevios((p) => olvidarSugerencia(p, field));

  return (
    // Inspector LATERAL (no modal): sin overlay y con modal={false}, el lienzo
    // sigue visible e interactivo mientras se edita un elemento tras otro. No se
    // cierra al hacer clic fuera (onInteractOutside) para no perder el trabajo.
    <DrawerPrimitive.Root open={!!node} onOpenChange={(o) => !o && onClose()} modal={false}>
      <DrawerPrimitive.Portal>
        <DrawerPrimitive.Content
          onInteractOutside={(e) => e.preventDefault()}
          // Con foco activo, Escape sólo apaga el foco (lo hace el atajo del
          // lienzo): la ficha desde la que se enfocó queda abierta (#617).
          onEscapeKeyDown={(e) => {
            if (focoActivo?.()) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => e.preventDefault()}
          // El ancho lo decide `panel-size.ts`; acá sólo se aplica (por eso va
          // en `style` y no como clase: `55vw` no es una clase de Tailwind).
          style={{ maxWidth: inspectorMaxWidth(ancho) }}
          className="fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l bg-background shadow-xl outline-hidden transition-[max-width] duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
        >
          <div className="flex items-start justify-between border-b p-4">
            <div className="space-y-1">
              <DrawerPrimitive.Title className="flex items-center gap-2 text-lg font-semibold">
                <Edit className="w-5 h-5" /> Editar elemento
                {/* Procedencia: qué motor atenderá los botones "Sugerir". */}
                <AiProvenanceBadge className="ml-1" />
              </DrawerPrimitive.Title>
              <DrawerPrimitive.Description className="text-sm text-muted-foreground">
                Los cambios se guardan solos; cerrá cuando termines.
              </DrawerPrimitive.Description>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {/* Entregar la caja a un agente externo (feature 019). Sólo en la app
                  de escritorio: el servidor MCP corre en el proceso main. */}
              {puedeEntregar && (
                <IconAction
                  type="button"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() => void enviarAlAgente()}
                  label="Enviar al agente externo (Claude Code, Codex, Antigravity…): enciende el servidor MCP y copia el prompt"
                  icon={<Plug className="h-4 w-4" />}
                />
              )}
              {/* Ensanchar: el rótulo dice a qué ancho se PASA, no en cuál se está. */}
              <IconAction
                type="button"
                variant="ghost"
                className="h-7 w-7"
                onClick={ciclarAncho}
                label={`Ancho de la ficha: pasar a ${
                  INSPECTOR_WIDTHS.find((w) => w.id === nextInspectorWidth(ancho))?.label
                }`}
                icon={<ChevronsLeftRight className="h-4 w-4" />}
              />
              <DrawerPrimitive.Close
                className="rounded-sm opacity-70 transition-opacity hover:opacity-100"
                title="Cerrar (Esc)"
              >
                <X className="h-4 w-4" />
                <span className="sr-only">Cerrar</span>
              </DrawerPrimitive.Close>
            </div>
          </div>
          {/* Dos tabs: la caja (qué es) y su especificación (qué debe hacer). El
              pie —Siguiente paso · Cerrar— queda FUERA: aplica a las dos. */}
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as "elemento" | "spec" | "agente")}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsList className={cn("mx-4 mt-3 grid w-auto", puedeChatear ? "grid-cols-3" : "grid-cols-2")}>
              <TabsTrigger value="elemento">Elemento</TabsTrigger>
              <TabsTrigger value="spec">
                Spec
                {/* Punto: la caja ya tiene contrato escrito. */}
                {!isSpecEmpty(draft.spec) && (
                  <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
                )}
              </TabsTrigger>
              {/* Chat con Claude Code / Codex (feature 020): sólo en la app de
                  escritorio, donde el CLI corre en el proceso main. */}
              {puedeChatear && <TabsTrigger value="agente">Agente</TabsTrigger>}
            </TabsList>
            {puedeChatear && (
              // `forceMount` (#461): el chat NO se desmonta al ir a Spec o a Elemento.
              // Desmontarlo cancelaba la corrida del agente y borraba la conversación
              // justo cuando el humano iba a mirar la spec que estaba escribiendo.
              <TabsContent
                value="agente"
                forceMount
                className="mt-0 min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
              >
                <AgentCliChat
                  elementId={draft.id}
                  // El nombre GUARDADO (#461): el del borrador cambia con cada tecla y
                  // el agente no encontraría la caja por un nombre que aún no existe.
                  elementName={node?.nombre ?? draft.nombre}
                  viewId={vistaActivaId}
                  viewName={vistaActivaNombre}
                  activo={tab === "agente"}
                  projectName={projectName}
                  hasSpec={!isSpecEmpty(draft.spec)}
                  // La ficha para la IA de la app, que no tiene tools para leerla (#459).
                  elementType={draft.tipo_elemento}
                  description={draft.descripcion}
                  specMarkdown={
                    draft.spec && !isSpecEmpty(draft.spec)
                      ? specToMarkdown(draft.spec, draft.nombre, resolveNodeName)
                      : undefined
                  }
                  incoming={flujoVecinos.entrantes.map((v) => v.nombre)}
                  outgoing={flujoVecinos.salientes.map((v) => v.nombre)}
                  notation={notation}
                  fuente={fuenteDelElemento(draft)}
                  rutaBase={rutaBase}
                />
              </TabsContent>
            )}
            <TabsContent value="elemento" className="mt-0 min-h-0 flex-1 overflow-y-auto p-4">
            {/* Ensanchada, la ficha usa las DOS columnas que este layout ya tenía
                pensadas (identidad · clasificación); en Normal siguen apiladas. */}
            <div className={cn("space-y-4", ancho !== "normal" && "grid grid-cols-2 gap-4 space-y-0")}>
            {/* Columna izquierda: identidad */}
            <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="node-name">Nombre</Label>
              <div className="flex items-center gap-1">
                <RevertBtn field="name" aplicar={(v) => setDraft((d) => (d ? { ...d, nombre: v } : d))} />
                <SugBtn field="name" onClick={suggestName} disabled={!draft.descripcion?.trim()} />
              </div>
            </div>
            <Input
              id="node-name"
              value={draft.nombre}
              onChange={(e) => {
                tocado("name");
                setDraft({ ...draft, nombre: e.target.value });
              }}
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="node-desc">Descripción</Label>
              <div className="flex items-center gap-1">
                <RevertBtn field="desc" aplicar={(v) => setDraft((d) => (d ? { ...d, descripcion: v } : d))} />
                <SugBtn field="desc" onClick={suggestDesc} disabled={!draft.nombre.trim()} />
              </div>
            </div>
            <Textarea
              id="node-desc"
              value={draft.descripcion || ""}
              onChange={(e) => {
                tocado("desc");
                setDraft({ ...draft, descripcion: e.target.value });
              }}
              className="min-h-[180px]"
            />
          </div>
          <div>
            <Label htmlFor="node-fuente">Fuente</Label>
            <Input
              id="node-fuente"
              value={draft.fuente ?? ""}
              onChange={(e) => setDraft({ ...draft, fuente: e.target.value })}
              placeholder="docs/pagos.md:36 · acta del 12-mar · src/cobros/api.ts:120"
              className="mt-1"
            />
            <FuenteCitada cita={fuenteDelElemento(draft)} docs={sourceDocs} />
          </div>
          {/* El icono va bajo la identidad (#643): en la columna derecha, al
              ensanchar la ficha, dejaba un hueco debajo de «Fuente». */}
          <IconoField
            value={draft.icono}
            tipo={draft.tipo_elemento}
            tags={draft.tags_tecnologia}
            onChange={(icono) => {
              tocado("icono");
              setDraft((d) => (d ? { ...d, icono } : d));
            }}
          />
          {/* Categoría en la skin «Plano» (spec 026): un mismo tipo —un
              Contenedor C4— puede ser front o back, y el tipo solo no lo dice.
              «Automática» la deduce el registro; los contenedores no la llevan. */}
          {!isContainerType(draft.tipo_elemento) && (
            <div>
              <Label>Categoría en la skin Plano</Label>
              <Select
                value={draft.categoria ?? "auto"}
                onValueChange={(v) => {
                  tocado("categoria");
                  setDraft((d) =>
                    d ? { ...d, categoria: v === "auto" ? undefined : (v as PlanoCategory) } : d
                  );
                }}
              >
                <SelectTrigger className="mt-1 h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">
                    Automática · {PLANO_CATEGORIES[categoriaDe(notation, draft.tipo_elemento)].label}
                  </SelectItem>
                  {PLANO_CATEGORY_IDS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {PLANO_CATEGORIES[c].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
            </div>

            {/* Columna derecha: clasificación y estilo */}
            <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <Label>Tipo de elemento</Label>
              <div className="flex items-center gap-1">
                <RevertBtn
                  field="type"
                  aplicar={(v) => setDraft((d) => (d ? { ...d, tipo_elemento: v } : d))}
                />
                <SugBtn field="type" onClick={suggestType} disabled={!draft.nombre.trim()} />
              </div>
            </div>
            <Select
              value={draft.tipo_elemento}
              onValueChange={(v) => {
                tocado("type");
                setDraft({ ...draft, tipo_elemento: v as DesignerNode["tipo_elemento"] });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeOptions.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Operador del FRAGMENTO combinado. Sólo aparece en un fragmento: en
              cualquier otro elemento sería una opción sin significado, y una
              opción sin significado enseña mal la notación. Sin esto el
              fragmento mostraba `?` para siempre (#286). */}
          {isFragmentContainer(draft.tipo_elemento) && (
            <div>
              <Label htmlFor="frag-op">Operador del fragmento</Label>
              <Select
                value={esOperador(draft.fragmentOp) ? draft.fragmentOp : ""}
                onValueChange={(v) => setDraft({ ...draft, fragmentOp: v as FragmentOp })}
              >
                <SelectTrigger id="frag-op">
                  <SelectValue placeholder="Elegí el operador" />
                </SelectTrigger>
                <SelectContent>
                  {FRAGMENT_OPS_LIST.map((op) => (
                    <SelectItem key={op} value={op} title={FRAGMENT_OPS[op].hint}>
                      {FRAGMENT_OPS[op].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">
                {esOperador(draft.fragmentOp)
                  ? FRAGMENT_OPS[draft.fragmentOp].hint
                  : "Sin operador el fragmento no dice qué hace con lo que encierra."}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                La <strong>condición</strong> es el nombre del elemento: se dibuja entre
                corchetes al lado del operador. Qué mensajes encierra sale de{" "}
                <strong>dónde y cuánto mide el marco</strong>: estiralo sobre los que quieras.
              </p>

              {/* Casos del `alt`/`par`: sin esto un `alt` no puede tener «si no».
                  El TRAMO de cada caso no se pide —se reparte del rango que ya
                  define el marco—; acá sólo se dice cuántos casos hay y qué
                  condición tiene cada uno. */}
              {esOperador(draft.fragmentOp) && FRAGMENT_OPS[draft.fragmentOp].variosOperandos && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Casos</Label>
                    <button
                      type="button"
                      className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                      onClick={() =>
                        setDraft((d) =>
                          d
                            ? {
                                ...d,
                                fragmentParts: [
                                  ...(d.fragmentParts ?? [{ guarda: "", desde: 1, hasta: 1 }]),
                                  { guarda: "", desde: 1, hasta: 1 },
                                ],
                              }
                            : d
                        )
                      }
                    >
                      + Añadir caso
                    </button>
                  </div>
                  {(draft.fragmentParts ?? [{ guarda: "", desde: 1, hasta: 1 }]).map((parte, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="w-6 shrink-0 text-xs text-muted-foreground">{i + 1}.</span>
                      <Input
                        value={parte.guarda}
                        placeholder={i === 0 ? "condición" : "si no…"}
                        className="h-8 text-xs"
                        onChange={(ev) =>
                          setDraft((d) => {
                            if (!d) return d;
                            const partes = [...(d.fragmentParts ?? [])];
                            partes[i] = { ...partes[i], guarda: ev.target.value };
                            return { ...d, fragmentParts: partes };
                          })
                        }
                      />
                      {i > 0 && (
                        <button
                          type="button"
                          className="shrink-0 rounded px-1.5 text-xs text-destructive hover:bg-muted"
                          title="Quitar este caso"
                          onClick={() =>
                            setDraft((d) =>
                              d
                                ? {
                                    ...d,
                                    fragmentParts: (d.fragmentParts ?? []).filter(
                                      (_, j) => j !== i
                                    ),
                                  }
                                : d
                            )
                          }
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    El tramo de cada caso se reparte solo entre los mensajes que el marco
                    encierra.
                  </p>
                </div>
              )}
            </div>
          )}
          <div>
            <Label>Estado del cambio</Label>
            <Select
              value={draft.estado_comparativo || "nuevo"}
              onValueChange={(v) =>
                setDraft({ ...draft, estado_comparativo: v as DesignerNode["estado_comparativo"] })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHANGE_STATES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    <span className="inline-flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", s.dot)} />
                      {s.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground mt-1">
              Clasifica el elemento en «Elementos Principales»: qué es nuevo, qué se modifica y
              qué debe eliminarse.
            </p>
          </div>
          <TagsField
            value={draft.tags_tecnologia}
            onChange={(tags) => {
              tocado("tags");
              setDraft((d) => (d ? { ...d, tags_tecnologia: tags } : d));
            }}
          >
            <RevertBtn
              field="tags"
              aplicar={(v) => setDraft((d) => (d ? { ...d, tags_tecnologia: v } : d))}
            />
            <SugBtn field="tags" onClick={suggestTags} disabled={!draft.nombre.trim()} />
          </TagsField>
          <EstiloField
            value={draft.estilo}
            legado={{ color: draft.color, borderColor: draft.borderColor }}
            onChange={(parche, limpiarLegado) =>
              setDraft((d) =>
                d
                  ? {
                      ...d,
                      // El parche se aplica sobre el estilo VIGENTE, no sobre el
                      // que vio el control al pintarse (ver `EstiloField`).
                      estilo: parche
                        ? estiloParaGuardar({ ...(d.estilo ?? {}), ...parche })
                        : undefined,
                      // Tocar el fondo o el borde desde acá deja al estilo como
                      // única fuente: si no, el campo suelto del proyecto viejo
                      // seguiría ahí, invisible y contradiciendo a la ficha.
                      ...(limpiarLegado ? { color: undefined, borderColor: undefined } : {}),
                    }
                  : d
              )
            }
          />
            </div>
          </div>

          {/* La tabla de referencias va a ANCHO COMPLETO, fuera de la grilla:
              metida en una columna dejaba el valor en un campo angosto y la
              columna de al lado vacía justo cuando la ficha está ensanchada. */}
          <div className="mt-4">
            <MetadataField
              value={draft.metadata}
              tipoElemento={draft.tipo_elemento}
              onChange={(lista) => setDraft((d) => (d ? { ...d, metadata: lista } : d))}
            />
          </div>

          {/* Adjuntos: debajo de «Referencias», también a ancho completo. */}
          <div className="mt-4">
            <AdjuntosField
              value={draft.adjuntos}
              onChange={(lista) => setDraft((d) => (d ? { ...d, adjuntos: lista } : d))}
            />
          </div>

          {/* Columnas: sólo en los tipos que se dibujan como caja de tabla (MER
              físico). En cualquier otro tipo no habría dónde mostrarlas. */}
          {isTableType(draft.tipo_elemento) && (
            <div className="mt-4">
              <ColumnsField
                value={draft.columnas}
                onChange={(lista) => setDraft((d) => (d ? { ...d, columnas: lista } : d))}
              />
            </div>
          )}

          {/* Vista embebida (subproceso): el nodo apunta a otra vista para dar
              profundidad, como un "call activity" de BPMN. Full-width bajo la grilla. */}
          <div className="mt-4 rounded-md border bg-muted/30 p-3">
            <div className="flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-primary" />
              <Label>Vista embebida (subproceso)</Label>
            </div>
            <p className="mt-1 mb-2 text-xs text-muted-foreground">
              Enlaza este elemento a otra vista para detallarlo. Aparecerá una marca ⊞
              en el nodo; ábrela para entrar y darle profundidad.
            </p>
            <div className="flex items-center gap-2">
              <Select
                value={draft.viewRef ?? "__none__"}
                onValueChange={(v) =>
                  setDraft((d) => (d ? { ...d, viewRef: v === "__none__" ? undefined : v } : d))
                }
              >
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Ninguna" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Ninguna</SelectItem>
                  {subViews.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <IconAction
                type="button"
                variant="outline"
                className="h-9 w-9 shrink-0"
                label={accion("agregar", "vista enlazada a este elemento")}
                icon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  const id = onCreateSubView(draft.nombre?.trim() || "Subproceso");
                  if (id) setDraft((d) => (d ? { ...d, viewRef: id } : d));
                }}
              />
            </div>
            {draft.viewRef && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-2 gap-1.5 text-primary hover:text-primary"
                onClick={() => {
                  flush(); // vacía lo pendiente antes de salir de la vista
                  onOpenSubView(draft.viewRef!);
                  onClose();
                }}
              >
                <ExternalLink className="h-4 w-4" /> Abrir subproceso
              </Button>
            )}
          </div>
          {/* La misma caja en otras vistas (spec 027 · US6): alimenta al razonador
              de la ontología. Era parte de la pestaña «Conocimiento», quitada en #763. */}
          <VinculosSection
            elementId={draft.id}
            nodes={nodes}
            links={links}
            notation={notation}
            vistas={vistasDelProyecto}
            vistaActivaId={vistaActivaId}
            activo={tab === "elemento"}
            vinculos={vinculos}
            onVinculos={setVinculos}
          />
            </TabsContent>
            <TabsContent value="spec" className="mt-0 min-h-0 flex-1 overflow-y-auto p-4">
              <SpecTab
                value={draft.spec}
                onChange={(spec) => setDraft((d) => (d ? { ...d, spec } : d))}
                elementName={draft.nombre}
                flujoVecinos={flujoVecinos}
                resolveNodeName={resolveNodeName}
                onEnfocar={onEnfocar}
                suggestButton={
                  <SugBtn field="spec" onClick={suggestSpec} disabled={!draft.descripcion?.trim()} />
                }
                propuesta={specPropuesta}
                onAplicarPropuesta={() => {
                  setDraft((d) => (d && specPropuesta ? { ...d, spec: specPropuesta } : d));
                  setSpecPropuesta(null);
                }}
                onDescartarPropuesta={() => setSpecPropuesta(null)}
                onCopiar={async (markdown) => {
                  try {
                    await navigator.clipboard.writeText(markdown);
                    toast({ title: "Copiado", description: "La especificación está en el portapapeles." });
                  } catch {
                    toast({
                      title: "No se pudo copiar",
                      description: "El portapapeles no está disponible; exportá el .md.",
                      variant: "destructive",
                    });
                  }
                }}
                onExportar={(markdown, filename) => {
                  downloadText(markdown, filename, "text/markdown;charset=utf-8");
                }}
              />
            </TabsContent>
          </Tabs>
          <div className="flex items-center justify-between gap-2 border-t p-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 border-ai-border bg-ai-surface text-ai hover:bg-ai/20 hover:text-ai"
              onClick={suggestNext}
              disabled={busy || !draft.nombre.trim()}
              title="Crea el siguiente elemento del flujo (Event Storming) conectado a este"
            >
              {busyField === "next" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Workflow className="h-4 w-4" />}
              Siguiente paso
            </Button>
            {/* Sin "Guardar": los cambios ya están escritos (autoguardado). El
                único botón cierra, y Deshacer revierte si hace falta. */}
            <Button onClick={onClose} title="Cerrar (Esc) — los cambios ya se guardaron">
              Cerrar
            </Button>
          </div>
        </DrawerPrimitive.Content>
      </DrawerPrimitive.Portal>
    </DrawerPrimitive.Root>
  );
};

const EditLinkDialog: React.FC<{
  link: DesignerLink | null;
  nodes: Map<string, DesignerNode>;
  /** Contexto de referencia del proyecto para la IA. */
  referencia: string;
  /** Notación de la vista: dirige la etiqueta que sugiere la IA. */
  notation: NotationId;
  /** Skin del lienzo: en «Plano» el trazo por defecto es el escalonado (spec 026). */
  skin: SkinId;
  onClose: () => void;
  /** Autoguardado: llega el PARCHE (sólo los campos editados) del enlace `id`. */
  onSave: (id: string, cambios: Partial<DesignerLink>) => void;
}> = ({ link, nodes, referencia, notation, skin, onClose, onSave }) => {
  const [draft, setDraft] = useState<DesignerLink | null>(null);
  // ¿Esta arista es un MENSAJE de secuencia? Lo es cuando une dos líneas de
  // vida. Se pregunta por los extremos y no por la notación: en UML conviven
  // clases, estados y secuencia, así que «la vista es UML» no alcanza.
  const esMensajeDeSecuencia = useMemo(() => {
    const a = link ? nodes.get(link.sourceId) : undefined;
    const b = link ? nodes.get(link.targetId) : undefined;
    return (
      !!a && !!b && isLifelineContainer(a.tipo_elemento) && isLifelineContainer(b.tipo_elemento)
    );
  }, [nodes, link]);
  const { run, busy } = useAi();
  // Lo que había en la etiqueta antes de la sugerencia (#352).
  const [previos, setPrevios] = useState<PreviosIA>(SIN_PREVIOS);
  // Autoguardado con el mismo criterio que el inspector de nodos: rebote de
  // 400 ms, se vacía al cerrar o al saltar a otro enlace, y se guarda el DIFF
  // (el trazado —puntas, quiebres, etiqueta— lo edita el LIENZO mientras la
  // ficha está abierta: guardar el borrador entero lo desharía).
  const draftRef = useRef<DesignerLink | null>(null);
  draftRef.current = draft;
  const originalRef = useRef<DesignerLink | null>(null);
  const linkRef = useRef<DesignerLink | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const flush = useCallback(() => {
    const borrador = draftRef.current;
    const original = originalRef.current;
    if (!borrador || !original || !hasDraftChanges(original, borrador)) return;
    originalRef.current = { ...borrador };
    onSaveRef.current(borrador.id, draftPatch(original, borrador));
  }, []);
  useEffect(() => {
    if (link && linkRef.current && link.id === linkRef.current.id) {
      linkRef.current = link;
      return;
    }
    flush();
    linkRef.current = link;
    originalRef.current = link ? { ...link } : null;
    setDraft(link ? { ...link } : null);
    setPrevios(SIN_PREVIOS);
  }, [link, flush]);
  useEffect(() => {
    if (!draft || !originalRef.current || draft.id !== originalRef.current.id) return;
    if (!hasDraftChanges(originalRef.current, draft)) return;
    const t = setTimeout(flush, 400);
    return () => clearTimeout(t);
  }, [draft, flush]);
  if (!draft) return null;

  const suggestLabel = async () => {
    const s = nodes.get(draft.sourceId);
    const t = nodes.get(draft.targetId);
    if (!s || !t) return;
    const anterior = draft.descripcion;
    const text = await run(linkLabelTask, {
      sourceName: s.nombre,
      sourceType: s.tipo_elemento,
      targetName: t.nombre,
      targetType: t.tipo_elemento,
      referencia,
      notation,
    });
    if (text) {
      setPrevios((p) => anotarSugerencia(p, "label", anterior, text));
      setDraft((d) => (d ? { ...d, descripcion: text } : d));
    }
  };

  return (
    <Dialog open={!!link} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Edit className="w-5 h-5" /> Editar enlace
          </DialogTitle>
          <DialogDescription>
            Describe la relación entre los dos elementos. Los cambios se guardan solos.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4">
          <div className="flex items-center justify-between">
            <Label htmlFor="link-desc">Descripción</Label>
            {/* Vuelta atrás de la sugerencia (#352): mismo trato que en la ficha. */}
            {tieneRevert(previos, "label") && (
              <IconAction
                type="button"
                variant="ghost"
                className="ml-auto mr-1 h-7 w-7"
                onClick={() => {
                  const v = valorPrevio(previos, "label") as string;
                  setDraft((d) => (d ? { ...d, descripcion: v } : d));
                  setPrevios((p) => olvidarSugerencia(p, "label"));
                }}
                label="Deshacer la sugerencia: vuelve a lo que había antes"
                icon={<Undo2 className="w-4 h-4" />}
              />
            )}
            <IconAction
              type="button"
              variant="ghost"
              className="h-7 w-7 text-ai hover:bg-ai/10 hover:text-ai"
              onClick={suggestLabel}
              disabled={busy}
              label={accion("sugerir", "la etiqueta")}
              icon={busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            />
          </div>
          <Input
            id="link-desc"
            value={draft.descripcion}
            onChange={(e) => {
              setPrevios((p) => olvidarSugerencia(p, "label"));
              setDraft({ ...draft, descripcion: e.target.value });
            }}
            placeholder="Ej: invoca, publica, valida"
          />
          <div className="mt-4">
            <ColorField
              label="Color de línea"
              value={draft.color}
              onChange={(c) => setDraft((d) => (d ? { ...d, color: c } : d))}
            />
          </div>
          <div className="mt-4 space-y-1.5">
            <Label>Estilo de línea</Label>
            {/* `flex w-fit`, no `inline-flex`: con un contenedor inline el rótulo
                (un <label>, también inline) queda en la MISMA línea y este bloque
                se desalinea del resto de la ficha. */}
            <div className="flex w-fit overflow-hidden rounded-md border">
              <button
                type="button"
                onClick={() => setDraft((d) => (d ? { ...d, dashed: false } : d))}
                className={cn(
                  "px-4 py-1.5 text-sm",
                  !draft.dashed ? "bg-primary text-primary-foreground font-medium" : "bg-muted text-muted-foreground"
                )}
              >
                Continua
              </button>
              <button
                type="button"
                onClick={() => setDraft((d) => (d ? { ...d, dashed: true } : d))}
                className={cn(
                  "px-4 py-1.5 text-sm",
                  draft.dashed ? "bg-primary text-primary-foreground font-medium" : "bg-muted text-muted-foreground"
                )}
              >
                Discontinua
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            <Label>Enrutado</Label>
            <div className="flex flex-wrap gap-2">
              {([
                ["straight", "Recta"],
                ["curved", "Curva"],
                ["orthogonal", "Escalonada"],
              ] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDraft((d) => (d ? { ...d, routing: val } : d))}
                  className={cn(
                    "rounded-md border px-4 py-1.5 text-sm",
                    routingOf(draft, notation, skin, { secuencia: esMensajeDeSecuencia }) === val
                      ? "bg-primary text-primary-foreground font-medium"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {routingOf(draft, notation, skin, { secuencia: esMensajeDeSecuencia }) === "curved" && (
              // La comba tenía un solo signo: si el arco tapaba un nodo no había
              // forma de mandarlo al otro lado sin mover los nodos.
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const apex = flipCurveApex(draft, nodes, notation);
                    if (apex) setDraft((d) => (d ? { ...d, midpoint: undefined, midpoints: [apex] } : d));
                  }}
                  className="rounded-md border bg-muted px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  Invertir curva
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => (d ? { ...d, midpoint: undefined, midpoints: undefined } : d))
                  }
                  className="rounded-md border bg-muted px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  Arco por defecto
                </button>
              </div>
            )}
            {draft.labelOffset && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDraft((d) => (d ? { ...d, labelOffset: undefined } : d))}
                  className="rounded-md border bg-muted px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  Centrar etiqueta
                </button>
              </div>
            )}
          </div>

          {/* Relación (UML): la punta de la línea es lo que dice qué relación es
              —triángulo hueco = hereda, rombo = compone— así que se elige acá y
              no se dibuja "una flecha" para las seis. */}
          <div className="mt-4 space-y-1.5">
            <Label htmlFor="link-relation">Tipo de relación</Label>
            <Select
              value={draft.relation ?? "asociacion"}
              onValueChange={(v) =>
                setDraft((d) => (d ? { ...d, relation: v as EdgeRelationKind } : d))
              }
            >
              <SelectTrigger id="link-relation" title={relationStyle(draft.relation).hint}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EDGE_RELATION_LIST.map((k) => (
                  <SelectItem key={k} value={k} title={EDGE_RELATIONS[k].hint}>
                    {EDGE_RELATIONS[k].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{relationStyle(draft.relation).hint}</p>
          </div>

          {/* Significado para la ontología (spec 027): se propone desde la
              etiqueta y los tipos; sólo se guarda al confirmarlo o cambiarlo. */}
          <PredicateSelect
            link={draft}
            source={nodes.get(draft.sourceId)}
            target={nodes.get(draft.targetId)}
            notation={notation}
            onChange={(predicado) => setDraft((d) => (d ? { ...d, predicado } : d))}
          />

          {/* Tipo de MENSAJE (secuencia UML). Sólo aparece si las dos puntas son
              líneas de vida: en cualquier otro diagrama sería una opción que no
              significa nada, y una opción sin sentido enseña mal la notación.
              El retorno deja de ser «acordate de puntear la línea» (#269). */}
          {esMensajeDeSecuencia && (
            <div className="mt-4 space-y-1.5">
              <Label htmlFor="link-message-kind">Tipo de mensaje</Label>
              <Select
                value={draft.messageKind ?? SEQUENCE_MESSAGE_DEFAULT}
                onValueChange={(v) =>
                  setDraft((d) => (d ? { ...d, messageKind: v as SequenceMessageKind } : d))
                }
              >
                <SelectTrigger id="link-message-kind" title={estiloDeMensaje(draft.messageKind).hint}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEQUENCE_MESSAGE_KINDS.map((k) => (
                    <SelectItem key={k} value={k} title={SEQUENCE_MESSAGES[k].hint}>
                      {SEQUENCE_MESSAGES[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {estiloDeMensaje(draft.messageKind).hint}
              </p>
            </div>
          )}

          <div className="mt-4 space-y-1.5">
            <Label>Flechas</Label>
            <div className="flex flex-wrap gap-2">
              {([
                ["end", "→ Destino"],
                ["both", "↔ Ambos"],
                ["none", "— Ninguna"],
              ] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDraft((d) => (d ? { ...d, arrow: val } : d))}
                  className={cn(
                    "rounded-md border px-4 py-1.5 text-sm",
                    (draft.arrow ?? "end") === val
                      ? "bg-primary text-primary-foreground font-medium"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {(draft.sourceAnchor || draft.targetAnchor || draft.midpoint || draft.midpoints?.length) && (
            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setDraft((d) =>
                    d
                      ? {
                          ...d,
                          sourceAnchor: undefined,
                          targetAnchor: undefined,
                          midpoint: undefined,
                          midpoints: undefined,
                        }
                      : d
                  )
                }
                title="Vuelve al enrutado automático: puntas al borde y sin puntos de quiebre"
              >
                Restablecer trazado (auto)
              </Button>
            </div>
          )}
        </div>
        <DialogFooter>
          {/* Autoguardado: no hay "Guardar cambios" que pulsar. */}
          <Button onClick={onClose} title="Cerrar (Esc) — los cambios ya se guardaron">
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// =============================================================================
// Panel de metadatos (GraphData completo)
// =============================================================================

const csv = (s: string) =>
  s.split(",").map((x) => x.trim()).filter(Boolean);

const MetadataDialog: React.FC<{
  open: boolean;
  onOpenChange: (o: boolean) => void;
  meta: DesignerMeta;
  summary: string;
  /** Notación de la vista: dirige el resumen que sugiere la IA. */
  notation: NotationId;
  onSave: (m: DesignerMeta) => void;
  /**
   * Ruta base de las fuentes (#670). No es un metadato del documento: es de esta
   * máquina y se guarda aparte (ver `source-base.ts`). Ausente → sin campo.
   */
  rutaBase?: { valor?: string; guardar: (v: string) => void };
}> = ({ open, onOpenChange, meta, summary, notation, onSave, rutaBase }) => {
  const [draft, setDraft] = useState<DesignerMeta>(meta);
  const [rutaDraft, setRutaDraft] = useState(rutaBase?.valor ?? "");
  const { run, busy } = useAi();
  // Vuelta atrás de la sugerencia del Big Picture (#352).
  const [previos, setPrevios] = useState<PreviosIA>(SIN_PREVIOS);
  useEffect(() => {
    if (open) {
      setDraft(meta);
      setRutaDraft(rutaBase?.valor ?? "");
      setPrevios(SIN_PREVIOS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meta]);

  const suggestBigPicture = async () => {
    const anterior = draft.bigPictureDescripcion;
    const text = await run(bigPictureDescTask, { resumen: summary, notation });
    if (text) {
      setPrevios((p) => anotarSugerencia(p, "bigpicture", anterior, text));
      setDraft((d) => ({ ...d, bigPictureDescripcion: text }));
    }
  };

  const updateRm = (i: number, patch: Partial<ReadModel>) =>
    setDraft((d) => ({
      ...d,
      read_models: d.read_models.map((rm, idx) =>
        idx === i ? { ...rm, ...patch } : rm
      ),
    }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="w-5 h-5" /> Metadatos del proyecto
            <AiProvenanceBadge className="ml-1" />
          </DialogTitle>
          <DialogDescription>
            Información del modelo que no se dibuja en el lienzo: read models,
            responsables, notas y datos del Big Picture.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Nombre del proyecto</Label>
              <Input
                value={draft.nombre_proyecto}
                onChange={(e) => setDraft({ ...draft, nombre_proyecto: e.target.value })}
              />
            </div>
            <div>
              <Label>Versión</Label>
              <Input
                value={draft.version}
                onChange={(e) => setDraft({ ...draft, version: e.target.value })}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Descripción del Big Picture</Label>
              {tieneRevert(previos, "bigpicture") && (
                <IconAction
                  type="button"
                  variant="ghost"
                  className="ml-auto mr-1 h-7 w-7"
                  onClick={() => {
                    const v = valorPrevio(previos, "bigpicture") as string;
                    setDraft((d) => ({ ...d, bigPictureDescripcion: v }));
                    setPrevios((p) => olvidarSugerencia(p, "bigpicture"));
                  }}
                  label="Deshacer la sugerencia: vuelve a lo que había antes"
                  icon={<Undo2 className="w-4 h-4" />}
                />
              )}
              <IconAction
                type="button"
                variant="ghost"
                className="h-7 w-7 text-ai hover:bg-ai/10 hover:text-ai"
                onClick={suggestBigPicture}
                disabled={busy}
                label={accion("sugerir", "a partir del diseño")}
                icon={busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              />
            </div>
            <Textarea
              value={draft.bigPictureDescripcion}
              onChange={(e) => {
                setPrevios((p) => olvidarSugerencia(p, "bigpicture"));
                setDraft({ ...draft, bigPictureDescripcion: e.target.value });
              }}
            />
          </div>

          <div>
            <Label>Hotspots (separados por comas)</Label>
            <Input
              value={draft.hotspots.join(", ")}
              onChange={(e) => setDraft({ ...draft, hotspots: csv(e.target.value) })}
            />
          </div>

          <div>
            <Label>Responsables (separados por comas)</Label>
            <Input
              value={draft.responsables.join(", ")}
              onChange={(e) => setDraft({ ...draft, responsables: csv(e.target.value) })}
            />
          </div>

          <div>
            <Label>Notas</Label>
            <Textarea
              value={draft.notas}
              onChange={(e) => setDraft({ ...draft, notas: e.target.value })}
            />
          </div>

          {rutaBase && (
            <div>
              <Label htmlFor="meta-ruta-base">Ruta base de las fuentes</Label>
              <Input
                id="meta-ruta-base"
                value={rutaDraft}
                placeholder="/Users/vos/repos/mi-proyecto"
                onChange={(e) => setRutaDraft(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Carpeta contra la que se resuelve el campo «Fuente» de cada caja. Se la pasa a los
                agentes con CLI o API (no al modelo local) y es de esta máquina: no viaja con el proyecto.
              </p>
            </div>
          )}

          <div className="border-t pt-3">
            <div className="flex items-center justify-between mb-2">
              <Label className="text-sm font-semibold">Read Models</Label>
              <IconAction
                type="button"
                variant="outline"
                className="h-8 w-8"
                label={accion("agregar", "read model")}
                icon={<Plus className="w-4 h-4" />}
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    read_models: [
                      ...d.read_models,
                      { nombre: "", descripcion: "", proyecta: [], ui_policies: [], tecnologias: [] },
                    ],
                  }))
                }
              />
            </div>
            <div className="space-y-3">
              {draft.read_models.map((rm, i) => (
                <div key={i} className="border rounded-md p-3 space-y-2 bg-muted/50 relative">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        read_models: d.read_models.filter((_, idx) => idx !== i),
                      }))
                    }
                    className="absolute top-2 right-2 text-muted-foreground hover:text-destructive"
                    title="Eliminar read model"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <Input
                    placeholder="Nombre"
                    value={rm.nombre}
                    onChange={(e) => updateRm(i, { nombre: e.target.value })}
                  />
                  <Input
                    placeholder="Descripción"
                    value={rm.descripcion}
                    onChange={(e) => updateRm(i, { descripcion: e.target.value })}
                  />
                  <Input
                    placeholder="Proyecta (ids de vistas, separados por comas)"
                    value={rm.proyecta.join(", ")}
                    onChange={(e) => updateRm(i, { proyecta: csv(e.target.value) })}
                  />
                  <Input
                    placeholder="UI policies (separadas por comas)"
                    value={rm.ui_policies.join(", ")}
                    onChange={(e) => updateRm(i, { ui_policies: csv(e.target.value) })}
                  />
                  <Input
                    placeholder="Tecnologías (separadas por comas)"
                    value={rm.tecnologias.join(", ")}
                    onChange={(e) => updateRm(i, { tecnologias: csv(e.target.value) })}
                  />
                </div>
              ))}
              {draft.read_models.length === 0 && (
                <p className="text-xs text-muted-foreground italic">Sin read models.</p>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            onClick={() => {
              onSave(draft);
              rutaBase?.guardar(rutaDraft);
              onOpenChange(false);
            }}
          >
            Guardar metadatos
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// =============================================================================
// Componente principal del diseñador
// =============================================================================

/** El resumen de un informe del agente: su primera línea, sin el ✅ del MCP. */
const primeraLinea = (texto: string) => texto.split("\n")[0].replace(/^✅\s*/, "");

export const ComponentDesigner: React.FC<{
  /** Si se pasa, el diseñador edita ESTE grafo (una vista) en vez del proyecto activo. */
  value?: GraphData;
  /** Guardado para modo vista (en vez de handleDesignUpdate del proyecto). */
  onChange?: (g: GraphData) => void;
  /** Id estable de la fuente (vista) para recargar al cambiar. */
  sourceId?: string;
  /** Notación / grupo de componentes de la vista (DDD, BPMN, C4, UML). */
  notation?: NotationId;
  /** Notaciones sumadas a la principal (vista multinotación). */
  notacionesExtra?: NotationId[];
  /** Cambia las notaciones de la vista; con esto se muestra el selector. */
  onNotacionesChange?: (principal: NotationId, extras: NotationId[] | undefined) => void;
  /** Organización del proyecto: elige el perfil de marca de la skin editorial (spec 023). */
  orgId?: string | null;
}> = ({ value, onChange, sourceId, notation, notacionesExtra, onNotacionesChange, orgId = null }) => {
  const { currentFileId, savedFiles, handleDesignUpdate, graphData } = useGraphContext();
  // Ruta base de las fuentes (#670): por proyecto y de esta máquina (localStorage).
  const [rutaBase, setRutaBase] = useState<string | undefined>(undefined);
  useEffect(() => {
    try {
      setRutaBase(leerRutaBase(window.localStorage, currentFileId));
    } catch {
      setRutaBase(undefined);
    }
  }, [currentFileId]);
  const guardarRuta = useCallback(
    (v: string) => {
      if (!currentFileId) return;
      try {
        guardarRutaBase(window.localStorage, currentFileId, v);
        setRutaBase(leerRutaBase(window.localStorage, currentFileId));
      } catch {
        /* sin almacenamiento: la ruta no se recuerda, nada más */
      }
    },
    [currentFileId]
  );
  const { views, activeViewId, drillStack, enterView, goToDrill, createView, filters, filtersActive, clearFilters, vinculos } =
    useViews();
  const { referenceText } = useReference();
  const { toast } = useToast();
  // IA del lienzo: hoy sólo la usa «Organizar → Sugerir con IA», que pide ORDEN
  // de grupos (nunca coordenadas: la geometría es determinista).
  const { run: runAi } = useAi();

  // --- Vistas embebidas (subprocesos) ---
  // Id de la vista que edita este lienzo: en modo vista es sourceId; en el modelo
  // del proyecto es la vista built-in "design".
  const currentViewId = value !== undefined ? sourceId ?? "" : "design";
  // Grafo de embebidos entre TODAS las vistas (la "design" usa el grafo del
  // proyecto). Sirve para evitar ciclos al enlazar subprocesos.
  const embedMap = useMemo(
    () =>
      buildEmbedMap(
        views.map((v) => ({
          id: v.id,
          graph: v.id === "design" ? graphData : (v as { graph?: GraphData }).graph,
        }))
      ),
    [views, graphData]
  );
  // Vistas candidatas a embeber: todas menos la actual y las que crearían ciclo.
  const subViewOptions = useMemo(
    () =>
      views
        .filter((v) => !wouldCreateCycle(embedMap, currentViewId, v.id))
        .map((v) => ({ id: v.id, name: v.name })),
    [views, embedMap, currentViewId]
  );
  const openSubView = useCallback((viewId: string) => enterView(viewId), [enterView]);
  // El viewRef puede quedar colgando si la vista embebida se borró: sin esta
  // comprobación el nodo seguiría mostrando el badge de subproceso (roto).
  const subViewExists = useCallback(
    (viewId?: string) => !!viewId && views.some((v) => v.id === viewId),
    [views]
  );
  // Crea una sub-vista SIN activarla (para no desmontar el lienzo antes de guardar
  // el viewRef del nodo). Devuelve el id de la nueva vista.
  const createSubView = useCallback(
    (name: string) => createView({ name, notation: notation ?? DEFAULT_NOTATION_ID, activate: false }),
    [createView, notation]
  );
  // Breadcrumb de navegación en profundidad: ancestros + vista actual.
  const drillPath = useMemo(() => [...drillStack, activeViewId], [drillStack, activeViewId]);
  const viewName = useCallback(
    (id: string) => views.find((v) => v.id === id)?.name ?? "(vista)",
    [views]
  );

  const notationId: NotationId = notation ?? DEFAULT_NOTATION_ID;
  const activeNotation = getNotation(notationId);
  // Ref para los callbacks memoizados (pushSnapshot): la notación decide el
  // tamaño de las cajas y con ello la pertenencia.
  const notationIdRef = useRef(notationId);
  notationIdRef.current = notationId;
  // Tipos de elemento de la notación activa (para el Select de "Editar elemento").
  const elementTypes = useMemo(
    () => activeNotation.elements.map((e) => e.type),
    [activeNotation]
  );
  // Tipo contenedor por defecto de la notación (para sembrar el lienzo vacío).
  const seedContainerType = useMemo(
    () => activeNotation.elements.find((e) => e.container)?.type,
    [activeNotation]
  );

  // Modo vista: editar el grafo de una vista custom; si no, el proyecto activo.
  const isViewMode = value !== undefined;
  const collaboration = useCollaboration();
  const sourceKey = `${isViewMode ? `view:${sourceId ?? "?"}` : currentFileId}:${collaboration?.branchId ?? "shared"}:${collaboration?.previewCommitId ?? "live"}`;
  const sharedProject = !!collaboration?.status;
  const readOnlyRef = useRef(false);
  readOnlyRef.current = !!collaboration?.readOnly;
  const sourceContent: GraphData | undefined = isViewMode
    ? value
    : savedFiles.find((f) => f.id === currentFileId)?.content;
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const [nodes, setNodes] = useState<Map<string, DesignerNode>>(new Map());
  const [links, setLinks] = useState<Map<string, DesignerLink>>(new Map());
  const [meta, setMeta] = useState<DesignerMeta | null>(null);

  // Selección MÚLTIPLE de elementos (nodos y enlaces). Un Set permite alternar con
  // Shift/⌘ y seleccionar por marco de arrastre. Mantén también la selección única
  // (helpers) para no romper el flujo de un solo elemento.
  // Durante la captura a PNG se ocultan los overlays (minimapa, leyenda, zoom)
  // para que no salgan en la imagen.
  const [capturing, setCapturing] = useState(false);
  // El menú de exportar es CONTROLADO: hay que poder cerrarlo (y esperar a que
  // su portal se desmonte) antes de rasterizar la pantalla.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Durante la captura a PNG nadie está seleccionado: el borde azul y las
  // manijas del elemento en foco salían dibujados en la imagen exportada.
  const isSelected = useCallback(
    (id: string) => !capturing && selectedIds.has(id),
    [selectedIds, capturing]
  );

  // Con quién habla lo seleccionado (#256). Se calcula acá y no en el render de
  // cada caja: una pasada por las aristas en vez de una por nodo. Durante una
  // captura no se resalta nada, igual que la selección.
  const vecindario = useMemo(
    () => neighborhoodOf(capturing ? new Set<string>() : selectedIds, links.values()),
    [selectedIds, links, capturing]
  );

  // Modo foco (#617): una caja y con quién habla, el resto atenuado. Se guarda
  // sólo el CENTRO y el subgrafo se deriva, así sigue vigente si cambian las
  // aristas mientras está activo. Una caja que ya no existe apaga el foco.
  const [focoCentro, setFocoCentro] = useState<string | null>(null);
  const foco = useMemo(() => {
    if (capturing || !focoCentro || !nodes.has(focoCentro)) return null;
    const contenedorPorNombre = new Map<string, string>();
    for (const n of nodes.values()) if (isContainerType(n.tipo_elemento)) contenedorPorNombre.set(n.nombre, n.id);
    const contenedorDe = (id: string) => {
      const n = nodes.get(id);
      return n && !isContainerType(n.tipo_elemento) && n.agregado ? contenedorPorNombre.get(n.agregado) : undefined;
    };
    return focoEn(focoCentro, links.values(), contenedorDe);
  }, [focoCentro, nodes, links, capturing]);
  const focoRef = useRef(foco);
  focoRef.current = foco;
  /**
   * Barras de activación (T20). Se CALCULAN de los mensajes y no se guardan:
   * algo derivable que se persiste es una segunda fuente de verdad que se
   * desincroniza al primer reordenamiento.
   */
  const activaciones = useMemo(() => {
    const esLdV = (nodeId: string) => {
      const nodo = nodes.get(nodeId);
      return !!nodo && isLifelineContainer(nodo.tipo_elemento);
    };
    const mensajes = [...links.values()]
      .filter((l) => esMensajeDeSecuencia(l, esLdV) && l.orden !== undefined)
      .map((l) => ({
        id: l.id,
        orden: l.orden as number,
        fuente: l.sourceId,
        destino: l.targetId,
        messageKind: l.messageKind,
      }));
    if (!mensajes.length) return [];
    return activacionesDe(mensajes)
      .map((a) => {
        const nodo = nodes.get(a.participante);
        if (!nodo) return null;
        const tope = nodo.y;
        return {
          key: `${a.participante}-${a.desde}`,
          x: nodo.x + (nodo.width || AGGREGATE_DEFAULT_WIDTH) / 2,
          y: tope + alturaDeMensaje(a.desde),
          alto: Math.max(12, alturaDeMensaje(a.hasta) - alturaDeMensaje(a.desde)),
        };
      })
      .filter((a): a is NonNullable<typeof a> => a !== null);
  }, [nodes, links]);

  /**
   * Los fragmentos recalculan qué encierran a partir de su GEOMETRÍA (T21).
   * Se hace al vuelo y no se guarda una lista de ids: mover el marco cambia lo
   * que abarca, y una lista guardada se desincronizaría del primer arrastre.
   * Las GUARDAS sí se conservan —son texto del usuario— y sólo se reparte el
   * tramo entre los casos que ya declaró.
   */
  const fragmentosConRango = useMemo(() => {
    const colocados = [...links.values()]
      .filter((l) => l.orden !== undefined)
      .map((l) => {
        const a0 = nodes.get(l.sourceId);
        const b0 = nodes.get(l.targetId);
        if (!a0 || !b0) return null;
        return { orden: l.orden as number, y: Math.max(a0.y, b0.y) + alturaDeMensaje(l.orden as number) };
      })
      .filter((m): m is { orden: number; y: number } => m !== null);
    const out = new Map<string, FragmentPart[]>();
    if (!colocados.length) return out;
    for (const n of nodes.values()) {
      if (!isFragmentContainer(n.tipo_elemento)) continue;
      const rango = rangoPorGeometria(
        { y: n.y, height: n.height || AGGREGATE_DEFAULT_HEIGHT },
        colocados
      );
      if (!rango) continue;
      const guardas = (n.fragmentParts ?? []).map((p) => p.guarda);
      const casos = Math.max(1, n.fragmentParts?.length ?? 1);
      out.set(n.id, repartirOperandos(rango, casos, guardas));
    }
    return out;
  }, [nodes, links]);

  const isRelated = useCallback(
    (id: string) => vecindario.nodes.has(id) || vecindario.edges.has(id),
    [vecindario]
  );
  const selectOnly = useCallback((id: string) => setSelectedIds(new Set([id])), []);
  const toggleSelect = useCallback(
    (id: string) =>
      setSelectedIds((prev) => {
        const n = new Set(prev);
        n.has(id) ? n.delete(id) : n.add(id);
        return n;
      }),
    []
  );
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  // Marco de selección (rectángulo al arrastrar sobre el vacío).
  const [marquee, setMarquee] = useState<
    { x0: number; y0: number; x1: number; y1: number; additive: boolean } | null
  >(null);
  const [editingNode, setEditingNode] = useState<DesignerNode | null>(null);
  // El foco nace de la ficha abierta: cerrarla, o pasar a la ficha de otra
  // caja, vuelve la vista normal (#617).
  const fichaAbiertaId = editingNode?.id;
  useEffect(() => setFocoCentro(null), [fichaAbiertaId]);
  const [editingLink, setEditingLink] = useState<DesignerLink | null>(null);
  // Texto que se está editando EN EL LIENZO (#643, doble clic sobre el nombre o la descripción).
  const [editandoEnLienzo, setEditandoEnLienzo] = useState<{ id: string; campo: CampoEnLienzo } | null>(null);
  const [metaOpen, setMetaOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [proponerOpen, setProponerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // Confirmación de "Limpiar" controlada: así también la paleta (⌘K) puede
  // ABRIR la confirmación en vez de borrar sin preguntar (acción destructiva).
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  // Soltar un elemento de la paleta ENCIMA de una caja (#670): se pregunta antes
  // de sustituir; mientras, nada se crea.
  const [sustitucion, setSustitucion] = useState<{
    targetId: string;
    dropped: { tipo_elemento: DesignerNode["tipo_elemento"]; nombre: string };
    p: { x: number; y: number };
  } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  // Conexión por arrastre: nodo origen + posición actual del cursor (línea guía).
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [connectCursor, setConnectCursor] = useState<{ x: number; y: number } | null>(null);
  const [connectAnchor, setConnectAnchor] = useState<{ x: number; y: number } | null>(null);
  // Arrastre en curso: mover (posiblemente varios nodos a la vez, guardando su
  // posición inicial) o redimensionar un contenedor concreto.
  const [draggingInfo, setDraggingInfo] = useState<
    | { type: "move"; startX: number; startY: number; origins: Map<string, { x: number; y: number }> }
    | { type: "resize"; id: string }
    | null
  >(null);

  // Ficha flotante al pasar el ratón por un componente: nombre, tipo y
  // descripción. Guardamos coordenadas de PANTALLA (clientX/Y) y la pintamos
  // con position:fixed → nos ahorramos convertir viewBox/zoom/scroll.
  const [hoverCard, setHoverCard] = useState<{ node: DesignerNode; x: number; y: number } | null>(
    null
  );
  const showHoverCard = useCallback(
    (e: React.MouseEvent, node: DesignerNode) => {
      // Durante un arrastre/conexión/selección la ficha estorba: la ocultamos.
      if (draggingInfo || connectFrom || marquee) {
        setHoverCard(null);
        return;
      }
      setHoverCard({ node, x: e.clientX, y: e.clientY });
    },
    [draggingInfo, connectFrom, marquee]
  );
  const hideHoverCard = useCallback(() => setHoverCard(null), []);

  // Zoom del lienzo: escalamos el TAMAÑO renderizado del SVG y el viewBox a la
  // par (misma escala en x e y), así getScreenCTM() sigue mapeando bien
  // (drag/drop intactos). CANVAS_SIZE es el MÍNIMO lógico: al alejar, el área
  // crece para llenar el viewport en vez de dejar una franja gris muerta donde
  // no se puede soltar nada.
  const CANVAS_SIZE = 2000;
  const GRID = 20; // paso de la cuadrícula del lienzo (en coordenadas del viewBox)
  const ZOOM_MIN = 0.25;
  const ZOOM_MAX = 3;
  const ZOOM_STEP = 0.15;
  const [zoom, setZoom] = useState(1);
  const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, +z.toFixed(2)));
  const zoomIn = useCallback(() => setZoom((z) => clampZoom(z + ZOOM_STEP)), []);
  const zoomOut = useCallback(() => setZoom((z) => clampZoom(z - ZOOM_STEP)), []);
  const zoomReset = useCallback(() => setZoom(1), []);

  // Porción visible del lienzo (en px de scroll), para el rectángulo del minimapa.
  const [viewport, setViewport] = useState({ left: 0, top: 0, w: 0, h: 0 });
  // El mundo del lienzo CRECE con el contenido: con un lado fijo, lo que caía
  // más allá quedaba dibujado pero fuera del área scrolleable y no había forma
  // de llegar al final del diagrama (un BPMN cómodo pasa de 3000 px de ancho).
  // Leyenda de la skin «Plano» (spec 026): las categorías presentes, debajo del
  // contenido. Se calcula sobre el mapa que se le pase para servir al render
  // (estado) y a los exports (ref, el valor del momento).
  const skinDeMeta: SkinId = meta?.skin ?? "canon";
  const leyendaDe = useCallback(
    (ns: Map<string, DesignerNode>) =>
      skinDeMeta === "plano"
        ? planoLegend(
            categoriasPresentes(
              notationId,
              Array.from(ns.values()).map((n) => ({
                tipo: n.tipo_elemento,
                categoria: n.categoria,
                contenedor: isContainerType(n.tipo_elemento),
              }))
            ),
            computeContentBounds(ns, notationId)
          )
        : null,
    [skinDeMeta, notationId]
  );
  const leyendaPlano = useMemo(() => leyendaDe(nodes), [leyendaDe, nodes]);
  /**
   * Encuadre de la LÁMINA: el contenido más la leyenda en «Plano». Lo usan el
   * ajuste a contenido y los exports, para que la leyenda salga (FR-014).
   */
  const boundsDeLamina = useCallback(
    () => boundsConLeyenda(computeContentBounds(nodesRef.current, notationId), leyendaDe(nodesRef.current)),
    [leyendaDe, notationId]
  );
  const world = useMemo(
    () => canvasWorldSize(boundsConLeyenda(computeContentBounds(nodes, notationId), leyendaPlano), CANVAS_SIZE),
    [nodes, notationId, leyendaPlano]
  );
  // Con la ficha abierta tapando la derecha, el lienzo deja scroll extra de ese
  // lado (#643): si no, lo que cae bajo la ficha no se puede traer a la vista.
  // Se reserva el ancho máximo de la ficha (85 % de la ventana, `panel-size.ts`).
  const fichaAbierta = !!editingNode || !!editingLink;
  const reservaDerecha =
    fichaAbierta && typeof window !== "undefined" ? Math.round(window.innerWidth * 0.85) : 0;
  const reservaRef = useRef(reservaDerecha);
  reservaRef.current = reservaDerecha;
  // Lado del lienzo en px: nunca menor que el viewport (ver CANVAS_SIZE).
  const px = canvasPixelSize(world, zoom, viewport, reservaDerecha);
  const canvasPxW = px.w;
  const canvasPxH = px.h;
  const syncViewport = useCallback(() => {
    const w = canvasWrapperRef.current;
    if (!w) return;
    setViewport({ left: w.scrollLeft, top: w.scrollTop, w: w.clientWidth, h: w.clientHeight });
  }, []);
  // El resize se ve ANTES de que React re-renderice con el viewport nuevo, y en
  // ese cuadro el SVG queda corto: se ve el fondo de la app al costado, como un
  // lienzo partido en dos tonos. Así que en el propio callback del observer se
  // escriben los atributos del SVG con la medida ya buena; el estado va detrás.
  const worldRef = useRef(world);
  worldRef.current = world;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const stretchSvgNow = useCallback(() => {
    const wrapper = canvasWrapperRef.current;
    const svg = svgRef.current;
    if (!wrapper || !svg) return;
    const r = canvasPixelSize(
      worldRef.current,
      zoomRef.current,
      { w: wrapper.clientWidth, h: wrapper.clientHeight },
      reservaRef.current
    );
    svg.setAttribute("width", String(r.w));
    svg.setAttribute("height", String(r.h));
    svg.setAttribute("viewBox", r.viewBox);
  }, []);

  // Centra el viewport en un punto del lienzo (coordenadas del viewBox). Lo usa el
  // minimapa: convierte el centro deseado a scroll (coord * zoom - mitad del alto).
  const navigateTo = useCallback(
    (cx: number, cy: number) => {
      const w = canvasWrapperRef.current;
      if (!w) return;
      w.scrollLeft = cx * zoom - w.clientWidth / 2;
      w.scrollTop = cy * zoom - w.clientHeight / 2;
    },
    [zoom]
  );

  // Enfoca una caja desde la Spec (#617): la selecciona, la centra y atenúa lo
  // que no habla con ella. Sin cambiar la ficha abierta: seleccionar por código
  // no pasa por el mousedown que cambia el inspector.
  const enfocarCaja = useCallback(
    (id: string) => {
      const n = nodesRef.current.get(id);
      if (!n) {
        toast({
          title: "No hay componente que enfocar",
          description: "Esa entrada/salida apunta a una caja que ya no está en el lienzo.",
        });
        return;
      }
      setSelectedIds(new Set([id]));
      setFocoCentro(id);
      const { w, h } = nodeBox(n, notationId);
      navigateTo(n.x + w / 2, n.y + h / 2);
    },
    [navigateTo, notationId, toast]
  );

  // Recorrido paso a paso (#846): los pasos salen de la numeración y de las
  // specs de la vista; acá sólo vive el índice. Cada paso se SELECCIONA (la
  // arista resalta sus dos puntas por #256) y se centra en pantalla.
  const pasosRecorrido = useMemo(
    () => pasosDelRecorrido([...nodes.values()], [...links.values()]),
    [nodes, links]
  );
  const [pasoActual, setPasoActual] = useState<number | null>(null);
  const irAPaso = useCallback(
    (i: number) => {
      const paso = pasosRecorrido[i];
      if (!paso) return;
      setPasoActual(i);
      setSelectedIds(new Set([paso.id]));
      const centro = (id: string) => {
        const n = nodesRef.current.get(id);
        if (!n) return null;
        const { w, h } = nodeBox(n, notationId);
        return { x: n.x + w / 2, y: n.y + h / 2 };
      };
      const l = links.get(paso.id);
      const ends = l ? linkEndpoints(l, nodesRef.current, notationId) : null;
      const c = ends
        ? { x: (ends.start.x + ends.end.x) / 2, y: (ends.start.y + ends.end.y) / 2 }
        : centro(paso.id);
      if (c) navigateTo(c.x, c.y);
    },
    [pasosRecorrido, links, navigateTo, notationId]
  );
  const cerrarRecorrido = useCallback(() => {
    setPasoActual(null);
    setSelectedIds(new Set());
  }, []);
  // Si la vista cambia y el paso ya no existe, el recorrido se cierra solo.
  useEffect(() => {
    if (pasoActual !== null && pasoActual >= pasosRecorrido.length) setPasoActual(null);
  }, [pasoActual, pasosRecorrido.length]);

  // Ajusta el zoom y el scroll para encuadrar TODO el contenido con un margen.
  // Sin nodos, vuelve al 100%. Es la acción del botón "Ajustar a contenido".
  const fitToContent = useCallback((opts: { maxZoom?: number } = {}) => {
    const wrapper = canvasWrapperRef.current;
    const bounds = boundsDeLamina();
    if (!wrapper || !bounds) {
      zoomReset();
      return;
    }
    const PAD = 80; // margen alrededor del contenido, en coordenadas del lienzo
    const z = clampZoom(
      Math.min(
        wrapper.clientWidth / (bounds.width + PAD * 2),
        wrapper.clientHeight / (bounds.height + PAD * 2),
        // Tope opcional: al ABRIR un modelo no queremos ampliar dos diagramas
        // pequeños hasta el 300%, solo asegurar que se vean enteros.
        opts.maxZoom ?? Infinity
      )
    );
    setZoom(z);
    // El tamaño del SVG cambia tras aplicar el zoom: reposiciona en el frame siguiente.
    requestAnimationFrame(() => {
      wrapper.scrollLeft = (bounds.minX - PAD) * z;
      wrapper.scrollTop = (bounds.minY - PAD) * z;
      syncViewport();
    });
  }, [zoomReset, syncViewport, notationId, boundsDeLamina]);

  // `revision` se incrementa sólo en puntos de commit (no en cada frame de
  // arrastre), para disparar el autoguardado una vez por cambio efectivo.
  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((r) => r + 1), []);

  const svgRef = useRef<SVGSVGElement>(null);
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(nodes);
  const linksRef = useRef(links);
  const connectFromRef = useRef<string | null>(null);
  const connectAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const connectDraftIdRef = useRef<string | null>(null);
  const selectedIdsRef = useRef(selectedIds);
  // ¿Hay un inspector (nodo o enlace) abierto? Lo leen los handlers de clic para
  // hacer que la edición SIGA a la selección sin recrearse en cada cambio.
  const editorOpenRef = useRef(false);
  const marqueeRef = useRef(marquee);
  // Sesión de arrastre de: punta (reanclado), doblez auto o punto de quiebre (índice).
  const endpointDragRef = useRef<
    { linkId: string; kind: "source" | "target" | "bend" | "wp" | "label" | "reorder"; index?: number } | null
  >(null);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    linksRef.current = links;
  }, [links]);
  useEffect(() => {
    connectFromRef.current = connectFrom;
  }, [connectFrom]);
  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);
  useEffect(() => {
    editorOpenRef.current = !!editingNode || !!editingLink;
  }, [editingNode, editingLink]);
  useEffect(() => {
    marqueeRef.current = marquee;
  }, [marquee]);

  // Zoom con Ctrl/⌘ + rueda (mantiene el punto bajo el cursor). Es listener nativo
  // NO pasivo: hace falta `preventDefault` para que el navegador no scrollee.
  const onWheelNative = useCallback((e: WheelEvent) => {
    const wrapper = canvasWrapperRef.current;
    if (!wrapper) return;
    // Shift + rueda de mouse → a los lados (#763). La decisión vive en canvas-pan.
    const dx = ruedaHorizontal(e);
    if (dx !== null) {
      e.preventDefault();
      wrapper.scrollLeft += dx;
      return;
    }
    if (!e.ctrlKey && !e.metaKey) return; // rueda normal = scroll/pan
    e.preventDefault();
    setZoom((prev) => {
      const next = clampZoom(prev * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      if (next === prev) return prev;
      // Mantén el punto del cursor anclado al hacer zoom.
      const rect = wrapper.getBoundingClientRect();
      const cx = e.clientX - rect.left + wrapper.scrollLeft;
      const cy = e.clientY - rect.top + wrapper.scrollTop;
      const ratio = next / prev;
      requestAnimationFrame(() => {
        wrapper.scrollLeft = cx * ratio - (e.clientX - rect.left);
        wrapper.scrollTop = cy * ratio - (e.clientY - rect.top);
      });
      return next;
    });
  }, []);

  // --- Arrastrar el tablero con el mouse (#763) ---
  // Con touchpad el scroll nativo basta; con mouse no había forma de ir a los
  // lados. Clic central o Espacio + clic izquierdo arrastran el tablero.
  const espacioRef = useRef(false);
  const [espacioPulsado, setEspacioPulsado] = useState(false);
  const paneoRef = useRef<InicioPaneo | null>(null);
  const [paneando, setPaneando] = useState(false);

  useEffect(() => {
    const fijarEspacio = (v: boolean) => {
      espacioRef.current = v;
      setEspacioPulsado(v);
    };
    const abajo = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const escribiendo = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (!esTeclaDePaneo(e.code, escribiendo)) return;
      // Sólo se le quita el Espacio al navegador sobre el lienzo (o sin foco):
      // en un botón de la barra sigue siendo «pulsar».
      const enLienzo = !t || t === document.body || !!canvasWrapperRef.current?.contains(t);
      if (enLienzo) e.preventDefault(); // si no, el contenedor scrollea una página
      if (!e.repeat) fijarEspacio(true);
    };
    const arriba = (e: KeyboardEvent) => {
      if (e.code === "Space") fijarEspacio(false);
    };
    // Soltar Espacio con la ventana sin foco no llega: se resetea al perderlo.
    const perderFoco = () => fijarEspacio(false);
    window.addEventListener("keydown", abajo);
    window.addEventListener("keyup", arriba);
    window.addEventListener("blur", perderFoco);
    return () => {
      window.removeEventListener("keydown", abajo);
      window.removeEventListener("keyup", arriba);
      window.removeEventListener("blur", perderFoco);
    };
  }, []);

  useEffect(() => {
    if (!paneando) return;
    const mover = (e: MouseEvent) => {
      const inicio = paneoRef.current;
      const w = canvasWrapperRef.current;
      if (!inicio || !w) return;
      const { left, top } = scrollTrasArrastre(inicio, { x: e.clientX, y: e.clientY });
      w.scrollLeft = left;
      w.scrollTop = top;
    };
    const soltar = () => {
      paneoRef.current = null;
      setPaneando(false);
    };
    window.addEventListener("mousemove", mover);
    window.addEventListener("mouseup", soltar);
    return () => {
      window.removeEventListener("mousemove", mover);
      window.removeEventListener("mouseup", soltar);
    };
  }, [paneando]);

  /**
   * En CAPTURA, antes que nodos y marco: con Espacio o clic central el gesto es
   * del tablero, no de lo que haya debajo. Corre también en sólo-lectura —mirar
   * un diagrama ajeno también es moverse por él—; el resto de clics se cortan ahí.
   */
  const handleCanvasMouseDownCapture = useCallback((e: React.MouseEvent) => {
    const w = canvasWrapperRef.current;
    if (w && iniciaPaneo(e.button, espacioRef.current)) {
      e.preventDefault(); // sin esto el clic central abre el autoscroll de Windows
      e.stopPropagation();
      paneoRef.current = { x: e.clientX, y: e.clientY, left: w.scrollLeft, top: w.scrollTop };
      setPaneando(true);
      return;
    }
    if (readOnlyRef.current) e.stopPropagation();
  }, []);

  /**
   * Ref CALLBACK, no `useEffect`: el lienzo no está montado en el primer commit
   * (el proyecto se carga después), así que un efecto con dependencias estables
   * corría una sola vez con `canvasWrapperRef.current === null` y se iba sin
   * observar nada. Resultado: al agrandar la ventana el SVG quedaba corto y se
   * veía una franja del fondo al costado hasta el siguiente scroll. Enganchando
   * el observador cuando el nodo APARECE, el resize siempre llega.
   */
  const roRef = useRef<ResizeObserver | null>(null);
  const attachCanvasWrapper = useCallback(
    (node: HTMLDivElement | null) => {
      const previo = canvasWrapperRef.current;
      if (previo) previo.removeEventListener("wheel", onWheelNative);
      roRef.current?.disconnect();
      roRef.current = null;
      canvasWrapperRef.current = node;
      if (!node) return;
      node.addEventListener("wheel", onWheelNative, { passive: false });
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => {
          stretchSvgNow();
          syncViewport();
        });
        ro.observe(node);
        roRef.current = ro;
      }
      syncViewport(); // medir en cuanto aparece, sin esperar un scroll
    },
    [onWheelNative, stretchSvgNow, syncViewport]
  );

  // El viewport del minimapa depende del zoom y del tamaño del contenido: lo
  // resincronizamos cuando cambia el zoom o hay un commit en el historial.
  useEffect(() => {
    syncViewport();
  }, [zoom, revision, syncViewport]);

  // --- Historial (deshacer / rehacer) ---
  const historyRef = useRef<{
    snapshots: Array<{ nodes: [string, DesignerNode][]; links: [string, DesignerLink][] }>;
    index: number;
  }>({ snapshots: [], index: -1 });

  const pushSnapshot = useCallback(
    (n: Map<string, DesignerNode>, l: Map<string, DesignerLink>) => {
      // Antes de guardar el paso, la pertenencia se recalcula para TODOS los
      // nodos: antes sólo se hacía para los que el humano acababa de arrastrar,
      // así que dos cajas dentro de la misma banda podían quedar una en el
      // modelo y otra fuera, sin diferencia visible en el lienzo.
      const norm = reassignContainers(n, notationIdRef.current);
      if (norm.cambios) {
        setNodes(norm.nodes);
        nodesRef.current = norm.nodes;
      }
      const h = historyRef.current;
      h.snapshots = h.snapshots.slice(0, h.index + 1);
      h.snapshots.push({ nodes: Array.from(norm.nodes.entries()), links: Array.from(l.entries()) });
      h.index = h.snapshots.length - 1;
      bump();
    },
    [bump]
  );

  const updateNodes = useCallback(
    (updater: (prev: Map<string, DesignerNode>) => Map<string, DesignerNode>) => {
      if (readOnlyRef.current) return;
      const next = updater(new Map(nodesRef.current));
      setNodes(next);
      pushSnapshot(next, linksRef.current);
    },
    [pushSnapshot]
  );
  /**
   * Cierra el editor de texto del lienzo (#643). Por el mismo camino que la
   * ficha (`updateNodes` → historial), así ⌘Z lo deshace. Igual no cambia
   * nada; un NOMBRE vacío tampoco (dejaría una caja sin rótulo), pero una
   * descripción vacía sí se guarda: borrarla es una edición válida.
   */
  const editarEnLienzo = useCallback(
    (id: string, campo: CampoEnLienzo, valor: string | null) => {
      setEditandoEnLienzo(null);
      if (valor === null) return;
      const limpio = valor.trim();
      const actual = nodesRef.current.get(id);
      if (!actual || (campo === "nombre" && !limpio)) return;
      if (limpio === (campo === "nombre" ? actual.nombre : (actual.descripcion ?? "")).trim()) return;
      updateNodes((prev) => {
        const vivo = prev.get(id);
        if (!vivo) return prev;
        const map = new Map(prev);
        map.set(id, campo === "nombre" ? { ...vivo, nombre: limpio } : { ...vivo, descripcion: limpio });
        return map;
      });
    },
    [updateNodes]
  );
  const updateLinks = useCallback(
    (updater: (prev: Map<string, DesignerLink>) => Map<string, DesignerLink>) => {
      if (readOnlyRef.current) return;
      const next = updater(new Map(linksRef.current));
      setLinks(next);
      pushSnapshot(nodesRef.current, next);
    },
    [pushSnapshot]
  );
  const applySnapshot = useCallback((idx: number) => {
    const snap = historyRef.current.snapshots[idx];
    if (!snap) return;
    setNodes(new Map(snap.nodes));
    setLinks(new Map(snap.links));
    historyRef.current.index = idx;
    setRevision((r) => r + 1);
  }, []);

  const doUndo = useCallback(() => {
    if (readOnlyRef.current) return;
    const h = historyRef.current;
    if (h.index > 0) applySnapshot(h.index - 1);
  }, [applySnapshot]);
  const doRedo = useCallback(() => {
    if (readOnlyRef.current) return;
    const h = historyRef.current;
    if (h.index < h.snapshots.length - 1) applySnapshot(h.index + 1);
  }, [applySnapshot]);

  /**
   * Enrutado con el que NACEN las relaciones de esta vista. Antes era el literal
   * `"orthogonal"` en cada punto de creación; ahora sale de la vista (issue #128)
   * y, si la vista no eligió, nacen rectas: escalonada o curva es una decisión
   * del humano, no el punto de partida.
   */
  const newLinkRouting = meta?.defaultRouting ?? "straight";

  /**
   * Caja bajo el cursor mientras se arrastra una punta (issue #129): `nodeId` se
   * resalta y `valid` dice si soltar ahí reapunta o no (el self-loop no). Es
   * estado de VISTA: la arista no se toca hasta soltar.
   */
  const [reconnectHint, setReconnectHint] = useState<{ nodeId: string; valid: boolean } | null>(null);
  const reconnectHintRef = useRef<{ nodeId: string; valid: boolean } | null>(null);
  useEffect(() => {
    reconnectHintRef.current = reconnectHint;
  }, [reconnectHint]);

  /** De lo seleccionado, cuántas son RELACIONES (la selección mezcla nodos). */
  const selectedLinkCount = Array.from(selectedIds).filter((id) => links.has(id)).length;

  /**
   * Aplica estilo de trazo a un conjunto de relaciones —la selección o toda la
   * vista— en UNA sola operación deshacible (P10: nunca 30 cambios sueltos en el
   * historial). La regla de qué cambia y qué se conserva vive en `link-style.ts`.
   */
  const applyLinkStyle = useCallback(
    (ambito: "selection" | "view", patch: LinkStylePatch) => {
      const ids = ambito === "view" ? ("all" as const) : Array.from(selectedIdsRef.current);
      const res = styleLinks(linksRef.current, ids, patch);
      const aviso = styleLinksSummary(res);
      if (!aviso) {
        toast({ title: "Sin cambios", description: "Esas relaciones ya tenían ese estilo." });
        return;
      }
      setLinks(res.links);
      linksRef.current = res.links;
      pushSnapshot(nodesRef.current, res.links); // un solo paso de Deshacer
      toast({ title: "Relaciones actualizadas", description: aviso });
    },
    [pushSnapshot, toast]
  );

  /** Enrutado por defecto de la VISTA: las relaciones nuevas nacen con él. */
  const setViewRouting = useCallback(
    (routing: "straight" | "curved" | "orthogonal") => {
      setMeta((m) => (m ? { ...m, defaultRouting: routing } : m));
      toast({
        title: "Enrutado por defecto de la vista",
        description: `Las relaciones nuevas nacerán ${ROUTING_LABEL[routing].toLowerCase()}. Las que ya existen no se tocan.`,
      });
    },
    [toast]
  );

  /** Skin del proyecto (spec 022): se alterna y se guarda con el documento. */
  const setViewSkin = useCallback(
    (skin: SkinId) => {
      setMeta((m) => (m ? { ...m, skin } : m));
      const s = SKIN_LIST.find((x) => x.id === skin);
      toast({ title: `Skin ${s?.label.toLowerCase() ?? skin}`, description: s?.description });
    },
    [toast]
  );
  const skinActiva: SkinId = meta?.skin ?? "canon";
  // Perfil de marca que viste la skin editorial (spec 023): el de la
  // organización del proyecto, si no el por defecto. En canónica no se aplica.
  const { perfiles: perfilesDeMarca } = useBrandProfiles();
  const perfilDeMarca = useMemo(() => perfilVigente(orgId, perfilesDeMarca), [orgId, perfilesDeMarca]);
  const estiloDeMarca = useMemo(
    () => (skinActiva === "editorial" ? (cssVarsDePerfil(perfilDeMarca) as React.CSSProperties) : undefined),
    [skinActiva, perfilDeMarca]
  );
  // Los focos de la skin editorial son los hotspots del proyecto, por nombre.
  const skinCtx = useMemo(
    () => ({ skin: skinActiva, focal: new Set(meta?.hotspots ?? []) as ReadonlySet<string> }),
    [skinActiva, meta?.hotspots]
  );

  const esLineaDeVidaRef = useRef((nodeId: string) => {
    const n = nodesRef.current.get(nodeId);
    return !!n && isLifelineContainer(n.tipo_elemento);
  });

  /** ¿Este enlace es un mensaje de secuencia? Lo dicen sus dos extremos. */
  const esMensajeDeSecuenciaLink = useCallback(
    (link: DesignerLink) => esMensajeDeSecuencia(link, esLineaDeVidaRef.current),
    []
  );

  /** ¿Ese nodo es una línea de vida? Lo que decide si un enlace es un mensaje. */
  const esLineaDeVida = useCallback((nodeId: string) => {
    const n = nodesRef.current.get(nodeId);
    return !!n && isLifelineContainer(n.tipo_elemento);
  }, []);

  const deleteSelected = useCallback(() => {
    const ids = selectedIdsRef.current;
    if (ids.size === 0) return;
    const deletedNodes = new Set<string>();
    setNodes((prev) => {
      const n = new Map(prev);
      for (const id of ids) {
        if (n.delete(id)) deletedNodes.add(id);
      }
      nodesRef.current = n;
      return n;
    });
    setLinks((prev) => {
      const l = new Map(prev);
      for (const id of ids) l.delete(id); // enlaces seleccionados directamente
      // ...y cualquier enlace que toque un nodo borrado.
      for (const [lid, link] of l.entries()) {
        if (deletedNodes.has(link.sourceId) || deletedNodes.has(link.targetId)) l.delete(lid);
      }
      // Borrar deja huecos en la secuencia, y un hueco parece que significa
      // algo (FR-017). Se renumera sólo lo que cambia, para no marcar como
      // modificado medio diagrama.
      for (const { id: lid, orden } of renumerar([...l.values()], esLineaDeVida)) {
        const link = l.get(lid);
        if (link) l.set(lid, { ...link, orden });
      }
      linksRef.current = l;
      return l;
    });
    pushSnapshot(nodesRef.current, linksRef.current);
    clearSelection();
  }, [pushSnapshot, clearSelection, esLineaDeVida]);

  const cancelOrDeselect = useCallback(() => {
    connectFromRef.current = null; connectAnchorRef.current = null; connectDraftIdRef.current = null; setConnectAnchor(null);
    setConnectFrom(null);
    setConnectCursor(null);
    setMarquee(null);
    clearSelection();
  }, [clearSelection]);

  // --- Copiar / cortar / pegar / duplicar ---
  // El portapapeles vive en el MÓDULO (ver clipboard.ts): así se copia en una
  // vista y se pega en otra. `clipboardTick` sólo existe para que el menú
  // contextual recalcule si «Pegar» va habilitado tras un copiar.
  const [clipboardTick, setClipboardTick] = useState(0);
  const clipboard = useMemo(() => getSharedClipboard(), [clipboardTick]);

  /** Deja la selección actual en el portapapeles. Devuelve lo copiado (o null). */
  const copySelected = useCallback((): CanvasClipboard | null => {
    const clip = copySelection(nodesRef.current, linksRef.current, selectedIdsRef.current);
    if (!clip) return null;
    setSharedClipboard(clip);
    setClipboardTick((t) => t + 1);
    return clip;
  }, []);

  const doCopy = useCallback(() => {
    const clip = copySelected();
    if (!clip) return;
    toast({
      title: "Copiado",
      description: `${clip.nodes.length} elemento${clip.nodes.length === 1 ? "" : "s"} en el portapapeles.`,
    });
  }, [copySelected, toast]);

  const doCut = useCallback(() => {
    const clip = copySelected();
    if (!clip) return;
    deleteSelected();
    toast({
      title: "Cortado",
      description: `${clip.nodes.length} elemento${clip.nodes.length === 1 ? "" : "s"} en el portapapeles.`,
    });
  }, [copySelected, deleteSelected, toast]);

  /**
   * Pega el contenido dado (o el portapapeles) y deja seleccionado lo nuevo.
   * `at` es un punto del lienzo: lo usa «Pegar aquí» del menú contextual.
   */
  const pasteInto = useCallback(
    (clip: CanvasClipboard | null, at?: { x: number; y: number }) => {
      if (!clip) return;
      const res = pasteClipboard(nodesRef.current, linksRef.current, clip, {
        newId: () => crypto.randomUUID(),
        at,
      });
      // Un solo commit para nodos y enlaces: dos `updateX` seguidos dejarían un
      // paso intermedio en el historial con los nodos pegados sin sus enlaces.
      nodesRef.current = res.nodes;
      linksRef.current = res.links;
      setNodes(res.nodes);
      setLinks(res.links);
      pushSnapshot(res.nodes, res.links);
      setSelectedIds(res.newIds);
    },
    [pushSnapshot]
  );

  const doPaste = useCallback(
    (at?: { x: number; y: number }) => {
      const clip = getSharedClipboard();
      if (!clip) {
        toast({ title: "Nada que pegar", description: "Copiá antes uno o más elementos." });
        return;
      }
      pasteInto(clip, at);
    },
    [pasteInto, toast]
  );

  /** Duplicar no toca el portapapeles: es copiar+pegar en un solo gesto. */
  const doDuplicate = useCallback(() => {
    const clip = copySelection(nodesRef.current, linksRef.current, selectedIdsRef.current);
    pasteInto(clip);
  }, [pasteInto]);

  // Seleccionar todo abarca sólo lo VISIBLE: con un filtro puesto, incluir lo
  // oculto haría que un `Supr` después borrara cosas que no están en pantalla.
  const selectAll = useCallback(() => {
    const v = vistoRef.current;
    setSelectedIds(new Set([...v.nodes.map((n) => n.id), ...v.links.map((l) => l.id)]));
  }, []);

  /**
   * Crea una vista nueva y la enlaza como SUBPROCESO del nodo (lo que hace el
   * botón «Crear» de la ficha, disponible sin abrirla). No entra a la vista: el
   * lienzo se desmontaría antes de que el `viewRef` quede guardado.
   */
  const createSubViewFor = useCallback(
    (nodeId: string) => {
      const node = nodesRef.current.get(nodeId);
      if (!node || subViewExists(node.viewRef)) return;
      const id = createSubView(node.nombre?.trim() || "Subproceso");
      if (!id) return;
      updateNodes((prev) => {
        const vivo = prev.get(nodeId);
        if (!vivo) return prev;
        const map = new Map(prev);
        map.set(nodeId, { ...vivo, viewRef: id });
        return map;
      });
      toast({
        title: "Subproceso creado",
        description: `Vista enlazada a «${node.nombre}». Entrá con «Abrir subproceso» o con la marca ⊞ del nodo.`,
      });
    },
    [createSubView, subViewExists, updateNodes, toast]
  );

  // --- Menú contextual (clic derecho) ---
  // `at` es el punto del LIENZO donde se abrió: es dónde cae «Pegar aquí».
  const [contextMenu, setContextMenu] = useState<
    | {
        x: number;
        y: number;
        at: { x: number; y: number };
        target: { kind: "node"; id: string } | { kind: "link"; id: string } | { kind: "canvas" };
      }
    | null
  >(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  // El menú contextual navega con ↑↓ en fase de CAPTURA y no corta la
  // propagación, así que su flecha llegaba igual al listener del lienzo y
  // movía la caja mientras se elegía una opción del menú sobre ESA caja.
  const contextMenuAbiertoRef = useRef(false);
  useEffect(() => {
    contextMenuAbiertoRef.current = contextMenu !== null;
  }, [contextMenu]);

  const openContextMenu = useCallback(
    (e: React.MouseEvent, target: { kind: "node" | "link"; id: string } | { kind: "canvas" }) => {
      e.preventDefault();
      e.stopPropagation();
      if (!svgRef.current) return;
      // Clic derecho sobre algo que NO estaba seleccionado: pasa a ser la
      // selección (como en cualquier editor), y el menú actúa sobre eso.
      if (target.kind !== "canvas" && !selectedIdsRef.current.has(target.id)) {
        selectOnly(target.id);
      }
      const p = toSvgPoint(e.clientX, e.clientY);
      setHoverCard(null);
      setContextMenu({ x: e.clientX, y: e.clientY, at: { x: p.x, y: p.y }, target });
    },
    [selectOnly]
  );

  // --- Carga de la fuente (proyecto activo o grafo de la vista) ---
  const loadedFileId = useRef<string | null>(null);
  const skipFirstSave = useRef(true);
  // Lo ÚLTIMO que este lienzo emitió por autoguardado y lo último que sembró.
  // Sirven para distinguir el round-trip propio (mismo objeto de vuelta) de un
  // REEMPLAZO EXTERNO —p.ej. `set_view_graph` del constructor—, que llega como un
  // objeto nuevo que este lienzo nunca emitió y por eso debe re-sembrarse (#bug
  // "el diagrama entra a la vista pero el lienzo no lo pinta").
  const lastEmittedRef = useRef<GraphData | null>(null);
  const seededContentRef = useRef<GraphData | null>(null);
  useEffect(() => {
    if (!sourceContent || !sourceKey) {
      if (!isViewMode) {
        setMeta(null);
        setNodes(new Map());
        setLinks(new Map());
        loadedFileId.current = null;
      }
      return;
    }
    // Se re-siembra si cambió la fuente O si el contenido entrante es uno que este
    // lienzo NO produjo (reemplazo externo). La decisión es pura y está probada.
    const mismaFuente = loadedFileId.current === sourceKey;
    if (mismaFuente && sharedProject && sourceContent !== lastEmittedRef.current && sourceContent !== seededContentRef.current) {
      const previous = lastEmittedRef.current ?? seededContentRef.current;
      if (previous) {
        const before = graphDataToCanvas(previous), after = graphDataToCanvas(sourceContent);
        const nextNodes = applyRecordDelta(nodesRef.current, before.nodes, after.nodes, true);
        const nextLinks = applyRecordDelta(linksRef.current, before.links, after.links, true);
        for (const snapshot of historyRef.current.snapshots) {
          snapshot.nodes = [...applyRecordDelta(new Map(snapshot.nodes), before.nodes, after.nodes)];
          snapshot.links = [...applyRecordDelta(new Map(snapshot.links), before.links, after.links)];
        }
        nodesRef.current = nextNodes; linksRef.current = nextLinks;
        setNodes(nextNodes); setLinks(nextLinks);
        seededContentRef.current = sourceContent; lastEmittedRef.current = null;
        skipFirstSave.current = true; setMeta(metaFromContent(sourceContent));
        setSaveState("saved");
        // Keep viewport, selection, active text drafts and local undo position.
        return;
      }
    }
    if (
      !debeResembrar({
        loadedKey: loadedFileId.current,
        sourceKey,
        incoming: sourceContent,
        lastEmitted: lastEmittedRef.current,
        lastSeeded: seededContentRef.current,
      })
    ) {
      return;
    }
    if (mismaFuente) fittedKeyRef.current = null; // reemplazo externo: re-encuadrar
    loadedFileId.current = sourceKey;
    seededContentRef.current = sourceContent;
    skipFirstSave.current = true; // no guardar el contenido recién cargado

    // Al ABRIR se normaliza la pertenencia: lo guardado puede venir de una
    // sesión con la regla vieja (por esquina, y sólo para lo que se arrastró),
    // así que el árbol del modelo no coincidía con las bandas del lienzo.
    const { nodes: crudos, links: l } = graphDataToCanvas(sourceContent);
    const n = reassignContainers(crudos, sourceContent.notation ?? notationId).nodes;

    // Al ABRIR se migran los mensajes de secuencia guardados antes de que el
    // orden existiera (T19): el orden sale de la altura con la que se venían
    // dibujando y el punteado se lee como retorno. Se hace acá y no con un
    // script masivo: un diagrama que nadie abre no se toca, y no hay un paso
    // que pueda fallar a mitad y dejar medio repo en un estado y medio en otro.
    const esLdV = (nodeId: string) => {
      const nodo = n.get(nodeId);
      return !!nodo && isLifelineContainer(nodo.tipo_elemento);
    };
    const mensajes = [...l.values()].filter((k) => esMensajeDeSecuencia(k, esLdV));
    if (mensajes.length && necesitaMigracion(mensajes)) {
      // La `y` de un mensaje no se guarda: se toma la de su ancla si la tiene,
      // y si no la del punto medio entre sus extremos, que es donde se veía.
      const conY = mensajes.map((k) => {
        const ep = linkEndpoints(k, n, sourceContent.notation ?? notationId);
        return { ...k, y: ep ? (ep.start.y + ep.end.y) / 2 : undefined };
      });
      for (const m of migrarMensajes(conY)) {
        const vivo = l.get(m.id);
        if (vivo) l.set(m.id, { ...vivo, orden: m.orden, messageKind: m.messageKind });
      }
    }
    // Lienzo nuevo y vacío: sembrar un contenedor inicial de la notación activa.
    if (n.size === 0 && seedContainerType && !sharedProject && !collaboration?.busy) {
      const seedName = `${seedContainerType} Principal`;
      const id = `agg-${seedName}`;
      n.set(id, {
        id,
        nombre: seedName,
        tipo_elemento: seedContainerType,
        agregado: seedName,
        descripcion: "",
        estado_comparativo: "nuevo",
        x: 60,
        y: 60,
        width: AGGREGATE_DEFAULT_WIDTH,
        height: AGGREGATE_DEFAULT_HEIGHT,
      });
    }
    setNodes(n);
    setLinks(l);
    setMeta(metaFromContent(sourceContent));
    historyRef.current = {
      snapshots: [{ nodes: Array.from(n.entries()), links: Array.from(l.entries()) }],
      index: 0,
    };
    clearSelection();
  }, [sourceKey, sourceContent, isViewMode, sharedProject]);

  // Encuadra el contenido al ABRIR el documento/vista: sin esto un modelo
  // importado o recién sembrado aparece diminuto en una esquina del lienzo.
  const fittedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!meta || fittedKeyRef.current === sourceKey) return;
    if (nodesRef.current.size === 0) return; // lienzo vacío: nada que encuadrar
    fittedKeyRef.current = sourceKey;
    // Tras el primer paint: el wrapper ya tiene alto/ancho medibles.
    requestAnimationFrame(() => fitToContent({ maxZoom: 1 }));
  }, [sourceKey, meta, fitToContent]);

  // --- Autoguardado: lienzo + metadatos -> proyecto o vista ---
  useEffect(() => {
    if (!meta) return;
    if (skipFirstSave.current) {
      skipFirstSave.current = false;
      return;
    }
    setSaveState("saving");
    const content = buildContent(nodesRef.current, linksRef.current, meta, notationId, notacionesExtra);
    lastEmittedRef.current = content; // lo propio: no re-sembrar en el round-trip
    if (onChangeRef.current) onChangeRef.current(content);
    else if (currentFileId) handleDesignUpdate(currentFileId, content);
    const t = setTimeout(() => setSaveState("saved"), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, meta, currentFileId, notationId, notacionesExtra]);

  // --- Acciones desde el menú nativo de Electron ---
  // El QUÉ hace cada acción vive en el mapa `acciones`, más abajo (junto a los
  // exportadores, por su orden de declaración). Acá sólo se enchufa el canal, y se
  // lee por ref para no re-suscribirse en cada render.
  const accionesRef = useRef<Record<DesignerActionId, () => void> | null>(null);
  useEffect(() => {
    const api = hostBridge();
    if (!api?.onDesignerAction) return;
    return api.onDesignerAction((action: string) => {
      accionesRef.current?.[action as DesignerActionId]?.();
    });
  }, []);

  /**
   * Mueve la selección con las flechas (#257).
   *
   * El historial se COMPARTE con el arrastre del mouse: la flecha mantenida
   * cambia posiciones sin registrar nada, y un rato después de soltarla se
   * guarda UN paso. Sin esa espera, mover una caja diez pasos dejaba diez
   * entradas de deshacer y volver atrás era imposible.
   */
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Se llama desde cleanups que no deben re-suscribirse: por ref, no por dep.
  const nudgeFlushRef = useRef<(() => void) | null>(null);
  const nudgeFlush = useCallback(() => {
    if (!nudgeTimerRef.current) return;
    clearTimeout(nudgeTimerRef.current);
    nudgeTimerRef.current = null;
    pushSnapshot(nodesRef.current, linksRef.current);
  }, [pushSnapshot]);
  nudgeFlushRef.current = nudgeFlush;
  const nudgeSelection = useCallback(
    (dx: number, dy: number) => {
      const sel = selectedIdsRef.current;
      const n = new Map(nodesRef.current);
      let movidos = 0;
      for (const id of sel) {
        const node = n.get(id);
        if (!node) continue; // un enlace seleccionado no tiene posición propia
        n.set(id, { ...node, x: node.x + dx, y: node.y + dy });
        movidos++;
      }
      if (movidos === 0) return;
      nodesRef.current = n;
      setNodes(n);
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = setTimeout(nudgeFlush, 400);
    },
    [nudgeFlush]
  );

  // El paso pendiente se GUARDA antes de irse, no se descarta.
  useEffect(
    () => () => {
      nudgeFlushRef.current?.();
    },
    []
  );

  // Cambiar de vista también cierra la ráfaga: un timer pendiente de la vista
  // anterior se resolvía con `nodesRef.current` ya apuntando a la nueva, y
  // escribía el paso en el diagrama equivocado.
  useEffect(() => {
    return () => {
      nudgeFlushRef.current?.();
    };
  }, [sourceKey]);

  // --- Atajos de teclado ---
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.getAttribute("contenteditable") === "true");

      if (e.key === "Escape") {
        // Con foco activo, el primer Escape sólo lo apaga (#617): la ficha desde
        // la que se enfocó sigue abierta.
        if (focoRef.current) {
          setFocoCentro(null);
          return;
        }
        // Con la ficha abierta, Escape la CIERRA (ya no hay nada que descartar:
        // se guarda sola). Sin ficha, cancela la conexión o deselecciona.
        if (editorOpenRef.current) {
          setEditingNode(null);
          setEditingLink(null);
          return;
        }
        cancelOrDeselect();
        return;
      }
      if (typing || readOnlyRef.current) return;
      // El tirador de ancho de la paleta ya mueve con las flechas cuando tiene
      // el foco. Este listener vive en `window`, así que sin esta guarda una
      // flecha cambiaba el ancho Y movía las cajas de un saque.
      if (target?.getAttribute("role") === "separator") return;

      // "?" (Shift+/): abre la ayuda de atajos. Convención extendida en editores.
      if (e.key === "?") {
        e.preventDefault();
        setHelpOpen(true);
        return;
      }

      const mod = hasPlatformModifier(e);

      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        doRedo();
      } else if (mod && e.key.toLowerCase() === "c") {
        if (selectedIdsRef.current.size === 0) return;
        e.preventDefault();
        doCopy();
      } else if (mod && e.key.toLowerCase() === "x") {
        if (selectedIdsRef.current.size === 0) return;
        e.preventDefault();
        doCut();
      } else if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        doPaste();
      } else if (mod && e.key.toLowerCase() === "d") {
        if (selectedIdsRef.current.size === 0) return;
        e.preventDefault();
        doDuplicate();
      } else if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
      } else if (e.key === "Enter") {
        // Editar lo seleccionado sin soltar el teclado (equivale al doble clic).
        if (selectedIdsRef.current.size !== 1) return;
        const id = Array.from(selectedIdsRef.current)[0];
        const n = nodesRef.current.get(id);
        const l = linksRef.current.get(id);
        if (!n && !l) return;
        e.preventDefault();
        if (n) {
          setEditingLink(null);
          setEditingNode(n);
        } else if (l) {
          setEditingNode(null);
          setEditingLink(l);
        }
      } else if (isNudgeKey(e.key)) {
        // El menú contextual se queda con las flechas mientras está abierto.
        if (contextMenuAbiertoRef.current) return;
        if (selectedIdsRef.current.size === 0) return;
        const paso = nudgeForKey(e.key, { shiftKey: e.shiftKey }, GRID);
        if (!paso) return;
        // Sin esto la flecha además desplaza el scroll del contenedor.
        e.preventDefault();
        nudgeSelection(paso.dx, paso.dy);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedIdsRef.current.size === 0) return;
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [doUndo, doRedo, deleteSelected, cancelOrDeselect, doCopy, doCut, doPaste, doDuplicate, selectAll, nudgeSelection]);

  // --- Drag & drop desde la paleta ---
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const toSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  };
  const presencePoint = useRef<{ x: number; y: number } | null>(null);
  const presenceSent = useRef(0);
  // Lo que el agente lleva en la mano se pinta donde va, cuadro a cuadro: la
  // caja real viaja con su cursor, como cuando una persona arrastra. Sólo se
  // pinta; se guarda al soltar (gestos.ts). Las líneas de esas cajas pierden
  // sus quiebres mientras viajan: el trazo viejo no sirve en el lugar nuevo.
  const presenceViewId = isViewMode ? sourceId ?? "design" : "design";
  const enMano = useMemo(
    () => (collaboration?.peers ?? []).filter((p) => p.agent && p.viewId === presenceViewId).flatMap((p) => p.moving ?? []),
    [collaboration?.peers, presenceViewId]
  );
  const nodosEnPantalla = useMemo(() => enPantalla(nodes, enMano), [nodes, enMano]);
  const enlacesEnPantalla = useMemo(() => {
    if (!enMano.length) return links;
    const ids = new Set(enMano.map((m) => m.id));
    const out = new Map(links);
    for (const [id, l] of links)
      if (ids.has(l.sourceId) || ids.has(l.targetId)) out.set(id, { ...l, midpoints: undefined, midpoint: undefined });
    return out;
  }, [links, enMano]);
  const presenceNodes = useMemo(() => new Map([...nodosEnPantalla].map(([id, node]) => {
    const { w, h } = nodeBox(node, notationId);
    return [id, { x: node.x, y: node.y, width: w, height: h }] as const;
  })), [nodosEnPantalla, notationId]);
  const presenceSender = collaboration?.publishPresence;
  const presenceState = useRef({ selectedIds, draggingInfo, connectFrom, connectCursor, connectAnchor, viewId: isViewMode ? sourceId ?? "design" : "design" });
  presenceState.current = { selectedIds, draggingInfo, connectFrom, connectCursor, connectAnchor, viewId: isViewMode ? sourceId ?? "design" : "design" };
  const sendCanvasPresence = useCallback(() => {
    const state = presenceState.current;
    presenceSender?.({ viewId: state.viewId, pointer: presencePoint.current, selectedIds: [...state.selectedIds],
      connecting: state.connectFrom && state.connectCursor ? { sourceId: state.connectFrom, ...state.connectCursor, ...(state.connectAnchor ? { anchor: state.connectAnchor } : {}), ...(connectDraftIdRef.current ? { id: connectDraftIdRef.current } : {}) } : undefined,
      moving: state.draggingInfo ? [...state.selectedIds].slice(0, 2).flatMap(id => {
        const node = nodesRef.current.get(id);
        if (!node) return [];
        const { w, h } = nodeBox(node, notationIdRef.current);
        return [{ id, x: node.x, y: node.y, width: w, height: h }];
      }) : [] });
  }, [presenceSender]);
  useEffect(() => { sendCanvasPresence(); }, [connectFrom, draggingInfo, sendCanvasPresence]);
  useEffect(() => {
    sendCanvasPresence(); const timer = setInterval(sendCanvasPresence, 2000);
    return () => { clearInterval(timer); presenceSender?.({ viewId: presenceState.current.viewId, pointer: null, selectedIds: [], moving: [] }); };
  }, [sendCanvasPresence, presenceSender, sourceKey]);

  /** Crea el elemento soltado desde la paleta en `p` (dentro del contenedor bajo el punto). */
  const soltarNuevo = useCallback(
    (dropped: { tipo_elemento: DesignerNode["tipo_elemento"]; nombre: string }, p: { x: number; y: number }) => {
      const isContainer = isContainerType(dropped.tipo_elemento);

      // Contenedor bajo el punto donde se suelta, con la MISMA regla que el
      // resto (`containment.ts`): se prueba la caja que tendría el nodo ahí.
      let smallest: DesignerNode | null = null;
      if (!isContainer) {
        const caja = sizeOfType(dropped.tipo_elemento, notationId);
        smallest = containerOf(
          {
            id: "__drop__",
            nombre: "__drop__",
            tipo_elemento: dropped.tipo_elemento,
            agregado: "",
            estado_comparativo: "nuevo",
            descripcion: "",
            x: p.x - caja.w / 2,
            y: p.y - caja.h / 2,
            width: caja.w,
            height: caja.h,
          } as DesignerNode,
          nodesRef.current.values(),
          notationId
        );
      }

      const uniqueName = (base: string) => {
        let name = base;
        let i = 2;
        const names = new Set(Array.from(nodesRef.current.values()).map((n) => n.nombre));
        while (names.has(name)) name = `${base} ${i++}`;
        return name;
      };

      const id = crypto.randomUUID();
      const nombre = isContainer ? uniqueName(dropped.tipo_elemento) : dropped.tipo_elemento;
      const node: DesignerNode = {
        id,
        nombre,
        tipo_elemento: dropped.tipo_elemento,
        agregado: isContainer ? nombre : smallest ? smallest.nombre : "",
        estado_comparativo: "nuevo",
        descripcion: "",
        x: isContainer ? p.x - AGGREGATE_DEFAULT_WIDTH / 2 : p.x - sizeOfType(dropped.tipo_elemento, notationId).w / 2,
        y: isContainer ? p.y - AGGREGATE_DEFAULT_HEIGHT / 2 : p.y - sizeOfType(dropped.tipo_elemento, notationId).h / 2,
        ...(isContainer
          ? { width: AGGREGATE_DEFAULT_WIDTH, height: AGGREGATE_DEFAULT_HEIGHT }
          : {}),
      };
      updateNodes((prev) => {
        const n = new Map(prev);
        n.set(id, node);
        return n;
      });
    },
    [updateNodes, notationId]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const data = e.dataTransfer.getData("application/json");
      if (!data || !svgRef.current) return;
      const dropped: { tipo_elemento: DesignerNode["tipo_elemento"]; nombre: string } =
        JSON.parse(data);
      const p = toSvgPoint(e.clientX, e.clientY);
      // Encima de una caja de OTRO tipo: se pregunta si sustituirla (#670). Un
      // contenedor soltado, o soltar sobre un contenedor, sigue el camino de siempre.
      if (!isContainerType(dropped.tipo_elemento)) {
        const cajas = Array.from(nodesRef.current.values(), (n) => {
          const { w, h } = nodeBox(n, notationId);
          return { id: n.id, x: n.x, y: n.y, w, h, contenedor: isContainerType(n.tipo_elemento) };
        });
        const targetId = cajaBajoPunto(p, cajas);
        const target = targetId ? nodesRef.current.get(targetId) : undefined;
        if (target && target.tipo_elemento !== dropped.tipo_elemento) {
          setSustitucion({ targetId: target.id, dropped, p });
          return;
        }
      }
      soltarNuevo(dropped, p);
    },
    [soltarNuevo, notationId]
  );

  /** Aplica la sustitución confirmada: mismo id, tipo y forma nuevos. */
  const confirmarSustitucion = useCallback(() => {
    if (!sustitucion) return;
    const { targetId, dropped } = sustitucion;
    setSustitucion(null);
    updateNodes((prev) => {
      const vivo = prev.get(targetId);
      if (!vivo) return prev; // se borró mientras se preguntaba: no se resucita
      const nuevo = nodeBox({ ...vivo, tipo_elemento: dropped.tipo_elemento, width: undefined, height: undefined }, notationId);
      const map = new Map(prev);
      map.set(targetId, sustituirTipo(vivo, dropped.tipo_elemento, nuevo, nodeBox(vivo, notationId)));
      return map;
    });
  }, [sustitucion, updateNodes, notationId]);

  // --- Mover / redimensionar / seleccionar ---
  const handleNodeMouseDown = useCallback(
    (e: React.MouseEvent, nodeId: string, handle: "move" | "resize" = "move") => {
      if (e.button !== 0) return;
      const node = nodesRef.current.get(nodeId);
      if (!node || !svgRef.current) return;
      e.stopPropagation();

      if (handle === "resize") {
        selectOnly(nodeId);
        setDraggingInfo({ type: "resize", id: nodeId });
        return;
      }

      // Shift/⌘/Ctrl → alterna la pertenencia a la selección, sin arrastrar.
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        toggleSelect(nodeId);
        return;
      }

      // Sin modificador: si el nodo ya está en una selección múltiple, se mueve el
      // grupo entero; si no, pasa a ser la única selección.
      let sel = selectedIdsRef.current;
      if (!sel.has(nodeId)) {
        sel = new Set([nodeId]);
        setSelectedIds(sel);
      }
      // El inspector NO es modal: si está abierto, seleccionar otro elemento
      // pasa a editar ESE (antes había que cerrarlo y hacer doble clic).
      if (editorOpenRef.current) {
        const n = nodesRef.current.get(nodeId);
        if (n) {
          setEditingLink(null);
          setEditingNode(n);
        }
      }
      const p = toSvgPoint(e.clientX, e.clientY);
      const origins = new Map<string, { x: number; y: number }>();
      for (const id of sel) {
        const n = nodesRef.current.get(id);
        if (n) origins.set(id, { x: n.x, y: n.y });
      }
      setDraggingInfo({ type: "move", startX: p.x, startY: p.y, origins });
    },
    [selectOnly, toggleSelect]
  );

  // Arranca un marco de selección al pulsar sobre el fondo vacío del lienzo.
  const handleCanvasMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      if (e.target !== svgRef.current) return; // sólo el fondo, no un nodo/enlace
      if (connectFromRef.current) return;
      const p = toSvgPoint(e.clientX, e.clientY);
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      setFocoCentro(null); // clic en el fondo: vuelve la vista normal (#617)
      if (!additive) clearSelection();
      setMarquee({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, additive });
    },
    [clearSelection]
  );

  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent) => {
      // Conexión por arrastre en curso: actualiza la línea guía hacia el cursor.
      if (connectFromRef.current && svgRef.current) {
        const p = toSvgPoint(e.clientX, e.clientY);
        setConnectCursor({ x: p.x, y: p.y });
        return;
      }
      // Reanclado de una punta de enlace: guarda la posición normalizada sobre la caja.
      const ep = endpointDragRef.current;
      if (ep && svgRef.current) {
        const p = toSvgPoint(e.clientX, e.clientY);
        const link = linksRef.current.get(ep.linkId);
        if (!link) return;
        // Etiqueta: se guarda cuánto se separó de su sitio sobre el trazo, así
        // sigue a la línea cuando los nodos se mueven.
        if (ep.kind === "reorder") {
          // La `y` se mide desde el tope de la línea de vida, que es de donde
          // parte `alturaDeMensaje`. Se aplica en cada movimiento: el mensaje
          // SALTA de hueco en hueco, y ese salto es la respuesta visual de que
          // lo que cambia es el orden, no la posición.
          const s0 = nodesRef.current.get(link.sourceId);
          const t0 = nodesRef.current.get(link.targetId);
          if (!s0 || !t0) return;
          const tope = Math.max(s0.y, t0.y);
          const cambios = reordenarPorArrastre(
            [...linksRef.current.values()],
            ep.linkId,
            p.y - tope,
            esLineaDeVidaRef.current
          );
          if (!cambios.length) return;
          setLinks((prev) => {
            const l = new Map(prev);
            for (const c of cambios) {
              const cur = l.get(c.id);
              if (cur) l.set(c.id, { ...cur, orden: c.orden });
            }
            linksRef.current = l;
            return l;
          });
          return;
        }
        if (ep.kind === "label") {
          const geo = linkGeometry(link, nodesRef.current, notationId, skinDeMeta);
          if (!geo) return;
          setLinks((prev) => {
            const l = new Map(prev);
            const cur = l.get(ep.linkId);
            if (cur) {
              l.set(ep.linkId, {
                ...cur,
                labelOffset: { x: p.x - geo.labelAnchor.x, y: p.y - geo.labelAnchor.y },
              });
            }
            linksRef.current = l;
            return l;
          });
          return;
        }
        // Doblez auto → crea el primer punto de quiebre; wp → mueve el de su índice.
        if (ep.kind === "bend" || ep.kind === "wp") {
          setLinks((prev) => {
            const l = new Map(prev);
            const cur = l.get(ep.linkId);
            if (cur) {
              const ways = cur.midpoints && cur.midpoints.length
                ? [...cur.midpoints]
                : cur.midpoint
                ? [cur.midpoint]
                : [];
              if (ep.kind === "bend") {
                ways.splice(0, ways.length, { x: p.x, y: p.y });
              } else if (typeof ep.index === "number") {
                ways[ep.index] = { x: p.x, y: p.y };
              }
              // Arrastrarlo lo vuelve MANUAL: a partir de acá es del humano y
              // «Organizar» ya no puede reemplazarlo (TS-014).
              l.set(ep.linkId, { ...cur, midpoint: undefined, midpoints: ways, geometriaAuto: undefined });
            }
            linksRef.current = l;
            return l;
          });
          return;
        }
        const nodeId = ep.kind === "source" ? link.sourceId : link.targetId;
        const node = nodesRef.current.get(nodeId);
        if (!node) return;
        // ¿La punta está sobre OTRA caja? Entonces esto es un REAPUNTADO, no un
        // reanclado: se marca el destino y el ancla no se toca hasta soltar. Sin
        // esto la punta quedaba presa de su nodo (issue #129).
        const bajoCursor = nodeAtPoint(nodesRef.current, p, notationId);
        if (bajoCursor && bajoCursor.id !== nodeId) {
          const otro = ep.kind === "source" ? link.targetId : link.sourceId;
          const valid = bajoCursor.id !== otro; // origen = destino no se dibuja
          const hint = reconnectHintRef.current;
          if (!hint || hint.nodeId !== bajoCursor.id || hint.valid !== valid) {
            setReconnectHint({ nodeId: bajoCursor.id, valid });
          }
          return;
        }
        if (reconnectHintRef.current) setReconnectHint(null);
        const { w, h } = nodeBox(node, notationId);
        const ax = Math.min(1, Math.max(0, (p.x - node.x) / w));
        const ay = Math.min(1, Math.max(0, (p.y - node.y) / h));
        const key = ep.kind === "source" ? "sourceAnchor" : "targetAnchor";
        setLinks((prev) => {
          const l = new Map(prev);
          const cur = l.get(ep.linkId);
          if (cur) l.set(ep.linkId, { ...cur, [key]: { x: ax, y: ay } });
          linksRef.current = l;
          return l;
        });
        return;
      }
      // Marco de selección en curso.
      if (marqueeRef.current && svgRef.current) {
        const p = toSvgPoint(e.clientX, e.clientY);
        setMarquee((m) => (m ? { ...m, x1: p.x, y1: p.y } : m));
        return;
      }
      if (!draggingInfo || !svgRef.current) return;
      const p = toSvgPoint(e.clientX, e.clientY);
      if (draggingInfo.type === "move") {
        const dx = p.x - draggingInfo.startX;
        const dy = p.y - draggingInfo.startY;
        setNodes((prev) => {
          const n = new Map(prev);
          for (const [id, o] of draggingInfo.origins) {
            const node = n.get(id);
            if (node) n.set(id, { ...node, x: o.x + dx, y: o.y + dy });
          }
          nodesRef.current = n;
          return n;
        });
      } else {
        setNodes((prev) => {
          const n = new Map(prev);
          const node = n.get(draggingInfo.id);
          // El texto libre se redimensiona para controlar el ancho (y con él, dónde
          // envuelve); sus mínimos son chicos porque no es una caja con contenido.
          const esTexto = node ? shapeForType(node.tipo_elemento) === "text" : false;
          if (node && (isContainerType(node.tipo_elemento) || esTexto)) {
            n.set(draggingInfo.id, {
              ...node,
              width: Math.max(p.x - node.x, esTexto ? 40 : 200),
              height: Math.max(p.y - node.y, esTexto ? 24 : 150),
            });
          }
          nodesRef.current = n;
          return n;
        });
      }
    },
    [draggingInfo, notationId, skinDeMeta]
  );

  const handleCanvasMouseUp = useCallback(() => {
    // Soltar sobre lienzo vacío durante una conexión → cancelar (sin enlace).
    if (connectFromRef.current) {
      connectFromRef.current = null; connectAnchorRef.current = null; connectDraftIdRef.current = null; setConnectAnchor(null);
      setConnectFrom(null);
      setConnectCursor(null);
      return;
    }
    // Fin del arrastre de una punta: si quedó sobre otra caja, REAPUNTA la
    // relación conservando todo lo demás; si no, consolida el reanclado. Soltar
    // en el vacío o sobre el otro extremo deja la arista como estaba.
    if (endpointDragRef.current) {
      const ep = endpointDragRef.current;
      const hint = reconnectHintRef.current;
      endpointDragRef.current = null;
      setReconnectHint(null);
      if (hint && (ep.kind === "source" || ep.kind === "target")) {
        const link = linksRef.current.get(ep.linkId);
        const next = hint.valid && link ? reconnectLink(link, ep.kind, hint.nodeId) : null;
        if (next && next !== link) {
          const l = new Map(linksRef.current);
          l.set(next.id, next);
          setLinks(l);
          linksRef.current = l;
          pushSnapshot(nodesRef.current, l);
          return;
        }
        if (!hint.valid) {
          toast({
            variant: "destructive",
            title: "No se puede reapuntar ahí",
            description: "Origen y destino serían el mismo elemento: esa relación no se dibuja.",
          });
        }
      }
      pushSnapshot(nodesRef.current, linksRef.current);
      return;
    }
    // Cierre del marco de selección.
    const mq = marqueeRef.current;
    if (mq) {
      const xMin = Math.min(mq.x0, mq.x1);
      const xMax = Math.max(mq.x0, mq.x1);
      const yMin = Math.min(mq.y0, mq.y1);
      const yMax = Math.max(mq.y0, mq.y1);
      const hit = new Set<string>(mq.additive ? selectedIdsRef.current : []);
      // Marco con tamaño real (no un clic): selecciona los nodos que intersecta.
      if (xMax - xMin > 3 || yMax - yMin > 3) {
        for (const node of nodesRef.current.values()) {
          const { w, h } = nodeBox(node, notationId);
          if (node.x < xMax && node.x + w > xMin && node.y < yMax && node.y + h > yMin) {
            hit.add(node.id);
          }
        }
      }
      setSelectedIds(hit);
      setMarquee(null);
      return;
    }
    if (!draggingInfo) return;
    // La pertenencia (qué contenedor adopta a cada nodo) la recalcula
    // `pushSnapshot` con la regla única de `containment.ts`: acá no se repite.
    pushSnapshot(nodesRef.current, linksRef.current);
    setDraggingInfo(null);
  }, [draggingInfo, pushSnapshot, notationId]);

  // --- Selección ---
  // La selección de nodos se resuelve en mousedown; el click no debe reajustarla
  // (colapsaría una selección de grupo tras arrastrar).
  const handleNodeClick = useCallback(() => {}, []);
  // Selección de enlaces (soporta alternar con Shift/⌘).
  const handleLinkClick = useCallback(
    (e: React.MouseEvent, linkId: string) => {
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        toggleSelect(linkId);
        return;
      }
      selectOnly(linkId);
      // Inspector abierto: pasa a editar el enlace recién seleccionado.
      if (editorOpenRef.current) {
        const l = linksRef.current.get(linkId);
        if (l) {
          setEditingNode(null);
          setEditingLink(l);
        }
      }
    },
    [toggleSelect, selectOnly]
  );

  // Arranca el arrastre de una punta (reanclar) o del doblez auto del enlace.
  const startEndpointDrag = useCallback(
    (e: React.MouseEvent, linkId: string, which: "source" | "target" | "bend") => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      endpointDragRef.current = { linkId, kind: which };
      selectOnly(linkId);
    },
    [selectOnly]
  );

  // Arranca el arrastre de un punto de quiebre existente (por índice).
  const startWaypointDrag = useCallback(
    (e: React.MouseEvent, linkId: string, index: number) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      endpointDragRef.current = { linkId, kind: "wp", index };
      selectOnly(linkId);
    },
    [selectOnly]
  );

  // Arrastre de la etiqueta de un enlace: la separa del trazo sin tocar la línea.
  /**
   * Arrancar el reordenamiento por arrastre de un MENSAJE (T18).
   *
   * Sólo aplica en secuencia: en las demás notaciones no hace nada y el
   * lienzo se comporta como siempre. Arrastrar en vertical cambia el ORDEN, no
   * la altura — la altura sigue saliendo del orden, así que no hay dos fuentes
   * de verdad; lo que no existe es la posición libre.
   */
  /**
   * Añade un mensaje de un participante A SÍ MISMO (T23). Toma el siguiente
   * lugar de la secuencia, como cualquier mensaje: una auto-llamada ocurre en
   * un momento concreto, no fuera del tiempo.
   */
  const addSelfCall = useCallback(
    (nodeId: string) => {
      if (!esLineaDeVidaRef.current(nodeId)) return;
      const id = `link-${nodeId}-${nodeId}-${crypto.randomUUID()}`;
      updateLinks((prev) => {
        const n = new Map(prev);
        const orden = ordenParaNuevo(
          { sourceId: nodeId, targetId: nodeId },
          [...prev.values()],
          esLineaDeVidaRef.current
        );
        n.set(id, {
          id,
          sourceId: nodeId,
          targetId: nodeId,
          descripcion: "se llama",
          ...(orden !== undefined ? { orden } : {}),
        });
        return n;
      });
    },
    [updateLinks]
  );

  /**
   * Añade una columna a una caja de tabla desde el LIENZO. Existe porque abrir
   * la ficha para cada columna rompe el ritmo de modelar: se dibuja la tabla y
   * se le van sumando columnas ahí mismo. El nombre libre lo decide
   * `nuevaColumna` (dos columnas con el mismo nombre no son dos columnas).
   */
  const addColumn = useCallback(
    (nodeId: string, base: Partial<TableColumn> = {}) => {
      updateNodes((prev) => {
        const n = prev.get(nodeId);
        if (!n || !isTableType(n.tipo_elemento)) return prev;
        if ((n.columnas?.length ?? 0) >= MAX_COLUMNAS_POR_TABLA) {
          toast({
            title: `Máximo ${MAX_COLUMNAS_POR_TABLA} columnas`,
            description: `"${n.nombre}" ya llegó al tope.`,
          });
          return prev;
        }
        return new Map(prev).set(nodeId, { ...n, columnas: agregarColumna(n.columnas, base) });
      });
    },
    [updateNodes, toast]
  );

  const startMessageReorder = useCallback(
    (e: React.MouseEvent, linkId: string) => {
      const link = linksRef.current.get(linkId);
      if (!link || !esMensajeDeSecuenciaLink(link)) return;
      e.stopPropagation();
      e.preventDefault();
      endpointDragRef.current = { linkId, kind: "reorder" };
      selectOnly(linkId);
    },
    [selectOnly]
  );

  const startLabelDrag = useCallback(
    (e: React.MouseEvent, linkId: string) => {
      e.stopPropagation();
      e.preventDefault();
      endpointDragRef.current = { linkId, kind: "label" };
      selectOnly(linkId);
    },
    [selectOnly]
  );

  // Añade un punto de quiebre donde se hace doble clic en la línea (enrutado
  // escalonado), insertándolo en el segmento más cercano.
  const addWaypoint = useCallback(
    (e: React.MouseEvent, linkId: string) => {
      e.stopPropagation();
      const link = linksRef.current.get(linkId);
      if (!link || !svgRef.current) return;
      // En «Plano» lo escalonado es el default (spec 026); un mensaje de
      // secuencia sigue siendo recto aunque la skin lo sea.
      const secuencia = [link.sourceId, link.targetId].some((id) => {
        const n = nodesRef.current.get(id);
        return !!n && isLifelineContainer(n.tipo_elemento);
      });
      if (routingOf(link, notationId, skinDeMeta, { secuencia }) !== "orthogonal") return;
      const ep = linkEndpoints(link, nodesRef.current);
      if (!ep) return;
      const p = toSvgPoint(e.clientX, e.clientY);
      const ways = link.midpoints && link.midpoints.length
        ? link.midpoints
        : link.midpoint
        ? [link.midpoint]
        : [];
      const seq = [ep.start, ...ways, ep.end];
      // Distancia punto→segmento para elegir dónde insertar.
      const distToSeg = (a: { x: number; y: number }, b: { x: number; y: number }) => {
        const vx = b.x - a.x, vy = b.y - a.y;
        const len2 = vx * vx + vy * vy || 1;
        let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
        t = Math.max(0, Math.min(1, t));
        const dx = a.x + t * vx - p.x, dy = a.y + t * vy - p.y;
        return dx * dx + dy * dy;
      };
      let best = 0, bestD = Infinity;
      for (let i = 0; i < seq.length - 1; i++) {
        const d = distToSeg(seq[i], seq[i + 1]);
        if (d < bestD) { bestD = d; best = i; }
      }
      const next = [...ways];
      next.splice(best, 0, { x: p.x, y: p.y }); // insertar en el segmento `best`
      updateLinks((prev) => {
        const l = new Map(prev);
        const cur = l.get(linkId);
        if (cur) l.set(linkId, { ...cur, midpoint: undefined, midpoints: next, geometriaAuto: undefined });
        return l;
      });
    },
    [updateLinks, notationId, skinDeMeta]
  );

  // Quita un punto de quiebre por índice (doble clic en su manija).
  const removeWaypoint = useCallback(
    (linkId: string, index: number) => {
      updateLinks((prev) => {
        const l = new Map(prev);
        const cur = l.get(linkId);
        if (!cur) return prev;
        const ways = cur.midpoints && cur.midpoints.length
          ? cur.midpoints
          : cur.midpoint
          ? [cur.midpoint]
          : [];
        const next = ways.filter((_, i) => i !== index);
        l.set(linkId, {
          ...cur,
          midpoint: undefined,
          midpoints: next.length ? next : undefined,
          geometriaAuto: undefined,
        });
        return l;
      });
    },
    [updateLinks]
  );

  // Vuelve a la comba por defecto (doble clic en la manija del arco): sin
  // vértice guardado, `linkGeometry` recalcula el arco estándar.
  const resetCurve = useCallback(
    (linkId: string) => {
      updateLinks((prev) => {
        const l = new Map(prev);
        const cur = l.get(linkId);
        if (!cur) return prev;
        l.set(linkId, { ...cur, midpoint: undefined, midpoints: undefined, geometriaAuto: undefined });
        return l;
      });
    },
    [updateLinks]
  );

  // --- Conexión por arrastre (puerto → nodo destino) ---
  const startConnect = useCallback(
    (e: React.MouseEvent, nodeId: string) => {
      e.stopPropagation();
      e.preventDefault();
      const node = nodesRef.current.get(nodeId);
      if (!node || !svgRef.current) return;
      let p = toSvgPoint(e.clientX, e.clientY);
      const port = e.currentTarget.querySelector("circle");
      if (port instanceof SVGCircleElement) {
        const point = svgRef.current.createSVGPoint(); point.x = port.cx.baseVal.value; point.y = port.cy.baseVal.value;
        const screen = point.matrixTransform(port.getScreenCTM()!); p = toSvgPoint(screen.x, screen.y);
      }
      const { w, h } = nodeBox(node, notationId);
      const anchor = { x: Math.min(1, Math.max(0, (p.x - node.x) / w)), y: Math.min(1, Math.max(0, (p.y - node.y) / h)) };
      connectFromRef.current = nodeId; connectAnchorRef.current = anchor; setConnectAnchor(anchor);
      connectDraftIdRef.current = `link-${crypto.randomUUID()}`;
      clearSelection();
      setConnectFrom(nodeId);
      setConnectCursor({ x: p.x, y: p.y });
    },
    [clearSelection, notationId]
  );

  const finishConnect = useCallback(
    (targetId: string) => {
      const from = connectFromRef.current;
      const sourceAnchor = connectAnchorRef.current ?? undefined;
      const draftId = connectDraftIdRef.current; connectDraftIdRef.current = null;
      // Consumir la sesión inmediatamente: dos mouseup antes del siguiente
      // render no pueden crear dos aristas por una sola acción.
      connectFromRef.current = null; connectAnchorRef.current = null; setConnectAnchor(null);
      setConnectFrom(null);
      setConnectCursor(null);
      if (!from) return;
      const id = draftId ?? `link-${from}-${targetId}-${crypto.randomUUID()}`;
      // Una auto-llamada (mismo participante) es válida en secuencia: es cuando
      // un objeto se llama a sí mismo. En el resto de las notaciones sigue sin
      // tener sentido, así que ahí se descarta como antes.
      const auto = from === targetId;
      const esMensaje = esLineaDeVida(from) && esLineaDeVida(targetId);
      if (auto && !esMensaje) return;
      updateLinks((prev) => {
        const n = new Map(prev);
        // El ORDEN se asigna acá: sin esto el enlace nacía sin lugar en el
        // tiempo y todo el modelo temporal quedaba inerte —la geometría lo
        // respeta, pero nadie se lo daba.
        const orden = ordenParaNuevo(
          { sourceId: from, targetId },
          [...prev.values()],
          esLineaDeVida
        );
        n.set(id, {
          id,
          sourceId: from,
          sourceAnchor,
          targetId,
          descripcion: "interactúa",
          routing: newLinkRouting,
          ...(orden !== undefined ? { orden } : {}),
        });
        return n;
      });
    },
    [updateLinks, newLinkRouting, esLineaDeVida]
  );

  // Event Storming: crea el siguiente elemento sugerido, conectado al actual.
  const createNextElement = useCallback(
    (fromNode: DesignerNode, sug: { tipo: string; nombre: string; relacion: string }) => {
      const id = crypto.randomUUID();
      const newNode: DesignerNode = {
        id,
        nombre: sug.nombre || sug.tipo,
        tipo_elemento: sug.tipo as DesignerNode["tipo_elemento"],
        agregado: fromNode.agregado,
        estado_comparativo: "nuevo",
        descripcion: "",
        x: (fromNode.x ?? 60) + sizeOfType(fromNode.tipo_elemento, notationId).w + 60,
        y: fromNode.y ?? 60,
      };
      updateNodes((prev) => new Map(prev).set(id, newNode));
      const lid = `link-${fromNode.id}-${id}-${crypto.randomUUID()}`;
      updateLinks((prev) =>
        new Map(prev).set(lid, {
          id: lid,
          sourceId: fromNode.id,
          targetId: id,
          descripcion: sug.relacion || "produce",
          routing: newLinkRouting,
        })
      );
      selectOnly(id);
    },
    [updateNodes, updateLinks, selectOnly, notationId, newLinkRouting]
  );

  const handleClear = () => {
    const seedName = seedContainerType ? `${seedContainerType} Principal` : "";
    const n = new Map<string, DesignerNode>(
      seedContainerType
        ? [
            [
              `agg-${seedName}`,
              {
                id: `agg-${seedName}`,
                nombre: seedName,
                tipo_elemento: seedContainerType,
                agregado: seedName,
                descripcion: "",
                estado_comparativo: "nuevo" as const,
                x: 60,
                y: 60,
                width: AGGREGATE_DEFAULT_WIDTH,
                height: AGGREGATE_DEFAULT_HEIGHT,
              },
            ],
          ]
        : []
    );
    setNodes(n);
    setLinks(new Map());
    nodesRef.current = n;
    linksRef.current = new Map();
    pushSnapshot(n, new Map());
    clearSelection();
    toast({ title: "Lienzo reiniciado" });
  };

  // --- Organizar: reordena el lienzo con el MISMO layout que genera el MCP ---
  // Sólo mueve cajas: aplica las posiciones que devuelve `arrangeGraphData` sobre
  // los elementos que ya existen, así el lienzo conserva ids, selección e
  // historial (un Ctrl+Z deshace la reorganización).
  const [arrangement, setArrangement] = useState<{ density: LayoutDensity; strategy: LayoutStrategy }>(
    () => ({ density: DEFAULT_DENSITY, strategy: defaultStrategyFor(notationId) })
  );
  const [arrangeBusy, setArrangeBusy] = useState(false);

  const applyArrangement = useCallback(
    (opts: { density?: LayoutDensity; strategy?: LayoutStrategy; laneOrder?: string[] }) => {
      const next = {
        density: opts.density ?? arrangement.density,
        strategy: opts.strategy ?? arrangement.strategy,
      };
      if (!meta) return;
      const content = buildContent(nodesRef.current, linksRef.current, meta, notationId, notacionesExtra);
      // SECUENCIA: el layout general no la entiende —no hay flujo de izquierda a
      // derecha, hay participantes y tiempo—, así que usa su preset (T24). Es la
      // MISMA función que decide la altura de cada mensaje, así que el botón y
      // el lienzo no pueden discrepar.
      const lineas = [...nodesRef.current.values()].filter((n) =>
        isLifelineContainer(n.tipo_elemento)
      );
      if (lineas.length >= 2) {
        const cuantos = [...linksRef.current.values()].filter(
          (l) => l.orden !== undefined
        ).length;
        const puestos = new Map(
          ordenarParticipantes(
            lineas.map((n) => n.id),
            cuantos
          ).map((p) => [p.id, p])
        );
        updateNodes((prev) => {
          const out = new Map(prev);
          for (const [id, n] of prev) {
            const p = puestos.get(id);
            if (p) out.set(id, { ...n, x: p.x, y: p.y, height: p.height });
          }
          return out;
        });
        setArrangement(next);
        return;
      }
      const posiciones = arrangeGraphData(content, notationId, { ...next, laneOrder: opts.laneOrder });
      // Ninguna opción de Organizar deja el lienzo peor de lo que estaba (#837):
      // rehacer un diagrama real «en flujo» lo llevó de 13 cruces a 45 sin avisar.
      if (posiciones.comparacion.empeora) {
        toast({
          title: "No lo apliqué: quedaría peor",
          description: `${posiciones.comparacion.resumen}. Probá «Sugerir con IA»: el agente prueba y sólo aplica lo que mejora.`,
        });
        return;
      }
      const nodosNuevos = new Map(nodesRef.current);
      for (const [id, n] of nodesRef.current) {
        const box = isContainerType(n.tipo_elemento)
          ? posiciones.containers[n.nombre]
          : posiciones.nodes[n.id];
        if (box) nodosNuevos.set(id, { ...n, x: box.x, y: box.y, width: box.width, height: box.height });
      }
      // Las líneas se reacomodan con las cajas: con el trazo viejo sobre
      // posiciones nuevas el diagrama queda igual de ilegible (feature 017).
      const enlacesNuevos = aplicarRecorridos(linksRef.current, posiciones.edges);
      setNodes(nodosNuevos);
      nodesRef.current = nodosNuevos;
      setLinks(enlacesNuevos);
      linksRef.current = enlacesNuevos;
      pushSnapshot(nodosNuevos, enlacesNuevos); // un solo paso de Deshacer
      setArrangement(next);
    },
    [arrangement, meta, notationId, notacionesExtra, pushSnapshot, toast, updateNodes]
  );

  // La sugerida se pide al abrir el menú: el asesor lee el diagrama de ESE momento.
  const recommendStrategy = useCallback(() => {
    if (!meta) return undefined;
    return recommendArrangement(
      buildContent(nodesRef.current, linksRef.current, meta, notationId, notacionesExtra),
      notationId,
      arrangement.density
    );
  }, [arrangement.density, meta, notationId, notacionesExtra]);

  const suggestArrangementWithAi = useCallback(async () => {
    if (!meta) return;
    const content = buildContent(nodesRef.current, linksRef.current, meta, notationId, notacionesExtra);
    const bandas = laneNames(content);
    setArrangeBusy(true);
    try {
      // #837: antes la IA devolvía un orden de grupos y el lienzo se rehacía
      // entero sin medir; un diagrama real pasó de 13 cruces a 45. Ahora la IA
      // PROPONE (orden de grupos y movimientos de cajas) y el agente de
      // disposición —el mismo del chat del Constructor— prueba, mide y sólo
      // aplica lo que mejora. Si la IA falla, el agente trabaja sin sus ideas.
      const [orden, revisada] = await Promise.allSettled([
        bandas.length >= 2
          ? runAi(orderLanesTask, { bandas, resumen: laneSummary(content), notation: notationId })
          : Promise.resolve(undefined),
        runAi(reviewLayoutTask, entradaDeRevision(content, notationId as NotationId)),
      ]);
      const laneOrder = orden.status === "fulfilled" && orden.value?.length ? orden.value : undefined;
      const proposals = revisada.status === "fulfilled" && revisada.value?.length ? revisada.value : undefined;
      const edicion = { kind: "arrange" as const, depth: "design" as const, round: 1, laneOrder, proposals };
      const puente = hostBridge();
      if (capacidadesHost().mcpPlayground && puente?.mcpPlaygroundCall) {
        // Por la misma puerta que el chat: el lienzo muestra cada decisión con
        // el cursor del agente encima, y el resultado entra al historial.
        const r = await puente.mcpPlaygroundCall("arrange_view", {
          depth: edicion.depth,
          round: edicion.round,
          ...(laneOrder ? { laneOrder } : {}),
          ...(proposals ? { proposals } : {}),
        });
        const ok = Boolean(r?.ok) && !r?.isError;
        toast({
          title: ok ? "El agente organizó el lienzo" : "No se pudo organizar",
          description: primeraLinea((r?.blocks ?? []).join("\n")),
        });
        return;
      }
      // Sin el puente del escritorio (edición web): el mismo agente, de una vez.
      const r = applyViewEdit(content, edicion, notationId);
      if (!r.ok) {
        toast({ title: "No se pudo organizar", description: r.error });
        return;
      }
      if (r.graph !== content) {
        const { nodes: n, links: l } = graphDataToCanvas(r.graph);
        setNodes(n);
        nodesRef.current = n;
        setLinks(l);
        linksRef.current = l;
        pushSnapshot(n, l); // un solo paso de Deshacer
      }
      toast({ title: r.graph !== content ? "El agente organizó el lienzo" : "Sin cambios", description: primeraLinea(r.message) });
    } finally {
      setArrangeBusy(false);
    }
  }, [meta, notationId, notacionesExtra, pushSnapshot, runAi, toast]);

  // Exporta el lienzo actual como SVG vectorial recortado al contenido, para
  // llevar el diagrama a una presentación o documento.
  const handleExportSvg = useCallback(() => {
    if (!svgRef.current) return;
    const bounds = boundsDeLamina();
    const base = (meta?.nombre_proyecto || "diagrama").replace(/[^\w.-]+/g, "_");
    // En editorial el fondo es el papel de la skin (spec 022/024) y en plano la
    // lámina oscura (spec 026); en canónica sigue blanco, como siempre.
    const fondo =
      skinActiva === "editorial"
        ? colorDeToken(svgRef.current, "--ed-paper")
        : skinActiva === "plano"
          ? colorDeToken(svgRef.current, "--pl-bg")
          : undefined;
    exportCanvasSvg(svgRef.current, bounds, `${base}.svg`, fondo);
    toast({ title: "Diagrama exportado", description: "Se descargó un SVG del lienzo." });
  }, [meta, toast, boundsDeLamina, skinActiva]);

  // Integra lo que el humano aceptó de las propuestas de la IA (spec 027 · US8).
  // Lo que ya estaba no se mueve: sólo se le suma la procedencia. Lo nuevo entra
  // en una columna a la derecha del contenido, y todo queda en UN paso del
  // historial, así ⌘Z lo deshace entero.
  const integrarPropuestas = useCallback(
    (model: DiagramModel, resumen: { aplicadas: number; omitidas: string[] }) => {
      const r = fusionarEnLienzo({ nodes: nodesRef.current, links: linksRef.current }, graphDataToCanvas(toGraphData(model)));
      setNodes(r.nodes);
      setLinks(r.links);
      pushSnapshot(r.nodes, r.links);
      const omitidas = [...resumen.omitidas, ...(r.omitidas.length ? [`${r.omitidas.length} flecha(s) repetida(s)`] : [])];
      toast({
        title: `${resumen.aplicadas} hecho(s) integrados`,
        description: omitidas.length ? `Omitidos: ${omitidas.join(" · ")}` : "Quedaron con su procedencia en la ficha.",
      });
    },
    [pushSnapshot, toast]
  );

  // Exporta el CONOCIMIENTO del proyecto (spec 027 · US7): reglamento + lo
  // dibujado en todas las vistas (la abierta, como está en el lienzo) y, si se
  // pide, lo deducido aparte. Sin camino de vuelta: es para otras herramientas.
  const handleExportKnowledge = useCallback(
    (formato: FormatoConocimiento, deducidos: boolean) => {
      if (!meta) return;
      const lienzo: DesignView = {
        id: activeViewId,
        name: "Lienzo",
        kind: "graph",
        notation: notationId,
        graph: buildContent(nodesRef.current, linksRef.current, meta, notationId, notacionesExtra),
        createdAt: "",
      };
      const k = construirConocimiento(
        { proyecto: PROYECTO_SUELTO, vistas: [...views.filter((v) => v.id !== activeViewId), lienzo], vinculos },
        { tipo: "proyecto" }
      );
      const archivo = exportarConocimiento(k, formato, { deducidos, base: meta?.nombre_proyecto });
      downloadText(archivo.contenido, archivo.nombre, archivo.mime);
      toast({ title: "Conocimiento exportado", description: `${archivo.nombre}${deducidos ? " · con lo deducido aparte" : ""}` });
    },
    [activeViewId, notationId, notacionesExtra, meta, views, vinculos, toast]
  );

  // Exporta una página HTML autocontenida (spec 024): título, descripción y el
  // diagrama con su contrato accesible, en el preset del destino. Si la
  // autocomprobación encuentra algo, se avisa: el archivo sale, nunca en silencio.
  const handleExportHtml = useCallback(
    (preset: PresetId) => {
      if (!svgRef.current) return;
      const bounds = boundsDeLamina();
      if (!bounds) {
        toast({ variant: "destructive", title: "Nada que exportar", description: "El lienzo está vacío." });
        return;
      }
      const titulo = meta?.nombre_proyecto || "Diagrama";
      // El tema se lee del documento EN EL MOMENTO de exportar: es lo que el
      // usuario ve, aunque lo haya cambiado sin remontar el diseñador.
      const tema = document.documentElement.classList.contains("dark") ? "dark" : "light";
      const { fallas, bytes } = exportCanvasHtml(svgRef.current, bounds, {
        filename: `${slugDeProyecto(titulo)}.html`,
        titulo,
        descripcion: meta?.bigPictureDescripcion,
        notacion: activeNotation.label,
        skin: skinActiva,
        tema,
        preset,
        elementos: Array.from(nodesRef.current.values()).filter((n) => !isContainerType(n.tipo_elemento)).length,
        relaciones: linksRef.current.size,
      });
      const mb = bytes / (1024 * 1024);
      toast({
        variant: fallas.length ? "destructive" : undefined,
        title: fallas.length ? "HTML exportado con observaciones" : `HTML exportado · ${PRESETS[preset].label}`,
        description: fallas.length
          ? fallas.join(" · ")
          : bytes > AVISO_TAMANO_BYTES
            ? `Pesa ${mb.toFixed(1)} MB: los estilos en línea abultan. Se abre igual, sin la app ni red.`
            : "Se abre con doble clic, sin la app ni conexión.",
      });
    },
    [activeNotation.label, meta, boundsDeLamina, skinActiva, toast]
  );

  // Exporta un PNG rasterizando la página en el proceso main (capturePage): así
  // sí sale el foreignObject de los nodos. Encuadra todo y oculta overlays antes.
  /**
   * PNG del lienzo encuadrado a todo el contenido, como data URL. Lo usan el
   * export y `get_view_image` del MCP (#670). Lanza con un motivo legible.
   */
  const capturarLienzo = useCallback(async (): Promise<string> => {
    const api = hostBridge();
    const wrapper = canvasWrapperRef.current;
    if (!api?.captureCanvas || !wrapper) throw new Error("Sólo en la app de escritorio.");
    const bounds = boundsDeLamina();
    if (!bounds) throw new Error("El lienzo está vacío.");
    // Vista actual: se restaura al terminar. Capturar no debería dejar al
    // usuario en otro zoom/scroll del que tenía.
    const vista = { zoom, left: wrapper.scrollLeft, top: wrapper.scrollTop };
    setCapturing(true);
    fitToContent();
    // El menú es un portal fuera del lienzo: si se captura antes de que se
    // desmonte, sale dibujado sobre el diagrama.
    await waitForFloatingLayersGone();
    // Deja que el zoom/scroll se asienten y los overlays desaparezcan (2 frames).
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    try {
      const rect = wrapper.getBoundingClientRect();
      const region = captureRegion(
        bounds,
        zoomRef.current,
        { left: wrapper.scrollLeft, top: wrapper.scrollTop },
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      );
      return await api.captureCanvas(region);
    } finally {
      setCapturing(false);
      setZoom(vista.zoom);
      requestAnimationFrame(() => {
        wrapper.scrollLeft = vista.left;
        wrapper.scrollTop = vista.top;
        syncViewport();
      });
    }
  }, [fitToContent, boundsDeLamina, zoom, syncViewport]);

  const handleExportPng = useCallback(async () => {
    try {
      const dataUrl = await capturarLienzo();
      const base = (meta?.nombre_proyecto || "diagrama").replace(/[^\w.-]+/g, "_");
      downloadDataUrl(dataUrl, `${base}.png`);
      toast({ title: "Diagrama exportado", description: "Se descargó un PNG del lienzo." });
    } catch (e: any) {
      toast({ variant: "destructive", title: "No se pudo exportar el PNG", description: e?.message });
    }
  }, [capturarLienzo, meta, toast]);

  // `get_view_image` del MCP (#670): el main pide, este lienzo encuadra, captura
  // y contesta. Se lee por ref para no re-suscribirse en cada cambio de zoom.
  const capturarRef = useRef(capturarLienzo);
  capturarRef.current = capturarLienzo;
  const nombreVistaRef = useRef("");
  nombreVistaRef.current = views.find((v) => v.id === activeViewId)?.name ?? "Modelo";
  useEffect(() => {
    const api = hostBridge();
    if (!api?.onMcpAppCapture) return;
    return api.onMcpAppCapture(async ({ id }) => {
      // #756: una imagen del lienzo también es sacar el contenido de una copia prestada.
      if (!exportAllowed()) return api.mcpAppCaptureReply(id, { ok: false, error: SEALED_PROJECT_ERROR });
      try {
        const dataUrl = await capturarRef.current();
        api.mcpAppCaptureReply(id, { ok: true, view: nombreVistaRef.current, dataUrl });
      } catch (e: any) {
        api.mcpAppCaptureReply(id, { ok: false, error: `No se pudo capturar la vista: ${e?.message ?? e}` });
      }
    });
  }, []);

  /**
   * Manejador de CADA acción del catálogo (`src/lib/designer-actions.ts`). El tipo
   * `Record<DesignerActionId, …>` es el mecanismo: agregar un id al catálogo sin
   * implementarlo acá no compila, así que el menú no puede tener entradas muertas.
   *
   * Lo consumen las dos entradas externas —el menú nativo y la paleta (⌘K)—; la barra
   * del lienzo llama a los mismos callbacks directamente.
   *
   * Va aquí, tras `handleClear`/`handleExportSvg`, para no caer en su TDZ.
   */
  const acciones: Record<DesignerActionId, () => void> = useMemo(
    () => ({
      undo: doUndo,
      redo: doRedo,
      delete: deleteSelected,
      cancel: cancelOrDeselect,
      copy: doCopy,
      cut: doCut,
      paste: doPaste,
      duplicate: doDuplicate,
      "select-all": selectAll,
      fit: fitToContent,
      arrange: () => applyArrangement({}),
      "arrange-ai": () => {
        void suggestArrangementWithAi();
      },
      "routing-selection-straight": () => applyLinkStyle("selection", { routing: "straight" }),
      "routing-selection-curved": () => applyLinkStyle("selection", { routing: "curved" }),
      "routing-selection-orthogonal": () => applyLinkStyle("selection", { routing: "orthogonal" }),
      "routing-view-straight": () => applyLinkStyle("view", { routing: "straight" }),
      "routing-view-curved": () => applyLinkStyle("view", { routing: "curved" }),
      "routing-view-orthogonal": () => applyLinkStyle("view", { routing: "orthogonal" }),
      "dash-selection-on": () => applyLinkStyle("selection", { dashed: true }),
      "dash-selection-off": () => applyLinkStyle("selection", { dashed: false }),
      context: () => setReferenceOpen(true),
      metadata: () => setMetaOpen(true),
      help: () => setHelpOpen(true),
      export: handleExportSvg,
      "export-png": handleExportPng,
      "export-knowledge-jsonld": () => handleExportKnowledge("jsonld", true),
      "export-knowledge-turtle": () => handleExportKnowledge("turtle", true),
      // No borra directo: abre la confirmación, igual que desde la barra.
      clear: () => setClearConfirmOpen(true),
    }),
    [
      doUndo,
      doRedo,
      deleteSelected,
      cancelOrDeselect,
      doCopy,
      doCut,
      doPaste,
      doDuplicate,
      selectAll,
      fitToContent,
      applyArrangement,
      suggestArrangementWithAi,
      applyLinkStyle,
      handleExportSvg,
      handleExportPng,
      handleExportKnowledge,
    ]
  );
  accionesRef.current = acciones;

  // Paleta de comandos (⌘K): despacha un CustomEvent para no acoplarse al estado
  // interno del diseñador.
  useEffect(() => {
    const onAction = (e: Event) =>
      acciones[(e as CustomEvent<string>).detail as DesignerActionId]?.();
    window.addEventListener("designer-action", onAction);
    return () => window.removeEventListener("designer-action", onAction);
  }, [acciones]);

  const isolated = useMemo(() => findIsolatedNodes(nodes, links), [nodes, links]);

  // Contenedores de CUALQUIER notación (DDD: Subdominio/Contexto/Agregado; BPMN: Pool/Carril;
  // C4: Límites; UML: Paquete). Se dibujan de mayor a menor área para que los anidados
  // queden encima del que los contiene (visión de jerarquía independiente de la notación).
  // Filtros del menú «Filtros»: son de la VISTA y son SÓLO VISUALES. Se aplican
  // acá, al dibujar — el estado (`nodes`/`links`) y lo que se guarda quedan
  // completos, así que ocultar nunca borra. Antes esto no estaba cableado a nada
  // y destildar casillas no hacía absolutamente nada en el lienzo.
  const visto = useMemo(
    () =>
      applyGraphFilters(
        Array.from(nodosEnPantalla.values()),
        Array.from(enlacesEnPantalla.values()),
        filters,
        isContainerType
      ),
    [nodosEnPantalla, enlacesEnPantalla, filters]
  );
  const visibleIds = useMemo(() => new Set(visto.nodes.map((n) => n.id)), [visto.nodes]);
  // Lo visible, en un ref: las acciones (seleccionar todo) corren fuera del render.
  const vistoRef = useRef(visto);
  vistoRef.current = visto;
  const ocultos = visto.hidden;

  const containerNodes = visto.nodes
    .filter((n) => isContainerType(n.tipo_elemento))
    .sort(
      (a, b) =>
        (b.width || AGGREGATE_DEFAULT_WIDTH) * (b.height || AGGREGATE_DEFAULT_HEIGHT) -
        (a.width || AGGREGATE_DEFAULT_WIDTH) * (a.height || AGGREGATE_DEFAULT_HEIGHT)
    );
  const plainNodes = visto.nodes.filter((n) => !isContainerType(n.tipo_elemento));

  // Resumen textual del diseño (para la sugerencia del Big Picture con IA local).
  const designSummary = useMemo(() => {
    const all = Array.from(nodes.values());
    const conts = all.filter((n) => isContainerType(n.tipo_elemento));
    const items = all.filter((n) => !isContainerType(n.tipo_elemento));
    const lines = conts.map((c) => {
      const hijos = items
        .filter((n) => n.agregado === c.nombre)
        .map((n) => `${n.nombre} (${n.tipo_elemento})`);
      return `${c.tipo_elemento} "${c.nombre}": ${hijos.join(", ") || "sin elementos"}`;
    });
    const bp = items.filter((n) => !n.agregado).map((n) => `${n.nombre} (${n.tipo_elemento})`);
    if (bp.length) lines.push(`Big Picture: ${bp.join(", ")}`);
    return lines.join("\n") || "Diseño vacío";
  }, [nodes]);

  // `revision` fuerza el re-render en cada cambio de historial, así que estos
  // valores leídos del ref siempre están frescos al pintar los botones.
  const canUndo = historyRef.current.index > 0;
  const canRedo = historyRef.current.index < historyRef.current.snapshots.length - 1;
  const modKey = modifierLabel();

  /** Entradas del menú contextual según sobre QUÉ se hizo clic derecho. */
  const buildContextMenuItems = (): CanvasMenuItem[] => {
    const cm = contextMenu;
    if (!cm) return [];
    const n = cm.target.kind === "node" ? nodes.get(cm.target.id) : undefined;
    const l = cm.target.kind === "link" ? links.get(cm.target.id) : undefined;
    const cuenta = selectedIds.size;
    const varios = cuenta > 1;
    const sufijo = varios ? ` ${cuenta} elementos` : "";
    const pegar: CanvasMenuItem = {
      id: "paste",
      label: "Pegar aquí",
      shortcut: `${modKey}+V`,
      icon: ClipboardPaste,
      disabled: !clipboard,
      onSelect: () => doPaste(cm.at),
    };

    if (cm.target.kind === "canvas") {
      return [
        pegar,
        { id: "select-all", label: "Seleccionar todo", shortcut: `${modKey}+A`, icon: BoxSelect, onSelect: selectAll },
        { id: "fit", label: "Ajustar a contenido", icon: Maximize, onSelect: () => fitToContent(), separatorBefore: true },
      ];
    }

    const items: CanvasMenuItem[] = [];
    // Auto-llamada (T23): el gesto de arrastrar sobre uno mismo existe, pero no
    // hay nada en la interfaz que sugiera que se puede — nadie lo descubre solo.
    // Un ítem de menú no depende de adivinar.
    if (!varios && n && isLifelineContainer(n.tipo_elemento)) {
      items.push({
        id: "self-call",
        label: "Añadir auto-llamada",
        icon: RotateCcw,
        onSelect: () => addSelfCall(n.id),
      });
    }
    // Caja de tabla (MER físico): sumar columnas es EL gesto de modelar datos, y
    // abrir la ficha para cada una corta el ritmo. La ficha sigue estando para
    // renombrar, tipar y marcar claves.
    if (!varios && n && isTableType(n.tipo_elemento)) {
      items.push(
        {
          id: "add-column",
          label: "Añadir columna",
          icon: Plus,
          onSelect: () => addColumn(n.id),
        },
        {
          id: "add-column-pk",
          label: "Añadir columna clave (PK)",
          icon: KeyRound,
          onSelect: () => addColumn(n.id, { nombre: "id", tipo: "integer", pk: true }),
        },
        {
          id: "add-column-fk",
          label: "Añadir clave foránea (FK)",
          icon: Link,
          onSelect: () =>
            addColumn(n.id, { nombre: "ref_id", tipo: "integer", fk: true, indice: true }),
        }
      );
    }
    if (!varios && (n || l)) {
      items.push({
        id: "edit",
        label: "Editar…",
        shortcut: "Enter",
        icon: Edit,
        onSelect: () => {
          if (n) {
            setEditingLink(null);
            setEditingNode(n);
          } else if (l) {
            setEditingNode(null);
            setEditingLink(l);
          }
        },
      });
    }
    // Subproceso (vista embebida): ver el que hay, o crear uno. Se muestran
    // SIEMPRE —deshabilitado dice más que ausente: enseña que la opción existe—
    // y sólo con un nodo seleccionado (dos nodos no comparten una sola vista).
    if (!varios && n) {
      const tiene = subViewExists(n.viewRef);
      items.push(
        {
          id: "open-subview",
          label: "Abrir subproceso",
          icon: ExternalLink,
          disabled: !tiene,
          separatorBefore: true,
          onSelect: () => {
            if (n.viewRef) openSubView(n.viewRef);
          },
        },
        {
          id: "create-subview",
          label: "Crear subproceso…",
          icon: Workflow,
          // Ya tiene vista enlazada: crear otra dejaría la primera huérfana.
          disabled: tiene,
          onSelect: () => createSubViewFor(n.id),
        }
      );
    }
    // Copiar/duplicar aplica a ELEMENTOS: un enlace suelto no se puede pegar
    // (sus dos puntas quedarían fuera del portapapeles).
    const hayNodos = Array.from(selectedIds).some((id) => nodes.has(id));
    if (hayNodos) {
      items.push(
        { id: "copy", label: `Copiar${sufijo}`, shortcut: `${modKey}+C`, icon: Copy, separatorBefore: true, onSelect: doCopy },
        { id: "cut", label: `Cortar${sufijo}`, shortcut: `${modKey}+X`, icon: Scissors, onSelect: doCut },
        { id: "duplicate", label: `Duplicar${sufijo}`, shortcut: `${modKey}+D`, icon: CopyPlus, onSelect: doDuplicate },
      );
    }
    items.push({ ...pegar, separatorBefore: true });
    items.push({
      id: "delete",
      label: varios ? `Eliminar ${cuenta} seleccionados` : "Eliminar",
      shortcut: "Supr",
      icon: Trash2,
      danger: true,
      separatorBefore: true,
      onSelect: deleteSelected,
    });
    return items;
  };

  if (!meta || (!isViewMode && !currentFileId)) {
    return (
      <div className="flex h-full items-center justify-center bg-muted/30 text-center p-8">
        <div className="max-w-md">
          <h2 className="text-xl font-semibold text-foreground">Sin proyecto activo</h2>
          <p className="mt-2 text-muted-foreground">
            Crea un nuevo proyecto desde la barra superior y elige su notación
            (DDD, BPMN, C4, UML, MER o General) para empezar a diseñar.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col font-sans bg-muted/30">
      <header className="shrink-0 bg-card border-b shadow-xs p-2 flex items-center justify-between z-10">
        <div className="flex items-center gap-2">
          {/* Deshacer / Rehacer (visibles) */}
          <div className="flex items-center gap-1">
            <IconAction
              variant="outline"
              onClick={doUndo}
              disabled={!canUndo}
              label={`Deshacer (${modKey}+Z)`}
              icon={<Undo2 className="h-4 w-4" />}
            />
            <IconAction
              variant="outline"
              onClick={doRedo}
              disabled={!canRedo}
              label={`Rehacer (${modKey}+Shift+Z)`}
              icon={<Redo2 className="h-4 w-4" />}
            />
          </div>

          <div className="w-px h-6 bg-border mx-1" />

          {/* Reorganiza el lienzo con el mismo layout que genera el MCP. */}
          <ArrangeMenu
            density={arrangement.density}
            strategy={arrangement.strategy}
            busy={arrangeBusy}
            onArrange={applyArrangement}
            onSuggestWithAi={suggestArrangementWithAi}
            recommend={recommendStrategy}
          />

          {/* Skin del proyecto (spec 022 · 026): canónica para trabajar,
              editorial o plano para presentar. Con tres opciones el conmutador
              pasó a menú: alternar entre tres a ciegas obliga a adivinar. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconAction
                variant={skinActiva === "canon" ? "outline" : "secondary"}
                label={
                  skinActiva === "editorial"
                    ? `Skin editorial activa${perfilDeMarca ? ` · Marca: ${perfilDeMarca.nombre}` : " · tokens de la skin"}`
                    : `Skin ${SKIN_LIST.find((x) => x.id === skinActiva)?.label.toLowerCase() ?? skinActiva}: cambiar el estilo del lienzo`
                }
                icon={<Newspaper className="h-4 w-4" />}
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuLabel>Skin del lienzo</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={skinActiva} onValueChange={(v) => setViewSkin(leerSkin(v))}>
                {SKIN_LIST.map((x) => (
                  <DropdownMenuRadioItem key={x.id} value={x.id} className="flex-col items-start gap-0.5">
                    <span className="font-medium">{x.label}</span>
                    <span className="text-xs text-muted-foreground">{x.description}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="w-px h-6 bg-border mx-1" />

          <IconAction
            variant="outline"
            onClick={deleteSelected}
            disabled={selectedIds.size === 0}
            label={
              selectedIds.size > 1
                ? accion("eliminar", `${selectedIds.size} seleccionados (Supr)`)
                : accion("eliminar", "lo seleccionado (Supr)")
            }
            icon={<Trash className="h-4 w-4" />}
          />
          {selectedIds.size > 1 && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {selectedIds.size} seleccionados
            </span>
          )}

          <div className="w-px h-6 bg-border mx-1" />

          {/* Un solo menú para lo que no se usa a cada rato (issue #168). La barra
              tenía siete controles en fila y ya no daba más ancho: cada acción nueva
              empujaba a la siguiente fuera de la vista. Quedan afuera deshacer/rehacer,
              Organizar y borrar la selección —eso sí se usa todo el tiempo—; el resto
              entra acá, a un gesto de distancia y con su atajo intacto. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" title="Relaciones, contexto, metadatos, exportar y más">
                <SlidersHorizontal className="mr-2 h-4 w-4" /> Opciones
                <ChevronDown className="ml-1 h-4 w-4 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {/* Estilo de las relaciones en LOTE (issue #128): el enrutado se
                  cambiaba de a una arista, y en un C4 de 30 relaciones eso eran 30
                  fichas. Tres ámbitos: la selección, toda la vista, y con qué nacen
                  las nuevas. Cada aplicación es UN paso de Deshacer. */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger disabled={links.size === 0}>
                  <Workflow className="mr-2 h-4 w-4" /> Relaciones
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
                  <DropdownMenuLabel>
                    {selectedLinkCount > 0
                      ? `Enrutado de la selección (${selectedLinkCount})`
                      : "Enrutado de la selección"}
                  </DropdownMenuLabel>
                  {ROUTING_ORDER.map((r) => (
                    <DropdownMenuItem
                      key={`sel-${r}`}
                      disabled={selectedLinkCount === 0}
                      onClick={() => applyLinkStyle("selection", { routing: r })}
                    >
                      {ROUTING_LABEL[r]}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{`Toda la vista (${links.size})`}</DropdownMenuLabel>
                  {ROUTING_ORDER.map((r) => (
                    <DropdownMenuItem
                      key={`all-${r}`}
                      onClick={() => applyLinkStyle("view", { routing: r })}
                    >
                      {ROUTING_LABEL[r]}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Trazo de la selección</DropdownMenuLabel>
                  <DropdownMenuItem
                    disabled={selectedLinkCount === 0}
                    onClick={() => applyLinkStyle("selection", { dashed: false })}
                  >
                    Continua
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={selectedLinkCount === 0}
                    onClick={() => applyLinkStyle("selection", { dashed: true })}
                  >
                    Discontinua
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Las relaciones nuevas nacen…</DropdownMenuLabel>
                  {ROUTING_ORDER.map((r) => (
                    <DropdownMenuItem key={`new-${r}`} onClick={() => setViewRouting(r)}>
                      {ROUTING_LABEL[r]}
                      {newLinkRouting === r && <Check className="ml-auto h-4 w-4 opacity-70" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              <DropdownMenuSub>
                {/* #756: en una copia prestada exportar lo decide el anfitrión (los helpers también frenan). */}
                <DropdownMenuSubTrigger disabled={collaboration ? !collaboration.canExport : false}>
                  <Download className="mr-2 h-4 w-4" /> Exportar
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  <DropdownMenuItem disabled={nodes.size === 0} onClick={handleExportSvg}>
                    SVG · vectorial (calidad infinita)
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={nodes.size === 0} onClick={handleExportPng}>
                    PNG · imagen (para pegar en documentos)
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {/* Página autocontenida (spec 024): un preset por destino. */}
                  {PRESET_LIST.map((p) => (
                    <DropdownMenuItem key={p.id} disabled={nodes.size === 0} onClick={() => handleExportHtml(p.id)} title={p.descripcion}>
                      HTML · {p.label.toLowerCase()} (página que se abre sola)
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DownloadViewsMenuItem />
                  {/* Spec 027 · US7: el proyecto como grafo de conocimiento estándar. */}
                  <DropdownMenuItem onClick={() => handleExportKnowledge("jsonld", false)} title="Reglamento y lo dibujado, para editores de ontologías y almacenes de grafos">
                    Conocimiento (JSON-LD)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExportKnowledge("turtle", false)}>Conocimiento (Turtle)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExportKnowledge("jsonld", true)} title="Lo deducido va en un grafo nombrado aparte">
                    Conocimiento (JSON-LD) · incluir deducidos
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExportKnowledge("turtle", true)} title="Lo deducido va en un bloque aparte, declarado">
                    Conocimiento (Turtle) · incluir deducidos
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setReferenceOpen(true)}>
                <Library className="mr-2 h-4 w-4" /> Contexto
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setProponerOpen(true)} title="La IA lee un documento fuente y propone elementos y relaciones; vos elegís qué entra">
                <Sparkles className="mr-2 h-4 w-4" /> Proponer hechos con IA…
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setMetaOpen(true)}>
                <Settings2 className="mr-2 h-4 w-4" /> Metadatos
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setHelpOpen(true)}>
                <HelpCircle className="mr-2 h-4 w-4" /> Ayuda
              </DropdownMenuItem>
              {/* El diálogo se controla por estado y vive FUERA del menú: colgarlo de
                  un trigger que se desmonta al cerrarse el menú lo deja sin abrir. */}
              <DropdownMenuItem
                disabled={nodes.size === 0}
                className="text-destructive focus:text-destructive"
                onClick={() => setClearConfirmOpen(true)}
              >
                <Trash2 className="mr-2 h-4 w-4" /> Reiniciar el lienzo…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2">
                  <AlertTriangle /> ¿Reiniciar el lienzo?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Se borrarán todos los elementos del diseño actual.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={handleClear}>Sí, reiniciar</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={!!sustitucion} onOpenChange={(o) => !o && setSustitucion(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  ¿Sustituir «{sustitucion ? nodesRef.current.get(sustitucion.targetId)?.nombre ?? "" : ""}»?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Pasa de {sustitucion ? nodesRef.current.get(sustitucion.targetId)?.tipo_elemento ?? "" : ""} a{" "}
                  {sustitucion?.dropped.tipo_elemento}: cambia la forma y el tipo, y conserva el nombre,
                  las relaciones, la spec y los metadatos. El color y el icono vuelven a los del tipo nuevo.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <Button
                  variant="outline"
                  onClick={() => {
                    const s = sustitucion;
                    setSustitucion(null);
                    if (s) soltarNuevo(s.dropped, s.p);
                  }}
                >
                  Agregar como nuevo
                </Button>
                <AlertDialogAction onClick={confirmarSustitucion}>Sustituir</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <div className="flex items-center gap-3">
          {isolated.length > 0 && (
            // Aviso PASIVO: informa, no interrumpe. Antes era un recuadro con
            // fondo y borde propios —el elemento más llamativo de una barra donde
            // todo lo demás es texto— por un detalle que ni siquiera bloquea.
            // El detalle (qué nodos) va al tooltip; acá queda el número.
            <span
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
              title={`Sin enlaces, no aparecerán en las vistas: ${isolated.join(", ")}`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-warning" />
              {isolated.length} sin enlaces
            </span>
          )}
          {/* Estado de autoguardado: los tres estados se distinguen a simple vista
              (girando / verde recién guardado / gris en reposo). */}
          <div className="flex items-center gap-1.5 text-xs min-w-[120px] justify-end">
            {saveState === "saving" ? (
              <span className="flex items-center gap-1.5 text-warning">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Guardando…
              </span>
            ) : saveState === "saved" ? (
              <span className="flex items-center gap-1.5 text-success">
                <Check className="w-3.5 h-3.5" /> Guardado
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Check className="w-3.5 h-3.5" /> Cambios guardados
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Breadcrumb de subprocesos: aparece al entrar en profundidad. Permite
          volver a cualquier vista ancestro. */}
      {drillStack.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 border-b bg-muted/40 px-3 py-1.5 text-xs">
          <button
            onClick={() => goToDrill(drillPath.length - 2)}
            title="Volver a la vista anterior"
            className="mr-1 flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Volver
          </button>
          {drillPath.map((id, i) => {
            const isLast = i === drillPath.length - 1;
            return (
              <React.Fragment key={`${id}-${i}`}>
                {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/50" />}
                {isLast ? (
                  <span className="max-w-[160px] truncate font-semibold text-foreground">
                    {viewName(id)}
                  </span>
                ) : (
                  <button
                    onClick={() => goToDrill(i)}
                    className="max-w-[160px] truncate text-muted-foreground hover:text-foreground hover:underline"
                  >
                    {viewName(id)}
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      <div className="grow flex h-0">
        <Toolbox
          notation={notationId}
          notacionesExtra={notacionesExtra}
          onNotacionesChange={onNotacionesChange}
        />

        <div className="grow h-full relative overflow-hidden">
        <div
          ref={attachCanvasWrapper}
          // `bg-canvas` (no `bg-background`): el hueco de un cuadro durante el
          // resize se ve del color del lienzo en vez de un tajo de otro tono.
          className={cn(
            "absolute inset-0 overflow-auto bg-canvas",
            // Con Espacio o arrastrando, la mano manda sobre el cursor de cada nodo.
            paneando ? "cursor-grabbing [&_*]:cursor-grabbing!" : espacioPulsado && "cursor-grab [&_*]:cursor-grab!"
          )}
          onScroll={syncViewport}
          onDragOver={handleDragOver}
          onDrop={event => { if (!readOnlyRef.current) handleDrop(event); else event.preventDefault(); }}
          onMouseDownCapture={handleCanvasMouseDownCapture}
          onDoubleClickCapture={event => { if (readOnlyRef.current) event.stopPropagation(); }}
          onMouseDown={handleCanvasMouseDown}
          onContextMenu={(e) => openContextMenu(e, { kind: "canvas" })}
          onMouseMove={handleCanvasMouseMove}
          onPointerMove={event => {
            if (!svgRef.current || !sharedProject) return;
            const point = toSvgPoint(event.clientX, event.clientY); presencePoint.current = { x: point.x, y: point.y };
            if (performance.now() - presenceSent.current >= 40) { presenceSent.current = performance.now(); sendCanvasPresence(); }
          }}
          onPointerLeave={() => { presencePoint.current = null; sendCanvasPresence(); }}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
        >
          {nodes.size === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
              <div className="rounded-lg border border-dashed bg-card/85 px-5 py-4 text-center text-sm text-muted-foreground shadow-xs backdrop-blur-sm">
                <p className="mb-2 font-medium text-foreground">Empieza a diseñar</p>
                <ul className="space-y-1 text-left">
                  <li>
                    <span className="text-foreground">Arrastra</span> un elemento desde la paleta de la izquierda.
                  </li>
                  <li>
                    <kbd className="rounded-md border bg-muted px-1 text-xs">{modKey}</kbd>
                    <kbd className="ml-0.5 rounded-md border bg-muted px-1 text-xs">K</kbd> abre la paleta de acciones.
                  </li>
                  <li>
                    <kbd className="rounded-md border bg-muted px-1 text-xs">@</kbd> en el chat inyecta una vista como contexto.
                  </li>
                </ul>
              </div>
            </div>
          )}
          <SkinContext.Provider value={skinCtx}>
          <svg
            ref={svgRef}
            width={canvasPxW}
            height={canvasPxH}
            viewBox={`0 0 ${canvasPxW / zoom} ${canvasPxH / zoom}`}
            // Un punto por debajo del fondo de la app: el lienzo es la superficie
            // de trabajo y se distingue del resto sin cambiar de familia de color.
            // Ya no necesita forzar `dark`: la app entera lo es (spec 003).
            // `data-skin` deja que el CSS redefina tokens por skin (spec 022);
            // en editorial el fondo es el papel de la skin.
            data-skin={skinActiva}
            style={estiloDeMarca}
            className={skinActiva === "editorial" ? "bg-ed-paper" : skinActiva === "plano" ? "bg-pl-bg" : "bg-canvas"}
          >
            <defs>
              {/* Cuadrícula estilo lienzo de diseño (Figma/Miro): puntos finos por
                  celda y líneas mayores tenues cada 5 celdas. Va dentro del viewBox
                  para escalar y alinear con los nodos al hacer zoom. */}
              <pattern id="grid-minor" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
                <circle cx={0.5} cy={0.5} r={0.75} className={CANVAS_CHROME.cuadriculaPunto} />
              </pattern>
              <pattern id="grid-major" width={GRID * 5} height={GRID * 5} patternUnits="userSpaceOnUse">
                <rect width={GRID * 5} height={GRID * 5} fill="url(#grid-minor)" />
                <path
                  d={`M ${GRID * 5} 0 L 0 0 0 ${GRID * 5}`}
                  fill="none"
                  className={CANVAS_CHROME.cuadriculaLinea}
                  strokeWidth={1}
                />
              </pattern>
              <marker id="arrow-end" viewBox="0 -5 10 10" refX="10" refY="0" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,-5L10,0L0,5" className={cn(CANVAS_CHROME.flecha, "opacity-80 dark:opacity-90")} />
              </marker>
              <marker id="arrow-end-selected" viewBox="0 -5 10 10" refX="10" refY="0" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,-5L10,0L0,5" className="fill-blue-600" />
              </marker>
              {/* Flechas de inicio (para enlaces bidireccionales). auto-start-reverse
                  orienta la punta hacia afuera del origen. */}
              <marker id="arrow-start" viewBox="0 -5 10 10" refX="10" refY="0" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,-5L10,0L0,5" className={cn(CANVAS_CHROME.flecha, "opacity-80 dark:opacity-90")} />
              </marker>
              <marker id="arrow-start-selected" viewBox="0 -5 10 10" refX="10" refY="0" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,-5L10,0L0,5" className="fill-blue-600" />
              </marker>
              {/* Marcas de RELACIÓN: la punta ES el significado.
                  · triángulo HUECO al destino = herencia / realización (UML)
                  · rombo RELLENO/HUECO en el origen = composición / agregación
                  · raya y pata de gallo = cardinalidad del MER (1, N, 0..1, 0..N)
                  La geometría la declara `EDGE_MARKER_SHAPES` (dato puro y con
                  pruebas): acá sólo se traduce a `<marker>`. Cada marca sale en
                  cuatro variantes —destino/origen × normal/seleccionada—: la de
                  origen se orienta con `auto-start-reverse` y la seleccionada
                  cambia de color.
                  El relleno de los huecos es el color del lienzo (no
                  `transparent`): así la línea no se ve cruzando la figura. */}
              {(["", "-selected"] as const).map((sel) =>
                (["end", "start"] as const).map((punta) =>
                  Object.entries(EDGE_MARKER_SHAPES).map(([nombre, m]) => {
                    const trazo = sel ? "stroke-blue-600" : CANVAS_CHROME.arista;
                    const relleno =
                      m.fill === "solid"
                        ? sel
                          ? "fill-blue-600"
                          : CANVAS_CHROME.flecha
                        : m.fill === "hollow"
                          ? "fill-canvas"
                          : "fill-none";
                    return (
                      <marker
                        key={`mark-${nombre}-${punta}${sel}`}
                        id={`mark-${nombre}-${punta}${sel}`}
                        viewBox={m.viewBox}
                        refX={punta === "start" ? m.refXStart : m.refX}
                        refY="0"
                        markerWidth={m.size}
                        markerHeight={m.size}
                        orient={punta === "start" ? "auto-start-reverse" : "auto"}
                      >
                        {m.circle && (
                          <circle
                            cx={m.circle.cx}
                            cy={0}
                            r={m.circle.r}
                            className={cn("fill-canvas", trazo)}
                            strokeWidth={m.strokeWidth}
                          />
                        )}
                        {m.paths.map((d) => (
                          <path key={d} d={d} className={cn(relleno, trazo)} strokeWidth={m.strokeWidth} />
                        ))}
                      </marker>
                    );
                  })
                )
              )}
              {/* Puntas de «Plano» (spec 026): una por categoría, del color del
                  trazo. Sólo existen con la skin activa. */}
              {skinActiva === "plano" &&
                PLANO_CATEGORY_IDS.map((c) =>
                  (["end", "start"] as const).map((punta) => (
                    <marker
                      key={`pl-${c}-${punta}`}
                      id={`arrow-${punta}-pl-${c}`}
                      viewBox="0 -5 10 10"
                      refX="10"
                      refY="0"
                      markerWidth="6"
                      markerHeight="6"
                      orient={punta === "end" ? "auto" : "auto-start-reverse"}
                    >
                      <path d="M0,-5L10,0L0,5" className={PLANO_CATEGORIES[c].fill} />
                    </marker>
                  ))
                )}
            </defs>

            {/* Fondo con cuadrícula. pointerEvents none → los clics en vacío llegan
                al <svg> y siguen deseleccionando. */}
            {/* 100 % del viewBox, no una medida en estado: durante un resize el
                fondo con cuadrícula cubre el lienzo entero en el mismo cuadro. */}
            <rect width="100%" height="100%" fill="url(#grid-major)" pointerEvents="none" />

            {/* Capa 0-2: Contenedores (cualquier notación), de mayor a menor área */}
            <g>
              {containerNodes.map((node) => (
                <g key={node.id} opacity={opacidadEnFoco(node.id, foco)}>
                <DesignerNodeComponent
                  node={node}
                  notation={notationId}
                  isSelected={isSelected(node.id)}
                  isRelated={isRelated(node.id)}
                  connecting={connectFrom !== null}
                  onStartConnect={(e) => startConnect(e, node.id)}
                  onFinishConnect={() => finishConnect(node.id)}
                  onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
                  onResizeMouseDown={(e) => handleNodeMouseDown(e, node.id, "resize")}
                  onClick={handleNodeClick}
                  onDoubleClick={() => setEditingNode(node)}
                  onPedirEdicion={(campo) => setEditandoEnLienzo({ id: node.id, campo })}
                  editandoTexto={editandoEnLienzo?.id === node.id ? editandoEnLienzo.campo : null}
                  onEditarTexto={(campo, valor) => editarEnLienzo(node.id, campo, valor)}
                  onContextMenu={(e) => openContextMenu(e, { kind: "node", id: node.id })}
                  onOpenSubView={subViewExists(node.viewRef) ? () => openSubView(node.viewRef!) : undefined}
                  onHover={(e) => showHoverCard(e, node)}
                  onHoverEnd={hideHoverCard}
                />
                </g>
              ))}
            </g>
            {/* Capa 2.5: barras de ACTIVACIÓN. Van debajo de los mensajes para
                que la flecha se lea encima de la barra, como en UML, y sin
                capturar el ratón: no son elementos, son consecuencia. */}
            {activaciones.length > 0 && (
              <g pointerEvents="none">
                {activaciones.map((a) => (
                  <rect
                    key={a.key}
                    x={a.x - 7}
                    y={a.y}
                    width={14}
                    height={a.alto}
                    className="fill-indigo-600 stroke-indigo-300"
                    strokeWidth={1.5}
                  />
                ))}
              </g>
            )}
            {/* Capa 3: Enlaces */}
            <g>
              {visto.links.map((link) => (
                <g key={link.id} opacity={opacidadEnFoco(link.id, foco)}>
                <DesignerLinkComponent
                  link={link}
                  nodes={nodosEnPantalla}
                  notation={notationId}
                  isSelected={isSelected(link.id)}
                  isRelated={isRelated(link.id)}
                  onClick={(e) => handleLinkClick(e, link.id)}
                  onDoubleClick={() => setEditingLink(link)}
                  onContextMenu={(e) => openContextMenu(e, { kind: "link", id: link.id })}
                  onLineDoubleClick={(e) => addWaypoint(e, link.id)}
                  onLabelMouseDown={(e) => startLabelDrag(e, link.id)}
                  onLineMouseDown={(e) => startMessageReorder(e, link.id)}
                />
                </g>
              ))}
            </g>
            {/* Línea guía de conexión (mientras se arrastra desde un puerto) */}
            {connectFrom &&
              connectCursor &&
              (() => {
                const s = nodes.get(connectFrom);
                if (!s) return null;
                const { w: sw, h: sh } = nodeBox(s, notationId);
                const sx = s.x + sw * (connectAnchor?.x ?? .5);
                const sy = s.y + sh * (connectAnchor?.y ?? .5);
                return (
                  <path
                    data-connection-draft=""
                    d={`M${sx},${sy} L${connectCursor.x},${connectCursor.y}`}
                    className="stroke-blue-500"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-end-selected)"
                    fill="none"
                    pointerEvents="none"
                  />
                );
              })()}
            {/* Capa 4: Nodos */}
            <g>
              {plainNodes.map((node) => (
                <g key={node.id} opacity={opacidadEnFoco(node.id, foco)}>
                <DesignerNodeComponent
                  node={node}
                  notation={notationId}
                  isSelected={isSelected(node.id)}
                  isRelated={isRelated(node.id)}
                  connecting={connectFrom !== null}
                  onStartConnect={(e) => startConnect(e, node.id)}
                  onFinishConnect={() => finishConnect(node.id)}
                  onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
                  onResizeMouseDown={(e) => handleNodeMouseDown(e, node.id, "resize")}
                  onClick={handleNodeClick}
                  onDoubleClick={() => setEditingNode(node)}
                  onPedirEdicion={(campo) => setEditandoEnLienzo({ id: node.id, campo })}
                  editandoTexto={editandoEnLienzo?.id === node.id ? editandoEnLienzo.campo : null}
                  onEditarTexto={(campo, valor) => editarEnLienzo(node.id, campo, valor)}
                  onContextMenu={(e) => openContextMenu(e, { kind: "node", id: node.id })}
                  onOpenSubView={subViewExists(node.viewRef) ? () => openSubView(node.viewRef!) : undefined}
                  onHover={(e) => showHoverCard(e, node)}
                  onHoverEnd={hideHoverCard}
                />
                </g>
              ))}
            </g>

            {/* Destino del reapuntado: aro sobre la caja bajo el cursor —verde si
                soltar ahí reapunta, destructivo si sería un self-loop— para que
                se vea ANTES de soltar (issue #129). */}
            {reconnectHint && (() => {
              const node = nodes.get(reconnectHint.nodeId);
              if (!node) return null;
              const { w, h } = nodeBox(node, notationId);
              return (
                <rect
                  x={node.x - 4}
                  y={node.y - 4}
                  width={w + 8}
                  height={h + 8}
                  rx={10}
                  fill="none"
                  className={reconnectHint.valid ? "stroke-success" : "stroke-destructive"}
                  strokeWidth={3}
                  strokeDasharray="8 5"
                  pointerEvents="none"
                />
              );
            })()}

            {/* Capa superior: manijas de reanclado de los enlaces seleccionados
                (encima de los nodos para que no queden tapadas). */}
            <g>
              {(capturing ? [] : visto.links)
                .filter((l) => selectedIds.has(l.id))
                .map((link) => (
                  <LinkEndpointHandles
                    key={`ep-${link.id}`}
                    link={link}
                    nodes={nodes}
                    notation={notationId}
                    zoom={zoom}
                    onEndpointMouseDown={(e, which) => startEndpointDrag(e, link.id, which)}
                    onWaypointMouseDown={(e, i) => startWaypointDrag(e, link.id, i)}
                    onWaypointDoubleClick={(i) => removeWaypoint(link.id, i)}
                    onBendDoubleClick={() => resetCurve(link.id)}
                  />
                ))}
            </g>

            {/* Leyenda de «Plano» (spec 026): dentro del SVG para que salga en el
                SVG, el PNG y el HTML; debajo del contenido, sólo lo presente. */}
            {leyendaPlano && (
              <g
                transform={`translate(${leyendaPlano.x},${leyendaPlano.y})`}
                pointerEvents="none"
                aria-label="Leyenda de categorías"
              >
                <text y={PLANO_LEGEND.titulo - 4} fill="currentColor" className="text-pl-ink text-sm font-bold">
                  Leyenda
                </text>
                {leyendaPlano.items.map((it) => (
                  <g key={it.id} transform={`translate(${it.x - leyendaPlano.x},${PLANO_LEGEND.titulo + 8})`}>
                    <rect
                      width={PLANO_LEGEND.muestra}
                      height={PLANO_LEGEND.muestra * 0.8}
                      rx={3}
                      className={cn(PLANO_CATEGORIES[it.id].bg, PLANO_CATEGORIES[it.id].border)}
                      strokeWidth={1.5}
                    />
                    <text
                      x={PLANO_LEGEND.muestra + 8}
                      y={PLANO_LEGEND.muestra * 0.4}
                      dominantBaseline="middle"
                      fill="currentColor"
                      className="text-pl-ink text-xs"
                    >
                      {it.label}
                    </text>
                  </g>
                ))}
              </g>
            )}

            {/* Marco de selección (rectángulo al arrastrar sobre el vacío) */}
            {marquee && (
              <rect
                x={Math.min(marquee.x0, marquee.x1)}
                y={Math.min(marquee.y0, marquee.y1)}
                width={Math.abs(marquee.x1 - marquee.x0)}
                height={Math.abs(marquee.y1 - marquee.y0)}
                className="fill-blue-500/10 stroke-blue-500"
                strokeWidth={1}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}
            {!capturing && collaboration ? <PresenceLayer peers={collaboration.peers} viewId={presenceViewId} nodes={presenceNodes} links={links} zoom={zoom} /> : null}
          </svg>
          </SkinContext.Provider>
          </div>

          {/* Ficha al pasar el ratón por un componente. position:fixed sobre las
              coordenadas del cursor y sin eventos → no interfiere con arrastrar,
              conectar ni con el hover del propio nodo. Se voltea contra el borde
              de la ventana para no salirse de pantalla. */}
          {hoverCard && !capturing && (
            <div
              className="pointer-events-none fixed z-50 max-w-xs rounded-md border bg-popover px-3 py-2 text-popover-foreground shadow-md"
              style={{
                left: Math.min(hoverCard.x + 16, (typeof window !== "undefined" ? window.innerWidth : 1200) - 336),
                top: Math.min(hoverCard.y + 18, (typeof window !== "undefined" ? window.innerHeight : 800) - 140),
              }}
            >
              <p className="text-sm font-semibold leading-tight">{hoverCard.node.nombre}</p>
              <p className="mt-0.5 text-2xs uppercase tracking-wide text-muted-foreground">
                {hoverCard.node.tipo_elemento}
              </p>
              <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
                {hoverCard.node.descripcion?.trim() || "Sin descripción — doble clic para editarla."}
              </p>
              {!!hoverCard.node.tags_tecnologia?.length && (
                <p className="mt-1 text-2xs italic text-muted-foreground">
                  [{hoverCard.node.tags_tecnologia.join(", ")}]
                </p>
              )}
            </div>
          )}

          {/* Controles de zoom — FUERA del wrapper scrolleable para fijarlos al
              fondo visible del viewport (dentro del scroll anclaban al fondo del
              contenido, ~1700px, y quedaban a media pantalla). */}
          <div className={cn(
            "absolute bottom-4 right-4 z-20 flex items-center gap-1 rounded-lg border bg-card/95 p-1 shadow-md backdrop-blur-sm",
            capturing && "hidden"
          )}>
            <button
              onClick={zoomOut}
              disabled={zoom <= ZOOM_MIN}
              title="Alejar (Ctrl/⌘ + rueda)"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-40"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              onClick={zoomReset}
              title="Restablecer zoom (100%)"
              className="min-w-12 rounded-md px-1 py-1.5 text-center text-xs font-medium tabular-nums text-foreground hover:bg-muted"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              onClick={zoomIn}
              disabled={zoom >= ZOOM_MAX}
              title="Acercar (Ctrl/⌘ + rueda)"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-40"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              onClick={() => fitToContent()}
              title="Ajustar a contenido"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
            >
              <Maximize className="h-4 w-4" />
            </button>
            {pasosRecorrido.length > 0 && (
              <button
                onClick={() => (pasoActual === null ? irAPaso(0) : cerrarRecorrido())}
                title={pasoActual === null ? "Recorrer el flujo paso a paso" : "Cerrar el recorrido"}
                className={cn(
                  "rounded-md p-1.5 hover:bg-muted",
                  pasoActual === null ? "text-muted-foreground" : "bg-muted text-primary"
                )}
              >
                <ListOrdered className="h-4 w-4" />
              </button>
            )}
          </div>

          {pasoActual !== null && !capturing && (
            <RecorridoPasos
              pasos={pasosRecorrido}
              indice={pasoActual}
              onIr={irAPaso}
              onCerrar={cerrarRecorrido}
            />
          )}

          {/* Panorámica y leyenda del lienzo (independientes del scroll interno).
              Se ocultan durante la captura a PNG para no salir en la imagen. */}
          {!capturing && (
            <>
              <Minimap
                nodes={nodes}
                notation={notationId}
                zoom={zoom}
                canvasSize={Math.max(CANVAS_SIZE, canvasPxW / zoom, canvasPxH / zoom)}
                viewport={viewport}
                onNavigate={navigateTo}
              />
              <NotationLegend notation={notationId} />
            </>
          )}

          {/* Filtro activo: se DICE cuántos elementos están ocultos. Un lienzo al
              que le faltan cosas sin explicación se lee como pérdida de datos. */}
          {filtersActive && ocultos > 0 && (
            <div className="pointer-events-auto absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-card/95 px-3 py-1 text-xs shadow-xs backdrop-blur-sm">
              <Filter className="h-3.5 w-3.5 text-primary" />
              <span>
                {ocultos} elemento{ocultos === 1 ? "" : "s"} oculto{ocultos === 1 ? "" : "s"} por el filtro
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="rounded px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10"
              >
                Mostrar todo
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Menú contextual del lienzo (clic derecho): las mismas acciones que los
          atajos, para quien no los conoce. */}
      {contextMenu && (
        <CanvasContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeContextMenu}
          items={buildContextMenuItems()}
        />
      )}

      <EditNodeDialog
        // El nodo VIVO, no la foto de cuando se abrió (#643): sin esto lo que
        // escribía el agente por MCP no llegaba a la ficha hasta recargar.
        node={editingNode ? nodes.get(editingNode.id) ?? editingNode : null}
        nodes={nodes}
        links={links}
        elementTypes={elementTypes}
        notation={notationId}
        subViews={subViewOptions}
        onOpenSubView={openSubView}
        onCreateSubView={createSubView}
        referencia={referenceText}
        sourceDocs={graphData?.source_docs ?? []}
        onClose={() => setEditingNode(null)}
        // El parche se aplica sobre el nodo VIVO: si se arrastró con la ficha
        // abierta, la posición nueva manda. Si ya no existe, no se resucita.
        onSave={(id, cambios) =>
          updateNodes((prev) => {
            const vivo = prev.get(id);
            if (!vivo) return prev;
            const map = new Map(prev);
            map.set(id, { ...vivo, ...cambios });
            return map;
          })
        }
        onCreateNext={createNextElement}
        projectName={graphData?.nombre_proyecto}
        onEnfocar={enfocarCaja}
        focoActivo={() => !!focoRef.current}
        rutaBase={rutaBase}
      />
      <EditLinkDialog
        link={editingLink}
        nodes={nodes}
        referencia={referenceText}
        notation={notationId}
        skin={skinActiva}
        onClose={() => setEditingLink(null)}
        onSave={(id, cambios) =>
          updateLinks((prev) => {
            const vivo = prev.get(id);
            if (!vivo) return prev;
            const map = new Map(prev);
            map.set(id, { ...vivo, ...cambios });
            return map;
          })
        }
      />
      <MetadataDialog
        open={metaOpen}
        onOpenChange={setMetaOpen}
        notation={notationId}
        meta={meta}
        summary={designSummary}
        onSave={(m) => {
          setMeta(m);
          bump();
        }}
        rutaBase={currentFileId ? { valor: rutaBase, guardar: guardarRuta } : undefined}
      />

      {/* Contexto de referencia: documentos que alimentan las sugerencias de IA */}
      <ReferenceContextDialog open={referenceOpen} onOpenChange={setReferenceOpen} />

      {/* Spec 027 · US8: la IA propone hechos desde un documento fuente; el humano elige. */}
      <ProposeFactsDialog
        open={proponerOpen}
        onOpenChange={setProponerOpen}
        docs={graphData?.source_docs ?? []}
        notation={notationId}
        modelo={() => (meta ? fromGraphData(buildContent(nodesRef.current, linksRef.current, meta, notationId, notacionesExtra), notationId) : null)}
        onIntegrar={integrarPropuestas}
      />

      {/* Ayuda: interacciones y atajos de teclado */}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Keyboard className="w-5 h-5" /> Ayuda y atajos
            </DialogTitle>
            <DialogDescription>Cómo interactuar con el lienzo.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto py-2 text-sm space-y-2">
            {[
              ["Arrastrar desde la paleta", "Crear un elemento en el lienzo"],
              ["Arrastrar un nodo", "Moverlo (entra al contenedor donde lo sueltes)"],
              ["Arrastrar la esquina ◢", "Redimensionar un contenedor"],
              ["Doble clic", "Editar nombre / descripción"],
              ["Pasar el ratón → arrastrar un punto azul", "Conectar dos elementos"],
              ["Seleccionar enlace → arrastrar sus puntas", "Reanclar dónde conecta la flecha"],
              ["Enlace escalonado → arrastrar el cuadrado", "Mover el punto de quiebre"],
              ["Enlace escalonado → doble clic en la línea", "Añadir un punto de quiebre"],
              ["Doble clic en un punto de quiebre", "Quitarlo"],
              ["Arrastrar sobre el vacío", "Seleccionar varios (marco)"],
              [`${modKey}/Shift + clic`, "Añadir o quitar de la selección"],
              ["Arrastrar un seleccionado", "Mover todo el grupo a la vez"],
              ["Clic derecho", "Menú contextual (editar · subproceso · copiar · pegar · eliminar)"],
              [`${modKey}+C  /  ${modKey}+X  /  ${modKey}+V`, "Copiar · cortar · pegar (pega desplazado; el menú pega en el cursor)"],
              [`${modKey}+D`, "Duplicar lo seleccionado"],
              [`${modKey}+A`, "Seleccionar todo lo visible"],
              ["Enter", "Editar lo seleccionado"],
              [`${modKey}+Z`, "Deshacer"],
              [`${modKey}+Shift+Z  /  ${modKey}+Y`, "Rehacer"],
              ["Supr / Retroceso", "Eliminar lo seleccionado (uno o varios)"],
              ["Esc", "Cancelar conexión / deseleccionar"],
              [`${modKey}+K`, "Abrir la paleta de acciones"],
              ["?", "Abrir esta ayuda"],
            ].map(([k, d]) => (
              <div key={k} className="flex items-center justify-between gap-4 border-b last:border-0 py-1.5">
                <kbd className="px-2 py-0.5 rounded-md bg-muted border text-xs font-mono whitespace-nowrap">{k}</kbd>
                <span className="text-muted-foreground text-right">{d}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={() => setHelpOpen(false)}>Entendido</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
