import { useCallback, useEffect, useRef, useState } from "react";
import { projectStorage } from "@/lib/collaboration/project-storage";
import { mergeProjectedFiles } from "@/lib/collaboration/local-files";
import type { SavedFile } from "@/lib/types";
import {
  STORAGE_SAVED_FILES,
  STORAGE_LAST_FILE_ID,
  STORAGE_ORG_FILTER,
} from "@/lib/graph-constants";
import { ORG_TODAS, type OrgFilter } from "@/lib/project-orgs";

export function useSavedFiles(initial: SavedFile[] = []) {
  const storageProjection = useRef<{ fileId: string; canonical: Partial<SavedFile> } | undefined>(undefined);
  const setStorageProjection = useCallback((projection?: { fileId: string; canonical: Partial<SavedFile> }) => { storageProjection.current = projection; }, []);
  const [savedFiles, setSavedFiles] = useState<SavedFile[]>(() => {
    try {
      const raw = projectStorage.getItem(STORAGE_SAVED_FILES);
      if (!raw) return initial;
      const parsed = JSON.parse(raw);
      // Los proyectos de antes de las organizaciones no tienen `orgId`, y uno con
      // basura ahí no puede volverse una organización fantasma: se normaliza al leer.
      const sanear = (f: SavedFile): SavedFile =>
        typeof f?.orgId === "string" && f.orgId.trim() ? { ...f, orgId: f.orgId.trim() } : { ...f, orgId: undefined };
      if (Array.isArray(parsed)) return (parsed as SavedFile[]).map(sanear);
      if (parsed && typeof parsed === "object") return [sanear(parsed as SavedFile)];
      return initial;
    } catch {
      return initial;
    }
  });

  const [currentFileId, setCurrentFileId] = useState<string | null>(() => {
    try {
      const requested = new URLSearchParams(window.location.search).get("project");
      if (requested && savedFiles.some(file => file.id === requested)) return requested;
      return localStorage.getItem(STORAGE_LAST_FILE_ID);
    } catch {
      return null;
    }
  });

  const pendingWrites = useRef(0);
  const saveFilesToStorage = useCallback((files: SavedFile[]) => {
    setSavedFiles(files);
    pendingWrites.current++;
    const before = savedFiles;
    const persist = async () => { try {
      // Safe stringify to avoid errors with circular refs or non-serializable values
      const getCircularReplacer = () => {
        const seen = new WeakSet();
        return (_key: string, value: any) => {
          if (typeof value === "function") return undefined;
          if (typeof value === "object" && value !== null) {
            if (seen.has(value)) return "[Circular]";
            seen.add(value);
          }
          return value;
        };
      };
      const raw = projectStorage.getItem(STORAGE_SAVED_FILES);
      const parsed = raw ? JSON.parse(raw) : before;
      const persisted = Array.isArray(parsed) ? parsed : [parsed];
      const projection = storageProjection.current;
      const merged = mergeProjectedFiles(persisted, before, files, projection);
      const json = JSON.stringify(merged, getCircularReplacer());
      projectStorage.setItem(STORAGE_SAVED_FILES, json);
      // small debug trace to help diagnose persistence issues
      // (kept as console.debug so it doesn't clutter production logs)
      console.debug("Saved files to localStorage", { count: files.length });
    } catch (e) {
      console.error("Error saving files to localStorage", e);
    } finally {
      pendingWrites.current--;
      if (!pendingWrites.current) {
        try {
          const latest: SavedFile[] = JSON.parse(projectStorage.getItem(STORAGE_SAVED_FILES) || "[]");
          if (Array.isArray(latest)) setSavedFiles(previous => latest.map(file => file.id === selectedRef.current ? previous.find(old => old.id === file.id) ?? file : file));
        } catch { /* Conservar los cambios locales pendientes. */ }
      }
    } };
    // El bloqueo compartido serializa leer/fusionar/escribir entre ventanas.
    if (navigator.locks) void navigator.locks.request("processflow-project-catalog", persist).catch(console.error);
    else void persist();
  }, [savedFiles]);

  const selectedRef = useRef(currentFileId); selectedRef.current = currentFileId;
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_SAVED_FILES || event.storageArea !== localStorage) return;
      if (pendingWrites.current) return;
      try {
        const incoming: SavedFile[] = event.newValue ? JSON.parse(projectStorage.hydrate(event.newValue)!) : [];
        if (!Array.isArray(incoming)) return;
        // El proyecto activo recibe su contenido por el CRDT. Sustituirlo desde
        // otra ventana podría borrar un borrador aún no enviado al servicio.
        setSavedFiles(previous => incoming.map(file => file.id === selectedRef.current ? previous.find(old => old.id === file.id) ?? file : file));
        if (selectedRef.current && !incoming.some(file => file.id === selectedRef.current)) setCurrentFileId(null);
      } catch { /* Conservar la copia visible si otra escritura está dañada. */ }
    };
    window.addEventListener("storage", onStorage); return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Galería de la organización elegida en el header: abrir un proyecto la cierra.
  const [orgOverview, setOrgOverview] = useState(false);

  const addFile = useCallback((file: SavedFile) => {
    const next = [...savedFiles, file];
    saveFilesToStorage(next);
    setCurrentFileId(file.id);
    // Crear es abrir (#691): si la galería quedara encima, el proyecto recién creado
    // no se ve seleccionado aunque ya sea el activo.
    setOrgOverview(false);
    try {
      localStorage.setItem(STORAGE_LAST_FILE_ID, file.id);
    } catch (e) {
      console.error("Error saving last file id", e);
    }
  }, [savedFiles, saveFilesToStorage]);

  const deleteFile = useCallback((id: string) => {
    const next = savedFiles.filter((f) => f.id !== id);
    saveFilesToStorage(next);
    if (currentFileId === id) {
      setCurrentFileId(null);
      try {
        localStorage.removeItem(STORAGE_LAST_FILE_ID);
      } catch (e) {
        console.error("Error removing last file id", e);
      }
    }
  }, [savedFiles, saveFilesToStorage, currentFileId]);

  const selectFile = useCallback((id: string | null) => {
    setCurrentFileId(id);
    setOrgOverview(false);
    try {
      if (id) localStorage.setItem(STORAGE_LAST_FILE_ID, id);
      else localStorage.removeItem(STORAGE_LAST_FILE_ID);
    } catch (e) {
      console.error("Error setting last file id", e);
    }
  }, []);

  // Filtro de organización del header. Es estado de VISTA: se persiste para que la
  // app abra donde el humano la dejó, y no mueve ni renombra nada.
  const [orgFilter, setOrgFilterState] = useState<OrgFilter>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ORG_FILTER);
      if (raw === null) return ORG_TODAS;
      return raw === "" ? null : (raw as OrgFilter);
    } catch {
      return ORG_TODAS;
    }
  });

  const setOrgFilter = useCallback((filtro: OrgFilter) => {
    setOrgFilterState(filtro);
    // Elegir organización es querer ver qué hay en ella: el lienzo pasa a la galería
    // en vez de quedarse con un proyecto que el filtro pudo dejar afuera.
    setOrgOverview(true);
    try {
      localStorage.setItem(STORAGE_ORG_FILTER, filtro === null ? "" : filtro);
    } catch (e) {
      console.error("Error saving org filter", e);
    }
  }, []);

  /** Mueve un proyecto a otra organización (o lo saca de todas, con `null`). */
  const setFileOrg = useCallback(
    (id: string, orgId: string | null) => {
      saveFilesToStorage(
        savedFiles.map((f) => (f.id === id ? { ...f, orgId: orgId ?? undefined } : f))
      );
    },
    [savedFiles, saveFilesToStorage]
  );

  /**
   * Saca una organización de TODOS los proyectos de una vez. En bloque y no fila por
   * fila: N llamadas seguidas a `setFileOrg` trabajarían sobre la misma lista vieja y
   * la última pisaría a las anteriores.
   */
  const clearOrgFromProjects = useCallback(
    (orgId: string) => {
      saveFilesToStorage(savedFiles.map((f) => (f.orgId === orgId ? { ...f, orgId: undefined } : f)));
    },
    [savedFiles, saveFilesToStorage]
  );

  return {
    setStorageProjection,
    savedFiles,
    setSavedFiles: saveFilesToStorage,
    currentFileId,
    setCurrentFileId: selectFile,
    addFile,
    deleteFile,
    orgFilter,
    setOrgFilter,
    orgOverview,
    setOrgOverview,
    setFileOrg,
    clearOrgFromProjects,
  };
}
