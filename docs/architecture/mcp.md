# El servidor MCP — qué cubre y cómo se extiende

Referencia **interna**. Para conectar un cliente desde afuera y ver el catálogo completo:
`mcp-server/README.md` (los tres modos de conexión) y la guía en la app (`/mcp`). Acá está lo que hay que
saber para **tocarlo**: qué herramientas existen, quién las sirve, qué es puro y qué no,
y dónde se rompe.

## Para qué existe

Claude Code (o Codex, o cualquier cliente MCP) es bueno leyendo documentos y código. Este
servidor le da herramientas para convertir ese análisis en un **diagrama válido** de una
notación soportada y llevarlo a Processflow Architect —con trazabilidad a la fuente y
revisión humana antes de subir nada— sin que el agente tenga que conocer el formato
`GraphData` ni la geometría del lienzo.

## Mapa: un registro, cuatro puertas

```
Claude Code / Codex ──stdio──▶ mcp-server/index.ts ───┐
Claude Code / Codex ──stdio──▶ main/services/mcp-direct.ts ─┬─ memoria ──┤   (directo: sin la app)
                                                     └─ HTTP ─▶ mcp-http.ts (si la app está abierta)
Agente Constructor (panel de IA) ─memoria─▶ mcp-playground.ts ──┤
Claude Code / Codex ──HTTP───▶ main/services/mcp-http.ts ──┤
Guía /mcp (playground) ─memoria─▶ main/services/mcp-playground.ts ──┤
                                                      │
                                    main/services/mcp-tools.ts   ← registro ÚNICO
                                                      │            (herramienta → función)
                                                      ▼
                                            src/lib/mcp/**  ← lógica PURA y testeada
```

| Archivo | Rol |
|---|---|
| `main/services/mcp-tools.ts` | `registerProcessflowTools(server, opts)`: **la** definición de las herramientas. Lo comparten los tres transportes. |
| `mcp-server/index.ts` | transporte **stdio** (modo desarrollo, `.mcp.json`). Workspace = `PROCESSFLOW_WORKSPACE` o cwd. |
| `main/services/mcp-http.ts` | transporte **HTTP Streamable** embebido en la app; se activa en Ajustes → Servidor MCP (apagado por defecto). |
| `main/services/mcp-playground.ts` | cliente+servidor por transporte **en memoria**: lo usa el playground de `/mcp` **y el agente Constructor del panel de IA** (014), que así construye sin abrir el puerto. |
| `main/services/mcp-direct.ts` | servidor **directo** (029): frontal stdio con dos clientes detrás —el registro local en memoria y la app por HTTP—; elige destino por petición. Lo arrancan `mcp-server/index.ts --direct` (repo) y `main/mcp-stdio.ts` (binario instalado en modo Node). |
| `src/lib/mcp/bridge.ts` | lo que el directo **decide** (puro): destino de cada llamada, URL sólo loopback, workspace de la app por sistema, mensajes. |
| `src/lib/mcp/agent-presence.ts` | la **presencia del agente** (puro): a qué caja va su cursor en cada edición, la nota, su nombre, `point_at`. |
| `main/services/mcp-app-state.ts` | cachea en el main el último retrato del lienzo que publica el renderer. |
| `main/services/mcp-app-read.ts` | puente de LECTURA bajo demanda (main pregunta → renderer contesta, con timeout). |
| `src/lib/mcp/*` | modelo, layout, validación, calidad, revisión, plan de vistas, estado de la app. Sin Electron, sin React (§P3). |
| `src/lib/layout/*` | legibilidad de la disposición: la mide, ordena las capas y rutea lo que pisaría una caja. La encadena `layoutConMedida` en `diagram-builder.ts`, que es el ÚNICO sitio donde se decide geometría — el lienzo y el agente comparten ese camino. |
| `src/lib/mcp-skill.ts` | los skills instalables y su plantilla (se renderizan con la config del transporte real). |

**Regla al importar:** desde `mcp-tools.ts` se importa cada módulo directo, **nunca** el
barrel `src/lib/mcp/index.ts`: `export *` no sobrevive la interop CJS de tsx/esbuild y los
nombres se pierden en silencio.

## Las herramientas

El catálogo completo y vigente está en `mcp-server/README.md`; la prueba
`main/services/__tests__/mcp-docs.test.ts` falla si una herramienta registrada no figura ahí, si
figura una que no existe o si la marca **app** no coincide. Acá se explica el porqué de cada grupo.

Agrupadas por fase del ciclo. Las marcadas **app** sólo se registran cuando el transporte
las puede cumplir (existe el callback correspondiente en `McpToolsOptions`), así el cliente
nunca ve una herramienta que su transporte no soporta.

### 1 · Contexto — antes de modelar

