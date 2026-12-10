/**
 * @fileOverview Registro COMPARTIDO de las herramientas MCP de Processflow.
 *
 * Lo usan DOS transportes:
 *  - el servidor stdio del repo (`mcp-server/index.ts`, modo desarrollo), y
 *  - el servidor HTTP embebido en la app (`main/services/mcp-http.ts`), que se
 *    activa desde Ajustes y permite a Claude Code/Codex conectarse a la app
 *    empaquetada sin tener el repo.
 *
 * La lógica de diagramas es PURA y vive en `src/lib/mcp` (testeada); aquí sólo
 * está el mapeo herramienta→función y la persistencia en disco del modelo en
 * curso. `opts.exportToApp` distingue los modos: si está presente (app), el
 * export inyecta el diagrama DIRECTO al lienzo además de escribir el .json.
 */

import { PRESUPUESTO_MS as PRESUPUESTO_DISENO_MS } from "../../src/lib/layout/agente/disenador";
import { z } from "zod";
import { parseHistoryAction } from "../../src/lib/collaboration/history-validation";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

// Import directo de cada módulo (no del barrel): `export *` no sobrevive la
// interop CJS de tsx/esbuild y perdería los nombres.
import {
  emptyDiagram,
  addContainer,
  addNode,
  addFragment,
  addEdge,
  addMessage,
  reorderMessage,
  removeNode,
  removeEdge,
  updateNode,
  updateEdge,
  validate,
  toGraphData,
  fromGraphData,
  slugify,
  relayout,
  relayoutConMedida,
  elegirEstrategia,
  recordAmbiguity,
  resolveAmbiguity,
  pendingAmbiguities,
  setProjectMeta,
  addReadModel,
  removeReadModel,
  MAX_LISTA_PROYECTO,
  ESTADOS,
  type Estado,
  type DiagramModel,
} from "../../src/lib/mcp/diagram-builder";
import { resumenDeLegibilidad } from "../../src/lib/layout/legible";
import { numerarPasos } from "../../src/lib/mcp/numeracion";
import { explicarPerdida, loQueSePierde } from "../../src/lib/mcp/view-edit";
import { STRATEGY_ORDER, type LayoutStrategy } from "../../src/lib/mcp/layout-presets";
import {
  getElementSpec,
  setElementSpec,
  specMarkdown,
  specReport,
} from "../../src/lib/mcp/element-spec-tools";
import {
  attachDocToElement,
  docsIndex,
  formatHits,
  readDocOfElement,
  removeDocFromElement,
  resolverElemento,
  searchDocsInModel,
} from "../../src/lib/mcp/element-docs-tools";
import {
  MAX_DOCS_POR_CAJA,
  MAX_TEXTO_DOC,
  type ElementDocTipo,
} from "../../src/lib/element-docs";
import { PROPIEDADES_CANONICAS, VALOR_PENDIENTE } from "../../src/lib/element-properties";
import {
  MAX_DOCS,
  MAX_DOC_CHARS,
  attachSourceDoc,
  formatSourceInventory,
  readSourceRange,
  removeSourceDoc,
  resolveCita,
} from "../../src/lib/source-docs";
import { resolveDiagramId } from "../../src/lib/mcp/active-diagram";
import {
  resolveOrg,
  diagramsDirRel,
  orgDirRel,
  orgSlug,
  isValidOrgSlug,
  formatOrgList,
  planOrgDeletion,
  conflictoBorrado,
  SIN_ORG,
  type OrgRef,
} from "../../src/lib/mcp/orgs";
import {
  claveProyecto,
  nombreVisible,
  resolveProjectRef,
  resolveViewRef,
  vistaInexistente,
} from "../../src/lib/mcp/project-update";
import { interpretarImportacion } from "../../src/lib/mcp/import-format";
import { importarMermaid } from "../../src/lib/mcp/import-mermaid-file";
import { CATEGORIAS, buscarIconos, esIconoValido } from "../../src/lib/icons/catalog";
import { formatLedger } from "../../src/lib/mcp/import-ledger";
import { contarModelo, marcasDiagrama, textoConteo } from "../../src/lib/mcp/conteo";
import { listNotations, describeNotation, isContainerType, ontologyMarkdown } from "../../src/lib/mcp/catalog";
import {
  askCompetency,
  conocimientoDeDiagramas,
  explainFact,
  findPath,
  leerVinculos,
  linkElements,
  queryKnowledge,
  setEdgePredicate,
  vinculosRel,
} from "../../src/lib/mcp/ontology-tools";
import { PREGUNTAS_COMPETENCIA } from "../../src/lib/ontology/competency";
import { exportarConocimiento } from "../../src/lib/ontology/exportar";
import { toMermaid, idsQueCambian } from "../../src/lib/mcp/to-mermaid";
import { qualityFindings, formatFindings, MAX_NODES } from "../../src/lib/mcp/quality";
import { reviewPacket } from "../../src/lib/mcp/review";
import { suggestViews, formatViewPlan } from "../../src/lib/mcp/view-plan";
import { formatAppState, nombresDeProyectos, type AppState } from "../../src/lib/mcp/app-state";
import { formatProjectList, mensajeEntrega, ubicacion } from "../../src/lib/mcp/proyectos";
import {
  planAppAction,
  describeAccion,
  type AppActionRequest,
  type AppActionResult,
} from "../../src/lib/mcp/app-actions";
import {
  formatArtifact,
  formatArtifactList,
  formatFocusedElement,
  formatViewList,
  type AppReadRequest,
  type AppReadResult,
} from "../../src/lib/mcp/app-read";
import { ERROR_IMPORT_CON_ALCANCE, errorDeAlcance } from "../../src/lib/mcp/focus-scope";
import {
  listSkills,
  renderSkillFiles,
  skillInstallPath,
  SKILL_IDS,
  type SkillConfig,
} from "../../src/lib/mcp-skill";
import { carpetaDeSkills, esHarnessId, HARNESS_IDS, HARNESSES, harnessDeCliente, type HarnessId } from "../../src/lib/harnesses";
import { DEFAULT_NOTATION_ID, NOTATION_IDS, type NotationId } from "../../src/lib/notations";
import {
  EDGE_RELATIONS,
  EDGE_RELATION_LIST,
  type EdgeRelationKind,
} from "../../src/lib/edge-relations";
import { isLifelineContainer } from "../../src/lib/notations";
import { SEQUENCE_MESSAGES, SEQUENCE_MESSAGE_KINDS, type SequenceMessageKind } from "../../src/lib/sequence/messages";
import { FRAGMENT_OPS, FRAGMENT_OPS_LIST, type FragmentOp } from "../../src/lib/sequence/fragments";
import { MAX_CUSTOM_VIEWS } from "../../src/lib/views-types";
import type { GraphData } from "../../src/lib/types";
import { imagenDeDataUrl, textoDePantalla, type CapturaPantalla, textoDeCaptura, type CapturaVista } from "../../src/lib/mcp/view-image";

// El enum sale del registro (P6): con la lista cableada, una notación nueva
// existía en la app pero el MCP la rechazaba.
const NOTATION = z.enum(NOTATION_IDS as [NotationId, ...NotationId[]]);

export interface McpToolsOptions {
  /** Directorio donde persisten los modelos en curso y las exportaciones. */
  workspace: string;
  /**
   * Organización por defecto del servidor (`--org` / `PROCESSFLOW_ORG`). Ata la sesión
   * a un grupo de diagramas: con ella puesta, el agente NO ve los de otras orgs. La
   * pisan `use_org` y el `org` explícito de la llamada.
   */
  defaultOrg?: string;
  /**
   * Presente sólo en el modo app (HTTP embebido): entrega el diagrama al
   * renderer para cargarlo en el lienzo al momento. Devuelve true si la
   * ventana lo recibió.
   */
  exportToApp?: (
    name: string,
    graph: GraphData,
    /**
     * Presente cuando la entrega ACTUALIZA un proyecto existente en vez de
     * crear otro: `project` es el nombre resuelto del proyecto de la app.
     */
    target?: { project: string }
  ) => Promise<boolean>;
  /**
   * Presente sólo en el modo app: entrega el diagrama al renderer como VISTA
   * custom del proyecto ACTIVO (pestaña nueva con su propia notación), en vez
   * de crear un proyecto aparte. Devuelve true si la ventana lo recibió.
   */
  exportViewToApp?: (
    name: string,
    graph: GraphData,
    notation: NotationId,
    /** true ⇒ ACTUALIZAR la pestaña que ya se llama así, no agregar otra. */
    replace?: boolean,
    /** true ⇒ crear la pestaña SIN activarla (las de detalle del Constructor, #824). */
    background?: boolean
  ) => Promise<boolean>;
  /**
   * Presente sólo en el modo app: entrega CÓDIGO MERMAID al renderer como una
   * VISTA Mermaid nueva (pestaña) del proyecto ACTIVO. Devuelve true si la
   * ventana lo recibió.
   */
  exportMermaidToApp?: (name: string, code: string) => Promise<boolean>;
  /**
   * Último retrato del lienzo publicado por el renderer (modo app). Lo sirve
   * `get_app_state`: es la INGESTA que evita que el agente exporte a ciegas.
   */
  getAppState?: () => AppState | null;
  /**
   * Presente sólo en el modo app: LEE contenido de la app bajo demanda
   * (artefactos del agente local, vistas, otro proyecto guardado). Es lo que
   * convierte al agente externo en lector del trabajo del humano y no sólo en
   * escritor. Nunca rechaza: el fallo viaja como `{ ok: false, error }`.
   */
  readApp?: (request: AppReadRequest) => Promise<AppReadResult>;
  /**
   * Presente sólo en el modo app: imagen de la vista abierta tal como la ve el
   * humano (#670). Nunca rechaza: el fallo viaja como `{ ok: false, error }`.
   */
  captureApp?: () => Promise<CapturaVista>;
  /**
   * Presente sólo en el modo app: la VENTANA entera como la ve el humano
   * (`get_screen`, feature 029). Nunca rechaza.
   */
  captureScreen?: () => Promise<CapturaPantalla>;
  /**
   * Presente sólo en el modo app: pide al renderer una ACCIÓN sobre el proyecto
   * (borrar o renombrar una vista). Nunca rechaza: el fallo viaja en el
   * resultado. Sin esto, el agente podía crear pestañas y no recoger las suyas.
   */
  actOnApp?: (
    request: AppActionRequest,
    opciones?: { intentos?: number; timeoutMs?: number }
  ) => Promise<AppActionResult>;
  /**
   * Cuánto espera `export_to_app` a que el estado publicado muestre el proyecto
   * entregado (#534). Por defecto 3000 ms; los tests lo acortan.
   */
  esperaEstadoMs?: number;
  /**
   * Diagrama por defecto de este servidor (`PROCESSFLOW_DIAGRAM` o `--diagram`
   * en `.mcp.json`). Sirve para atar una sesión de trabajo a un diagrama sin
   * repetir `diagramId` en cada llamada; lo pisa `use_diagram` y, sobre todo,
   * el `diagramId` explícito de la llamada.
   */
  defaultDiagramId?: string;
  /**
   * Proyecto de la app al que van las entregas por defecto
   * (`PROCESSFLOW_PROJECT` / `--project`). Con esto, `export_to_app` ACTUALIZA
   * ese proyecto en vez de crear uno nuevo en cada entrega.
   */
  defaultProject?: string;
  /** Transporte por el que llegó el cliente (se inyecta en el skill instalado). */
  transport?: "http" | "stdio";
  /** URL del servidor cuando el transporte es HTTP. */
  serverUrl?: () => string | undefined;
  /**
   * Cómo se presentó el cliente (feature 030): de ahí se deduce su arnés para
   * instalar los skills donde los lee. Sin esto se usa el `clientInfo` de la
   * sesión MCP; el HTTP sin estado y el puente directo no lo tienen y lo pasan.
   */
  clientName?: () => string | undefined;
  /** HOME donde van los skills de alcance `user` (para las pruebas; por defecto el del sistema). */
  homeDir?: string;
  /**
   * Alcance del chat de la ficha (#462): id de la caja abierta, que llega como
   * `?focus=<id>` en la URL. Con él, `set_view_element_spec` sólo escribe esa
   * caja y `get_view` no puede importar al workspace. Ausente = sin límite (un
   * agente externo conectado a `/mcp` conserva todo lo que ya tenía).
   */
  focusScope?: string | null;
}

// --- Helpers de respuesta MCP ---
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

/**
 * Metadatos de una caja tal como los declara el agente. Se valida y deduplica en
 * `src/lib/element-metadata.ts`; acá sólo se declara la FORMA y —lo que de verdad
 * importa— la documentación que el agente lee antes de usarla.
 */
/**
 * Estado del elemento frente a lo que YA existe. El vocabulario sale de
 * `ESTADOS` (`src/lib/mcp/diagram-builder.ts`), no de una lista a mano acá.
 */
/**
 * A qué diagrama apunta la llamada. Opcional: si no viene, manda el fijado con
 * `use_diagram`, después el de la configuración del servidor y, si hay uno solo
 * en el workspace, ese. La regla vive en `src/lib/mcp/active-diagram.ts`.
 */
const diagramIdSchema = z
  .string()
  .optional()
  .describe(
    "Id del diagrama. Opcional: sin él se usa el fijado con use_diagram, el de la configuración del servidor, o el único que haya en el workspace."
  );

/**
 * Qué se pide en la descripción y en la fuente de un elemento. Un solo texto
 * para todas las herramientas que crean o corrigen cajas: si cada una lo
 * explicara a su modo, el agente escribiría descripciones distintas según por
 * dónde entrara (#636).
 */
const DESCRIPCION_DEL_ELEMENTO =
  "Qué ES y qué HACE el elemento, en 1 a 3 frases que se entiendan sin abrir el documento: su responsabilidad, qué recibe o produce y por qué existe (\"Calcula la liquidación mensual de los prestadores a partir de las prestaciones auditadas y la envía a Tesorería.\"). NO repitas el nombre ni pegues la cita: la fuente va en `source`.";
const FUENTE_DEL_ELEMENTO =
  "De DÓNDE sale (\"docs/prd.md:36\", \"PRD §3.2 (p. 7)\", \"acta 12-mar\", \"src/pagos/service.ts:120\"). Se guarda como PROPIEDAD del elemento —campo `fuente`, separado de la descripción— y alimenta la tabla elemento←fuente de review_diagram: sin ella el humano no puede contrastar el diagrama.";

const TAGS_DEL_ELEMENTO =
  "Tecnologías de la caja (\"Node 20\", \"PostgreSQL 16\", \"OpenAI\"). Reemplaza la lista. Si la caja no tiene icono elegido, su LOGO sale de acá solo: la primera etiqueta que el catálogo reconoce.";
const ICONO_DEL_ELEMENTO =
  "Icono de TECNOLOGÍA del catálogo (id de list_icons: `si-postgresql`, `lb-openai`, `lu-Lambda`). Pasalo sólo para forzar uno distinto del que sale de las tecnologías.";

const estadoSchema = z
  .enum(ESTADOS as unknown as [string, ...string[]])
  .optional()
  .describe(
    "Estado frente a lo que ya existe: \"existente\" (documentás algo que ya está en producción), \"modificado\" (existe y este diseño lo cambia), \"nuevo\" (lo trae este diseño), \"sin_cambios\", \"eliminado\". Por defecto \"nuevo\": declaralo al documentar un sistema vivo o el lienzo pinta todo como si fuera a construirse."
  );

/**
 * Metadatos aceptando TAMBIÉN el array serializado como texto: varios clientes
 * MCP mandan el JSON en un string y Zod contestaba `expected "array", received
 * "string"` sin decir cómo arreglarlo. Se parsea antes de validar; si el texto
 * no es JSON, el mensaje explica la forma esperada.
 */
/**
 * Columnas de una caja de TABLA (MER físico). Se acepta también como STRING con
 * JSON —igual que los metadatos— porque hay clientes MCP que aplanan los arrays
 * anidados a texto y sin esto la llamada fallaba sin decir por qué.
 */
const columnsSchema = z
  .preprocess((v) => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (!t) return undefined;
    try {
      return JSON.parse(t);
    } catch {
      return v;
    }
  }, z
  .array(
    z.object({
      nombre: z.string().describe('Nombre de la columna: "id", "fecha_inicio".'),
      tipo: z.string().optional().describe('Tipo del motor: "integer", "varchar(50)", "money".'),
      pk: z.boolean().optional().describe("Forma parte de la clave primaria."),
      fk: z.boolean().optional().describe("Es clave foránea (exige `referencia`)."),
      referencia: z
        .string()
        .optional()
        .describe('Tabla (o "tabla.columna") a la que apunta la FK: "servicio.id".'),
      nulo: z.boolean().optional().describe("Admite nulos. Por defecto la columna es OBLIGATORIA."),
      unico: z.boolean().optional().describe("Restricción de unicidad."),
      indice: z.boolean().optional().describe("Se le crea un índice (las FK ya llevan uno)."),
    })
  ))
  .optional();

/**
 * Relación que representa la arista: la MARCA de cada punta. El catálogo sale de
 * `EDGE_RELATION_LIST` y la ayuda de la tabla misma, así que una relación nueva
 * llega al agente sin tocar esto (el arnés es agnóstico de notación).
 */
const relationSchema = z
  .enum(EDGE_RELATION_LIST as [EdgeRelationKind, ...EdgeRelationKind[]])
  .optional()
  .describe(
    "Qué relación representa la arista; decide la MARCA de cada punta y si el trazo va punteado. Sin esto, una cardinalidad 1:N y una herencia se dibujan las dos como una flecha común. Opciones: " +
      EDGE_RELATION_LIST.map((k) => `\`${k}\` — ${EDGE_RELATIONS[k].hint}`).join(" · ") +
      ". En un MER usá las `cardinalidad_*` (pata de gallo); en UML, `herencia`, `realizacion`, `composicion`, `agregacion` o `dependencia`. Ausente = asociación simple."
  );

const metadataSchema = z
  .preprocess((v) => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (!t) return undefined;
    try {
      return JSON.parse(t);
    } catch {
      // Texto que no es JSON: se deja pasar tal cual para que falle en el array
      // con el mensaje de abajo, que sí dice cómo corregirlo.
      return v;
    }
  }, z
  .array(
    z.object({
      clave: z
        .string()
        .describe(
          'Clave corta: "repo", "wiki", "owner", "SLA". La clave "codigo" es el ANCLA a código ("ruta/archivo.ts:símbolo"): review_diagram la acepta como fuente del elemento y viaja a la app sin perderse.'
        ),
      valor: z.string().describe('Valor legible: "acme/pagos-svc", "Equipo Pagos".'),
      url: z.string().optional().describe("URL donde eso vive. Sólo http(s) se vuelve enlace en la app."),
    }),
    {
      // zod 4: `invalid_type_error` desapareció; `error` cubre el mismo caso.
      error:
        'metadata es una LISTA de objetos, no texto: [{"clave":"repo","valor":"acme/pagos-svc","url":"https://github.com/acme/pagos-svc"}]. Si tu cliente sólo manda texto, mandá ese mismo JSON como cadena y se parsea solo.',
    }
  )
  .optional());

