// preload.ts — API expuesta al renderer. La IA local corre en el renderer
// (LiteRT-LM / WebGPU); aquí solo: navegación, PDF, portapapeles y gestión de
// modelos .litertlm (descarga/estado/borrado, servidos por litert-model://).
import { contextBridge, ipcRenderer } from 'electron';
import type { CollaborationCommand, CollaborationEvent, PresenceInput } from './src/lib/collaboration/types';

contextBridge.exposeInMainWorld('electronAPI', {
  collaborationCommand: (command: CollaborationCommand) => ipcRenderer.invoke('collaboration-command', command),
  collaborationPresence: (fileId: string, presence: PresenceInput) => ipcRenderer.send('collaboration-presence', fileId, presence),
  onCollaborationEvent: (callback: (event: CollaborationEvent) => void) => {
    const listener = (_event: unknown, value: CollaborationEvent) => callback(value);
    ipcRenderer.on('collaboration-event', listener);
    return () => ipcRenderer.removeListener('collaboration-event', listener);
  },
  generatePdf: (markdown: string) => ipcRenderer.invoke('convert-md-to-pdf', markdown),
  navigate: (callback: any) => ipcRenderer.on('navigate', callback),
  onDesignerAction: (callback: (action: string) => void) => {
    const listener = (_e: any, action: string) => callback(action);
    ipcRenderer.on('designer-action', listener);
    return () => ipcRenderer.removeListener('designer-action', listener);
  },
  copyToClipboard: (text: string): Promise<boolean> => ipcRenderer.invoke('copy-to-clipboard', text),
  captureCanvas: (rect: { x: number; y: number; width: number; height: number }): Promise<string> =>
    ipcRenderer.invoke('capture-canvas', rect),

  // --- Modelos LiteRT-LM (.litertlm) ---
  litertModelsList: (): Promise<{ totalRamGB: number; models: any[] }> =>
    ipcRenderer.invoke('litert-models-list'),
  litertModelDownload: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('litert-model-download', id),
  litertModelDelete: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('litert-model-delete', id),
  litertModelReveal: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('litert-model-reveal', id),
  onLitertModelProgress: (callback: (data: { id: string; percent: number }) => void) => {
    const listener = (_e: any, data: any) => callback(data);
    ipcRenderer.on('litert-model-progress', listener);
    return () => ipcRenderer.removeListener('litert-model-progress', listener);
  },

  // --- Chat con un agente externo por CLI (Claude Code / Codex), feature 020 ---
  agentCliStatus: (): Promise<any[]> => ipcRenderer.invoke('agent-cli-status'),
  agentCliSend: (runId: string, input: any): Promise<{ ok: boolean; exitCode: number | null; stderr?: string }> =>
    ipcRenderer.invoke('agent-cli-send', runId, input),
  agentCliCancel: (runId: string): Promise<boolean> => ipcRenderer.invoke('agent-cli-cancel', runId),
  agentCliGenerate: (
    input: any
  ): Promise<{ ok: true; text: string; costUsd?: number } | { ok: false; error: string; costUsd?: number }> =>
    ipcRenderer.invoke('agent-cli-generate', input),
  contextPick: (tipo: string): Promise<any[]> => ipcRenderer.invoke('context-pick', tipo),
  contextRead: (rutas: string[], pedido: string, tope: number): Promise<any> =>
    ipcRenderer.invoke('context-read', rutas, pedido, tope),
  onAgentCliEvent: (handler: (payload: { runId: string; event: any }) => void) => {
    const listener = (_e: any, payload: any) => handler(payload);
    ipcRenderer.on('agent-cli-event', listener);
    return () => ipcRenderer.removeListener('agent-cli-event', listener);
  },

  // --- Servidor MCP embebido (HTTP): activar/estado + diagramas entrantes ---
  mcpServerStart: (port?: number): Promise<{ running: boolean; port: number; url: string; error?: string }> =>
    ipcRenderer.invoke('mcp-server-start', port),
  mcpServerStop: (): Promise<{ running: boolean; port: number; url: string }> =>
    ipcRenderer.invoke('mcp-server-stop'),
  mcpServerStatus: (): Promise<{ running: boolean; port: number; url: string }> =>
    ipcRenderer.invoke('mcp-server-status'),
  mcpDirectLaunch: (): Promise<{ execPath: string; entry: string; workspace: string } | null> =>
    ipcRenderer.invoke('mcp-direct-launch'),
  /** Abre el menú de la app desde la barra de título propia. */
  windowMenuPopup: (x?: number, y?: number): void => ipcRenderer.send('window-menu-popup', x, y),
  openProjectWindow: (fileId: string): Promise<void> => ipcRenderer.invoke('project-window-open', fileId),
  mcpOrgsStatus: (): Promise<{ pinned: string | null; orgs: { slug: string; nombre: string }[] }> =>
    ipcRenderer.invoke('mcp-orgs-status'),
  mcpOrgCreate: (nombre: string): Promise<{ ok: boolean; slug?: string; error?: string }> =>
    ipcRenderer.invoke('mcp-org-create', nombre),
  mcpOrgRename: (slug: string, nombre: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('mcp-org-rename', slug, nombre),
  mcpOrgDelete: (slug: string): Promise<{ ok: boolean; movidos?: string[]; error?: string }> =>
    ipcRenderer.invoke('mcp-org-delete', slug),
  onMcpImportDiagram: (
    callback: (data: {
      id?: number;
      expectedContext?: { projectId?: string | null; branchId?: string };
      name: string;
      content: any;
      view?: { notation?: string; replace?: boolean; background?: boolean };
      mermaid?: boolean;
      target?: { project: string };
    }) => void
  ) => {
    const listener = (_e: any, data: any) => callback(data);
    ipcRenderer.on('mcp-import-diagram', listener);
    return () => ipcRenderer.removeListener('mcp-import-diagram', listener);
  },
  mcpImportReply: (id: number, ok: boolean, error?: string) => ipcRenderer.send('mcp-import-reply', { id, ok, error }),

  // Lectura bajo demanda: el main pide contenido (artefactos, vistas, otro
  // proyecto) y el renderer contesta por el canal de respuesta con el mismo id.
  // Acciones sobre el proyecto pedidas por MCP (borrar/renombrar una vista): el
  // main pide, el renderer aplica y contesta por el canal de respuesta.
  onMcpAppAction: (
    handler: (payload: { id: number; request: any; agent?: string; expectedContext?: { projectId?: string | null; branchId?: string } }) => void
  ) => {
    const listener = (_e: any, payload: any) => handler(payload);
    ipcRenderer.on('mcp-app-action', listener);
    return () => ipcRenderer.removeListener('mcp-app-action', listener);
  },
  mcpAppActionReply: (id: number, result: any) =>
    ipcRenderer.send('mcp-app-action-reply', { id, result }),

  onMcpAppRead: (
    handler: (payload: { id: number; request: any }) => void
  ) => {
    const listener = (_e: any, payload: any) => handler(payload);
    ipcRenderer.on('mcp-app-read', listener);
    return () => ipcRenderer.removeListener('mcp-app-read', listener);
  },
  mcpAppReadReply: (id: number, result: unknown): void => {
    ipcRenderer.send('mcp-app-read-reply', { id, result });
  },

  // Captura de la vista para `get_view_image` (#670): el main pide, el lienzo
  // abierto encuadra, captura y contesta con la data URL.
  onMcpAppCapture: (handler: (payload: { id: number }) => void) => {
    const listener = (_e: any, payload: any) => handler(payload);
    ipcRenderer.on('mcp-app-capture', listener);
    return () => ipcRenderer.removeListener('mcp-app-capture', listener);
  },
  mcpAppCaptureReply: (id: number, result: unknown): void => {
    ipcRenderer.send('mcp-app-capture-reply', { id, result });
  },

  // Publica el estado del lienzo (proyecto activo, notación, vistas) para que las
  // herramientas MCP lo lean. Fire-and-forget: nunca debe frenar el render.
  mcpPublishAppState: (state: unknown): void => {
    ipcRenderer.send('mcp-app-state', state);
  },

  // --- Playground MCP (guía /mcp) ---
  mcpPlaygroundListTools: (): Promise<any[]> => ipcRenderer.invoke('mcp-playground-list-tools'),
  mcpPlaygroundCall: (name: string, args: unknown): Promise<any> =>
    ipcRenderer.invoke('mcp-playground-call', name, args),

  // --- Información del sistema (Configuración → Sistema) ---
  systemInfo: (): Promise<any> => ipcRenderer.invoke('system-info'),
  /** Consumo de la app (CPU/memoria por proceso) para el indicador de IA local. */
  appUsage: (): Promise<any> => ipcRenderer.invoke('app-usage'),

  // --- Voz local con Kokoro (#605) ---
  kokoroStatus: (): Promise<{ descargado: boolean; bytes: number; bytesTotales: number }> =>
    ipcRenderer.invoke('kokoro-status'),
  kokoroDownload: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('kokoro-download'),
  kokoroDelete: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('kokoro-delete'),
  onKokoroProgress: (cb: (percent: number) => void): (() => void) => {
    const listener = (_e: unknown, percent: number) => cb(percent);
    ipcRenderer.on('kokoro-progress', listener);
    return () => ipcRenderer.removeListener('kokoro-progress', listener);
  },

  // --- IA remota (opcional): llaves cifradas en el main + generación de texto ---
  setAiKey: (provider: string, key: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-key-set', provider, key),
  deleteAiKey: (provider: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('ai-key-delete', provider),
  getAiKeyStatus: (): Promise<Record<string, boolean>> => ipcRenderer.invoke('ai-key-status'),
  // --- Actualizaciones de la app (#208) ---
  /** Último estado conocido del updater (sin salir a la red). */
  getUpdateStatus: () => ipcRenderer.invoke('update-status'),
  /** Busca una versión nueva publicada. */
  checkForUpdates: () => ipcRenderer.invoke('update-check'),
  /** Descarga la versión nueva (donde no se puede instalar sola, la baja a Descargas). */
  downloadUpdate: () => ipcRenderer.invoke('update-download'),
  /** Muestra en el explorador el instalador ya descargado. */
  revealUpdate: () => ipcRenderer.invoke('update-reveal'),
  /** Reinicia para aplicar la actualización ya descargada. */
  installUpdate: () => ipcRenderer.invoke('update-install'),
  /** Abre la página del release en el navegador del sistema. */
  openReleasePage: () => ipcRenderer.invoke('update-open-release'),
  /** Escucha los cambios de estado del updater. Devuelve la función para dejar de escuchar. */
  onUpdateStatus: (cb: (estado: unknown) => void) => {
    const handler = (_e: unknown, estado: unknown) => cb(estado);
    ipcRenderer.on('update-status', handler as any);
    return () => ipcRenderer.removeListener('update-status', handler as any);
  },
  /** Estado de la GPU tal como lo ve Chromium (lo mismo que `chrome://gpu`). */
  getGpuFeatureStatus: (): Promise<Record<string, string>> => ipcRenderer.invoke('gpu-feature-status'),
  remoteGenerate: (args: {
    provider: string;
    model: string;
    prompt: string;
    system?: string;
  }): Promise<string> => ipcRenderer.invoke('ai-remote-generate', args),
  // Marca desde el sitio del cliente (spec 023): la petición sale del main.
  brandFetchSite: (
    url: string
  ): Promise<
    | { ok: true; sitio: { url: string; urlFinal: string; html: string; css: string[]; omitidas: string[] } }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('brand-fetch-site', url),
});
