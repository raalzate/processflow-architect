"use client";

// =============================================================================
// Estado del CONTEXTO DE REFERENCIA (documentos por proyecto).
//
// Dos clases de material:
//  - Carpetas y archivos del equipo (`context-resources.ts`): se guarda la RUTA, en
//    esta máquina, y se leen del disco cuando hacen falta.
//  - Textos pegados o subidos (`refdocs_<fileId>`): viajan con el proyecto y
//    alimentan los botones «Sugerir».
//
// Para los agentes TODO es selectivo: nada entra al prompt hasta que el humano lo
// llama en el chat. Antes el Constructor recibía los documentos en cada pedido.
// =============================================================================

import { projectStorage } from "@/lib/collaboration/project-storage";
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { useGraphContext } from "@/context/GraphContext";
import { useToast } from "@/hooks/use-toast";
import {
  buildReferenceText,
  makeReferenceDoc,
  type ReferenceDoc,
} from "@/lib/reference-context";
import { extractFileText } from "@/lib/pdf-text";
import {
  guardarRecursos,
  leerRecursos,
  mismaRuta,
  nombreRecurso,
  sumarRecursos,
  TOPE_POR_ARCHIVO,
  recortar,
  type RecursoContexto,
} from "@/lib/context-resources";
import { guardarRutaBase, leerRutaBase } from "@/lib/source-base";
import { hostBridge } from "@/lib/host-bridge";
import type { DocumentoDeContexto } from "@/lib/ai/builder-documentos";

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `ref_${Math.random().toString(36).slice(2)}`;

const nowIso = () => new Date().toISOString();

function storageKey(fileId: string) {
  return `refdocs_${fileId}`;
}

function loadDocs(fileId: string): ReferenceDoc[] {
  try {
    const raw = projectStorage.getItem(storageKey(fileId));
    if (raw) return JSON.parse(raw) as ReferenceDoc[];
  } catch {
    /* ignore */
  }
  return [];
}
export const readStoredReferences = loadDocs;
export function writeStoredReferences(fileId: string, docs: ReferenceDoc[]) {
  projectStorage.setItem(storageKey(fileId), JSON.stringify(docs));
}

/** Algo del contexto que se puede llamar desde un chat. `id` es la ruta o el id del texto. */
export interface OpcionDeContexto {
  id: string;
  nombre: string;
  tipo: RecursoContexto["tipo"] | "texto";
}

export interface ReferenceContextType {
  /** Carpetas y archivos de esta máquina. */
  recursos: RecursoContexto[];
  /** Todo lo que se puede llamar: carpetas, archivos y textos. */
  opciones: OpcionDeContexto[];
  /** Abre el selector nativo y devuelve lo elegido (vacío = canceló). */
  agregarRecursos: (tipo: RecursoContexto["tipo"]) => Promise<RecursoContexto[]>;
  quitarRecurso: (ruta: string) => void;
  /** Carpeta contra la que se resuelve el campo «Fuente» de cada caja (#670). */
  rutaBase?: string;
  elegirRutaBase: (ruta: string | undefined) => void;
  /** Lee lo llamado para ESTE pedido. Lo que falla se avisa y no corta el resto. */
  leerLlamados: (ids: readonly string[], pedido: string, tope: number) => Promise<DocumentoDeContexto[]>;
  /** Lo que el humano llamó en el chat del agente principal. */
  llamados: string[];
  alternarLlamado: (id: string) => void;
  limpiarLlamados: () => void;
  replaceSharedReferences: (docs: ReferenceDoc[]) => void;
  docs: ReferenceDoc[];
  /** Texto de referencia acotado, listo para inyectar en los prompts locales. */
  referenceText: string;
  /** Añade archivos (extrae su texto). Devuelve cuántos se añadieron. */
  addFiles: (files: FileList | File[]) => Promise<void>;
  /** Añade un bloque de texto pegado a mano. */
  addText: (name: string, text: string) => void;
  removeDoc: (id: string) => void;
  clear: () => void;
}

const ReferenceContext = createContext<ReferenceContextType | undefined>(undefined);

export const useReference = () => {
  const ctx = useContext(ReferenceContext);
  if (!ctx) throw new Error("useReference debe usarse dentro de ReferenceProvider");
  return ctx;
};

