# Arquitectura — Processflow Architect

Documento técnico del funcionamiento interno. Para una visión general del producto,
ver el [README](../README.md).

## Modelo de procesos (Electron)

La app tiene dos procesos, como toda app Electron:

```
┌─────────────────────────────┐         IPC          ┌──────────────────────────────┐
│  Proceso MAIN (Node)         │ ◀──── invoke/send ──▶ │  Renderer (Next.js + React)   │
│  main.ts, main/*             │                       │  src/*                        │
│                              │                       │                               │
│  · ventana y ciclo de vida   │                       │  · UI completa                │
│  · handlers IPC              │                       │  · estado (contexts)          │
│  · servicios: PDF, mermaid,  │                       │  · IA LOCAL (LiteRT/WebGPU)   │
│    modelos .litertlm         │                       │                               │
│  · schemes app:// y          │                       │                               │
│    litert-model://           │                       │                               │
└─────────────────────────────┘                       └──────────────────────────────┘
                         ▲                                       │
                         └──────────  preload.ts  ───────────────┘
                              expone window.electronAPI (contextBridge)
```

**Decisión clave:** la inferencia de IA corre en el **renderer**, no en el main.
LiteRT-LM necesita WebGPU, que solo existe en un contexto seguro de navegador. Por eso:

- `main.ts` habilita WebGPU explícitamente (`enable-unsafe-webgpu`, feature `WebGPU`)
  y **no** desactiva la aceleración por hardware.
- El scheme `app://` con el que electron-serve sirve el renderer en producción se
  registra como `secure`; sin eso, WebGPU no se expone en el binario empaquetado.
- Los modelos `.litertlm` se sirven desde `userData/models/litert/` vía el scheme
  privilegiado `litert-model://` (con soporte de Range para streaming del archivo).

## Superficie IPC

Definida en `preload.ts` (renderer) y `main/ipc.ts` (main). Todo lo que el renderer
puede pedirle al main.

El renderer **no** lee `window.electronAPI` directo: lo pide con `hostBridge()` de
`src/lib/host-bridge.ts`, y decide qué mostrar con `capacidadesHost()`. Es el puerto
que deja preparada la edición web ([ADR 0005](decisions/0005-edicion-web-empresarial.md)):
allí un adaptador inyectado con `setHostBridge` atiende el subconjunto que tenga, sin
tocar las pantallas. La regla PUENTE del lint impide volver al acceso directo.

| `window.electronAPI` | Canal IPC | Hace |
|----------------------|-----------|------|
| `generatePdf(md)` | `convert-md-to-pdf` | Markdown → PDF (md-to-pdf + Puppeteer). |
| `brandFetchSite(url)` | `brand-fetch-site` | Lee la página de un cliente (https, una redirección, 1 MB, 10 s) para proponer su marca (spec 023). La única petición a un sitio ajeno; vuelve texto. |
| `copyToClipboard(text)` | `copy-to-clipboard` | Copia al portapapeles del SO. |
| `litertModelsList()` | `litert-models-list` | Lista modelos `.litertlm` + RAM disponible. |
| `litertModelDownload(id)` | `litert-model-download` | Descarga un modelo (emite progreso). |
| `litertModelDelete(id)` | `litert-model-delete` | Borra un modelo local. |
| `litertModelReveal(id)` | `litert-model-reveal` | Lo muestra en el explorador de archivos. |
| `onLitertModelProgress(cb)` | `litert-model-progress` | Suscripción al progreso de descarga. |
| `navigate(cb)` / `onDesignerAction(cb)` | `navigate` / `designer-action` | Eventos main→renderer. |

## Capa de IA (`src/lib/ai/`)

El diseño está pensado para **escalar sin tocar los componentes**: la UI llama a una
tarea por su id, y el router decide el motor.

```
componente / hook (useAi)
        │  route(task, input)
        ▼
   router.ts  ── elige proveedor según política ──┐
        │                                          │
        ▼                                          ▼
   providers.ts ── runLocal() ──▶ litert-engine.ts (LiteRT-LM / WebGPU)
                └─ runRemoteFlow() ─▶ flujos Genkit (orquestación estructurada, también local)
```

- **`tasks.ts`** — catálogo de `AiTask`. Cada tarea declara su `tier`
  (`light`/`heavy`), si necesita salida `structured`, el tope `maxLocalChars`,
  cómo construir el prompt local y/o el flujo remoto.
- **`router.ts`** — política de enrutado:
  1. `heavy` o `structured` → motor capaz (no degrada a un modelo que no puede).
  2. `light` → local (corto, frecuente, gratis, offline)… salvo que la entrada
     exceda `maxLocalChars`.
  3. Fallback **asimétrico**: `light` puede degradar; `heavy` no.
- **`providers.ts`** — abstracción uniforme de motores. `ProviderId = "local" | "remote"`
  por compatibilidad histórica, pero **ambos corren localmente**: `remote` es la
  orquestación Genkit estructurada en el proceso main, no la nube.
