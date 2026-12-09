/**
 * @fileOverview En qué MODO se atiende el pedido (PURO). Feature 015, T7 (#343).
 *
 * El constructor tenía un solo modo —un ReAct que encadena llamadas MCP— y con
 * el motor local eso no alcanza para crear un diagrama: 63 pasos y el lienzo
 * vacío (#332). Ahora hay dos, y cuál corresponde lo decide el PEDIDO:
 *
 *  - `creativo`: «hacéme un diagrama de X», «completá esto». Una inferencia
 *    devuelve el diagrama entero en Mermaid.
 *  - `editor`: «agregá X», «invertí esa flecha», «borrá Y». El arnés resuelve
 *    los argumentos con consultas deterministas y llama UNA herramienta.
 *  - `consulta`: «¿para qué dos ALB?», «explicame el diagrama», «hola». Quiere
 *    una RESPUESTA: se contesta conversando y el lienzo no se toca (#800).
 *  - `refinar`: «para esa vista usar ECS con Fargate», «mejor con Postgres»,
 *    «no, que la base sea Aurora». Retroalimentación sobre lo que YA está
 *    dibujado: la vista se rehace a partir del diagrama actual, la conversación
 *    y la corrección, conservando lo que no se pidió cambiar (#806).
 *  - `ambiguo`: la frase sola no alcanza («¿y si agregamos una caché?», «el
 *    servicio hace demasiadas cosas»). Las reglas NO adivinan: lo desempata el
 *    modelo (`intentTask`) y, si tampoco decide, se pregunta con opciones.
 *
 * Primero lo clasifica el CÓDIGO: la mayoría de los pedidos se resuelve por su
 * forma, sin gastar una inferencia. El orden de las señales es de la más segura
 * a la más floja —saludo, cortesía, verbo de explicación, duda, interrogativo,
 * signo de pregunta, sujeto al frente, y recién al final el verbo de acción—
 * porque el error caro es UNO: escribir sobre el lienzo cuando sólo se preguntó.
 * `__tests__/intent-bank.ts` es el banco que mide esto en el gate.
 */

import { plano } from "../mcp/tipo-notacion";

export type ModoConstructor = "creativo" | "editor" | "consulta" | "refinar" | "ambiguo";

/** Qué quiere hacerse con el modelo (sólo tiene sentido en modo editor). */
export type AccionEditor = "crear" | "modificar" | "reemplazar" | "eliminar";

/** Lo que el arnés sabe de la vista en curso cuando llega el pedido. */
export interface ResumenVista {
  /** Cuántos elementos tiene hoy (0 = vista vacía). */
  elementos: number;
  /** Tipos de la notación de la vista, para reconocerlos en el pedido. */
  tipos?: string[];
  nombre?: string;
}

export interface Intencion {
  modo: ModoConstructor;
  accion?: AccionEditor;
  /** Lo que el pedido nombra: la caja, su tipo, o los dos extremos de una relación. */
  objetivo?: { nombre?: string; tipo?: string; desde?: string; hasta?: string };
  /** Por qué se eligió este modo. Va a la traza: el humano ve qué se decidió y con qué. */
  motivo: string;
}

/**
 * Los verbos se reconocen por su RAÍZ, no por su forma. En el chat conviven el
 * imperativo rioplatense y el peninsular —«agregá» y «agrega», «invertí» e
 * «invierte»— y una lista de formas conjugadas deja afuera la mitad de los
 * pedidos reales: «añadí una caja» caía en «ambiguo» y el agente preguntaba lo
 * que el humano ya había dicho.
 */
const CREATIVO = [
  "crea", "hac", "haz", "gener", "model", "disen", "dibuj", "arm",
  "complet", "enriquec", "esboz", "propon",
];

/** Raíces que piden UN cambio sobre lo que ya está. */
const EDITOR: { verbos: string[]; accion: AccionEditor }[] = [
  { verbos: ["agreg", "anad", "sum", "pon", "conect", "relacion", "incorpor", "inclu"], accion: "crear" },
  { verbos: ["cambi", "renombr", "correg", "corrig", "invert", "inviert", "edit", "actualiz", "mov", "ajust"], accion: "modificar" },
  { verbos: ["reemplaz", "sustitu"], accion: "reemplazar" },
  { verbos: ["borr", "elimin", "quit", "sac"], accion: "eliminar" },
];