export function ReferenceProvider({ children }: { children: React.ReactNode }) {
  const { currentFileId, sharedReadOnly, sharedStorageScope } = useGraphContext();
  const { toast } = useToast();
  const [docs, setDocs] = useState<ReferenceDoc[]>([]);

  const [recursos, setRecursos] = useState<RecursoContexto[]>([]);
  const [rutaBase, setRutaBase] = useState<string | undefined>(undefined);
  const [llamados, setLlamados] = useState<string[]>([]);

  // Lo llamado no pasa de un proyecto a otro: sería material ajeno en el prompt.
  useEffect(() => {
    setLlamados([]);
    try {
      setRecursos(leerRecursos(window.localStorage, currentFileId));
      setRutaBase(leerRutaBase(window.localStorage, currentFileId));
    } catch {
      setRecursos([]);
      setRutaBase(undefined);
    }
  }, [currentFileId]);

  const guardar = useCallback(
    (siguientes: RecursoContexto[]) => {
      setRecursos(siguientes);
      if (!currentFileId) return;
      try {
        guardarRecursos(window.localStorage, currentFileId, siguientes);
      } catch {
        /* sin almacenamiento valen para esta sesión */
      }
    },
    [currentFileId]
  );

  const elegirRutaBase = useCallback(
    (ruta: string | undefined) => {
      setRutaBase(ruta);
      if (!currentFileId) return;
      try {
        guardarRutaBase(window.localStorage, currentFileId, ruta);
      } catch {
        /* ídem */
      }
    },
    [currentFileId]
  );

  const agregarRecursos = useCallback(
    async (tipo: RecursoContexto["tipo"]) => {
      try {
        const elegidos = (await hostBridge()?.contextPick?.(tipo)) ?? [];
        if (elegidos.length) guardar(sumarRecursos(recursos, elegidos));
        return elegidos;
      } catch (e: any) {
        toast({ variant: "destructive", title: "No se pudo agregar al contexto", description: String(e?.message ?? e) });
        return [];
      }
    },
    [guardar, recursos, toast]
  );

  const alternarLlamado = useCallback(
    (id: string) => setLlamados((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
    []
  );
  const limpiarLlamados = useCallback(() => setLlamados([]), []);

  const quitarRecurso = useCallback(
    (ruta: string) => {
      guardar(recursos.filter((r) => r.ruta !== ruta));
      setLlamados((prev) => prev.filter((x) => x !== ruta));
      // La ruta base apunta a una carpeta del contexto: sin ella no hay base.
      if (rutaBase && mismaRuta(rutaBase, ruta)) elegirRutaBase(undefined);
    },
    [guardar, recursos, rutaBase, elegirRutaBase]
  );

  const leerLlamados = useCallback(
    async (ids: readonly string[], pedido: string, tope: number): Promise<DocumentoDeContexto[]> => {
      const salida: DocumentoDeContexto[] = docs
        .filter((d) => ids.includes(d.id))
        .map((d) => ({ name: d.name, text: d.text, origen: "referencia" }));
      const rutas = recursos.filter((r) => ids.includes(r.ruta)).map((r) => r.ruta);
      if (!rutas.length) return salida;
      const avisos: string[] = [];
      try {
        const lectura = await hostBridge()?.contextRead?.(rutas, pedido, tope);
        avisos.push(...(lectura?.avisos ?? []));
        for (const a of lectura?.archivos ?? []) {
          try {
            const text = a.pdfBase64
              ? recortar(
                  await extractFileText(new File([Uint8Array.from(atob(a.pdfBase64), (c) => c.charCodeAt(0))], a.name)),
                  TOPE_POR_ARCHIVO
                )
              : a.text ?? "";
            if (text.trim()) salida.push({ name: a.name, text, origen: "referencia" });
            else avisos.push(`«${a.name}» no tiene texto legible.`);
          } catch (e: any) {
            avisos.push(`No pude leer «${a.name}»: ${e?.message ?? e}.`);
          }
        }
      } catch (e: any) {
        avisos.push(String(e?.message ?? e));
      }
      if (avisos.length) {
        toast({ variant: "destructive", title: "Parte del contexto no se pudo leer", description: avisos.join(" ") });
      }
      return salida;
    },
    [docs, recursos, toast]
  );

  const opciones = useMemo<OpcionDeContexto[]>(
    () => [
      ...recursos.map((r) => ({ id: r.ruta, nombre: nombreRecurso(r.ruta), tipo: r.tipo })),
      ...docs.map((d) => ({ id: d.id, nombre: d.name, tipo: "texto" as const })),
    ],
    [recursos, docs]
  );

  // Carga al cambiar de proyecto.
  useEffect(() => {
    if (!currentFileId) {
      setDocs([]);
      return;
    }
    setDocs(loadDocs(currentFileId));
  }, [currentFileId]);

  // Persiste por proyecto.
  useEffect(() => {
    if (!currentFileId) return;
    try {
      projectStorage.setItem(storageKey(sharedStorageScope ?? currentFileId), JSON.stringify(docs));
    } catch {
      /* ignore quota */
    }
  }, [currentFileId, sharedStorageScope, docs]);

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const added: ReferenceDoc[] = [];
      for (const file of list) {
        try {
          const text = await extractFileText(file);
          if (!text.trim()) {
            toast({
              variant: "destructive",
              title: "Sin texto",
              description: `"${file.name}" no contiene texto legible.`,
            });
            continue;
          }
          added.push(makeReferenceDoc(file.name, "file", text, nowIso(), uid()));
        } catch (e: any) {
          toast({
            variant: "destructive",
            title: "No se pudo leer el archivo",
            description: `${file.name}: ${e?.message || "formato no soportado"}`,
          });
        }
      }
      if (added.length) {
        setDocs((prev) => [...prev, ...added]);
        toast({ title: "Referencia añadida", description: `${added.length} documento(s).` });
      }
    },
    [toast]
  );

  const addText = useCallback(
    (name: string, text: string) => {
      if (!text.trim()) return;
      setDocs((prev) => [
        ...prev,
        makeReferenceDoc(name.trim() || "Texto pegado", "text", text, nowIso(), uid()),
      ]);
    },
    []
  );

  const removeDoc = useCallback((id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const clear = useCallback(() => setDocs([]), []);

  const referenceText = useMemo(() => buildReferenceText(docs), [docs]);

  const value: ReferenceContextType = {
    recursos,
    opciones,
    agregarRecursos,
    quitarRecurso,
    rutaBase,
    elegirRutaBase,
    leerLlamados,
    llamados,
    alternarLlamado,
    limpiarLlamados,
    replaceSharedReferences: setDocs,
    docs,
    referenceText,
    addFiles: async (...args) => { if (!sharedReadOnly) await addFiles(...args); },
    addText: (...args) => { if (!sharedReadOnly) addText(...args); },
    removeDoc: (...args) => { if (!sharedReadOnly) removeDoc(...args); },
    clear: (...args) => { if (!sharedReadOnly) clear(...args); },
  };

  return <ReferenceContext.Provider value={value}>{children}</ReferenceContext.Provider>;
}
