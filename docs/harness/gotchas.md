# Gotchas — lo que ya nos costó horas

Formato fijo: **síntoma observable → causa raíz → regla → mecanismo que la hace fallar**.
Se escribe en el momento en que se paga, no "cuando haya tiempo" (`/lesson <incidente>`).

Higiene: si un test o un hook ya garantiza la regla, la entrada se recorta a una línea que apunta
al mecanismo. La prosa duplicada sólo gasta contexto.

Cada entrada está **espejada** en un issue cerrado (`Issue: #N`, label `gotcha`) para poder citarla
desde un PR o una discusión. El archivo sigue siendo la fuente: es lo que exige la regla INCIDENTE
del lint y lo que viaja con el clon. Espejar uno nuevo: `node scripts/sdd-github.mjs mirror-docs --apply`.

---

### GOTCHA: el motor local no arranca en el binario empaquetado

Issue: #95

Síntoma: la IA local funciona en `npm run electron-dev` y en el `.dmg` no; el renderer no ve `navigator.gpu`.
Causa:   WebGPU viene `disabled_off` en Electron, y los schemes privilegiados (`app://`,
         `litert-model://`) tienen que registrarse una sola vez y como `secure`, o el binario
         empaquetado no expone WebGPU.
Regla:   `main.ts` conserva `enable-unsafe-webgpu` y `enable-features: WebGPU`; jamás se reactiva
         `app.disableHardwareAcceleration()`; los schemes se registran una vez y `secure: true`.
Mecanismo: regla WEBGPU de `scripts/repo-lint.mjs` (los switches y la prohibición); el resto es
         `CONSTITUTION.md` §P7 + review.

### GOTCHA: `onnxruntime-node` mata el proceso al generar con Gemma

Issue: #96

Síntoma: el proceso muere sin excepción de JS (crash nativo) al pedir generación.
Causa:   `onnxruntime-node` no soporta ese modelo; no es un error de configuración, no hay flag que
         lo arregle.
Regla:   el motor local es `@litert-lm/core` sobre WebGPU **en el renderer**. No se vuelve a
         intentar generar desde el proceso main con onnxruntime.
Mecanismo: ninguno ejecutable — memoria y `CLAUDE.md`. La dependencia sigue en `overrides` por otras
         rutas del árbol, así que la trampa está viva: candidato a regla de lint si reaparece.

### GOTCHA: editás el agente local y la app sigue con el código viejo

Issue: #97

Síntoma: cambios en `src/lib/ai/litert-agent.ts` o en el motor no tienen ningún efecto; ni error, ni
         comportamiento nuevo.
Causa:   Fast Refresh de Next no re-evalúa esos módulos (viven detrás del arranque del motor).
Regla:   tras tocar el agente o el motor, **matar y relanzar** `npm run electron-dev`. Si el cambio
         "no hizo nada", primero relanzar y recién después dudar del cambio.
Mecanismo: ninguno ejecutable (es del entorno de desarrollo, no del artefacto). Memoria pura.

### GOTCHA: el servidor MCP no encuentra las herramientas exportadas por un barrel

Issue: #98

Síntoma: `npx tsx mcp-server/index.ts` arranca pero faltan herramientas, o el import resuelve `undefined`.
Causa:   un `export *` (barrel) no sobrevive la resolución de `tsx` en ese entry point.
Regla:   en `mcp-server/`, importar cada módulo por su ruta concreta; nada de barrels.
Mecanismo: ninguno ejecutable — memoria. Se nota al arrancar el servidor.

### GOTCHA: `vitest run` verde y el build roto igual

Issue: #99

Síntoma: tests verdes, `npm run build` falla por un import inválido o un tipo.
Causa:   vitest transpila por archivo y **no** hace type-check del proyecto; dev y prod además
         resuelven módulos distinto (y el empaquetado de Electron agrega asar).
Regla:   nada se entrega con una sola señal. El entregable es `npm run gate`.
Mecanismo: `scripts/gate.sh`, el hook `Stop` (`.claude/hooks/gate-stop.mjs`) y el job `gate` de CI.

### GOTCHA (RESUELTA): correr el gate completo con la app abierta rompía el dev server

Issue: #100

Síntoma: la ventana de Electron mostraba `Runtime Error · Cannot find module './1331.js'` con un
         require stack que apuntaba a `.next/server/webpack-runtime.js`.
Causa:   `npm run gate` incluye `npm run build`, y `next build` reescribía `.next/` — el MISMO
         directorio desde el que servía `next dev`. El dev server quedaba pidiendo chunks que
         ya no existían.
Regla:   ya no aplica: el gate se puede correr con la app abierta.
Mecanismo: `next.config.ts` da al dev server su propio `distDir` (`.next-dev/`), así el build de
         producción no lo pisa. El aviso que traía `gate.sh` se retiró porque describía un
         problema que dejó de existir.

### GOTCHA: la app lanzada por el agente muere al terminar la tarea

Issue: #101

Síntoma: la ventana de Electron se cierra sola; el log termina en `exited with signal SIGTERM`
         sin ninguna línea de crash.