- **`litert-engine.ts` / `litert-agent.ts`** — motor de inferencia (one-shot) y agente
  ReAct sobre el modelo local. El engine mantiene **una sola conversación viva**: el
  contexto procesado del runtime es un slot único, así que abrir una conversación cierra
  la anterior y las creaciones van en serie (ver `gotchas.md`).
- **`agent-profiles.ts`** — quién atiende el chat: **Analista** (lee y redacta) y
  **Constructor** (crea, edita y elimina con las herramientas del MCP). El perfil trae la
  allowlist de ids de herramientas; que esos ids existan de verdad lo prueba
  `main/services/__tests__/builder-allowlist.test.ts`.
- **`builder-tools.ts` / `builder-run.ts` / `builder-agent.ts`** — el agente constructor:
  veredicto de cada llamada (`ejecutar` · `confirmar` · `rechazar`), estado de la corrida
  (tope de pasos, cambios aplicados, resumen) y el bucle, que ejecuta por el transporte MCP
  **en memoria** (`mcpPlaygroundCall`) sin necesidad de encender el servidor HTTP. Lo
  destructivo NUNCA se ejecuta sin el sí del humano (§P10). El turno del modelo es la
  `AiTask` `builder-turn`, así que respeta el modo de IA vigente sin política propia (§P5).
