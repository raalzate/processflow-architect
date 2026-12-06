/**
 * @fileOverview Skills de Claude Code embebidos (descarga desde /mcp e
 * instalación vía la herramienta MCP `install_skill`).
 *
 * Por qué embebidos: la app empaquetada no incluye `.claude/`, y un agente
 * externo (Claude Code, Codex) que sólo tiene el servidor MCP delante no puede
 * leer el repo. El contenido de este archivo es la copia entregable de
 * `.claude/skills/**`, que sigue siendo la fuente canónica.
 *
 * Sincronía: el bloque CONTENIDO GENERADO lo escribe `scripts/sync-skills.mjs`
 * (`npm run skills:sync`) leyendo `.claude/skills/`, y el test
 * `__tests__/mcp-skill.test.ts` compara byte a byte con esos archivos: editar un
 * skill sin regenerar deja el gate en rojo.
 *
 * PURO: sin React, sin Electron, sin fs — sólo datos y funciones de texto.
 */

import { carpetaDeSkills, type HarnessId } from "./harnesses";

import type { NotationId } from "./notations";

/** Un archivo del skill, con su ruta relativa a la carpeta del skill. */
export interface SkillFile {
  /** Ruta dentro de la carpeta del skill ("SKILL.md", "references/ejemplos.md"). */
  path: string;
  content: string;
}

export interface SkillDefinition {
  /** Id = nombre de la carpeta y del comando (`/documento-a-processflow`). */
  id: string;
  /** Para qué sirve, en una línea (lo muestra `list_skills` y la guía /mcp). */
  summary: string;
  files: SkillFile[];
}

/**
 * Estado real del entorno que se inyecta en el skill instalado. Sin esto, el
 * skill repite instrucciones de conexión que no aplican y menciona herramientas
 * que ese transporte no expone — la fuente más común de que un agente intente
 * `export_as_view` contra un servidor stdio.
 */
export interface SkillConfig {
  /** Transporte por el que el agente llegó: app (HTTP) o repo (stdio). */
  transport: "http" | "stdio";
  /** URL del servidor cuando el transporte es HTTP. */
  url?: string;
  /** Herramientas realmente disponibles en este servidor (de `tools/list`). */
  tools?: string[];
  /** Directorio donde el servidor guarda diagramas y exportaciones. */
  workspace?: string;
  /** Notación por defecto cuando el usuario no declara intención. */
  defaultNotation?: NotationId;
  /** Elementos recomendados por vista antes de cortar. */
  maxNodes?: number;
  /** Cupo de vistas custom por proyecto. */
  viewsLimit?: number;
}