/** Palabras que dicen «un diagrama entero», no «una caja». */
const TODO_EL_DIAGRAMA = ["diagrama", "modelo", "ejemplo", "arquitectura", "vista completa", "todo el"];

/** Palabras que dicen «una pieza»: una caja, una flecha. */
const UNA_PIEZA = ["elemento", "caja", "nodo", "flecha", "relacion", "arista", "conexion", "contenedor"];

const contiene = (texto: string, palabras: string[]) =>
  palabras.some((p) => new RegExp(`(^|[^a-z0-9])${p}([^a-z0-9]|$)`).test(texto));

/**
 * El primer verbo del pedido gana. Barrer todo el texto buscando raíces era
 * confundir el sustantivo con la acción: «eliminá la RELACIÓN entre A y B»
 * caía en «crear» porque «relacion» es raíz de «relacionar».
 */
function primerVerbo<T>(texto: string, grupos: { raices: string[]; valor: T }[]): T | undefined {
  for (const palabra of texto.split(/[^a-z0-9]+/)) {
    if (!palabra) continue;
    const g = grupos.find((x) => x.raices.some((r) => palabra.startsWith(r)));
    if (g) return g.valor;
  }
  return undefined;
}

/** Determinantes y sustantivos de relleno: «borrá EL Servicio» nombra a Servicio. */
const RELLENO = /^(el|la|los|las|un|una|unos|unas|al|del|de|ese|esa|este|esta|mi|nuestro)\b/i;
const COSAS = /^(elemento|caja|nodo|contenedor|relacion|relación|flecha|arista|conexion|conexión|vista|diagrama)s?\b/i;

/**
 * El nombre que el pedido señala. Tres caminos, del más explícito al más
 * flojo: entre comillas, tras «llamado», o lo que queda después del verbo una
 * vez sacados los artículos y las palabras de relleno («borrá el Servicio»).
 *
 * El último es una conjetura, y por eso quien la usa la verifica contra el
 * grafo (`planEditorCall`): un nombre que no existe termina en una pregunta con
 * opciones, nunca en un borrado a ciegas.
 */
function nombreDelPedido(mensaje: string): string | undefined {
  const comillas = /["«“']([^"»”']{2,60})["»”']/.exec(mensaje);
  if (comillas) return comillas[1].trim();
  const llamado = /\bllamad[oa]s?\s+(.{2,60}?)\s*$/i.exec(mensaje);
  if (llamado) return llamado[1].trim().replace(/[.,;]$/, "");

  let resto = mensaje.trim().replace(/[.!?]+$/, "").split(/\s+/).slice(1).join(" ");
  for (let i = 0; i < 3 && resto; i++) {
    const antes = resto;
    resto = resto.replace(RELLENO, "").trim();
    resto = resto.replace(COSAS, "").trim();
    if (resto === antes) break;
  }
  return resto && resto.length <= 60 ? resto : undefined;
}

