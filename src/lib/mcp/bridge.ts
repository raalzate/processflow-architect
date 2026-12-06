/**
 * @fileOverview Puente del servidor MCP DIRECTO (PURO). Feature 029, #780.
 *
 * El servidor directo arranca por stdio sin la app: un cliente MCP conecta desde
 * cualquier carpeta aunque Processflow esté cerrado. Si la app está abierta con
 * su servidor, cada petición se atiende ALLÁ —lienzo en vivo, cursor, pantalla—
 * y si no, acá, sobre el mismo workspace. Antes la única entrada fuera del repo
 * era la URL de la app, que fallaba al conectar con la app cerrada.
 *
 * Acá vive lo que se decide; `main/services/mcp-direct.ts` sólo lo cablea.
 */

import { MCP_DEFAULT_PORT } from "../mcp-settings";

/** Carpeta de datos de la app en desarrollo: el `name` de package.json. */
const APP_DIR = "processflow-architect";

/** Puerto de la app a sondear: el dado si es válido; si no, el de fábrica. */
export function puertoDeApp(raw: string | number | undefined | null): number {
  const n = typeof raw === "number" ? raw : parseInt(String(raw ?? ""), 10);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : MCP_DEFAULT_PORT;
}

/** El puente sólo habla con esta máquina: la URL no se compone con nada externo. */
export function urlDeApp(port: number): string {
  return `http://127.0.0.1:${puertoDeApp(port)}/mcp`;
}

/**
 * Workspace de la app (`userData/mcp-workspace`) sin Electron: es lo que hace que
 * lo diseñado con la app cerrada sea lo mismo que la app ve al abrirse.
 */
export function workspaceDeApp(entorno: {
  platform: string;
  home: string;
  env?: Record<string, string | undefined>;
}): string {
  const { platform, home, env = {} } = entorno;
  if (platform === "win32") {
    const base = env.APPDATA || `${home}\\AppData\\Roaming`;
    return `${base}\\${APP_DIR}\\mcp-workspace`;
  }
  const base =
    platform === "darwin" ? `${home}/Library/Application Support` : env.XDG_CONFIG_HOME || `${home}/.config`;
  return `${base}/${APP_DIR}/mcp-workspace`;
}

export type Destino = { destino: "app" } | { destino: "local" } | { destino: "error"; mensaje: string };

/** Quién atiende una llamada. La app, si está; si no, lo local que alcance. */
export function elegirDestino(pedido: {
  appViva: boolean;
  herramienta: string;
  locales: readonly string[];
  port: number;
}): Destino {
  if (pedido.appViva) return { destino: "app" };
  if (pedido.locales.includes(pedido.herramienta)) return { destino: "local" };
  return { destino: "error", mensaje: mensajeSinApp(pedido.herramienta, pedido.port) };
}

export function mensajeSinApp(herramienta: string, port: number): string {
  return [
    `"${herramienta}" necesita la app abierta: trabaja sobre el lienzo, y ahora el servidor directo está solo (no hay app en ${urlDeApp(port)}).`,
    "Pedile al usuario que abra Processflow Architect y active Ajustes → Servidor MCP. No hace falta reconectar: la próxima llamada ya pasa por la app.",
    "Mientras tanto podés diseñar en el workspace (create_diagram, add_node, add_edge, validate_diagram, review_diagram…) y entregar después con export_to_app.",
  ].join("\n");
}

/** Lo que se le dice al cliente al conectar: los dos modos y que el cambio es solo. */
export function instruccionesDelPuente(port: number): string {
  return [
    `Servidor directo de Processflow Architect. Si la app está abierta con Ajustes → Servidor MCP activo (${urlDeApp(port)}), las llamadas se atienden en ella: las ediciones de vista se ven en el lienzo al momento, con tu cursor; empezá por get_app_state y get_screen.`,
    "Si la app está cerrada trabajás sobre el workspace (diseñar, validar, revisar). Las herramientas del lienzo (get_app_state, get_screen, point_at, add_view_element, export_as_view…) aparecen solas cuando el usuario abre la app: no hace falta reconectar.",
  ].join("\n");
}

/** ¿Cambió lo que el cliente puede llamar? Sólo entonces se avisa `tools/list_changed`. */
export function cambioDeLista(antes: readonly string[] | null, ahora: readonly string[]): boolean {
  if (!antes) return false;
  if (antes.length !== ahora.length) return true;
  const previos = new Set(antes);
  return ahora.some((n) => !previos.has(n));
}

/** Valor de `--flag <valor>` o `--flag=valor`. */
export function argumento(args: readonly string[], nombre: string): string | undefined {
  const i = args.indexOf(`--${nombre}`);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith("--")) return args[i + 1];
  const pegado = args.find((a) => a.startsWith(`--${nombre}=`));
  return pegado?.slice(nombre.length + 3) || undefined;
}

export interface ConfigDirecta {
  workspace: string;
  port: number;
  diagram?: string;
  project?: string;
  org?: string;
}

/** Configuración del servidor directo: argumentos → entorno → lo de la app. */
export function configDirecta(
  args: readonly string[],
  env: Record<string, string | undefined>,
  sistema: { platform: string; home: string }
): ConfigDirecta {
  return {
    workspace: env.PROCESSFLOW_WORKSPACE || workspaceDeApp({ ...sistema, env }),
    port: puertoDeApp(argumento(args, "app-port") ?? env.PROCESSFLOW_MCP_PORT),
    diagram: argumento(args, "diagram") || env.PROCESSFLOW_DIAGRAM || undefined,
    project: argumento(args, "project") || env.PROCESSFLOW_PROJECT || undefined,
    org: argumento(args, "org") || env.PROCESSFLOW_ORG || undefined,
  };
}