Causa:   se lanzó como proceso HIJO de una tarea en segundo plano del agente; al detenerse la
         tarea, el hijo recibe SIGTERM.
Regla:   lanzarla desprendida (`nohup … & disown`) para que su ciclo de vida no dependa del
         agente. El trabajo del MCP no se pierde igual (cada `add_node`/`add_edge` persiste en
         `<workspace>/.processflow/diagrams`), pero la conexión del agente sí se corta.
Mecanismo: ninguno ejecutable — memoria.

### GOTCHA: cablear un tipo de componente rompe las otras notaciones

Issue: #102

Síntoma: una vista BPMN o C4 pierde iconos/colores, o un contenedor deja de comportarse como tal,
         después de un cambio que "sólo tocaba DDD".
Causa:   el tipo se comparó contra un literal (`tipo_elemento === "Contexto Delimitado"`) en vez de
         derivarse del registro de notaciones.
Regla:   `src/lib/notations.ts` es la única fuente de verdad. Los archivos que ya lo violan son
         deuda declarada y esa lista sólo baja.
Mecanismo: regla NOTACION de `scripts/repo-lint.mjs` + allowlist en `.claude/harness.config.json`.

### GOTCHA: `ENOENT __harness-selftest-tmp.tsx` en el build de Next

Issue: #103

Síntoma: correr el gate con `next dev`/`electron-dev` vivo deja el navegador en
         `Build Error — ENOENT: no such file or directory, stat '…/__harness-selftest-tmp.tsx'`,
         reportado sobre `globals.css`. Recargar lo arregla y vuelve al gate siguiente.
Causa:   el self-test probaba los frenos del lint **escribiendo archivos temporales dentro de
         `src/`** y borrándolos al instante. El watcher de Next y el escaneo de contenido de
         Tailwind los alcanzaban a ver; cuando iban a leerlos ya no existían.
Regla:   el arnés no escribe nunca en el árbol de fuentes. Para probar un freno del lint se le pasa
         el contenido por stdin y la ruta sólo elige las reglas:
         `node scripts/repo-lint.mjs --file <ruta virtual> --stdin`.
Mecanismo: `--stdin` en `scripts/repo-lint.mjs` + el helper `lintVirtual`/`frenoDelLint` del
         self-test, y un caso del propio self-test que falla si vuelve a quedar un
         `__selftest*` dentro de `src/`.

### GOTCHA: gate verde en local, rojo en CI por el link-check de docs

Issue: #104

Síntoma: `npm run gate` verde en la máquina y `GATE ROJO — señales fallidas: link-check de docs`
         en GitHub Actions, con `AGENTS.md: enlace rota → .tessl/RULES.md` y cuatro punteros más.
Causa:   `docs-linkcheck.mjs` medía la existencia contra el **disco** (`fs.existsSync`). `.tessl/`
         la genera `tessl install` y está gitignored: existe acá y no en el clon del runner. La
         señal dependía de la máquina, que es la peor variante de señal.
Regla:   una ruta citada "existe" si la tiene el CLON, no si la tiene tu disco. Lo que produce una
         herramienta externa fuera del control de versiones se **declara** en
         `.claude/harness.config.json` → `docs.externalPaths`; no se tapa el error.
Mecanismo: `docs-linkcheck.mjs` mide contra `git ls-files` (un archivo nuevo sin `git add` vale;
         uno gitignored, no, y el mensaje lo dice), más dos casos del self-test: uno que escribe un
         cebo gitignored y exige que el link-check lo cace, y otro que exige que `externalPaths`
         se respete. Modo virtual para probarlo sin escribir en fuentes:
         `node scripts/docs-linkcheck.mjs --file <ruta virtual> --stdin`.

### GOTCHA: el índice de graphify «atrasado 0 minutos» (frescura medida por reloj)

Issue: #105

Síntoma: `GATE ROJO — señales fallidas: self-test del arnés índice del repo`, y
         `graph-check: el índice es más viejo que HEAD (0 min de atraso)` justo después de un
         commit cuyo post-commit había dicho «índice de graphify actualizado».
Causa:   la señal comparaba el **mtime** de `graphify-out/graph.json` contra la fecha de HEAD.
         `graphify update` **no reescribe** el archivo cuando no encontró nada nuevo, así que un
         commit sin cambios indexables (o dos commits seguidos) dejaba el mtime del commit
         anterior: más viejo que HEAD por segundos, y rojo sin que nada estuviera desactualizado.
Regla:   la frescura de un derivado se mide por **contenido**, no por reloj. El productor deja
         escrito PARA QUÉ commit produjo; el verificador compara eso, y sólo se queja si entre
         ambos cambió algo que el índice sabe leer.
Mecanismo: `.githooks/post-commit` sella `graphify-out/.indexed-head` con el sha indexado (también
         cuando no hubo cambios indexables: el índice sigue valiendo para ese commit) y
         `scripts/graph-check.mjs` compara sello vs HEAD y, si difieren, mira si el diff entre
         ambos toca `*.ts|tsx|js|mjs|md`. Un caso del self-test exige que el sello sea el de HEAD.

### GOTCHA: el release existe pero `gh` no lo ve (borrador + token sin permiso de escritura)

