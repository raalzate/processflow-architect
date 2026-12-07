# Tutorial — del arnés conectado al primer diagrama en vivo

Recorrido de principio a fin, en unos quince minutos. Al terminar vas a tener tu agente
(Claude Code, Codex, Antigravity u opencode) conectado a Processflow Architect, un diagrama
creado por él en tu lienzo, y lo vas a haber visto editar **con su cursor**, como un colaborador.

Las respuestas que aparecen abajo son las del servidor en una corrida real (app empaquetada,
2026-12-06). Los nombres de herramienta van en `código`: no hace falta que los escribas vos —se
lo pedís al agente en lenguaje natural y él las llama—, pero sirven para reconocer qué está
haciendo y para leer su traza.

La referencia completa (todos los modos de conexión, el catálogo de herramientas, la
configuración) está en el [`README.md`](README.md) de esta carpeta.

---

## 0 · Qué necesitás

- **Processflow Architect instalada**, o este repositorio clonado con `npm install` hecho.
- **Un arnés** con sesión iniciada: Claude Code, Codex, Antigravity u opencode.

No hace falta tener la app abierta para empezar: la conexión que vas a registrar funciona con
la app cerrada y pasa a trabajar en vivo cuando la abrís.

## 1 · Conectar el arnés

Vas a registrar la conexión **directa**: el arnés lanza el servidor él mismo, así que conecta
siempre.

**Con la app instalada.** Abrí la app → Ajustes → Servidor MCP → «Conexión directa». Elegí tu
arnés en el selector y copiá lo que te muestra: el bloque de configuración y, si tu arnés lo
tiene, el comando de una línea. Ya trae las rutas reales de tu instalación.

**Con el repo clonado.** Desde la raíz del repo:

```bash
npm run mcp:config -- --claude --command     # Claude Code
npm run mcp:config -- --codex --command      # Codex
npm run mcp:config -- --agy --command        # Antigravity
npm run mcp:config -- --opencode             # opencode: imprime el bloque para pegar
```

