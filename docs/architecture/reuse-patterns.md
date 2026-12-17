# Catálogo de reuso — lo que ya está resuelto en este repo

Este archivo existe para responder una sola pregunta antes de escribir código:
**¿esto ya tiene abstracción?** El hook `reuse-guard` bloquea el boilerplate de las filas
marcadas con 🔒; el resto es criterio.

| Necesidad | Ya existe | No hagas |
|---|---|---|
| 🔒 Tipos de componente, iconos, formas, paletas, guía para la IA | `src/lib/notations.ts` (registro por notación DDD/BPMN/C4/UML) | declarar otra lista de tipos o cablear literales (regla NOTACION de `scripts/repo-lint.mjs`) |
| Ayuda/semántica de cada tipo | `src/lib/notation-help.ts` | escribir textos de ayuda en el componente |
| Logo de una tecnología en una caja (nube, base, lenguaje, SaaS…) | `src/lib/icons/catalog.ts` (`buscarIconos`, `iconoDeCatalogo`) sobre el catálogo generado por `npm run icons:build` desde `scripts/icon-catalog.manifest.json`; `IconoDeElemento` en el lienzo (spec 025) | pegar un SVG a mano en un componente, importar `simple-icons` entero o un icono sin licencia declarada |
| Medir y ajustar un color al contraste exigido | `validarPerfil` / `ajustarAlUmbral` en `src/lib/brand/profile.ts` sobre `a11y/contrast.ts` (spec 023) | un umbral a ojo o un `if (color === …)` |
| Leer un sitio ajeno desde la app | `brandFetchSite` → `main/services/brand-site.ts` (https, 1 redirección, 1 MB, 10 s) y la capacidad `marcaDesdeSitio` | `fetch` desde el renderer (CSP) o un IPC nuevo sin topes |
| Entregar el lienzo como archivo (SVG, PNG, página HTML) | `serializarLienzo` en `src/components/graph/designer/export-canvas.ts` (única serialización) + `paginaHtml`/`verificarPagina` en `src/lib/export/html-page.ts` (spec 024) | una segunda forma de clonar el `<svg>` o un HTML armado a mano en un componente |
| Cómo se dibuja un tipo cuando el lienzo no usa su color canónico (lámina, export) | `src/lib/skin.ts`: `nodeTreatment` / `edgeTreatment` sobre tokens `ed-*`; el tratamiento se declara en `NotationElement.treatment` o se deduce del rol (spec 022) | un `if (tipo === …)` de colores en el lienzo, o un hex suelto: el tema y el perfil de marca cambian el token, no el JSX |
| ¿Cuánto aguanta un diagrama antes de dejar de leerse? | `Notation.budget` en `src/lib/notations.ts` + regla `PRESUPUESTO` de `src/lib/mcp/quality.ts` (ADR 0006) | un tope de nodos inventado en el consumidor: el presupuesto es notación |
| 🔒 Llamar al proceso main desde la UI | `hostBridge()` de `src/lib/host-bridge.ts` (hoy lo atiende `preload.ts`; en la edición web, un adaptador inyectado con `setHostBridge`) | `ipcRenderer` directo en `src/`, ni leer `window.electronAPI` fuera de ese módulo (regla PUENTE de `scripts/repo-lint.mjs`, ADR 0005) |
| Mostrar u ocultar algo según lo que el host puede hacer | `capacidadesHost()` de `src/lib/host-bridge.ts` (`mcpServidor`, `chatCli`, `motorCli`, `modelosLocales`, `iaRemota`…; cada una exige todos los métodos que usa su pantalla) | preguntar «¿estoy en Electron?»: la edición web tiene unas capacidades y no otras |
| 🔒 Generación con proveedor de nube | `main/services/ai-remote.ts` vía `fetch` | agregar un SDK de nube como dependencia |
| Una función nueva de IA | declarar una `AiTask` en `src/lib/ai/tasks.ts` | tocar `src/lib/ai/router.ts` o `providers.ts` |
| Elegir motor local vs. nube | `src/lib/ai/remote-settings.ts` (`local` · `hybrid` · `remote`) | condicionales de proveedor esparcidos |
| Meter el grafo en un prompt | `src/lib/ai/graph-toon.ts` (poda geometría, tabula arrays) | serializar `GraphData` a JSON crudo |
| Filtrar/preparar el grafo para el lienzo | `src/lib/graph-processor.ts` (con sus redes de seguridad) | filtrar nodos en el componente |
| Ocultar/mostrar elementos del lienzo (menú «Filtros») | `src/lib/graph-filters.ts` — opciones por notación de la VISTA, conjunto de OCULTOS, `applyGraphFilters` al dibujar | recalcular visibles en el componente, o guardar "visibles" (resucita lo oculto al aparecer un tipo nuevo) |
| Construir/validar un diagrama programáticamente | `src/lib/mcp/diagram-builder.ts` + `src/lib/mcp/to-mermaid.ts` | armar el objeto `GraphData` a mano |
| Renderizar Mermaid | `src/lib/mermaid-diagram.ts` | invocar mermaid-cli desde un componente |
| Prompt de plantilla para la IA | `src/lib/template-prompt.ts` | concatenar strings de prompt en el llamador |
| Tipos del dominio (nodos, aristas, vistas) | `src/lib/types.ts`, `src/lib/views-types.ts` | redeclarar interfaces parecidas |
| Utilidades de markdown / artefactos | `src/lib/markdown-utils.ts`, `src/lib/artifacts/` | parsear markdown a mano |
| Icono de un artefacto | `src/components/ai-panel/artifact-icon.tsx` (`iconForArtifact`, mapa nombre→lucide) | poner `FileText`/`Workflow` fijo, o un `switch` por `kind` |
| Ver un artefacto en modal | `src/components/ai-panel/ArtifactViewerDialog.tsx` | duplicar el `Dialog` con el markdown del artefacto |
| Pedir un artefacto concreto al agente | `src/lib/artifacts/request.ts` + `requestedKind` de `runLitertAgent` | inyectar la orden a mano en el mensaje del usuario |
| Versión, canal beta, crédito y enlaces | `src/lib/credits.ts` | escribir la versión o los links de autoría en un componente |
| Punta y trazo de una arista según la relación (UML: herencia, composición…) | `src/lib/edge-relations.ts` (`relationStyle`, `edgeIsDashed`) + los marcadores `uml-*` del `<defs>` del lienzo | pintar todas las relaciones con la misma flecha, o decidir el `strokeDasharray` en el componente |
| Acento de una acción asistida por IA («Sugerir», «Siguiente paso») | tokens `ai` del tema: `text-ai`, `bg-ai-surface`, `border-ai-border` (`src/app/globals.css` + `tailwind.config.ts`) | `text-purple-600` u otro color crudo pensado para fondo blanco: la app se muestra oscura y queda a 2,4:1 (regla TOKENS + `theme-contrast.test.ts`) |
| 🔒 Consultar un registro con una clave que viene de afuera (tecla, dato guardado, MCP) | `src/lib/registro.ts` (`enRegistro`, `deRegistro`, `clavesDe`) | `clave in REGISTRO` ni `REGISTRO[clave]` ni `hasOwnProperty` a mano: `in` ve el prototipo y `"toString"` da clave válida (regla REGISTRO de `scripts/repo-lint.mjs`, #282) |
| Leer texto en voz alta (español, local) | `src/lib/tts/` (`fonematizar` de `g2p-es.ts`, `textoHablable`/`partirEnFrases`, catálogo y ajustes de `kokoro-catalogo.ts`) + `useLeerEnVoz` y el worker `src/workers/kokoro.worker.ts`; el modelo lo baja y sirve el main (`main/services/kokoro-models.ts`, #605) | `speechSynthesis`, el `phonemizer` de kokoro-js (sólo inglés) o espeak-ng con español (GPL-3), o bajar el modelo desde el renderer (CSP) |
| Razonar, consultar o explicar el modelo («¿qué termina provocando X?», «¿por qué?») | la fachada `src/lib/ontology/` (`index.ts`): `construirConocimiento` (memo por contenido), `consultar`/`camino`/`explicar`/`resolver`, `PREGUNTAS_COMPETENCIA`; el MCP con `query_knowledge`/`find_path`/`explain_fact`/`ask_competency`, el agente con `consultar_grafo`/`camino`/`por_que` (spec 027, ADR 0007) | recorrer `nodes`/`edges` a mano para responder una relación de varios saltos, o hacerlo con un prompt |
| Qué SIGNIFICA una flecha | `predicado` en la arista + `NOTATION_PREDICATES`/`UNIVERSAL_PREDICATES` por rol en `src/lib/notations.ts`; `sugerirPredicado`/`validarPredicado` en `ontology/predicate-guess.ts` | interpretar la etiqueta libre (`descripcion`) en el consumidor |
| Una regla semántica nueva de calidad (cardinalidad, atributo requerido, prohibido…) | una forma en `NOTATION_SHAPES` (`notations.ts`), que valida `ontology/validate.ts` y hereda `quality.ts`/`validate_diagram` | un `if` nuevo en `src/lib/mcp/quality.ts` |
| Contexto del modelo para la IA alrededor de lo que se pregunta | `contextoParaIA` + `focoDeTexto` en `src/lib/ontology/context.ts` (GraphRAG local, con presupuesto) | meter el grafo entero o lo deducido sin recortar |
| Exportar el conocimiento (JSON-LD / Turtle) | `exportarConocimiento` en `src/lib/ontology/exportar.ts` (sobre `rdf.ts`, `jsonld.ts` y `turtle.ts`) | serializar RDF a mano en un componente |
| Comparar el conocimiento de dos versiones | `diffConocimiento`/`conocimientoDeTablero`/`resumirDiff` en `src/lib/ontology/diff.ts` | guardar snapshots del proyecto (el historial se deriva, R-09) |
| Sumar al lienzo lo que llega de un `DiagramModel` | `fusionarEnLienzo` en `src/lib/canvas-merge.ts` (empareja por id, no mueve lo existente) | mezclar los `Map` de nodos y flechas en el componente |
| Darle a un agente carpetas, archivos o textos del humano | `useReference()` (`leerLlamados`) + `ContextPicker`/`ContextChips`, sobre `src/lib/context-resources.ts` y `main/services/context-files.ts`; siempre selectivo | otro selector de archivos, una ruta escrita a mano o inyectar el contexto sin que lo llamen |
| Componentes de UI base | `src/components/ui/` (shadcn) | escribir un botón/diálogo desde cero |

## Cómo se agrega una fila

Cuando el `reviewer` o `/lesson` detectan una reimplementación, la mejora es: (1) documentar la
abstracción aquí y (2) —si el patrón es detectable por regex— agregar la regla a
`.claude/harness.config.json` → `reuse`, con su `see`. El self-test verifica que ese `see` exista.