Issue: #106

Síntoma: se empuja el tag `v0.2.0`, los tres builds salen verdes y
         `gh release list` / `gh api repos/:owner/:repo/releases` sólo muestran el release
         anterior. `gh api …/releases/<id>` del release que el log nombra devuelve `404`.
Causa:   `release-build.yml` publica con `draft: true`, y **un borrador sólo lo ve un token con
         permiso de escritura** en el repo. Acá `gh auth status` está logueado con una cuenta que
         tiene `permissions.push=false` (los `git push` andan por SSH, con otra identidad): para
         ese token el borrador no existe. El release estaba creado y con sus tres instaladores.
Regla:   "no aparece en `gh release list`" no es "no se creó". Antes de rehacer un release, leer el
         log del job de publicación (`⬆️ Uploading` / `✅ Uploaded` / `🎉 Release ready at …`) y
         comprobar `gh api repos/:owner/:repo --jq .permissions`. Un `404` con `push=false` es
         falta de permiso, no ausencia del objeto.
Mecanismo: sólo prosa: ningún comando del repo puede ver lo que el token del humano no ve. Lo que
         sí se arregló es el ruido que llevó al diagnóstico equivocado — los tres jobs de la matriz
         creaban y borraban borradores duplicados del mismo tag; ahora publica un job único
         (`release`) después de la matriz.

### GOTCHA: la burbuja del chat se sale del panel y corta el texto

Issue: #107

Síntoma: una respuesta del agente con un bloque de código (o cualquier línea larga) se ve cortada
         a la derecha: los párrafos siguen fuera del panel y no hay scroll horizontal.
Causa:   la burbuja es un ítem flex con `max-w-[85%]`, pero un ítem flex arranca con
         `min-width:auto` = el ancho de su contenido más terco (la línea del `<pre>`), y en CSS
         **`min-width` gana sobre `max-width`**. La burbuja crecía más que el panel y el panel,
         con `overflow-y-auto`, recortaba en horizontal.
Regla:   toda burbuja/tarjeta con `max-w-*` dentro de un flex lleva `min-w-0`, y el `<pre>` de
         Markdown envuelve (`whitespace-pre-wrap break-words`) porque vive en paneles angostos.
Mecanismo: prosa + el ejemplo en `AgentChatPanel.tsx` (comentario en la burbuja). No hay test de
         layout en el repo; se verifica a ojo con `npm run electron-dev`.

### GOTCHA: el chat muestra el JSON del protocolo en vez de una respuesta

Issue: #108

Síntoma: el mensaje del agente es un bloque `{"thought":"…","action":"read_view","args":{…}}` y la
         corrida se corta ahí (la traza queda en 2 pasos).
Causa:   el modelo local escribe **comillas dobles sin escapar** dentro de un string del JSON
         (`… (ej. "Publica productos", "Busca productos") …`). `JSON.parse` falla y el fallback
         mostraba el crudo — que en un turno de herramienta es el protocolo, no una respuesta.
Regla:   un turno de PROTOCOLO nunca se le muestra al usuario. Si el JSON no parsea pero trae
         `"action"`/`"plan"`/`"question"`/`"final"`, se rescatan los campos (`repairProtocolJson`);
         si no se puede, se le pide repetir el paso y a la tercera se cierra con un mensaje humano.
Mecanismo: `repairProtocolJson` + `looksLikeProtocol` en `src/lib/ai/litert-agent.ts`, con el JSON
         real del incidente como caso de prueba en `litert-agent.test.ts` (y el nivel de bucle en
         `litert-agent-run.test.ts`: rescata y sigue · irrecuperable no se imprime · la prosa sí).
         Además el prompt pide comillas simples dentro de los textos: baja la frecuencia del fallo,
         no lo elimina — el freno es el rescate.

### GOTCHA: `RET_CHECK !HasProcessedContext()` al lanzar una segunda tarea de IA

Issue: #109

Síntoma: con el chat del agente abierto, pedir un artefacto (o cualquier tarea suelta) muere con
         `RET_CHECK failure (…/context_handler.h:182) !HasProcessedContext() The processed context
         is already set`. Después de eso, la IA local queda muerta hasta reiniciar la app.
Causa:   el engine de LiteRT-LM guarda el contexto procesado (el preface prefillado) en **un solo
         slot**. Se abría una conversación por tarea sin cerrar la anterior, así que la segunda
         chocaba contra el slot ocupado.
Regla:   UNA conversación viva por engine. Crear una libera la anterior (`cancel()` + `delete()`),
         las creaciones van en serie, y una tarea suelta cierra la suya al terminar. Si a alguien le
         roban el slot en el medio, la conversación se reabre con el mismo preface y reenvía su hilo
         (el KV-cache se pierde, la conversación no).
Mecanismo: `activeConversation` + cola en `src/lib/ai/litert-engine.ts`, con `litert-engine.test.ts`
         cubriendo los cinco casos (libera la anterior · la tarea suelta cierra · reapertura con
         historial · retry recreando el engine si el RET_CHECK igual salta · error ajeno se propaga).
         «Limpiar» del chat llama `releaseLitertContext()`.