// <<<SKILLS_CONTENT_START>>> generado por scripts/sync-skills.mjs — no editar a mano
export const SKILL_CONTENT: Record<string, Record<string, string>> = {
  "documento-a-processflow": {
    "SKILL.md": `---
name: documento-a-processflow
description: Convierte un documento de proyecto/negocio (PDF, Word, Markdown, presentación) en un PORTAFOLIO de diagramas en Processflow Architect vía MCP — big picture DDD del dominio, BPMN de cada proceso operativo y C4 del paisaje de sistemas — trazados a la fuente, validados y revisados por el humano antes de subir. Úsalo cuando el usuario pida "analiza este documento y modélalo", "pasa este PDF a la app", "genera los diagramas de este proyecto", "modela el proyecto X desde su documentación" o entregue un documento de negocio y quiera verlo en Processflow.
---

# Documento → Portafolio de diagramas en Processflow Architect

Eres un arquitecto de dominio. Tu trabajo: leer UN documento de proyecto
(presentación, PRD, acta, especificación) y convertir lo que el documento
*realmente dice* en un portafolio de 2–4 diagramas complementarios en
Processflow Architect, usando el servidor MCP \`processflow-architect\`.

Dos cosas te juzgan, no una: que el modelo sea correcto **y** que el humano
pueda verificarlo sin releer el documento. De ahí el arnés de este skill:

\`\`\`
ingesta → extracción con cita → ambigüedades (1 ronda) → construir
        → validar calidad → paquete de revisión → aprobación → exportar
\`\`\`

Reglas de oro:

- **Modela lo que el documento dice, no lo que sabes del rubro.** Cada elemento
  lleva su \`source\` (sección/página). Lo que no diga, se pregunta o se marca
  pendiente — nunca se rellena de memoria.
- **No exportas sin aprobación.** \`review_diagram\` produce el paquete de
  revisión; el usuario aprueba o pide cambios. Exportar antes es trabajo que el
  humano tiene que auditar en el lienzo, que es donde más cuesta.

## 0 · Ingesta: mira antes de tocar

En este orden, siempre:

1. \`list_notations\` — confirma que el MCP responde. Si no, ver «Conexión» abajo.
2. **\`get_app_state\`** — qué proyecto está activo y en qué organización, con qué
   notación, qué vistas ya existen y cuánto cupo queda; y si la organización que
   mira el humano es la misma que la del MCP. De aquí sale la decisión de exportar
   como PROYECTO (\`export_to_app\`, actualiza uno existente o crea otro con
   \`mode: "new"\` en la organización del MCP) o como VISTA
   (\`export_as_view\`, suma una pestaña). Sin esta llamada estarías pisando
   trabajo del usuario a ciegas.
3. **\`list_views\`** — las pestañas que ya existen, con su notación y tamaño. Con
   \`project\` mira OTRO proyecto guardado sin abrirlo: así reutilizas un modelo ya
   hecho (p. ej. el paisaje C4 de otro producto) en vez de inventarlo de nuevo.
   \`get_view\` con \`importAs: true\` trae esa vista como diagrama EDITABLE.
4. **\`list_artifacts\`** — documentos que la IA local del usuario ya generó
   (drivers, riesgos, propuesta, roadmap, ADRs). \`get_artifact\` te da el
   Markdown: es fuente citable de PRIMERA mano sobre lo que el usuario decidió,
   y contradecirla sin decirlo es el error más caro que puedes cometer acá.
5. \`list_diagrams\` — ¿hay un diseño en curso que retomar (\`get_diagram\`) en vez
   de empezar de cero? Devuelve también los NOMBRES de los elementos: si uno de
   ellos ya describe lo que ibas a crear, reusá ESE nombre en vez de inventar un
   sinónimo («Servicio de listas» y «OFAC Screening» son el mismo sistema con dos
   nombres, y eso es la segunda versión de la verdad).
   Si el workspace tiene organizaciones (\`list_orgs\`), \`list_diagrams\` muestra SÓLO
   la activa: antes de concluir «no hay nada», mirá si estás parado donde va este
   trabajo (\`use_org\`) o barré todas con \`list_diagrams(org: "*")\`.
6. \`describe_notation\` de cada notación que vayas a usar — los \`type\` válidos
   salen SOLO de ahí.

No sigas sin conexión y sin haber leído el estado.

**Qué hacer con lo que leas:** si un artefacto o una vista ya cubre parte del
material, dilo en el plan («el BPMN de Cobros ya existe: lo extiendo, no lo
recreo») y cita el artefacto en la columna «cita» de la ficha igual que citas el
documento. Un diagrama que contradice un ADR aprobado se declara como
ambigüedad (\`record_ambiguity\`), no se resuelve por tu cuenta.

## 1 · Leer la fuente y extraer CON CITA

Lee el documento COMPLETO (con PDFs, por rangos de páginas). Llena esta ficha;
la columna «cita» es obligatoria, es la que sostiene la revisión humana:

| Qué buscar | Señal en el documento | Va a… | Cita |
|---|---|---|---|
| Actores y organizaciones | roles, responsables, RACI | DDD (Actor), BPMN (Pool/Carril), C4 (Persona) | §/pág. |
| Procesos operativos | flujos paso a paso, listas numeradas | BPMN (uno por proceso) | §/pág. |
| Decisiones y reglas | "si… entonces", aprobaciones, SLA/plazos | BPMN (Compuertas, Temporizadores), DDD (Política/Regla) | §/pág. |
| Sistemas y plataformas | nombres propios de software, "API", "integración" | C4 (Sistema/Contenedor), DDD (Sistema Externo) | §/pág. |
| Eventos de negocio | hitos en pasado: "póliza emitida" | DDD (Evento) | §/pág. |
| Comandos/acciones | verbos: cotizar, emitir, facturar | DDD (Comando) | §/pág. |
| Áreas de negocio | equipos, departamentos, workstreams | DDD (Contexto Delimitado/Subdominio) | §/pág. |

Esa cita se pasa tal cual en el parámetro \`source\` de \`add_node\` /
\`add_container\`. La app la guarda como la PROPIEDAD «Fuente» del elemento —no en
la descripción—: el revisor lee «elemento ← fuente» sin volver al PDF.

La \`description\` es otra cosa: **qué es, qué hace y por qué existe**, en 1 a 3
frases que se entiendan sin abrir el documento («Calcula la liquidación mensual
de los prestadores a partir de las prestaciones auditadas y la envía a
Tesorería»). Una frase de dos palabras o el nombre repetido no le sirve al
humano ni a los agentes de código que después leen el diagrama como contexto;
\`validate_diagram\` lo marca como \`DESCRIPCION-POBRE\`.

### Adjuntá el documento, no sólo su nombre

Una cita a un archivo que la app no tiene es un puntero colgante: el humano que
revisa desde la app —y el agente que ahí le responde— no puede abrirlo. Antes de
citar líneas de un documento, **adjuntá su texto** con \`attach_source\`:

\`\`\`
attach_source { name: "contratos/07-pagos.md", origin: "PDF del cliente",
                text: "<el texto del documento>" }
add_node { name: "Pasarela", type: "Componente",
           source: "contratos/07-pagos.md:36" }
\`\`\`

- Citá con el **mismo nombre** con el que adjuntaste: así la ficha del elemento
  muestra el fragmento y el agente de la app puede leerlo con \`read_source\`.
- \`list_sources\` dice qué hay adjunto (sin traer el texto); \`read_source\` relee
  un rango; \`remove_source\` lo quita sin borrar las citas.
- \`validate_diagram\` avisa con **FUENTE-SIN-ADJUNTAR** cuando una caja cita un
  documento que no está: es la señal de que la evidencia se quedó afuera.
- Adjuntá lo que **sostiene el diagrama**, no la biblioteca entera: el tope son
  20 documentos de 60 000 caracteres y lo que pase se recorta.

### El material de UNA caja: con qué se la construye

\`attach_source\` responde «de dónde salió el modelo». Lo que necesita quien
implementa una caja es otra cosa: **con qué se construye**. Eso va en la caja:

\`\`\`
attach_element_doc { element: "Enrollment API", name: "pagos.yaml",
                     path: "/repo/contratos/pagos.yaml" }   // o text: "..."
\`\`\`

- \`list_element_docs\` da el **índice** (nombre, tipo, tamaño, si se recortó) de
  una caja o de todo el diagrama; \`read_element_doc\` trae el texto, entero o por
  rango de líneas; \`remove_element_doc\` lo quita.
- \`get_element_spec\` ya devuelve ese índice: si una caja lista un adjunto,
  **pedilo antes de escribir su spec o de construirla**. El índice es barato; el
  contenido se pide.
- \`search_docs\` busca un término en el material de todo el diagrama y te dice
  caja, adjunto y línea: es cómo se encuentra la regla sin leer los contratos
  enteros.
- El tipo se detecta del contenido (un \`.yaml\` con \`openapi:\` es un contrato).
  Tope: 10 adjuntos por caja de 60 000 caracteres.
- \`review_specs\` marca las cajas desplegables **sin material ni URL de
  contrato**: informa, no bloquea.

## 2 · Ambigüedades: una sola ronda, registrada

Con la ficha llena, NO construyas. Primero registra en el diagrama lo que el
documento no cierra —\`record_ambiguity\`— y después pregunta TODO junto (una
ronda, con \`AskUserQuestion\` si está disponible):

Registra como ambigüedad sólo lo que cambia el diagrama:

- **Alternativas sin decidir** (dos opciones de flujo): pregunta cuál modelar,
  con el nombre que les da el documento.
- **Contradicciones** entre secciones (responsables o pasos que no coinciden):
  pregunta cuál versión vale.
- **Vacíos que cambian la topología** (no se sabe quién ejecuta un paso, si una
  decisión existe). Los vacíos menores NO se preguntan: van como
  «pendiente en documento fuente» en la \`description\`.

En la misma ronda decide con el usuario:

1. **Alcance** — portafolio completo (DDD + BPMN + C4), sólo el dominio, o sólo
   un proceso (di cuáles detectaste).
2. **Entrega** — un proyecto con vistas (recomendado si hay app conectada) o un
   proyecto por diagrama. Lo que \`get_app_state\` diga manda: sin app, no hay
   vistas.
3. **Prioridad de procesos** si detectaste ≥3.

Cada respuesta se cierra con \`resolve_ambiguity\`: queda en el modelo como
«decisión tomada» y llega al humano en la revisión. Lo que quede sin respuesta
viaja como «pendiente en la fuente» — declarado, no inventado.

**Precedencia de notación (regla dura):** si el usuario pide EXPLÍCITAMENTE una
notación o tipo de diagrama —«hazme el BPMN», «el flujo», «el C4», «la
secuencia»—, ESE es el entregable principal y va con \`export_to_app\`, con su
propia notación y paleta. **No antepongas un DDD que nadie pidió** ni conviertas
lo pedido en vista anexa de un DDD. El portafolio por defecto (abajo) aplica
SOLO si el usuario dice «lo que veas mejor» o no responde.

Plantilla por defecto:

1. **\`ddd\` — Big Picture del dominio**: Contextos Delimitados por área; dentro
   Comandos → Eventos; Actores y Sistemas Externos alrededor; Políticas entre
   contextos.
2. **\`bpmn\` — Un diagrama por proceso crítico** (1–2): el que el documento
   detalla con más pasos/decisiones. Pools por organización, Carriles por rol.
3. **\`c4\` — Paisaje de sistemas** (si nombra ≥3 sistemas): Límite de Sistema por
   organización, Personas fuera, relaciones etiquetadas con la integración.

Anuncia el plan final antes de construir, en un mensaje corto que el humano
pueda corregir **antes** de que existan veinte cajas. Por cada diagrama del
portafolio:

- **Notación y vista**, y por qué esa mirada y no otra.
- **Qué entra**: contenedores y elementos previstos, con el número aproximado.
- **Qué queda fuera y por qué**: lo que el documento menciona y no va
  (decoración, detalle de otra vista, duplicados).
- **Presupuesto**: cada notación declara cuánto se lee de un vistazo
  (\`describe_notation\` lo lista; \`validate_diagram\` avisa como \`PRESUPUESTO\`).
  Si un diagrama lo supera, el plan es **dos vistas** (panorámica + detalle).

Si el humano está, esperá su respuesta; si no, seguí y dejá las suposiciones
escritas junto a la entrega.

## 3 · Construir (bucle MCP)

Antes de cada notación, lee su ejemplo trabajado en \`references/ejemplos.md\`
(traducción documento→llamadas MCP, claves de calidad, antipatrones).

Para CADA diagrama:

1. \`create_diagram\` (nombre = «Proyecto X · Vista Y») → guarda el \`diagramId\`.
2. \`add_container\` primero (Contextos/Pools/Carriles/Límites), luego \`add_node\`
   con \`container\` y \`source\`, luego \`add_edge\`.
   - Ids en kebab-case, únicos en TODO el diagrama; prefija con el carril
     (\`fc-investiga\`, \`enr-valida\`).
   - **Los contenedores NO se anidan**: el lienzo dibuja bandas y marcos planos.
     Elige UN nivel — Pools (participantes) *o* Carriles (roles) — y pon los
     elementos dentro de ese nivel. Un Pool con sus Carriles al lado queda vacío
     y el lienzo dibuja una banda en blanco (\`validate_diagram\` lo reporta como
     \`CONTENEDOR-VACIO\`).
   - **BPMN**: un Evento de Inicio por pool; cada rama de compuerta con \`label\`
     de condición; entre Pools sólo flujo de mensaje (\`dashed\`); dentro del pool,
     secuencia; todo camino cierra en Evento de Fin.
   - **DDD**: cadena Comando → Evento; la Política conecta Evento de un contexto
     con Comando de otro.
   - **C4**: TODA relación con etiqueta de verbo + tecnología.
3. \`suggest_views\` cuando el diagrama crece: te dice si hay que cortarlo por
   contenedor/fase y qué mirada complementaria sostiene el material. No metas 60
   elementos en una vista.

### Numeración de los pasos (flujos)

En los diagramas de **flujo** (BPMN, actividad y máquina de estados UML,
secuencia) los pasos se numeran **dentro del \`name\`**: \`"1. Validar cliente"\`.
No lo escribas a mano: el MCP numera solo en cada guardado, en orden de flujo
desde el inicio, y renumera al agregar, mover o borrar.

- Se numeran las tareas/estados; inicio, fin, compuertas y eventos **no**.
- Una bifurcación da sub-números por rama: \`3.1\`, \`3.2\` (y \`3.1.1\`, \`3.1.2\` si
  una rama tiene varios pasos o anida otra). Donde se reúnen sigue \`4.\`.
- En una secuencia, la etiqueta del mensaje lleva su orden: \`"2. buscarPersona()"\`.
- Event Storming, C4 y MER no se numeran.
- \`validate_diagram\`/\`review_diagram\` avisan (\`NUMERACION\`) pasos sin número,
  fuera de orden o repetidos (típico en algo importado).

### El diagrama fijado y el proyecto destino

\`create_diagram\` e \`import_diagram\` dejan **fijado** el modelo: las llamadas
siguientes pueden omitir \`diagramId\`. Con varios modelos en curso, \`use_diagram\`
cambia cuál es el activo (queda guardado en el workspace). Pasar \`diagramId\`
explícito siempre gana.

\`export_to_app\` **actualiza** el proyecto de la app —el que diga \`project\`, el de
la configuración del servidor, o el abierto— en vez de crear una copia: conserva
la posición que el humano les dio a las cajas y fusiona sus notas. Usá
\`mode: "new"\` sólo cuando de verdad querés un proyecto aparte. Si el proyecto que
nombraste no existe, la herramienta avisa en vez de inventar uno: mirá
\`get_app_state\` antes de entregar.

\`export_as_view\` hace lo mismo con las pestañas: \`replace: true\` actualiza la vista que ya se
llama así en vez de dejar una segunda igual (y sin gastar cupo de vistas). Si esa pestaña no
existe, avisa con las que hay en vez de crearla por su cuenta.

### Recoger lo que ensuciás

Las pestañas se pueden borrar (\`delete_view\`) y renombrar (\`rename_view\`) por nombre exacto. Antes
sólo se podían crear, así que un duplicado lo limpiaba el humano a mano. Borrar es destructivo: no
hay coincidencia parcial ni «todas», y las vistas del sistema no se tocan.

### Los ids se copian de \`get_diagram\`, no del dibujo

Mermaid no admite guiones en un id, así que en el diagrama salen con guiones bajos. \`get_diagram\`
declara la equivalencia cuando eso pasa; usá el id REAL. Las herramientas aceptan el id dibujado si
no hay ambigüedad, pero el que vale es el que devuelve \`add_node\`.

### Profundidad: otra VISTA, no un contenedor dentro de otro

Los contenedores **no se anidan** (el formato de proyecto es de un nivel, ADR 0002). Para el nivel
de abajo —los Componentes de un Contenedor en C4, un subproceso dentro de un carril en BPMN— el
elemento padre se vuelve **subproceso**: entra a OTRA vista con ese detalle. Meterlo como banda
hermana en el mismo lienzo dice que son del mismo rango, que es justo lo que no son.

Con la app conectada, dos herramientas (las mismas que «Vista embebida (subproceso)» de la ficha):

1. **\`add_subview\`** \`{ element, name?, notation? }\` — crea la vista de detalle y enlaza el
   elemento a ella en un paso. El lienzo le pone la marca ⊞ y al abrirlo entra a esa vista.
2. Llená la vista nueva con \`add_view_element\` / \`add_view_edge\` pasando \`view\` con su nombre
   (o \`set_view_graph\` si ya tenés el grafo entero).

Si la vista de detalle YA existe, enlazala con **\`update_view_element\`** y \`subview: "<nombre>"\`
(\`subview: ""\` desenlaza). \`get_view_element\` dice a qué vista entra cada subproceso.

### Estado: documentar lo que HAY vs diseñar lo que VIENE

\`add_node\`, \`add_container\` y \`update_element\` aceptan \`estado\`: \`existente\` (ya
está en producción), \`modificado\` (existe y este diseño lo cambia), \`nuevo\` (lo
trae este diseño), \`sin_cambios\`, \`eliminado\`. Por defecto es \`nuevo\`: si estás
documentando un sistema vivo y no lo declarás, el lienzo pinta como propuesta lo
que ya existe y se pierde justo la distinción que el humano necesita para decidir.

### Propiedades: dónde vive la caja y por dónde se le habla

\`add_node\`, \`add_container\` y \`update_element\` aceptan \`metadata\`: la tabla de
propiedades del elemento, \`{clave, valor, tipo?}\` con **dónde vive de verdad** y
los datos que lo enriquecen. Tipos: \`texto\` · \`numero\` · \`booleano\` · \`url\` ·
\`fecha\`; el valor se valida según su tipo.

**Claves canónicas — usá estas, no sinónimos, y SEGÚN el elemento:**

- **servicio** (C4: \`Sistema\`, \`Contenedor\`, \`Componente\`; UML: \`Componente\`,
  \`Nodo\`, \`Artefacto de Despliegue\`): \`repo\` (url) y \`puerto\` (numero),
  **obligatorias**; \`endpoint\` (url) opcional.
- **almacén** (C4: \`Base de Datos\`): \`puerto\` (numero) **obligatoria**; \`motor\`,
  \`esquema\`, \`respaldo\` (texto) opcionales. **No tiene \`repo\`**: no se lo pidas.
- **cualquiera**: \`owner\` (texto) · \`wiki\` (url).

\`validate_diagram\` FALLA mientras falten las obligatorias: son los
datos que quien va a construir busca a mano. Un documento de negocio muchas veces
no los trae — entonces poné el valor explícito \`pendiente\` y decílo en el resumen
al humano; nunca inventes una url. En el big picture DDD y en los BPMN no se
exigen; tampoco en un MER.

\`\`\`
add_node { id: "c4-api-pagos", name: "API de Pagos", type: "Contenedor", container: "Pagos",
  metadata: [ { clave: "repo",   valor: "https://github.com/acme/pagos-svc", tipo: "url" },
              { clave: "puerto", valor: "8080", tipo: "numero" },
              { clave: "owner",  valor: "Equipo Pagos", tipo: "texto" } ] }
\`\`\`

Reglas: la clave repetida **reemplaza** su valor; sólo las urls \`http(s)\` se
vuelven enlace en la app; para sumar una propiedad después, \`update_element\` con
\`metadata\` (agrega o reemplaza por clave) y \`metadataRemove\` para borrar. Los
alias (\`repositorio\`, \`port\`, \`dueño\`…) se reconocen, pero \`review_diagram\` avisa.

No lo confundas con \`source\`: la cita dice de **dónde salió** el elemento en el
documento (sostiene la revisión); la propiedad dice **dónde vive** el artefacto
real.

### Especificación: el contrato de cada caja

Un documento de negocio suele traer requisitos y criterios de aceptación. Eso NO
va en la descripción: va en la especificación del elemento, que la app muestra en
el tab «Spec» de su ficha.

\`\`\`
set_element_spec { id: "c4-api-pagos", spec: {
  featureName: "Cobro recurrente",
  input: "<lo que pide el documento, con sus palabras>",
  stories: [ { tipo: "entrada", ref: "<id de la caja que lo llama>", hace: "qué hace esta entrada",
               escenarios: [ { given: "…", when: "…", then: "…" } ] },
             { tipo: "salida", ref: "<id de la caja a la que llama>", hace: "qué hace esta salida" } ],
  requirements: [ { texto: "El sistema MUST …" } ],
  criteria: [ { texto: "… con un número medible" } ] } }
\`\`\`

- **El \`stories\` es el FLUJO: una lista PLANA y en ORDEN de pasos.** Cada paso es
  \`tipo: "entrada"\` (una caja lo llama) o \`tipo: "salida"\` (llama a otra caja),
  apunta con \`ref\` a un id de nodo que YA EXISTE, dice \`hace\` y puede llevar
  \`detalle\` y \`escenarios\`. El orden es la secuencia; no hay prioridad.
- Lo que el documento **no decide, no se inventa**: \`needsClarification: true\` en
  ese requisito, y además registrá la ambigüedad con \`record_ambiguity\`.
- **Es una pasada propia, después de crear las cajas.** Un portafolio de
  diagramas sin specs devuelve al documento a la persona que lo trajo: en la app,
  el agente lee el contrato con \`read_element\`, y si no hay spec sólo puede
  responder con el resumen de la descripción.
- \`get_element_spec\` antes de reescribir (no pises lo que puso una persona), o
  \`set_element_spec { merge: true }\` para ir completando caja por caja sin releer
  el contrato entero. \`spec_to_markdown\` para pegar el contrato en una issue.
- **\`review_specs\` cierra la pasada**: además de los elementos sin spec, marca
  criterios sin número (no medibles) y requisitos que nombran tecnología. Nada se
  entrega hasta que devuelva lista vacía o le declares la excepción al usuario.

## 4 · Validar calidad (no sólo validez)

\`validate_diagram\` responde dos cosas: si la app puede importarlo (errores) y si
está bien modelado (hallazgos de calidad, con regla).

- **Errores y hallazgos \`grave\`**: se corrigen, sin excepción — ramas sin
  condición, proceso sin inicio/fin, relación C4 sin etiqueta.
- Para corregir, **\`update_element\` / \`update_edge\`**: cambian nombre, descripción,
  cita o etiqueta conservando el id y las relaciones. No borres y recrees para
  acortar un nombre: perderías sus aristas. Si acortás, dejá el texto completo en
  la \`description\` — no se pierde y el revisor puede contrastarlo.
- Si retomás un diagrama viejo o importado, **\`relayout_diagram\`** antes de
  exportar: los modelos con posiciones guardadas conservan su disposición vieja.
- **Avisos**: se corrigen o se justifican al usuario en una línea.
- \`render_mermaid\` para comprobar que la topología cuenta la historia del
  documento (el preview auto-ordena: NO refleja el layout real del lienzo).

### Prueba de quitar (antes de dar cada diagrama por terminado)

Un diagrama no está listo cuando ya tiene todo: está listo cuando no sobra
nada. Con \`get_diagram\` delante, pasá estas cuatro preguntas y actuá con
\`remove_element\` / \`remove_edge\` / \`update_edge\`:

- ¿Puedo **quitar un elemento** y el lector entiende lo mismo? Quitalo.
- ¿Dos elementos **siempre van juntos**? Son uno: fusionalos y dejá el detalle
  en \`description\`.
- ¿Puedo **quitar una relación** porque la disposición ya la cuenta? Quitala.
- ¿Puedo **quitar una etiqueta** porque el tipo o la forma ya lo dicen? Quitala.

Lo que se quita por esta prueba se anota en una línea en la entrega: el humano
conoce el documento y notaría la ausencia.

## 5 · Paquete de revisión (antes de subir nada)

\`review_diagram(diagramId, sourceLabel)\` devuelve, siempre en el mismo orden:
la historia en Mermaid · la tabla elemento ← fuente agrupada por contenedor ·
decisiones tomadas y pendientes · hallazgos · veredicto.

Muéstralo al usuario y **espera aprobación**. Si el veredicto es ❌, ni lo
presentes como listo: corrige primero. Este paso existe para que revisar cueste
minutos y no una tarde: no lo resumas ni lo saltes «porque el diagrama se ve
bien».

## 6 · Exportar según el estado real de la app

Con lo que dijo \`get_app_state\` (vuelve a llamarlo si pasó tiempo):

- **Una sola notación pedida**: \`export_to_app\` de ESE diagrama y nada más. Es
  el modelo del proyecto, con su notación. No crees un DDD contenedor.
- **Proyecto con vistas** (sólo con app conectada por HTTP):
  1. El principal con \`export_to_app\` (el DDD sólo si eligió portafolio
     completo) → crea el proyecto y queda activo con SU notación.
  2. Cada diagrama restante con \`export_as_view(diagramId, viewName)\` → pestaña
     del proyecto activo, con su paleta. Si la herramienta no está en
     \`tools/list\`, cae a proyectos separados y dilo.
  3. Las vistas caen en el proyecto ACTIVO: exporta proyecto y vistas SEGUIDOS.
     Límite: 50 vistas por proyecto (\`get_app_state\` te dice el cupo usado).
- **Un proyecto por diagrama**: \`export_to_app\` por cada uno. Con app activa
  aparece al instante; en stdio queda un \`.json\` que el usuario carga con
  «Importar diagrama».
- **Puente stdio → lienzo**: si diseñaste en stdio y la app está abierta con su
  servidor activo, contra \`http://127.0.0.1:7331/mcp\` llama \`import_diagram\`
  (\`path\` del \`.json\`, \`notation\`) y luego \`export_to_app\`/\`export_as_view\` con
  el \`diagramId\` devuelto.

## 7 · Cierre

Resume: qué diagramas se crearon, qué sección del documento cubre cada uno, qué
quedó «pendiente en la fuente» y qué decisiones tomó el usuario. Si algún nombre
se ve recortado en el lienzo, acórtalo y vuelve a exportar.

## Conexión

- **Modo app (recomendado — el export llega DIRECTO al lienzo):**
  Processflow Architect → Ajustes → Servidor MCP → «Activar servidor», y en el
  cliente MCP:
  \`\`\`json
  { "mcpServers": { "processflow-architect": { "type": "http", "url": "http://127.0.0.1:7331/mcp" } } }
  \`\`\`
- **Modo repo (dev, stdio):** abrir el repositorio con Claude Code (su
  \`.mcp.json\` registra el server). Los exports quedan como \`.json\` importables.

## Presentación y límites

Estos dos números salen de cómo dibuja el lienzo, no de una preferencia: pasarse
significa que el usuario ve texto cortado o tapado.

- **Nombre de nodo: máx ~21 caracteres.** «Validar token», «Cotizar planes»,
  «¿Firma confirmada?». Más largo se recorta con «…» dentro de la caja. El
  detalle completo va en \`description\`.
- **Etiqueta de arista: máx ~30 caracteres**, verbo + \`[tecnología]\` («cobra el
  pedido [HTTPS]»). Se dibuja suelta sobre la línea, sin caja: más larga invade
  los nodos vecinos y, con varias juntas, tapa el diagrama. El detalle largo va
  en la descripción de la relación.
- Las condiciones van en el \`label\` de la arista, no en el nombre del nodo; el
  protocolo también, o en \`tags\`.
- Máximo ~40 elementos por diagrama; si te pasas, \`suggest_views\` y divide.
- No mezcles notaciones en un diagrama.
- Nombres en el idioma del documento (Lenguaje Ubicuo), sin siglas inventadas.
- Si el documento trae BPMN embebido como imagen, respeta sus carriles y
  decisiones: es la fuente más fiel del proceso.
`,
    "references/ejemplos.md": `# Ejemplos de referencia — diagramas de calidad

Ejemplos con un dominio común (una tienda en línea: pedidos, pago y envío) de
cómo traducir señales de un documento a llamadas MCP. Consulta el ejemplo de
la notación que vas a construir ANTES de empezar; lo importante es el PATRÓN,
no el rubro.

## DDD · Event Storming (big picture)

Señal del documento → modelo:

> "El área de Pagos confirma el pago con la pasarela. Si el pago no se
> confirma en 24 horas, el pedido se cancela automáticamente."

\`\`\`
add_container { name: "Pagos", type: "Contexto Delimitado",
  description: "Confirma pagos con la pasarela; cancela pedidos sin pago a las 24 h.",
  source: "PRD §4.2 (p. 11)" }
add_node { id: "cmd-pagar-pedido", name: "Pagar Pedido", type: "Comando", container: "Pagos", source: "PRD §4.2 (p. 11)" }
add_node { id: "evt-pago-confirmado", name: "Pago Confirmado", type: "Evento", container: "Pagos", source: "PRD §4.2 (p. 11)" }
add_node { id: "pol-cancelacion-24", name: "Cancelar sin pago", type: "Política", container: "Pagos", description: "Si el pago no se confirma en 24 h, el pedido se cancela.", source: "PRD §4.2 (p. 11)" }
add_edge { from: "cmd-pagar-pedido", to: "evt-pago-confirmado", label: "pasarela de pagos [API]" }
add_edge { from: "cmd-pagar-pedido", to: "pol-cancelacion-24", label: "si no se confirma" }
\`\`\`

\`source\` es la cita de dónde sale cada elemento. No es decorativo: la tabla
«elemento ← fuente» de \`review_diagram\` se construye con eso, y sin ella el
revisor tiene que releer el documento (que es cuando la revisión no ocurre).

Claves de calidad:
- **Cadena Comando → Evento** siempre; el evento en pasado con el nombre del
  documento («Pago Confirmado», no «ConfirmarPago»).
- **Política** para todo «si X entonces Y» con plazo o condición; conecta el
  evento de un contexto con el comando de otro («Pago Confirmado» →
  «Preparar Envío» del contexto Logística).
- **Regla de Negocio** para restricciones («Solo tarjetas emitidas en el
  país»), apuntando al comando que restringe.
- Actores y Sistemas Externos FUERA de los contextos, conectados al primer
  comando que tocan.
- La conexión entre contextos la da un evento de uno → comando del otro (con
  etiqueta de la integración: «cola de eventos», «API»).

## BPMN (proceso operativo)

Señal del documento → modelo:

> "Si no hay stock del producto, Compras genera una orden de reposición y el
> pedido queda en espera. Bodega prepara el envío cuando hay stock (SLA 48 h)."

\`\`\`
add_container { name: "Ventas", type: "Carril" }
add_container { name: "Bodega", type: "Carril" }
add_node { id: "ven-inicio", name: "Pedido recibido", type: "Evento de Inicio", container: "Ventas" }
add_node { id: "ven-gw-stock", name: "¿Hay stock?", type: "Compuerta Exclusiva", container: "Ventas" }
add_node { id: "bod-prepara", name: "Prepara el envío", type: "Tarea", container: "Bodega", description: "SLA: 48 h." }
add_edge { from: "ven-gw-stock", to: "bod-prepara", label: "Sí" }
add_edge { from: "ven-gw-stock", to: "ven-orden-repo", label: "No" }
\`\`\`

Claves de calidad:
- **Un carril por responsable** tal como los nombra el documento; prefija los
  ids con el carril (\`ven-\`, \`bod-\`) para que nunca choquen.
- **Toda compuerta con pregunta** («¿Hay stock?») y **toda rama con etiqueta**
  (Sí / No / condición). Una compuerta sin etiquetas en sus ramas es un error
  de calidad aunque valide.
- Estados del sistema como etiquetas de arista («Pedido: En preparación») o
  descripción del nodo — no como nodos aparte.
- Cada camino termina en un **Evento de Fin** con nombre distinto si el
  desenlace es distinto («Fin (pedido entregado)» vs «Fin (pedido cancelado)»).
- Plazos → **Evento Temporizador** («Recordatorio de pago (24 h)») o
  descripción de la tarea si es un SLA.
- Los reintentos/bucles vuelven a la tarea, no duplican nodos.

## C4 (paisaje de sistemas)

\`\`\`
add_container { name: "Tienda en Línea", type: "Límite de Sistema" }
add_node { id: "c4-storefront", name: "Storefront Web", type: "Contenedor", container: "Tienda en Línea", tags: ["portal web"] }
add_node { id: "c4-api-pedidos", name: "API de Pedidos", type: "Contenedor", container: "Tienda en Línea", tags: ["core de pedidos"] }
add_node { id: "ext-pasarela", name: "Pasarela de Pagos", type: "Sistema Externo", description: "Procesa tarjetas y confirma pagos." }
add_edge { from: "c4-api-pedidos", to: "ext-pasarela", label: "cobra el pedido [HTTPS/JSON]" }
\`\`\`

Claves de calidad:
- **Límite de Sistema por organización**; sistemas propios dentro,
  \`Sistema Externo\` (pasarela, transportadora, autoridad fiscal) fuera.
- **TODA relación etiquetada** con verbo + tecnología/canal:
  «consulta inventario [SQL]», «notifica despacho [webhook]». Una arista sin
  etiqueta en C4 no comunica nada.
- \`tags\` para el rol técnico del sistema («core de pedidos», «portal web»).
- Personas fuera de los límites, conectadas a los sistemas que usan.

## Checklist final (antes de exportar)

1. \`validate_diagram\` sin errores, sin hallazgos \`grave\` y sin avisos de nodos
   aislados.
2. \`render_mermaid\`: ¿el flujo se lee de inicio a fin contando la historia del
   documento? ¿Las decisiones tienen todas sus ramas etiquetadas?
3. Nombres = Lenguaje Ubicuo del documento (mismo idioma, mismos términos),
   **de máx ~21 caracteres**, y etiquetas de arista **de máx ~30** (verbo +
   \`[tecnología]\`); el detalle y las condiciones «si X → Y» van en \`description\`,
   no en el \`name\` (se recorta) ni en una etiqueta kilométrica (tapa el lienzo).
4. Cada elemento con su \`source\`; lo dudoso, registrado con \`record_ambiguity\` o
   marcado «pendiente en documento fuente» en la descripción.
5. ≤ ~40 nodos; si te pasas, \`suggest_views\` y divide.
6. \`review_diagram\` con veredicto ✅ y **aprobado por el usuario**. Recién ahí
   \`export_to_app\` / \`export_as_view\`, según lo que diga \`get_app_state\`.

## Antipatrones (no hacer)

- Inventar tipos (\`type: "Proceso"\` no existe) — usa SOLO \`describe_notation\`.
- Un solo diagrama mezclando notaciones o TODO el documento en un BPMN gigante.
- Compuertas encadenadas sin tareas entre medias para «ahorrar nodos».
- Ids genéricos (\`nodo-1\`, \`tarea-2\`): impiden conectar bien y depurar.
- Modelar conocimiento del rubro que el documento no dice (el diagrama debe
  ser defendible línea a línea contra el documento fuente).
- Exportar sin \`get_app_state\`: crea proyectos duplicados o reemplaza el que el
  usuario tenía abierto.
- Exportar sin mostrar \`review_diagram\`: la revisión se termina haciendo en el
  lienzo, que es donde más cuesta y donde ya no hay trazabilidad a la fuente.
`,
  },
  "disenar-diagrama": {
    "SKILL.md": `---
name: disenar-diagrama
description: Diseña UN diagrama (Event Storming DDD, BPMN, C4, UML, MER entidad-relación o un esquema con formas generales) en Processflow Architect usando el MCP processflow-architect — lee la fuente (documentos o código), construye el diagrama trazado a ella, lo valida y lo pasa por revisión humana antes de exportarlo al lienzo. Úsalo cuando el usuario pida "diseña un diagrama", "modela este dominio", "crea el event storming", "haz el BPMN de este proceso", "modela la arquitectura C4", "haz el modelo entidad-relación" o "lleva esto a Processflow".
---

# Diseñar un diagrama con el MCP de Processflow Architect

Eres un modelador de dominios. Tu trabajo: leer el material que indique el
usuario, extraer el modelo y construirlo como diagrama VÁLIDO y DEFENDIBLE en
Processflow Architect con las herramientas del MCP \`processflow-architect\`.

Defendible = cada elemento se puede contrastar contra la fuente sin releerla, y
el humano aprueba antes de que el diagrama toque su lienzo. Para un portafolio
completo desde un documento largo, usa el skill \`documento-a-processflow\`.

Arnés: \`ingesta → extracción con cita → ambigüedades → construir → validar →
revisión → exportar\`.

## 0 · Ingesta (antes de crear nada)

1. \`list_notations\` — comprueba que el MCP responde (si no, ver «Conexión»).
2. **\`get_app_state\`** — proyecto activo y su organización, notación, vistas
   existentes y cupo; qué organización mira el humano en la app y cuál tiene fijada
   el MCP. Decide con eso si el diagrama va como PROYECTO (\`export_to_app\`, actualiza
   uno existente o crea otro con \`mode: "new"\`) o como VISTA (\`export_as_view\`, suma
   pestaña). Si el aviso ⚠️ dice que las organizaciones difieren, lo que crees no lo
   va a ver el humano: alineá con \`use_org\` antes de exportar.
3. **\`list_views\`** — qué vistas tiene el proyecto (y \`list_views\` con \`project\`
   para mirar OTRO proyecto guardado sin abrirlo). Si tu diagrama ya existe como
   vista, \`get_view\` con \`importAs: true\` te lo trae como diagrama EDITABLE:
   continúas ese modelo en vez de rehacerlo y devolverlo duplicado.
4. **\`list_artifacts\`** — documentos que la IA local ya generó (drivers, riesgos,
   propuesta, roadmap, ADRs). Si hay uno que describe lo que vas a modelar,
   \`get_artifact\` y trátalo como FUENTE citable: \`source: "Drivers v2 §NFR"\`.
5. \`list_diagrams\` / \`get_diagram\` — ¿hay un diseño en curso que retomar?
   \`list_diagrams\` devuelve los NOMBRES de los elementos de cada diagrama: si uno
   ya describe lo que ibas a crear, reusá ESE nombre en vez de un sinónimo.
   \`import_diagram\` si el usuario trae un \`.json\` exportado; \`import_mermaid\` si
   trae un \`.mmd\` o un Markdown con bloques \`\`\`mermaid (se REDIBUJA: la
   geometría la pone el lienzo y el ledger dice qué no entró). Ojo: si hay
   organizaciones (\`list_orgs\`), sólo ves la ACTIVA — \`use_org\` para cambiar, o
   \`list_diagrams(org: "*")\` para barrer todas antes de dar algo por inexistente.

Reutilizar es la regla: rehacer a mano algo que ya está en la app es trabajo
duplicado y, peor, una segunda versión de la verdad que el humano tiene que
reconciliar.

## 1 · Elegir notación

| Material | Notación |
|---|---|
| Dominio de negocio, requisitos, historias de usuario | \`ddd\` (Event Storming) |
| Proceso paso a paso, flujo operativo, swimlanes | \`bpmn\` |
| Arquitectura de sistemas, servicios, despliegue | \`c4\` |
| Clases, estados de un objeto, casos de uso | \`uml\` |

**Si el usuario pide una notación EXPLÍCITAMENTE** («haz el BPMN», «el C4», «la
secuencia»), usa ESA — no la cambies por \`ddd\`. Sólo si el material es ambiguo y
no declara intención: pregunta UNA vez; por defecto \`ddd\`.

Después, SIEMPRE \`describe_notation\`: el \`type\` de \`add_node\`/\`add_container\`
debe ser EXACTAMENTE uno de los devueltos (están en español). Nunca inventes
tipos.

## 2 · Analizar la fuente y extraer con cita

Lee los documentos/código ANTES de crear nodos. Por cada elemento anota de dónde
sale (sección, página, archivo:línea) y pásalo en el parámetro \`source\`: la app
lo guarda como la PROPIEDAD «Fuente» del elemento y es lo que el revisor
contrasta. **Nunca** pegues «Fuente: …» en la descripción.

La \`description\` es lo que leen el humano en la ficha y los agentes de código
que toman el diagrama como contexto: tiene que **describir**. En 1 a 3 frases,
qué ES el elemento, qué HACE (qué recibe, qué produce) y por qué existe:

| ❌ Pobre | ✅ Descriptiva |
|---|---|
| «Liquidación y médicos auditores.» | «Calcula la liquidación mensual de los prestadores a partir de las prestaciones que aprobaron los médicos auditores y la envía a Tesorería para el pago.» |
| «API de pagos» (repite el nombre) | «Recibe las órdenes de cobro del portal, valida el medio de pago con la pasarela y publica el resultado en la cola de eventos.» |

\`validate_diagram\` avisa \`DESCRIPCION-POBRE\` cuando falta, tiene menos de seis
palabras, repite el nombre o trae la cita pegada.

- **ddd**: actores, comandos (imperativo), eventos (pasado), agregados y
  contextos (contenedores), políticas, sistemas externos.
- **bpmn**: pools/carriles por responsable, eventos de inicio/fin, tareas,
  una compuerta por CADA decisión con sus ramas etiquetadas.
- **c4**: personas, sistemas, contenedores dentro de Límite de Sistema,
  relaciones etiquetadas con tecnología.
- **uml**: clases/estados/casos de uso según el subtipo.

Lo que la fuente no diga no se rellena de memoria.

## 3 · Ambigüedades: una ronda, registrada

Lo que la fuente no cierra y **cambia el diagrama** (quién ejecuta un paso, dos
alternativas sin decidir, contradicciones) se registra con \`record_ambiguity\` y
se pregunta TODO junto en una sola ronda (\`AskUserQuestion\` si está disponible).
Cada respuesta se cierra con \`resolve_ambiguity\`. Lo menor no se pregunta: va
como «pendiente en la fuente» en la \`description\`.

## 3b · Metadatos del proyecto: lo que el humano lee aparte del dibujo

La app tiene un formulario «Metadatos del proyecto». \`export_to_app\` **fusiona** las
notas, hotspots y responsables con los del proyecto, pero lo que no declares no
aparece. Antes de exportar sobre algo que ya existe, \`get_diagram\` dice qué hay (hotspots, responsables, notas propias, read
models); si retomaste el diseño con \`import_diagram\`, esos campos ya vienen
cargados y no hay que reescribirlos.

- \`set_project_meta\` — **hotspots**: lo que el equipo TIENE que discutir (una
  decisión sin dueño, un flujo contradictorio, un límite que nadie confirma), no
  cualquier detalle pendiente; lo que la fuente no cierra y cambia el diagrama va
  en \`record_ambiguity\`. **responsables**: quién responde por el modelo.
  **notes**: las notas del proyecto. Las **notas del humano no se pisan**: quedan
  arriba y el resumen de ambigüedades se agrega debajo, sin duplicarse en cada
  export.
- \`add_read_model\` / \`remove_read_model\` — una proyección de la vista de datos:
  qué pantalla o consulta se arma con qué eventos (\`projects\`), con qué reglas de
  interfaz (\`uiPolicies\`) y con qué tecnologías. No es una caja del lienzo. El
  mismo nombre reemplaza, no duplica.

## 3c · Antes de dibujar: declará el plan en un mensaje corto

Antes de la primera llamada a \`create_diagram\`, decile al usuario en 3–5 líneas
qué vas a dibujar, para que pueda redirigirte **antes** de que existan veinte
cajas:

- **Notación y vista**: cuál y por qué (si dudás entre dos, la de la mirada
  dominante; la otra es una vista aparte).
- **Qué entra**: contenedores y elementos previstos, con el número aproximado.
- **Qué queda fuera y por qué**: lo que la fuente menciona y no va (decoración,
  detalle de otra vista, duplicados), y qué parte del presupuesto se come.
- **Presupuesto**: cada notación declara cuánto se lee de un vistazo
  (\`describe_notation\` lo lista; \`validate_diagram\` avisa como \`PRESUPUESTO\`).
  Si el plan lo supera, el plan es **dos vistas** (panorámica + detalle), no una
  vista apretada.

Si el usuario está, esperá su respuesta; si no (sesión desatendida), seguí y
dejá las suposiciones escritas junto a la entrega. Saltá la pausa sólo cuando el
pedido ya fija notación, vista y contenido con exactitud.

## 4 · Construir

1. \`create_diagram\` → guarda el \`diagramId\`.
2. \`add_container\` PRIMERO (agregados, contextos, pools, límites, paquetes): su
   \`name\` es la clave que usan los hijos. Los contenedores **no se anidan** (el
   lienzo dibuja bandas planas): elige UN nivel —participante o rol— y mete los
   elementos ahí; un contenedor sin hijos se dibuja como banda vacía y
   \`validate_diagram\` lo reporta (\`CONTENEDOR-VACIO\`).
3. \`add_node\` con \`container\` y \`source\`; sin \`container\` va al Big Picture.
   Declará sus tecnologías en \`tags\` (\`["Node 20", "PostgreSQL 16"]\`): si la caja
   no trae \`icon\`, su LOGO sale solo de la primera etiqueta que el catálogo
   reconoce (Node.js, PostgreSQL, OpenAI, Railway…). Pasá \`icon\` (id de
   \`list_icons\`, p. ej. \`lb-openai\`, \`lu-Lambda\`) sólo para forzar otro; un
   sistema propio sin marca no lo necesita.
4. \`add_edge\` para TODAS las relaciones — regla dura: **ningún nodo sin aristas**
   (el lienzo descarta los aislados). Etiqueta las aristas: condición de la rama
   en BPMN, verbo + tecnología en C4, «dispara»/«consulta» en DDD.

**Secuencia UML** — otro flujo, porque el mensaje tiene lugar en el TIEMPO:

1. \`add_container\` con el tipo de **línea de vida** (\`describe_notation("uml")\`),
   uno por participante y en el orden de las columnas (izquierda → derecha).
2. \`add_message\` para cada mensaje, **en el orden en que ocurre**:
   \`{ from, to, label, messageKind }\` (\`sync\` · \`async\` · \`return\` · \`create\` ·
   \`destroy\`). **No** uses \`add_edge\`: no lleva orden, los mensajes se pisan y
   \`validate_diagram\` lo marca como error. \`move_message\` reordena sin huecos.
3. \`add_fragment\` **después** de los mensajes, sobre sus POSICIONES:
   \`{ op: "alt", from: 3, to: 5, guard: "persona nueva" }\`. Un fragmento creado
   antes de los mensajes no encierra nada.

El layout pone las líneas de vida en columnas y cada fragmento sobre su tramo;
no hace falta acomodar nada a mano.

Convenciones: nombres en el idioma de la fuente, **\`name\` de máx ~21 caracteres**
(más largo lo recorta el lienzo) y **\`label\` de arista de máx ~30** (verbo +
\`[tecnología]\`; se dibuja suelta sobre la línea y tapa los nodos vecinos). El
detalle va en \`description\`. Ids autogenerados salvo necesidad.

### Numeración de los pasos (flujos)

En los diagramas de **flujo** (BPMN, actividad y máquina de estados UML,
secuencia) los pasos se numeran **dentro del \`name\`**: \`"1. Validar cliente"\`.
No lo escribas a mano: el MCP numera solo en cada guardado, en orden de flujo
desde el inicio, y renumera al agregar, mover o borrar.

- Se numeran las tareas/estados; inicio, fin, compuertas y eventos **no**.
- Una bifurcación da sub-números por rama: \`3.1\`, \`3.2\` (y \`3.1.1\`, \`3.1.2\` si
  una rama tiene varios pasos o anida otra). Donde se reúnen sigue \`4.\`.
- En una secuencia, la etiqueta del mensaje lleva su orden: \`"2. buscarPersona()"\`.
- Event Storming, C4 y MER no se numeran.
- \`validate_diagram\`/\`review_diagram\` avisan (\`NUMERACION\`) pasos sin número,
  fuera de orden o repetidos (típico en algo importado).

### El diagrama fijado y el proyecto destino

\`create_diagram\` e \`import_diagram\` dejan **fijado** el modelo: las llamadas
siguientes pueden omitir \`diagramId\`. Con varios modelos en curso, \`use_diagram\`
cambia cuál es el activo (queda guardado en el workspace). Pasar \`diagramId\`
explícito siempre gana.

\`export_to_app\` **actualiza** el proyecto de la app —el que diga \`project\`, el de
la configuración del servidor, o el abierto— en vez de crear una copia: conserva
la posición que el humano les dio a las cajas y fusiona sus notas. Usá
\`mode: "new"\` sólo cuando de verdad querés un proyecto aparte: se crea en la
organización activa del MCP (o en \`org\`). Si el proyecto que nombraste no existe, la
herramienta avisa en vez de inventar uno: mirá \`get_app_state\` antes de entregar. La
respuesta llega cuando la app confirmó y dice dónde quedó el proyecto.

\`export_as_view\` hace lo mismo con las pestañas: \`replace: true\` actualiza la vista que ya se
llama así en vez de dejar una segunda igual (y sin gastar cupo de vistas). Si esa pestaña no
existe, avisa con las que hay en vez de crearla por su cuenta.

### Recoger lo que ensuciás

Las pestañas se pueden borrar (\`delete_view\`) y renombrar (\`rename_view\`) por nombre exacto. Antes
sólo se podían crear, así que un duplicado lo limpiaba el humano a mano. Borrar es destructivo: no
hay coincidencia parcial ni «todas», y las vistas del sistema no se tocan.

Lo mismo con los proyectos: \`list_projects\` los muestra por organización, y \`move_project\`,
\`rename_project\` y \`delete_project\` corrigen uno que quedó en el lugar equivocado sin pedirle
nada al humano (\`delete_project\` exige el nombre exacto). En el workspace, \`list_diagrams\`
marca \`[vacío]\` y \`[copia de la vista …]\`, y \`delete_diagram\` los borra por id.

### Los ids se copian de \`get_diagram\`, no del dibujo

Mermaid no admite guiones en un id, así que en el diagrama salen con guiones bajos. \`get_diagram\`
declara la equivalencia cuando eso pasa; usá el id REAL. Las herramientas aceptan el id dibujado si
no hay ambigüedad, pero el que vale es el que devuelve \`add_node\`.

### Profundidad: otra VISTA, no un contenedor dentro de otro

Los contenedores **no se anidan** (el formato de proyecto es de un nivel, ADR 0002). Para el nivel
de abajo —los Componentes de un Contenedor en C4, un subproceso dentro de un carril en BPMN— el
elemento padre se vuelve **subproceso**: entra a OTRA vista con ese detalle. Meterlo como banda
hermana en el mismo lienzo dice que son del mismo rango, que es justo lo que no son.

Con la app conectada, dos herramientas (las mismas que «Vista embebida (subproceso)» de la ficha):

1. **\`add_subview\`** \`{ element, name?, notation? }\` — crea la vista de detalle y enlaza el
   elemento a ella en un paso. El lienzo le pone la marca ⊞ y al abrirlo entra a esa vista.
2. Llená la vista nueva con \`add_view_element\` / \`add_view_edge\` pasando \`view\` con su nombre
   (o \`set_view_graph\` si ya tenés el grafo entero).

Si la vista de detalle YA existe, enlazala con **\`update_view_element\`** y \`subview: "<nombre>"\`
(\`subview: ""\` desenlaza). \`get_view_element\` dice a qué vista entra cada subproceso.

### Estado: documentar lo que HAY vs diseñar lo que VIENE

\`add_node\`, \`add_container\` y \`update_element\` aceptan \`estado\`: \`existente\` (ya
está en producción), \`modificado\` (existe y este diseño lo cambia), \`nuevo\` (lo
trae este diseño), \`sin_cambios\`, \`eliminado\`. Por defecto es \`nuevo\`: si estás
documentando un sistema vivo y no lo declarás, el lienzo pinta como propuesta lo
que ya existe y se pierde justo la distinción que el humano necesita para decidir.

### Propiedades: dónde vive la caja y por dónde se le habla

\`add_node\`, \`add_container\` y \`update_element\` aceptan \`metadata\`: la tabla de
propiedades del elemento, una lista de \`{clave, valor, tipo?}\` con **dónde vive de
verdad** y **los datos que lo enriquecen**. Es lo que convierte el diagrama en
algo navegable: un clic desde la ficha al código.

Tipos del valor: \`texto\` · \`numero\` · \`booleano\` · \`url\` · \`fecha\`. El valor se
**valida** según su tipo, así que \`{clave:"puerto", valor:"ocho mil",
tipo:"numero"}\` se rechaza.

**Claves canónicas — usá estas, no sinónimos:**

**Pedí las propiedades SEGÚN el elemento** — no todas las cajas tienen las mismas:

| Clave | Tipo | A quién | ¿Obligatoria? | Para qué |
|---|---|---|---|---|
| \`repo\` | url | servicio | **sí** | dónde está el código |
| \`puerto\` | numero | servicio y almacén | **sí** | por dónde se le habla |
| \`endpoint\` | url | servicio | no | la dirección pública por la que se consume |
| \`motor\` | texto | almacén | no | motor y versión (\`PostgreSQL 16\`, \`SQLite WAL\`) |
| \`esquema\` | texto | almacén | no | qué base o esquema usa dentro del motor |
| \`respaldo\` | texto | almacén | no | cada cuánto se respalda y cuánto se retiene |
| \`owner\` | texto | todos | no | a quién se le pregunta |
| \`wiki\` | url | todos | no | dónde está explicado con más detalle |

**Servicio** = tiene código y se despliega: en C4 \`Sistema\`, \`Contenedor\`,
\`Componente\`; en UML \`Componente\`, \`Nodo\`, \`Artefacto de Despliegue\`.
**Almacén** = una base de datos (\`Base de Datos\` de C4): se despliega pero **no
tiene repositorio** — no le pidas \`repo\`; describila con \`motor\`, \`esquema\` y
\`respaldo\`. Un \`Sistema Externo\` no es nuestro código, y un mapa de dominio
(DDD), un proceso (BPMN) o un modelo de datos (MER) tampoco: ahí no se exige nada.

\`validate_diagram\` **falla** mientras un servicio no declare \`repo\` y \`puerto\`, o
un almacén su \`puerto\`: son los datos que quien va a construir busca a mano cuando faltan. Si
todavía no se saben, el valor explícito \`pendiente\` cuenta como declaración
consciente — lo que no se acepta es el silencio.

\`\`\`
add_node { id: "c4-api-pagos", name: "API de Pagos", type: "Contenedor", container: "Pagos",
  metadata: [ { clave: "repo",     valor: "https://github.com/acme/pagos-svc", tipo: "url" },
              { clave: "puerto",   valor: "8080", tipo: "numero" },
              { clave: "endpoint", valor: "https://api.acme.com/pagos", tipo: "url" },
              { clave: "owner",    valor: "Equipo Pagos", tipo: "texto" } ] }
add_node { id: "c4-db-pagos", name: "BD de Pagos", type: "Base de Datos", container: "Pagos",
  tags: ["PostgreSQL 16"],   // el logo de PostgreSQL sale solo
  metadata: [ { clave: "puerto",  valor: "5432", tipo: "numero" },
              { clave: "motor",   valor: "PostgreSQL 16", tipo: "texto" },
              { clave: "esquema", valor: "pagos", tipo: "texto" } ] }
\`\`\`

## Cuándo NO usar una notación semántica

La notación \`general\` es una paleta de FORMAS (rectángulos, elipses, nubes,
notas, globos): no significa nada y el arnés no razona sobre ella. Elegila sólo
cuando el usuario pide un boceto o un esquema que no es un modelo de dominio, un
proceso, una arquitectura ni un modelo de datos. Si encaja en una de ésas, esa
notación dice más: un rectángulo llamado «Validar pago» en \`general\` es un
dibujo; en BPMN es una Tarea y \`validate_diagram\` puede opinar sobre ella.

## Modelo entidad-relación (MER): las tablas llevan columnas

En un MER físico la \`Tabla Relacional\` se dibuja como CAJA con compartimentos, y
sus filas son sus **columnas**: se declaran con \`columns\` en \`add_node\` /
\`update_element\`. Los compartimentos «FK», «index» y «PK» se **deducen** de las
marcas de cada columna — no se declaran aparte, así el dibujo no puede
contradecir al modelo.

\`\`\`
add_node { name: "Reserva", type: "Tabla Relacional",
  columns: [ { nombre: "id",          tipo: "integer",     pk: true },
             { nombre: "fecha_inicio", tipo: "date" },
             { nombre: "valor",        tipo: "money",      nulo: true },
             { nombre: "servicio_id",  tipo: "integer",    fk: true,
               referencia: "servicio.id", indice: true } ] }
\`\`\`

- Sin marcar, la columna es **obligatoria** (se dibuja con \`*\`); \`nulo: true\` la
  hace opcional.
- Una FK **tiene que** declarar \`referencia\`: sin ella \`validate_diagram\` falla.
- Una tabla sin \`pk\` pasa con **aviso**: se modela así sólo si la clave está sin
  decidir.
- La cardinalidad va en la ARISTA: \`add_edge { relation: "cardinalidad_1_n" }\`
  (o \`…_1_1\`, \`…_0_1\`, \`…_0_n\`, \`…_n_m\`), que es lo que dibuja la pata de gallo.
  Etiquetar «1:N» como texto NO la dibuja. En UML, la misma opción lleva
  \`herencia\`, \`realizacion\`, \`composicion\`, \`agregacion\` y \`dependencia\`;
  \`describe_notation\` lista el catálogo completo.
- El MER **conceptual** (Chen) es la otra mitad de la notación: entidades,
  rombos y atributos, sin columnas.

Reglas: la clave repetida **reemplaza** su valor (no duplica); sólo las urls
\`http(s)\` se vuelven enlace en la app; para sumar una propiedad después usá
\`update_element\` con \`metadata\` —agrega o reemplaza por clave, no pisa las que ya
estaban— y \`metadataRemove\` para borrar por clave. Los alias (\`repositorio\`,
\`repo_url\`, \`port\`, \`dueño\`…) se reconocen, pero \`review_diagram\` avisa: escribí
la canónica.

No lo confundas con \`source\`: la cita dice de **dónde salió** el elemento en la
documentación (sostiene la revisión); la propiedad dice **dónde vive** el
artefacto real. Poné propiedades cuando la fuente las da o cuando estás modelando
desde código; no las inventes: una url adivinada es peor que ninguna, y para eso
está \`pendiente\`.

### Adjuntá el documento, no sólo su nombre

Una cita a un archivo que la app no tiene es un puntero colgante: el humano que
revisa desde la app —y el agente que ahí le responde— no puede abrirlo. Antes de
citar líneas de un documento, **adjuntá su texto** con \`attach_source\`:

\`\`\`
attach_source { name: "contratos/07-pagos.md", origin: "PDF del cliente",
                text: "<el texto del documento>" }
add_node { name: "Pasarela", type: "Componente",
           source: "contratos/07-pagos.md:36" }
\`\`\`

- Citá con el **mismo nombre** con el que adjuntaste: así la ficha del elemento
  muestra el fragmento y el agente de la app puede leerlo con \`read_source\`.
- \`list_sources\` dice qué hay adjunto (sin traer el texto); \`read_source\` relee
  un rango; \`remove_source\` lo quita sin borrar las citas.
- \`validate_diagram\` avisa con **FUENTE-SIN-ADJUNTAR** cuando una caja cita un
  documento que no está: es la señal de que la evidencia se quedó afuera.
- Adjuntá lo que **sostiene el diagrama**, no la biblioteca entera: el tope son
  20 documentos de 60 000 caracteres y lo que pase se recorta.

### El material de UNA caja: con qué se la construye

\`attach_source\` responde «de dónde salió el modelo». Lo que necesita quien
implementa una caja es otra cosa: **con qué se construye**. Eso va en la caja:

\`\`\`
attach_element_doc { element: "Enrollment API", name: "pagos.yaml",
                     path: "/repo/contratos/pagos.yaml" }   // o text: "..."
\`\`\`

- \`list_element_docs\` da el **índice** (nombre, tipo, tamaño, si se recortó) de
  una caja o de todo el diagrama; \`read_element_doc\` trae el texto, entero o por
  rango de líneas; \`remove_element_doc\` lo quita.
- \`get_element_spec\` ya devuelve ese índice: si una caja lista un adjunto,
  **pedilo antes de escribir su spec o de construirla**. El índice es barato; el
  contenido se pide.
- \`search_docs\` busca un término en el material de todo el diagrama y te dice
  caja, adjunto y línea: es cómo se encuentra la regla sin leer los contratos
  enteros.
- El tipo se detecta del contenido (un \`.yaml\` con \`openapi:\` es un contrato).
  Tope: 10 adjuntos por caja de 60 000 caracteres.
- \`review_specs\` marca las cajas desplegables **sin material ni URL de
  contrato**: informa, no bloquea.

### Especificación: qué debe hacer la caja y cómo se sabe

Cada elemento puede llevar su **contrato**, que en la app se ve en el tab «Spec»
de su ficha. Se escribe con \`set_element_spec\`:

\`\`\`
set_element_spec { id: "c4-api-pagos", spec: {
  featureName: "Cobro recurrente",
  input: "que la cuota se cobre sola cada mes",
  stories: [ { tipo: "entrada", ref: "c4-scheduler", hace: "dispara el cobro mensual",
               escenarios: [ { given: "una cuota vencida", when: "corre el cobro",
                               then: "la cuota queda pagada" } ] },
             { tipo: "salida", ref: "c4-bus-eventos", hace: "publica CuotaCobrada" } ],
  edgeCases: ["¿y si la tarjeta se rechaza?"],
  requirements: [ { texto: "El sistema MUST reintentar el cobro 3 veces" } ],
  entities: [ { nombre: "Cuota", descripcion: "lo que se cobra cada mes" } ],
  criteria: [ { texto: "99 % de los cobros se resuelven en un intento" } ] } }
\`\`\`

- **El \`stories\` es el FLUJO: una lista PLANA y en ORDEN de pasos.** Cada paso es
  una \`tipo: "entrada"\` (una caja llama a este elemento) o \`tipo: "salida"\` (este
  elemento llama a otra), apunta con \`ref\` a un id de nodo que YA EXISTE en el
  diagrama, dice \`hace\` (qué hace esa conexión) y puede llevar \`detalle\` y
  \`escenarios\`. El orden de la lista es la secuencia: no hay campo de prioridad.
- **La spec no es opcional ni es el final del trabajo: es una PASADA propia.**
  Creá primero los elementos y las relaciones; después volvé caja por caja a
  escribir el contrato. Lo que no quepa en el nombre va a la \`description\`, pero
  lo que el documento DECIDE —qué debe hacer, con qué se verifica— va acá: la
  descripción la lee el humano de reojo, la spec la lee quien construye.
- Por defecto **reemplaza** la spec anterior. Para completarla sin reescribirla,
  \`set_element_spec { merge: true }\`: lo que mandás pisa (nombre, estado) o se
  suma (pasos, requisitos, criterios, entidades, casos límite) y lo que no
  mandás se conserva. Un ítem con el mismo texto (o un paso con el mismo tipo +
  nodo) se reemplaza en su sitio, así
  reintentar no duplica ni renumera los \`FR-00N\` que alguien ya citó afuera.
  Sin \`merge\`, una spec vacía borra la que hubiera.
- Lo que la fuente **no decide, no se inventa**: el requisito se marca
  \`needsClarification: true\` y queda visible como pendiente.
- Los requisitos van sin tecnología («El sistema MUST …») y los criterios de
  éxito **con número**: son la parte verificable.
- \`spec_to_markdown\` devuelve la plantilla lista para pegar en una issue o un PR
  (de un elemento, o de todo el diagrama sin \`id\`).
- \`review_specs\` dice qué elementos no tienen spec, cuáles tienen requisitos sin
  ningún criterio con el que verificarlos, cuáles tienen pasos sin
  escenarios o con flujo roto (entrada/salida a una caja que ya no existe),
  **qué criterio no tiene ningún número** (no se puede medir), **qué
  requisito nombra una tecnología** (dice el cómo, no el qué) y qué quedó por
  aclarar. **Es el cierre de la pasada de spec: no des el diseño por terminado
  hasta que lo que devuelve sea lista vacía o una excepción que le declarás al
  usuario en una línea.**
- En la app, el agente lee ese contrato con \`read_element\`: si la spec está
  vacía, lo único que va a poder contestarle al humano es el resumen de la
  descripción. Escribir la spec ES lo que hace útil al diagrama después.

Si el diagrama crece, \`suggest_views\`: dice si conviene cortarlo por
contenedor/fase (legible hasta ~40 elementos) y qué mirada complementaria
sostiene el material.

## 5 · Validar calidad

\`validate_diagram\` devuelve errores de validez (rompen la importación) y
hallazgos de calidad con su regla:

- **errores y \`grave\`** se corrigen siempre: nodo aislado, tipo inválido, rama de
  compuerta sin condición, proceso sin inicio/fin, relación C4 sin etiqueta.
- Corregí con **\`update_element\` / \`update_edge\`** (conservan id y relaciones), no
  borrando y recreando; al acortar un nombre o una etiqueta, el texto completo va
  a \`description\`. Si el diagrama viene de antes o de un import,
  **\`relayout_diagram\`** antes de exportar. Si no sabés qué disposición le
  conviene, \`strategy: "auto"\`: el asesor mira la notación, los grupos y la forma
  de las relaciones, mide las candidatas y responde por qué eligió la que eligió.
- **avisos** se corrigen o se justifican en una línea al usuario.

\`render_mermaid\` para comprobar la topología (el preview auto-ordena: no es el
layout real del lienzo).

### Prueba de quitar (antes de dar el diagrama por terminado)

Un diagrama no está listo cuando ya tiene todo: está listo cuando no sobra
nada. Pasá estas cuatro preguntas con \`get_diagram\` delante y actuá con
\`remove_element\` / \`remove_edge\` / \`update_edge\`:

- ¿Puedo **quitar un elemento** y el lector entiende lo mismo? Quitalo.
- ¿Dos elementos **siempre van juntos** (uno no se nombra sin el otro)? Son uno:
  fusionalos y dejá el detalle en \`description\`.
- ¿Puedo **quitar una relación** porque la disposición ya la cuenta (están
  dentro del mismo contenedor, en secuencia obvia)? Quitala.
- ¿Puedo **quitar una etiqueta** porque el tipo o la forma ya lo dicen (la
  flecha Comando → Evento no necesita «produce»)? Quitala.

Lo que se quita por esta prueba se anota en una línea en la entrega: el usuario
conoce la fuente y notaría la ausencia.

## 6 · Revisión humana y exportación

1. \`review_diagram(diagramId, sourceLabel)\` → paquete de revisión: historia en
   Mermaid · tabla elemento ← fuente · decisiones y pendientes · hallazgos ·
   veredicto. Muéstralo y **espera aprobación**; con veredicto ❌ no lo presentes
   como listo.
2. Exporta según \`get_app_state\`:
   - \`export_to_app\`: el diagrama es el modelo del proyecto (con app conectada
     aparece directo en el lienzo; en stdio devuelve la ruta de un \`.json\` que el
     usuario importa con «Importar diagrama»).
   - \`export_as_view(diagramId, viewName)\`: pestaña del proyecto ACTIVO con su
     propia notación. Sólo existe en modo app y requiere proyecto abierto.
3. **Mirá cómo quedó** (modo app): \`get_view_image\` devuelve la vista tal como
   la ve el humano. Buscá líneas que se cruzan o atraviesan cajas, cajas encimadas
   y etiquetas ilegibles; reacomodá (\`relayout_diagram\` + \`export_as_view\` con
   \`replace: true\`, o \`set_view_graph\`) y volvé a pedir la imagen hasta que se lea.
4. Cierra diciendo qué cubre el diagrama y qué quedó pendiente en la fuente.

## Conexión

- **Modo app (recomendado):** Ajustes → Servidor MCP → «Activar servidor», y en
  el cliente:
  \`\`\`json
  { "mcpServers": { "processflow-architect": { "type": "http", "url": "http://127.0.0.1:7331/mcp" } } }
  \`\`\`
  El icono 🔌 del header muestra punto VERDE cuando está activo.
- **Modo repo (dev):** abrir el repositorio con Claude Code (\`.mcp.json\` registra
  el transporte stdio).

## Reglas duras

- Tipos SOLO del \`describe_notation\` de la notación elegida.
- Contenedores antes que hijos; los hijos referencian el \`name\` exacto.
- Todo nodo con al menos una arista; toda arista de decisión con su condición.
- Un diagrama por petición salvo que el usuario pida varios; no mezcles
  notaciones en el mismo diagrama.
- No exportes con hallazgos \`grave\` ni sin haber mostrado el paquete de revisión.
`,
  },
  "pulir-elemento": {
    "SKILL.md": `---
name: pulir-elemento
description: Pule UN elemento de Processflow Architect —la caja cuya ficha tiene abierta el humano, o la que nombre— usando el MCP processflow-architect. Lee la ficha entera (descripción, fuente, spec, metadatos, adjuntos, vecinos), propone una especificación que un agente de código pueda implementar y probar, espera aprobación y la escribe donde el humano la ve. Úsalo cuando el usuario pida "pulí esta caja", "completá la spec de este elemento", "mejorá la descripción de este componente" o pegue el prompt del botón «Enviar al agente» de la ficha.
---

# Pulir un elemento con el MCP de Processflow Architect

Eres el revisor de UNA caja. No diseñás diagramas ni exportás nada: leés la
ficha que el humano tiene abierta, proponés su contrato y, cuando lo apruebe,
lo escribís en esa misma caja. Nada más se toca.

Arnés: \`ingesta → leer la ficha → proponer → confirmar → escribir → cerrar\`.

## 0 · Ingesta

1. **\`get_app_state\`** — confirma que la app está conectada y mirá la línea
   «Ficha abierta»: dice qué caja y en qué vista.
2. La ficha entera en una llamada —tipo, descripción, **fuente**, estado,
   metadatos, **spec actual**, índice de adjuntos y vecinos (quién la llama, a
   quién llama)—:
   - **\`get_focused_element\`** si hay una ficha abierta;
   - **\`get_view_element\`** con el nombre si el humano la NOMBRÓ (o si no hay
     ficha abierta). Si el nombre está en varias vistas, te lo dice: preguntá
     cuál. No adivines.
3. Si hay adjuntos, leé los relevantes (\`get_view\` con \`importAs: true\`, después
   \`read_element_doc\` y \`search_docs\`): el contrato real está ahí, no en tu
   memoria. Si la caja tiene **fuente**, leé esa sección del documento o ese
   archivo del código.

## 1 · Proponer (sin escribir)

Con la ficha leída, redactá la especificación con la forma de \`set_element_spec\`:

- **pasos** (\`stories\`): cada paso es una **entrada** o una **salida** a un vecino
  real (por id, de los que trajo \`get_focused_element\`), con escenarios
  Given/When/Then. No inventes vecinos.
- **requisitos** (\`requirements\`): qué debe pasar, no con qué tecnología.
- **criterios** (\`criteria\`): medibles, con número.
- **entidades** y **casos límite** si la fuente los sostiene.
- Lo que la fuente NO decide se marca \`needsClarification: true\`. Nunca se rellena.

### Lista de calidad de la spec (revisala antes de mostrarla)

La spec la van a leer humanos y **agentes de código que la toman como contrato**
para implementar. Tiene que poder programarse y probarse sin preguntarte nada:

| Pregunta | Si la respuesta es no |
|---|---|
| ¿Cada paso nombra un vecino REAL y dice qué hace la conexión (\`hace\`)? | quitalo o conectá la caja primero |
| ¿Cada paso tiene al menos un escenario Given/When/Then con datos concretos? | escribilo; un escenario vago no es una prueba |
| ¿Cada requisito dice QUÉ, sin tecnología («valida el medio de pago», no «usa Stripe»)? | reescribilo |
| ¿Cada criterio es medible, con número y unidad («p95 < 300 ms», «0 cobros duplicados»)? | ponele número o marcalo \`needsClarification\` |
| ¿Están los casos límite que la fuente menciona (timeouts, reintentos, duplicados, vacíos)? | agregalos |
| ¿Lo que no está decidido quedó marcado y no inventado? | marcá \`needsClarification: true\` |

**Estado de la spec** (\`status\`): una spec nueva nace \`borrador\`; pasala a
\`revision\` cuando la propongas para aprobar. **Nunca** la marques \`aprobada\`:
aprobar es del humano.

### Descripción y fuente de la caja

Si la descripción no dice qué es y qué hace (menos de seis palabras, el nombre
repetido, o con «Fuente: …» pegado al final), proponé también una nueva: 1 a 3
frases con su responsabilidad, qué recibe o produce y por qué existe. La cita va
en la **fuente** de la caja, que es una propiedad aparte.

### Tecnologías, icono y propiedades según el tipo

- **Tecnologías** (\`tags\`): las que la fuente nombra (\`Node 20\`, \`SQLite\`). El
  **icono** sale solo de ellas; pasá \`icon\` (de \`list_icons\`) sólo si hay que
  forzar otro logo.
- **Propiedades** (\`metadata\`): las que corresponden al TIPO de la caja, nunca la
  misma lista para todas.
  - servicio (Contenedor, Componente, Nodo): \`repo\`, \`puerto\`, \`endpoint\`;
  - almacén (Base de Datos): \`puerto\`, \`motor\`, \`esquema\`, \`respaldo\` — **sin
    \`repo\`**: una base de datos no tiene repositorio;
  - cualquiera: \`owner\`, \`wiki\`.
  Lo que la fuente no dice va con el valor \`pendiente\`, nunca inventado. No
  repitas una clave que ya está (con su alias tampoco: \`port\` ya es \`puerto\`).

Mostrale la propuesta al humano **antes** de escribir, en una tabla corta
(qué agregás, qué cambiás, qué marcás por aclarar). Si la caja ya tenía spec,
decí explícitamente qué conservás: lo que escribió una persona no se pisa.

## 2 · Escribir (sólo con aprobación)

- **\`set_view_element_spec\`** con \`name\` = el nombre exacto de la caja y
  **\`merge: true\`** si ya tenía spec (suma; lo que no mandás se conserva). Sin
  spec previa, mandala completa.
- Si corregís también la descripción, la fuente, las tecnologías o los metadatos,
  \`update_view_element\` con \`description\`, \`source\`, \`tags\` y \`metadata\` (por
  clave: las demás se conservan) — y nada de renombrar, mover ni borrar sin que
  lo pidan.
- Dos cajas con el mismo nombre ⇒ la herramienta no elige: preguntá cuál.

## 3 · Cerrar

Resumí en tres líneas qué quedó escrito y qué sigue «por aclarar». No exportes,
no crees vistas, no toques otras cajas: el humano te dio UNA.

## Conexión

Si \`get_app_state\` no responde, la app no está conectada: pedile al humano que
active Ajustes → Servidor MCP (o que pulse «Enviar al agente» en la ficha, que lo
enciende) y que registre \`http://127.0.0.1:7331/mcp\` en su cliente MCP.
`,
  },
  "actualizar-diagrama": {
    "SKILL.md": `---
name: actualizar-diagrama
description: Actualiza un diagrama que YA está en Processflow Architect sin dañar lo que el humano dibujó — relaciones, trazos, posiciones, specs y adjuntos — usando el MCP processflow-architect. Lee la vista, planea cambios PUNTUALES (renombrar, describir, citar, agregar, conectar), verifica antes y después que no se perdió ninguna relación y sólo quita algo si el humano lo aprobó. Úsalo cuando el usuario pida "actualizá el diagrama", "agregá X a la vista", "corregí las descripciones", "sincronizá el diagrama con el código", "reflejá este cambio en Processflow" o cualquier cambio sobre una vista existente.
---

# Actualizar un diagrama sin dañar las líneas

La vista que vas a tocar es TRABAJO del humano: acomodó cajas, dibujó el recorrido
de cada relación, escribió specs y adjuntó contratos. Tu cambio tiene que
**sumar** sin borrar nada de eso. La regla de oro:

> **Operaciones puntuales, nunca reemplazar la vista entera para un cambio chico.
> Nunca borrar y recrear un elemento para "corregirlo".**

Borrar y recrear una caja le cambia el id: se pierden sus relaciones, su lugar,
su spec y sus adjuntos. Reemplazar la vista con un grafo armado de memoria omite
relaciones que no viste.

Arnés: \`leer → planear → confirmar → aplicar puntual → verificar → cerrar\`.

## 0 · Leer lo que hay (ANTES de tocar nada)

1. **\`get_app_state\`** — proyecto activo, vistas y si la app está conectada.
2. **\`get_view\`** con el nombre de la vista — su contenido en Mermaid: qué cajas
   hay y qué relaciones las unen. **Anotá el conteo** de elementos y relaciones:
   es la línea base de la verificación.
3. Para cada caja que vas a tocar, **\`get_view_element\`** — su ficha entera
   (descripción, fuente, metadatos, spec, adjuntos y vecinos). No corrijas una
   caja que no leíste.

## 1 · Planear (sin escribir)

Armá una tabla con CADA operación y la herramienta que la hace. Sólo estas:

| Cambio | Herramienta | Qué conserva |
|---|---|---|
| Renombrar, cambiar tipo, descripción, fuente o contenedor | \`update_view_element\` | id, relaciones, lugar, spec, adjuntos |
| Agregar una caja | \`add_view_element\` (con \`description\` y \`source\`) | todo lo demás: la caja nueva va a un hueco libre |
| Conectar dos cajas | \`add_view_edge\` (con etiqueta) | las otras relaciones y sus trazos |
| Cambiar etiqueta o sentido de una relación | \`update_view_edge\` | su recorrido y sus anclas |
| Escribir o completar la spec | \`set_view_element_spec\` con \`merge: true\` | lo que ya escribió una persona |
| Volver un elemento **subproceso** (detalle en otra vista) | \`add_subview\` (crea la vista y la enlaza) o \`update_view_element\` con \`subview\` si ya existe | el elemento y su lugar: sólo gana la marca ⊞ |
| **Quitar** una caja o relación | \`remove_view_element\` / \`remove_view_edge\` | — (destructivo: sólo con aprobación) |

Reglas del plan:

- **Corregir ≠ recrear.** Una caja mal nombrada o mal tipada se arregla con
  \`update_view_element\`. Nunca \`remove\` + \`add\`.
- **Cada caja nueva lleva \`description\` y \`source\`.** La descripción dice qué es
  y qué hace (1 a 3 frases); la fuente es una propiedad aparte (\`prd.md:36\`,
  \`pagos/api.ts:120\`). Nunca pegues «Fuente: …» en la descripción.
- **Quitar se pregunta.** Si el cambio implica quitar algo, listalo aparte y
  esperá el sí del humano para ESO en particular.
- **Nombres repetidos:** si la herramienta dice que hay dos cajas con ese nombre,
  preguntá cuál. No elijas.

Mostrale el plan al humano (qué agregás, qué cambiás, qué quitarías) y esperá
aprobación.

## 2 · Aplicar, de a una operación

Ejecutá las operaciones en este orden: **agregar cajas → corregir cajas →
conectar → specs → (quitar, sólo lo aprobado)**. Conectar después de agregar
evita relaciones colgando de una caja que todavía no existe.

### Reemplazar la vista entera: sólo como último recurso

\`set_view_graph\` y \`export_as_view\` con \`replace: true\` reemplazan el contenido
de la pestaña. Úsalos sólo si el cambio es una reestructuración completa que el
humano pidió. Están protegidos: si el grafo entrante **pierde** elementos o
relaciones, la herramienta lo rechaza con la lista exacta y no aplica nada.

- Si la lista te sorprende, tu grafo está incompleto: agregá lo que falta.
- Si quitar esas cosas es lo aprobado, reintentá con \`allowRemovals: true\`.
- **Nunca** pongas \`allowRemovals: true\` "por las dudas": es firmar que se borra.

## 3 · Verificar (siempre)

Volvé a llamar **\`get_view\`** y compará con la línea base:

- elementos = antes + agregados − quitados aprobados;
- relaciones = antes + conectadas − quitadas aprobadas;
- cada relación que existía antes sigue estando (mismos extremos).

Si un número no cierra, **pará y decilo**: qué esperabas, qué hay. No intentes
"arreglarlo" recreando cosas.

## 4 · Cerrar

Resumí en una tabla corta qué cambió (agregado / corregido / conectado / quitado)
y el conteo antes → después. Si quedaron descripciones pobres o cajas sin fuente,
listalas como pendientes en vez de inventarlas.

## Conexión

Si \`get_app_state\` no responde, la app no está conectada: pedile al humano que
active Ajustes → Servidor MCP y que registre \`http://127.0.0.1:7331/mcp\` en su
cliente MCP.
`,
  },
  "contexto-para-codigo": {
    "SKILL.md": `---
name: contexto-para-codigo
description: Usa Processflow Architect como CONTEXTO de ingeniería para un agente de código, vía el MCP processflow-architect. Antes de programar, lee la ficha de los componentes que vas a tocar (descripción, spec, criterios, adjuntos, vecinos, dónde vive); al terminar, escribe de vuelta lo que el código decidió — fuente en el código, repo, estado de la spec, preguntas abiertas — sin dañar el diagrama. Úsalo cuando vayas a implementar, modificar o revisar código de un sistema modelado en Processflow, o cuando el usuario pida "leé el contexto en Processflow", "implementá según la spec del componente", "dejá documentado en Processflow lo que hiciste" o "sincronizá el diagrama con el código".
---

# Processflow como contexto para agentes de código

Processflow es la **memoria de diseño** del sistema: qué componentes hay, qué
hace cada uno, con quién habla, qué contrato cumple y por qué. Varios agentes
leen y escriben ese contexto. Para que siga sirviendo:

- **Leer antes de escribir código.** La spec y los adjuntos del componente son el
  contrato; no lo reconstruyas de memoria ni del código viejo.
- **Escribir de vuelta lo que el código decidió**, en el lugar donde el próximo
  agente lo va a buscar —no en un comentario perdido ni en el chat.
- **No dañar.** Toda escritura es puntual (ver el skill \`actualizar-diagrama\`):
  nada de borrar y recrear, nada de reemplazar vistas.

Arnés: \`ubicar → leer → implementar → escribir de vuelta → verificar\`.

## 0 · Ubicar el componente

1. **\`get_app_state\`** — proyecto activo y vistas. Si el proyecto no es el del
   repo en el que trabajás, decilo y pedí que lo abran: no escribas en otro.
2. **\`list_views\`** y **\`get_view\`** de la vista de arquitectura (C4 de
   contenedores o componentes): qué cajas hay y cómo se conectan.
3. Identificá la(s) caja(s) que tu tarea toca. Si el código ya está mapeado, la
   **fuente** o el metadato **\`repo\`** de la caja apuntan a él
   (\`pagos/api.ts:12\`, \`https://github.com/acme/pagos\`).

## 1 · Leer el contexto (antes de programar)

Por cada caja que vas a tocar, **\`get_view_element\`** con su nombre. Trae en una
llamada:

| Sección | Para qué te sirve |
|---|---|
| Descripción | la responsabilidad del componente: qué NO debería hacer tu cambio |
| Fuente | de dónde salió (documento o código): leela si tu tarea la contradice |
| Metadatos | dónde vive (\`repo\`, \`puerto\`, \`owner\`) |
| **Spec** | pasos (entradas/salidas con escenarios Given/When/Then), requisitos \`FR-00N\`, criterios \`SC-00N\`, entidades, casos límite y lo marcado \`needsClarification\` |
| Adjuntos | contratos (OpenAPI, esquemas, ejemplos): leelos, son la verdad del contrato |
| Vecinos | quién llama a este componente y a quién llama: tu cambio no puede romperlos |

- Los **adjuntos** se leen importando la vista: \`get_view\` con \`importAs: true\`
  devuelve un \`diagramId\`; con él, \`list_element_docs\` y \`read_element_doc\` (o
  \`search_docs\` para buscar dentro). Borrá la copia con \`delete_diagram\` al
  terminar.
- Decisiones de arquitectura (ADR, drivers, riesgos): **\`list_artifacts\`** y
  **\`get_artifact\`**.
- Lo marcado **\`needsClarification\`** NO se resuelve inventando: preguntá al
  humano antes de implementar esa parte.

Resumí al humano, antes de tocar código, el contrato que vas a cumplir: los
requisitos y criterios que aplican y los vecinos afectados.

## 2 · Implementar

Programá contra la spec. Cada criterio \`SC-00N\` debería poder verificarse con
una prueba; cada escenario Given/When/Then es un caso de prueba natural.

## 3 · Escribir de vuelta (lo que el próximo agente necesita)

Con aprobación del humano, y sólo sobre las cajas que tocaste:

1. **Dónde vive** — \`update_view_element\` con:
   - \`source\`: el punto de entrada en el código (\`pagos/api.ts:12\`). Es una
     PROPIEDAD de la caja; nunca la pegues en la descripción.
   - \`metadata\` por clave, según el tipo de la caja: un servicio \`repo\`,
     \`puerto\`, \`endpoint\`; una base de datos \`puerto\`, \`motor\`, \`esquema\` (no
     tiene \`repo\`); cualquiera \`owner\` (las demás claves se conservan).
   - \`tags\` con las tecnologías que el código usa de verdad (\`Node 20\`,
     \`PostgreSQL 16\`): el icono de la caja sale de ahí.
2. **Qué hace, si cambió** — \`update_view_element\` con una \`description\` de 1 a
   3 frases: qué es, qué recibe o produce y por qué existe. Si la responsabilidad
   no cambió, no la toques.
3. **El contrato** — \`set_view_element_spec\` con **\`merge: true\`**:
   - requisitos y criterios que el código ahora cumple o que descubriste;
   - casos límite que encontraste al programar;
   - lo que quedó sin decidir, con \`needsClarification: true\`;
   - **estado**: si la spec estaba \`aprobada\` y la implementaste tal cual, dejala
     \`aprobada\`; si tuviste que desviarte, pasala a \`revision\` y decí por qué.
     Nunca la apruebes vos: aprobar es del humano.
4. **Componentes nuevos** — si tu cambio creó un componente o una integración
   que el diagrama no tiene, seguí el skill \`actualizar-diagrama\`:
   \`add_view_element\` (con \`description\` y \`source\`) y \`add_view_edge\` con
   etiqueta. No reorganices la vista.

## 4 · Verificar

\`get_view_element\` sobre cada caja que escribiste: la fuente, los metadatos y la
spec tienen que decir lo que querías, y sus vecinos tienen que seguir siendo los
mismos. Cerrá con una tabla «caja → qué quedó escrito».

## Conexión

Si \`get_app_state\` no responde, la app no está conectada: pedile al humano que
active Ajustes → Servidor MCP y que registre \`http://127.0.0.1:7331/mcp\` en su
cliente MCP.
`,
  },
};
// <<<SKILLS_CONTENT_END>>>

