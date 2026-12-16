import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const NONCE = 12,
  TAG = 16,
  KEY = 32;

/** Lo que cifra y descifra un archivo local; sin él, el archivo va en claro (el del dueño). */
export interface Codec {
  seal(plain: Uint8Array): Buffer;
  open(sealed: Uint8Array): Buffer;
}

/**
 * Cifrado en reposo de la copia prestada (#756, US4). La llave la entrega el anfitrión al
 * autenticar y vive sólo en esta instancia: nunca se escribe en disco, ni en el estado, ni
 * en registros. AES-256-GCM con nonce al azar; el proyecto va como dato autenticado, así un
 * archivo de otra sala no se acepta aunque compartiera llave.
 */
export class Vault implements Codec {
  private key?: Buffer;
  private context: Buffer;
  /** Distingue en el nombre del archivo con qué llave se selló, sin revelarla. */
  readonly tag: string;
  constructor(key: Uint8Array, projectId: string) {
    if (key.length !== KEY) throw new Error("Llave de sesión inválida.");
    this.key = Buffer.from(key);
    this.context = Buffer.from(`processflow-vault/1:${projectId}`);
    this.tag = createHash("sha256").update(this.context).update(this.key).digest("hex").slice(0, 16);
  }
  private secret(): Buffer {
    if (!this.key) throw new Error("La copia compartida está sellada: falta la llave del anfitrión.");
    return this.key;
  }
  seal(plain: Uint8Array): Buffer {
    const nonce = randomBytes(NONCE),
      cipher = createCipheriv("aes-256-gcm", this.secret(), nonce).setAAD(this.context);
    return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  }
  open(sealed: Uint8Array): Buffer {
    const bytes = Buffer.from(sealed.buffer, sealed.byteOffset, sealed.byteLength);
    if (bytes.length < NONCE + TAG) throw new Error("Contenido sellado incompleto.");
    const decipher = createDecipheriv("aes-256-gcm", this.secret(), bytes.subarray(0, NONCE), { authTagLength: TAG })
      .setAAD(this.context)
      .setAuthTag(bytes.subarray(bytes.length - TAG));
    return Buffer.concat([decipher.update(bytes.subarray(NONCE, bytes.length - TAG)), decipher.final()]);
  }
  wipe() {
    this.key?.fill(0);
    this.key = undefined;
  }
}

export const newVaultKey = (): string => randomBytes(KEY).toString("base64");

/** La llave llega por red: si no son 32 bytes exactos, es como si no hubiera llegado. */
export function parseVaultKey(value: unknown): Buffer | undefined {
  if (typeof value !== "string" || value.length !== 44) return undefined;
  const key = Buffer.from(value, "base64");
  return key.length === KEY ? key : undefined;
}