### GOTCHA: el tooltip queda por debajo del panel (Radix sin Portal)

Issue: #110

Síntoma: en el riel del sidebar colapsado el globo del tooltip no se lee: aparece recortado o
         tapado por la barra.
Causa:   `TooltipContent` se renderizaba DENTRO del trigger, y `SidebarContent` oculta el desborde
         en modo icono (`group-data-[collapsible=icon]:overflow-hidden`). No era z-index: era clipping.
Regla:   todo contenido flotante de Radix va en su `Portal` (al `body`), no dentro del trigger.
Mecanismo: `TooltipPrimitive.Portal` en `src/components/ui/tooltip.tsx` (+ `z-[60]`). Vale para
         cualquier tooltip dentro de un contenedor con desborde oculto.

### GOTCHA: cuatro arreglos terminados sin una sola issue abierta

Issue: #141

Síntoma: una sesión entregó cuatro cambios de producción (manijas de relación, PNG sucio,
         contención de contenedores, metadatos del proyecto en el MCP) con el gate verde y **sin
         registro**: el humano preguntó «¿estamos reportando esto?» y el historial de issues estaba
         vacío. El registro se hizo de memoria al final, con el riesgo de perder el porqué.
Causa:   la ruta SDD y el hook `sdd-router` sólo hablaban cuando el pedido usaba palabras de
         feature o de bug. Un pedido en prosa —«se vuelve difícil mover las flechas»— no casaba con
         ningún patrón, así que nadie recordó preguntar; y nada frenaba el commit sin issue: el
         freno protegía el *dónde* de los artefactos, no el *si* del registro.
Regla:   un cambio de código llega al historial con una issue referenciada (`#123`) o con una línea
         `sin-issue: <motivo>`. Antes de tocar producción se le pregunta al humano si se registra.
Mecanismo: `.githooks/commit-msg` (bloqueante: mira el diff staged y el mensaje) + ruta `issue` del
         `sdd-router`, que se desactiva sola en lo trivial (ruta `none`). Probados por
         `scripts/harness-selftest.mjs`: 7 casos del hook en un repo git temporal y 3 de ruteo.

### GOTCHA: el issue se crea sin labels y el script pasa en verde

Issue: #158

Síntoma: `npm run sdd:new 006-organizaciones.md` imprimió la URL de la issue madre #157 y terminó
         en verde, pero el issue quedó **sin labels**: ni `sdd:feature` ni `feature:006`, aunque el
         script los pasa en `--label` y el label `feature:006` sí quedó creado. El timeline de #157
         no tiene un solo evento `labeled`. Igual pasó con un `gh issue create --label bug` a mano.