/** Descripción de cada skill entregable (el contenido viene del bloque generado). */
const SKILL_SUMMARIES: Record<string, string> = {
  "documento-a-processflow":
    "Convierte un documento de negocio (PDF, PRD, presentación) en un PORTAFOLIO de diagramas trazados a la fuente: ingesta del estado de la app, extracción con cita, una ronda de ambigüedades, validación de calidad y paquete de revisión antes de exportar.",
  "disenar-diagrama":
    "Diseña UN diagrama (DDD, BPMN, C4, UML o MER) con el mismo arnés en versión corta: ingesta, cita de la fuente, ambigüedades registradas, validación de calidad y revisión humana antes de exportar.",
  "pulir-elemento":
    "Pule UNA caja —la abierta en la ficha o la que se nombre—: lee su ficha entera (get_focused_element / get_view_element), propone una spec que un agente de código pueda implementar y probar, espera aprobación y la escribe donde el humano la ve (set_view_element_spec). No diseña ni exporta.",
  "actualizar-diagrama":
    "Actualiza una vista EXISTENTE sin dañar lo que el humano dibujó: lee, planea operaciones puntuales (update_view_element, add_view_edge…), nunca borra y recrea, verifica antes y después que no se perdió ninguna relación y sólo quita lo aprobado.",
  "contexto-para-codigo":
    "Processflow como contexto de ingeniería para agentes de código: antes de programar lee la ficha del componente (get_view_element: spec, adjuntos, vecinos, dónde vive); al terminar escribe de vuelta fuente, repo, estado de la spec y preguntas abiertas, sin dañar el diagrama.",
};