| Herramienta | Qué da |
|---|---|
| `list_notations` | notaciones soportadas (DDD/Event Storming, BPMN, C4, UML) con su guía de diseño. |
| `describe_notation` | los `type` válidos de una notación, si son contenedores y su forma. |
| `list_icons` | busca en el catálogo de logos de tecnología (`src/lib/icons/catalog.ts`, spec 025) por nombre, alias o categoría; el id va en `icon` de `add_node`/`update_element`. Un id desconocido entra igual y `validate_diagram` lo reporta (`ICONO`). |
| `get_app_state` **app** | proyecto activo **con su organización**, notación, vistas ya existentes y cupo libre. Dice qué organización mira el humano en el selector del header y cuál tiene fijada el MCP —y avisa si difieren—, y lista los proyectos guardados **agrupados por organización**, sin el filtro del header (#534). La **ingesta**: sin esto se exporta a ciegas y se duplican vistas. |
| `list_views` **app** | vistas (pestañas) de un proyecto con notación, origen y tamaño. Acepta `project`: llega a **otro proyecto guardado** sin abrirlo. |
| `get_view` **app** | contenido de una vista: resumen + Mermaid; con `importAs` la deja como diagrama **editable** en el workspace para continuarla. |
| `list_artifacts` **app** | artefactos que generó la IA local (drivers, riesgos, propuesta, roadmap, ADRs): título, tipo, revisión vigente, tamaño. |
| `get_artifact` **app** | el Markdown del artefacto (el mismo que ve el humano), con su revisión y el histórico declarado. |

### 1b · Organizaciones

Agrupan diagramas y **aíslan** lo que el agente ve. La agrupación es una carpeta
(`.processflow/orgs/<slug>/diagrams/`), no una etiqueta: el filtro es estructural —se lee un
solo directorio— en vez de depender de que cada herramienta se acuerde de filtrar. Sin
organización, los diagramas viven en la carpeta plana de siempre y nada cambia.

| Herramienta | Qué hace |
|---|---|
| `list_orgs` | las organizaciones del workspace, con cuántos diagramas tiene cada una y cuál está activa. |
| `create_org` | crea una (carpeta + `org.json`) y la deja **fijada**: lo que se cree después vive ahí. |
| `use_org` | fija la organización de trabajo; `clear: true` vuelve a los diagramas sin organización. |
| `move_diagram` | mueve un diagrama a otra organización (o fuera de todas). Mueve el archivo. |

Precedencia (igual que la del diagrama, en `src/lib/mcp/orgs.ts`): el `org` de la llamada →
la fijada con `use_org` → la del servidor (`--org` / `PROCESSFLOW_ORG`) → sin organización.
**No** adivina cuando hay una sola: aislar es el punto. Los ids son únicos **por**
organización, y pedir uno que está en otra devuelve un error que dice en cuál está.

`list_diagrams` acepta `org: "*"` para barrer todas: es el escape que conserva su razón de
ser —no inventar un sinónimo de algo que ya existe en otro grupo—, sólo de lectura.

### 2 · Ciclo de vida del diagrama

| Herramienta | Qué hace |
|---|---|
| `create_diagram` | abre un modelo nuevo (nombre + notación) → `diagramId`, y lo deja **fijado**. |
| `list_diagrams` | los modelos en curso del workspace **con su vocabulario** (notación, conteos y nombres de los elementos): es lo que evita construir la segunda versión de la verdad con sinónimos. Marca lo que se puede limpiar: `[vacío]` y `[copia de la vista …]` (lo traído con `importAs`). |
| `get_diagram` | resumen + vista previa Mermaid. Los conteos son los mismos en todas las herramientas: «N elementos + M contenedores» (`src/lib/mcp/conteo.ts`). |
| `import_diagram` | carga un `.json` como modelo editable y lo deja fijado. Acepta el `GraphData` de la app **y** el formato del workspace (`{meta, nodes, edges}`); un formato desconocido, un nodo incompleto o 0 elementos es un error que dice qué esperaba (`src/lib/mcp/import-format.ts`). Una ruta relativa se resuelve contra el workspace. |
| `import_mermaid` | **redibuja** un Mermaid (`.mmd`/`.mermaid` o un bloque de Markdown, elegido con `block`) como modelo nuevo y lo deja fijado. `flowchart`/`graph` con el tipo en la etiqueta, y `sequenceDiagram` → Líneas de Vida, mensajes en orden y Fragmentos (siempre UML). La geometría la pone la disposición legible, nunca el renderer de Mermaid; lo que no llega al dibujo (notas, activaciones, estilos, `click`) va en el **ledger de fidelidad** (`src/lib/mcp/import-ledger.ts`, ADR 0006). El mismo tramo lo usa el botón «Importar Mermaid…» de la app (`src/lib/mcp/import-mermaid-file.ts`). |
| `delete_diagram` | borra un diagrama del workspace por id **exacto**. Si el id se repite en dos organizaciones, pide `org`. No toca la app. |
| `use_diagram` | fija el modelo sobre el que actúan las demás herramientas cuando no pasás `diagramId`. Se guarda en el workspace: sobrevive reinicios y el modo HTTP, que es **stateless**. |
| `use_project` **app** | fija el PROYECTO destino de `export_to_app`. Es la única forma de elegirlo en HTTP, donde el cliente sólo abre una URL y no hay argumentos que pasar. |

### 3 · Construcción

| Herramienta | Qué hace |
|---|---|
| `add_container` | contenedor (Agregado, Pool, Límite de Sistema, Paquete…). **No se anidan**: la profundidad va en otra vista enlazada con `viewRef` ([ADR 0002](../decisions/0002-anidamiento-de-contenedores.md)), y el error lo explica cuando se intenta. |
| `add_node` | nodo, opcionalmente dentro de un contenedor. |
| `add_edge` | conecta dos elementos y clasifica la relación (interna / política / big picture). |
| `update_element` / `update_edge` | corrigen sin borrar y recrear (conserva id, citas y geometría). |
| `remove_element` / `remove_edge` | borran nodo/contenedor (con sus aristas) o una relación. |

Los tres primeros aceptan `estado` (`existente` · `modificado` · `nuevo` · `sin_cambios` · `eliminado`), el vocabulario que distingue **documentar lo que hay** de **diseñar lo que viene**. Por defecto es `nuevo`: sin declararlo, el lienzo pinta como propuesta un sistema que ya está en producción. Sale de un solo lugar (`ESTADOS` en `src/lib/mcp/diagram-builder.ts`).
| `relayout_diagram` | rehace la disposición con estrategia y densidad (`src/lib/mcp/layout-presets.ts`): `flujo`, `linea_tiempo`, `capas`, `jerarquia`, `grupos`, `radial`, o `auto` —el asesor determinista de `src/lib/mcp/layout-advisor.ts` propone por reglas y `elegirEstrategia` mide las candidatas—, y responde cuánto mejoró la legibilidad: cruces y relaciones sobre caja ajena, antes y después ([ADR 0003](../decisions/0003-legibilidad-de-la-disposicion.md)). |
| `render_mermaid` | vista previa Mermaid del modelo. |

### 4 · Revisión — el filtro antes de subir

| Herramienta | Qué responde |
|---|---|
| `validate_diagram` | *¿la app puede importar esto?* tipos, ids duplicados, aristas colgantes, aislados **+** hallazgos de calidad. |
| `review_diagram` | *¿esto es defendible como modelo?* Paquete para el humano: historia en Mermaid · tabla «elemento ← fuente» por contenedor · decisiones y pendientes · hallazgos · **veredicto**. |
| `suggest_views` | cuando el modelo pasa el tamaño legible (~40 elementos) propone **cortes**; y **complementos** cuando el material sostiene otra mirada. |
| `record_ambiguity` | registra una decisión que la FUENTE no cierra (alternativas, contradicciones, vacíos que cambian la topología). |
| `resolve_ambiguity` | cierra una ambigüedad con la respuesta del humano; lo que quede abierto viaja en `review_diagram`. |

Dos preguntas distintas, dos módulos: `validate()` (`diagram-builder.ts`) es
importabilidad; `qualityFindings()` (`quality.ts`) es calidad de modelado. Las reglas de
calidad se escriben sobre **roles semánticos** (`roleOfType` de `src/lib/notations.ts`),
nunca sobre literales de tipo: una notación nueva las hereda declarando sus roles (§P6).
Hoy son once — `FLUJO-INICIO`, `FLUJO-FIN`, `CADENA`, `POLITICA`, `RAMAS`,
`DECISION-PREGUNTA`, `RELACION-SIN-ETIQUETA`, `CONTENEDOR-VACIO`, `NOMBRE-LARGO`,
`ETIQUETA-LARGA`, `TAMANO` — y un hallazgo `grave` **no** rompe la importación: dice que el
diagrama no se sostiene ante un revisor.

Los límites de texto (`MAX_NAME_CHARS`, `MAX_EDGE_LABEL_CHARS`) salen de la geometría real
del lienzo, no de números elegidos a ojo: un umbral inventado deja pasar nombres que se
recortan al dibujar.

### 5 · Entrega a la app

| Herramienta | Qué hace |
|---|---|
| `export_to_app` | escribe el `.json` (`GraphData`) y —en modo app— lo entrega al lienzo. Por defecto **ACTUALIZA** un proyecto existente (`project`, o el de la configuración, o el abierto): conserva la geometría que el humano movió y fusiona sus notas (`src/lib/mcp/project-update.ts`). El nombre se acepta con o sin `.json`, sin mayúsculas ni acentos, y nunca adivina entre dos. `mode: "new"` crea uno aparte en `org` (por defecto la organización activa del MCP). La entrega **espera la confirmación de la app** —un solo intento: reintentar un «crear» lo duplicaría— y responde con el proyecto y la organización donde quedó, avisando si el humano mira otra (#534). `projectName` nombra el diseño. En stdio queda el archivo para «Importar diagrama». |
| `export_as_view` **app** | suma una **pestaña** (vista custom con su propia notación) al proyecto ACTIVO, sin crear proyecto aparte. Con `replace: true` **actualiza** la pestaña que ya se llama así —conserva la geometría del humano y no consume cupo—; si no existe, avisa con las que hay. Con `graph` + `notation` + `viewName` entrega un GraphData ya armado sin pasar por el workspace: así publica el modo creativo del constructor cuando el pedido dice «una nueva vista» (#431). Con `background: true` la pestaña se crea sin activarse: así el constructor abre las vistas de detalle de un diagrama que partió (`src/lib/mcp/particion.ts`, #824) y el humano sigue en la panorámica. Un grafo sin elementos se rechaza. Las notas, hotspots y responsables son del PROYECTO: la app los fusiona al recibir la vista (`src/lib/mcp/project-meta.ts`) sin pisar lo que ya había. |
| `export_mermaid_view` **app** | suma una pestaña de vista **Mermaid** al proyecto activo. |
| `delete_view` **app** | elimina una pestaña por nombre exacto. Destructiva y estrecha a propósito: nunca por coincidencia parcial, nunca varias, nunca una vista del sistema. |
| `rename_view` **app** | renombra una pestaña — la alternativa no destructiva a borrar y volver a subir. |

`export_as_view` acepta además `project`: si el proyecto activo es otro, no entrega nada y lo
dice. Toda respuesta que crea algo nombra dónde quedó (proyecto y organización).

### 5b · Proyectos de la app (#534)

Un proyecto creado en la organización equivocada, o con otro nombre, antes sólo lo arreglaba
el humano a mano. Las reglas viven en `src/lib/mcp/proyectos.ts`; la app aplica.

| Herramienta | Qué hace |
|---|---|
| `list_projects` **app** | todos los proyectos, **agrupados por organización**, con notación, vistas propias, fecha y cuál está activo. `org` filtra. |
| `move_project` **app** | mueve un proyecto a otra organización (tiene que existir; `""` = sin organización). |
| `rename_project` **app** | renombra un proyecto sin dejar dos con el mismo nombre. |
| `delete_project` **app** | elimina un proyecto con sus vistas. Destructiva: exige el nombre **exacto**, como `delete_view`. |

### 5c · Editar la vista abierta (feature 015)

Las herramientas de arriba mueven **pestañas**; éstas cambian **lo que hay dentro** de una,
sin reemplazarla. Existen porque «agregá un elemento en la vista actual» no era una acción
posible: todo lo que escribía un agente vivía en el workspace del MCP y la única puerta al
lienzo era `export_as_view`, que pisa la pestaña entera (#332).

| Herramienta | Qué hace |
|---|---|
| `add_view_element` **app** | agrega UN elemento al grafo de una vista. El tipo se valida contra la notación de esa vista (§P6). Acepta `description` y `source`; la fuente va al campo `fuente` del elemento, nunca a la descripción (#636). Las cajas que ya tenían lugar no se mueven: la nueva va a un hueco libre. |
| `update_view_element` **app** | cambia nombre, tipo, descripción, fuente, contenedor o metadatos (por clave) de un elemento, resuelto por NOMBRE. Dos homónimos ⇒ no elige: lo dice. Con `subview` lo enlaza a una vista existente (la «Vista embebida» de la ficha; `""` desenlaza), resuelta por nombre en la app con `resolverSubvista` (#638). |
| `add_subview` **app** | el «+» de la ficha: crea la vista de detalle de un elemento y lo enlaza a ella en un paso (`create-subview`). Valida el elemento antes de crear nada y respeta el cupo de vistas (`planCrearSubvista`). |
| `remove_view_element` **app** | quita un elemento y las relaciones que lo tocan. Destructiva: pasa por confirmación del humano. |
| `arrange_view` **app** | ordena la GEOMETRÍA sin tocar la estructura (`arrange` en `view-edit.ts` → `layout/agente/organizar.ts`): ajusta cada contenedor a sus cajas —un óvalo (`containerStyle: "blob"`) se dimensiona para que las esquinas queden adentro—, separa contenedores encimados y reubica sólo las cajas encimadas o afuera. Es lo que atiende «mejorá los óvalos»: `set_view_graph` no puede, conserva la posición de cada caja (#815). Con `depth: "design"` corre el **agente de disposición** (`layout/agente/disenador.ts`, feature 031): prueba cada disposición del registro, el orden de grupos sugerido (`laneOrder`), intercambios de grupos y de cajas, mover una caja a un hueco libre junto a lo que conecta, las propuestas de la revisión del modelo (`proposals`: «mover X junto a Y», `layout/agente/revision.ts`) y el trazo línea por línea; corre varias simulaciones (con y sin las propuestas) y se queda con la que mejor termina. Mide con lo que ve una persona (`corta`: `medir` más `layout/agente/perceptual.ts` —cruces junto a un nodo central, líneas largas, por el borde o a través de otro grupo, vueltas de más, cajas casi alineadas—, #835), adopta sólo lo que mejora y devuelve la medida antes → después con cada hipótesis cerrada (✓/✗) y el recorrido del cursor. `round` 2, 3… sigue desde lo actual. `routing` cambia el trazo de TODAS las relaciones (como Relaciones → Toda la vista: suelta los quiebres automáticos, respeta los manuales). `restore` repone exactamente la geometría de un grafo (`layout/agente/geometria-grafo.ts`): así deshace el Constructor un reacomodo. |
| `add_view_edge` / `update_view_edge` / `remove_view_edge` **app** | relaciones entre elementos nombrados. `invert: true` da vuelta la flecha; la relación se encuentra aunque se nombre al revés de como está dibujada. |
| `set_view_graph` **app** | reemplaza el contenido de una vista con un `GraphData` completo. Reconcilia por nombre para conservar la posición de lo que ya estaba, y **rechaza un grafo vacío** (§P8). Si el grafo entrante **quita** elementos o relaciones, se rechaza con la lista salvo `allowRemovals: true` (`loQueSePierde` en `view-edit.ts`, #636); `export_as_view` con `replace` aplica la misma guarda. |

Sin `view`, todas caen en la vista **abierta**: es el «acá» del humano. La regla de a qué
vista va vive en `planViewEdit` (`src/lib/mcp/app-actions.ts`) y la operación sobre el grafo
en `applyViewEdit` (`src/lib/mcp/view-edit.ts`), que hace la ida y vuelta por `DiagramModel`
y **reaplica** lo que esa conversión no lleva: la geometría que el humano movió, el `viewRef`
del drill-down y los quiebres y anclas que dibujó a mano (#344).

### 5d · Pulir la caja que el humano tiene abierta (feature 019, #433)

La integración «desde el componente». Antes el agente externo no sabía qué caja miraba el
humano, y escribir la spec de una caja del lienzo exigía `get_view importAs` →
`set_element_spec` → `export_as_view replace`, que pisa la pestaña entera. El modelo
Claude-in-Chrome no aplica: esa extensión habla por *native messaging*, que Electron no
soporta (electron #40380); el equivalente de escritorio es este servidor MCP.

| Pieza | Qué hace |
|---|---|
| `AppState.focus` | la ficha abierta (vista, elemento, tab). La publica la ficha vía `ViewsContext.setFocus` y `get_app_state` la imprime como «Ficha abierta». |
| `get_view_image` **app** | imagen PNG de la vista abierta, encuadrada a todo el contenido (#670): la captura el lienzo (`capturarLienzo`) por el puente `main/services/mcp-app-capture.ts`, un intento con timeout largo. Sirve para ver cruces y solapes que el grafo no dice. |
| `get_focused_element` **app** | la ficha ENTERA en una lectura (`{ kind: "focused" }` en `app-read.ts`): tipo, descripción, fuente, estado, metadatos, spec, índice de adjuntos y vecinos. Sin foco, lo dice y ofrece las vistas. |
| `get_view_element` **app** | la misma ficha, de CUALQUIER caja nombrándola (`{ kind: "element" }`): es el contexto que lee un agente de código antes de tocar el componente. Sin `view` busca en todas; con homónimos en varias vistas no elige y dice dónde están (#636). |
| `set_view_element_spec` **app** | escribe la spec de una caja de la vista abierta (`ViewEdit set-spec`, con `setElementSpec`): `merge: true` parchea, vacío sin merge borra, homónimos ⇒ opciones. |
| Botón «Enviar al agente» (ficha) | enciende el servidor MCP si está apagado y copia el prompt de entrega (`src/lib/mcp/handoff.ts`). Es el tope: la app no puede abrir Claude Code ni empujarle un prompt. |
| Skill `pulir-elemento` | el arnés corto: leer la ficha → proponer → confirmar → escribir. No diseña ni exporta. |

### 5d-bis · El agente como colaborador: cursor y pantalla (feature 029, #780)

Las ediciones de 5c aparecían en el lienzo **sin autor**: las cajas cambiaban y el humano tenía
que leer el chat para saber qué había pasado y dónde. Un colaborador humano, en cambio, se ve.
Ahora el agente usa la misma capa.

```
add_view_element / update_view_edge / … / point_at
        │ actOnApp(request, { agent })            agent = x-processflow-agent | User-Agent
        ▼
AppContent (onMcpAppAction) ── applyViewEdit ── guardar
        │ presenciaDeEdicion(antes, después, edición)   ← src/lib/mcp/agent-presence.ts (puro)
        ▼
CollaborationContext.announceAgent(nombre, vista, objetivo)
        ├─ estado local → `peers` → PresenceLayer        (funciona SIN sala)
        └─ collaborationPresence(…, { agent: true, sessionId: "agent-…" }) → sala → demás personas
```

| Pieza | Qué hace |
|---|---|
| `presenciaDeEdicion` | por cada `ViewEdit`: la caja a la que va el cursor (`anchorId` + `pointer` de respaldo), lo que se resalta y la nota («agregó «X»»). Lo quitado se busca en el grafo anterior; `set-graph` no inventa un objetivo. |
| `Presence.agent / note / anchorId` | campos nuevos, saneados en `sanitizePresence`. Un cliente viejo los descarta y sigue viendo el puntero. |
| `announceAgent` | guarda la presencia, la funde en `peers`, la publica a la sala con **sesión propia** y la caduca a los 15 s (`AGENT_TTL_MS`). Una nota sin objetivo conserva el lugar anterior. |
| motor (`engine.presence`) | una presencia `agent` **no** renombra al participante: es otra sesión de la misma persona. |
| `PresenceLayer` | ancla el cursor a la caja real (sigue al elemento si el humano lo mueve), transición más lenta para que se vea a dónde va, etiqueta «agente · nota». |
| `point_at` **app** | acción `point-at`: señalar por nombre (`planPointAt`, no elige entre homónimos) u ocultar. No edita, así que no exige permiso de escritura sobre la rama. |
| `get_screen` **app** | `captureScreenFromApp` (`mcp-app-capture.ts`): `webContents.capturePage()` de la ventana, reducida a 1600 px de ancho (`tamanoDePantalla`), con el estado en texto. No pasa por el renderer ni mueve el zoom, a diferencia de `get_view_image`. Respeta el sello (`AppState.sealed`, #756). |

El nombre del agente: el servidor directo manda el `clientInfo.name` del cliente en la cabecera
`x-processflow-agent`; por HTTP puro se usa el producto del `User-Agent`; el Constructor del
panel de IA se llama «Constructor». En la sala el agente **late** cada 2,5 s mientras vive, como
una persona: sin latido el motor lo olvida a los 8 s (`livePresence`) y los demás lo verían menos
que quien lo hospeda. En una copia prestada sellada (#756) `point_at` sólo deja esconder el cursor
(`puedeSenalar`): el error de un nombre inexistente listaría los que sí hay.

### 5e · Chat con Claude Code o Codex dentro de la ficha (feature 020, #444)

El humano pidió hablar con el agente **desde la ficha**, no pegar un prompt en otra ventana. Los
dos CLI tienen modo headless: `claude -p … --output-format stream-json --mcp-config <http>
--allowedTools "mcp__processflow__*"` y `codex exec --json -c mcp_servers.processflow.url=…`.
El proceso main los lanza apuntando al servidor MCP de la app, traduce su stdout a eventos y
los reenvía al renderer; el CLI usa la sesión que el usuario ya tiene en su máquina (§P4: sin
SDKs ni llaves; la app no toca la red). Verificado en vivo con Claude Code 2.1.293; Codex y
Antigravity se sumaron y verificaron en la feature 030 (abajo, «Los tres arneses»).

| Pieza | Qué hace |
|---|---|
| `src/lib/agent-cli/` (puro) | `args.ts` arma el lanzamiento por CLI (MCP de la app, tools restringidas, `--resume`); `parse.ts` traduce el stream JSON de cada CLI a `ChatEvent`; `prompt.ts` escribe el prompt de sistema con la caja en foco (leer → proponer → escribir con aprobación). |
| `main/services/agent-cli.ts` | resuelve el binario (una app GUI no hereda el PATH: mira `~/.local/bin`, `/opt/homebrew/bin`…), `spawn` con stdout progresivo, cancelación por `runId`, timeout sin eventos, stderr como error legible. |
| IPC `agent-cli-status/send/cancel` + `agent-cli-event` | `main/ipc.ts`, `preload.ts`, `src/types/electron.d.ts`. |
| Tab «Agente» (`AgentCliChat.tsx`) | selector Claude Code · Codex, chat con streaming, tools plegables, Detener, turnos y costo; enciende el MCP si está apagado. Sólo en la app de escritorio. |

No es un `ProviderId`: el CLI no es un motor de inferencia de la app sino un agente ajeno, así
que este chat no pasa por `router.ts`. (El modo `cli` del router es otra cosa: ver 5f.)

**Por defecto, la IA de la app (#461, §P4).** El tab arranca con la IA de Ajustes (`local` por
defecto); Claude Code o Codex sólo si el humano los elige, y se recuerda. El chat enciende el
servidor MCP para la sesión pero no persiste su auto-arranque. Otras garantías de #461: el prompt
va al final detrás de `--` (un «- item» ya no es un flag); el chat usa una lista explícita de
tools (`CHAT_MCP_TOOLS`: leer la caja y su contexto, escribir sólo su spec; nada que borre o
reemplace); el main valida `cli`, `mcpUrl`, `sessionId` y `dirs` (`validate.ts`); la
conversación se identifica por el id de la caja, sobrevive al cambio de tab (`forceMount`) y una
corrida vieja no escribe en la caja nueva. En Windows sólo se busca `claude.exe`, nunca un
`.cmd` (exigiría shell).

**Contexto de referencia (#460).** Carpetas y archivos se eligen con el selector nativo (IPC
`context-pick`) y quedan por proyecto, en esta máquina (`src/lib/context-resources.ts`). Es
selectivo: ni el agente principal ni el de la ficha reciben nada hasta que el humano lo llama con
`@` o desde el botón de contexto. Una carpeta llamada con un CLI se le da a leer: Claude Code la recibe
con `--add-dir` y sólo `Read`/`Glob`/`Grep` además del MCP; `Bash`, `Write`, `Edit` y
`NotebookEdit` van en `--disallowedTools`. El main verifica que cada ruta sea un directorio
existente antes de lanzar (`carpetasValidas` descarta relativas y las que parecen flags).
Verificado en vivo: buscó con `Grep`, leyó con `Read`, citó el archivo, y no pudo escribir.
Codex usa la primera carpeta como `-C` con `--sandbox read-only` (sin verificar). La IA de la app
no tiene herramientas: el main lee la carpeta (`context-read`, `main/services/context-files.ts`) y
le pasa el índice y los archivos que tienen que ver con el pedido, con tope; nunca los que guardan
claves. Los archivos sueltos van siempre como texto en el mensaje.

**Endurecimiento (#462).** Todo verificado en vivo con Claude Code 2.1.294 contra la app:

| Riesgo | Cómo se cerró |
|---|---|
| Tope de largo de argv (E2BIG) | Claude recibe el prompt por **stdin** (`Launch.stdin`); un prompt de 225 KB que empieza con «-» pasa. Codex sigue por argv detrás de `--`. |
| Escribir la spec de OTRA caja | El chat apunta a `…/mcp?focus=<id>` y el servidor (`focus-scope.ts`) sólo deja escribir esa caja y no deja `get_view importAs`. Un agente externo en `/mcp` sin alcance conserva todo. |
| DNS rebinding contra el MCP | `host-guard.ts`: sólo `Host` 127.0.0.1/localhost en su puerto; otro recibe 403. |
| Carpetas arbitrarias desde el renderer | Sólo valen las emitidas por el selector nativo (`agent-cli-dirs.ts`, persistido en userData). |
| CLI invisible con nvm/fnm/asdf | Si no está en las rutas conocidas, se busca con la shell de login (`$SHELL -ilc`), una vez por sesión. |
| `--version` colgado / sin sesión | Comandos cortos con timeout de 5 s; `claude auth status` informa `loggedIn` y el chat y Ajustes lo avisan. |
| Procesos huérfanos | Generación rastreada y cancelable, timeout de **inactividad** (`stream-json`), SIGKILL tras 5 s si ignora el SIGTERM, y `before-quit` mata todo. |
| Costo sin tope | `cost.ts`: gasto de la sesión (lo informa el CLI) y tope configurable en Ajustes (US$ 5 por defecto); se mira antes de cada llamada. |
| `/tmp` compartido | El CLI corre en `userData/agent-cli`. |
| Hilo del chat sin pruebas | La lógica pasó a `chat-state.ts` (puro, con test); no se agrega librería de componentes. |

Quedan abiertos: Windows real, y pruebas de IPC y empaquetado de punta a punta.

**Los tres arneses (feature 030, #791).** El selector del tab ofrece Claude Code, Codex y
Antigravity (`CHAT_CLIS_HABILITADOS`); cada uno con las mismas barreras, armadas en `args.ts`:

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Lanzamiento | `claude -p --output-format stream-json` | `codex exec --json` | `agy --input-format stream-json --output-format stream-json -p=` |
| MCP de la app | `--mcp-config <json>` | `-c mcp_servers.<n>.url=…` | `.agents/mcp_config.json` (`serverUrl`) escrito en el cwd de la corrida (`Launch.files`) |
| Sólo las tools del chat | `--allowedTools` | `-c mcp_servers.<n>.enabled_tools=[…]` + `default_tools_approval_mode="approve"` (sin eso, toda llamada MCP muere en «requires approval») | `enabledTools` + `--settings` con `permissions.allow: mcp(<n>/*)` |
| Sin shell ni escritura | `--disallowedTools` | `-c features.shell_tool=false`, sandbox `read-only` | `permissions.deny`: `command(*)`, `write_file(*)` (y `read_file(*)` sin carpetas) |
| Sin ajustes ajenos | `--setting-sources ""` | `--ignore-user-config --ignore-rules --skip-git-repo-check` | `--disable-slash-commands`, cwd propio |
| Prompt | stdin | stdin (`-` final) | stdin (`stream-json`) |
| Reanudar | `--resume <id>` | `resume <id>` (con `-s`/`-C` **antes**) | `--conversation <id>` |
| Sesión | `claude auth status` | `codex login status` | no informa: se asume y el error del CLI se muestra tal cual |

Verificado en vivo (2026-12-06, Codex 0.171.0 y Antigravity 1.4.10) contra un servidor MCP HTTP
de prueba con los lanzamientos que arma `buildLaunch`: lectura, escritura con la tool permitida,
reanudación, y negación de una tool fuera de la lista y de la shell. **Sin verificar**: los dos
dentro de la app corriendo (el tab, el IPC y el `focus` del servidor real) y Windows.

### 5f · Claude Code como motor de razonamiento de la app (feature 021, #451)

Lo inverso de 5e: el agente es **el de la app** y Claude Code sólo **piensa**. Ajustes → Motor
de IA gana un cuarto modo, `cli` («Claude Code»): toda tarea con prompt (sugerencias de la
ficha, tareas de IA, cada turno del Constructor) la razona el CLI del usuario y la app actúa con
sus propias tools, ciclo y confirmaciones. Es un motor nuevo (`ProviderId = "cli"`,
`runCli` en `providers.ts`) y por eso sí toca el router (§P5 lo permite). `tasks.ts` gana
`elementChatTask` (#459), que es una `AiTask` más y la rutea el router como cualquier otra.

| Pieza | Qué hace |
|---|---|
| `buildGenerateLaunch` / `resultText` (`src/lib/agent-cli/`) | `claude -p … --output-format json --max-turns 1 --tools "" --mcp-config {} --strict-mcp-config --no-session-persistence --setting-sources ""` con el prompt de sistema de la tarea. |
| `generateWithCli` + IPC `agent-cli-generate` | un proceso por llamada, stdin cerrado, cwd neutral; devuelve el texto o el error real del CLI. |
| `agent-cli/capability.ts` | el renderer publica al arrancar qué CLI hay; `cliAvailable()` lo lee en sincrónico. Sin CLI, el modo cae a local declarándolo como respaldo. |
| `provenance.ts` / badge / Ajustes | la procedencia dice «Claude Code»; la tarjeta muestra versión y «Probar». |

Dos trampas verificadas en vivo (2026-10-07): con stdin abierto el CLI espera 3 s y avisa por
stderr; y lanzado desde un repo con hooks de Claude Code (un `Stop` que bloquea el cierre) hace
un segundo turno y termina en `error_max_turns`. Por eso stdin cerrado, cwd neutral y
`--setting-sources ""` también en el chat de 5e. Costo medido: ~3 a 13 s y ~US$ 0,10 por llamada.

**El modo «Arnés» completo (feature 030, #791).** El modo `cli` ya no es «Claude Code»: usa el
arnés elegido en Ajustes (Claude Code, Codex o Antigravity) y la procedencia lo nombra. Y el
**Analista** del panel dejó de llamar al motor local directo: en modo `cli` conversa, genera
artefactos y construye razonando en el arnés.

| Pieza | Qué hace |
|---|---|
| `src/lib/ai/agent-motor.ts` | `AgentMotor` (`generate` de un tiro + `conversation`): el contrato que el ciclo del analista necesita de un motor. `motorPorGenerador` lo arma sobre cualquier generador de un tiro reenviando lo hablado (el pedido inicial + los últimos `MAX_TURNOS_REENVIADOS` turnos). |
| `analystTurnTask` (`tasks.ts`) | el turno del analista es una `AiTask` más: lo rutea el router (§P5), no un `if` por modo. |
| `src/lib/ai/analyst-engine.ts` | `motorAnalista(ajustes)`: en modo `cli` con arnés disponible devuelve el motor del arnés; si no, `undefined` y el analista usa el motor local. |
| `litert-agent.ts` | `LitertAgentInput.motor`: el ciclo, las tools y las confirmaciones son los de la app; sólo cambia quién razona. |

Verificado en vivo (2026-12-06) con Codex y Antigravity, corriendo el ciclo del analista fuera de
la app: una pregunta sobre el modelo y la generación de un artefacto. **Sin verificar**: dentro de
la app corriendo, y Claude Code por ese mismo script (la corrida anidada no terminó). Límites
declarados: los modos `remote` e `hybrid` mantienen al analista en el motor local; los flujos de
análisis heredados (`runGenkit` en `useAnalysisHandlers.ts`) no pasan por el arnés; y si el arnés
falla **durante** una llamada se informa la causa real, no se cae a local en silencio (sólo la
*indisponibilidad* del CLI cae a local, declarándolo como respaldo).

### 5b · Configuración del servidor

Además del workspace, el servidor acepta dos defaults para no repetir lo mismo en cada llamada:

| Ajuste | stdio (`.mcp.json`) | app (HTTP) | Qué hace |
|---|---|---|---|
| Workspace | `PROCESSFLOW_WORKSPACE` | `userData/mcp-workspace` | dónde viven los modelos en curso y las exportaciones. |
| Modelo por defecto | `--diagram <id>` o `PROCESSFLOW_DIAGRAM` | `PROCESSFLOW_DIAGRAM` | `diagramId` deja de ser obligatorio. Lo pisa `use_diagram`, y sobre todo el `diagramId` explícito. |
| Proyecto destino | `--project "<nombre>"` o `PROCESSFLOW_PROJECT` | `PROCESSFLOW_PROJECT` | a qué proyecto de la app **actualiza** `export_to_app`. |

```jsonc
// .mcp.json — atar la sesión a un modelo y a un proyecto de la app
"processflow-architect": {
  "type": "stdio",
  "command": "npx",
  "args": ["tsx", "mcp-server/index.ts", "--diagram", "enrollment-v2", "--project", "Enrollment v2"]
}
```

Precedencia del modelo: **parámetro de la llamada → `use_diagram` → configuración → el único que haya → error que lista lo que hay** (`src/lib/mcp/active-diagram.ts`).

Precedencia del proyecto: **`project` de la llamada → `use_project` → configuración → el proyecto abierto**. Ambos fijados viven en el mismo `active.json` del workspace.

> En HTTP el cliente sólo abre una URL: **no hay `args` ni entorno que pasarle al servidor**. Ahí se fija con `use_diagram` y `use_project`; `--diagram` y `--project` son de stdio. La guía embebida (`/mcp` → «Configuración») dice lo mismo para quien usa la app sin el repo.

### 6 · Skills — el arnés del agente externo

| Herramienta | Qué hace |
|---|---|
| `list_skills` | skills instalables, qué traen y dónde van. |
| `install_skill` | los escribe en la carpeta de skills **del arnés del cliente** (`harness`; `auto` lo deduce de `clientInfo.name` con `harnessDeCliente`, y sin pista cae a Claude Code): Claude Code `.claude/skills`, Codex `.agents/skills`, Antigravity `.agents/skills` (usuario: `~/.gemini/config/skills`), opencode `.opencode/skills` (usuario: `~/.config/opencode/skills`) — registro en `src/lib/harnesses.ts`. Va **con la config del transporte real inyectada**: URL o stdio, herramientas realmente disponibles, workspace, notación por defecto y límites. Sin `overwrite` no pisa, pero **compara**: avisa cuál difiere del que generaría en vez de saltarlo en silencio. |

Hoy hay tres (`SKILL_IDS` en `src/lib/mcp-skill.ts`): `documento-a-processflow` (documento →
portafolio de diagramas), `disenar-diagrama` (un diagrama trazado a su fuente) y
`pulir-elemento` (una caja: leer la ficha, proponer, escribir con aprobación; no recorre el
arnés de diseño, por eso el test del arnés completo sólo barre `DESIGN_SKILL_IDS`). El
embed de `.claude/skills/**` en ese módulo lo verifica el gate
(`node scripts/sync-skills.mjs --check`): editar el skill del repo sin re-sincronizar
falla.

## Leer la app: el puente de contenido

`get_app_state` es **inventario** (nombres y conteos) y se PUBLICA: renderer → main
en cada cambio, barato y siempre fresco. El **contenido** (el Markdown de un
artefacto, los elementos de una vista, un proyecto que no es el activo) no se puede
publicar igual: sería cachear todo de todos los proyectos en el proceso main para
nada. Así que el contenido se PIDE:

```
list_artifacts / get_artifact / list_views / get_view
        │  opts.readApp
        ▼
main/services/mcp-app-read.ts ──"mcp-app-read" {id, request}──▶ renderer (AppContent)
        ◀──"mcp-app-read-reply" {id, result}──  resolveAppRead(request, ctx)
```

- La decisión vive en `src/lib/mcp/app-read.ts` (**puro, testeado**): selección por
  nombre —exacto, o el único parcial; con dos candidatos **no adivina**, devuelve las
  opciones—, agrupación de artefactos por linaje (una fila por artefacto, el
  histórico declarado), recorte del cuerpo largo diciendo cuánto quedó afuera, y el
  formato de la respuesta.
- El renderer sólo aporta datos: proyecto activo y vistas desde los contextos;
  los demás proyectos desde `localStorage` (`views_<fileId>`, `agent_state_<fileId>`)
  vía `readStoredCustomViews` / `readStoredArtifacts`. **Leer otro proyecto no cambia
  el lienzo del usuario** — abrirlo para leerlo sí lo haría, y eso es inaceptable.
- El puente tiene **timeout de 2,5 s** y nunca rechaza: si la ventana está cerrada o
  tarda, la herramienta contesta "la app no respondió" en vez de colgar la sesión del
  cliente. Ésa es la razón por la que ahora sí se puede preguntar al renderer, algo
  que `mcp-app-state.ts` había descartado.
- Las citas de nodos de un artefacto se resuelven con el grafo **del proyecto
  abierto**: en otro proyecto el cuerpo llega sin ellas (declarado, no silencioso).

Por qué importa: sin esto el agente externo sólo escribía. Podía subir un BPMN que
contradecía un ADR aprobado, o rehacer una vista que ya existía, porque no tenía
forma de leer el trabajo del humano.

## El ciclo canónico

1. `get_app_state` — qué hay abierto (modo app).
2. `list_views` / `list_artifacts` — qué ya existe. Si la vista está, `get_view`
   con `importAs`; si el documento está, `get_artifact` y se cita como fuente.
   Rehacer lo que ya está hecho crea una segunda versión de la verdad.
3. `list_notations` → `describe_notation` — qué notación y qué `type` existen.
4. `create_diagram` → `add_container` / `add_node` / `add_edge` mientras se lee la fuente,
   **citando la fuente en cada elemento** (`source`).
5. `record_ambiguity` cuando la fuente no cierra algo; preguntar TODO junto, una ronda.
6. `validate_diagram` → `suggest_views` si es grande → `relayout_diagram`.
7. `review_diagram` → mostrar al humano y **esperar aprobación**. Veredicto ❌ no se
   presenta como propuesta: se corrige.
8. `export_to_app` (proyecto) o `export_as_view` (pestaña del proyecto activo).

El paso 7 no es decorativo: es el único punto donde un humano contrasta el diagrama contra
la fuente. Un elemento sin cita aparece en `untraced` del paquete.

## El servidor directo: conectar sin la app (feature 029)

El problema: fuera del repo, la única entrada era la URL HTTP de la app, y un cliente que
arranca con la app cerrada marca el servidor como caído y no reintenta. El directo es un
proceso stdio que el cliente lanza, así que conecta siempre, y **puentea** a la app cuando está.

- **Destino por petición** (`elegirDestino`): app viva → la app; si no, local si la herramienta
  existe localmente; si no, un error que dice que hay que abrir la app. Nunca se queda con una
  decisión vieja: `appViva()` hace `ping` al cliente HTTP guardado y reconecta si cayó.
- **Aviso de cambio**: un sondeo cada 5 s (con `ping`, desde que el cliente se presentó) manda
  `tools/list_changed` cuando la app aparece o se va.
- **Mismo workspace**: por defecto `userData/mcp-workspace` (`workspaceDeApp`), así que lo
  diseñado con la app cerrada es lo que la app ve al abrirse. La app instalada pasa el suyo por
  `PROCESSFLOW_WORKSPACE` porque el nombre de la carpeta de datos difiere del de desarrollo.
- **Sólo loopback**: la URL se compone con `127.0.0.1` y un puerto validado; nada externo.
- **Empaquetado**: `main/mcp-stdio.ts` entra por `tsconfig.electron.json` y se lanza con
  `ELECTRON_RUN_AS_NODE=1 <binario> <app.asar>/build/main/mcp-stdio.js`. No es el proceso de la
  app: no abre ventana ni toma el candado de instancia única. Ajustes → Servidor MCP arma el
  bloque con las rutas reales (IPC `mcp-direct-launch`); en el repo, `npm run mcp:config`.
  En los dos, en el formato del arnés que se elija (`mcpConfigBlock` de `src/lib/harnesses.ts`:
  JSON de Claude Code, TOML de Codex, JSON de Antigravity u opencode; tabla en
  `mcp-server/README.md`).
- Si la app deja de responder **durante** una llamada, no se reintenta en local: pudo haberla
  hecho. El error pide verificar antes de reintentar.

Verificado en vivo (2026-12-06) con la app en desarrollo: con la app cerrada, 62 herramientas
desde una carpeta ajena; con la app abierta, 89, edición en el lienzo con el cursor
`claude-code`, y la entrada empaquetada con el binario de Electron en modo Node. **Sin
verificar**: la ruta dentro de `app.asar` de un instalador real y Windows.

## Modo stdio vs modo app

El modo directo es la suma de las dos columnas: se comporta como la de la app cuando la app
está, y como la de stdio —sobre el workspace de la app— cuando no.

| | stdio (`mcp-server/index.ts`) | app (`mcp-http.ts`) |
|---|---|---|
| Requiere | el repo clonado + `npx tsx` | la app instalada, servidor activado en Ajustes |
| Registro | `.mcp.json` del repo (Claude Code lo descubre) | `http://127.0.0.1:<puerto>/mcp` |
| Workspace | `PROCESSFLOW_WORKSPACE` o cwd | `userData/mcp-workspace` |
| `export_to_app` | escribe `.json`, el humano lo importa | inyecta al lienzo al momento |
| `export_as_view`, `export_mermaid_view`, `get_app_state` | no se registran | disponibles |
| Lectura de la app (`list_views`, `get_view`, `list_artifacts`, `get_artifact`) | no se registran | disponibles (puente con timeout) |

Persistencia común: el modelo en curso vive en `<workspace>/.processflow/diagrams/<id>.json`
y las exportaciones en `<workspace>/<id>.json`. Sobreviven reinicios; el playground comparte
el mismo workspace, así que un diagrama creado ahí lo ve Claude Code y al revés.

**Seguridad del modo app:** escucha sólo en `127.0.0.1`; transporte *stateless* (un servidor
MCP nuevo por petición, sin sesiones); un POST cross-origin de navegador dispara un preflight
CORS que el servidor no responde, así que queda bloqueado.

## Cómo se agrega una herramienta

1. La lógica va en `src/lib/mcp/` — pura, con su prueba en `__tests__/` al lado (§P3).
   Si decide algo sobre tipos de elemento, se escribe sobre **roles** (§P6).
2. `registerProcessflowTools` sólo mapea: parseo con `zod`, cargar/guardar el modelo,
   formatear la respuesta con `text()` / `fail()`.
3. Si la herramienta necesita la app viva, va detrás de su callback en `McpToolsOptions`
   (`if (opts.exportViewToApp) { … }`): en stdio no debe ni aparecer.
4. La `description` es la interfaz de usuario del agente: dice **cuándo** usarla y qué pasa
   si se salta el paso, no sólo qué hace. Es lo que lee un modelo que no vio este repo.
5. Si cambia el ciclo, se actualiza el skill (`src/lib/mcp-skill.ts`) y se re-sincroniza
   (`npm run skills:sync`), o el gate falla.

## Qué está probado y qué no

| Señal | Dónde | Estado |
|---|---|---|
| Lógica pura (modelo, layout, calidad, revisión, mermaid, app-state) | `src/lib/mcp/__tests__/` | cubierta, en el gate |
| Registro de herramientas (export como vista, trazabilidad, ambigüedades, calidad, update/relayout, suggest_views, skills, **lectura de la app**) | `main/services/__tests__/mcp-tools.test.ts` | cubierta, en el gate |
| Resolución de la lectura (proyecto/vista/artefacto por nombre, ambigüedad, revisiones, recorte) | `src/lib/mcp/__tests__/app-read.test.ts` | cubierta, en el gate |
| El puente IPC real (timeout, ventana cerrada, respuesta tardía) | — | **deuda**: probado por unidad con un `readApp` falso, no con Electron vivo |
| Arnés completo por stdio (ingesta → citas → ambigüedades → calidad → revisión → export → install_skill) | script manual contra `mcp-server/index.ts` | verificado a mano (ver `STATUS.md`) |
| Modo app end-to-end (`get_app_state` con la app viva, `export_as_view`, la banda vacía en el lienzo) | — | **deuda declarada**: se verifica a ojo |
| Bloques de conexión y carpetas de skills por arnés | `src/lib/__tests__/harnesses.test.ts`, `mcp-tools.test.ts` | cubierta, en el gate; Codex y opencode además leídos por el CLI real |
| Chat de la ficha y Analista sobre Codex / Antigravity | `src/lib/agent-cli/__tests__/`, `src/lib/ai/__tests__/` | cubierta por unidad; en vivo fuera de la app. **Deuda**: dentro de la app corriendo |
| Cobertura exigida de `main/` y `mcp-server/` | `vitest.config.ts` | **no hay**: la cobertura se exige sólo en `src/lib/**` |

## Gotchas

- **Barrel prohibido** en `mcp-tools.ts` (ver arriba): `export *` + tsx = nombres perdidos.
- **stdout es el protocolo** en el modo stdio: todo log va a `stderr`. Un `console.log`
  suelto rompe la sesión del cliente.
- El skill instalado se **renderiza con la config del transporte**: si agregás una
  herramienta app-only, revisá que la plantilla no la mencione en modo stdio.
- Más síntomas y sus mecanismos: `docs/harness/gotchas.md`.
