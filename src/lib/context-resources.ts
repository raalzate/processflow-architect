/**
 * @fileOverview Contexto de referencia en disco, por proyecto (PURO).
 *
 * El contexto son carpetas y archivos de ESTA máquina, no copias subidas: el
 * agente lee lo que hay hoy en el repo. Es SELECTIVO: estar en la lista no mete
 * nada en ningún prompt; entra sólo cuando el humano lo llama (con `@` o desde el
 * botón de contexto), y de una carpeta se leen los archivos que tienen que ver
 * con el pedido, no todos.
 *
 * La lista vive en localStorage y no en el proyecto por lo mismo que la ruta base
 * (`source-base.ts`): `/Users/ana/repo` no existe en la máquina de un compañero.
 * Lo que toca el disco está en `main/services/context-files.ts`.
 */

import { plano } from "./mcp/tipo-notacion";
import { deRegistro } from "./registro";
import { leerRutaBase, normalizarRutaBase } from "./source-base";

export interface RecursoContexto {
  ruta: string;
  tipo: "carpeta" | "archivo";
}

/** Lo que devuelve el host al leer recursos. Un PDF viaja en base64: el texto lo saca el renderer. */
export interface ArchivoLeido {
  name: string;
  text?: string;
  pdfBase64?: string;
}

export interface LecturaContexto {
  archivos: ArchivoLeido[];
  /** Lo que no se pudo leer, dicho para el humano. */
  avisos: string[];
}

/** localStorage: `{ [projectId]: RecursoContexto[] }`. */
export const CONTEXT_PATHS_KEY = "context_paths_by_project";
/** Carpetas que el chat de la ficha recordaba aparte (#460): se heredan una vez. */
const CARPETAS_ANTERIORES_KEY = "agent_cli_dirs";

/** Tope de caracteres leídos por pedido: un motor de nube o CLI, y el modelo local. */
export const TOPE_CONTEXTO = 40_000;
export const TOPE_CONTEXTO_LOCAL = 12_000;
/** Tope de un solo archivo: uno enorme no deja afuera a los demás. */
export const TOPE_POR_ARCHIVO = 12_000;

const esRecurso = (x: unknown): x is RecursoContexto => {
  const r = x as Partial<RecursoContexto> | null;
  return !!r && typeof r.ruta === "string" && !!r.ruta && (r.tipo === "carpeta" || r.tipo === "archivo");
};

function leerJson(storage: Pick<Storage, "getItem">, clave: string): unknown {
  try {
    return JSON.parse(storage.getItem(clave) || "null");
  } catch {
    return null;
  }
}