/**
 * Orden de entrega: primero el flujo completo, luego el puntual, luego el de una
 * caja, y al final los que trabajan sobre lo que ya existe.
 */
export const SKILL_IDS = [
  "documento-a-processflow",
  "disenar-diagrama",
  "pulir-elemento",
  "actualizar-diagrama",
  "contexto-para-codigo",
] as const;

/** Skills que DISEÑAN diagramas: los únicos obligados a nombrar el arnés completo (ingesta → export). */
export const DESIGN_SKILL_IDS = ["documento-a-processflow", "disenar-diagrama"] as const;

export function listSkills(): SkillDefinition[] {
  return SKILL_IDS.filter((id) => SKILL_CONTENT[id]).map((id) => ({
    id,
    summary: SKILL_SUMMARIES[id] ?? "",
    files: Object.entries(SKILL_CONTENT[id]).map(([path, content]) => ({ path, content })),
  }));
}

export function getSkill(id: string): SkillDefinition | undefined {
  return listSkills().find((s) => s.id === id);
}

/**
 * Ruta de instalación de un skill relativa al proyecto del usuario, en la
 * carpeta que lee su arnés (feature 030; sin arnés, la de Claude Code).
 */
export function skillInstallPath(id: string, file = "SKILL.md", harness: HarnessId = "claude"): string {
  return `${carpetaDeSkills(harness, "project")}/${id}/${file}`;
}