Cada uno imprime el comando de alta listo para ejecutar (opencode no tiene comando: se pega el
bloque en `opencode.json`). Dónde guarda la configuración cada arnés está en
[«El bloque de cada arnés»](README.md#el-bloque-de-cada-arnés).

> **Si ya tenías una entrada `processflow-architect` apuntando a una URL** (`http://127.0.0.1:7331/mcp`),
> quitala antes: con la app cerrada esa entrada falla al conectar y tapa a la directa. En
> Claude Code: `claude mcp remove processflow-architect -s user`.

## 2 · Comprobar que conectó

Reiniciá la sesión del arnés (la lista de servidores se lee al arrancar) y pedile:

> ¿Qué herramientas de processflow-architect tenés?

- **Con la app cerrada** ves **62** herramientas: diseñar, validar, revisar, exportar a `.json`.
- **Con la app abierta y su servidor activo** (Ajustes → Servidor MCP → «Activar servidor») ves
  **89**: se suman las del lienzo (`get_screen`, `point_at`, `add_view_element`…).

Abrir o cerrar la app a mitad de sesión **no obliga a reconectar**: la lista se actualiza sola.

Para ver el estado sin pasar por el agente: `claude mcp list` o `codex mcp list`.

Si algo falla acá, saltá a [«Cuando algo no sale»](#7--cuando-algo-no-sale).

## 3 · El primer diagrama

Abrí la app y activá su servidor MCP. Después pedile al agente:

> Mirá el estado de la app. Después creá un diagrama DDD llamado «Pedidos» con el comando
> «Crear pedido» y el evento «Pedido creado», conectados, y llevalo a la app como proyecto nuevo.

Lo que hace, llamada por llamada:

| Llamada | Qué responde |
|---|---|
| `get_app_state` | `Proyecto activo: NINGUNO (la app está en la pantalla de bienvenida). Implicación: export_to_app creará el proyecto` |
| `create_diagram` · `name: "Pedidos"`, `notation: "ddd"` | `Diagrama creado y FIJADO… diagramId="pedidos", notación=ddd. Las próximas llamadas pueden omitir diagramId` |
| `add_node` · `name: "Crear pedido"`, `type: "Comando"` | `Nodo "Crear pedido" añadido (id=crear-pedido).` |
| `add_node` · `name: "Pedido creado"`, `type: "Evento"` | `Nodo "Pedido creado" añadido (id=pedido-creado).` |
| `add_edge` · `from: "crear-pedido"`, `to: "pedido-creado"` | `Arista crear-pedido → pedido-creado añadida.` |
| `export_to_app` · `mode: "new"`, `projectName: "Pedidos"` | `✅ Proyecto "Pedidos" creado… Es el proyecto activo.` |

Dos cosas para notar:

- **`get_app_state` va primero.** Le dice al agente qué hay abierto y qué va a pasar si exporta:
  con un proyecto abierto, `export_to_app` lo **actualiza**; por eso acá se pide `mode: "new"`.
- **En el workspace las aristas usan los `id`** (`crear-pedido`), no los nombres. El `id` lo
  devuelve cada `add_node`.

Los tipos válidos dependen de la notación: `list_notations` las enumera y `describe_notation`
da los `type` de una. Antes de llevar algo serio a la app, `validate_diagram` y `review_diagram`
revisan el modelado; para un diagrama de dos cajas no hacen falta.

## 4 · Editar en vivo, con el cursor del agente

El diagrama ya está en tu lienzo. Ahora pedile un cambio y miralo pasar:

> Agregá el evento «Pago recibido» a la vista, conectalo desde «Crear pedido» y señalámelo.

| Llamada | Qué responde | Qué ves en la app |
|---|---|---|
| `add_view_element` · `name: "Pago recibido"`, `type: "Evento"` | `✅ "Pago recibido" (Evento) agregado a la vista. (vista "Modelo")` | La caja aparece y el cursor del agente va a ella |
| `add_view_edge` · `from: "Crear pedido"`, `to: "Pago recibido"` | `✅ Relación "Crear pedido" → "Pago recibido" agregada.` | La flecha se dibuja |
| `point_at` · `element: "Pago recibido"`, `note: "nuevo evento"` | `✅ Cursor en "Pago recibido" (vista "Modelo").` | El cursor se posa sobre la caja, que queda resaltada, con la etiqueta `<arnés> · nuevo evento` |

Diferencias con el paso anterior:

- Las herramientas `*_view_*` trabajan sobre **tu vista abierta**, no sobre el workspace, y
  nombran los elementos **como se ven en el lienzo** («Crear pedido»), no por `id`.
- El cursor lleva el nombre con que se presenta tu arnés (`claude-code`, `codex-mcp-client`…),
  se va solo a los 15 segundos sin actividad y, en un proyecto compartido, lo ven también las
  demás personas de la sala, como un participante aparte.

## 5 · Que el agente vea lo que vos ves

> Sacá una captura de la pantalla y decime qué ves.

`get_screen` le devuelve una imagen de la **ventana completa** —encabezado, pestañas, lienzo con
tu zoom, ficha y paneles abiertos, los cursores— junto con el estado en texto. Es lo que hay en
pantalla: lo que quedó fuera del encuadre no sale. Para ver el diagrama entero aunque no entre,
está `get_view_image`.

El ciclo que rinde cuando el agente trabaja sobre tu lienzo:

```
get_screen → point_at (anuncia qué va a tocar) → edita → get_screen (comprueba)
```

## 6 · Instalar los skills

Los skills le enseñan al agente el método completo: mirar el estado antes de tocar, citar de
dónde sale cada elemento, preguntarte una sola vez lo que el documento no decide, validar y
mostrarte una revisión antes de exportar.

> Instalá los skills de Processflow en este proyecto.

El agente llama a `install_skill` con `scope: "project"` y la raíz del proyecto. El servidor los
escribe en la carpeta que lee **tu** arnés —la deduce de cómo se presenta el cliente— y con la
configuración de esta conexión ya puesta:

| Arnés | Carpeta en el proyecto | Cómo se invoca |
|---|---|---|
| Claude Code | `.claude/skills/` | `/disenar-diagrama` |
| Codex | `.agents/skills/` | `$disenar-diagrama` |
| Antigravity | `.agents/skills/` | `/disenar-diagrama` |
| opencode | `.opencode/skills/` | pidiéndoselo: «usá el skill disenar-diagrama» |

Reiniciá la sesión del arnés para que los cargue. Después:

> /disenar-diagrama — modelá el proceso de devoluciones a partir del documento que te adjunto

## 7 · Cuando algo no sale

| Qué ves | Qué pasa | Qué hacer |
|---|---|---|
| El arnés marca el servidor como caído al arrancar | La entrada registrada es la URL HTTP y la app está cerrada | Registrá la conexión directa (paso 1) y quitá la de URL |
| Ves 62 herramientas y esperabas 89 | La app está cerrada, o abierta con su servidor apagado | Ajustes → Servidor MCP → «Activar servidor». No hace falta reconectar |
| «… necesita la app abierta» | Pediste una herramienta del lienzo sin la app | Abrí la app y activá su servidor |
| «No hay un proyecto abierto en la app» | La app está en la pantalla de bienvenida | `export_to_app` con `mode: "new"`, o abrí un proyecto |
| «"Evento" no es un tipo de c4. Los válidos: …» | El tipo no es de la notación de **esa vista** | Usá uno de los que lista el error, o `describe_notation` |
| «La fuente "Crear pedido" no existe. Los que hay: "crear-pedido"…» | `add_edge` (workspace) va por `id` | Usá el `id` que devolvió `add_node` |
| «La app no confirmó en 10000 ms» | La app estaba ocupada; **puede** que lo haya hecho igual | `get_app_state` antes de reintentar, para no duplicar |
| No ves el cursor | Pasaron 15 s, o editó otra vista | `point_at` lo trae de vuelta |

La tabla completa, con puertos y configuración, está en
[«Si no conecta»](README.md#si-no-conecta).

---

## Qué sigue

- [El catálogo de herramientas](README.md#herramientas), por fase.
- [Flujos típicos](README.md#flujos-típicos): diseñar desde un documento, actualizar un diagrama que ya existe.
- Cómo está hecho por dentro: [`docs/architecture/mcp.md`](../docs/architecture/mcp.md).