function leerMapa(storage: Pick<Storage, "getItem">): Record<string, unknown> {
  const v = leerJson(storage, CONTEXT_PATHS_KEY);
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export const mismaRuta = (a: string, b: string): boolean => normalizarRutaBase(a) === normalizarRutaBase(b);

/** Suma recursos sin repetir rutas. */
export function sumarRecursos(actuales: RecursoContexto[], nuevos: RecursoContexto[]): RecursoContexto[] {
  const salida = [...actuales];
  for (const n of nuevos) {
    // Se guarda tal cual la dio el selector (es la que el host autoriza); la barra
    // final sólo se ignora al comparar.
    if (n.ruta.trim() && !salida.some((r) => mismaRuta(r.ruta, n.ruta))) salida.push({ ruta: n.ruta, tipo: n.tipo });
  }
  return salida;
}

/**
 * Los recursos de un proyecto. Uno que nunca guardó los suyos hereda lo que ya
 * había configurado por separado: su ruta base y las carpetas del chat de la ficha.
 */
export function leerRecursos(
  storage: Pick<Storage, "getItem">,
  projectId: string | null | undefined
): RecursoContexto[] {
  if (!projectId) return [];
  const propios = deRegistro(leerMapa(storage), projectId);
  if (Array.isArray(propios)) return sumarRecursos([], propios.filter(esRecurso));
  const base = leerRutaBase(storage, projectId);
  const anteriores = leerJson(storage, CARPETAS_ANTERIORES_KEY);
  const carpetas = [
    ...(base ? [base] : []),
    ...(Array.isArray(anteriores) ? anteriores.filter((x): x is string => typeof x === "string") : []),
  ];
  return sumarRecursos([], carpetas.map((ruta) => ({ ruta, tipo: "carpeta" as const })));
}

export function guardarRecursos(
  storage: Pick<Storage, "getItem" | "setItem">,
  projectId: string,
  recursos: RecursoContexto[]
): void {
  storage.setItem(CONTEXT_PATHS_KEY, JSON.stringify({ ...leerMapa(storage), [projectId]: recursos }));
}

/** Último tramo de la ruta: lo que se muestra en la etiqueta. */
export const nombreRecurso = (ruta: string): string => ruta.split(/[\\/]/).filter(Boolean).pop() ?? ruta;

/** La ruta base sólo llega al agente si el humano llamó a esa carpeta. */
export const rutaBaseLlamada = (base: string | undefined, llamadas: readonly string[]): string | undefined =>
  base && llamadas.some((r) => mismaRuta(r, base)) ? base : undefined;

/** ¿El texto termina en una `@` recién escrita? Un correo («ana@») no cuenta. */
export const abreMencion = (texto: string): boolean => /(^|\s)@$/.test(texto);

// --- Qué se lee de una carpeta ---

const CARPETAS_IGNORADAS = new Set([
  "node_modules", "dist", "build", "out", "coverage", "target", "vendor", "venv", "__pycache__", "graphify-out",
]);
const EXTENSIONES_TEXTO =
  /\.(txt|md|mdx|markdown|rst|adoc|csv|tsv|json|ya?ml|toml|xml|html?|css|scss|sql|graphql|proto|prisma|tf|puml|mmd|feature|[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|kts|scala|cs|fs|php|swift|dart|c|h|cc|cpp|hpp|sh|ps1|gradle|properties|ini|conf)$/i;
const SENSIBLE = /(^\.env|^id_(rsa|dsa|ecdsa|ed25519)|^(credentials?|secrets?)(\.|$)|\.(pem|key|p12|pfx|jks|keystore|tfvars)$)/i;

export const esPdf = (nombre: string): boolean => /\.pdf$/i.test(nombre);

/** Carpetas que no se recorren: derivadas, de dependencias u ocultas. */
export const carpetaIgnorada = (nombre: string): boolean =>
  nombre.startsWith(".") || CARPETAS_IGNORADAS.has(nombre.toLowerCase());

/**
 * ¿Se lee este archivo al recorrer una carpeta? Los que guardan secretos quedan
 * afuera siempre: lo leído puede viajar a un proveedor de nube.
 */
export const archivoLegible = (nombre: string): boolean =>
  !nombre.startsWith(".") &&
  !SENSIBLE.test(nombre) &&
  (EXTENSIONES_TEXTO.test(nombre) || esPdf(nombre) || /^(dockerfile|makefile)$/i.test(nombre));

/** Palabras del pedido que sirven para buscar: sin acentos, sin las cortas, sin repetir. */
export function terminosDe(pedido: string): string[] {
  const palabras = plano(pedido.replace(/([a-z0-9])([A-Z])/g, "$1 $2"))
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 4);
  return [...new Set(palabras)];
}

/** Cuánto tiene que ver un archivo con el pedido: la ruta pesa más que el contenido. */
export function puntajeDeArchivo(terminos: string[], ruta: string, texto = ""): number {
  const r = plano(ruta);
  const t = plano(texto);
  return terminos.reduce((suma, p) => suma + (r.includes(p) ? 5 : 0) + Math.min(t.split(p).length - 1, 4), 0);
}

/**
 * Los archivos de una carpeta que entran al prompt, del más relevante al menos,
 * hasta el tope. Si nada coincide queda el README, que dice de qué trata.
 */
export function elegirArchivos(
  pedido: string,
  archivos: { ruta: string; texto: string }[],
  tope: number
): { ruta: string; texto: string }[] {
  const terminos = terminosDe(pedido);
  const puntuados = archivos
    .map((a) => ({ a, p: puntajeDeArchivo(terminos, a.ruta, a.texto) }))
    .filter((x) => x.p > 0 && x.a.texto.trim())
    .sort((x, y) => y.p - x.p || x.a.ruta.localeCompare(y.a.ruta))
    .map((x) => x.a);
  const candidatos = puntuados.length ? puntuados : archivos.filter((a) => /^readme(\.\w+)?$/i.test(a.ruta)).slice(0, 1);
  const salida: { ruta: string; texto: string }[] = [];
  let resto = tope;
  for (const a of candidatos) {
    if (resto < 200) break;
    const texto = recortar(a.texto, Math.min(resto, TOPE_POR_ARCHIVO));
    salida.push({ ruta: a.ruta, texto });
    resto -= texto.length;
  }
  return salida;
}

export const recortar = (texto: string, tope: number): string =>
  texto.length <= tope ? texto : `${texto.slice(0, tope).trimEnd()}\n…(recortado: el archivo sigue)`;