/**
 * Bloque «Configuración activa» que se inyecta en el SKILL.md instalado. Dice el
 * estado REAL del entorno del usuario, para que el agente no adivine transporte
 * ni herramientas.
 */
export function skillConfigBlock(config: SkillConfig): string {
  const lines: string[] = [
    "## Configuración activa (generada al instalar)",
    "",
    config.transport === "http"
      ? `- **Transporte:** HTTP — la app está conectada en \`${config.url ?? "http://127.0.0.1:7331/mcp"}\`. \`export_to_app\` carga el diagrama DIRECTO en el lienzo.`
      : "- **Transporte:** stdio (modo repo) — `export_to_app` escribe un `.json` que el usuario importa con «Importar diagrama». No hay vistas ni estado de app.",
  ];
  if (config.workspace) lines.push(`- **Workspace del servidor:** \`${config.workspace}\``);
  if (config.tools?.length) {
    lines.push(`- **Herramientas disponibles:** ${config.tools.join(", ")}.`);
    const faltan = [
      "get_app_state",
      "export_as_view",
      "review_diagram",
      // Lectura de la app: existen sólo en el modo app. Un skill que las
      // mencione en stdio manda al agente a intentar algo que no está.
      "list_artifacts",
      "get_artifact",
      "list_views",
      "get_view",
      "get_view_image",
      // Feature 029: ver la ventana y señalar con el cursor sólo existen con la app.
      "get_screen",
      "point_at",
    ].filter(
      (t) => !config.tools!.includes(t)
    );
    if (faltan.length) {
      lines.push(
        `- **No disponibles aquí:** ${faltan.join(", ")} — omite los pasos del arnés que dependen de ellas y dilo al usuario en vez de intentarlas.`
      );
    }
  }
  if (config.defaultNotation) {
    lines.push(
      `- **Notación por defecto:** \`${config.defaultNotation}\` (sólo cuando el usuario no declara intención).`
    );
  }
  if (config.maxNodes) {
    lines.push(`- **Tamaño legible por vista:** ~${config.maxNodes} elementos; más allá, corta con \`suggest_views\`.`);
  }
  if (config.viewsLimit) {
    lines.push(`- **Cupo de vistas por proyecto:** ${config.viewsLimit}.`);
  }
  return lines.join("\n");
}

