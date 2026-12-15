/**
 * @fileOverview Ajuste de un texto al ancho de su caja (#845). PURO.
 *
 * El `<text>` de SVG no parte líneas: un nombre largo («bupa-onlineservice-mr-
 * orchestrator») se dibujaba de un tirón y salía por los dos lados de la caja
 * del participante, montándose sobre las líneas de vida vecinas. El lienzo no
 * mide fuentes (no hay `canvas.measureText` en lógica pura), así que se estima
 * con un ancho medio por carácter: sobra un poco en letras estrechas, y ese
 * sobrante es aire, que es mejor que desbordar.
 */

/** Ancho medio de un carácter en negrita, como fracción del tamaño de letra. */
const FRACCION_CARACTER = 0.6;

/** Ancho medio estimado de un carácter para un tamaño de letra en px. */
export function anchoPorCaracter(tamanoPx: number): number {
  return tamanoPx * FRACCION_CARACTER;
}

/** Dónde se puede partir un identificador sin romper una palabra. */
const CORTE = /[\s\-_/.:]/;

/**
 * Parte `texto` en líneas que caben en `anchoPx` y, si hacen falta más de
 * `maxLineas`, cierra la última con «…». Prefiere cortar en espacios y en los
 * separadores de identificador (`-`, `_`, `/`, `.`, `:`): el separador se queda
 * al final de la línea, que es como se lee un nombre técnico partido. Sólo una
 * palabra que ya no cabe sola se corta a la fuerza.
 */
export function partirEnLineas(
  texto: string,
  anchoPx: number,
  pxPorCaracter: number,
  maxLineas: number
): string[] {
  const limpio = texto.trim().replace(/\s+/g, " ");
  if (!limpio) return [];
  const cabe = Math.floor(Math.max(0, anchoPx) / Math.max(1, pxPorCaracter));
  const tope = Math.max(1, Math.floor(maxLineas));
  if (cabe < 1) return ["…"];

  const lineas: string[] = [];
  let resto = limpio;
  while (resto && lineas.length < tope) {
    if (resto.length <= cabe) {
      lineas.push(resto);
      resto = "";
      break;
    }
    // Último separador dentro del ancho: cortar justo DESPUÉS de él.
    let corte = -1;
    for (let i = Math.min(cabe, resto.length) - 1; i > 0; i--) {
      if (CORTE.test(resto[i])) {
        corte = i + 1;
        break;
      }
    }
    if (corte <= 0) corte = cabe;
    lineas.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  if (resto) {
    // Lo que sobra no entra: la última línea lo avisa con «…», sin pasarse.
    const ultima = lineas[lineas.length - 1];
    const base = ultima.length + 1 > cabe ? ultima.slice(0, cabe - 1) : ultima;
    lineas[lineas.length - 1] = `${base.trimEnd()}…`;
  }
  return lineas;
}
