# Servidor MCP — Processflow Architect

Servidor **MCP (Model Context Protocol)** que deja a **Claude Code**, **Codex** o cualquier
cliente MCP **diseñar y editar diagramas** (Event Storming DDD, BPMN, C4, UML, entidad-relación)
en Processflow Architect: lee tus documentos o tu código, construye el diagrama trazado a la
fuente, lo valida, te lo muestra para revisión y lo lleva al lienzo. Con la app abierta trabaja
**en vivo, como un colaborador más**: ves su cursor, con su nombre, sobre lo que está tocando.

Todo corre en tu máquina. El servidor no llama a ningún servicio externo.

- **¿Primera vez?** [Tutorial paso a paso](TUTORIAL.md): del arnés conectado al primer diagrama en vivo.
- [Cómo conectarse](#cómo-conectarse) — tres modos; elegí por la tabla.
- [El agente en vivo](#el-agente-en-vivo-cursor-y-pantalla) — cursor, pantalla, edición del lienzo.
- [Herramientas](#herramientas) — el catálogo completo, por fase.
- [Flujos típicos](#flujos-típicos)
- [Configuración](#configuración)
- [Si no conecta](#si-no-conecta)

Cómo está hecho por dentro y cómo se agrega una herramienta: [`docs/architecture/mcp.md`](../docs/architecture/mcp.md).

## Cómo conectarse

| Modo | Necesita | La app tiene que estar abierta | Lienzo en vivo | Para quién |
|---|---|---|---|---|
| **Directo** (stdio) — recomendado | la app instalada, **o** el repo clonado | **No** | Sí, cuando la app está abierta con su servidor activo | uso diario desde cualquier carpeta |
| **App** (HTTP) | la app abierta con Ajustes → Servidor MCP activo | Sí: si está cerrada, el cliente **falla al conectar** | Sí | clientes que sólo aceptan una URL |
| **Repo** (stdio, `.mcp.json`) | el repo como directorio de trabajo | No | No (deja un `.json` para importar) | desarrollar el propio servidor |

### Directo — sin abrir la app

El cliente lanza el servidor él mismo, así que **conecta siempre**. Trabaja sobre el workspace de
la app (los diagramas que diseñes son los que la app ve). En cada llamada mira si la app está
abierta con su servidor MCP activo:

- **está** → la llamada se atiende en la app: todas las herramientas, ediciones visibles en el
  lienzo al momento, tu cursor, captura de pantalla;
- **no está** → se atiende local: diseñar, validar, revisar, exportar a `.json`. Una herramienta
  que exige el lienzo responde que hay que abrir la app.

Abrir o cerrar la app a mitad de sesión **no obliga a reconectar**: el cliente recibe el aviso
de que la lista de herramientas cambió y la siguiente llamada ya va por el camino nuevo.

**Con la app instalada** (sin repo): Ajustes → Servidor MCP muestra el bloque «Conexión directa»
listo para copiar, con las rutas reales de tu instalación. Tiene esta forma:

```json
{
  "mcpServers": {
    "processflow-architect": {
      "type": "stdio",
      "command": "/Applications/Processflow-Architect.app/Contents/MacOS/Processflow-Architect",
      "args": ["/Applications/Processflow-Architect.app/Contents/Resources/app.asar/build/main/mcp-stdio.js"],
      "env": { "ELECTRON_RUN_AS_NODE": "1", "PROCESSFLOW_WORKSPACE": "<userData>/mcp-workspace" }
    }
  }
}
```

`ELECTRON_RUN_AS_NODE=1` hace que el binario corra como Node: **no abre ninguna ventana** y
convive con la app abierta.

En Linux con **AppImage** Ajustes no ofrece este bloque: el binario vive en un montaje temporal
que cambia en cada arranque. Ahí la conexión directa necesita el repo clonado.

**Con el repo clonado**:

```bash
npm run mcp:config                # bloque JSON (`mcpServers`) con las rutas absolutas de este clon
npm run mcp:config -- --claude    # + el comando `claude mcp add-json … --scope user`
npm run mcp:config -- --codex     # tabla TOML para `~/.codex/config.toml` + `codex mcp add …`
npm run mcp:config -- --agy       # JSON de Antigravity (`~/.gemini/config/mcp_config.json`) + `agy mcp add …`
npm run mcp:config -- --opencode  # JSON de opencode (clave `mcp`)
npm run mcp:config -- --codex --command   # sólo el comando, para pegar o encadenar
```

El bloque lanza `node <repo>/node_modules/tsx/dist/cli.mjs <repo>/mcp-server/index.ts --direct`:
con rutas absolutas funciona desde **cualquier** carpeta.

### App — HTTP

Processflow Architect → Ajustes → Servidor MCP → «Activar servidor», y en el cliente:

```json
{ "mcpServers": { "processflow-architect": { "type": "http", "url": "http://127.0.0.1:7331/mcp" } } }
```

Escucha sólo en `127.0.0.1`, está apagado por defecto y sólo existe mientras la app está
abierta. Si tu cliente arranca con la app cerrada, este modo da error de conexión: usá el directo.

### El bloque de cada arnés

El servidor es el mismo; cambia dónde y cómo lo registra cada cliente. Ajustes → Servidor MCP y
la guía `/mcp` de la app tienen un selector de arnés que arma el bloque (y el comando de alta de
una línea, si el arnés lo tiene) con las rutas reales; en el repo lo hace `npm run mcp:config`.
La fuente de esos formatos es `src/lib/harnesses.ts` (`mcpConfigBlock`).

| Arnés | Archivo | Forma | Comando de alta |
|---|---|---|---|
| Claude Code | `.mcp.json` (proyecto) o alcance de usuario | `mcpServers.<n>` con `type: "http"\|"stdio"` | `claude mcp add-json <n> '<json>' --scope user` |
| Codex | `~/.codex/config.toml` | tabla `[mcp_servers.<n>]` (`url`, o `command`/`args` y `[mcp_servers.<n>.env]`) | `codex mcp add <n> --url <url>` · `codex mcp add <n> --env K=V -- <comando>` |
| Antigravity | `~/.gemini/config/mcp_config.json` | `mcpServers.<n>` con `serverUrl` (HTTP) o `command`/`args`/`env` | `agy mcp add <n> <url>` · `agy mcp add -e K=V <n> -- <comando>` |
| opencode | `opencode.json` | `mcp.<n>` con `type: "remote"\|"local"`, `command` como arreglo, `environment` | no tiene: se pega el bloque |

Verificado en vivo (2026-12-06): Codex 0.171.0 (`codex mcp list` lee la tabla generada) y
opencode 1.14.25 (conecta). El de Antigravity 1.4.10 se verificó en su forma de workspace
(`.agents/mcp_config.json`, la que usa el chat de la ficha); el alta global con `agy mcp add`
sigue el formato documentado y **no se ejecutó**.

### Repo — `.mcp.json`

Abrir este repositorio con Claude Code alcanza: el `.mcp.json` registra
`npx tsx mcp-server/index.ts`. Usa el directorio de trabajo como workspace y **no** habla con la
app: `export_to_app` deja un `.json` que se carga con «Importar diagrama». Es el modo para
desarrollar el servidor sin depender de nada más.

## El agente en vivo: cursor y pantalla

Con la app abierta (modo directo o HTTP) el agente no trabaja a ciegas ni a escondidas:

| | Herramienta | Qué pasa |
|---|---|---|
| **Ve** | `get_screen` | Recibe una imagen de la **ventana entera** tal como la ves —encabezado, pestañas, lienzo con tu zoom, ficha y paneles abiertos, cursores— más el estado en texto. No mueve nada. |
| | `get_view_image` | Recibe el **diagrama completo** de la vista abierta, encuadrado, aunque no entre en pantalla. Sirve para ver cruces y solapes. |
| | `get_app_state` | Proyecto, notación, vistas, cupo, ficha abierta, rama. Es la primera llamada. |
| **Señala** | `point_at` | Mueve **su cursor** en tu lienzo a un elemento, con una nota corta («voy a partir esto en dos»). No edita. |
| **Edita** | `add_view_element`, `update_view_element`, `add_view_edge`… | El cambio aparece en el lienzo al aplicarse y el cursor del agente va solo al elemento tocado, que queda resaltado con su color. |

El cursor del agente es el mismo que el de un colaborador humano: lleva el nombre del cliente
(`claude-code`, `codex`…), se va solo a los 15 s sin actividad y, en un **proyecto compartido**,
lo ven también las demás personas de la sala como un participante aparte.

El ciclo que funciona: `get_screen` → `point_at` (anunciar) → editar → `get_screen` o
`get_view_image` (comprobar).

## Herramientas

Las marcadas **app** necesitan la app abierta; en el modo directo aparecen solas cuando la app
está, y en el modo repo no existen.

### Contexto

| Herramienta | Para qué |
|---|---|
| `get_app_state` | Qué proyecto está abierto, con qué notación, qué vistas hay, cuánto cupo queda y qué ficha mira el humano. Sin la app, lo dice. |
| `get_screen` **app** | La ventana entera de la app, en imagen, más el estado. |
| `get_view_image` **app** | El diagrama de la vista abierta, en imagen, encuadrado a todo el contenido. |
| `list_notations` · `describe_notation` | Notaciones soportadas con su guía; tipos válidos de una (el valor exacto de `type`). |
| `get_ontology` | Las clases y relaciones que una notación admite, y qué significa cada una. |
| `list_icons` | Buscar logos de tecnología para `icon`. |

### Leer el trabajo del humano

| Herramienta | Para qué |
|---|---|
| `list_views` · `get_view` **app** | Las pestañas de un proyecto y el contenido de una (resumen + Mermaid); con `importAs` la trae como diagrama editable. |
| `get_focused_element` **app** | La caja cuya ficha está abierta, entera: tipo, descripción, spec, metadatos, adjuntos, vecinos. |
| `get_view_element` **app** | La misma ficha de cualquier caja, por nombre. |
| `list_artifacts` · `get_artifact` **app** | Los documentos que generó la IA de la app (drivers, riesgos, ADRs…). |
| `list_projects` **app** | Los proyectos guardados, por organización. |

### Organizaciones y diagramas del workspace

| Herramienta | Para qué |
|---|---|
| `list_orgs` · `create_org` · `use_org` · `rename_org` · `delete_org` | Agrupar diagramas por organización y aislar lo que el agente ve. |
| `create_diagram` | Abrir un diagrama (nombre + notación) y dejarlo fijado. |
| `list_diagrams` · `get_diagram` · `use_diagram` | Listar con su vocabulario, ver resumen + Mermaid, fijar el de trabajo. |
| `move_diagram` · `delete_diagram` | Mover a otra organización; borrar por id exacto. |
| `import_diagram` | Cargar un `.json` (GraphData o formato del workspace) como diagrama editable. |
| `import_mermaid` | Redibujar un Mermaid (`flowchart`, `sequenceDiagram`) como diagrama editable. |

### Construir (en el workspace)

| Herramienta | Para qué |
|---|---|
| `add_container` · `add_node` · `add_edge` | Contenedores, nodos y relaciones, cada uno con su `source` (de dónde sale en la fuente). |
| `add_message` · `move_message` · `add_fragment` | Diagramas de secuencia: mensajes en orden y fragmentos combinados. |
| `update_element` · `update_edge` | Corregir sin borrar y recrear (conserva id, citas y geometría). |
| `set_edge_predicate` | Fijar qué significa una relación (predicado de la ontología). |
| `remove_element` · `remove_edge` | Borrar un elemento con sus relaciones, o una relación. |
| `set_project_meta` · `add_read_model` · `remove_read_model` | Notas, hotspots y modelos de lectura del proyecto. |
| `relayout_diagram` | Rehacer la disposición; `strategy: "auto"` elige y dice por qué. |
| `render_mermaid` | Vista previa en Mermaid. |

### Especificaciones y material

| Herramienta | Para qué |
|---|---|
| `set_element_spec` · `get_element_spec` · `spec_to_markdown` · `review_specs` | La especificación de cada caja: escribirla, leerla, pasarla a Markdown y ver qué falta. |
| `attach_source` · `list_sources` · `read_source` · `remove_source` | Documentos fuente del diagrama, para citar por rango. |
| `attach_element_doc` · `list_element_docs` · `read_element_doc` · `remove_element_doc` · `search_docs` | Material adjunto a una caja y búsqueda en todo lo adjunto. |

### Conocimiento

| Herramienta | Para qué |
|---|---|
| `link_elements` | Declarar que dos elementos de diagramas distintos son el mismo concepto. |
| `query_knowledge` · `find_path` · `explain_fact` · `ask_competency` | Consultar el modelo como grafo: patrones, caminos, por qué afirma algo, preguntas de competencia. |
| `export_knowledge` | Exportar el conocimiento en JSON-LD o Turtle. |

### Revisar

| Herramienta | Para qué |
|---|---|
| `validate_diagram` | ¿La app puede importar esto? Tipos, ids, aristas colgantes, aislados, más hallazgos de calidad. |
| `review_diagram` | El paquete para el humano: historia, tabla «elemento ← fuente», decisiones, pendientes, veredicto. |
| `suggest_views` | Cortes cuando el diagrama pasa el tamaño legible; complementos que el material sostiene. |
| `record_ambiguity` · `resolve_ambiguity` | Registrar lo que la fuente no cierra y cerrarlo con la respuesta del humano. |

### Entregar a la app

| Herramienta | Para qué |
|---|---|
| `export_to_app` | Escribe el `.json`; con la app abierta además crea o **actualiza** el proyecto en el lienzo. |
| `use_project` **app** | Fijar a qué proyecto van las entregas. |
| `export_as_view` **app** | Sumar (o actualizar, con `replace`) una pestaña del proyecto activo. Con `background: true` la crea sin cambiar la pestaña que el humano mira. |
| `export_mermaid_view` **app** | Sumar una pestaña de vista Mermaid. |
| `move_project` · `rename_project` · `delete_project` **app** | Ordenar los proyectos de la app. |
| `rename_view` · `delete_view` **app** | Renombrar o eliminar una pestaña (por nombre exacto). |

### Editar la vista abierta, en vivo

| Herramienta | Para qué |
|---|---|
| `point_at` **app** | Señalar un elemento con tu cursor y una nota, u ocultarlo (`hide`). |
| `add_view_element` · `update_view_element` · `remove_view_element` **app** | Agregar, corregir o quitar un elemento de una vista, sin reemplazar la pestaña. |
| `arrange_view` **app** | Ordenar la geometría de una vista sin tocar su estructura. Sin parámetros ajusta contenedores y cajas encimadas; con `depth: "design"` corre el agente de disposición (varias simulaciones, hipótesis medidas con lo que ve una persona, ✓/✗) y prueba tus `proposals` («mover X junto a Y»); `routing` cambia el trazo de toda la vista; `restore` repone una geometría (deshacer). |
| `add_view_edge` · `update_view_edge` · `remove_view_edge` **app** | Lo mismo con las relaciones; `invert` da vuelta la flecha. |
| `add_subview` **app** | Crear la vista de detalle de un elemento y enlazarlo a ella. |
| `set_view_element_spec` **app** | Escribir la spec de una caja de la vista. |
| `set_view_graph` **app** | Reemplazar el contenido de una vista con un grafo completo, conservando posiciones. |

Sin `view`, todas actúan sobre la vista **abierta**. Los elementos se nombran como se ven en el
lienzo; con dos homónimos la herramienta no elige: lo dice.

### Colaboración y skills

| Herramienta | Para qué |
|---|---|
| `manage_collaboration` | Ramas, versiones, solicitudes de revisión y permisos del proyecto compartido (requiere la app). |
| `list_skills` · `install_skill` | Instalar los skills en la carpeta que lee tu arnés, con la configuración de este transporte inyectada. `harness` (`auto` por defecto) se deduce de cómo se presenta el cliente: Claude Code → `.claude/skills`; Codex y Antigravity → `.agents/skills` (global de Antigravity: `~/.gemini/config/skills`); opencode → `.opencode/skills` (global: `~/.config/opencode/skills`). |

## Flujos típicos

**Diseñar desde un documento** (con o sin app):

1. `get_app_state` → qué hay abierto. Si ya existe la vista, `get_view` con `importAs` y se continúa.
2. `list_notations` → `describe_notation` → elegir notación y aprender los `type`.
3. `create_diagram` → `add_container` / `add_node` / `add_edge`, **citando la fuente** en cada uno.
4. `record_ambiguity` para lo que la fuente no cierra; preguntar todo junto, una ronda.
5. `validate_diagram` → `suggest_views` si es grande → `relayout_diagram`.
6. `review_diagram` → mostrarlo y **esperar aprobación**. Con veredicto ❌ se corrige, no se presenta.
7. `export_to_app` (proyecto) o `export_as_view` (pestaña). Sin app queda el `.json`.

**Editar en vivo lo que el humano tiene abierto** (app abierta):

1. `get_screen` → ver lo que él ve; `get_app_state` → vista y ficha abiertas.
2. `point_at` con una nota → anunciar qué se va a tocar.
3. `add_view_element` / `update_view_element` / `add_view_edge`… → el lienzo cambia y el cursor acompaña.
4. `get_view_image` → comprobar cruces y solapes; corregir.

## Configuración

| Ajuste | Directo / repo (stdio) | App (HTTP) | Qué hace |
|---|---|---|---|
| Workspace | `PROCESSFLOW_WORKSPACE` (directo: por defecto el de la app; repo: el directorio de trabajo) | `userData/mcp-workspace` | Dónde viven los diagramas en curso y las exportaciones. |
| Puerto de la app | `--app-port <n>` o `PROCESSFLOW_MCP_PORT` (7331) | Ajustes → Servidor MCP | Dónde busca el modo directo a la app abierta. |
| Diagrama por defecto | `--diagram <id>` o `PROCESSFLOW_DIAGRAM` | `use_diagram` | `diagramId` deja de ser obligatorio. |
| Proyecto destino | `--project "<nombre>"` o `PROCESSFLOW_PROJECT` | `use_project` | A qué proyecto actualiza `export_to_app`. |
| Organización | `--org "<slug>"` o `PROCESSFLOW_ORG` | `use_org` | Aísla la sesión a un grupo de diagramas. |

Los diagramas en curso viven en `<workspace>/.processflow/diagrams/<id>.json` (o
`.processflow/orgs/<org>/diagrams/`) y sobreviven reinicios.

## Referencias de una caja (`metadata`)

`add_node`, `add_container` y `update_element` aceptan `metadata`: una lista ordenada de
`{clave, valor, url?}` con **dónde vive de verdad** el elemento.

```
add_node { name: "API de Pagos", type: "Contenedor", container: "Pagos",
  metadata: [ { clave: "repo",  valor: "acme/pagos-svc", url: "https://github.com/acme/pagos-svc" },
              { clave: "owner", valor: "Equipo Pagos" } ] }
update_element { id: "c4-api-pagos", metadataRemove: ["owner"] }
```

- La clave repetida **reemplaza** su valor; `metadata` en `update_element` agrega o reemplaza por
  clave y no pisa las demás. Para borrar, `metadataRemove`.
- Sólo las urls `http(s)` se vuelven enlace en la app.
- Topes por caja: 20 referencias · clave 40 · valor 200 · url 500 caracteres.
- **No es `source`**: la cita dice de dónde SALIÓ el elemento en la documentación; la referencia,
  dónde VIVE el artefacto real.

## Si no conecta

| Síntoma | Causa | Qué hacer |
|---|---|---|
| El cliente marca el servidor como «failed» al arrancar, fuera del repo | La entrada es la URL HTTP y la app está cerrada | Cambiar a la conexión **directa** (`npm run mcp:config`, o el bloque de Ajustes). |
| Dos entradas `processflow-architect` (usuario y proyecto) con destinos distintos | Una HTTP de usuario y la stdio del repo | Dejar una: `claude mcp remove processflow-architect -s user` y registrar la directa. |
| «"…" necesita la app abierta» | Herramienta del lienzo con la app cerrada, o con su servidor apagado | Abrir la app → Ajustes → Servidor MCP → Activar. No hace falta reconectar. |
| El modo directo no encuentra la app que sí está abierta | La app usa otro puerto | `--app-port <n>` o `PROCESSFLOW_MCP_PORT` con el puerto de Ajustes. |
| «El puerto 7331 está ocupado» al activar | Otra instancia u otro programa | Elegir otro puerto en Ajustes y pasarlo al modo directo. |
| `npx tsx mcp-server/index.ts` no arranca en otra carpeta | La ruta es relativa al repo | Usar el bloque de `npm run mcp:config` (rutas absolutas). |
| No veo el cursor del agente | La edición fue en otra vista, o pasaron 15 s | El cursor vive en la vista que editó; `point_at` lo trae de vuelta. |
| `get_screen` devuelve error de proyecto prestado | Copia sin permiso de exportar | Es deliberado: su contenido no sale, tampoco como imagen. |
