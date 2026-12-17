import { app, ipcMain, IpcMainInvokeEvent, clipboard, BrowserWindow, dialog } from 'electron';
import { registerCollaboration } from './services/collaboration';
import { handleMdToPdf } from './services/pdf';
import { popupAppMenu, createMainWindow } from './window';
import {
  listLitertModels,
  downloadLitertModel,
  deleteLitertModel,
  revealLitertModel,
} from './services/litert-models';
import {
  setAiKey,
  deleteAiKey,
  aiKeyStatus,
  remoteGenerate,
  type RemoteProvider,
  type RemoteGenerateArgs,
} from './services/ai-remote';
import {
  startMcpHttp,
  stopMcpHttp,
  mcpHttpStatus,
  mcpOrgsStatus,
  mcpOrgCreate,
  mcpOrgRename,
  mcpOrgDelete,
} from './services/mcp-http';
import { setAppState } from './services/mcp-app-state';
import {
  checkForUpdates,
  downloadUpdate,
  openReleasePage,
  revealDownload,
  quitAndInstall,
  updateStatus,
} from './services/updater';
import { initAppReadBridge } from './services/mcp-app-read';
import { initAppActionBridge } from './services/mcp-app-action';
import { initAppCaptureBridge } from './services/mcp-app-capture';
import type { AppState } from '../src/lib/mcp/app-state';
import { getSystemInfo } from './services/system-info';
import { getAppUsage } from './services/app-usage';
import { deleteKokoro, downloadKokoro, kokoroStatus } from './services/kokoro-models';
import { leerSitio } from './services/brand-site';
import { playgroundListTools, playgroundCallTool } from './services/mcp-playground';
import { cancelAgentCli, cliStatus, generateWithCli, runAgentCli } from './services/agent-cli';
import { leerContexto } from './services/context-files';
import { carpetasPermitidas, initRegistroCarpetas, registrarCarpeta } from './services/agent-cli-dirs';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { validarGenerate, validarLaunch } from '../src/lib/agent-cli/validate';
import type { ChatEvent } from '../src/lib/agent-cli/types';

/**
 * IPC del proceso main. La IA local corre en el RENDERER (LiteRT-LM / WebGPU);
 * aquí solo quedan: gestión de modelos .litertlm (descarga/estado/borrado),
 * exportación a PDF y portapapeles.
 */