export function registerProcessflowTools(server: McpServer, opts: McpToolsOptions) {
  // Raíz del workspace. La carpeta de diagramas ya NO es una constante: cuelga de la
  // organización activa (`.processflow/diagrams` sin org, `.processflow/orgs/<slug>/
  // diagrams` con org). El aislamiento es la ruta, no un filtro que cada herramienta
  // tenga que recordar aplicar.
  const PROCESSFLOW_DIR = path.join(opts.workspace, ".processflow");
  const ORGS_DIR = path.join(PROCESSFLOW_DIR, "orgs");

  // Registro observable: `install_skill` inyecta en el skill la lista de
  // herramientas que este transporte expone de verdad (export_as_view sólo
  // existe en modo app), y así el skill instalado no promete lo que no hay.
  // Se envuelve el método en vez de mantener la lista a mano: una lista paralela
  // se desincroniza en la primera herramienta nueva.
  const registered: string[] = [];
  const rawRegister = server.registerTool.bind(server);
  (server as unknown as { registerTool: unknown }).registerTool = (
    name: string,
    ...rest: unknown[]
  ) => {
    registered.push(name);
    return (rawRegister as (...args: unknown[]) => unknown)(name, ...rest);
  };

  const ensureDir = (dir: string) => fs.mkdir(dir, { recursive: true });

  /** Slugs de las organizaciones que existen hoy. Un directorio con nombre inválido se ignora. */
  async function listOrgSlugs(): Promise<string[]> {
    try {
      const entradas = await fs.readdir(ORGS_DIR, { withFileTypes: true });
      return entradas
        .filter((e) => e.isDirectory() && isValidOrgSlug(e.name))
        .map((e) => e.name)
        .sort();
    } catch {
      return [];
    }
  }

  /**
   * Organización de ESTA llamada. `undefined` = la que corresponda por precedencia
   * (parámetro → fijada → configuración → sin organización); `null` = la carpeta plana
   * a propósito. La regla vive en `src/lib/mcp/orgs.ts`.
   */
  async function activeOrg(explicit?: string | null): Promise<string | null> {
    return resolveOrg({
      explicit,
      pinned: await readPinnedOrg(),
      configured: opts.defaultOrg,
      disponibles: await listOrgSlugs(),
    }).slug;
  }

  const diagramsDirOf = (org: string | null) => path.join(PROCESSFLOW_DIR, diagramsDirRel(org));
  const modelPathIn = (org: string | null, id: string) => path.join(diagramsDirOf(org), `${id}.json`);

  async function saveModel(id: string, model: DiagramModel, org?: string | null): Promise<void> {
    const destino = org === undefined ? await activeOrg() : org;
    await ensureDir(diagramsDirOf(destino));
    // Los pasos de un flujo se renumeran en CADA guardado (#618): agregar, mover
    // o borrar un paso no puede dejar huecos ni duplicados. Un diagrama que no
    // es de flujo pasa igual.
    const numerado = numerarPasos(model);
    await fs.writeFile(modelPathIn(destino, id), JSON.stringify(numerado, null, 2), "utf8");
  }

  async function loadModel(id: string, org?: string | null): Promise<DiagramModel> {
    const desde = org === undefined ? await activeOrg() : org;
    try {
      const raw = await fs.readFile(modelPathIn(desde, id), "utf8");
      return JSON.parse(raw) as DiagramModel;
    } catch {
      // Si está en OTRA org, decirlo: «no existe» mandaría a crear un duplicado.
      const otra = await orgQueTiene(id, desde);
      throw new Error(
        otra !== undefined
          ? `El diagrama "${id}" no está en ${nombreOrg(desde)}, sino en ${nombreOrg(otra)}. Cambiá con use_org, o pasá \`org\` en la llamada.`
          : `No existe el diagrama "${id}". Usa create_diagram o list_diagrams primero.`
      );
    }
  }

  async function listModels(org?: string | null): Promise<string[]> {
    const desde = org === undefined ? await activeOrg() : org;
    try {
      const files = await fs.readdir(diagramsDirOf(desde));
      return files.filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
    } catch {
      return [];
    }
  }

  /** Cómo se nombra una org en un mensaje al agente. */
  const nombreOrg = (org: string | null) => (org === null ? SIN_ORG : `la organización "${org}"`);

  /**
   * ¿En qué otra org vive este id? Sólo para el mensaje de error: buscar el id en TODO
   * el workspace es lo que convierte «no existe» en algo accionable. `undefined` = en
   * ninguna otra.
   */
  async function orgQueTiene(id: string, excepto: string | null): Promise<string | null | undefined> {
    for (const candidata of [null, ...(await listOrgSlugs())]) {
      if (candidata === excepto) continue;
      if ((await listModels(candidata)).includes(id)) return candidata;
    }
    return undefined;
  }

  // El fijado vive en el WORKSPACE, no en memoria: el transporte HTTP es
  // stateless (un servidor MCP por petición) y una variable de módulo se
  // perdería entre llamadas.
  const ACTIVE_FILE = path.join(PROCESSFLOW_DIR, "active.json");

  async function readPinned(): Promise<string | undefined> {
    try {
      const raw = JSON.parse(await fs.readFile(ACTIVE_FILE, "utf8"));
      return typeof raw?.diagramId === "string" ? raw.diagramId : undefined;
    } catch {
      return undefined;
    }
  }

  async function readPinnedProject(): Promise<string | undefined> {
    try {
      const raw = JSON.parse(await fs.readFile(ACTIVE_FILE, "utf8"));
      return typeof raw?.project === "string" ? raw.project : undefined;
    } catch {
      return undefined;
    }
  }

  async function readPinnedOrg(): Promise<string | undefined> {
    try {
      const raw = JSON.parse(await fs.readFile(ACTIVE_FILE, "utf8"));
      return typeof raw?.org === "string" ? raw.org : undefined;
    } catch {
      return undefined;
    }
  }

  /** Escribe una clave del archivo de fijados conservando las otras. */
  async function writeActive(patch: {
    diagramId?: string | null;
    project?: string | null;
    org?: string | null;
  }): Promise<void> {
    const actual = {
      diagramId: await readPinned(),
      project: await readPinnedProject(),
      org: await readPinnedOrg(),
    };
    const proximo: Record<string, string> = {};
    const diagram = patch.diagramId === undefined ? actual.diagramId : patch.diagramId;
    const project = patch.project === undefined ? actual.project : patch.project;
    const org = patch.org === undefined ? actual.org : patch.org;
    if (diagram) proximo.diagramId = diagram;
    if (project) proximo.project = project;
    if (org) proximo.org = org;

    await ensureDir(path.dirname(ACTIVE_FILE));
    if (!Object.keys(proximo).length) {
      await fs.rm(ACTIVE_FILE, { force: true });
      return;
    }
    await fs.writeFile(ACTIVE_FILE, JSON.stringify(proximo, null, 2), "utf8");
  }

  async function writePinned(id: string | null): Promise<void> {
    await writeActive({ diagramId: id });
  }

  /**
   * A qué diagrama se refiere esta llamada. La regla (y sus errores accionables)
   * vive en `src/lib/mcp/active-diagram.ts`; acá sólo se junta el estado.
   */
  async function activeId(explicit?: string): Promise<string> {
    return resolveDiagramId({
      explicit,
      pinned: await readPinned(),
      configured: opts.defaultDiagramId,
      disponibles: await listModels(),
    }).id;
  }

  /**
   * Espera a que el estado publicado por la app muestre `proyecto` como activo
   * (#534). true si llegó; false si se agotó el tiempo. Sin app conectada, true.
   */
  async function esperarEstadoConProyecto(proyecto: string): Promise<boolean> {
    if (!opts.getAppState) return true;
    const limite = Date.now() + (opts.esperaEstadoMs ?? 3000);
    for (;;) {
      const activo = opts.getAppState()?.projectName;
      if (activo && claveProyecto(activo) === claveProyecto(proyecto)) return true;
      if (Date.now() >= limite) return false;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async function freshId(base: string): Promise<string> {
    const existing = await listModels();
    let id = base || "diagrama";
    let i = 2;
    while (existing.includes(id)) id = `${base}-${i++}`;
    return id;
  }

  function summarize(id: string, model: DiagramModel): string {
    const v = validate(model);
    return [
      `Diagrama "${id}" (${model.meta.nombre_proyecto}, notación ${model.meta.notation})`,
      // Mismo conteo que list_views y get_app_state (#533): contenedores aparte.
      `Elementos: ${textoConteo(contarModelo(model))} · Aristas: ${model.edges.length}`,
      // Lo que el humano ve en «Metadatos»: si no se dice acá, el agente no
      // sabe que ya existe y lo pisa en el próximo export.
      `Hotspots: ${model.meta.hotspots?.length ?? 0} · Responsables: ${model.meta.responsables?.length ?? 0} · Notas propias: ${model.meta.notas ? "sí" : "no"} · Read models: ${model.readModels?.length ?? 0}`,
      ...(model.readModels?.length
        ? [`Vista de datos: ${model.readModels.map((r) => r.nombre).join(" · ")}`]
        : []),
      v.errors.length ? `Errores: ${v.errors.length}` : "Sin errores",
      v.warnings.length ? `Avisos: ${v.warnings.length}` : "Sin avisos",
    ].join("\n");
  }

  // -- 1. Contexto: notaciones ------------------------------------------------
  server.registerTool("manage_collaboration", {
    title: "Ramas, versiones y trabajo compartido",
    description: "Gestiona el proyecto vinculado de la ventana actual. Primero command=inspect: devuelve ramas, árbol de versiones, solicitudes de revisión, permisos, personas y alternativas resueltas automáticamente. switch cambia de rama; preview abre commitId en solo lectura; return vuelve al trabajo actual. history aplica action: branch (branchId,name,fromCommit), commit (branchId,scopes,message), propose (branchId,targetId,commitId,scopes,message), pull (branchId,commitId,scopes,expectedHead,choices), merge (proposalId,expectedHead,choices), restore (branchId,commitId,scopes), reject (proposalId), permission (memberId,permission) o editors (branchId,editors). Cada action requiere id único; el motor conserva cambios locales al traer versiones y rechaza conflictos no resueltos. Obtén expectedVector con inspect para operaciones que escriben borradores. preview-merge compara branchId,commitId,scopes,choices antes de integrar. resolve-field requiere editId y keep=current|discarded. La IA invitada puede leer Principal y enviar propuestas pero solo el anfitrión puede modificarla, incluso si tiene permisos humanos delegados. No cambia de proyecto ni de ventana automáticamente.",
    inputSchema: {
      command: z.enum(["inspect", "switch", "preview", "return", "history", "preview-merge", "resolve-field", "repair-connection"]),
      viewId: z.string().optional(), edgeId: z.string().optional(), sourceId: z.string().optional(), targetId: z.string().optional(),
      branchId: z.string().optional(), commitId: z.string().optional(),
      action: z.record(z.string(), z.unknown()).optional(), scopes: z.array(z.string()).optional(),
      choices: z.record(z.string(), z.enum(["ours", "theirs"])).optional(), expectedVector: z.string().optional(),
      editId: z.string().optional(), keep: z.enum(["current", "discarded"]).optional(),
    },
  }, async ({ command, action, ...params }) => {
    if (opts.focusScope && command !== "inspect") return fail("Este chat de una caja no puede cambiar ramas ni modificar el historial. Usa el chat del proyecto para hacerlo.");
    if (!opts.actOnApp) return fail("La gestión de ramas requiere la aplicación de escritorio conectada.");
    try {
      const result = await opts.actOnApp({ kind: "collaboration", command, ...params, ...(action ? { action: parseHistoryAction(action) } : {}) }, { timeoutMs: 15_000 });
      return result.ok ? text(result.message + (result.data === undefined ? "" : `\n${JSON.stringify(result.data)}`)) : fail(result.error);
    } catch (error) { return fail(error instanceof Error ? error.message : String(error)); }
  });

  server.registerTool(
    "list_notations",
    {
      title: "Listar notaciones",
      description:
        "Devuelve las notaciones soportadas (DDD/Event Storming, BPMN, C4, UML) con su descripción y la guía de diseño de cada una. Úsala primero para saber qué notación conviene al documento que analizas.",
      inputSchema: {},
    },
    async () => {
      const lines = listNotations().map(
        (n) =>
          `## ${n.id} — ${n.label}\n${n.description}\nTipos: ${n.elements.length}\nGuía: ${n.aiGuidance}`
      );
      return text(lines.join("\n\n"));
    }
  );

  server.registerTool(
    "describe_notation",
    {
      title: "Describir notación",
      description:
        "Devuelve los TIPOS de componente válidos de una notación (el valor exacto para `type` en add_node/add_container), si son contenedores y su forma. Consúltala antes de construir para no inventar tipos.",
      inputSchema: { notation: NOTATION },
    },
    async ({ notation }) => {
      const n = describeNotation(notation);
      const byGroup: Record<string, string[]> = {};
      for (const e of n.elements) {
        (byGroup[e.group] ||= []).push(
          `${e.type}${e.container ? " [contenedor]" : ""} (${e.shape})`
        );
      }
      const groups = Object.entries(byGroup)
        .map(([g, items]) => `### ${g}\n- ${items.join("\n- ")}`)
        .join("\n\n");
      // En secuencia, los tipos de componente no alcanzan: un mensaje tiene
      // CLASE (llamada, retorno…) y un fragmento tiene OPERADOR, y sin esa lista
      // el agente los inventa. Es lo que se lee antes de construir (T16, #279).
      const secuencia = n.elements.some((e) => isLifelineContainer(e.type))
        ? [
            "",
            "## Mensajes de secuencia (`messageKind` en add_message)",
            ...SEQUENCE_MESSAGE_KINDS.map(
              (k) => `- \`${k}\` — ${SEQUENCE_MESSAGES[k].label}: ${SEQUENCE_MESSAGES[k].hint}`
            ),
            "",
            "## Operadores de fragmento (`op` en add_fragment)",
            ...FRAGMENT_OPS_LIST.map(
              (o) => `- \`${o}\` — ${FRAGMENT_OPS[o].label}: ${FRAGMENT_OPS[o].hint}`
            ),
            "",
            "## Cómo se construye una secuencia (#616)",
            "1. `add_container` — una línea de vida por participante, en el orden de las columnas (izquierda → derecha).",
            "2. `add_message` — cada mensaje en el orden en que ocurre (from, to, label, messageKind). NO uses add_edge: no lleva orden y los mensajes se pisan. `move_message` reordena.",
            "3. `add_fragment` — sobre las POSICIONES de los mensajes que encierra (from/to), una vez que existen.",
            "4. `validate_diagram` avisa mensajes sin orden, huecos y fragmentos fuera de la secuencia; el layout pone las líneas de vida en columnas y cada fragmento sobre su tramo.",
          ].join("\n")
        : "";
      // La punta de la arista es simbología, igual que la forma del nodo: si el
      // catálogo no la lista, el agente etiqueta "1:N" como texto y las dos
      // puntas se dibujan como una flecha cualquiera (#302).
      const relaciones = [
        "",
        "## Relaciones de arista (`relation` en add_edge/update_edge)",
        ...EDGE_RELATION_LIST.map(
          (k) => `- \`${k}\` — ${EDGE_RELATIONS[k].label}: ${EDGE_RELATIONS[k].hint}`
        ),
      ].join("\n");
      // El material de la caja se documenta acá porque esto es lo que se lee
      // ANTES de construir: una herramienta que el agente no ve, no la usa.
      const material = [
        "",
        "## Material de una caja (con qué se la construye)",
        "- `attach_element_doc` adjunta el contrato/ejemplo/decisión a un elemento (`text` o `path`).",
        "- `list_element_docs` da el ÍNDICE (nombre, tipo, tamaño); `read_element_doc` trae el texto por rango.",
        "- `search_docs` dice en qué caja, adjunto y línea aparece un término.",
      ].join("\n");
      // El presupuesto se lee ANTES de construir, igual que los tipos: un agente
      // que lo conoce parte en vistas desde el diseño; uno que lo descubre en
      // validate_diagram ya dibujó veinte cajas (#537).
      const presupuesto = n.budget
        ? [
            "",
            "## Presupuesto de complejidad (se lee de un vistazo hasta)",
            `- ${n.budget.nodos} elementos y ${n.budget.relaciones} relaciones por diagrama` +
              (n.budget.contenedores !== undefined ? `, ${n.budget.contenedores} contenedores` : "") +
              (n.budget.porContenedor !== undefined ? `, ${n.budget.porContenedor} elementos por contenedor` : "") +
              ".",
            "- Pasado eso, partí en una vista panorámica + vistas de detalle (suggest_views); validate_diagram lo avisa como PRESUPUESTO.",
          ].join("\n")
        : "";
      // El significado de las flechas (spec 027): sin la lista, el agente rotula
      // «emite» donde el reglamento dice «dispara» y nadie puede razonar con eso.
      const predicados = [
        "",
        "## Predicados (significado de una flecha; `set_edge_predicate`, detalle en `get_ontology`)",
        ...n.predicados.map((p) => `- \`${p.id}\` («${p.etiqueta}»): ${p.dominio} → ${p.rango}`),
      ].join("\n");
      return text(
        `# ${n.label}\n${n.description}\n\n${groups}${secuencia}\n${relaciones}${predicados}${presupuesto}${material}\n\n## Guía\n${n.aiGuidance}`
      );
    }
  );

  server.registerTool(
    "get_ontology",
    {
      title: "Ontología de una notación",
      description:
        "Devuelve el REGLAMENTO de una notación (spec 027): jerarquía de clases (general → rol → tipo), predicados con dominio, rango y propiedades lógicas (transitiva, inversa, simétrica) y clases disjuntas. Consultala para elegir el predicado correcto de una flecha.",
      inputSchema: { notation: NOTATION },
    },
    async ({ notation }) => text(ontologyMarkdown(notation))
  );

  // -- 1a. Consultas al conocimiento (spec 027 · US5) -----------------------------
  // Todas de LECTURA. Alcance: el diagrama activo, o con scope:"org" todos los
  // diagramas de la org resuelta (nunca otra: aislamiento de resolveOrg).

  const scopeSchema = z
    .enum(["diagram", "org"])
    .default("diagram")
    .describe('"diagram" (por defecto): el diagrama activo. "org": todos los diagramas de la organización activa, como un solo grafo.');

  async function conocimientoDelAlcance(scope: "diagram" | "org", diagramIdEntrada?: string) {
    const org = await activeOrg();
    const ids = scope === "org" ? await listModels(org) : [await activeId(diagramIdEntrada)];
    const diagramas: { id: string; model: DiagramModel }[] = [];
    for (const id of ids) {
      try {
        diagramas.push({ id, model: await loadModel(id, org) });
      } catch (e) {
        // En un barrido de la org, un archivo ilegible no tumba la consulta; el diagrama pedido sí.
        if (scope === "diagram") throw e;
      }
    }
    return conocimientoDeDiagramas(diagramas, org ?? "sin-org", scope === "org" ? await leerVinculosDe(org) : []);
  }

  const vinculosPath = (org: string | null) => path.join(PROCESSFLOW_DIR, vinculosRel(org));
  async function leerVinculosDe(org: string | null) {
    try {
      return leerVinculos(await fs.readFile(vinculosPath(org), "utf8"));
    } catch {
      return [];
    }
  }

  server.registerTool(
    "export_knowledge",
    {
      title: "Exportar el conocimiento (JSON-LD / Turtle)",
      description:
        "Devuelve el conocimiento del diagrama activo (o de la org con scope:\"org\") en un formato estándar de la web semántica: el reglamento (clases, predicados, disjunciones, alineación con schema.org) y lo dibujado, con identificadores estables. Con `inferred: true` suma lo deducido por el razonador, separado (grafo nombrado en JSON-LD, bloque declarado en Turtle). Es para otras herramientas: no se reimporta.",
      inputSchema: {
        diagramId: diagramIdSchema,
        format: z.enum(["jsonld", "turtle"]),
        inferred: z.boolean().default(false),
        scope: scopeSchema,
      },
    },
    async ({ diagramId, format, inferred, scope }) => {
      try {
        const k = await conocimientoDelAlcance(scope, diagramId);
        return text(exportarConocimiento(k, format, { deducidos: !!inferred }).contenido);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "link_elements",
    {
      title: "Vincular elementos de dos diagramas",
      description:
        "Declara que dos elementos de diagramas DISTINTOS de la org son el mismo concepto (`same_as`: el Cliente del Event Storming y la Persona Cliente del C4) o que uno implementa al otro (`realizes`: el Sistema Pagos realiza el Contexto Pagos). Se valida contra el reglamento: un `same_as` entre clases disjuntas (un sistema y una zona, un evento y un actor) se rechaza. Con el vínculo, query_knowledge/find_path/ask_competency con scope:\"org\" consultan los diagramas como un solo grafo.",
      inputSchema: {
        a: z.object({ diagram: z.string(), element: z.string().describe("Id o nombre del elemento.") }),
        b: z.object({ diagram: z.string(), element: z.string() }),
        kind: z.enum(["same_as", "realizes"]).describe("same_as = el mismo concepto; realizes = a implementa a b."),
      },
    },
    async ({ a, b, kind }) => {
      try {
        const org = await activeOrg();
        const diagramas: { id: string; model: DiagramModel }[] = [];
        for (const id of [...new Set([a.diagram, b.diagram])]) diagramas.push({ id, model: await loadModel(id, org) });
        const actuales = await leerVinculosDe(org);
        const k = conocimientoDeDiagramas(diagramas, org ?? "sin-org");
        const r = linkElements(k, actuales, org ?? "sin-org", { a, b, kind }, new Date().toISOString());
        await ensureDir(path.dirname(vinculosPath(org)));
        await fs.writeFile(vinculosPath(org), JSON.stringify(r.vinculos, null, 2), "utf8");
        const lectura = r.vinculo.tipo === "es_mismo_que" ? "es el mismo que" : "realiza";
        return text(
          `Vinculado: ${a.diagram}/${r.vinculo.a.nodo} ${lectura} ${b.diagram}/${r.vinculo.b.nodo}. Las consultas con scope:"org" ya lo usan.`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  const termino = z.string().describe("Nombre de elemento, predicado o clase (o un IRI kb:/pf:). Los nombres repetidos devuelven todas las coincidencias.");

  server.registerTool(
    "query_knowledge",
    {
      title: "Consultar el conocimiento por patrón",
      description:
        "Consulta el grafo de conocimiento (spec 027) con patrones sujeto·predicado·objeto: cada término es un nombre, un IRI o una variable `?x`; varios patrones se combinan por sus variables compartidas. Responde sobre lo DIBUJADO y lo DEDUCIDO por el razonador (subclase, inversa, transitiva…): `[[\"Pagar\",\"provoca\",\"?x\"]]` lista todo lo que Pagar termina provocando. Usala ante preguntas de relaciones o de varios saltos en vez de leer el diagrama a ojo. Sin filas = desconocido en el modelo, no falso.",
      inputSchema: {
        diagramId: diagramIdSchema,
        patterns: z.array(z.tuple([termino, termino, termino])).min(1).max(5),
        include: z.enum(["explicit", "inferred", "all"]).default("all").describe("explicit = sólo lo dibujado; inferred = sólo lo deducido."),
        scope: scopeSchema,
        limit: z.number().int().min(1).max(500).default(50),
      },
    },
    async ({ diagramId, patterns, include, scope, limit }) => {
      try {
        return text(queryKnowledge(await conocimientoDelAlcance(scope, diagramId), patterns, include, limit));
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "find_path",
    {
      title: "Camino entre elementos",
      description:
        "Caminos más cortos en el grafo de conocimiento desde un elemento (hasta otro, o a todo lo alcanzable), siguiendo las flechas. Con `predicate` sólo recorre ese predicado y sus especializaciones (`provoca` recorre dispara, activa, emite, invoca). Cuenta la cadena paso a paso («Pagar —dispara→ PagoRealizado —activa→ Facturar…») y marca los pasos deducidos.",
      inputSchema: {
        diagramId: diagramIdSchema,
        from: termino,
        to: termino.optional(),
        predicate: z.string().optional().describe("Id o nombre del predicado (p. ej. `provoca`, `depende_de`)."),
        maxHops: z.number().int().min(1).max(12).default(8),
        scope: scopeSchema,
      },
    },
    async ({ diagramId, from, to, predicate, maxHops, scope }) => {
      try {
        return text(findPath(await conocimientoDelAlcance(scope, diagramId), from, { to, predicate, maxHops }));
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "explain_fact",
    {
      title: "¿Por qué el modelo afirma esto?",
      description:
        "Explica un hecho del grafo de conocimiento: árbol de justificación con la regla del razonador y el axioma de cada paso, hasta los hechos dibujados. Sirve para verificar una deducción antes de afirmarla.",
      inputSchema: { diagramId: diagramIdSchema, subject: termino, predicate: termino, object: termino, scope: scopeSchema },
    },
    async ({ diagramId, subject, predicate, object, scope }) => {
      try {
        return text(explainFact(await conocimientoDelAlcance(scope, diagramId), subject, predicate, object));
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "ask_competency",
    {
      title: "Pregunta de competencia",
      description: `Corre una de las preguntas de competencia predefinidas de la ontología (spec 027) sobre el modelo:\n${PREGUNTAS_COMPETENCIA.map((p) => `- ${p.id}${p.parametros.length ? ` (${p.parametros.join(", ")})` : ""}: ${p.titulo}`).join("\n")}`,
      inputSchema: {
        diagramId: diagramIdSchema,
        id: z.enum(PREGUNTAS_COMPETENCIA.map((p) => p.id) as [string, ...string[]]),
        args: z.record(z.string(), z.string()).optional().describe("Parámetros por nombre, p. ej. {\"comando\":\"Pagar\"}."),
        scope: scopeSchema,
      },
    },
    async ({ diagramId, id, args, scope }) => {
      try {
        return text(askCompetency(await conocimientoDelAlcance(scope, diagramId), id, args ?? {}));
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  // -- 1a-bis. Catálogo de iconos de tecnología (spec 025) ------------------------
  server.registerTool(
    "list_icons",
    {
      title: "Buscar iconos de tecnología",
      description:
        "Busca en el catálogo de logos de tecnología (nube, infraestructura, bases de datos, lenguajes, frameworks, SaaS, genéricos…) el icono que una caja puede llevar en vez del icono de su tipo. Devuelve id, nombre y categoría; el id va en `icon` de add_node/update_element.",
      inputSchema: {
        query: z.string().optional().describe("Nombre, alias o id («postgres», «mensajería», «nube»). Sin query lista la categoría entera (o las categorías)."),
        category: z.string().optional().describe(`Una de: ${CATEGORIAS.map((c) => c.id).join(", ")}.`),
        limit: z.number().int().min(1).max(100).default(30),
      },
    },
    async ({ query, category, limit }) => {
      if (!query && !category) {
        return text(
          `Categorías del catálogo:\n${CATEGORIAS.map((c) => `- ${c.id} — ${c.label}`).join("\n")}\n\nBuscá con query (ej. "kafka", "nube") o pedí una categoría.`
        );
      }
      const r = buscarIconos(query ?? "", category);
      if (!r.length) return text(`Ningún icono coincide con "${query ?? ""}"${category ? ` en ${category}` : ""}. Probá otro nombre o un genérico (nube, servidor, base de datos…).`);
      const lineas = r.slice(0, limit).map((i) => `- \`${i.id}\` — ${i.nombre} · ${i.categoria}${i.alias.length ? ` (${i.alias.slice(0, 3).join(", ")})` : ""}`);
      return text(`${r.length} icono(s)${r.length > limit ? `, primeros ${limit}` : ""}:\n${lineas.join("\n")}`);
    }
  );

  // -- 1b. Organizaciones (agrupan diagramas y aíslan lo que ve el agente) -----

  server.registerTool(
    "list_orgs",
    {
      title: "Listar organizaciones",
      description:
        "Las organizaciones del workspace, con cuántos diagramas tiene cada una y cuál está activa. Una organización agrupa diagramas y AÍSLA lo que ves: con una activa, list_diagrams sólo muestra los suyos.",
      inputSchema: {},
    },
    async () => {
      const slugs = await listOrgSlugs();
      const orgs: OrgRef[] = [];
      for (const slug of slugs) {
        let nombre = slug;
        try {
          const meta = JSON.parse(await fs.readFile(path.join(PROCESSFLOW_DIR, orgDirRel(slug), "org.json"), "utf8"));
          if (typeof meta?.nombre === "string" && meta.nombre.trim()) nombre = meta.nombre;
        } catch {
          // Carpeta sin org.json (creada a mano): el slug alcanza como nombre.
        }
        orgs.push({ slug, nombre, diagramas: (await listModels(slug)).length });
      }
      const sinOrg = (await listModels(null)).length;
      const extra = sinOrg ? `\n\n${SIN_ORG} tiene ${sinOrg} diagrama(s) (la carpeta plana de antes de las organizaciones).` : "";
      return text(`${formatOrgList(orgs, await activeOrg())}${extra}`);
    }
  );

  server.registerTool(
    "create_org",
    {
      title: "Crear una organización",
      description:
        "Crea una organización (una carpeta propia de diagramas) y la deja FIJADA. Sirve para separar clientes o dominios: lo que se cree después vive ahí y no se mezcla con el resto.",
      inputSchema: {
        name: z.string().describe('Nombre legible: "Acme Salud".'),
        description: z.string().optional().describe("Para qué es esta organización."),
      },
    },
    async ({ name, description }) => {
      const slug = orgSlug(name);
      if (!slug) return fail(`"${name}" no deja un nombre de carpeta usable. Usá letras o dígitos, por ejemplo "Acme Salud".`);
      if ((await listOrgSlugs()).includes(slug)) {
        return fail(`Ya existe la organización "${slug}". Fijala con use_org("${slug}") en vez de crear otra.`);
      }
      await ensureDir(diagramsDirOf(slug));
      await fs.writeFile(
        path.join(PROCESSFLOW_DIR, orgDirRel(slug), "org.json"),
        JSON.stringify({ nombre: name, descripcion: description, createdAt: new Date().toISOString() }, null, 2),
        "utf8"
      );
      // Se fija sola, como create_diagram: lo normal tras crearla es trabajar ahí.
      await writeActive({ org: slug });
      return text(
        `Organización creada y FIJADA: "${slug}" (${name}). Los diagramas nuevos van a \`.processflow/${diagramsDirRel(slug)}\` y list_diagrams sólo muestra los suyos. Traé uno existente con move_diagram.`
      );
    }
  );

  server.registerTool(
    "use_org",
    {
      title: "Fijar la organización de trabajo",
      description:
        "Fija la organización sobre la que actúan las demás herramientas. Queda guardada en el workspace (sobrevive reinicios y el modo HTTP). Sin argumentos informa cuál está fijada; con `clear: true` vuelve a los diagramas sin organización.",
      inputSchema: {
        org: z.string().optional().describe("Slug a fijar (ver list_orgs)."),
        clear: z.boolean().optional().describe(`true suelta la organización y trabaja en ${SIN_ORG}.`),
      },
    },
    async ({ org, clear }) => {
      const disponibles = await listOrgSlugs();
      if (clear) {
        await writeActive({ org: null });
        return text(`Organización fijada: ninguna. Se trabaja en ${SIN_ORG} (la carpeta plana).`);
      }
      if (!org) {
        const actual = await readPinnedOrg();
        const cfg = opts.defaultOrg ? ` · configuración del servidor: "${opts.defaultOrg}"` : "";
        return text(
          `Fijada: ${actual ? `"${actual}"` : `ninguna (${SIN_ORG})`}${cfg}\nEn el workspace: ${
            disponibles.length ? disponibles.map((o) => `"${o}"`).join(", ") : "(ninguna)"
          }`
        );
      }
      if (!disponibles.includes(org)) {
        return fail(
          `No existe la organización "${org}". Las que hay: ${
            disponibles.length ? disponibles.map((o) => `"${o}"`).join(", ") : "(ninguna)"
          }. Crea una con create_org.`
        );
      }
      await writeActive({ org });
      const cuantos = (await listModels(org)).length;
      return text(`Organización fijada: "${org}" · ${cuantos} diagrama(s). Las demás herramientas ven SÓLO estos.`);
    }
  );

  server.registerTool(
    "rename_org",
    {
      title: "Renombrar una organización",
      description:
        "Cambia el nombre legible de una organización. El slug (su carpeta) NO cambia: renombrar carpetas con diagramas adentro es cómo se pierde trabajo, y el slug es lo que usan `use_org` y las rutas.",
      inputSchema: {
        org: z.string().describe("Slug de la organización (ver list_orgs)."),
        name: z.string().describe("Nombre nuevo, para leer."),
      },
    },
    async ({ org, name }) => {
      if (!(await listOrgSlugs()).includes(org)) {
        return fail(`No existe la organización "${org}". Mirá list_orgs.`);
      }
      const limpio = name.trim();
      if (!limpio) return fail("El nombre no puede quedar vacío.");
      const metaPath = path.join(PROCESSFLOW_DIR, orgDirRel(org), "org.json");
      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(await fs.readFile(metaPath, "utf8"));
      } catch {
        // Carpeta creada a mano, sin org.json: se escribe uno.
      }
      await fs.writeFile(metaPath, JSON.stringify({ ...meta, nombre: limpio }, null, 2), "utf8");
      return text(`Organización "${org}" ahora se llama "${limpio}". El slug sigue siendo "${org}".`);
    }
  );

  server.registerTool(
    "delete_org",
    {
      title: "Eliminar una organización",
      description:
        "Elimina una organización y SUELTA su contenido: los diagramas vuelven a los que no tienen organización, no se borran. Se niega si al soltarlos pisaría un diagrama con el mismo id.",
      inputSchema: {
        org: z.string().describe("Slug de la organización a eliminar."),
      },
    },
    async ({ org }) => {
      if (!(await listOrgSlugs()).includes(org)) {
        return fail(`No existe la organización "${org}". Mirá list_orgs.`);
      }
      const plan = planOrgDeletion(await listModels(org), await listModels(null));
      if (plan.conflictos.length) return fail(conflictoBorrado(org, plan.conflictos));

      if (plan.aMover.length) await ensureDir(diagramsDirOf(null));
      for (const id of plan.aMover) {
        await fs.rename(modelPathIn(org, id), modelPathIn(null, id));
      }
      await fs.rm(path.join(PROCESSFLOW_DIR, orgDirRel(org)), { recursive: true, force: true });
      // El fijado apuntaba a una carpeta que ya no está: dejarlo colgado haría fallar
      // TODA llamada siguiente con «la organización fijada ya no existe».
      if ((await readPinnedOrg()) === org) await writeActive({ org: null });
      return text(
        `Organización "${org}" eliminada. ${
          plan.aMover.length
            ? `Sus ${plan.aMover.length} diagrama(s) volvieron a ${SIN_ORG}: ${plan.aMover.join(", ")}.`
            : "No tenía diagramas."
        }`
      );
    }
  );

  server.registerTool(
    "move_diagram",
    {
      title: "Mover un diagrama de organización",
      description:
        "Mueve un diagrama en curso a otra organización (o a los diagramas sin organización). Mueve el archivo: el diagrama deja de verse desde donde estaba.",
      inputSchema: {
        diagramId: z.string().describe("Id del diagrama a mover."),
        org: z
          .string()
          .optional()
          .describe(`Organización destino. Omitila (o mandá cadena vacía) para dejarlo en ${SIN_ORG}.`),
      },
    },
    async ({ diagramId, org }) => {
      const destino = org ? org : null;
      const disponibles = await listOrgSlugs();
      if (destino && !disponibles.includes(destino)) {
        return fail(`No existe la organización "${destino}". Crea una con create_org, o mirá list_orgs.`);
      }
      // Buscar el diagrama en TODO el workspace: pedir además de dónde sale sería
      // fricción, y el agente casi nunca sabe en qué carpeta cayó.
      const grupos: (string | null)[] = [null, ...disponibles];
      let desde: string | null | undefined;
      for (const g of grupos) {
        if ((await listModels(g)).includes(diagramId)) {
          desde = g;
          break;
        }
      }
      if (desde === undefined) {
        return fail(`No existe el diagrama "${diagramId}" en ninguna organización. Mirá list_diagrams con org="*".`);
      }
      if (desde === destino) return text(`El diagrama "${diagramId}" ya está en ${nombreOrg(destino)}.`);
      if ((await listModels(destino)).includes(diagramId)) {
        return fail(
          `${nombreOrg(destino)} ya tiene un diagrama "${diagramId}". Los ids son únicos POR organización: renombrá uno de los dos antes de mover.`
        );
      }
      await ensureDir(diagramsDirOf(destino));
      await fs.rename(modelPathIn(desde, diagramId), modelPathIn(destino, diagramId));
      // El fijado apuntaba a un diagrama que ya no está donde el fijado dice.
      if ((await readPinned()) === diagramId && (await activeOrg()) !== destino) await writePinned(null);
      return text(`Diagrama "${diagramId}" movido de ${nombreOrg(desde)} a ${nombreOrg(destino)}.`);
    }
  );

  // Limpiar el workspace (#534): los diagramas de prueba y las copias de importAs
  // se acumulaban sin forma de borrarlos desde el MCP.
  server.registerTool(
    "delete_diagram",
    {
      title: "Eliminar un diagrama del workspace",
      description:
        "Elimina un diagrama del WORKSPACE del MCP por su id EXACTO (no toca proyectos ni vistas de la app: para eso están delete_project y delete_view). list_diagrams marca los candidatos: [vacío] y [copia de la vista …]. Si el mismo id existe en dos organizaciones, pedí cuál con `org`.",
      inputSchema: {
        diagramId: z.string().describe("Id EXACTO del diagrama (como lo muestra list_diagrams)."),
        org: z
          .string()
          .optional()
          .describe("Organización donde está (slug). \"\" = sin organización. Sólo hace falta si el id se repite."),
      },
    },
    async ({ diagramId, org }) => {
      const disponibles = await listOrgSlugs();
      const grupos: (string | null)[] = org === undefined ? [null, ...disponibles] : [org.trim() || null];
      const encontrados: (string | null)[] = [];
      for (const g of grupos) if ((await listModels(g)).includes(diagramId)) encontrados.push(g);
      if (!encontrados.length) {
        return fail(`No existe el diagrama "${diagramId}"${org === undefined ? "" : ` en ${nombreOrg(org.trim() || null)}`}. Mirá list_diagrams con org="*". No se borró nada.`);
      }
      if (encontrados.length > 1) {
        return fail(
          `Hay un diagrama "${diagramId}" en ${encontrados.map(nombreOrg).join(" y ")}. Pasá \`org\` para elegir cuál. No se borró nada.`
        );
      }
      const g = encontrados[0];
      let nombre = diagramId;
      try {
        nombre = (await loadModel(diagramId, g)).meta.nombre_proyecto || diagramId;
      } catch {
        /* ilegible: se borra igual, es lo que se pidió */
      }
      await fs.unlink(modelPathIn(g, diagramId));
      // Un fijado que apunta a lo que se borró sólo produce errores después.
      if ((await readPinned()) === diagramId && (await activeOrg()) === g) await writePinned(null);
      return text(`Diagrama "${diagramId}" (${nombre}) eliminado de ${nombreOrg(g)} del workspace.`);
    }
  );

  // -- 2. Ciclo de vida del diagrama ------------------------------------------

  server.registerTool(
    "create_diagram",
    {
      title: "Crear diagrama",
      description:
        "Abre un diagrama nuevo con un nombre y una notación. Devuelve su `diagramId`, que se usa en el resto de herramientas. El estado se guarda en disco (sobrevive reinicios).",
      inputSchema: {
        name: z.string().describe("Nombre del proyecto/diagrama."),
        notation: NOTATION.describe("Notación: ddd | bpmn | c4 | uml."),
        description: z.string().optional().describe("Descripción corta del dominio."),
      },
    },
    async ({ name, notation, description }) => {
      const id = await freshId(slugify(name));
      const model = emptyDiagram({
        nombre_proyecto: name,
        notation: notation as NotationId,
        descripcion: description,
      });
      const org = await activeOrg();
      await saveModel(id, model, org);
      // Se fija solo: lo normal tras crear es trabajar sobre él, y repetir el id
      // en cada llamada es la fricción que hacía que el agente se equivocara.
      await writePinned(id);
      return text(
        // Dónde quedó, siempre (#534).
        `Diagrama creado y FIJADO en ${ubicacion(org)} del workspace. diagramId="${id}", notación=${notation}. Las próximas llamadas pueden omitir \`diagramId\`; cambialo con use_diagram.\n` +
          `Siguiente: usa describe_notation("${notation}") para ver los tipos válidos, luego add_container/add_node/add_edge.`
      );
    }
  );

  server.registerTool(
    "list_diagrams",
    {
      title: "Listar diagramas",
      description:
        "Lista los diagramas en curso del workspace CON su vocabulario: notación, conteos y los nombres de sus elementos. Los nombres son lo que evita construir una segunda versión de la verdad — antes de crear \"Servicio de listas\" mirá si el workspace ya lo llama \"OFAC Screening\".",
      inputSchema: {
        names: z
          .boolean()
          .default(true)
          .describe("false para listar sólo los ids (listado corto)."),
        limit: z
          .number()
          .int()
          .positive()
          .default(40)
          .describe("Tope de nombres por diagrama; el resto se resume como «… y N más»."),
        org: z
          .string()
          .optional()
          .describe(
            'Organización a listar. Por defecto, la activa. "*" recorre TODAS: es el escape para no inventar un sinónimo de algo que ya existe en otro grupo, no una forma de trabajar sobre ellos.'
          ),
      },
    },
    async ({ names, limit, org }) => {
      // "*" no pasa por la resolución de org: es un barrido de lectura, no una sesión.
      const grupos: (string | null)[] =
        org === "*" ? [null, ...(await listOrgSlugs())] : [await activeOrg(org)];
      const pares: { org: string | null; id: string }[] = [];
      for (const g of grupos) for (const id of await listModels(g)) pares.push({ org: g, id });

      if (!pares.length) {
        return text(
          org === "*"
            ? "No hay diagramas en ninguna organización. Crea uno con create_diagram."
            : `No hay diagramas en ${nombreOrg(grupos[0])}. Crea uno con create_diagram, o mirá otras con list_orgs.`
        );
      }
      const etiqueta = (g: string | null) => (grupos.length > 1 ? `[${g ?? "sin-org"}] ` : "");
      if (!names) return text(pares.map((p) => `- ${etiqueta(p.org)}${p.id}`).join("\n"));

      const lineas: string[] = [];
      for (const { org: g, id } of pares) {
        let model: DiagramModel;
        try {
          model = await loadModel(id, g);
        } catch {
          lineas.push(`- ${etiqueta(g)}${id} (ilegible)`);
          continue;
        }
        const vocab = model.nodes.map((n) => n.nombre);
        const visibles = vocab.slice(0, limit);
        const resto = vocab.length - visibles.length;
        lineas.push(
          `- ${etiqueta(g)}${id} · ${model.meta.nombre_proyecto} · ${model.meta.notation} · ${textoConteo(contarModelo(model))}, ${model.edges.length} aristas` +
            // Lo que se puede limpiar con delete_diagram (#534).
            (marcasDiagrama(model).length ? ` · [${marcasDiagrama(model).join("; ")}]` : "") +
            (visibles.length
              ? `\n  ${visibles.join(" · ")}${resto > 0 ? ` · … y ${resto} más` : ""}`
              : "")
        );
      }
      return text(
        `${lineas.join("\n")}\n\nSi un nombre de tu diseño describe lo mismo que uno de arriba, reusá ESE nombre (o importá el diagrama con import_diagram) en vez de inventar un sinónimo.`
      );
    }
  );

  server.registerTool(
    "use_diagram",
    {
      title: "Fijar el diagrama de trabajo",
      description:
        "Fija el diagrama sobre el que actúan las demás herramientas cuando no pasás `diagramId`. Queda guardado en el workspace (sobrevive reinicios y el modo HTTP). Llamala sin argumentos para ver cuál está fijado, o con `clear: true` para soltarlo.",
      inputSchema: {
        diagramId: z
          .string()
          .optional()
          .describe("Id a fijar. Sin él, informa el fijado actual."),
        clear: z.boolean().optional().describe("true suelta el diagrama fijado."),
      },
    },
    async ({ diagramId, clear }) => {
      if (clear) {
        await writePinned(null);
        return text("Diagrama fijado: ninguno. Las llamadas vuelven a necesitar `diagramId` (salvo que haya uno solo en el workspace).");
      }
      const existentes = await listModels();
      if (!diagramId) {
        const actual = await readPinned();
        const cfg = opts.defaultDiagramId ? ` · configuración del servidor: "${opts.defaultDiagramId}"` : "";
        return text(
          `Fijado: ${actual ? `"${actual}"` : "ninguno"}${cfg}\nEn el workspace: ${
            existentes.length ? existentes.map((d) => `"${d}"`).join(", ") : "(ninguno)"
          }`
        );
      }
      if (!existentes.includes(diagramId)) {
        return fail(
          `No existe el diagrama "${diagramId}". En el workspace hay: ${
            existentes.length ? existentes.map((d) => `"${d}"`).join(", ") : "(ninguno)"
          }.`
        );
      }
      await writePinned(diagramId);
      const model = await loadModel(diagramId);
      return text(
        `Diagrama fijado: "${diagramId}" (${model.meta.nombre_proyecto}, ${model.meta.notation}). Las próximas llamadas pueden omitir \`diagramId\`.`
      );
    }
  );

  server.registerTool(
    "get_diagram",
    {
      title: "Ver diagrama",
      description:
        "Devuelve un resumen del diagrama (conteos, errores/avisos) y su vista previa Mermaid.",
      inputSchema: { diagramId: diagramIdSchema },
    },
    async ({ diagramId: diagramIdEntrada }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      // Mermaid no admite guiones en un id, así que el dibujo los cambia. Si el
      // agente copia de ahí, llama a un id que no existe: se declara la
      // equivalencia junto al diagrama (issue #149).
      const distintos = idsQueCambian(model);
      const aviso = distintos.length
        ? `\n\n⚠️ En el dibujo estos ids salen con guiones bajos; para llamar a las herramientas usá el id REAL (la izquierda):\n${distintos
            .map((d) => `- ${d.real}  (en el Mermaid: ${d.mermaid})`)
            .join("\n")}`
        : "";
      return text(
        `${summarize(diagramId, model)}\n\n\`\`\`mermaid\n${toMermaid(model)}\n\`\`\`${aviso}`
      );
    }
  );

  // -- 3. Construcción ---------------------------------------------------------

  server.registerTool(
    "add_container",
    {
      title: "Añadir contenedor",
      description:
        "Añade un contenedor (Agregado, Contexto Delimitado, Pool, Carril, Límite de Sistema, Paquete, …). Devuelve su nombre para usarlo como `container` de los nodos hijos. Los contenedores NO se anidan: la profundidad se modela con VISTAS enlazadas por viewRef (ADR 0002).",
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z.string().describe("Nombre del contenedor (también su clave como padre)."),
        type: z.string().describe("Tipo contenedor válido de la notación (ver describe_notation)."),
        description: z.string().optional(),
        estado: estadoSchema,
        container: z
          .string()
          .optional()
          .describe(
            "NO soportado: un contenedor no cuelga de otro (el formato es de un nivel, ADR 0002). Para el nivel de abajo creá otra vista y enlazala con viewRef. Está declarado para poder explicarlo cuando lo intentes."
          ),
        source: z.string().optional().describe(FUENTE_DEL_ELEMENTO),
        metadata: metadataSchema.describe(
            "Referencias y datos externos de la caja: DÓNDE VIVE de verdad. Es lo que conecta el diagrama con los artefactos reales — repositorio del componente, wiki que lo explica, tablero, equipo dueño, SLA— y lo que permite ir del diagrama al código en un clic; sin esto el modelo es una foto. Distinto de `source`: la cita dice de dónde SALIÓ el elemento en la documentación, el metadato dónde VIVE. Una clave repetida reemplaza su valor. Sólo las urls http(s) se vuelven enlace en la app. Ejemplo: [{clave:\"repo\", valor:\"https://github.com/acme/pagos-svc\", tipo:\"url\"}, {clave:\"puerto\", valor:\"8080\", tipo:\"numero\"}, {clave:\"owner\", valor:\"Equipo Pagos\", tipo:\"texto\"}]. CLAVES CANÓNICAS (usá estas, no sinónimos): " + PROPIEDADES_CANONICAS.map((p) => `${p.clave} (${p.tipo}, ${p.obligatoria ? "OBLIGATORIA en " : ""}${p.aplicaA})`).join(" · ") + ". Pedí las propiedades SEGÚN el elemento: un servicio desplegable (Contenedor, Componente, Nodo) NO pasa validate_diagram sin `repo` y `puerto`; un almacén (Base de Datos) sólo debe `puerto` y se describe con `motor`, `esquema`, `respaldo` — no tiene repositorio. Si todavía no se sabe, poné el valor \"" + VALOR_PENDIENTE + "\"."
          ),
      },
    },
    async ({ diagramId: diagramIdEntrada, name, type, description, estado, container, source, metadata }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const r = addContainer(model, {
          nombre: name,
          tipo_elemento: type,
          descripcion: description,
          estado_comparativo: estado as Estado | undefined,
          container,
          source,
          metadata,
        });
        await saveModel(diagramId, r.model);
        return text(`Contenedor "${name}" añadido (id=${r.id}). Úsalo como container="${name}".`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "add_node",
    {
      title: "Añadir nodo",
      description:
        "Añade un nodo (Comando, Evento, Tarea, Clase, …). Si indicas `container` (nombre de un contenedor existente) el nodo queda dentro de él. Devuelve el `id` del nodo (para conectarlo con add_edge).",
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z.string(),
        type: z.string().describe("Tipo NO contenedor válido de la notación."),
        container: z.string().optional().describe("Nombre de un contenedor existente."),
        description: z.string().optional().describe(DESCRIPCION_DEL_ELEMENTO),
        estado: estadoSchema,
        tags: z.array(z.string()).optional().describe("Etiquetas de tecnología."),
        icon: z
          .string()
          .optional()
          .describe("Icono de TECNOLOGÍA del catálogo (id de list_icons: `si-postgresql`, `dv-slack`, `lu-Cloud`). Se dibuja en la caja en vez del icono del tipo; un id desconocido no entra y validate_diagram lo avisa."),
        id: z.string().optional().describe("Id explícito (por defecto se deriva del nombre)."),
        source: z.string().optional().describe(FUENTE_DEL_ELEMENTO),
        columns: columnsSchema.describe(
            "Columnas, SÓLO para los tipos que se dibujan como caja de tabla (MER físico: `Tabla Relacional`). De ellas salen los compartimentos que muestra la caja: «column» son las filas, y «FK», «index» y «PK» se DEDUCEN de sus marcas — no se declaran aparte. Ejemplo: [{nombre:\"id\", tipo:\"integer\", pk:true}, {nombre:\"servicio_id\", tipo:\"integer\", fk:true, referencia:\"servicio.id\", indice:true}, {nombre:\"nombre\", tipo:\"varchar(50)\"}]. Una tabla sin `pk` pasa validate_diagram con AVISO; una FK sin `referencia` es error."
          ),
        metadata: metadataSchema.describe(
            "Referencias y datos externos de la caja: DÓNDE VIVE de verdad. Es lo que conecta el diagrama con los artefactos reales — repositorio del componente, wiki que lo explica, tablero, equipo dueño, SLA— y lo que permite ir del diagrama al código en un clic; sin esto el modelo es una foto. Distinto de `source`: la cita dice de dónde SALIÓ el elemento en la documentación, el metadato dónde VIVE. Una clave repetida reemplaza su valor. Sólo las urls http(s) se vuelven enlace en la app. Ejemplo: [{clave:\"repo\", valor:\"https://github.com/acme/pagos-svc\", tipo:\"url\"}, {clave:\"puerto\", valor:\"8080\", tipo:\"numero\"}, {clave:\"owner\", valor:\"Equipo Pagos\", tipo:\"texto\"}]. CLAVES CANÓNICAS (usá estas, no sinónimos): " + PROPIEDADES_CANONICAS.map((p) => `${p.clave} (${p.tipo}, ${p.obligatoria ? "OBLIGATORIA en " : ""}${p.aplicaA})`).join(" · ") + ". Pedí las propiedades SEGÚN el elemento: un servicio desplegable (Contenedor, Componente, Nodo) NO pasa validate_diagram sin `repo` y `puerto`; un almacén (Base de Datos) sólo debe `puerto` y se describe con `motor`, `esquema`, `respaldo` — no tiene repositorio. Si todavía no se sabe, poné el valor \"" + VALOR_PENDIENTE + "\"."
          ),
      },
    },
    async ({ diagramId: diagramIdEntrada, name, type, container, description, estado, tags, icon, id, source, metadata, columns }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      // Se guarda y se valida el MISMO valor (recortado): «" si-x "» no puede
      // entrar válido y avisar a la vez que no está en el catálogo.
      const iconoLimpio = icon?.trim() || undefined;
      try {
        const r = addNode(model, {
          id,
          nombre: name,
          tipo_elemento: type,
          container,
          descripcion: description,
          estado_comparativo: estado as Estado | undefined,
          tags_tecnologia: tags,
          icono: iconoLimpio,
          source,
          metadata,
          columnas: columns,
        });
        await saveModel(diagramId, r.model);
        if (iconoLimpio && !esIconoValido(iconoLimpio)) {
          return text(`Nodo "${name}" añadido (id=${r.id}), pero el icono "${iconoLimpio}" no está en el catálogo: se dibuja el icono del tipo. Buscá uno con list_icons.`);
        }
        return text(`Nodo "${name}" añadido (id=${r.id}).`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "add_message",
    {
      title: "Añadir mensaje de secuencia",
      description:
        "Añade un MENSAJE a una secuencia UML: una flecha entre dos líneas de vida con su lugar en el TIEMPO. Es la única forma de construir una secuencia por herramientas: add_edge no lleva orden y los mensajes salen a la misma altura. Flujo: add_container (una línea de vida por participante, en el orden de las columnas) → add_message (en el orden en que ocurren) → add_fragment (sobre las posiciones de los mensajes). Sin `position` va al final; con ella se inserta ahí y los demás se corren.",
      inputSchema: {
        diagramId: diagramIdSchema,
        from: z.string().describe("Id de la línea de vida que envía."),
        to: z.string().describe("Id de la línea de vida que recibe (puede ser la misma: auto-mensaje)."),
        label: z.string().optional().describe("Qué se envía: `crearCotización(datos)`, `200 OK`."),
        messageKind: z
          .enum(SEQUENCE_MESSAGE_KINDS as [SequenceMessageKind, ...SequenceMessageKind[]])
          .optional()
          .describe(
            `Clase de mensaje (por defecto \`sync\`): ${SEQUENCE_MESSAGE_KINDS.map((k) => `\`${k}\` ${SEQUENCE_MESSAGES[k].label}`).join(" · ")}.`
          ),
        position: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Lugar en la secuencia (1 = el primero). Sin ella, al final."),
      },
    },
    async ({ diagramId: diagramIdEntrada, from, to, label, messageKind, position }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = addMessage(model, {
          fuente: from,
          destino: to,
          descripcion: label,
          messageKind,
          posicion: position,
        });
        await saveModel(diagramId, next);
        const nuevo = position ? Math.min(position, next.edges.length) : next.edges.length;
        const noLineas = [from, to].filter((id) => {
          const n = next.nodes.find((x) => x.id === id || x.nombre === id);
          return n && !isLifelineContainer(n.tipo_elemento);
        });
        const aviso = noLineas.length
          ? ` Ojo: ${noLineas.join(", ")} no es línea de vida; en una secuencia los participantes se crean con add_container y un tipo de línea de vida (describe_notation).`
          : "";
        return text(`Mensaje ${from} → ${to} añadido en la posición ${nuevo} de ${next.edges.length}.${aviso}`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "move_message",
    {
      title: "Reordenar mensaje de secuencia",
      description:
        "Mueve el mensaje que está en la posición `from` a la posición `to` de la secuencia; los demás conservan su orden relativo y se renumeran sin huecos. Es como se corrige una interacción mal narrada sin borrar y rehacer. Los fragmentos siguen apuntando a posiciones: revisalos con validate_diagram después de mover.",
      inputSchema: {
        diagramId: diagramIdSchema,
        from: z.number().int().positive().describe("Posición actual del mensaje (1 = el primero)."),
        to: z.number().int().positive().describe("Posición a la que va."),
      },
    },
    async ({ diagramId: diagramIdEntrada, from, to }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = reorderMessage(model, from, to);
        await saveModel(diagramId, next);
        return text(`Mensaje ${from} movido a la posición ${Math.min(to, next.edges.length)}.`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "add_fragment",
    {
      title: "Añadir fragmento combinado",
      description:
        "Encierra un tramo de una secuencia UML en un fragmento combinado: loop (repetición), alt (alternativa), opt (opcional) o par (paralelo). `from`/`to` son POSICIONES de mensaje (1 = el primero), ambas inclusive: el fragmento abarca un tramo del TIEMPO, no un rectángulo. Se agrega DESPUÉS de los mensajes (add_message): sin mensajes no hay tramo que encerrar. La condición se dibuja entre corchetes al lado del operador. Consultá describe_notation(\"uml\") para ver los operadores.",
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z.string().describe("Nombre del fragmento; si no hay `guard`, se usa como condición."),
        type: z.string().describe("Tipo contenedor de fragmento de la notación."),
        op: z.string().describe(`Operador: ${FRAGMENT_OPS_LIST.join(" | ")}.`),
        from: z.number().int().positive().describe("Posición del primer mensaje que encierra."),
        to: z.number().int().positive().describe("Posición del último mensaje que encierra."),
        guard: z.string().optional().describe("Condición bajo la que ocurre lo que encierra."),
      },
    },
    async ({ diagramId: diagramIdEntrada, name, type, op, from, to, guard }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const r = addFragment(model, {
          nombre: name,
          tipo_elemento: type,
          op: op as FragmentOp,
          desde: from,
          hasta: to,
          guarda: guard,
        });
        await saveModel(diagramId, r.model);
        return text(`Fragmento "${name}" (${op}) añadido sobre los mensajes ${from}–${to} (id=${r.id}).`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "add_edge",
    {
      title: "Conectar nodos",
      description:
        "Crea una arista entre dos elementos (por id). El clasificador la ubica sola: interna al contenedor, política entre contenedores o del big picture.",
      inputSchema: {
        diagramId: diagramIdSchema,
        from: z.string().describe("Id del elemento origen."),
        to: z.string().describe("Id del elemento destino."),
        label: z.string().optional().describe("Etiqueta de la relación (ej. 'dispara', 'usa [HTTPS]')."),
        arrow: z.enum(["end", "both", "none"]).optional(),
        dashed: z
          .boolean()
          .optional()
          .describe(
            "Línea discontinua. En un diagrama de secuencia UML marca un MENSAJE DE RETORNO (respuesta); las llamadas síncronas van sólidas."
          ),
        relation: relationSchema,
      },
    },
    async ({ diagramId: diagramIdEntrada, from, to, label, arrow, dashed, relation }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = addEdge(model, {
          fuente: from,
          destino: to,
          descripcion: label,
          arrow,
          dashed,
          relation,
        });
        await saveModel(diagramId, next);
        return text(`Arista ${from} → ${to} añadida.`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "update_element",
    {
      title: "Corregir un elemento",
      description:
        "Cambia nombre, descripción, ESTADO (existente/modificado/nuevo), cita de la fuente, tags o METADATOS (repositorio, wiki, dueño) de un elemento existente SIN perder su id ni sus relaciones. Es la herramienta para arreglar lo que reporta validate_diagram (nombres que el lienzo recorta, elementos sin fuente) en vez de borrar y recrear. Renombrar un contenedor arrastra a sus hijos.",
      inputSchema: {
        diagramId: diagramIdSchema,
        id: z.string().describe("Id del elemento (nodo o contenedor)."),
        name: z.string().optional().describe("Nombre nuevo (corto: el lienzo recorta)."),
        type: z
          .string()
          .optional()
          .describe(
            "Tipo nuevo, de la MISMA familia (nodo→nodo, contenedor→contenedor). Para reclasificar: un Carril que en realidad es un participante independiente pasa a Pool."
          ),
        description: z.string().optional().describe(DESCRIPCION_DEL_ELEMENTO),
        estado: estadoSchema,
        source: z.string().optional().describe(FUENTE_DEL_ELEMENTO),
        tags: z.array(z.string()).optional(),
        icon: z
          .string()
          .optional()
          .describe("Icono de tecnología del catálogo (id de list_icons). Cadena vacía para quitarlo."),
        metadata: metadataSchema.describe(
            "Referencias y datos externos de la caja: DÓNDE VIVE de verdad. Es lo que conecta el diagrama con los artefactos reales — repositorio del componente, wiki que lo explica, tablero, equipo dueño, SLA— y lo que permite ir del diagrama al código en un clic; sin esto el modelo es una foto. Distinto de `source`: la cita dice de dónde SALIÓ el elemento en la documentación, el metadato dónde VIVE. Una clave repetida reemplaza su valor. Sólo las urls http(s) se vuelven enlace en la app. Ejemplo: [{clave:\"repo\", valor:\"https://github.com/acme/pagos-svc\", tipo:\"url\"}, {clave:\"puerto\", valor:\"8080\", tipo:\"numero\"}, {clave:\"owner\", valor:\"Equipo Pagos\", tipo:\"texto\"}]. CLAVES CANÓNICAS (usá estas, no sinónimos): " + PROPIEDADES_CANONICAS.map((p) => `${p.clave} (${p.tipo}, ${p.obligatoria ? "OBLIGATORIA en " : ""}${p.aplicaA})`).join(" · ") + ". Pedí las propiedades SEGÚN el elemento: un servicio desplegable (Contenedor, Componente, Nodo) NO pasa validate_diagram sin `repo` y `puerto`; un almacén (Base de Datos) sólo debe `puerto` y se describe con `motor`, `esquema`, `respaldo` — no tiene repositorio. Si todavía no se sabe, poné el valor \"" + VALOR_PENDIENTE + "\"."
          ),
        columns: columnsSchema.describe(
            "Columnas nuevas de una caja de tabla. REEMPLAZA la lista completa (a diferencia de `metadata`, que va por clave): el orden de las filas es parte del modelo, así que se manda entero."
          ),
        metadataRemove: z
          .array(z.string())
          .optional()
          .describe(
            "Claves de metadatos a BORRAR. Va aparte de `metadata` —que agrega o reemplaza por clave— para que sumar una referencia no obligue a reenviar las que ya estaban."
          ),
      },
    },
    async ({ diagramId: diagramIdEntrada, id, name, type, description, estado, source, tags, icon, metadata, metadataRemove, columns }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const iconoLimpio = icon?.trim() || undefined;
      try {
        const next = updateNode(model, id, {
          ...(name !== undefined ? { nombre: name } : {}),
          ...(type !== undefined ? { tipo_elemento: type } : {}),
          ...(description !== undefined ? { descripcion: description } : {}),
          ...(estado !== undefined ? { estado_comparativo: estado as Estado } : {}),
          ...(source !== undefined ? { source } : {}),
          ...(tags !== undefined ? { tags_tecnologia: tags } : {}),
          ...(icon !== undefined ? { icono: iconoLimpio } : {}),
          ...(metadata !== undefined ? { metadata } : {}),
          ...(metadataRemove !== undefined ? { metadataRemove } : {}),
          ...(columns !== undefined ? { columnas: columns } : {}),
        });
        await saveModel(diagramId, next);
        if (iconoLimpio && !esIconoValido(iconoLimpio)) {
          return text(
            `Elemento "${id}" actualizado, pero el icono "${iconoLimpio}" no está en el catálogo: se dibuja el icono del tipo. Buscá uno con list_icons.`
          );
        }
        const n = next.nodes.find((x) => x.id === id)!;
        return text(`Elemento "${id}" actualizado: "${n.nombre}" (${n.tipo_elemento}).`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Especificaciones de elemento (#190). Lo que DECIDEN vive en
  // `src/lib/mcp/element-spec-tools.ts` (puro y con cobertura); acá se orquesta.
  // ---------------------------------------------------------------------------

  const escenarioSchema = z.object({
    given: z.string().describe("Estado inicial."),
    when: z.string().describe("La acción."),
    then: z.string().describe("El resultado esperado."),
  });

  const specSchema = z.object({
    featureName: z.string().optional().describe("Nombre corto de la funcionalidad."),
    status: z
      .enum(["borrador", "revision", "aprobada", "obsoleta"])
      .optional()
      .describe("Estado de la especificación. Por defecto `borrador`."),
    input: z.string().optional().describe("Lo que se pidió, con las palabras con las que se pidió."),
    stories: z
      .array(
        z.object({
          tipo: z
            .enum(["entrada", "salida"])
            .describe("El paso ES una entrada (una caja llama a este elemento) o una salida (este elemento llama a otra)."),
          ref: z.string().describe("Id del nodo del otro extremo de la conexión (debe existir en el diagrama)."),
          hace: z.string().optional().describe("Qué hace esta entrada/salida."),
          detalle: z.array(z.string()).optional().describe("Más detalle de la conexión (líneas libres)."),
          escenarios: z.array(escenarioSchema).optional(),
        })
      )
      .optional()
      .describe(
        "Flujo: lista PLANA y EN ORDEN de pasos (la posición es el número de paso). Cada paso es una entrada o una salida a un nodo (por id), con qué hace y cómo se verifica con escenarios."
      ),
    edgeCases: z.array(z.string()).optional().describe("Qué pasa en el borde."),
    requirements: z
      .array(
        z.object({
          texto: z.string().describe("«El sistema MUST …» — verificable y sin tecnología."),
          needsClarification: z
            .boolean()
            .optional()
            .describe("true → está escrito pero falta decidir algo. NO lo inventes: márcalo."),
        })
      )
      .optional(),
    entities: z.array(z.object({ nombre: z.string(), descripcion: z.string().optional() })).optional(),
    criteria: z
      .array(z.object({ texto: z.string().describe("Medida verificable, con número.") }))
      .optional(),
  });

  server.registerTool(
    "set_element_spec",
    {
      title: "Escribir la especificación de un elemento",
      description:
        "Escribe QUÉ DEBE HACER una caja y CÓMO SE VERIFICA (es acá y no en la descripción donde va el detalle): un flujo de pasos donde cada paso es una entrada o una salida a un nodo (por id, con qué hace) y sus escenarios Given/When/Then, casos límite, requisitos funcionales, entidades clave y criterios de éxito medibles. Es el contrato del elemento y se ve en su ficha dentro de la app, en el tab «Spec». Por defecto REEMPLAZA la especificación anterior; con `merge: true` la COMPLETA sin pisar lo que ya había (es lo que conviene para ir llenando el contrato caja por caja). Una especificación vacía borra la que hubiera. Lo que no decida la fuente NO se inventa: se marca `needsClarification`.",
      inputSchema: {
        diagramId: diagramIdSchema,
        id: z.string().describe("Id del elemento (nodo o contenedor)."),
        spec: specSchema.describe("La especificación (completa, o el parche si `merge` es true)."),
        merge: z
          .boolean()
          .optional()
          .describe(
            "`true` = PARCHE: lo que mandás pisa (nombre, estado, entrada) o se SUMA (pasos, requisitos, criterios, entidades, casos límite) y lo que no mandás se conserva. Un ítem con el mismo texto (o un paso con el mismo título) se reemplaza en su sitio, así reintentar no duplica ni renumera los FR-00N. Usalo para COMPLETAR una spec sin releerla entera ni pisar lo que escribió una persona; sin `merge` la spec se reemplaza."
          ),
      },
    },
    async ({ diagramId: diagramIdEntrada, id, spec, merge }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = setElementSpec(model, id, spec, merge === true);
        await saveModel(diagramId, next);
        const guardada = next.nodes.find((n) => n.id === id)?.spec;
        if (!guardada)
          return text(
            merge
              ? `El parche de "${id}" no traía nada: la especificación quedó como estaba.`
              : `Especificación de "${id}" borrada (llegó vacía).`
          );
        return text(
          `Especificación de "${id}" guardada: ${guardada.stories.length} paso(s), ${guardada.requirements.length} requisito(s), ${guardada.criteria.length} criterio(s).`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "get_element_spec",
    {
      title: "Leer la especificación de un elemento",
      description:
        "Devuelve la especificación de un elemento tal como está guardada (JSON). Úsala antes de set_element_spec para no pisar lo que ya escribió una persona en la ficha.",
      inputSchema: { diagramId: diagramIdSchema, id: z.string() },
    },
    async ({ diagramId: diagramIdEntrada, id }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const spec = getElementSpec(model, id);
        // El ÍNDICE del material va siempre, con spec o sin ella: sin él, el
        // agente externo no sabe que hay algo que pedir y construye contra la
        // descripción. El contenido no sale de acá (read_element_doc).
        const idx = docsIndex(model, id);
        const adjuntos = idx.includes("no tiene material") ? "" : `\n\nAdjuntos (pedilos con read_element_doc):\n${idx}`;
        if (!spec)
          return text(`El elemento "${id}" todavía no tiene especificación.${adjuntos}`);
        return text(`${JSON.stringify(spec, null, 2)}${adjuntos}`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "spec_to_markdown",
    {
      title: "Especificación en markdown",
      description:
        "Devuelve la especificación con la forma de la plantilla (Feature Specification: user stories, requisitos FR-00N, criterios SC-00N), lista para pegar en una issue o en un PR. Sin `id` devuelve la de TODO el diagrama, una sección por elemento.",
      inputSchema: {
        diagramId: diagramIdSchema,
        id: z.string().optional().describe("Id del elemento. Omitido → todo el diagrama."),
      },
    },
    async ({ diagramId: diagramIdEntrada, id }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const md = specMarkdown(model, id);
        if (!md.trim())
          return text(
            id
              ? `El elemento "${id}" no tiene especificación que exportar.`
              : "Ningún elemento del diagrama tiene especificación todavía."
          );
        return text(md);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "review_specs",
    {
      title: "Qué falta en las especificaciones",
      description:
        "Reporte de las especificaciones del diagrama: qué elementos no tienen, cuáles tienen requisitos sin ningún criterio de éxito con el que verificarlos, cuáles tienen pasos sin escenarios o con flujo roto (entrada/salida a una caja que ya no existe) y qué quedó marcado como «necesita aclaración». No bloquea nada: es la lista de lo que hay que terminar antes de que el diagrama llegue a quien construye.",
      inputSchema: { diagramId: diagramIdSchema },
    },
    async ({ diagramId: diagramIdEntrada }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      return text(specReport(model).markdown);
    }
  );

  server.registerTool(
    "update_edge",
    {
      title: "Corregir una relación",
      description:
        "Cambia la etiqueta o el estilo de una relación existente (por sus extremos). Úsala para acortar etiquetas largas —se dibujan sueltas sobre la línea y tapan los nodos vecinos— dejando el detalle en la descripción de los elementos que conecta.",
      inputSchema: {
        diagramId: diagramIdSchema,
        from: z.string(),
        to: z.string(),
        label: z.string().optional().describe("Etiqueta nueva, corta: verbo + [tecnología]."),
        dashed: z.boolean().optional(),
        arrow: z.enum(["end", "both", "none"]).optional(),
        relation: relationSchema,
      },
    },
    async ({ diagramId: diagramIdEntrada, from, to, label, dashed, arrow, relation }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = updateEdge(model, from, to, {
          ...(label !== undefined ? { descripcion: label } : {}),
          ...(dashed !== undefined ? { dashed } : {}),
          ...(arrow !== undefined ? { arrow } : {}),
          ...(relation !== undefined ? { relation } : {}),
        });
        await saveModel(diagramId, next);
        return text(`Relación ${from} → ${to} actualizada.`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "set_edge_predicate",
    {
      title: "Fijar el significado de una relación",
      description:
        "Fija el PREDICADO canónico de una relación existente (por sus extremos): lo que la flecha significa para la ontología, independiente de su etiqueta visible. Debe ser un predicado de la notación que admita esos tipos (dominio/rango); si no, se rechaza con los compatibles. `predicate: null` lo quita (vuelve a proponerse solo). Los predicados se listan en describe_notation y get_ontology.",
      inputSchema: {
        diagramId: diagramIdSchema,
        from: z.string(),
        to: z.string(),
        predicate: z.string().nullable().describe("Id del predicado (p. ej. `dispara`), o null para quitarlo."),
      },
    },
    async ({ diagramId: diagramIdEntrada, from, to, predicate }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const { model: next } = setEdgePredicate(model, from, to, predicate);
        await saveModel(diagramId, next);
        return text(
          predicate
            ? `Relación ${from} → ${to}: significa «${predicate}».`
            : `Relación ${from} → ${to}: predicado quitado (se propondrá desde la etiqueta).`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "remove_edge",
    {
      title: "Eliminar una relación",
      description:
        "Borra UNA relación por sus extremos, sin tocar los elementos. Para reconectar: p. ej. una Política que apunta directo a un Evento se corrige quitando ese atajo y pasando por el Comando que dispara.",
      inputSchema: { diagramId: diagramIdSchema, from: z.string(), to: z.string() },
    },
    async ({ diagramId: diagramIdEntrada, from, to }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        await saveModel(diagramId, removeEdge(model, from, to));
        return text(`Relación ${from} → ${to} eliminada.`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "remove_element",
    {
      title: "Eliminar elemento",
      description:
        "Elimina un nodo o contenedor por id y las aristas que lo tocan. Los hijos de un contenedor borrado quedan sueltos.",
      inputSchema: { diagramId: diagramIdSchema, id: z.string() },
    },
    async ({ diagramId: diagramIdEntrada, id }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        // El error viaja como respuesta de la herramienta, no como excepción:
        // el agente tiene que poder LEER que ese id no existía (issue #149).
        await saveModel(diagramId, removeNode(model, id));
      } catch (e: any) {
        return fail(e.message);
      }
      return text(`Elemento "${id}" eliminado.`);
    }
  );

  // -- 4. Revisión --------------------------------------------------------------

  server.registerTool(
    "validate_diagram",
    {
      title: "Validar diagrama",
      description:
        "Dos revisiones en una: VALIDEZ (tipos, ids duplicados, aristas colgantes, nodos aislados que el lienzo descartaría) y CALIDAD DE MODELADO por notación (¿hay inicio y fin?, ¿cada rama de la decisión dice su condición?, ¿la cadena Comando→Evento existe?, ¿las relaciones C4 declaran tecnología?, ¿los nombres caben en el lienzo?). Los errores y los hallazgos `grave` se corrigen antes de exportar.",
      inputSchema: { diagramId: diagramIdSchema },
    },
    async ({ diagramId: diagramIdEntrada }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const v = validate(model);
      const findings = qualityFindings(model);
      const graves = findings.filter((f) => f.level === "grave").length;
      const parts = [
        v.ok
          ? graves
            ? `⚠️ Importable, pero con ${graves} hallazgo(s) grave(s) de modelado.`
            : "✅ Válido y bien modelado."
          : "❌ Con errores de validez.",
      ];
      if (v.errors.length) parts.push("Errores (rompen la importación):\n- " + v.errors.join("\n- "));
      if (v.warnings.length) parts.push("Avisos de validez:\n- " + v.warnings.join("\n- "));
      parts.push("Calidad de modelado:\n" + formatFindings(findings));
      return text(parts.join("\n\n"));
    }
  );

  server.registerTool(
    "review_diagram",
    {
      title: "Paquete de revisión humana",
      description:
        "Devuelve el artefacto que el HUMANO revisa antes de que el diagrama entre a la app, siempre con la misma estructura: 1) la historia en Mermaid, 2) tabla «elemento ← fuente» agrupada por contenedor, 3) decisiones tomadas y lo que quedó pendiente en la fuente, 4) hallazgos de validez y calidad, 5) veredicto. Muéstralo al usuario y espera su aprobación: con veredicto ❌ no exportes.",
      inputSchema: {
        diagramId: diagramIdSchema,
        sourceLabel: z
          .string()
          .optional()
          .describe("Cómo se llama el material revisado (\"PRD Aurora v3\", \"repo backend\")."),
      },
    },
    async ({ diagramId: diagramIdEntrada, sourceLabel }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const packet = reviewPacket(model, sourceLabel);
      return text(packet.markdown);
    }
  );

  server.registerTool(
    "suggest_views",
    {
      title: "Sugerir el conjunto de vistas",
      description: `Mira el modelo (roles de sus elementos y tamaño) y propone el conjunto de vistas ideal: CORTES cuando pasa el tamaño legible (~${MAX_NODES} elementos) y COMPLEMENTOS cuando el material sostiene otra mirada (paisaje de sistemas, proceso operativo, visión de dominio). Úsala antes de exportar un diagrama grande: una vista ilegible no se revisa.`,
      inputSchema: { diagramId: diagramIdSchema },
    },
    async ({ diagramId: diagramIdEntrada }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      return text(formatViewPlan(suggestViews(model)));
    }
  );

  // -- 4b. Ambigüedades: lo que la fuente no cierra ------------------------------

  server.registerTool(
    "record_ambiguity",
    {
      title: "Registrar ambigüedad",
      description:
        "Registra en el diagrama una decisión de diseño que la FUENTE no cierra (alternativas sin decidir, contradicciones, vacíos que cambian la topología). Registra primero y pregunta TODO junto en una sola ronda. Lo que quede sin resolver viaja al humano en las notas del proyecto y en review_diagram: declarado, no inventado.",
      inputSchema: {
        diagramId: diagramIdSchema,
        question: z.string().describe("La duda, tal como se le preguntaría al usuario."),
        options: z
          .array(z.string())
          .optional()
          .describe("Alternativas con el nombre que les da la fuente."),
        affects: z.string().optional().describe("Qué parte del diagrama cambia según la respuesta."),
        source: z.string().optional().describe("Cita de dónde nace la duda."),
      },
    },
    async ({ diagramId: diagramIdEntrada, question, options, affects, source }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const r = recordAmbiguity(model, { pregunta: question, opciones: options, afecta: affects, source });
      await saveModel(diagramId, r.model);
      return text(
        `Ambigüedad registrada (id="${r.id}"). Pendientes: ${pendingAmbiguities(r.model).length}. Ciérrala con resolve_ambiguity cuando el usuario responda.`
      );
    }
  );

  // -- 4c. Documentos fuente: la evidencia viaja con el diagrama (feature 012) ---

  server.registerTool(
    "attach_source",
    {
      title: "Adjuntar un documento fuente",
      description:
        `Guarda DENTRO del diagrama el texto del documento del que sale el modelo (el .md, el PRD, el acta). Es lo que convierte la cita de una caja en evidencia: la app no tiene tu sistema de archivos, así que \`source: "docs/pagos.md:36"\` sin el documento adjunto es un puntero a algo que nadie puede abrir —ni el humano que revisa ni el agente de la app, que contestará con el resumen de la descripción. Adjuntá el documento ANTES de citar sus líneas, con el MISMO nombre con el que vas a citarlo. Reemplaza por nombre (volver a analizar no deja dos versiones). Tope: ${MAX_DOCS} documentos de ${MAX_DOC_CHARS} caracteres; lo que pase se recorta y se avisa.`,
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z
          .string()
          .describe('Nombre con el que se cita, idealmente la ruta ("docs/contratos/07-pagos.md").'),
        text: z.string().describe("El texto del documento (el agente externo ya lo leyó)."),
        origin: z.string().optional().describe('De dónde salió, para el humano ("PDF del cliente").'),
      },
    },
    async ({ diagramId: diagramIdEntrada, name, text: contenido, origin }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const sources = attachSourceDoc(model.sources ?? [], {
          nombre: name,
          texto: contenido,
          origen: origin,
        });
        await saveModel(diagramId, { ...model, sources });
        const doc = sources.find((d) => d.nombre === name.trim())!;
        return text(
          `Documento "${doc.nombre}" adjunto (${doc.texto.split("\n").length} líneas${
            doc.truncado ? `, RECORTADO a ${MAX_DOC_CHARS} caracteres` : ""
          }). Citá sus líneas con source: "${doc.nombre}:<línea>,<línea>".`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  // -- 4d. Adjuntos de una CAJA: el material con el que se construye (feature 016) ---

  const TIPOS_DOC = ["pdf", "markdown", "json", "openapi", "imagen", "texto"] as const;

  server.registerTool(
    "attach_element_doc",
    {
      title: "Adjuntar material a una caja",
      description:
        `Guarda DENTRO de la caja el material con el que se la construye: el contrato OpenAPI, el .json de ejemplo, el .md de la decisión, el texto del PDF del proveedor. Es distinto de attach_source (que sostiene la CITA del modelo: de dónde salió) y de las propiedades (que dicen dónde VIVE): esto es con qué se hace. Quien implemente la caja lo lee con read_element_doc sin salir del diagrama y sin tu sistema de archivos. Con \`path\` lo leo yo del disco (texto plano); con \`text\` lo mandás ya leído. Reemplaza por nombre. Tope: ${MAX_DOCS_POR_CAJA} adjuntos por caja de ${MAX_TEXTO_DOC} caracteres; lo que pase se recorta y se avisa.`,
      inputSchema: {
        diagramId: diagramIdSchema,
        element: z.string().describe("Id o nombre exacto de la caja."),
        name: z.string().describe('Nombre del adjunto ("openapi-pagos.yaml").'),
        text: z.string().optional().describe("Contenido, si ya lo leíste."),
        path: z
          .string()
          .optional()
          .describe("Ruta en TU disco: la leo yo (texto plano). Alternativa a `text`."),
        origen: z.string().optional().describe('De dónde salió, para el humano ("PDF del proveedor").'),
        tipo: z.enum(TIPOS_DOC).optional().describe("Si no lo decís, lo detecto del contenido."),
      },
    },
    async ({ diagramId: diagramIdEntrada, element, name, text: contenido, path: ruta, origen, tipo }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      let cuerpo = contenido ?? "";
      if (!cuerpo && ruta) {
        try {
          // El disco es del proceso MCP, nunca del renderer: la app no tiene
          // sistema de archivos y por eso el material viaja DENTRO del proyecto.
          cuerpo = await fs.readFile(ruta, "utf8");
        } catch (e: any) {
          return fail(`No pude leer "${ruta}": ${String(e?.message ?? e)}. Mandá el contenido en \`text\`.`);
        }
      }
      if (!cuerpo.trim()) return fail("Falta el contenido: mandá `text` o una `path` que se pueda leer.");
      const model = await loadModel(diagramId);
      try {
        const r = attachDocToElement(model, element, {
          nombre: name,
          texto: cuerpo,
          origen,
          origenRuta: ruta,
          tipo: tipo as ElementDocTipo | undefined,
        });
        await saveModel(diagramId, r.model);
        return text(
          `"${r.doc.nombre}" adjunto a ${r.elemento.nombre} (tipo ${r.doc.tipo}, ${
            r.doc.texto.split("\n").length
          } líneas${r.doc.truncado ? `, RECORTADO a ${MAX_TEXTO_DOC} caracteres` : ""}). Quien construya la caja lo lee con read_element_doc.`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "list_element_docs",
    {
      title: "Material adjunto de las cajas",
      description:
        "Qué material tiene adjunto una caja (o todo el diagrama) y cuánto pesa, SIN su contenido. El índice es lo que te permite decidir qué pedir: pedí el contenido con read_element_doc.",
      inputSchema: {
        diagramId: diagramIdSchema,
        element: z.string().optional().describe("Id o nombre. Omitido → el diagrama entero."),
      },
    },
    async ({ diagramId: diagramIdEntrada, element }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        return text(docsIndex(model, element));
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "read_element_doc",
    {
      title: "Leer el material de una caja",
      description:
        "Devuelve el texto de un adjunto (entero o el rango de líneas que pidas). Es contra esto que se construye: el contrato real, no el resumen de la descripción.",
      inputSchema: {
        diagramId: diagramIdSchema,
        element: z.string().describe("Id o nombre de la caja."),
        name: z.string().describe("Nombre del adjunto (el de list_element_docs)."),
        from: z.number().optional().describe("Primera línea (1 por defecto)."),
        to: z.number().optional().describe("Última línea (el final por defecto)."),
      },
    },
    async ({ diagramId: diagramIdEntrada, element, name, from, to }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const r = readDocOfElement(model, element, name, from, to);
        if (!r.ok)
          return fail(
            `${r.error}${r.disponibles.length ? ` Los que tiene: ${r.disponibles.join(", ")}.` : ""}`
          );
        return text(`${r.doc}:\n${r.texto}`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "remove_element_doc",
    {
      title: "Quitar material de una caja",
      description: "Saca un adjunto de la caja. Lo demás del elemento queda igual.",
      inputSchema: { diagramId: diagramIdSchema, element: z.string(), name: z.string() },
    },
    async ({ diagramId: diagramIdEntrada, element, name }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const r = removeDocFromElement(model, element, name);
        await saveModel(diagramId, r.model);
        return text(`"${name}" quitado de ${r.elemento.nombre}. Quedan ${r.quedan} adjunto(s).`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "search_docs",
    {
      title: "Buscar en el material adjunto",
      description:
        "Busca un término en el texto de TODOS los adjuntos del diagrama y devuelve en qué caja, en qué adjunto y en qué línea aparece. Es lo que convierte el material en consultable: encontrás la línea y pedís el fragmento con read_element_doc.",
      inputSchema: {
        diagramId: diagramIdSchema,
        term: z.string().describe("Término a buscar (sin distinguir mayúsculas)."),
      },
    },
    async ({ diagramId: diagramIdEntrada, term }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const hits = searchDocsInModel(model, term);
      return text(
        hits.length
          ? `${hits.length} coincidencia(s) de "${term}":\n${formatHits(hits)}`
          : `Ninguna coincidencia de "${term}" en el material adjunto del diagrama.`
      );
    }
  );

  server.registerTool(
    "list_sources",
    {
      title: "Documentos fuente del diagrama",
      description:
        "Qué documentos tiene adjuntos el diagrama y cuánto pesan, SIN su contenido. Consultalo antes de adjuntar (para no repetir) y antes de citar (para citar con el nombre que existe).",
      inputSchema: { diagramId: diagramIdSchema },
    },
    async ({ diagramId: diagramIdEntrada }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const inv = formatSourceInventory(model.sources ?? []);
      return text(
        inv ||
          "El diagrama no tiene documentos fuente adjuntos: sus citas no se pueden resolver dentro de la app. Adjuntá el documento con attach_source."
      );
    }
  );

  server.registerTool(
    "read_source",
    {
      title: "Leer un documento fuente",
      description:
        "Devuelve un trozo de un documento adjunto (por rango de líneas). Sirve para releer lo que sostiene una caja sin volver al sistema de archivos, y para escribir su especificación citando el texto real.",
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z.string().describe("Nombre del documento (el de list_sources)."),
        from: z.number().optional().describe("Primera línea (1 por defecto)."),
        to: z.number().optional().describe("Última línea (el final por defecto)."),
      },
    },
    async ({ diagramId: diagramIdEntrada, name, from, to }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const r = readSourceRange(model.sources ?? [], name, from, to);
      if (!r.ok)
        return fail(
          `${r.error}${r.disponibles.length ? ` Los que hay: ${r.disponibles.join(", ")}.` : ""}`
        );
      return text(`${r.doc}:\n${r.texto}`);
    }
  );

  server.registerTool(
    "remove_source",
    {
      title: "Quitar un documento fuente",
      description:
        "Saca un documento del diagrama. Las citas que lo nombraban NO se borran: quedan como texto, igual que una cita en prosa.",
      inputSchema: { diagramId: diagramIdSchema, name: z.string() },
    },
    async ({ diagramId: diagramIdEntrada, name }) => {
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const sources = removeSourceDoc(model.sources ?? [], name);
      if (sources.length === (model.sources ?? []).length)
        return fail(`El diagrama no tiene ningún documento llamado "${name}".`);
      await saveModel(diagramId, { ...model, sources });
      return text(`Documento "${name}" quitado. Quedan ${sources.length}.`);
    }
  );

  server.registerTool(
    "resolve_ambiguity",
    {
      title: "Resolver ambigüedad",
      description:
        "Cierra una ambigüedad con la respuesta del usuario. Queda en el modelo como «decisión tomada» y aparece en review_diagram y en las notas del proyecto: el humano ve POR QUÉ el diagrama dice lo que dice.",
      inputSchema: {
        diagramId: diagramIdSchema,
        id: z.string().describe("Id devuelto por record_ambiguity."),
        resolution: z.string().describe("Qué se decidió (y quién lo decidió, si aplica)."),
      },
    },
    async ({ diagramId: diagramIdEntrada, id, resolution }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = resolveAmbiguity(model, id, resolution);
        await saveModel(diagramId, next);
        return text(`Ambigüedad "${id}" resuelta. Pendientes: ${pendingAmbiguities(next).length}.`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  // -- 3b. Metadatos del proyecto (lo que la app muestra en «Metadatos») -------
  // Sin esto el MCP no podía escribir hotspots, responsables, notas ni read
  // models, y peor: `export_to_app` REEMPLAZA el proyecto, así que un export
  // vaciaba lo que el humano había llenado a mano (#133).

  server.registerTool(
    "set_project_meta",
    {
      title: "Metadatos del proyecto",
      description:
        "Declara los campos del proyecto que el humano ve en «Metadatos»: zonas a discutir (hotspots), responsables y notas. Un hotspot es lo que el equipo TIENE que discutir (una decisión sin dueño, un flujo contradictorio), no cualquier detalle pendiente: para eso está record_ambiguity. Las notas que el humano ya escribió en la app NO se pisan — quedan arriba y el resumen de ambigüedades se agrega debajo. Pasar una lista vacía borra ese campo; omitirlo lo deja como estaba.",
      inputSchema: {
        diagramId: diagramIdSchema,
        hotspots: z
          .array(z.string())
          .optional()
          .describe(`Zonas del modelo a discutir con el equipo (máximo ${MAX_LISTA_PROYECTO}).`),
        responsables: z
          .array(z.string())
          .optional()
          .describe("Quién responde por el modelo (nombres o roles)."),
        notes: z
          .string()
          .optional()
          .describe("Notas del proyecto. Reemplaza las notas propias, no el resumen de ambigüedades."),
      },
    },
    async ({ diagramId: diagramIdEntrada, hotspots, responsables, notes }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = setProjectMeta(model, { hotspots, responsables, notas: notes });
        await saveModel(diagramId, next);
        return text(
          `Metadatos de "${diagramId}" actualizados.\n` +
            `Hotspots: ${next.meta.hotspots?.length ?? 0} · Responsables: ${next.meta.responsables?.length ?? 0} · Notas: ${next.meta.notas ? "sí" : "no"}.\n` +
            `Siguiente: export_to_app (o export_as_view) para que el humano las vea.`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "add_read_model",
    {
      title: "Añadir modelo de lectura",
      description:
        "Declara una proyección (read model) de la vista de datos: qué pantalla o consulta se arma con qué eventos. No es una caja del lienzo: sale en la «Vista de Datos» del proyecto y en su Markdown. Un nombre repetido REEMPLAZA al anterior (dos proyecciones con el mismo nombre no se distinguen).",
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z.string().describe("Nombre de la proyección (p. ej. «Panel de pólizas»)."),
        description: z.string().optional().describe("Para qué sirve, en una línea."),
        projects: z
          .array(z.string())
          .optional()
          .describe("Qué elementos del modelo proyecta (nombres de eventos/entidades)."),
        uiPolicies: z
          .array(z.string())
          .optional()
          .describe("Reglas de la interfaz que dependen de esta vista (sólo lectura, refresco, permisos)."),
        technologies: z.array(z.string()).optional().describe("Tecnologías con las que se implementa."),
      },
    },
    async ({ diagramId: diagramIdEntrada, name, description, projects, uiPolicies, technologies }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const r = addReadModel(model, {
          nombre: name,
          descripcion: description,
          proyecta: projects,
          ui_policies: uiPolicies,
          tecnologias: technologies,
        });
        await saveModel(diagramId, r.model);
        return text(
          `${r.reemplazado ? "Reemplazado" : "Añadido"} el read model "${name}". Total: ${r.model.readModels?.length ?? 0}.`
        );
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "remove_read_model",
    {
      title: "Quitar modelo de lectura",
      description:
        "Quita una proyección de la vista de datos por su nombre. Si no existe, la respuesta lista las que sí hay.",
      inputSchema: {
        diagramId: diagramIdSchema,
        name: z.string().describe("Nombre exacto del read model (ver get_diagram)."),
      },
    },
    async ({ diagramId: diagramIdEntrada, name }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      try {
        const next = removeReadModel(model, name);
        await saveModel(diagramId, next);
        return text(`Read model "${name}" quitado. Quedan ${next.readModels?.length ?? 0}.`);
      } catch (e: any) {
        return fail(e.message);
      }
    }
  );

  server.registerTool(
    "relayout_diagram",
    {
      title: "Rehacer el layout",
      description:
        "Descarta la geometría del diagrama y la recalcula, sin tocar elementos ni relaciones. Úsala con diagramas construidos hace tiempo o importados desde la app (traen posiciones guardadas y por eso volverían a exportarse con la disposición vieja), o para probar otra disposición: `density` cambia cuánto aire tiene y `strategy` cómo se ordena. Son los MISMOS presets que ofrece el botón «Organizar» del lienzo.",
      inputSchema: {
        diagramId: diagramIdSchema,
        density: z
          .enum(["compacto", "comodo", "expandido"])
          .optional()
          .describe("Aire del diagrama. Por defecto, el que ya tenía (o `comodo`)."),
        strategy: z
          .enum(["auto", ...STRATEGY_ORDER] as ["auto", ...LayoutStrategy[]])
          .optional()
          .describe(
            "auto = la que recomienda el asesor para ESTE diagrama (mira la notación, los grupos y la forma de las relaciones); flujo = bandas por participante, de izquierda a derecha (procesos); linea_tiempo = bandas sobre un eje de tiempo común, lo posterior a la derecha aunque cambie de grupo (Event Storming, procesos entre participantes); capas = filas por rol, actores arriba y externos abajo (arquitectura); jerarquia = niveles de arriba abajo, cada elemento debajo de quien lo trae (herencia, descomposición); grupos = los grupos en mosaico con su contenido en rejilla (muchos contextos o esquemas); radial = concepto central y anillos de relaciones alrededor (mapas de conceptos). Por defecto, la natural de la notación."
          ),
      },
    },
    async ({ diagramId: diagramIdEntrada, density, strategy }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      // Con `auto` el motivo viaja en la respuesta: sin él, el agente no sabría
      // por qué el asesor eligió esa disposición ni cuándo contradecirlo.
      const sugerida = strategy === "auto" ? elegirEstrategia(model, { density }) : undefined;
      const { model: next, legibilidad, parcial } = relayoutConMedida(model, {
        density,
        strategy: sugerida?.strategy ?? strategy,
      });
      await saveModel(diagramId, next);
      const bandas = next.nodes.filter((n) => isContainerType(n.tipo_elemento));
      const ancho = Math.max(...next.nodes.map((n) => (n.x ?? 0) + (n.width ?? 160)), 0);
      const alto = Math.max(...next.nodes.map((n) => (n.y ?? 0) + (n.height ?? 60)), 0);
      return text(
        `Layout rehecho para "${diagramId}" (${model.meta.notation}).\n` +
          `Disposición: ${next.meta.layout?.density} · ${next.meta.layout?.strategy}.\n` +
          (sugerida ? `Elegida por el asesor: ${sugerida.motivo}\n` : "") +
          `Lienzo: ${Math.round(ancho)}×${Math.round(alto)} px · ${bandas.length} banda(s).\n` +
          // Sin número, "quedó feo" no es accionable y el agente no puede
          // decidir si vale la pena probar otra disposición (FR-007).
          `${resumenDeLegibilidad(legibilidad, parcial)}\n` +
          `Siguiente: export_to_app (o export_as_view) para verlo en la app.`
      );
    }
  );

  server.registerTool(
    "render_mermaid",
    {
      title: "Vista previa Mermaid",
      description: "Devuelve el diagrama en Mermaid para revisarlo visualmente (sequenceDiagram si hay Líneas de Vida, flowchart en el resto de casos).",
      inputSchema: { diagramId: diagramIdSchema },
    },
    async ({ diagramId: diagramIdEntrada }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      return text("```mermaid\n" + toMermaid(model) + "\n```");
    }
  );

  // -- 4c. Ingesta: qué hay en la app antes de tocarla ---------------------------

  server.registerTool(
    "get_app_state",
    {
      title: "Estado de la app",
      description:
        "PRIMERA llamada de cualquier sesión de diseño: qué proyecto está activo en Processflow Architect y en qué organización, con qué notación, qué vistas existen ya y cuánto cupo queda. Dice también qué organización mira el humano en la app y cuál tiene fijada el MCP, y lista los proyectos guardados agrupados por organización. De aquí sale la decisión entre export_to_app (actualiza o crea un proyecto) y export_as_view (suma una pestaña al proyecto activo).",
      inputSchema: {},
    },
    // La org del MCP va junto a la de la app: eran dos y nadie las veía juntas (#534).
    async () => text(formatAppState(opts.getAppState?.() ?? null, { mcpOrg: await activeOrg() }))
  );

  // #670: la vista como la ve el humano. Sólo existe con la app abierta: se
  // registra si el transporte trae captura (el modo stdio no la tiene).
  if (opts.captureApp) {
    server.registerTool(
      "get_view_image",
      {
        title: "Imagen de la vista abierta",
        description:
          "Una imagen (PNG) de la vista que el humano tiene abierta en el lienzo, encuadrada a todo el contenido. Usala mientras diseñás para ver lo que el grafo no dice —líneas que se cruzan o atraviesan cajas, cajas encimadas, etiquetas ilegibles— y para comprobar el resultado después de reacomodar. Sólo vistas de lienzo (no Mermaid). Mueve el zoom del humano un instante y lo restaura.",
        inputSchema: {},
      },
      async () => {
        const r = await opts.captureApp!();
        if (!r.ok) return fail(r.error);
        const imagen = imagenDeDataUrl(r.dataUrl);
        if (!imagen) return fail("La app devolvió algo que no es una imagen: volvé a pedirla.");
        return { content: [{ type: "text" as const, text: textoDeCaptura(r.view) }, imagen] };
      }
    );
  }

  // Feature 029: la ventana ENTERA. `get_view_image` encuadra el diagrama; esto
  // es lo que el humano tiene delante —pestañas, ficha, paneles, zoom, cursores—,
  // que es el contexto que le falta al agente para entender un «acá» o un «esto».
  if (opts.captureScreen) {
    server.registerTool(
      "get_screen",
      {
        title: "Pantalla completa de la app",
        description:
          "Una imagen (PNG) de la VENTANA ENTERA de la app tal como la ve el humano en este momento —encabezado, pestañas de vistas, lienzo con su zoom y desplazamiento reales, ficha y paneles abiertos, cursores de las personas y el tuyo— más el estado en texto (proyecto, vista abierta, ficha en foco). Usala al empezar para saber qué tiene delante el humano, cuando diga «acá» o «esto», y después de editar para comprobar cómo quedó a sus ojos. No mueve nada en la app. Distinta de get_view_image, que encuadra el diagrama completo aunque no entre en pantalla.",
        inputSchema: {},
      },
      async () => {
        const r = await opts.captureScreen!();
        if (!r.ok) return fail(r.error);
        const imagen = imagenDeDataUrl(r.dataUrl);
        if (!imagen) return fail("La app devolvió algo que no es una imagen: volvé a pedirla.");
        const estado = opts.getAppState?.() ?? null;
        return {
          content: [
            { type: "text" as const, text: textoDePantalla(r.width, r.height, estado ? formatAppState(estado) : null) },
            imagen,
          ],
        };
      }
    );
  }

  // -- 4c-bis. Lectura del trabajo del humano (sólo modo app) --------------------
  // Sin esto el agente externo sólo escribe: no puede leer los artefactos que
  // generó la IA local ni continuar una vista que ya existe, y termina rehaciendo
  // (o contradiciendo) trabajo que ya estaba hecho.
  if (opts.readApp) {
    /** Traduce el fallo del puente a una respuesta MCP con las opciones que sí hay. */
    const noSePudo = (r: Extract<AppReadResult, { ok: false }>) =>
      fail(r.options?.length ? `${r.error}\nDisponibles: ${r.options.join(" · ")}` : r.error);

    server.registerTool(
      "list_artifacts",
      {
        title: "Listar artefactos de la app",
        description:
          "Artefactos que la IA local de Processflow ya generó en un proyecto (drivers, riesgos, propuesta, roadmap, ADRs, mapas…): título, tipo, revisión vigente y tamaño. Úsala antes de escribir cualquier documento: si ya existe uno, se continúa o se cita, no se duplica. Sin `project` responde sobre el proyecto ACTIVO.",
        inputSchema: {
          project: z
            .string()
            .optional()
            .describe("Nombre de otro proyecto guardado (por defecto, el activo). Leerlo NO cambia el lienzo del usuario."),
        },
      },
      async ({ project }) => {
        const r = await opts.readApp!({ kind: "artifacts", project });
        if (!r.ok) return noSePudo(r);
        return text(formatArtifactList(r.project, r.kind === "artifacts" ? r.artifacts : []));
      }
    );

    server.registerTool(
      "get_artifact",
      {
        title: "Leer un artefacto",
        description:
          "Devuelve el Markdown de un artefacto de la app (el mismo que ve el humano en el visor), con su revisión y el histórico declarado. Úsalo para trabajar SOBRE lo que ya existe: citarlo, criticarlo o extenderlo. El título admite forma corta si resuelve a uno solo; si es ambiguo, la respuesta lista los títulos.",
        inputSchema: {
          title: z.string().describe("Título del artefacto (ver list_artifacts)."),
          project: z.string().optional().describe("Otro proyecto guardado (por defecto, el activo)."),
          revision: z
            .number()
            .int()
            .positive()
            .optional()
            .describe("Revisión concreta. Por defecto, la vigente."),
        },
      },
      async ({ title, project, revision }) => {
        const r = await opts.readApp!({ kind: "artifact", title, project, revision });
        if (!r.ok) return noSePudo(r);
        return r.kind === "artifact" ? text(formatArtifact(r.project, r.artifact)) : fail("Respuesta inesperada.");
      }
    );

    server.registerTool(
      "list_views",
      {
        title: "Listar vistas de la app",
        description:
          "Vistas (pestañas) de un proyecto de la app con su notación, origen (sistema/custom) y cuántos elementos tiene cada una. `get_app_state` da esto del proyecto activo; esta herramienta además llega a OTRO proyecto guardado, que es como se reutiliza un modelo ya hecho.",
        inputSchema: {
          project: z.string().optional().describe("Otro proyecto guardado (por defecto, el activo)."),
        },
      },
      async ({ project }) => {
        const r = await opts.readApp!({ kind: "views", project });
        if (!r.ok) return noSePudo(r);
        return text(formatViewList(r.project, r.kind === "views" ? r.views : []));
      }
    );

    server.registerTool(
      "get_view",
      {
        title: "Leer una vista (y opcionalmente traerla como diagrama)",
        description:
          "Contenido de una vista de la app: resumen, Mermaid de lo que dibuja y —con `importAs`— el mismo modelo como diagrama EDITABLE en el workspace, para continuarlo con add_node/add_edge y devolverlo con export_as_view. Es la forma de no rehacer lo que el humano ya modeló. Las vistas Mermaid devuelven su código.",
        inputSchema: {
          name: z.string().describe("Nombre de la vista (ver list_views)."),
          project: z.string().optional().describe("Otro proyecto guardado (por defecto, el activo)."),
          importAs: z
            .boolean()
            .default(false)
            .describe("true = además crea un diagrama editable con ese contenido y devuelve su diagramId."),
        },
      },
      async ({ name, project, importAs }) => {
        // #462: el chat de la ficha no escribe en el workspace.
        if (importAs && opts.focusScope) return fail(ERROR_IMPORT_CON_ALCANCE);
        const r = await opts.readApp!({ kind: "view", name, project });
        if (!r.ok) return noSePudo(r);
        if (r.kind !== "view") return fail("Respuesta inesperada.");
        const v = r.view;
        const cabecera = `Vista "${v.name}" de "${r.project}" — ${v.kind}${
          v.notation ? ` / ${v.notation}` : ""
        }, ${textoConteo({ nodes: v.elements, containers: v.containers, edges: 0 })}${v.builtin ? " (vista del sistema)" : ""}.`;

        if (v.mermaidCode) {
          return text([cabecera, "", "```mermaid", v.mermaidCode.trim(), "```"].join("\n"));
        }
        if (!v.graph) return fail(`La vista "${v.name}" no trae contenido legible.`);

        // El modelo se nombra por la VISTA, no por el `nombre_proyecto` que traiga
        // su GraphData: una vista importada de "Cobros BPMN" que se llame como el
        // proyecto de origen confunde al devolverla con export_as_view.
        const importado = fromGraphData(v.graph, (v.notation as NotationId) || "ddd");
        const model: DiagramModel = { ...importado, meta: { ...importado.meta, nombre_proyecto: v.name } };
        const partes = [cabecera, "", "```mermaid", toMermaid(model).trim(), "```"];
        if (importAs) {
          const id = await freshId(slugify(`${r.project}-${v.name}`));
          const org = await activeOrg();
          // El origen queda en el diagrama: list_diagrams la marca como copia (#534).
          await saveModel(id, { ...model, meta: { ...model.meta, importadoDe: { proyecto: r.project, vista: v.name } } }, org);
          partes.push(
            "",
            `Importada como diagramId="${id}" en ${ubicacion(org)} del workspace (${textoConteo(contarModelo(model))}, ${model.edges.length} aristas): editala y devolvela con export_as_view para no duplicar la pestaña. Cuando termines, borrala con delete_diagram.`
          );
        }
        return text(partes.join("\n"));
      }
    );

    // Feature 019: la caja que el humano tiene ABIERTA. Sin esto, «pulí esta
    // caja» obligaba a dictarle al agente el nombre y la vista y a encadenar
    // get_view → buscar el nodo → leer la spec.
    server.registerTool(
      "get_focused_element",
      {
        title: "La caja cuya ficha está abierta",
        description:
          "La ficha ENTERA del elemento que el humano tiene abierto en la app (lo dice get_app_state en «Ficha abierta»): tipo, descripción, estado, metadatos, spec actual, índice de adjuntos y vecinos entrantes/salientes, en una sola lectura. Es la primera llamada cuando te piden «pulí esta caja» o «completá la spec de este elemento». Después, mostrá tu propuesta y escribila con set_view_element_spec (merge: true para no pisar lo que escribió una persona). Si no hay ficha abierta, lo dice: pedile al humano que la abra o que nombre la caja y usá get_view.",
        inputSchema: {},
      },
      async () => {
        const r = await opts.readApp!({ kind: "focused" });
        if (!r.ok) return noSePudo(r);
        if (r.kind !== "focused") return fail("Respuesta inesperada.");
        return text(formatFocusedElement(r.project, r.element));
      }
    );

    server.registerTool(
      "get_view_element",
      {
        title: "La ficha de un elemento, por nombre",
        description:
          "La ficha ENTERA de un elemento del proyecto activo NOMBRÁNDOLO, sin que el humano la tenga abierta: tipo, descripción, fuente, estado, metadatos (repo, puerto, owner…), spec actual, índice de adjuntos y vecinos entrantes/salientes. Es el CONTEXTO que lee un agente de código antes de tocar el componente que esa caja representa. Sin `view` busca en todas las vistas; si el nombre está en varias, no elige: te dice dónde y pedís la vista.",
        inputSchema: {
          name: z.string().describe("Nombre del elemento, como se ve en el lienzo."),
          view: z.string().optional().describe("Vista donde buscarlo (si el nombre se repite entre vistas)."),
          project: z.string().optional().describe("Otro proyecto guardado (por defecto, el activo)."),
        },
      },
      async ({ name, view, project }) => {
        const r = await opts.readApp!({ kind: "element", name, view, project });
        if (!r.ok) return noSePudo(r);
        if (r.kind !== "element") return fail("Respuesta inesperada.");
        return text(formatFocusedElement(r.project, r.element));
      }
    );
  }

  // -- 4d. Skills: el arnés del agente externo -----------------------------------

  // Feature 030: cada arnés lee los skills de su carpeta. Sin `harness` se deduce
  // de cómo se presentó el cliente; uno que no se reconoce cae a Claude Code,
  // que era el único destino antes y es lo que esperan los clientes viejos.
  const harnessSchema = z
    .enum(["auto", ...HARNESS_IDS] as [string, ...string[]])
    .default("auto")
    .describe("Arnés del cliente: claude, codex, agy (Antigravity) u opencode. auto = deducirlo del cliente conectado.");
  const arnesDelCliente = (pedido: unknown): HarnessId =>
    esHarnessId(pedido)
      ? pedido
      : (harnessDeCliente(opts.clientName?.() ?? server.server?.getClientVersion?.()?.name) ?? "claude");

  server.registerTool(
    "list_skills",
    {
      title: "Listar skills disponibles",
      description:
        "Skills que este servidor puede instalar en el entorno del usuario, para su arnés (Claude Code, Codex, Antigravity u opencode): qué hace cada uno, qué archivos trae, dónde se instalan y cómo se invocan. Son el arnés que hace que un agente externo diseñe con trazabilidad y revisión en vez de improvisar.",
      inputSchema: { harness: harnessSchema },
    },
    async ({ harness }) => {
      const h = arnesDelCliente(harness);
      return text(
        `Arnés: ${HARNESSES[h].label}${esHarnessId(harness) ? "" : " (deducido del cliente; pasá `harness` para otro)"}\n\n` +
          listSkills()
            .map(
              (s) =>
                `## ${s.id}\n${s.summary}\nArchivos: ${s.files
                  .map((f) => f.path)
                  .join(", ")}\nInstalación: ${skillInstallPath(s.id, "SKILL.md", h)}\nCómo se invoca en ${HARNESSES[h].label}: ${HARNESSES[h].invocar(s.id)}`
            )
            .join("\n\n")
      );
    }
  );

  server.registerTool(
    "install_skill",
    {
      title: "Instalar/configurar un skill",
      description:
        "Escribe un skill (o todos) en el entorno del usuario con la CONFIGURACIÓN de este servidor ya inyectada: transporte real (HTTP a la app o stdio del repo), herramientas realmente disponibles, workspace, notación por defecto y límites. Así el skill instalado no menciona herramientas que este transporte no expone. Se instala en la carpeta que lee el arnés del cliente (`harness`; por defecto se deduce): Claude Code `.claude/skills`, Codex y Antigravity `.agents/skills`, opencode `.opencode/skills`. `scope: \"project\"` escribe bajo <projectDir> (requiere projectDir); `scope: \"user\"`, en la carpeta global de ese arnés. Vuelve a llamarla con overwrite para actualizar un skill viejo.",
      inputSchema: {
        skill: z
          .enum([...SKILL_IDS, "all"] as [string, ...string[]])
          .default("all")
          .describe("Id del skill (ver list_skills) o \"all\" para instalar todos."),
        scope: z
          .enum(["project", "user"])
          .default("project")
          .describe("project = carpeta de skills del proyecto del usuario; user = la global del arnés."),
        harness: harnessSchema,
        projectDir: z
          .string()
          .optional()
          .describe("Raíz del proyecto del usuario (obligatoria con scope=project)."),
        overwrite: z
          .boolean()
          .default(false)
          .describe("true para sobrescribir un skill ya instalado."),
        configure: z
          .boolean()
          .default(true)
          .describe("Inyectar el bloque «Configuración activa» con el estado real de este servidor."),
      },
    },
    async ({ skill, scope, projectDir, overwrite, configure, harness }) => {
      const h = arnesDelCliente(harness);
      if (scope === "project" && !projectDir) {
        return fail(
          `Con scope="project" necesito \`projectDir\` (la raíz del proyecto del usuario, p. ej. el cwd de tu sesión). Con scope="user" se instala en ~/${carpetaDeSkills(h, "user")}.`
        );
      }
      const root = path.join(
        scope === "user" ? (opts.homeDir ?? os.homedir()) : path.resolve(projectDir!),
        ...carpetaDeSkills(h, scope).split("/")
      );

      const ids = skill === "all" ? [...SKILL_IDS] : [skill];
      const config: SkillConfig | undefined = configure
        ? {
            transport: opts.transport ?? (opts.exportToApp ? "http" : "stdio"),
            url: opts.serverUrl?.(),
            tools: registered,
            workspace: opts.workspace,
            defaultNotation: DEFAULT_NOTATION_ID,
            maxNodes: MAX_NODES,
            viewsLimit: MAX_CUSTOM_VIEWS,
          }
        : undefined;

      const written: string[] = [];
      const alDia: string[] = [];
      const desactualizados: string[] = [];
      for (const id of ids) {
        for (const file of renderSkillFiles(id, config)) {
          const dest = path.join(root, id, ...file.path.split("/"));
          if (!overwrite) {
            // Saltar en silencio dejaba leyendo un skill viejo sin saberlo: se
            // COMPARA con lo que se generaría y se dice cuál difiere.
            let actual: string | null = null;
            try {
              actual = await fs.readFile(dest, "utf8");
            } catch {
              actual = null; // no existe: se escribe
            }
            if (actual !== null) {
              const rel = path.relative(root, dest);
              if (actual === file.content) alDia.push(rel);
              else desactualizados.push(rel);
              continue;
            }
          }
          await ensureDir(path.dirname(dest));
          await fs.writeFile(dest, file.content, "utf8");
          written.push(path.relative(root, dest));
        }
      }

      const parts = [`Arnés: ${HARNESSES[h].label}`, `Raíz de instalación: ${root}`];
      if (written.length) parts.push(`Escritos (${written.length}):\n- ${written.join("\n- ")}`);
      if (desactualizados.length) {
        parts.push(
          `⚠️ DESACTUALIZADOS — el archivo en disco NO es el que este servidor genera (${desactualizados.length}):\n- ${desactualizados.join(
            "\n- "
          )}\nEstás leyendo un skill viejo: llamá de nuevo con overwrite=true para actualizarlo.`
        );
      }
      if (alDia.length) {
        parts.push(`Ya estaban al día (${alDia.length}):\n- ${alDia.join("\n- ")}`);
      }
      if (written.length) {
        parts.push(
          `Siguiente paso para el usuario: reiniciar la sesión de ${HARNESSES[h].label} para que cargue el skill, y usarlo: ${HARNESSES[h].invocar(ids[0])}.`
        );
      }
      return text(parts.join("\n\n"));
    }
  );

  // -- 5. Integración con la app -------------------------------------------------

  server.registerTool(
    "export_to_app",
    {
      title: "Exportar a la app",
      description: opts.exportToApp
        ? "Serializa el diagrama (GraphData) y lo entrega al lienzo de Processflow Architect (la app está conectada). Por defecto ACTUALIZA el proyecto abierto —o el que diga `project` / la configuración del servidor— conservando la geometría que el humano movió y fusionando sus notas; con `mode=\"new\"` crea un proyecto aparte en `org` (por defecto la organización activa del MCP). Responde cuando la app confirmó, con el proyecto y la organización donde quedó, y avisa si el humano está mirando otra organización. También escribe un .json de respaldo."
        : "Serializa el diagrama al formato GraphData y lo escribe como .json en el workspace. Ese archivo se abre en Processflow Architect con «Importar diagrama (JSON)». Devuelve la ruta absoluta.",
      inputSchema: {
        diagramId: diagramIdSchema,
        projectName: z
          .string()
          .optional()
          .describe(
            "Nombre del PROYECTO en la app (por defecto el del diagrama). Útil cuando un diagrama es un nivel de algo mayor: un C4 con L1+L2+L3 no debería llamarse «… · C4 L1 Contexto». Simétrico con `viewName` de export_as_view."
          ),
        project: z
          .string()
          .optional()
          .describe(
            "Proyecto de la app a ACTUALIZAR: su nombre, o \"activo\" para el que está abierto. Por defecto, el de la configuración del servidor (`PROCESSFLOW_PROJECT`) o el activo. Sólo aplica con mode=\"update\"."
          ),
        mode: z
          .enum(["update", "new"])
          .optional()
          .describe(
            "update (por defecto con la app conectada): funde el diseño sobre un proyecto que ya existe, conservando su geometría y sus notas. new: crea un proyecto aparte — dos diseños del mismo dominio dejan dos proyectos y el humano tiene que adivinar cuál vale."
          ),
        outPath: z
          .string()
          .optional()
          .describe("Ruta de salida (por defecto <workspace>/<diagramId>.json)."),
        org: z
          .string()
          .optional()
          .describe(
            "Organización (slug) donde CREAR el proyecto con mode=\"new\". Por defecto, la organización activa del MCP (use_org). \"\" = sin organización. Con mode=\"update\" el proyecto conserva la suya."
          ),
      },
    },
    async ({ diagramId: diagramIdEntrada, projectName, project, mode, outPath, org: orgEntrada }) => {
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
      const model = await loadModel(diagramId);
      const v = validate(model);
      const nombre = projectName?.trim() || model.meta.nombre_proyecto;
      const graph: GraphData = { ...toGraphData(model), nombre_proyecto: nombre };
      const dest = path.resolve(outPath || path.join(opts.workspace, `${diagramId}.json`));
      await ensureDir(path.dirname(dest));
      await fs.writeFile(dest, JSON.stringify(graph, null, 2), "utf8");

      const warn = v.warnings.length ? `\n\nAvisos:\n- ${v.warnings.join("\n- ")}` : "";
      const err = v.errors.length
        ? `\n\n⚠️ Con errores (revisa antes de importar):\n- ${v.errors.join("\n- ")}`
        : "";

      // Modo app: entrega directa al lienzo.
      if (opts.exportToApp) {
        // Actualizar es el default: crear un proyecto nuevo en cada entrega es
        // lo que dejaba tres «Enrollment v2» y ninguno claramente vigente.
        const actualiza = (mode ?? "update") === "update";
        let destino: { project: string } | undefined;
        if (actualiza) {
          const estado = opts.getAppState?.() ?? null;
          try {
            destino = {
              project: resolveProjectRef(project ?? (await readPinnedProject()) ?? opts.defaultProject, {
                activo: estado?.projectName ?? null,
                proyectos: nombresDeProyectos(estado),
              }),
            };
          } catch (e: any) {
            // Pidió un proyecto POR NOMBRE y no existe: se avisa. Entregar a
            // otro (o crear una copia) es peor que no entregar.
            if (project ?? (await readPinnedProject()) ?? opts.defaultProject) {
              return fail(`${e.message}\n\nEl .json quedó en: ${dest}`);
            }
            // Nadie dijo a cuál y no hay ninguno abierto (pantalla de
            // bienvenida): crear el primero es exactamente lo que se quiere.
            destino = undefined;
          }
        }

        // Con el canal de acciones, la entrega ESPERA a la app y vuelve con dónde
        // quedó (#534). Un solo intento: reintentar un «crear» lo duplicaría.
        if (opts.actOnApp) {
          let orgNueva: string | null = null;
          if (!destino) {
            const pedida = orgEntrada === undefined ? undefined : orgEntrada.trim() || null;
            if (pedida && !(await listOrgSlugs()).includes(pedida)) {
              return fail(
                `No existe la organización "${pedida}". Las que hay: ${(await listOrgSlugs()).map((o) => `"${o}"`).join(", ") || "(ninguna)"}. Creala con create_org.\n\nEl .json quedó en: ${dest}`
              );
            }
            orgNueva = pedida === undefined ? await activeOrg() : pedida;
          }
          const r = await opts.actOnApp(
            { kind: "export-project", name: nombre, graph, mode: destino ? "update" : "new", target: destino?.project, org: orgNueva },
            { intentos: 1, timeoutMs: 10_000 }
          );
          if (!r.ok) return fail(`${r.error}\n\nEl .json quedó en: ${dest}${warn}${err}`);
          // La app confirma antes de volver a publicar su estado: sin esperar,
          // un get_app_state inmediato mostraba el proyecto ANTERIOR y el agente
          // podía exportar una vista al equivocado (#534, P1).
          const esperado = destino ? nombreVisible(destino.project) : nombre;
          const coherente = await esperarEstadoConProyecto(esperado);
          const nota = coherente
            ? ""
            : `\n⚠️ La app confirmó pero todavía no publicó su estado nuevo: antes de seguir, comprobá con get_app_state que el activo sea "${esperado}".`;
          return text(`✅ ${r.message}\nDiseño "${nombre}" · respaldo: ${dest}${nota}${warn}${err}`);
        }

        const delivered = await opts.exportToApp(nombre, graph, destino);
        if (delivered) {
          return text(
            destino
              ? `✅ Proyecto "${nombreVisible(destino.project)}" ACTUALIZADO en la app con el diseño "${nombre}". Se conservó la posición de los elementos que ya estaban y sus notas.\nRespaldo: ${dest}${warn}${err}`
              : `✅ Diagrama cargado en el lienzo de la app como proyecto NUEVO "${nombre}".\nRespaldo: ${dest}${warn}${err}`
          );
        }
        return text(
          `La app no tiene ventana activa; quedó el .json en:\n${dest}\nImpórtalo con «Importar diagrama».${warn}${err}`
        );
      }

      return text(
        `Exportado a:\n${dest}\n\nEn la app: «Importar diagrama» → elige ese archivo (o arrástralo a la pantalla de bienvenida).${warn}${err}`
      );
    }
  );

  // Sólo en modo app: convertir un diagrama en VISTA del proyecto activo.
  if (opts.exportViewToApp) {
    server.registerTool(
      "export_as_view",
      {
        title: "Exportar como vista",
        description:
          "Carga el diagrama como VISTA (pestaña) del proyecto ACTIVO en la app, con su propia notación — en vez de crear un proyecto aparte (para eso está export_to_app). Úsala para complementar un modelo con vistas BPMN/C4/UML del mismo dominio. Con `replace: true` ACTUALIZA la pestaña que ya se llama así (conserva la posición que el humano les dio a las cajas y no consume cupo) en vez de dejar una segunda con el mismo nombre. Requiere un proyecto abierto en la app.",
        inputSchema: {
          diagramId: diagramIdSchema,
          viewName: z
            .string()
            .optional()
            .describe("Nombre de la pestaña (por defecto, el nombre del diagrama)."),
          replace: z
            .boolean()
            .optional()
            .describe(
              "true actualiza la pestaña existente con ese nombre. Si no existe ninguna, avisa con las que hay en vez de crearla: rediseñar y entregar dos veces no debería dejar dos pestañas iguales."
            ),
          graph: z
            .string()
            .optional()
            .describe(
              "GraphData completo en JSON: se entrega tal cual como pestaña, sin pasar por el workspace. Si viene, gana sobre diagramId y exige `viewName` y `notation`."
            ),
          notation: NOTATION.optional().describe("Notación del `graph` (obligatoria con él)."),
          project: z
            .string()
            .optional()
            .describe(
              "Proyecto donde DEBE caer la pestaña. Si el activo en la app es otro, no se entrega nada y se avisa: así una vista no termina en el proyecto equivocado."
            ),
          allowRemovals: z
            .boolean()
            .optional()
            .describe(
              "Con `replace`: true = quitar A PROPÓSITO los elementos y relaciones de la pestaña que lo entregado no trae. Sin esto, una entrega que pierde algo se rechaza con la lista."
            ),
          background: z
            .boolean()
            .optional()
            .describe(
              "true crea la pestaña SIN cambiar la que el humano está mirando (p. ej. vistas de detalle que acompañan a una panorámica)."
            ),
        },
      },
      async ({ diagramId: diagramIdEntrada, viewName, replace, graph: graphEntrada, notation, project, allowRemovals, background }) => {
      // Reemplazar una pestaña que pierde relaciones o elementos se rechaza
      // ANTES de entregar (#636): la app aplica sin preguntar, y un grafo armado
      // de memoria omitía en silencio lo que el humano había dibujado.
      const perdidaAlReemplazar = async (nombre: string, entrante: GraphData): Promise<string | null> => {
        if (!replace || allowRemovals || !opts.readApp) return null;
        const r = await opts.readApp({ kind: "view", name: nombre });
        if (!r.ok || r.kind !== "view" || !r.view.graph) return null;
        return explicarPerdida(loQueSePierde(r.view.graph, entrante));
      };
      // `project` explícito (#534): la pestaña va SIEMPRE al proyecto activo; si el
      // agente esperaba otro, se rechaza en vez de colgarla donde no era.
      const activoAhora = opts.getAppState?.() ?? null;
      if (project?.trim()) {
        if (!activoAhora?.projectName) {
          return fail(`No hay un proyecto abierto en la app; se esperaba "${project}". Abrilo y reintentá.`);
        }
        if (claveProyecto(activoAhora.projectName) !== claveProyecto(project)) {
          return fail(
            `El proyecto activo en la app es "${activoAhora.projectName}" (${ubicacion(activoAhora.projectOrg)}), no "${project}". No se entregó nada: pedile al humano que abra "${project}", o exportá sin \`project\` si la pestaña va en el activo.`
          );
        }
      }
      // Dónde quedó, en cada respuesta (#534).
      const enProyectoActivo = activoAhora?.projectName
        ? ` en el proyecto activo "${activoAhora.projectName}" (${ubicacion(activoAhora.projectOrg)})`
        : " en el proyecto activo";
      // Un grafo ya armado (modo creativo del constructor, #431) va directo a la
      // pestaña: convertirlo en diagrama del workspace sólo para exportarlo dejaba
      // basura ahí. Mismo puente, mismas garantías: nada vacío, nada que pisar sin `replace`.
      if (graphEntrada?.trim()) {
        if (!notation) return fail("Con `graph` hace falta `notation`: es con lo que se leen los tipos.");
        if (!viewName?.trim()) return fail("Con `graph` hace falta `viewName`: es el nombre de la pestaña.");
        let directo: GraphData;
        try {
          directo = JSON.parse(graphEntrada);
        } catch (e: any) {
          return fail(`El grafo no es JSON válido: ${String(e?.message ?? e)}`);
        }
        const elementos = fromGraphData(directo, notation as NotationId).nodes.length;
        if (!elementos) return fail("El grafo no tiene elementos: no se crea una pestaña vacía.");
        const nombre = viewName.trim();
        if (replace) {
          const vistas = opts.getAppState?.()?.views ?? [];
          if (!resolveViewRef(nombre, vistas).existe) return fail(vistaInexistente(nombre, vistas));
          const perdida = await perdidaAlReemplazar(nombre, directo);
          if (perdida) return fail(perdida);
        }
        const entregada = await opts.exportViewToApp!(nombre, directo, notation as NotationId, replace, background);
        if (!entregada) {
          return fail("La app no tiene ventana activa; abre Processflow Architect y reintenta.");
        }
        return text(
          `✅ Vista "${nombre}" (${notation}) ${replace ? "ACTUALIZADA" : "creada"}${enProyectoActivo} con ${elementos} elemento(s).`
        );
      }
      // Sin `diagramId` explícito: manda el fijado con use_diagram, el de la
      // configuración, o el único del workspace (`active-diagram.ts`).
      let diagramId: string;
      try {
        diagramId = await activeId(diagramIdEntrada);
      } catch (e: any) {
        return fail(e.message);
      }
        const model = await loadModel(diagramId);
        const v = validate(model);
        const graph: GraphData = toGraphData(model);
        const name = viewName || model.meta.nombre_proyecto;

        const warn = v.warnings.length ? `\n\nAvisos:\n- ${v.warnings.join("\n- ")}` : "";
        const err = v.errors.length
          ? `\n\n⚠️ Con errores (revisa antes de usar):\n- ${v.errors.join("\n- ")}`
          : "";

        // Reemplazar apunta a una pestaña que YA existe: se comprueba antes de
        // entregar (con el retrato que publica el renderer) para poder avisar
        // con las opciones, igual que `export_to_app` con `project`.
        if (replace) {
          const vistas = opts.getAppState?.()?.views ?? [];
          const ref = resolveViewRef(name, vistas);
          if (!ref.existe) return fail(vistaInexistente(name, vistas));
          const perdida = await perdidaAlReemplazar(ref.name, graph);
          if (perdida) return fail(perdida);
        }

        const delivered = await opts.exportViewToApp!(name, graph, model.meta.notation, replace, background);
        if (delivered) {
          // Los metadatos son del PROYECTO, no de la vista: la app los fusiona
          // al recibirla (ver `src/lib/mcp/project-meta.ts`). Se declara acá
          // para que el agente no los repita a mano en el chat.
          const meta: string[] = [];
          if (model.meta.hotspots?.length) meta.push(`${model.meta.hotspots.length} hotspots`);
          if (model.meta.responsables?.length)
            meta.push(`${model.meta.responsables.length} responsables`);
          if (model.meta.notas?.trim() || pendingAmbiguities(model).length) meta.push("notas/ambigüedades");
          const metaTxt = meta.length
            ? `\nAl proyecto activo se suman: ${meta.join(" · ")} (no se pisa lo que ya había).`
            : "";
          return text(
            `✅ Vista "${name}" (${model.meta.notation}) ${
              replace ? "ACTUALIZADA" : "enviada"
            }${enProyectoActivo}.${
              replace ? " Se conservó la posición de los elementos que ya estaban." : ""
            }${metaTxt}${warn}${err}`
          );
        }
        return fail(
          "La app no tiene ventana activa; abre Processflow Architect y reintenta (o usa export_to_app para generar un .json)."
        );
      }
    );
  }

  // Sólo en modo app: fijar el proyecto destino. En HTTP no hay argumentos de
  // línea de comandos que pasarle al servidor —el cliente sólo abre una URL— así
  // que sin esto la única forma de elegir proyecto era tenerlo abierto (#148).
  if (opts.getAppState) {
    server.registerTool(
      "use_project",
      {
        title: "Fijar el proyecto destino",
        description:
          "Fija a qué PROYECTO de la app entrega `export_to_app` cuando no pasás `project`. Queda guardado en el workspace del servidor, así que sobrevive reinicios y sirve en el transporte HTTP, donde no hay argumentos que pasarle al servidor. Llamala sin argumentos para ver cuál está fijo, o con `clear: true` para soltarlo y volver a «el proyecto abierto».",
        inputSchema: {
          project: z.string().optional().describe("Nombre del proyecto a fijar."),
          clear: z.boolean().optional().describe("true suelta el proyecto fijado."),
        },
      },
      async ({ project, clear }) => {
        const estado = opts.getAppState?.() ?? null;
        const conocidos = [
          ...(estado?.projectName ? [estado.projectName] : []),
          ...nombresDeProyectos(estado),
        ];
        const lista = conocidos.length
          ? [...new Set(conocidos)].map((p) => `"${p}"`).join(", ")
          : "(ninguno)";

        if (clear) {
          await writeActive({ project: null });
          return text(
            `Proyecto fijado: ninguno. \`export_to_app\` vuelve a actualizar el proyecto ABIERTO${
              estado?.projectName ? ` (ahora "${estado.projectName}")` : ""
            }.`
          );
        }
        if (!project) {
          const fijo = await readPinnedProject();
          const cfg = opts.defaultProject ? ` · configuración del servidor: "${opts.defaultProject}"` : "";
          return text(
            `Proyecto fijado: ${fijo ? `"${fijo}"` : "ninguno"}${cfg}\nAbierto en la app: ${
              estado?.projectName ? `"${estado.projectName}"` : "ninguno"
            }\nProyectos: ${lista}`
          );
        }
        try {
          // Se valida contra lo que la app dice tener: fijar un nombre que no
          // existe sólo mueve el error al momento de entregar.
          const resuelto = resolveProjectRef(project, {
            activo: estado?.projectName ?? null,
            proyectos: nombresDeProyectos(estado),
          });
          await writeActive({ project: resuelto });
          return text(
            `Proyecto fijado: "${resuelto}". \`export_to_app\` va a ACTUALIZARLO mientras no pases \`project\` ni \`mode: "new"\`.`
          );
        } catch (e: any) {
          return fail(e.message);
        }
      }
    );
  }

  // Sólo en modo app: gestionar PROYECTOS (#534). Sin esto, un proyecto creado en
  // la organización equivocada (o con otro nombre) sólo lo arreglaba el humano.
  if (opts.readApp) {
    server.registerTool(
      "list_projects",
      {
        title: "Listar proyectos",
        description:
          "Lista los proyectos guardados en la app, AGRUPADOS POR ORGANIZACIÓN, con su notación, cuántas vistas propias tienen, su fecha y cuál está activo. No depende del selector de organización del header: muestra todos (o sólo los de `org`).",
        inputSchema: {
          org: z
            .string()
            .optional()
            .describe("Sólo los de esta organización (slug). \"\" = sólo los que no tienen organización."),
        },
      },
      async ({ org }) => {
        const r = await opts.readApp!({ kind: "projects" });
        if (!r.ok) return fail(r.error);
        if (r.kind !== "projects") return fail("Respuesta inesperada.");
        return text(formatProjectList(r.projects, org === undefined ? {} : { org: org.trim() || null }));
      }
    );
  }

  if (opts.actOnApp) {
    const resultado = (r: AppActionResult) => (r.ok ? text(`✅ ${r.message}`) : fail(r.error));

    server.registerTool(
      "move_project",
      {
        title: "Mover un proyecto de organización",
        description:
          "Mueve un proyecto de la app a otra organización (la que ve el humano en el selector del header). Acepta el nombre con o sin .json y sin mayúsculas; si dos se parecen, pide el exacto. `org` tiene que existir (list_orgs); \"\" lo deja sin organización.",
        inputSchema: {
          project: z.string().describe("Nombre del proyecto."),
          org: z.string().describe("Organización destino (slug). \"\" = sin organización."),
        },
      },
      async ({ project, org }) =>
        resultado(await opts.actOnApp!({ kind: "move-project", project, org: org.trim() || null }))
    );

    server.registerTool(
      "rename_project",
      {
        title: "Renombrar un proyecto",
        description:
          "Cambia el nombre de un proyecto de la app. No deja dos proyectos con el mismo nombre. Acepta el nombre actual con o sin .json.",
        inputSchema: {
          project: z.string().describe("Nombre actual del proyecto."),
          newName: z.string().describe("Nombre nuevo (sin .json)."),
        },
      },
      async ({ project, newName }) =>
        resultado(await opts.actOnApp!({ kind: "rename-project", project, newName }))
    );

    server.registerTool(
      "delete_project",
      {
        title: "Eliminar un proyecto",
        description:
          "Elimina un proyecto de la app con sus vistas. DESTRUCTIVO sobre el trabajo del humano: exige el nombre EXACTO (con o sin .json), no borra por parecido ni varios a la vez. Si el nombre no existe, dice cuáles hay y no borra nada. Para pestañas sueltas está delete_view.",
        inputSchema: {
          project: z.string().describe("Nombre EXACTO del proyecto a eliminar."),
        },
      },
      async ({ project }) => resultado(await opts.actOnApp!({ kind: "delete-project", project }))
    );
  }

  // Sólo en modo app: recoger lo que el agente ensucia. Crear pestañas sin poder
  // borrarlas dejaba el cupo lleno de duplicados que sólo limpiaba el humano.
  if (opts.actOnApp) {
    server.registerTool(
      "delete_view",
      {
        title: "Eliminar una vista",
        description:
          "Elimina una PESTAÑA (vista custom) del proyecto ACTIVO por su nombre exacto. Es destructivo sobre el trabajo del humano: no borra por coincidencia parcial, no borra varias de una vez y no toca las vistas del sistema. Si el nombre no existe, te dice cuáles hay y no borra nada. Para el diagrama en curso están remove_element y remove_edge: esto opera sobre las pestañas del proyecto, no sobre su contenido.",
        inputSchema: {
          name: z.string().describe("Nombre exacto de la pestaña a eliminar."),
        },
      },
      async ({ name }) => {
        const r = await opts.actOnApp!({ kind: "delete-view", name });
        return r.ok ? text(`✅ ${r.message}`) : fail(r.error);
      }
    );

    server.registerTool(
      "rename_view",
      {
        title: "Renombrar una vista",
        description:
          "Cambia el nombre de una PESTAÑA del proyecto ACTIVO. Es la alternativa NO destructiva a borrar y volver a subir: conserva la vista y su contenido. Falla si ya hay otra pestaña con ese nombre — dos pestañas iguales es justo lo que se está evitando.",
        inputSchema: {
          name: z.string().describe("Nombre exacto de la pestaña actual."),
          newName: z.string().describe("Nombre nuevo."),
        },
      },
      async ({ name, newName }) => {
        const r = await opts.actOnApp!({ kind: "rename-view", name, newName });
        return r.ok ? text(`✅ ${r.message}`) : fail(r.error);
      }
    );
  }

  // Editar el grafo de una VISTA del proyecto, sin reemplazar la pestaña entera
  // (feature 015, #336). Hasta acá la única puerta al lienzo era export_as_view:
  // «agregá un elemento en la vista actual» no existía como acción y lo que el
  // agente escribía moría en el workspace del MCP (#332). Sin `view`, el destino
  // es la vista ABIERTA.
  if (opts.actOnApp) {
    const vista = { view: z.string().optional().describe("Nombre de la vista; sin esto, la vista ABIERTA en la app.") };
    /** Lo que suma la app al presupuesto del agente: medir, preparar las etapas y responder. */
    const ESPERA_EXTRA_DISENO_MS = 10_000;
    const editar = async (request: AppActionRequest, opciones?: { intentos?: number; timeoutMs?: number }) => {
      const r = opciones ? await opts.actOnApp!(request, opciones) : await opts.actOnApp!(request);
      return r.ok ? text(`✅ ${r.message}`) : fail(r.error);
    };

    // Feature 029: el agente tiene cursor. Cada edición de vista ya lo mueve sola;
    // esto es para señalar ANTES de actuar o mientras explica, como haría una persona.
    server.registerTool(
      "point_at",
      {
        title: "Señalar con tu cursor en el lienzo",
        description:
          "Mueve TU cursor en el lienzo del humano —el mismo que ve de un colaborador, con tu nombre— a un elemento, con una nota corta de lo que vas a hacer o estás explicando («voy a partir esto en dos», «acá falta el evento»). No edita nada. Las herramientas que editan una vista (add_view_element, update_view_element, add_view_edge…) ya mueven el cursor solas al elemento que tocan: usá point_at para anunciar ANTES de un cambio grande, para guiar una explicación, o con hide para retirarte. El cursor se va solo a los 15 s sin actividad.",
        inputSchema: {
          element: z.string().optional().describe("Nombre del elemento a señalar, como se ve en el lienzo. Sin esto, sólo cambia la nota."),
          note: z.string().optional().describe("Qué estás haciendo, en una frase corta (máx. 80 caracteres). Se muestra junto a tu nombre."),
          hide: z.boolean().optional().describe("true ⇒ ocultar tu cursor ahora."),
          ...vista,
        },
      },
      async ({ element, note, hide, view }) => editar({ kind: "point-at", element, note, hide, view })
    );

    server.registerTool(
      "add_view_element",
      {
        title: "Agregar un elemento a una vista",
        description:
          "Agrega UN elemento al grafo de una vista del proyecto ACTIVO y el lienzo lo muestra al aplicarse. El tipo se valida contra la notación de esa vista (usá describe_notation si no la sabés). Distinto de add_node, que opera sobre el diagrama del workspace del MCP: esto toca lo que el humano está mirando.",
        inputSchema: {
          name: z.string().describe("Nombre del elemento."),
          type: z.string().describe("Tipo de la notación de la vista."),
          container: z.string().optional().describe("Nombre del contenedor donde va (vacío = suelto)."),
          description: z.string().optional().describe(DESCRIPCION_DEL_ELEMENTO),
          source: z.string().optional().describe(FUENTE_DEL_ELEMENTO),
          tags: z.array(z.string()).optional().describe(TAGS_DEL_ELEMENTO),
          icon: z.string().optional().describe(ICONO_DEL_ELEMENTO),
          ...vista,
        },
      },
      async ({ name, type, container, description, source, tags, icon, view }) =>
        editar({ kind: "add-element", name, type, container, description, source, tags, icon, view })
    );

    server.registerTool(
      "update_view_element",
      {
        title: "Corregir un elemento de una vista",
        description:
          "Cambia el nombre, el tipo, la descripción, el contenedor, las TECNOLOGÍAS, el ICONO o las REFERENCIAS de UN elemento de una vista, nombrándolo como se llama en el lienzo. Si hay dos elementos con ese nombre no elige por vos: te lo dice para que preguntes cuál.",
        inputSchema: {
          name: z.string().describe("Nombre actual del elemento."),
          newName: z.string().optional(),
          type: z.string().optional(),
          description: z.string().optional().describe(DESCRIPCION_DEL_ELEMENTO),
          source: z.string().optional().describe(FUENTE_DEL_ELEMENTO),
          container: z.string().optional(),
          tags: z.array(z.string()).optional().describe(TAGS_DEL_ELEMENTO),
          icon: z.string().optional().describe(`${ICONO_DEL_ELEMENTO} "" lo quita.`),
          metadata: metadataSchema
            .optional()
            .describe(
              "Referencias de DÓNDE VIVE, según el elemento: un servicio → repo, puerto, endpoint; un almacén (base de datos) → puerto, motor, esquema, respaldo (no tiene repo); cualquiera → owner, wiki. Se agregan o reemplazan POR CLAVE y las demás se conservan. Es lo que deja un agente de código para que el siguiente encuentre el componente."
            ),
          subview: z
            .string()
            .optional()
            .describe(
              "SUBPROCESO: nombre de la vista EXISTENTE a la que entra este elemento (lo que la ficha llama «Vista embebida»). El lienzo le pone la marca ⊞ y al abrirlo entra a esa vista. \"\" lo desenlaza. Si la vista todavía no existe, usá add_subview, que la crea y la enlaza."
            ),
          ...vista,
        },
      },
      async ({ name, newName, type, description, source, container, tags, icon, metadata, subview, view }) => {
        // #643: el chat de la ficha puede pulir SU caja (tecnologías, icono,
        // referencias), nunca otra: el mismo alcance que su spec.
        const fueraDeAlcance = errorDeAlcance(opts.focusScope ?? null, name, view);
        if (fueraDeAlcance) return fail(fueraDeAlcance);
        if (icon?.trim() && !esIconoValido(icon.trim())) {
          return fail(`El icono "${icon.trim()}" no está en el catálogo. Buscá uno con list_icons, o no lo pases: sale solo de las tecnologías.`);
        }
        return editar({ kind: "update-element", name, newName, type, description, source, container, tags, icon, metadata, subview, view });
      }
    );

    server.registerTool(
      "add_subview",
      {
        title: "Crear y enlazar un subproceso",
        description:
          "Convierte un elemento en SUBPROCESO: crea una vista nueva para su detalle y lo enlaza a ella en un solo paso (el «+» de «Vista embebida (subproceso)» de la ficha). El lienzo le pone la marca ⊞ y al abrirlo entra a esa vista. Es la forma de dar PROFUNDIDAD sin anidar contenedores (ADR 0002): el Subproceso de BPMN, los Componentes de un Contenedor C4, el detalle de un caso de uso. Después llená la vista nueva con add_view_element / add_view_edge (o set_view_graph) pasando `view` con su nombre.",
        inputSchema: {
          element: z.string().describe("Nombre del elemento que se vuelve subproceso, como se ve en el lienzo."),
          name: z.string().optional().describe("Nombre de la vista de detalle (por defecto, el del elemento)."),
          notation: NOTATION.optional().describe(
            "Notación de la vista de detalle (por defecto, la de la vista del elemento). Un Contenedor C4 se detalla en c4; un Subproceso BPMN, en bpmn."
          ),
          view: z.string().optional().describe("Vista donde está el elemento (por defecto, la abierta)."),
        },
      },
      async ({ element, name, notation, view }) =>
        editar({ kind: "create-subview", element, name, notation, view })
    );

    server.registerTool(
      "remove_view_element",
      {
        title: "Eliminar un elemento de una vista",
        description:
          "Quita UN elemento del grafo de una vista, con las relaciones que lo tocan. Es destructivo sobre el trabajo del humano: nombre exacto, uno por vez.",
        inputSchema: { name: z.string().describe("Nombre del elemento."), ...vista },
      },
      async ({ name, view }) => editar({ kind: "remove-element", name, view })
    );

    server.registerTool(
      "arrange_view",
      {
        title: "Ordenar la disposición de una vista",
        description:
          "Ordena la GEOMETRÍA de una vista sin tocar su estructura. Sin parámetros: ajusta cada contenedor a sus elementos (los óvalos, para que nada quede afuera), separa contenedores encimados y reubica las cajas encimadas; lo que no estorba no se mueve. Con depth \"design\" corre el agente de disposición: prueba cada disposición, el orden de grupos (laneOrder), intercambios de grupos, movimientos de cajas a huecos libres junto a lo que conectan, tus propuestas (proposals: «mover X junto a Y») y el trazo línea por línea; corre varias simulaciones, mide cada hipótesis con lo que ve una persona (cruces, líneas sobre cajas, largas, por el borde o a través de otro grupo, cajas desalineadas) y adopta sólo lo que mejora; devuelve la medida antes → después y cada hipótesis cerrada (✓/✗). round 2, 3… sigue mejorando desde lo actual. Con routing cambia el trazo de TODAS las relaciones (recta, curva, escalonada). Con restore (GraphData en JSON) repone exactamente esa geometría: es como se deshace un reacomodo. Usala para «mejorá las líneas», «se cruzan», «ordená el lienzo», «poné las líneas escalonadas»: set_view_graph no puede, conserva la posición vieja de cada caja.",
        inputSchema: {
          depth: z.enum(["local", "design"]).optional().describe("design ⇒ agente de disposición con hipótesis medidas."),
          round: z.number().int().min(1).max(5).optional().describe("Ronda de «seguir mejorando» (con depth design)."),
          laneOrder: z.array(z.string()).optional().describe("Orden de los grupos de primer nivel, por nombre."),
          proposals: z
            .array(z.object({ mover: z.string(), juntoA: z.string() }))
            .max(5)
            .optional()
            .describe("Movimientos que propones tras mirar el lienzo: mover la caja «mover» junto a la caja «juntoA». Se prueban y miden; los que no mejoran se descartan."),
          routing: z.enum(["straight", "curved", "orthogonal"]).optional().describe("Trazo de todas las relaciones."),
          restore: z.string().optional().describe("GraphData en JSON cuya geometría se repone (deshacer)."),
          ...vista,
        },
      },
      async ({ view, depth, round, laneOrder, proposals, routing, restore }) => {
        let previo: GraphData | undefined;
        if (restore !== undefined) {
          try {
            previo = JSON.parse(restore);
          } catch (e: any) {
            return fail(`restore no es JSON válido: ${String(e?.message ?? e)}`);
          }
        }
        // El agente de disposición corre en la app hasta su presupuesto por
        // ronda: con la espera de una acción común (2,5 s) el main lo daba por
        // perdido y lo pedía de nuevo, y la app diseñaba dos y tres veces.
        const diseno = depth === "design" && !routing && previo === undefined;
        return editar(
          { kind: "arrange", view, depth, round, laneOrder, proposals, routing, restore: previo },
          diseno ? { intentos: 1, timeoutMs: PRESUPUESTO_DISENO_MS * (round ?? 1) + ESPERA_EXTRA_DISENO_MS } : undefined
        );
      }
    );

    server.registerTool(
      "add_view_edge",
      {
        title: "Relacionar dos elementos de una vista",
        description:
          "Conecta dos elementos de una vista NOMBRÁNDOLOS (no por id). La etiqueta explica la relación: en C4 una flecha sin explicar no dice nada.",
        inputSchema: {
          from: z.string().describe("Nombre del elemento origen."),
          to: z.string().describe("Nombre del elemento destino."),
          label: z.string().optional(),
          dashed: z.boolean().optional().describe("true → línea punteada."),
          arrow: z.enum(["end", "both", "none"]).optional(),
          ...vista,
        },
      },
      async ({ from, to, label, dashed, arrow, view }) =>
        editar({ kind: "add-edge", from, to, label, dashed, arrow, view })
    );

    server.registerTool(
      "update_view_edge",
      {
        title: "Corregir una relación de una vista",
        description:
          "Cambia la etiqueta, el estilo o la DIRECCIÓN de una relación entre dos elementos de una vista. Encuentra la relación aunque la nombres al revés de como está dibujada; `invert: true` es el «invertí esa flecha».",
        inputSchema: {
          from: z.string(),
          to: z.string(),
          label: z.string().optional(),
          dashed: z.boolean().optional(),
          arrow: z.enum(["end", "both", "none"]).optional(),
          invert: z.boolean().optional().describe("true → da vuelta la relación."),
          ...vista,
        },
      },
      async ({ from, to, label, dashed, arrow, invert, view }) =>
        editar({ kind: "update-edge", from, to, label, dashed, arrow, invert, view })
    );

    server.registerTool(
      "remove_view_edge",
      {
        title: "Eliminar una relación de una vista",
        description: "Quita la relación entre dos elementos de una vista, sin tocar los elementos.",
        inputSchema: { from: z.string(), to: z.string(), ...vista },
      },
      async ({ from, to, view }) => editar({ kind: "remove-edge", from, to, view })
    );

    server.registerTool(
      "set_view_graph",
      {
        title: "Reemplazar el grafo de una vista",
        description:
          "Reemplaza el CONTENIDO de una vista con un GraphData completo, conservando la posición que el humano le dio a lo que ya estaba (se reconcilia por nombre). Es la puerta del modo creativo: un diagrama entero de una sola vez. Un grafo sin elementos se rechaza — el lienzo no queda en blanco.",
        inputSchema: {
          graph: z.string().describe("GraphData completo en JSON."),
          allowRemovals: z
            .boolean()
            .optional()
            .describe(
              "true = quitar A PROPÓSITO los elementos y relaciones de la vista que el grafo no trae. Sin esto, un grafo que pierde algo se rechaza con la lista: para cambios chicos usá update_view_element / add_view_edge, que no tocan lo demás."
            ),
          ...vista,
        },
      },
      async ({ graph, allowRemovals, view }) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(graph);
        } catch (e: any) {
          return fail(`El grafo no es JSON válido: ${String(e?.message ?? e)}`);
        }
        return editar({ kind: "set-graph", graph: parsed as any, allowRemovals, view });
      }
    );

    // Feature 019: escribir el CONTRATO de una caja del lienzo sin pasar por el
    // workspace del MCP ni reemplazar la pestaña (antes: get_view importAs →
    // set_element_spec → export_as_view replace, que pisa la vista entera).
    server.registerTool(
      "set_view_element_spec",
      {
        title: "Escribir la spec de un elemento de la vista",
        description:
          "Escribe la especificación de UN elemento de una vista de la app, nombrándolo como se llama en el lienzo, y la ficha la muestra al momento en su tab «Spec». Misma forma que set_element_spec (pasos con escenarios Given/When/Then, requisitos, criterios medibles, entidades, casos límite), pero sobre lo que el humano está mirando, no sobre el diagrama del workspace. Por defecto REEMPLAZA; con `merge: true` COMPLETA sin pisar lo que ya escribió una persona (es lo que conviene tras get_focused_element). Una spec vacía sin merge borra la que hubiera. Dos elementos con ese nombre ⇒ no elige: te lo dice. Lo que la fuente no decide NO se inventa: `needsClarification`.",
        inputSchema: {
          name: z.string().describe("Nombre del elemento tal como está en el lienzo (o su id)."),
          spec: specSchema.describe("La especificación (completa, o el parche si `merge` es true)."),
          merge: z.boolean().optional().describe("`true` = PARCHE: suma a lo que había y conserva lo que no mandás."),
          ...vista,
        },
      },
      async ({ name, spec, merge, view }) => {
        // #462: con alcance (el chat de la ficha) sólo la caja abierta; antes
        // eso lo sostenía el prompt y el agente podía pisar la spec de otra.
        const fueraDeAlcance = errorDeAlcance(opts.focusScope ?? null, name, view);
        if (fueraDeAlcance) return fail(fueraDeAlcance);
        return editar({ kind: "set-spec", name, spec, merge, view });
      }
    );
  }

  if (opts.exportMermaidToApp) {
    server.registerTool(
      "export_mermaid_view",
      {
        title: "Enviar diagrama Mermaid a la app",
        description:
          "Crea una VISTA Mermaid nueva (pestaña) en el proyecto ACTIVO de la app con el código Mermaid dado y lo muestra renderizado. Vale para CUALQUIER diagrama Mermaid: sequenceDiagram (secuencia), flowchart, classDiagram, stateDiagram-v2, erDiagram, gantt, etc. No usa el modelo de nodos/aristas (no requiere diagramId); pasa el código completo. Requiere un proyecto abierto en la app. OJO: en sequenceDiagram no uses 'actor' como identificador de participante (es palabra reservada): usa un alias, p. ej. `actor U as Usuario`.",
        inputSchema: {
          name: z.string().describe("Nombre de la pestaña de la vista."),
          code: z
            .string()
            .describe(
              "Código Mermaid completo, empezando por su palabra clave (sequenceDiagram, flowchart TD, classDiagram, ...)."
            ),
        },
      },
      async ({ name, code }) => {
        if (!code.trim()) return fail("El código Mermaid está vacío.");
        const delivered = await opts.exportMermaidToApp!(name, code);
        if (delivered) return text(`✅ Vista Mermaid "${name}" enviada al proyecto activo de la app.`);
        return fail(
          "La app no tiene ventana activa; abre Processflow Architect y reintenta."
        );
      }
    );
  }

  server.registerTool(
    "import_diagram",
    {
      title: "Importar diseño existente",
      description:
        "Carga un .json como un diagrama editable nuevo, para retomar un diseño previo. Acepta dos formatos: (1) GraphData de la app o de export_to_app — mínimo `{\"nombre_proyecto\":\"X\",\"agregados\":[],\"big_picture\":{\"nodos\":[{\"id\":\"a\",\"nombre\":\"A\",\"tipo_elemento\":\"Evento\"}],\"aristas\":[]}}`; (2) un diagrama del workspace — `{\"meta\":{\"nombre_proyecto\":\"X\",\"notation\":\"bpmn\"},\"nodes\":[{\"id\":\"a\",\"nombre\":\"A\",\"tipo_elemento\":\"Tarea\",\"container\":\"pool\"}],\"edges\":[{\"fuente\":\"a\",\"destino\":\"b\"}]}`. Un formato desconocido o un archivo sin elementos es un error, nunca un import vacío.",
      inputSchema: {
        path: z
          .string()
          .describe("Ruta al .json. Si es relativa, se resuelve contra el workspace del servidor (no contra el directorio del proceso)."),
        notation: NOTATION.optional(),
        relayout: z
          .boolean()
          .default(false)
          .describe(
            "true para rehacer el layout al importar. Un .json de la app trae posiciones guardadas: sin esto conserva su disposición original."
          ),
      },
    },
    async ({ path: p, notation, relayout: rehacer }) => {
      // Relativa ⇒ contra el workspace: contra el cwd del proceso terminaba en
      // `/` dentro de la app empaquetada (ENOENT en `/import-…`, #533).
      const ruta = path.isAbsolute(p) ? p : path.resolve(opts.workspace, p);
      let data: unknown;
      try {
        data = JSON.parse(await fs.readFile(ruta, "utf8"));
      } catch (e: any) {
        return fail(`No pude leer/parsear "${ruta}": ${e.message}`);
      }
      // Precedencia: notación explícita del param → la que trae el propio .json → ddd.
      const leido = interpretarImportacion(data, notation as NotationId | undefined);
      if (!leido.ok) return fail(`No se importó "${ruta}": ${leido.error}`);
      const model = rehacer ? relayout(leido.model) : leido.model;
      const id = await freshId(slugify(model.meta.nombre_proyecto || "importado"));
      const org = await activeOrg();
      await saveModel(id, model, org);
      // Igual que create_diagram: retomar un diseño es empezar a trabajar en él.
      await writePinned(id);
      return text(
        `Importado y FIJADO como diagramId="${id}" en ${org ? `la organización "${org}"` : "el workspace sin organización"} (${textoConteo(contarModelo(model))}, ${model.edges.length} aristas; formato ${leido.formato === "workspace" ? "del workspace" : "GraphData"})${
          rehacer ? ", con el layout rehecho" : ". Trae la disposición del archivo; usa relayout_diagram si querés recalcularla"
        }.`
      );
    }
  );

  // Importar Mermaid es REDIBUJAR, no convertir (ADR 0006 · #540): la fuente
  // aporta participantes, cajas y relaciones; la geometría la pone la
  // disposición legible y lo que no llega al dibujo se dice en el ledger.
  server.registerTool(
    "import_mermaid",
    {
      title: "Importar Mermaid",
      description:
        "Redibuja un diagrama Mermaid como diagrama editable nuevo y lo deja fijado. Acepta `.mmd`/`.mermaid` o un Markdown con bloques ```mermaid (elegí cuál con `block`). Gramáticas: flowchart/graph (los tipos van en la etiqueta como `<i>Tipo</i>` o `:::slug`; sin tipo entra el de la notación y se avisa) y sequenceDiagram (participantes → líneas de vida, mensajes en orden, alt/opt/loop/par → fragmentos; entra en la notación que declara línea de vida, hoy uml). Devuelve los hallazgos y un ledger de fidelidad con lo que no llegó al dibujo (notas, activaciones, estilos).",
      inputSchema: {
        path: z
          .string()
          .describe("Ruta al .mmd/.mermaid/.md. Si es relativa, se resuelve contra el workspace del servidor."),
        notation: NOTATION.optional().describe("Notación con que leer un flowchart (por defecto la inicial de la app). Una secuencia entra en la notación que declara línea de vida."),
        block: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Qué bloque ```mermaid del Markdown importar, desde 0 (por defecto el primero)."),
        name: z.string().optional().describe("Nombre del diagrama (por defecto, el del archivo)."),
      },
    },
    async ({ path: p, notation, block, name }) => {
      const ruta = path.isAbsolute(p) ? p : path.resolve(opts.workspace, p);
      let texto: string;
      try {
        texto = await fs.readFile(ruta, "utf8");
      } catch (e: any) {
        return fail(`No pude leer "${ruta}": ${e.message}`);
      }
      const r = importarMermaid(texto, ruta, { notation: notation as NotationId | undefined, bloque: block, nombre: name });
      if (!r.ok) {
        const lista = r.bloques.length
          ? `\nBloques del archivo: ${r.bloques.map((b) => `[${b.indice}] ${b.cabecera}`).join(" · ")}.`
          : "";
        return fail(`No se importó: ${r.error}${lista}`);
      }
      const id = await freshId(slugify(r.nombre));
      const org = await activeOrg();
      await saveModel(id, r.model, org);
      await writePinned(id);
      const partes = [
        `Importado (redibujado) y FIJADO como diagramId="${id}" en ${org ? `la organización "${org}"` : "el workspace sin organización"} (${textoConteo(contarModelo(r.model))}, ${r.model.edges.length} aristas; notación ${r.model.meta.notation}${
          r.bloques.length > 1 ? `; bloque ${block ?? 0} de ${r.bloques.length}` : ""
        }).`,
        formatLedger(r.ledger),
      ];
      if (r.hallazgos.length) partes.push(`Hallazgos del parser:\n- ${r.hallazgos.join("\n- ")}`);
      partes.push("Siguiente: validate_diagram para la calidad, review_diagram antes de exportar.");
      return text(partes.join("\n\n"));
    }
  );
}