/** Los dos extremos: «entre A y B», y también «conectá A con B». */
function extremos(mensaje: string): { desde: string; hasta: string } | undefined {
  // La etiqueta dictada («… con "invoca"») no es un extremo: se saca antes.
  const limpio = mensaje
    .replace(/(?:\bcon\s+)?["«“][^"»”]{2,60}["»”]/g, " ")
    .trim()
    .replace(/[.!?]$/, "");
  const entre = /\bentre\s+(.{1,60}?)\s+y\s+(.{1,60}?)\s*$/i.exec(limpio);
  if (entre) return { desde: entre[1].trim(), hasta: entre[2].trim() };
  // «conectá X con Y»: el verbo ya dice que son dos extremos, sin «entre».
  const conecta = /^\s*\S*(?:conect|relacion|un[ií])\S*\s+(.{1,60}?)\s+(?:y|con)\s+(.{1,60}?)\s*$/i.exec(limpio);
  if (conecta) return { desde: conecta[1].trim(), hasta: conecta[2].trim() };
  return undefined;
}

/** El tipo de la notación que el pedido nombra, si nombra alguno. */
function tipoDelPedido(mensaje: string, tipos: string[] | undefined): string | undefined {
  const texto = plano(mensaje);
  // El más largo primero: «Sistema Externo» antes que «Sistema».
  return [...(tipos ?? [])]
    .sort((a, b) => b.length - a.length)
    .find((t) => contiene(texto, [plano(t)]));
}

/**
 * Verbos de RETROALIMENTACIÓN (#806): no nombran una pieza ni piden un diagrama
 * nuevo; dicen con qué rehacer lo que hay («usá Postgres», «migrá a Fargate»,
 * «simplificalo»). Van como palabras enteras y no como raíces: «us» también
 * abre «usuario», y «pas», «paso».
 */
const REFINAR_VERBO =
  /^(usa|usar|use|usemos|usen|utiliza|utilizar|utilice|utilicemos|migra|migrar|migremos|migralo|migrala|pasa|pasar|pasemos|pasalo|pasala|adapta|adaptar|adaptalo|adaptala|mejora|mejorar|mejoralo|mejorala|simplifica|simplificar|simplificalo|simplificala|optimiza|optimizar|optimizalo|optimizala|rehace|rehacer|rehacelo|rehacela|refina|refinar|refinalo|refinala|replantea|replantear|replantealo)$/;
const esRefinar = (palabra: string | undefined) => !!palabra && REFINAR_VERBO.test(palabra);

/** «para esa vista…», «en este diagrama…»: enmarca el pedido en lo que ya está abierto. */
const MARCO_VISTA =
  /^(para|en|sobre)\s+(esa|esta|ese|este)\s+(vista|pestana|diagrama|modelo|diseno|arquitectura|propuesta)\b[\s,:]*/;

/** Preferencia dicha como instrucción: «prefiero Aurora», «con Postgres», «en vez de RDS, Dynamo». */
const PREFERENCIA = /^(prefiero|preferiria|preferimos|con|sin|en\s+vez\s+de|en\s+lugar\s+de)\s+\S/;

/** «que la base sea Postgres», «que use Fargate»: un deseo en subjuntivo, no una pregunta. */
const DESEO = /^que\s+(.+\s)?(sea|sean|use|usen|tenga|tengan|vaya|vayan|quede|queden|este|esten|corra|corran|pase|pasen)\b/;

/** Todas las raíces que piden trabajo sobre el lienzo. */
const ACCION = [...CREATIVO, ...EDITOR.flatMap((e) => e.verbos)];
const esAccion = (palabra: string | undefined) => !!palabra && ACCION.some((r) => palabra.startsWith(r));
const palabras = (texto: string) => texto.split(/[^a-z0-9]+/).filter(Boolean);

/** Saludos y acuses: se contestan; no son un pedido de trabajo. */
const SALUDO = /^(hola+|buenas(\s+(tardes|noches))?|buen\s+dia|buenos\s+dias|che|hey)\b[\s,.!]*/;
const ACUSE = /^(muchas\s+gracias|gracias|ok|okay|okey|dale|perfecto|genial|excelente|listo|joya|barbaro|ayuda|chau|adios|nos\s+vemos)\b/;

/** Muletillas que abren la frase sin cambiar lo que pide: «¿y…?», «entonces…». */
const MULETILLA = /^((y|pero|entonces|o\s+sea|bueno|ah|a\s+ver|ahora|mejor)\b[\s,]*|(si|no|dale|ok|okay|listo|perfecto)\s*,\s*)/;

/**
 * Cortesía: «¿podés agregar…?» tiene forma de pregunta y es un PEDIDO. Lo que
 * sigue a la fórmula es lo que se clasifica.
 */
const CORTESIA =
  /^(por\s+favor[\s,]*)?((me\s+)?(podes|podrias|puedes|podras|pudieras)|quiero\s+que|quisiera\s+que|necesito\s+que|te\s+pido\s+que|me\s+ayudas\s+a|ayudame\s+a|hay\s+que|habria\s+que|tenes\s+que|tienes\s+que|deberias|me)[\s,]+(por\s+favor[\s,]+)?((me|le|nos)\s+)?/;
const POR_FAVOR = /^por\s+favor[\s,]*/;

/**
 * Sugerencias en forma de pregunta: «¿y si agregamos una caché?». Puede ser una
 * consulta («¿conviene?») o un pedido blando («hacelo»): la frase sola no lo dice.
 */
const SUGERENCIA = /^(si|que\s+tal\s+si|por\s+que\s+no|que\s+te\s+parece\s+si|se\s+puede|se\s+podria|podemos|podriamos)\s+((le|lo|la|me|nos)\s+)?/;

/** Verbos que piden una RESPUESTA en texto, no un cambio: explicar, resumir, revisar. */
const EXPLICAR = [
  "explic", "contame", "cuentame", "describ", "resum", "analiz", "revis", "evalu", "compar",
  "justific", "decime", "dime", "opin", "mostrame", "muestrame", "detall", "aclar", "enumer",
];

/** La frase empieza declarando que se quiere entender algo. */
const DUDA =
  /^(no\s+entiendo|no\s+me\s+queda\s+claro|no\s+se\b|tengo\s+una\s+(duda|pregunta|consulta)|una\s+(duda|pregunta|consulta)|pregunta|duda|consulta|quiero\s+(entender|saber)|necesito\s+(entender|saber)|quisiera\s+(entender|saber)|me\s+gustaria\s+saber|me\s+pregunto|que\s+opinas|que\s+te\s+parece)\b/;

/** Interrogativos: abren una pregunta lleven o no el signo. */
const INTERROGATIVO =
  /^(por\s+que|para\s+que|a\s+que|de\s+que|en\s+que|con\s+que|que|cual|cuales|como|cuando|donde|adonde|quien|quienes|cuanto|cuanta|cuantos|cuantas|conviene|convendria|deberia|deberiamos|vale\s+la\s+pena|tiene\s+sentido)\b/;

/** Verbos de estado: con signo de pregunta preguntan cómo ES el modelo («¿hay…?», «¿está bien…?»). */
const ESTADO = /^(hay|es|son|esta|estan|tiene|tienen|existe|existen|falta|faltan|sirve|sirven|alcanza)\b/;

/** «como arquitecto, creá…»: ese «como» presenta un rol, no pregunta. */
const COMO_ROL = /^como\s+[^,?]{1,40},/;

/** «hacelo», «borralos»: la orden apunta a algo dicho ANTES; sin el turno anterior no se sabe a qué. */
const SOLO_PRONOMBRE = /^[a-z]+(lo|la|los|las)$/;

/** Sujeto al frente: «el servicio hace demasiadas cosas» afirma, no ordena. */
const SUJETO = /^(el|la|los|las|este|esta|esto|estos|estas|ese|esa|eso|mi|mis|su|sus|un|una|lo)\b/;

/** Sin acentos y en minúsculas, CONSERVANDO el largo: los índices valen sobre el original NFC. */
const parejo = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Quita del frente lo que case con `patron`, en el original y en su forma pareja a la vez. */
function sinFrente(original: string, patron: RegExp): string {
  const m = patron.exec(parejo(original));
  return m ? original.slice(m[0].length).trimStart() : original;
}

/**
 * Clasifica el pedido. No pregunta al modelo y no mira el diagrama: mira la
 * FORMA de la frase —si pregunta, si pide por favor, si afirma— y recién
 * después el verbo, el tamaño de lo pedido y si hay algo que editar.
 */
export function classifyIntent(entrada: string, resumen: ResumenVista): Intencion {
  let mensaje = (entrada ?? "").normalize("NFC").trim().replace(/^[¿¡\s]+/, "");
  if (!plano(mensaje)) return { modo: "ambiguo", motivo: "El pedido llegó vacío." };
  const pregunta = mensaje.includes("?");
  const consulta = (motivo: string): Intencion => ({ modo: "consulta", motivo });
  const dudoso = (motivo: string): Intencion => ({ modo: "ambiguo", motivo });

  // 1 · Saludo: solo, se contesta; delante de un pedido, se saltea.
  mensaje = sinFrente(mensaje, SALUDO);
  if (!plano(mensaje)) return consulta("Es un saludo: se contesta, no se toca el lienzo.");
  for (let i = 0; i < 2; i++) mensaje = sinFrente(mensaje, MULETILLA).replace(/^[¿¡\s]+/, "");
  // «para esa vista usar…»: el marco dice SOBRE QUÉ; lo que sigue es lo que se clasifica.
  mensaje = sinFrente(mensaje, MARCO_VISTA);
  let base = parejo(mensaje);
  // Retroalimentación sobre lo dibujado (#806). Con la vista vacía no hay qué
  // refinar: lo mismo es pedir el diagrama.
  const refinar = (motivo: string): Intencion =>
    resumen.elementos
      ? { modo: "refinar", motivo }
      : { modo: "creativo", motivo: "Dice con qué armarlo y la vista está vacía: se propone el diagrama." };
  if (ACUSE.test(base) && !palabras(base).some(esAccion)) {
    return consulta("Es un acuse o un pedido de ayuda: se contesta, no se toca el lienzo.");
  }

  // 2 · Sugerencia con una acción adentro: la frase sola no dice si consulta o pide.
  const sugerencia = SUGERENCIA.exec(base);
  if (sugerencia && esAccion(palabras(base.slice(sugerencia[0].length))[0])) {
    return dudoso("Sugiere un cambio en forma de pregunta: puede ser una consulta o un pedido.");
  }

  // 3 · Cortesía: «¿podés agregar…?» es un pedido. Se clasifica lo que sigue.
  let cortes = false;
  const formula = CORTESIA.exec(base);
  if (formula) {
    const sigue = palabras(base.slice(formula[0].length))[0];
    if (esAccion(sigue) || esRefinar(sigue) || EXPLICAR.some((r) => sigue?.startsWith(r))) {
      mensaje = mensaje.slice(formula[0].length).trimStart();
      base = parejo(mensaje);
      cortes = true;
    }
  }
  if (!cortes && POR_FAVOR.test(base)) {
    mensaje = sinFrente(mensaje, POR_FAVOR);
    base = parejo(mensaje);
  }
  const primera = palabras(base)[0];

  // 4 · Pide una respuesta en texto: explicar, resumir, revisar, comparar.
  if (EXPLICAR.some((r) => primera?.startsWith(r))) {
    return consulta("Es una pregunta: pide una explicación sobre el modelo, no un cambio.");
  }
  // 5 · Declara una duda.
  if (DUDA.test(base)) return consulta("Es una pregunta: declara una duda sobre el modelo.");

  // 5b · Un deseo en subjuntivo, sin signo de pregunta: «que la base sea Postgres».
  // Va antes del interrogativo: ese «que» no pregunta nada.
  if (!pregunta && DESEO.test(base)) return refinar("Corrige lo dibujado: dice cómo tiene que quedar.");

  if (!cortes) {
    // 6 · Abre con un interrogativo: pregunta, lleve o no el signo.
    if (INTERROGATIVO.test(base) && !COMO_ROL.test(base)) return consulta("Es una pregunta: abre con un interrogativo.");
    // «¿y con Postgres?», «¿mejor con Aurora?»: propone una alternativa preguntando.
    // Puede querer que se evalúe o que se haga: lo dice el hilo, no la frase (#806).
    if (pregunta && PREFERENCIA.test(base)) {
      return dudoso("Propone una alternativa en forma de pregunta: puede ser una consulta o una corrección.");
    }
    if (pregunta && ESTADO.test(base)) return consulta("Es una pregunta: pregunta cómo es el modelo.");
    // 7 · Lleva signo de pregunta.
    if (pregunta) {
      return palabras(base).some(esAccion)
        ? dudoso("Pregunta, pero nombra una acción: puede ser una consulta o un pedido.")
        : consulta("Es una pregunta: no pide ningún cambio.");
    }
    // 8 · Sujeto al frente: una afirmación sobre el modelo, no una orden.
    if (SUJETO.test(base)) return dudoso("Afirma algo sobre el modelo; no dice qué hacer con eso.");
  }

  // 8b · Retroalimentación con forma de instrucción: «usar ECS con Fargate»,
  // «prefiero Aurora», «con Postgres». Con signo de pregunta sólo vale tras la
  // cortesía («¿podés usar Postgres?»): lo demás ya se fue por arriba.
  if ((cortes || !pregunta) && esRefinar(primera)) {
    return refinar("Corrige lo dibujado: dice con qué rehacerlo, no nombra una pieza suelta.");
  }
  if (!pregunta && !cortes && PREFERENCIA.test(base)) {
    return refinar("Corrige lo dibujado: expresa una preferencia sobre lo que ya está.");
  }

  // 9 · «hacelo»: una orden que sólo se entiende con lo conversado antes.
  const dichas = palabras(base);
  if (dichas.length <= 2 && dichas.some((w) => esAccion(w) && SOLO_PRONOMBRE.test(w))) {
    return dudoso("Remite a lo conversado antes: sin ese contexto no se sabe qué hacer.");
  }
  if (COMO_ROL.test(base)) mensaje = mensaje.slice(mensaje.indexOf(",") + 1).trimStart();

  const texto = plano(mensaje);

  // Un solo barrido con TODOS los verbos: el que aparece primero es el que manda.
  type Verbo = { clase: "editor"; accion: AccionEditor } | { clase: "creativo" };
  const verbo = primerVerbo<Verbo>(texto, [
    ...EDITOR.map((e) => ({ raices: e.verbos, valor: { clase: "editor", accion: e.accion } as Verbo })),
    { raices: CREATIVO, valor: { clase: "creativo" as const } },
  ]);
  const editor = verbo?.clase === "editor" ? { accion: verbo.accion } : undefined;
  const creativo = verbo?.clase === "creativo";
  const pieza = contiene(texto, UNA_PIEZA);
  const entero = contiene(texto, TODO_EL_DIAGRAMA);

  const objetivo = () => {
    const nombre = nombreDelPedido(mensaje);
    const tipo = tipoDelPedido(mensaje, resumen.tipos);
    const ext = extremos(mensaje);
    const o = { ...(nombre ? { nombre } : {}), ...(tipo ? { tipo } : {}), ...(ext ?? {}) };
    return Object.keys(o).length ? o : undefined;
  };

  // «agregá un elemento Persona llamado Cliente»: el verbo manda, aunque diga
  // «diagrama» de paso. Una pieza nombrada nunca es un diagrama entero.
  if (editor && (pieza || !entero || editor.accion !== "crear")) {
    return {
      modo: "editor",
      accion: editor.accion,
      objetivo: objetivo(),
      motivo: `El pedido dice qué cambiar (${editor.accion}) sobre lo que ya está.`,
    };
  }

  if (creativo || (editor?.accion === "crear" && entero)) {
    return {
      modo: "creativo",
      objetivo: objetivo(),
      motivo: resumen.elementos
        ? "Pide un diagrama completo sobre lo que ya hay: se le muestra lo existente en Mermaid."
        : "Pide un diagrama completo y la vista está vacía.",
    };
  }

  // Sin verbo reconocible: preguntar sale más barato que rehacer el diagrama
  // del humano porque se entendió mal (FR-010).
  return {
    modo: "ambiguo",
    objetivo: objetivo(),
    motivo: "El pedido no dice si hay que crear un diagrama o cambiar algo de lo que ya está.",
  };
}

/**
 * Lo que el MODELO entendió cuando las reglas no alcanzaron (`intentTask`).
 * Nunca lanza y nunca inventa: una salida que no se puede leer, o una intención
 * fuera de las conocidas, es «ambiguo» —y ahí se le pregunta al humano—. Aceptar
 * cualquier cosa parecida a «crear» sería volver a escribir por una pregunta.
 */
export function parseIntencion(raw: string): { modo: ModoConstructor; motivo: string } {
  const sinDecidir = { modo: "ambiguo" as const, motivo: "El modelo no pudo decir qué se pide." };
  const json = /\{[\s\S]*\}/.exec(raw ?? "");
  if (!json) return sinDecidir;
  let dato: unknown;
  try {
    dato = JSON.parse(json[0]);
  } catch {
    return sinDecidir;
  }
  const o = dato as { intencion?: unknown; motivo?: unknown };
  const dicho = typeof o?.intencion === "string" ? plano(o.intencion) : "";
  const modo = (["consulta", "creativo", "editor", "refinar"] as const).find((m) => m === dicho);
  if (!modo) return sinDecidir;
  const motivo = typeof o.motivo === "string" && o.motivo.trim() ? o.motivo.trim().slice(0, 200) : "sin motivo";
  return { modo, motivo: `Lo decidió el modelo: ${motivo}` };
}

/** Las salidas que se le ofrecen al humano cuando ni las reglas ni el modelo deciden. */
export function opcionesDeModo(conContenido = false): { id: string; label: string; detalle?: string }[] {
  return [
    { id: "consulta", label: "Sólo responder", detalle: "Te contesto sobre el modelo y no toco nada." },
    // Ajustar sólo tiene sentido si hay algo dibujado (#806).
    ...(conContenido
      ? [{ id: "refinar", label: "Ajustar esta vista con lo que dije", detalle: "Aplico tu corrección sobre lo que ya está; se puede deshacer." }]
      : []),
    { id: "creativo", label: "Proponer el diagrama completo", detalle: "Lo dibujo entero y vos revisás." },
    { id: "editor", label: "Cambiar algo puntual", detalle: "Decime qué elemento o relación toco." },
  ];
}

/** Turnos que acompañan al pedido: el hilo reciente, no el archivo de la conversación. */
export const MAX_TURNOS_PREVIOS = 8;

/**
 * Lo conversado ANTES del pedido en curso, para el modelo. Con `hastaId` (el
 * mensaje del agente que se está respondiendo) corta ahí y saca también el
 * pedido que lo originó: ése viaja aparte, como el mensaje a atender. Los
 * mensajes vacíos —el globo del agente mientras piensa— no son un turno.
 */
export function turnosPrevios(
  mensajes: readonly { id?: string; role: string; content: string }[],
  hastaId?: string
): { role: string; content: string }[] {
  let previos = [...mensajes];
  if (hastaId) {
    const corte = previos.findIndex((m) => m.id === hastaId);
    if (corte >= 0) previos = previos.slice(0, corte);
    if (previos[previos.length - 1]?.role === "user") previos.pop();
  }
  return previos
    .filter((m) => m.content?.trim())
    .slice(-MAX_TURNOS_PREVIOS)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1200) }));
}