- **`builder-intent.ts` / `builder-creative.ts` / `builder-editor.ts`** — los **dos modos**
  del constructor (feature 015). El bucle ReAct encadenaba una llamada por turno y con el
  motor local eso no alcanza para crear un diagrama (63 pasos y lienzo vacío, medido):
  - `builder-intent.ts` clasifica el pedido —`creativo` · `editor` · `consulta` · `ambiguo`—
    mirando primero la **forma** de la frase (saludo, cortesía, verbo de explicación, duda,
    interrogativo, signo de pregunta, sujeto al frente) y recién después el **verbo**, sin
    gastar una inferencia. El orden va de la señal más segura a la más floja porque el error
    caro es uno: escribir sobre el lienzo cuando sólo se preguntó (#800). Una `consulta`
    («¿para qué dos ALB?») la responde la `AiTask` `builder-answer` con la vista en Mermaid y
    el hilo reciente, sin herramientas. Lo que la frase sola no decide («¿y si agregamos una
    caché?», «hacelo») queda `ambiguo` y lo desempata el modelo (`builder-intent`, otra
    `AiTask`); sólo si tampoco decide se pregunta, con «Sólo responder» como primera salida.
    El modo elegido y su motivo —regla, modelo o humano— van a la traza.
    **Cómo se mide:** `src/lib/ai/__tests__/intent-bank.ts` es un banco de frases etiquetadas
    más una reserva que no se afina; en el gate exigen cero preguntas clasificadas como
    escritura (y cero pedidos contestados como charla) y un piso de acierto exacto.
    `npm run eval:intent -- --cli codex` mide en vivo, fuera del gate, el desempate del
    modelo, consultas de punta a punta y correcciones de punta a punta (`--correcciones`
    corre sólo esas).
    La quinta intención es `refinar` (#806): **retroalimentación sobre lo que ya está
    dibujado** —«para esa vista usar ECS con Fargate y Postgres», «mejor con Aurora», «no,
    que la base sea…»—. La `AiTask` `refine-diagram` recibe el diagrama actual en Mermaid,
    el hilo y la corrección, y devuelve la vista completa ya corregida conservando lo que no
    se tocó. Se aplica directo (lo decidió el humano: ida y vuelta rápida), la respuesta
    cuenta qué se agregó y qué se quitó, y la corrida ofrece «Deshacer». Un cambio del modo
    `editor` que no es una operación de un paso («cambiá la base a Postgres», «agregá una
    caché entre A y B») también se atiende así, en vez de caer al bucle de herramientas;
    borrar no: lo destructivo sigue por el camino que confirma. Y si en ese bucle el modelo
    contesta que «no tiene las herramientas» —un CLI agéntico las busca entre las suyas—,
    se le explica una vez que las ejecuta la app y, si insiste, la corrida termina diciendo
    qué pasó: nunca llega al humano como una pregunta con botones.
  - `builder-creative.ts` resuelve «hacéme un diagrama de X» en **una** inferencia: le
    muestra al modelo lo que ya hay en **Mermaid**, recibe el Mermaid completo y lo
    convierte con `fromMermaid`. Un solo reintento con los hallazgos; nunca publica un
    grafo vacío, y pisar una vista con contenido lo decide el humano (§P8, §P10).
  - `builder-editor.ts` resuelve «agregá X» / «invertí esa flecha» con las consultas
    deterministas de `builder-queries.ts` y UNA llamada `*_view_*`; si el pedido no alcanza
    (dos homónimos, ninguna coincidencia) pregunta con opciones en vez de elegir.
  La convención del Mermaid es que **el tipo viaja explícito** —`id["Nombre<br><i>Tipo</i>"]`,
  y un contenedor es un `subgraph` con la misma etiqueta—: la silueta no identifica el tipo
  (doce tipos DDD son elipses), así que deducirlo del dibujo violaría §P6 el primer día.
- **`agent-run.ts`** — estado puro de una corrida del agente: lecturas, notas, plan,
  preguntas al humano, cobertura y citas. Incluye `fallbackPlan`, el plan de rescate con
  lo ya leído para cuando el modelo no logra redactar uno válido.
- **`../artifacts/request.ts`** — pedido EXPLÍCITO de artefacto (menú «+» del chat):
  resuelve familia, etiqueta y herramienta desde el registro y arma la orden que ve el
  modelo. Es lo que evita depender del gate de intención sobre la frase del usuario.
- **`graph-toon.ts`** — comprime el grafo antes de inyectarlo como contexto: poda la
  geometría/colores del lienzo y codifica en TOON (tablas CSV en vez de JSON repetido).
  Ejemplo con salida real y métricas en [compresion-toon.md](compresion-toon.md).

> **Para añadir una función de IA:** declara una nueva `AiTask` en `tasks.ts`. No se
> tocan ni el router ni los proveedores ni los componentes. Ese desacople es el patrón.

## Procesamiento del grafo (`src/lib/graph-processor.ts`)

Transforma el JSON del dominio (`agregados`, `nodos`, `aristas`,
`politicas_inter_agregados`) en lo que renderiza el lienzo: `nodes`, `links`,
`aggregates` y un `nodeTree` agrupado por agregado y tipo.

**Garantía: el lienzo nunca queda en blanco.** Dos redes de seguridad:

1. Si los agregados vienen vacíos pero hay `big_picture` con nodos, se expone como un
   agregado "Visión General".
2. El filtro normal descarta nodos sin aristas; pero si ese filtro dejaría el lienzo
   vacío, se incluyen **todos** los nodos.

Las entradas inválidas (`null`/`undefined`) lanzan error; un `agregados` ausente o
no-array se degrada a `[]` (no lanza).

## Estado del renderer (`src/context/`)

- **`GraphContext` / `GraphDataProvider`** — modelo de dominio cargado y derivados.
- **`AgentContext`** — estado del agente de IA y los artefactos del canvas.
- **`ViewsContext`** — vistas DDD (por agregado + estratégicas), notación por vista.

## Identidad de la app (`src/lib/credits.ts`)

Versión, canal (`beta`), crédito de autoría y enlaces salen de un solo módulo puro; la UI
(cabecera, pie del panel, «Acerca de» en `/docs`) lo consume. `APP_VERSION` se duplica a
mano desde `package.json` porque el renderer se exporta estático, y
`__tests__/credits.test.ts` falla si los dos números se separan.

El mapa **nombre de icono → componente lucide** de los artefactos vive en
`src/components/ai-panel/artifact-icon.tsx` (la UI resuelve lo que el registro nombra como
string, que es puro). Agregar un `kind` con un icono no mapeado falla en
`__tests__/artifact-icon.test.tsx`.

## Catálogo de iconos de tecnología (`src/lib/icons/`)

Una caja puede llevar el logo de su tecnología (PostgreSQL, Slack, Android…) además del
icono de su tipo. El catálogo es **curado y versionado**: `scripts/icon-catalog.manifest.json`
declara cada icono (fuente pineada, alias en español, categoría) y `npm run icons:build`
baja los SVG, los pasa por `sanearSvg` y escribe `catalog.generated.ts` con el hash del
manifiesto. La app no toca la red ni carga `simple-icons`/`devicon` como dependencia.
`catalog.ts` (puro) resuelve y busca; `IconoDeElemento` (lienzo) dibuja; el MCP lo expone
con `list_icons` e `icon`. Licencias en `THIRD_PARTY_LICENSES.md`. Si cambia el manifiesto
sin regenerar, `src/lib/icons/__tests__/catalog.test.ts` falla.

## Pruebas

- **Vitest**, entorno `node`. Las pruebas viven en `__tests__/` junto a su módulo.
- La cobertura exigida se concentra en `src/lib/**` (lógica pura): es lo que da
  estabilidad y lo más barato de testear sin montar React ni Electron.
- Config en `vitest.config.ts`; resuelve el alias `@/` con `vite-tsconfig-paths`.

## Empaquetado

- `electron-builder` (config en `package.json`). Genera `.dmg` (mac), `.exe` (win),
  `.AppImage` (linux).
- `asarUnpack` deja fuera del asar a Mermaid CLI y Puppeteer (necesitan binarios en disco).
- Publicación de releases vía el workflow `release-build.yml` en tags `v*`.