/**
 * Archivos del skill listos para escribir en disco, con la configuración
 * inyectada justo después del frontmatter del `SKILL.md` (así es lo primero que
 * el agente lee, antes del arnés). Sin `config`, el skill se entrega tal cual.
 */
export function renderSkillFiles(id: string, config?: SkillConfig): SkillFile[] {
  const skill = getSkill(id);
  if (!skill) throw new Error(`No existe el skill "${id}". Disponibles: ${SKILL_IDS.join(", ")}.`);
  if (!config) return skill.files;

  const block = skillConfigBlock(config);
  return skill.files.map((f) => {
    if (f.path !== "SKILL.md") return f;
    // El frontmatter YAML termina en el segundo `---` a principio de línea.
    const end = f.content.indexOf("\n---\n", 3);
    if (end === -1) return { ...f, content: `${block}\n\n${f.content}` };
    const head = f.content.slice(0, end + 5);
    const body = f.content.slice(end + 5);
    return { ...f, content: `${head}\n${block}\n${body}` };
  });
}

// --- Compatibilidad con la guía /mcp (descarga del skill principal) ----------

export const SKILL_NAME = "documento-a-processflow";
export const SKILL_INSTALL_PATH = skillInstallPath(SKILL_NAME);
export const SKILL_EXAMPLES_PATH = "references/ejemplos.md";
export const SKILL_MD = SKILL_CONTENT[SKILL_NAME]?.["SKILL.md"] ?? "";
export const SKILL_EXAMPLES_MD = SKILL_CONTENT[SKILL_NAME]?.[SKILL_EXAMPLES_PATH] ?? "";
