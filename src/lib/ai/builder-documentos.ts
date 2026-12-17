/**
 * Documentos que el Constructor lee al construir (#822): los ADJUNTOS del turno
 * y el CONTEXTO DE REFERENCIA del proyecto. Antes no le llegaba ninguno: «según
 * el adjunto» se construía sin leer el adjunto.
 *
 * El Constructor nunca corre con el motor local (#666), así que el tope es el de
 * un modelo de nube o un CLI; igual hay tope, porque un PDF entero puede
 * desbordar cualquier ventana y dejar sin lugar al pedido y al diagrama.
 */

export interface DocumentoDeContexto {
  name: string;
  text: string;
  /** `adjunto`: subido en este mensaje. `referencia`: contexto del proyecto. */
  origen: "adjunto" | "referencia";
}

/** Tope total de caracteres de documentos en un prompt del Constructor. */
export const MAX_DOCUMENTOS_CHARS = 40_000;

/**
 * Bloque de documentos listo para el prompt, o "" si no hay nada que leer.
 * Los adjuntos van primero: son lo que el humano señaló para ESTE pedido. El
 * tope se reparte en partes iguales, y lo que un documento no usa pasa al
 * siguiente: uno enorme no deja afuera al glosario.
 */
export function seccionDeDocumentos(
  docs: DocumentoDeContexto[] | undefined,
  maxChars: number = MAX_DOCUMENTOS_CHARS
): string {
  const utiles = (docs ?? [])
    .filter((d) => d.text.trim())
    .sort((a, b) => (a.origen === b.origen ? 0 : a.origen === "adjunto" ? -1 : 1));
  if (!utiles.length) return "";

  let resto = maxChars;
  const bloques = utiles.map((d, i) => {
    const cupo = Math.floor(resto / (utiles.length - i));
    const texto = d.text.trim();
    const cabe = texto.length <= cupo;
    const cuerpo = cabe ? texto : `${texto.slice(0, cupo).trimEnd()}\n…(recortado: el documento sigue)`;
    resto -= Math.min(texto.length, cupo);
    const etiqueta = d.origen === "adjunto" ? "adjunto a este pedido" : "contexto de referencia del proyecto";
    return `### ${d.name} (${etiqueta})\n${cuerpo}`;
  });

  return [
    // Un adjunto es la fuente del pedido; el contexto llamado sólo lo complementa.
    utiles[0].origen === "adjunto"
      ? "DOCUMENTOS DEL HUMANO (fuente principal: basate en lo que dicen; lo que no esté ahí no lo inventes):"
      : "CONTEXTO DE REFERENCIA (complementa el pedido, no lo reemplaza: usá sólo lo que venga al caso):",
    ...bloques,
  ].join("\n\n");
}