/** Dónde va lo que se propone: una pestaña nueva, una vista nombrada, o la activa. */
export type Destino =
  | { kind: "nueva"; nombre: string }
  | { kind: "vista"; nombre: string }
  | { kind: "activa" };

/** El arranque vacío de un nombre de pestaña: «que hable sobre», «de», «con»… */
const ARRANQUE_DE_NOMBRE = /^(que\s+)?(hable|trate|sea|vaya|se\s+trate|explique)?\s*(sobre|de|del|acerca\s+de|para|con)\s+/i;

/** Sin acentos pero SIN recortar (sobre texto NFC): los índices valen sobre el original. */
const sinAcentos = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * El destino, leído del pedido. «una nueva vista / otra pestaña / vista aparte» es una
 * pestaña nueva —el modo creativo publicaba SIEMPRE sobre la vista activa y pedía
 * confirmación para pisar «Modelo» cuando el humano había dicho «nueva» (#431)—;
 * «en la vista Pagos» es esa; lo demás, la activa.
 */
export function destinoDe(entrada: string): Destino {
  // NFC primero: así quitar acentos no cambia el largo y los índices valen sobre el original.
  const mensaje = entrada.normalize("NFC");
  const nueva = /\b(nueva|otra|una)\s+(vista|pestana|tab)\b|\b(vista|pestana)\s+(nueva|aparte|separada)\b/.exec(
    plano(mensaje)
  );
  if (nueva) {
    // El nombre: lo que sigue a «sobre / de / que hable sobre», con el arranque de
    // relleno quitado; si no hay nada, «Propuesta».
    const desde = sinAcentos(mensaje.toLowerCase()).indexOf(nueva[0]) + nueva[0].length;
    const nombre = mensaje
      .slice(desde)
      .replace(/^[\s,:;.-]+/, "")
      // «una vista nueva»: el calificativo que quedó del otro lado no es el nombre.
      .replace(/^(nueva|aparte|separada)\b[\s,:;.-]*/i, "")
      .replace(ARRANQUE_DE_NOMBRE, "")
      .split(/[.\n]/)[0]
      .trim();
    const limpio = nombre ? nombre.charAt(0).toUpperCase() + nombre.slice(1) : "";
    return { kind: "nueva", nombre: (limpio || "Propuesta").slice(0, 40).trim() };
  }
  const enVista = /\ben\s+la\s+(?:vista|pestana)\s+([^,.;\n]+)/i.exec(sinAcentos(mensaje));
  if (enVista) {
    // El nombre se corta del ORIGINAL: «Logística» tiene que llegar con su tilde.
    const fin = enVista.index + enVista[0].length;
    const nombre = mensaje
      .slice(fin - enVista[1].length, fin)
      .trim()
      .replace(/\s+(actual|activa|abierta)$/i, "");
    if (!nombre || /^(actual|activa|abierta)$/i.test(nombre)) return { kind: "activa" };
    return { kind: "vista", nombre };
  }
  return { kind: "activa" };
}

/**
 * Un nombre de pestaña que no choque con las que hay: «Pagos», «Pagos (2)»… Dos
 * pestañas con el mismo nombre no se distinguen en la barra ni por `view`.
 */
export function nombreLibre(nombre: string, existentes: readonly string[]): string {
  const usados = new Set(existentes.map(plano));
  if (!usados.has(plano(nombre))) return nombre;
  for (let n = 2; ; n++) {
    const candidato = `${nombre} (${n})`;
    if (!usados.has(plano(candidato))) return candidato;
  }
}

/**
 * ¿Pide ordenar la GEOMETRÍA del lienzo y no cambiar el modelo? «mejorá los
 * óvalos», «ordená el lienzo», «se enciman las cajas» (#815). Refinar
 * no puede resolverlo (devuelve estructura y la fusión conserva cada posición),
 * así que el Constructor lo atiende con `arrange_view`, sin inferencia.
 */
export function pideDisposicion(mensaje: string): boolean {
  const t = plano(mensaje);
  // Cruces y enredos son el síntoma más común y no nombran un verbo de orden:
  // «se cruzan líneas, evitar eso» iba a refinar y volvía igual (031).
  const SINTOMA = /\b(encim\w*|superpuest\w*|amontonad\w*|desordenad\w*|desorden|apretad\w*|se salen|no caben|se ve(n)? (feo|mal|raro)|cruz\w*|cruce\w*|crucen|enredad\w*|enred\w*|marana)\b/;
  const VERBO = /\b(orden(a|ar|alo|ala|en)?|organiz\w*|acomod\w*|reacomod\w*|aline\w*|distribu\w*|espaci\w*|ajust\w*|mejor\w*|arregl\w*|centr(a|ar)|separ\w*|agrand\w*|achic\w*|optimiz\w*)\b/;
  const GEOMETRIA = /\b(ovalo\w*|elipse\w*|contenedor\w*|cajas?|lineas?|flechas?|disposicion|layout|lienzo|espacio\w*|posicion\w*|tamano\w*|margen\w*|capas?|bandas?|carril\w*|geometri\w*|diseno)\b/;
  if (pideTrazo(mensaje)) return true;
  if (SINTOMA.test(t)) return true;
  // «ordená» / «organizá» sueltos ya hablan del lienzo; los demás verbos necesitan un sustantivo de geometría.
  if (/^\s*(orden(a|ar|alo|ala)|organiz\w*|acomod\w*|reacomod\w*)\b(?!.*\b(en|por) (contexto|agregado|dominio)s?\b)/.test(t)) return true;
  return VERBO.test(t) && GEOMETRIA.test(t) && !/\b(agreg|anad|crea|quita|borra|elimina|renombr)\w*/.test(t);
}

/** El trazo de las relaciones, como el menú Relaciones → Toda la vista. */
export type Trazo = "straight" | "curved" | "orthogonal";

/**
 * ¿Pide un TRAZO para las relaciones? «poné las líneas escalonadas», «usá
 * curvas» (031). Lo atiende el lienzo, sin modelo. `null` si no nombra uno.
 */
export function pideTrazo(mensaje: string): Trazo | null {
  const t = plano(mensaje);
  if (/\b(escalonad\w*|ortogonal\w*|angulo recto|en escalera)\b/.test(t)) return "orthogonal";
  const deLineas = /\b(lineas?|flechas?|relacion\w*|aristas?|conexion\w*|trazos?)\b/.test(t);
  if (/\bcurv\w*/.test(t) && (deLineas || /\bcurvas\b/.test(t))) return "curved";
  if (deLineas && /\b(rectas?|derechas?)\b/.test(t)) return "straight";
  return null;
}
