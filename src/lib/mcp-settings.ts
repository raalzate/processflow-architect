/**
 * @fileOverview Preferencias del servidor MCP embebido (claves + config cliente).
 *
 * Puro: constantes de localStorage y generación del bloque de configuración
 * que el usuario pega en su cliente MCP, en el formato de su arnés (el registro
 * está en `harnesses.ts`). El estado real del servidor vive en el proceso main
 * (mcp-http.ts).
 */

import { mcpConfigBlock, type HarnessId, type McpConfigBlock, type McpServerSpec } from "./harnesses";

/** localStorage: "1" si el usuario dejó el servidor activado (auto-arranque). */
export const MCP_ENABLED_KEY = "mcp_server_enabled";
/** localStorage: puerto elegido. */
export const MCP_PORT_KEY = "mcp_server_port";
export const MCP_DEFAULT_PORT = 7331;

/** URL del endpoint MCP para un puerto dado. */
export function mcpUrl(port: number): string {
  return `http://127.0.0.1:${port}/mcp`;
}

/** Nombre con el que el servidor queda registrado en el cliente del usuario. */
export const MCP_CLIENT_NAME = "processflow-architect";

/** El servidor de la app (HTTP): sólo conecta con la app abierta y el servidor activo. */
export const appServerSpec = (port: number): McpServerSpec => ({ kind: "http", url: mcpUrl(port) });

/** Bloque de conexión al servidor de la app, en el formato del arnés (feature 030). */
export function clientConfigBlock(harness: HarnessId, port: number): McpConfigBlock {
  return mcpConfigBlock(harness, MCP_CLIENT_NAME, appServerSpec(port));
}

/** Bloque .mcp.json listo para pegar en Claude Code (transporte HTTP). */
export function clientConfigJson(port: number): string {
  return clientConfigBlock("claude", port).text;
}

/** Con qué se lanza el servidor directo desde la app instalada (lo informa el main). */
export interface DirectLaunch {
  /** El binario de la app. */
  execPath: string;
  /** `build/main/mcp-stdio.js` dentro de los recursos de la app. */
  entry: string;
  /** `userData/mcp-workspace`: el mismo workspace que usa la app abierta. */
  workspace: string;
}

/**
 * El servidor DIRECTO (feature 029): conecta por stdio aunque la app esté
 * cerrada, y si está abierta con el servidor activo le reenvía las llamadas. El
 * binario corre en modo Node: no abre ventana.
 */
export const directServerSpec = (launch: DirectLaunch, port: number): McpServerSpec => ({
  kind: "stdio",
  command: launch.execPath,
  args: [launch.entry],
  env: {
    ELECTRON_RUN_AS_NODE: "1",
    PROCESSFLOW_WORKSPACE: launch.workspace,
    // El puerto sólo viaja si el usuario lo cambió: el de fábrica es el default del puente.
    ...(port !== MCP_DEFAULT_PORT ? { PROCESSFLOW_MCP_PORT: String(port) } : {}),
  },
});

/** Bloque de conexión directa en el formato del arnés (feature 030). */
export function directClientConfigBlock(harness: HarnessId, launch: DirectLaunch, port: number): McpConfigBlock {
  return mcpConfigBlock(harness, MCP_CLIENT_NAME, directServerSpec(launch, port));
}

/** Bloque .mcp.json del servidor directo para Claude Code. */
export function directClientConfigJson(launch: DirectLaunch, port: number): string {
  return directClientConfigBlock("claude", launch, port).text;
}

/** Lee la preferencia persistida (enabled + puerto validado). */
export function readMcpPrefs(storage: Pick<Storage, "getItem">): {
  enabled: boolean;
  port: number;
} {
  let enabled = false;
  let port = MCP_DEFAULT_PORT;
  try {
    enabled = storage.getItem(MCP_ENABLED_KEY) === "1";
    const p = parseInt(storage.getItem(MCP_PORT_KEY) || "", 10);
    if (Number.isFinite(p) && p >= 1024 && p <= 65535) port = p;
  } catch {
    /* storage no disponible */
  }
  return { enabled, port };
}
