/**
 * @fileOverview Preferencias del servidor MCP embebido (claves + config cliente).
 *
 * Puro: constantes de localStorage y generación del bloque de configuración
 * que el usuario pega en su cliente MCP (Claude Code / Codex). El estado real
 * del servidor vive en el proceso main (mcp-http.ts).
 */

/** localStorage: "1" si el usuario dejó el servidor activado (auto-arranque). */
export const MCP_ENABLED_KEY = "mcp_server_enabled";
/** localStorage: puerto elegido. */
export const MCP_PORT_KEY = "mcp_server_port";
export const MCP_DEFAULT_PORT = 7331;

/** URL del endpoint MCP para un puerto dado. */
export function mcpUrl(port: number): string {
  return `http://127.0.0.1:${port}/mcp`;
}

/** Bloque .mcp.json listo para pegar en el cliente (transporte HTTP). */
export function clientConfigJson(port: number): string {
  return JSON.stringify(
    {
      mcpServers: {
        "processflow-architect": { type: "http", url: mcpUrl(port) },
      },
    },
    null,
    2
  );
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
 * Bloque .mcp.json del servidor DIRECTO (feature 029): conecta por stdio aunque
 * la app esté cerrada, y si está abierta con el servidor activo le reenvía las
 * llamadas. El binario corre en modo Node: no abre ventana.
 */
export function directClientConfigJson(launch: DirectLaunch, port: number): string {
  return JSON.stringify(
    {
      mcpServers: {
        "processflow-architect": {
          type: "stdio",
          command: launch.execPath,
          args: [launch.entry],
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            PROCESSFLOW_WORKSPACE: launch.workspace,
            // El puerto sólo viaja si el usuario lo cambió: el de fábrica es el default del puente.
            ...(port !== MCP_DEFAULT_PORT ? { PROCESSFLOW_MCP_PORT: String(port) } : {}),
          },
        },
      },
    },
    null,
    2
  );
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