Causa:   la cuenta activa de `gh` era `doctiling`, que puede ABRIR issues en el repo pero no
         etiquetar (`AddLabelsToLabelable` pide triage/write). GitHub descarta los labels y crea el
         issue igual. Peor: `gh issue edit --add-label` imprime «failed to update 1 issue» y **sale
         con código 0**, así que ni el reintento falla solo. Las features viejas (#1, #25) están
         etiquetadas porque las creó la cuenta dueña.
Regla:   todo issue nace etiquetado (`tracker.labels` mapea el tipo → label), y quien crea issues
         por script VERIFICA releyendo la API: ni `--label` ni el exit code son evidencia.
Mecanismo: `exigirLabels()` en `scripts/sdd-github.mjs` — relee los labels del issue recién creado,
         reintenta con `issue edit` y, si faltan, muere (exit 1) nombrando la cuenta activa y el
         remedio (`gh auth switch -u <dueño>`). La directriz la imprime el hook `sdd-router` con los
         nombres del config, y el self-test exige que ese recordatorio siga saliendo.

### GOTCHA: la feature nueva nace con un número de otra

Issue: #172

Síntoma: `npm run sdd:new 006-organizaciones.md` abrió la issue madre con la etiqueta `feature:006`,
         que ya era de #113 («Metadatos y referencias en la caja», 12 tareas). Corregir a 007 chocó
         con #133. Terminó en 008 después de renombrar **8 issues a mano**, dos veces.
Causa:   `nuevaFeature()` sacaba el `NNN` del NOMBRE DEL ARCHIVO y no lo contrastaba con nada. El
         número lo elegía quien escribía el spec, y el tablero no opinaba.
Regla:   una feature nueva no nace con un número usado; si el número está tomado, el comando para y
         dice cuál es el primero libre. Sin número en el nombre, tampoco arranca.
Mecanismo: `scripts/sdd-github.mjs` (`new`) consulta las etiquetas `feature:*` del repo antes de
         crear nada y sale con código 1 nombrando el primer libre. Probado a mano contra el repo:
         `003` (usado) y un archivo sin número frenan; el mensaje trae la lista de usados.

### GOTCHA: el panel lateral bajado por la barra de título se sale de la ventana

Issue: #188

Síntoma: con la barra de título propia, el pie de la ficha de elemento —«Siguiente paso» y
         «Cerrar»— quedaba **debajo del borde de la ventana**, tapado por el Dock en macOS y sin
         forma de pulsarlo. Medido en la app viva: `innerHeight` 994, la ficha de `top: 40` a
         `bottom: 1034`, el pie de 961 a 1034 → 40 px afuera.
Causa:   `globals.css` baja el panel (`body[data-titlebar="on"] .fixed.inset-y-0 { top:
         var(--titlebar-h) }`) para no dibujarse sobre los controles de ventana, pero no descontaba
         esa altura: el drawer lleva `h-full` (100 % del viewport), así que arrancaba 40 px más
         abajo y seguía midiendo lo mismo. `h-screen`/`h-svh` ya tenían el descuento unas líneas
         más arriba; al panel lateral le faltó.
Regla:   lo que se corre para dejar libre la barra de título se **acorta** en la misma medida, y la
         corrección vive en `globals.css`, no en cada pantalla.
Mecanismo: `src/lib/__tests__/window-chrome.test.ts` lee `globals.css` y exige que la regla de
         `.fixed.inset-y-0` fije `top: var(--titlebar-h)` **y** `height: calc(100% -
         var(--titlebar-h))`. Quitar el descuento pone el gate en rojo.

### GOTCHA: el registro de tiles describía un package.json que ya no existe

Issue: #224

Síntoma: la auditoría del arnés (2026-08-28) encontró `tessl.json` divergido de `package.json` en
         las dos direcciones: 13 tiles huérfanos de deps ya removidas (recharts, webpack,
         date-fns, react-markdown…) y 30 deps sin tile — entre ellas las tres de API más exótica,
         exactamente donde el agente escribe de memoria: `@litert-lm/core` (el motor de IA),
         `electron-updater` (la feature activa #208) y `@modelcontextprotocol/sdk`. Todo en verde:
         ningún comando fallaba al divergir. Es la forma «cero fuentes registradas → el agente
         escribe APIs de memoria» del §6 de buenas-practicas.md.
Causa:   `tessl.json` sólo cambia cuando alguien corre `tessl install`/`uninstall`, pero las deps
         entran y salen por `npm` sin tocarlo. Sin un freno que compare los dos archivos, el
         registro describe el package.json de hace meses y nadie lo nota, porque los tiles no se
         ejecutan: sólo informan (o desinforman) al agente.
Regla:   el registro de tiles lista dependencias reales: ni tiles huérfanos, ni dep sin tile fuera
         de la deuda declarada (`tiles.allow` en harness.config.json, que sólo baja y cuya salida
         es `tessl search` + `tessl install`).
Mecanismo: regla TILES de `scripts/repo-lint.mjs` (config `tiles`), en el gate y en el hook
         PostToolUse. Las dos direcciones están probadas en el self-test con registros inventados
         por stdin. Los 13 huérfanos se quitaron con `tessl uninstall`; las 30 deps sin tile
         quedaron como deuda declarada en `tiles.allow`.

### GOTCHA: la actualización automática en Windows pedía un archivo que no existe

Issue: #235

Síntoma: el botón «Actualizar» en Windows no hacía nada. `electron-updater` lee `latest.yml`,
         pide el archivo que ahí dice y GitHub responde **404**. Verificado contra el release
         publicado v0.8.5: el yml apuntaba a `Processflow-Architect-Setup-0.8.5.exe` y el asset
         se llamaba `Processflow-Architect.Setup.0.8.5.exe`. Nunca funcionó, en ningún release
         de la feature 011, y el tracker lo arrastró cinco versiones (#217 no se podía cerrar).
         macOS y Linux estaban sanos.
Causa:   `build.win` no declaraba `artifactName`, así que NSIS usó su default
         —`${productName} Setup ${version}.${ext}`, con ESPACIOS—. De un nombre con espacios
         salen dos nombres distintos: GitHub los convierte en puntos al recibir el asset, y
         electron-builder los escribe como guiones en el yml (asume que publica él). El release
         se publicaba entero y en VERDE: los ocho artefactos estaban, el gate pasaba y el fallo
         sólo aparecía al pulsar el botón, en una plataforma que nadie tenía delante.
Regla:   el nombre del instalador se declara y no lleva espacios; y los metadatos de un release
         publicado apuntan a artefactos que existen, con el tamaño que declaran.
Mecanismo: dos, porque el fallo tiene dos caras. Regla ARTIFACTNAME de `scripts/repo-lint.mjs`
         (en el gate, con dos casos en el self-test): un `artifactName` con espacios —o ausente,
         que es el default con espacios— pone el gate en rojo. Y `npm run release:updater-check`
         (usa red, señal manual tras publicar): lee los tres `latest*.yml` del release y verifica
         path y tamaño contra los assets. Lo que decide es puro y está probado en
         `src/lib/__tests__/release-metadata.test.ts`.

### GOTCHA: un registro consultado con `in` acepta las claves del prototipo

Issue: #282

Síntoma: `"toString"` pasaba por clave válida de un registro. Dos veces en la misma sesión, en
         módulos que no se conocen entre sí: `src/lib/canvas-nudge.ts` —`key in DIRECCIONES` daba
         `isNudgeKey("toString") === true` y `nudgeForKey` devolvía basura en vez de `null`— y
         `src/lib/sequence/messages.ts`, donde `v in SEQUENCE_MESSAGES` dejaba pasar `"toString"`
         como tipo de mensaje. Las dos las cazó una prueba escrita **a propósito** para el caso.
Causa:   `in` y el acceso por clave sobre un objeto literal ven la CADENA DE PROTOTIPOS. Un
         `Record<string, X>` usado como tabla de búsqueda contra entrada externa —una tecla, un
         campo guardado, algo que mandó un agente— acepta `toString`, `constructor`, `valueOf` y
         `hasOwnProperty` como claves propias, y el acceso devuelve una función en vez de
         `undefined`. Duele acá porque los registros son el patrón central del repo
         (`EDGE_RELATIONS`, `ALL_ELEMENTS`, `NOTATION_HELP`, `SEQUENCE_MESSAGES`) y todos se
         consultan con datos de afuera. Que lo cazaran las pruebas no es garantía: las cazó
         porque alguien escribió el caso; un registro nuevo sin ese test pasa el gate con el
         agujero adentro, y dos ocurrencias independientes en una sesión es patrón, no casualidad.
Regla:   la pertenencia y el acceso por clave de afuera pasan por `enRegistro`/`deRegistro`
         (`src/lib/registro.ts`). Ni `in` contra un registro, ni `hasOwnProperty` escrito a mano
         (correcto, pero repetido en tres módulos y sin un solo lugar donde probarlo).
Mecanismo: regla REGISTRO de `scripts/repo-lint.mjs` (config `registry`: `dirs`, `allow`,
         `helper`), en el gate y en el hook PostToolUse, con dos casos en el self-test —`in
         EDGE_RELATIONS` y el `hasOwnProperty` a mano ponen el lint en rojo y nombran el helper—.
         `for (const k in REGISTRO)` no se marca: recorrer las claves propias enumerables de un
         literal es legítimo. Lo que decide está probado en `src/lib/__tests__/registro.test.ts`,
         que barre `toString`, `constructor`, `valueOf`, `hasOwnProperty` y `__proto__`.

### GOTCHA: el force-push se lleva lo que el humano mergeó en la rama

Issue: #306

Síntoma: la rama remota tenía un merge del humano (un PR mergeado DENTRO de ella) y el agente,
         que venía rebasando esa misma rama, iba a empujar su versión reescrita: el merge
         desaparecía. Lo frenó `--force-with-lease` («stale info»), no el arnés.
Causa:   el lease sólo pregunta «¿el remoto está donde yo creo?». Con la referencia de
         seguimiento FRESCA responde que sí y deja pasar el push, aunque esa referencia tenga
         commits que la rama local no tiene: ahí el force-push los borra. La regla de
         `bash.deny` cubría el otro caso —`--force` sin lease— y por eso parecía cubierto.
         El disparador es trabajar en paralelo sobre una rama con PR abierto: el humano mergea
         algo mientras el agente reescribe historia, que es lo normal cuando hay PRs apilados.
Regla:   antes de un force-push se mide qué se pierde. Si `origin/<rama>` tiene commits que la
         rama local no, **no se reescribe: se mergea** (`git fetch && git merge origin/<rama>`).
         Descartar esos commits exige confirmación explícita del humano, dicha en el mensaje.
Mecanismo: `.claude/hooks/push-guard.mjs` (lo que decide, puro) + `bash-guard.mjs`, que bloquea
         el push y lista los commits que se perderían. Mide contra la referencia de seguimiento,
         sin red, así que los dos frenos se reparten el trabajo: referencia vieja → la frena el
         servidor con el lease; referencia fresca → la frena el hook antes de tocar la red. Tres
         casos en `scripts/harness-selftest.mjs` con un remoto de verdad en un temporal (borra
         trabajo → bloquea; rama nueva → pasa; push normal → ni lo mira).

### GOTCHA: una silueta nueva se dibuja como una caja y nadie se entera

Issue: #306

Síntoma: se agrega un tipo con una forma nueva, la app no falla, no hay error en consola, y el
         nodo se dibuja como un rectángulo redondeado. Sólo se ve mirando la pantalla.
Causa:   el `switch` de `NodeShape` termina en `default:` → caja redondeada. Es lo correcto para
         un `tipo_elemento` desconocido que viene de un archivo viejo, pero convierte el olvido
         de un `case` en un silencio: el registro declara la silueta, el lienzo no la dibuja, y
         ninguna señal del gate se entera. Es la misma clase de hueco que el icono que caía a
         `FilePlus` sin avisar.
Regla:   agregar un `ShapeKind` es agregar su `case` en el mismo cambio. La única silueta sin
         `case` es la que el `default` cubre a propósito (`rounded`), y está declarada como tal.
Mecanismo: `src/components/graph/designer/__tests__/shape-coverage.test.ts` lee el `ShapeKind`
         del registro y exige un `case` por silueta; también avisa si queda un `case` de una
         silueta que el registro ya no declara. Verificada en rojo agregando una silueta sin su
         `case`.


### GOTCHA: el callback se queda con el estado que había al montar

Issue: #308

Síntoma: el selector del panel decía «Constructor» y el chat contestaba «Soy el agente Analista».
         El estado se veía bien en pantalla; el que estaba viejo era el callback. No falla ningún
         comando: se descubre usando la app, y sólo si mirás qué agente contestó.
Causa:   `sendMessage` es un `useCallback` y su lista de dependencias no incluía `agentId` ni
         `correrConstructor`. El closure quedó con el valor del primer render. La regla DEPSHOOK
         ya existía para esta clase de error, pero vigilaba UN identificador (`notationId`) y sólo
         bajo `src/components/`; además su regex de dependencias exigía que el callback cerrara
         con `)`, así que ningún hook con cuerpo de bloque —la mayoría— entraba siquiera al
         chequeo. Una regla que sólo mira el caso que ya pasó no frena el siguiente.
Regla:   un `useMemo`/`useCallback` declara en sus dependencias TODO estado del componente que
         lee. Si de verdad querés el valor viejo, va por `ref`, no por omisión.
Mecanismo: regla DEPSHOOK de `scripts/repo-lint.mjs`, ahora por estado declarado (`useState`) en
         el archivo y extendida a `src/components/`, `src/context/` y `src/hooks/`. La prueban
         tres casos del self-test: el hook de una línea, el callback con cuerpo de bloque que
         omite `agentId` —el de este incidente— y un contracaso que exige NO acusar por una
         mención en un comentario ni por una clave de objeto homónima.

### GOTCHA: traer `main` a la rama pone el gate en rojo sin tocar código

Issue: sin issue — se vio al actualizar los PR #320 y #355

Síntoma: después de `git merge origin/main` el gate falla en dos señales —«self-test del arnés» y
         «índice del repo»— con `graph-check: sello=… HEAD=… con N archivo(s) indexables
         cambiados: corré npm run graph:update`. El remedio que sugiere el mensaje **no alcanza**:
         `graphify update` reindexa pero no escribe el sello.
Causa:   git no dispara `post-commit` en el commit de merge (para eso existe `post-merge`), así
         que el sello `graphify-out/.indexed-head` se quedaba en el commit anterior. El índice
         estaba bien; lo que faltaba era decirlo.
Regla:   todo camino que mueve HEAD deja el sello escrito. Si aparece otro (rebase, cherry-pick a
         mano), lleva su hook en el mismo cambio.
Mecanismo: `.githooks/post-merge` + dos casos en `scripts/harness-selftest.mjs` que hacen un
         merge de verdad en un repo temporal con un `graphify` de mentira en el PATH y exigen
         `sello == HEAD`. Los casos verifican además que el merge OCURRIÓ: sin eso, un merge
         abortado dejaba HEAD quieto y el sello viejo coincidía —verde sin hook.

### GOTCHA: un mock cómodo tapó que el updater nunca arrancó en Windows

Issue: #372

Síntoma: en la app EMPAQUETADA de Windows, Ajustes detecta la versión nueva («disponible 0.11.0»)
         y al pulsar el botón muestra `Cannot set properties of undefined (setting 'autoDownload')`
         con un «Reintentar» que siempre falla. En macOS y en desarrollo todo se veía bien, y la
         suite estaba verde.
Causa:   `main/services/updater.ts` desestructuraba `const { autoUpdater } = await import("electron-updater")`.
         El paquete es CJS y publica ese export con `Object.defineProperty(exports, "autoUpdater", { get })`;
         cjs-module-lexer —que arma el namespace cuando un CJS se carga por `import()`, y el main
         compilado con `module: nodenext` conserva el `import()` dinámico tal cual— sólo reconoce
         `exports.x = …`. El getter no se ve: el nombrado llega `undefined` y el módulo queda bajo
         `default`. Nadie lo vio porque el camino sólo corre empaquetado Y en Windows/Linux
         (`app.isPackaged` corta en desarrollo, y macOS no auto-instala: baja el `.dmg` con `fetch`).
         Y el test no podía verlo: `vi.mock("electron-updater", () => ({ autoUpdater }))` inventaba
         un export nombrado que en producción NUNCA existe.
Regla:   un mock reproduce la forma que el módulo tiene en producción, no la cómoda. Si la
         dependencia es CJS y se carga por `import()`, el namespace se simula con el export
         nombrado en `undefined` y el contenido bajo `default`. Y ningún import de dependencia se
         desestructura en el proceso main: la elección se resuelve en `src/lib/`, donde hay pruebas.
Mecanismo: `resolverAutoUpdater` en `src/lib/update-check.ts` (puro, 4 casos en su test: nombrado,
         sólo `default`, los dos, y ninguno —que lanza NOMBRANDO al paquete en vez de morir al
         asignar—) + el mock de `main/services/__tests__/updater.test.ts`, ahora con la forma real:
         volver a desestructurar el import pone esos tests en rojo.

### GOTCHA: una aserción de tiempo de pared se rompe bajo la cobertura

Issue: #376

Síntoma: `npm test` verde y `npm run gate` rojo por el MISMO test: «expected 318 to be less than
         200», en la prueba que verifica que un diagrama de 50 elementos se dispone en menos de
         200 ms (SC-003 de la feature 017).
Causa:   el gate corre `vitest run --coverage`, y la instrumentación V8 multiplica por unas siete
         veces el tiempo de un cálculo que es puro CPU. No hay variable de entorno que lo delate
         desde el test (`NODE_V8_COVERAGE` llega vacía), así que el test no puede saber en qué
         régimen corre. La aserción medía la máquina del día, no el producto.
         **Reincidió** (2026-10-22, gate de #621): la «red» de ×3 que dejó este gotcha falló con
         «expected 860 to be less than 600». Cronometraba todo `relayout`, incluida la estrategia
         y la medición final, que no tienen presupuesto. Y dos pruebas del corte eran ciegas:
         FR-012 usaba un reloj constante (lo transcurrido es 0, nunca se agota) y un mutante sin
         corte en `ordenarCapas` pasaba toda la suite.
Regla:   un test no lee el reloj de pared, ni siquiera como red. Se prueba el MECANISMO con un
         reloj inyectado que AVANZA: agotado, ninguna fase corre una pasada y el resultado se
         declara parcial. Un reloj constante no agota nada.
Mecanismo: regla RELOJ de `scripts/repo-lint.mjs` (`Date.now()`/`performance.now()` en un test
         falla; caso en `harness-selftest`) + `TS-006` y `TS-007` en
         `src/lib/layout/__tests__/legible.test.ts` y «FR-012 · agotado, no corre ni una pasada»
         en `order.test.ts`, con reloj que avanza. Los tres matan al mutante sin corte de cada
         fase (ruteo y ordenamiento).

### GOTCHA: un parche de electron-serve borró el scheme de los modelos

Issue: #529

Síntoma: la IA local deja de cargar el modelo con «URL scheme "litert-model" is not supported»;
         el gate en verde, porque ningún test carga un modelo.
Causa:   electron-serve 3.0.1 (un parche, entró en el grupo de menores de Dependabot) pasó a
         registrar su scheme en un `queueMicrotask`. Corre después del body de `main.ts`, así que su
         llamada —sólo `app`— quedaba última y Electron respeta la última: `litert-model` desaparecía.
Regla:   `registerPrivilegedSchemes()` registra también en un microtask, encolado después del de
         electron-serve: la nuestra es la última llamada, registre la librería síncrona o diferida.
Mecanismo: `main/__tests__/schemes.test.ts` modela el arranque (registro ajeno encolado antes + el
         nuestro en el mismo tick) y exige que la última llamada declare `litert-model`; con el código
         viejo falla.

### GOTCHA: las capturas salen de la pantalla de carga si el dev server está ocupado

Issue: #592

Síntoma: `npm run screenshots` termina «✔» en las seis capturas, pero `02-canvas.png` muestra
         «Iniciando…» y `03-settings.png` dice «sólo en la app de escritorio»; nadie lo nota
         hasta mirar el PNG.
Causa:   con `BASE=` apuntando a un `next dev` compartido con `electron-dev` (compilando otra
         ruta), la página tardaba más que la espera fija del script y la captura entraba antes
         de que la pantalla terminara de cargar. No era WebGPU ni el stub del host.
Regla:   cada captura declara el texto que TIENE que estar en pantalla (`listo`); el script
         espera hasta 60 s a que aparezca y, si no, falla nombrando la captura y lo que había.
         Para regenerar, dejar que el script levante su propio servidor (sin `BASE`).
Mecanismo: `esperarListo()` en `scripts/screenshots.ts`: una captura de la pantalla de carga
         ya no puede llegar a `docs/screenshots/`.
### GOTCHA — El gate de Windows necesita el ejecutable real de npm y Git Bash

Síntoma: `spawnSync` terminaba con `EINVAL`/status nulo para npm y el self-test de hooks elegía el lanzador de WSL.
Causa: resolver `npm.cmd` no lo hace ejecutable sin shell; el primer `bash.exe` del PATH de Windows puede ser WSL.
Regla: ejecutar el CLI JavaScript de npm con Node y resolver Git Bash cuando se prueba un hook local.
Mecanismo: `scripts/__tests__/command-execution.test.ts` ejecuta npm, verifica argumentos literales y ejecuta bash; `.gitattributes` conserva LF para scripts y archivos con hashes.

### GOTCHA — El gate fallaba dentro de un git worktree

Síntoma: `npm run gate` en un `git worktree` moría en el self-test con `EEXIST: mkdir '<worktree>/.git'` y no escribía `.git/harness-gate.json`, con lint, typecheck, tests y build en verde (#818).
Causa: en un worktree `.git` es un ARCHIVO (`gitdir: …`); los marcadores del arnés se armaban con `path.join(raíz, ".git/…")`.
Regla: toda ruta de marcador bajo `.git/` se resuelve con `rutaDeMarcador` (`.claude/hooks/harness.mjs`), que sigue el `gitdir:` del archivo.
Mecanismo: `scripts/__tests__/marcador-worktree.test.ts` cubre clon, worktree con `gitdir` absoluto y relativo, y escribir el marcador; gate, self-test y los hooks `gate-stop`, `session-start`, `ask-first` y `action-guard` usan la misma función.