export function registerIpcHandlers() {
  registerCollaboration();
  ipcMain.handle('convert-md-to-pdf', handleMdToPdf);

  // Estado de la GPU: la MISMA información de `chrome://gpu`. Sirve para explicar
  // por qué el motor local no arranca en un equipo (#203) — antes la app decía
  // «no disponible» y ni el usuario ni nosotros sabíamos la causa. El vendorId lo
  // agrega el renderer, que es quien puede pedir el adaptador WebGPU.
  // --- Actualizaciones (#208). Nada se descarga ni se instala sin que el
  // usuario lo pida: estos handlers son los únicos disparadores.
  ipcMain.handle('update-status', async () => updateStatus());
  ipcMain.handle('update-check', async () => checkForUpdates());
  ipcMain.handle('update-download', async () => downloadUpdate());
  ipcMain.handle('update-install', async () => quitAndInstall());
  ipcMain.handle('update-open-release', async () => openReleasePage());
  // Donde no hay auto-instalación, la app baja el instalador y esto lo muestra
  // en el explorador de archivos: es el último paso que puede dar (#231).
  ipcMain.handle('update-reveal', async () => revealDownload());

  ipcMain.handle('gpu-feature-status', async () => {
    try {
      return app.getGPUFeatureStatus() as unknown as Record<string, string>;
    } catch {
      return {};
    }
  });

  // --- Modelos LiteRT-LM (.litertlm): listado, descarga, borrado, revelar ---
  ipcMain.handle('litert-models-list', async () => listLitertModels());
  ipcMain.handle('litert-model-download', async (event: IpcMainInvokeEvent, id: string) =>
    downloadLitertModel(id as any, (percent) =>
      event.sender.send('litert-model-progress', { id, percent })
    )
  );
  ipcMain.handle('litert-model-delete', async (_e, id: string) => deleteLitertModel(id));
  ipcMain.handle('litert-model-reveal', async (_e, id: string) => revealLitertModel(id));

  // --- IA remota (llaves cifradas + generación) ---
  ipcMain.handle('ai-key-set', async (_e, provider: RemoteProvider, key: string) =>
    setAiKey(provider, key)
  );
  ipcMain.handle('ai-key-delete', async (_e, provider: RemoteProvider) => deleteAiKey(provider));
  ipcMain.handle('ai-key-status', async () => aiKeyStatus());
  ipcMain.handle('ai-remote-generate', async (_e, args: RemoteGenerateArgs) => remoteGenerate(args));

  // --- Marca desde el sitio del cliente (spec 023, P4) -----------------------
  // La única petición a un sitio ajeno de toda la app sale de acá: https, una
  // redirección, 1 MB, 10 s. Lo que vuelve es texto que el renderer lee sin
  // ejecutar. Un error se devuelve como tal: el renderer lo muestra con causa.
  ipcMain.handle('brand-fetch-site', async (_e, url: unknown) => {
    if (typeof url !== 'string') return { ok: false as const, error: 'URL inválida.' };
    try {
      return { ok: true as const, sitio: await leerSitio(url, { fetch }) };
    } catch (e: any) {
      return { ok: false as const, error: String(e?.message ?? e) };
    }
  });

  // --- Chat con un agente externo por CLI (Claude Code / Codex), feature 020 ---
  // Los eventos del CLI viajan por `agent-cli-event` a medida que llegan, con el
  // runId que mandó el renderer; `invoke` resuelve cuando el proceso termina.
  // #462: el CLI corre en un directorio PROPIO dentro de los datos de la app (no
  // en el temporal compartido del sistema, donde otro usuario podría dejar un
  // CLAUDE.md), y las carpetas adjuntas sólo valen si salieron del selector.
  const cwdAgente = path.join(app.getPath('userData'), 'agent-cli');
  void fsp.mkdir(cwdAgente, { recursive: true }).catch(() => {});
  void initRegistroCarpetas(app.getPath('userData'));
  const depsCli = () => ({ cwd: cwdAgente });

  ipcMain.handle('agent-cli-status', async () => cliStatus(depsCli()));
  // #461: lo que llega del renderer se valida ANTES de tocar un proceso: un
  // `cli` desconocido reventaba y `mcpUrl` se metía sin escapar en el -c de Codex.
  ipcMain.handle('agent-cli-send', async (event: IpcMainInvokeEvent, runId: unknown, input: unknown) => {
    const emitir = (e: unknown) => {
      if (!event.sender.isDestroyed()) event.sender.send('agent-cli-event', { runId, event: e });
    };
    const v = validarLaunch(input, carpetasPermitidas());
    if (typeof runId !== 'string' || !runId || !v.ok) {
      emitir({ type: 'error', message: v.ok ? 'Corrida sin identificador.' : v.error });
      return { ok: false, exitCode: null };
    }
    return runAgentCli(runId, v.input, emitir as (e: ChatEvent) => void, depsCli());
  });
  ipcMain.handle('agent-cli-cancel', async (_e, runId: unknown) => typeof runId === 'string' && cancelAgentCli(runId));
  // Feature 021: el CLI como motor de texto del router (razona el CLI, actúa la app).
  ipcMain.handle('agent-cli-generate', async (_e, input: unknown) => {
    const v = validarGenerate(input);
    return v.ok ? generateWithCli(v.input, depsCli()) : { ok: false, error: v.error };
  });
  // Contexto de referencia: el selector NATIVO, así el humano nunca escribe una
  // ruta a mano (#460). Carpetas y archivos van por separado porque Windows y
  // Linux no admiten elegir las dos cosas en el mismo diálogo. [] = canceló.
  ipcMain.handle('context-pick', async (event: IpcMainInvokeEvent, tipo: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const carpeta = tipo === 'carpeta';
    const opts: Electron.OpenDialogOptions = {
      title: 'Contexto de referencia',
      buttonLabel: 'Agregar al contexto',
      properties: [carpeta ? 'openDirectory' : 'openFile', 'multiSelections'],
    };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled) return [];
    // #462: sólo lo elegido acá se acepta después para leerlo o dárselo al CLI.
    for (const ruta of r.filePaths) await registrarCarpeta(ruta);
    return r.filePaths.map((ruta) => ({ ruta, tipo: carpeta ? 'carpeta' : 'archivo' }));
  });
  ipcMain.handle('context-read', async (_e, rutas: unknown, pedido: unknown, tope: unknown) =>
    leerContexto(rutas, pedido, tope, carpetasPermitidas())
  );

  // --- Servidor MCP embebido (HTTP, opt-in desde Ajustes) ---
  ipcMain.handle('mcp-server-start', async (_e, port?: number) => startMcpHttp(port));
  ipcMain.handle('mcp-server-stop', async () => stopMcpHttp());
  ipcMain.handle('mcp-server-status', async () => mcpHttpStatus());
  // Feature 029: con qué lanzar el servidor DIRECTO (sin abrir la app). Las rutas
  // sólo las conoce el main; Ajustes arma con ellas el bloque para copiar.
  // En AppImage el binario y los recursos viven en un montaje temporal que cambia
  // en cada arranque y desaparece al cerrar: ese bloque no serviría con la app cerrada.
  ipcMain.handle('mcp-direct-launch', async () => process.env.APPIMAGE ? null : ({
    execPath: process.execPath,
    entry: path.join(__dirname, 'mcp-stdio.js'),
    workspace: path.join(app.getPath('userData'), 'mcp-workspace'),
  }));
  // Organizaciones del workspace del MCP: el header las necesita para marcar con
  // «·MCP» la que ve el agente. Sin esa marca, la divergencia entre lo que filtra
  // el humano y lo que escribe el agente es invisible.
  // Menú de la app desde la barra de título propia (Windows/Linux, donde el marco
  // que lo llevaba está oculto).
  ipcMain.on('window-menu-popup', (e, x?: number, y?: number) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) popupAppMenu(win, x, y);
  });
  ipcMain.handle('project-window-open', (_e, fileId: unknown) => {
    if (typeof fileId !== 'string' || !fileId || fileId.length > 200) throw new Error('Proyecto inválido.');
    createMainWindow(fileId);
  });
  ipcMain.handle('mcp-orgs-status', async () => mcpOrgsStatus());
  // CRUD de organizaciones desde el header. Eliminar SUELTA los diagramas a la
  // carpeta plana: quitar una etiqueta no puede costar trabajo.
  ipcMain.handle('mcp-org-create', async (_e, nombre: string) => mcpOrgCreate(nombre));
  ipcMain.handle('mcp-org-rename', async (_e, slug: string, nombre: string) => mcpOrgRename(slug, nombre));
  ipcMain.handle('mcp-org-delete', async (_e, slug: string) => mcpOrgDelete(slug));

  // Estado del lienzo publicado por el renderer: lo lee `get_app_state` para que
  // el agente externo no diseñe ni exporte a ciegas. Es `on` (fire-and-forget):
  // publicar no debe bloquear el render.
  ipcMain.on('mcp-app-state', (_e, state: AppState | null) => setAppState(state, _e.sender.id));
  // Canal de respuesta del renderer para la lectura bajo demanda (artefactos, vistas).
  initAppReadBridge();
  initAppActionBridge();
  initAppCaptureBridge();

  // --- Playground MCP (guía /mcp): ejecutar herramientas por transporte en memoria ---
  ipcMain.handle('mcp-playground-list-tools', async () => playgroundListTools());
  ipcMain.handle('mcp-playground-call', async (_e, name: string, args: unknown) =>
    playgroundCallTool(name, args, _e.sender.id)
  );

  // --- Información del sistema (vista de Configuración) ---
  ipcMain.handle('system-info', async () => getSystemInfo());
  // Consumo de la app para el indicador de IA local junto al botón MCP (#602).
  ipcMain.handle('app-usage', async () => getAppUsage());

  // --- Voz local con Kokoro (#605): mismo esquema que los .litertlm ---
  ipcMain.handle('kokoro-status', async () => kokoroStatus());
  ipcMain.handle('kokoro-download', async (event: IpcMainInvokeEvent) =>
    downloadKokoro((percent) => event.sender.send('kokoro-progress', percent))
  );
  ipcMain.handle('kokoro-delete', async () => deleteKokoro());

  // --- Captura de una región de la página a PNG ---
  // Rasteriza lo REALMENTE pintado (incluye el foreignObject de los nodos, que
  // no se puede rasterizar de forma fiable en el renderer). El renderer encuadra
  // el diagrama y oculta los overlays antes de pedir la captura.
  ipcMain.handle(
    'capture-canvas',
    async (e: IpcMainInvokeEvent, rect: { x: number; y: number; width: number; height: number }) => {
      const img = await e.sender.capturePage({
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
      return img.toDataURL(); // data:image/png;base64,...
    }
  );

  ipcMain.handle('copy-to-clipboard', async (_, text: string) => {
    try {
      clipboard.writeText(text);
      return true;
    } catch (error) {
      console.error('Error copying to clipboard:', error);
      return false;
    }
  });
}
