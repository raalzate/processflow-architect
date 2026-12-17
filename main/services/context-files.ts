/**
 * @fileOverview Lee las carpetas y archivos del contexto de referencia (proceso main).
 *
 * El renderer pide rutas, pero sólo valen las que salieron del selector nativo
 * (`agent-cli-dirs.ts`, #462): un `localStorage` manipulado no puede pedir `~`.
 * De una carpeta se devuelve el índice y los archivos que tienen que ver con el
 * pedido; qué se elige lo decide `src/lib/context-resources.ts`.
 */

import { promises as fsp } from "node:fs";
import path from "node:path";
import {
  TOPE_CONTEXTO,
  TOPE_POR_ARCHIVO,
  archivoLegible,
  carpetaIgnorada,
  elegirArchivos,
  esPdf,
  nombreRecurso,
  puntajeDeArchivo,
  recortar,
  terminosDe,
  type ArchivoLeido,
  type LecturaContexto,
} from "../../src/lib/context-resources";

const MAX_ARCHIVOS = 3000;
const MAX_BYTES_TEXTO = 256 * 1024;
const MAX_BYTES_PDF = 20 * 1024 * 1024;
/** Lo que se abre de una carpeta para puntuar: un monorepo no congela la app. */
const MAX_BYTES_CARPETA = 20 * 1024 * 1024;
const MAX_PDF_POR_CARPETA = 3;
const MAX_INDICE = 150;

/** Rutas relativas (con `/`) de lo legible. Los enlaces simbólicos no se siguen: podrían salir de la carpeta. */
async function recorrer(raiz: string): Promise<string[]> {
  const salida: string[] = [];
  const pendientes = [""];
  while (pendientes.length && salida.length < MAX_ARCHIVOS) {
    const rel = pendientes.shift() as string;
    const entradas = await fsp.readdir(path.join(raiz, rel), { withFileTypes: true }).catch((e) => {
      if (!rel) throw e; // la raíz tiene que poder leerse; una subcarpeta sin permiso se saltea
      return [];
    });
    for (const e of entradas.sort((a, b) => a.name.localeCompare(b.name))) {
      const hijo = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && !carpetaIgnorada(e.name)) pendientes.push(hijo);
      else if (e.isFile() && archivoLegible(e.name) && salida.length < MAX_ARCHIVOS) salida.push(hijo);
    }
  }
  return salida;
}

async function leerCarpeta(raiz: string, pedido: string, tope: number): Promise<ArchivoLeido[]> {
  const nombre = nombreRecurso(raiz);
  const rutas = await recorrer(raiz);
  const terminos = terminosDe(pedido);
  const textos: { ruta: string; texto: string }[] = [];
  const pdfs: ArchivoLeido[] = [];
  let bytes = 0;
  for (const ruta of rutas) {
    const abs = path.join(raiz, ruta);
    try {
      const { size } = await fsp.stat(abs);
      if (esPdf(ruta)) {
        if (pdfs.length < MAX_PDF_POR_CARPETA && size <= MAX_BYTES_PDF && puntajeDeArchivo(terminos, ruta) > 0) {
          pdfs.push({ name: `${nombre}/${ruta}`, pdfBase64: (await fsp.readFile(abs)).toString("base64") });
        }
      } else if (size <= MAX_BYTES_TEXTO && bytes + size <= MAX_BYTES_CARPETA) {
        bytes += size;
        textos.push({ ruta, texto: await fsp.readFile(abs, "utf8") });
      }
    } catch {
      /* se borró o no hay permiso: el resto de la carpeta sigue sirviendo */
    }
  }
  const indice = rutas.slice(0, MAX_INDICE).join("\n") + (rutas.length > MAX_INDICE ? `\n…y ${rutas.length - MAX_INDICE} más` : "");
  const indiceCorto = recortar(indice || "(sin archivos legibles)", Math.floor(tope / 4));
  return [
    { name: `${nombre} (índice de la carpeta)`, text: indiceCorto },
    ...elegirArchivos(pedido, textos, tope - indiceCorto.length).map((a) => ({ name: `${nombre}/${a.ruta}`, text: a.texto })),
    ...pdfs,
  ];
}

async function leerArchivo(ruta: string, tope: number): Promise<ArchivoLeido> {
  const name = nombreRecurso(ruta);
  const { size } = await fsp.stat(ruta);
  if (size > MAX_BYTES_PDF) throw new Error("pesa más de 20 MB");
  const datos = await fsp.readFile(ruta);
  if (esPdf(ruta)) return { name, pdfBase64: datos.toString("base64") };
  if (datos.subarray(0, 8000).includes(0)) throw new Error("no es un archivo de texto ni un PDF");
  return { name, text: recortar(datos.toString("utf8"), Math.min(tope, TOPE_POR_ARCHIVO)) };
}

/** Lee lo que el humano llamó. Lo que falla se avisa; lo demás llega igual. */
export async function leerContexto(
  rutas: unknown,
  pedido: unknown,
  tope: unknown,
  permitidas: ReadonlySet<string>
): Promise<LecturaContexto> {
  const pedidas = Array.isArray(rutas) ? rutas.filter((r): r is string => typeof r === "string").slice(0, 20) : [];
  const total = typeof tope === "number" && tope > 0 ? Math.min(tope, TOPE_CONTEXTO) : TOPE_CONTEXTO;
  const cupo = Math.floor(total / Math.max(pedidas.length, 1));
  const texto = typeof pedido === "string" ? pedido : "";
  const salida: LecturaContexto = { archivos: [], avisos: [] };
  for (const ruta of pedidas) {
    if (!permitidas.has(ruta)) {
      salida.avisos.push(`«${ruta}» no se eligió desde el selector de la app: quitala del contexto y volvé a agregarla.`);
      continue;
    }
    try {
      if ((await fsp.stat(ruta)).isDirectory()) salida.archivos.push(...(await leerCarpeta(ruta, texto, cupo)));
      else salida.archivos.push(await leerArchivo(ruta, cupo));
    } catch (e: any) {
      const motivo = e?.code === "ENOENT" ? "ya no está en esa ubicación" : e?.message ?? String(e);
      salida.avisos.push(`No pude leer «${ruta}»: ${motivo}.`);
    }
  }
  return salida;
}
