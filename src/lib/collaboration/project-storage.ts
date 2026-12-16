/**
 * Almacenamiento local de los proyectos, con una excepción: lo prestado no toca el disco
 * (#756, US4). El renderer no tiene dónde guardar una llave, así que el contenido de una
 * copia compartida vive en memoria —lo repone el main, que sí lo guarda cifrado— y en el
 * catálogo queda sólo una entrada sin contenido. Lo propio pasa tal cual a `localStorage`.
 *
 * Todo lo que guarde datos de UN proyecto en el renderer usa `projectStorage`.
 */
import { normalizeImportedGraphData } from "../import-diagram";
import { STORAGE_SAVED_FILES } from "../graph-constants";
import { borrowedKeys, type KeyValueStore } from "./borrowed-storage";

const MARKS = "borrowed_projects";
/** Claves con contenido; la rama elegida o el perfil del agente son preferencias y siguen en disco. */
const CONTENT = /^(views|refdocs|agent_state|artifact_draft)_/;
const contentKeys = (keys: readonly string[], fileId: string) => borrowedKeys(keys.filter(k => CONTENT.test(k)), fileId);
export const BORROWED_NAME = "Proyecto compartido";

/** El borrador de un artefacto prestado lleva el proyecto en la clave para reconocerlo. */
export const draftKey = (artifactId: string, borrowedFileId?: string) =>
  `artifact_draft_${artifactId}${borrowedFileId ? `:${borrowedFileId}` : ""}`;

type Entry = Record<string, unknown> & { id: string };

const parseList = <T>(raw: string | null): T[] | undefined => {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? (value as T[]) : undefined;
  } catch {
    return undefined;
  }
};

export class ProjectStorage {
  private values = new Map<string, string>();
  private entries = new Map<string, Entry>();
  /** Uniones en curso: el motor todavía no las lista. */
  private joining = new Set<string>();
  /** Copias devueltas en esta sesión: un efecto rezagado no puede volver a escribirlas. */
  private retired = new Set<string>();
  constructor(private store: () => KeyValueStore) {}

  private marks(): string[] {
    return parseList<string>(this.store().getItem(MARKS)) ?? [];
  }
  private setMarks(ids: string[]) {
    if (ids.length) this.store().setItem(MARKS, JSON.stringify(ids));
    else this.store().removeItem(MARKS);
  }
  isBorrowed(fileId: string | null | undefined): boolean {
    return !!fileId && (this.retired.has(fileId) || this.marks().includes(fileId));
  }
  private held(key: string): boolean {
    return [...this.marks(), ...this.retired].some(id => contentKeys([key], id).length > 0);
  }
  getItem(key: string): string | null {
    if (key === STORAGE_SAVED_FILES) return this.hydrate(this.store().getItem(key));
    return this.held(key) ? (this.values.get(key) ?? null) : this.store().getItem(key);
  }
  setItem(key: string, value: string) {
    if (key === STORAGE_SAVED_FILES) this.store().setItem(key, this.redact(value));
    else if (this.held(key)) this.values.set(key, value);
    else this.store().setItem(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
    this.store().removeItem(key);
  }
  /** Repone en el catálogo leído del disco (o de otra ventana) lo prestado que esta ventana ya tiene. */
  hydrate(raw: string | null): string | null {
    const files = this.entries.size ? parseList<Entry>(raw) : undefined;
    if (!files) return raw;
    return JSON.stringify(files.map(f => (this.entries.has(f?.id) ? { ...this.entries.get(f.id), orgId: f.orgId } : f)));
  }
  private redact(raw: string): string {
    const borrowed = new Set([...this.marks(), ...this.retired]),
      files = borrowed.size ? parseList<Entry>(raw) : undefined;
    if (!files) return raw;
    return JSON.stringify(
      files.map(f => {
        if (!borrowed.has(f?.id)) return f;
        if (!this.retired.has(f.id)) this.entries.set(f.id, f);
        return { id: f.id, name: BORROWED_NAME, orgId: f.orgId, content: normalizeImportedGraphData(null, BORROWED_NAME) };
      }),
    );
  }
  /** Antes de unirse: desde acá nada de ese proyecto se escribe en claro. */
  begin(fileId: string) {
    this.joining.add(fileId);
    this.seal(fileId);
  }
  end(fileId: string, joined: boolean) {
    this.joining.delete(fileId);
    if (!joined) this.release(fileId);
  }
  /** Se llama antes de guardar cada contenido recibido: barato e idempotente. */
  borrow(fileId: string) {
    if (!this.isBorrowed(fileId)) this.seal(fileId);
  }
  /** El motor dice qué copias son prestadas: corrige marcas perdidas y retira lo que quedó en claro. */
  reconcile(fileIds: readonly string[]) {
    for (const id of fileIds) this.borrow(id);
    for (const id of this.marks()) if (!fileIds.includes(id) && !this.joining.has(id)) this.release(id);
  }
  /** La copia se devolvió o venció. */
  retire(fileId: string) {
    this.retired.add(fileId);
    this.joining.delete(fileId);
    this.setMarks(this.marks().filter(id => id !== fileId));
    for (const key of contentKeys([...this.values.keys()], fileId)) this.values.delete(key);
    this.entries.delete(fileId);
  }
  private seal(fileId: string) {
    const store = this.store(),
      keys: string[] = [];
    for (let i = 0; i < store.length; i++) keys.push(store.key(i)!);
    for (const key of contentKeys(keys, fileId)) {
      const value = store.getItem(key)!;
      this.values.set(key, value);
      store.removeItem(key);
      if (key.startsWith("agent_state_")) this.sealDrafts(value, fileId);
    }
    this.setMarks([...new Set([...this.marks(), fileId])]);
    const catalog = store.getItem(STORAGE_SAVED_FILES);
    if (catalog) store.setItem(STORAGE_SAVED_FILES, this.redact(catalog));
  }
  /** Los borradores se guardaban sólo por artefacto: se buscan por los artefactos del proyecto. */
  private sealDrafts(state: string, fileId: string) {
    try {
      for (const artifact of (JSON.parse(state) as { artifacts?: { id: string }[] }).artifacts ?? []) {
        const draft = this.store().getItem(draftKey(artifact.id));
        if (draft === null) continue;
        this.values.set(draftKey(artifact.id, fileId), draft);
        this.store().removeItem(draftKey(artifact.id));
      }
    } catch {
      /* estado ilegible: no hay artefactos que buscar */
    }
  }
  /** No era prestado: lo que estaba en memoria vuelve a ser un proyecto local normal. */
  private release(fileId: string) {
    const catalog = this.getItem(STORAGE_SAVED_FILES);
    this.setMarks(this.marks().filter(id => id !== fileId));
    for (const key of contentKeys([...this.values.keys()], fileId)) {
      this.store().setItem(key, this.values.get(key)!);
      this.values.delete(key);
    }
    if (this.entries.has(fileId) && catalog) this.setItem(STORAGE_SAVED_FILES, catalog);
    this.entries.delete(fileId);
  }
}

/** Perezoso a propósito: en el render de servidor no hay `localStorage`. */
export const projectStorage = new ProjectStorage(() => localStorage);
