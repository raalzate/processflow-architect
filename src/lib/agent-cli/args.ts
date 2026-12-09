/**
 * @fileOverview Argumentos con los que se lanza cada CLI (PURO). Feature 020.
 *
 * Verificado en vivo con Claude Code 2.1.293 el 2026-10-07 contra el MCP de la
 * app: `-p` + `stream-json` + `--mcp-config` (http) + `--allowedTools` conecta
 * el servidor y restringe al agente a las tools de la app. Codex (0.171.0) y
 * Antigravity (`agy` 1.4.10) se verificaron en vivo el 2026-12-06 (feature 030,
 * #791) contra el MCP: los dos conectan, llaman SÓLO las tools de la lista
 * permitida y no ejecutan shell ni leen archivos fuera de lo adjuntado. Cómo se
 * logra en cada uno está junto a su lanzamiento, más abajo.
 */

import { MCP_SERVER_NAME, type CliId } from "./types";

export interface LaunchInput {
  cli: CliId;
  /** Mensaje del humano. */
  prompt: string;
  /** URL del servidor MCP de la app (`http://127.0.0.1:<puerto>/mcp`). */
  mcpUrl: string;
  /** Contexto de la caja, añadido al prompt de sistema del CLI. */
  systemPrompt: string;
  /** Sesión previa para continuar la conversación. */
  sessionId?: string;
  /** Modelo del CLI (alias de `CLI_MODELOS`); sin esto, el que tenga configurado el usuario. */
  model?: string;
  /** Tope de turnos por mensaje: un agente que se va de tema no corre sin fin. */
  maxTurns?: number;
  /**
   * Carpetas que el humano adjuntó como contexto (#460): rutas ABSOLUTAS. El
   * agente las puede LEER (Read, Glob, Grep) y nada más.
   */
  dirs?: string[];
}

/** Herramientas de sólo lectura que se habilitan cuando hay carpetas adjuntas (#460). */
export const READ_ONLY_TOOLS = ["Read", "Glob", "Grep"] as const;

/** Lo que el agente nunca puede hacer en una carpeta adjunta: escribir ni ejecutar. */
export const DENIED_TOOLS = ["Bash", "Write", "Edit", "NotebookEdit"] as const;

/**
 * Carpetas utilizables: absolutas, sin repetir. Una relativa dependería del cwd
 * del CLI (que es neutral a propósito) y una que empieza con «-» la leería el CLI
 * como un flag: las dos se descartan acá y no llegan al lanzamiento.
 */
export function carpetasValidas(dirs: readonly string[] | undefined): string[] {
  const absolutas = (dirs ?? []).map((d) => d.trim()).filter((d) => /^(\/|[A-Za-z]:[\\/])/.test(d));
  return [...new Set(absolutas)];
}

export interface Launch {
  command: string;
  args: string[];
  /**
   * Lo que se escribe por stdin y se cierra (#462). Claude recibe el PROMPT por
   * acá, no como argumento: un argumento tiene tope (Linux 128 KiB, Windows
   * 32 KiB por la línea entera) y un prompt con el grafo en TOON lo pasaba
   * (`E2BIG`). Por stdin además no hay forma de que el texto se lea como flag.
   * Verificado en vivo con Claude Code 2.1.293.
   */
  stdin?: string;
  /**
   * Archivos que el main escribe en el directorio de trabajo ANTES de lanzar
   * (#791). Antigravity no acepta la config MCP por flag: la lee de
   * `.agents/mcp_config.json` de su workspace. Rutas relativas, nunca con `..`.
   */
  files?: { path: string; content: string }[];
  /**
   * Subcarpeta del directorio neutral donde corre este lanzamiento. Con `files`
   * es obligatoria: dos fichas abiertas a la vez no pueden pisarse la config.
   */
  subdir?: string;
}

export const DEFAULT_MAX_TURNS = 25;

/**
 * Sin ajustes de usuario ni de proyecto. Verificado en vivo (2026-10-07): lanzado
 * desde un repo con hooks de Claude Code (un `Stop` que bloquea el cierre), el
 * CLI hacía un segundo turno y terminaba en `error_max_turns`. La app no puede
 * depender de lo que el usuario tenga configurado en su ~/.claude ni en el repo
 * desde donde se abrió: la sesión (login) sigue funcionando sin ellos.
 */
export const SIN_AJUSTES_AJENOS = ["--setting-sources", ""] as const;

/**
 * Lanzamiento de TEXTO PURO (feature 021): el CLI como generador para el router
 * de la app. Sin tools, sin MCP, un turno, sin persistir sesión: lo que piensa
 * vuelve como texto y la app decide qué hacer con él (sus tools, su ciclo).
 * Medido con Claude Code 2.1.293: ~3 s de pared, ~US$ 0,10 por llamada.
 */
export interface GenerateInput {
  cli: CliId;
  prompt: string;
  system?: string;
}

/**
 * Codex sin lo que el usuario tenga configurado (#791): `--ignore-user-config`
 * deja afuera su `config.toml` —otros servidores MCP, hooks, permisos— y la
 * sesión (login) sigue saliendo de `CODEX_HOME`; `--ignore-rules`, sus reglas
 * de ejecución. Es el equivalente de `SIN_AJUSTES_AJENOS`. Verificado en vivo
 * con codex-cli 0.171.0.
 */
export const CODEX_SIN_AJUSTES_AJENOS = ["--skip-git-repo-check", "--ignore-user-config", "--ignore-rules"] as const;

/**
 * `-` final: Codex lee el prompt de stdin (#791), igual que Claude desde #462.
 * Antes iba como argumento detrás de `--`, con el tope de argv (`E2BIG`) que un
 * prompt con el grafo en TOON pasaba.
 */
const PROMPT_POR_STDIN = "-";

/** Los CLI sin flag de prompt de sistema lo reciben dentro del mensaje. */
const conSistema = (system: string | undefined, prompt: string): string =>
  system?.trim() ? `${system}\n\n---\n\n${prompt}` : prompt;

/**
 * Mensaje de entrada de `agy --input-format stream-json`: un objeto por línea con
 * `event: "user"`. Verificado en vivo con agy 1.4.10 (con otro `event` lo ignora).
 * Por stdin, igual que Claude (#462): sin tope de argv y sin leerse como flag.
 */
export const agyStdin = (prompt: string): string =>
  `${JSON.stringify({ event: "user", message: { role: "user", content: prompt } })}\n`;

export function buildGenerateLaunch(input: GenerateInput): Launch {
  if (input.cli === "agy") {
    return {
      command: "agy",
      stdin: agyStdin(conSistema(input.system, input.prompt)),
      // `-p=` vacío: el turno sale de stdin. `-p` suelto se tragaba el flag que
      // lo seguía como prompt (verificado), por eso va pegado y al final.
      args: ["--input-format", "stream-json", "--output-format", "stream-json", "--disable-slash-commands", "-p="],
    };
  }
  if (input.cli === "claude") {
    return {
      command: "claude",
      // Prompt por stdin (#462). `stream-json`: el CLI escribe eventos mientras
      // trabaja, así el timeout mide INACTIVIDAD y no el total, y el `result`
      // trae el costo para el tope de gasto. Sin `--include-partial-messages` el
      // CLI calla hasta tener la respuesta ENTERA: una generación larga caía en el
      // corte de inactividad aunque estuviera escribiendo (#820).
      stdin: input.prompt,
      args: [
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--max-turns",
        "1",
        "--tools",
        "",
        "--mcp-config",
        JSON.stringify({ mcpServers: {} }),
        "--strict-mcp-config",
        "--no-session-persistence",
        ...SIN_AJUSTES_AJENOS,
        ...(input.system ? ["--append-system-prompt", input.system] : []),
        "-p",
      ],
    };
  }
  return {
    command: "codex",
    stdin: conSistema(input.system, input.prompt),
    // Generador puro: sin shell y en sandbox de sólo lectura, lo que piensa vuelve como texto.
    args: ["exec", "--json", ...CODEX_SIN_AJUSTES_AJENOS, "-s", "read-only", "-c", "features.shell_tool=false", PROMPT_POR_STDIN],
  };
}

/**
 * Tools del MCP de la app que el agente del chat puede usar SIN preguntar
 * (#461). Antes era `mcp__processflow__*`, y en modo `-p` todo lo permitido se
 * aprueba solo: un archivo de una carpeta adjunta podía inducirlo a llamar
 * `delete_view` o `set_view_graph`. Ahora: leer la caja y su contexto, y
 * escribir SÓLO en la caja abierta —su spec, y desde #643 sus tecnologías,
 * icono y referencias—; el servidor rechaza cualquier otra (`errorDeAlcance`).
 * Lo demás queda denegado.
 */
export const CHAT_MCP_TOOLS = [
  "get_app_state",
  "get_focused_element",
  "get_view",
  "list_views",
  "list_element_docs",
  "read_element_doc",
  "search_docs",
  "list_icons",
  "set_view_element_spec",
  "update_view_element",
] as const;

export const chatMcpAllowlist = (): string[] => CHAT_MCP_TOOLS.map((t) => `mcp__${MCP_SERVER_NAME}__${t}`);

/** Config MCP inline que entiende `claude --mcp-config`. */
export function claudeMcpConfig(mcpUrl: string): string {
  return JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { type: "http", url: mcpUrl } } });
}

/** Hash corto y estable (djb2) para nombrar la carpeta de un lanzamiento. */
const huella = (texto: string): string => {
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/**
 * Codex (#791). La barrera, verificada en vivo con codex-cli 0.171.0:
 * - `enabled_tools`: el servidor MCP sólo expone la lista permitida (pedirle
 *   `list_icons` fuera de la lista dio «no existe»);
 * - `default_tools_approval_mode="approve"`: sin esto `exec` rechaza TODA tool
 *   MCP («requires approval, but approval policy is never»);
 * - `features.shell_tool=false` sin carpetas adjuntas: no hay shell que correr;
 *   con carpetas la necesita para leerlas, y queda en sandbox de sólo lectura.
 * `-s` y `-C` van ANTES de `resume`: ese subcomando no los acepta.
 */
function codexChat(input: LaunchInput, dirs: string[]): Launch {
  const servidor = `mcp_servers.${MCP_SERVER_NAME}`;
  const previos = ["-s", "read-only", ...(dirs[0] ? ["-C", dirs[0]] : [])];
  const comunes = [
    "--json",
    ...CODEX_SIN_AJUSTES_AJENOS,
    "-c",
    `${servidor}.url="${input.mcpUrl}"`,
    "-c",
    `${servidor}.enabled_tools=${JSON.stringify(CHAT_MCP_TOOLS)}`,
    "-c",
    `${servidor}.default_tools_approval_mode="approve"`,
    ...(dirs.length ? [] : ["-c", "features.shell_tool=false"]),
    ...(input.model ? ["-m", input.model] : []),
    PROMPT_POR_STDIN,
  ];
  return {
    command: "codex",
    // El contexto de la caja va sólo en el primer mensaje: al reanudar ya está en la sesión.
    stdin: input.sessionId ? input.prompt : conSistema(input.systemPrompt, input.prompt),
    args: ["exec", ...previos, ...(input.sessionId ? ["resume", input.sessionId] : []), ...comunes],
  };
}

/** Permisos de Antigravity para el chat: sólo el MCP de la app; ni shell ni escritura. */
export function agyPermisos(conCarpetas: boolean): { permissions: { allow: string[]; deny: string[] } } {
  return {
    permissions: {
      allow: [`mcp(${MCP_SERVER_NAME}/*)`],
      // Sin carpetas adjuntas tampoco lee archivos: no tiene nada que leer.
      deny: ["command(*)", "write_file(*)", ...(conCarpetas ? [] : ["read_file(*)"])],
    },
  };
}

/** `.agents/mcp_config.json` del workspace de Antigravity: el MCP de la app y su lista permitida. */
export function agyMcpConfig(mcpUrl: string): string {
  return JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { serverUrl: mcpUrl, enabledTools: [...CHAT_MCP_TOOLS] } } }, null, 2);
}

/**
 * Antigravity (#791). No tiene config MCP por flag: la lee del workspace, así
 * que el lanzamiento declara el archivo y el main lo escribe en una carpeta
 * propia (por caja: la URL lleva el `?focus=`). La barrera, verificada en vivo
 * con agy 1.4.10: `enabledTools` limita el servidor a la lista permitida, y
 * `--settings` —sólo para esta sesión, no se guarda— permite ese MCP y deniega
 * shell y escritura (en modo `-p` lo que pide permiso se deniega solo).
 */
function agyChat(input: LaunchInput, dirs: string[]): Launch {
  return {
    command: "agy",
    stdin: agyStdin(input.sessionId ? input.prompt : conSistema(input.systemPrompt, input.prompt)),
    subdir: `agy-${huella(input.mcpUrl)}`,
    files: [{ path: ".agents/mcp_config.json", content: agyMcpConfig(input.mcpUrl) }],
    args: [
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--disable-slash-commands",
      "--settings",
      JSON.stringify(agyPermisos(dirs.length > 0)),
      ...dirs.flatMap((d) => ["--add-dir", d]),
      ...(input.model ? ["--model", input.model] : []),
      ...(input.sessionId ? ["--conversation", input.sessionId] : []),
      "-p=",
    ],
  };
}

export function buildLaunch(input: LaunchInput): Launch {
  const maxTurns = String(input.maxTurns ?? DEFAULT_MAX_TURNS);
  const dirs = carpetasValidas(input.dirs);
  if (input.cli === "claude") {
    return {
      command: "claude",
      stdin: input.prompt, // #462: por stdin, sin tope de argv ni riesgo de flag
      args: [
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--mcp-config",
        claudeMcpConfig(input.mcpUrl),
        // Sólo el MCP de la app: lo que el usuario tenga en su ~/.claude no entra.
        "--strict-mcp-config",
        ...SIN_AJUSTES_AJENOS,
        // Carpetas adjuntas (#460): acceso de LECTURA y nada más. `--add-dir` es
        // variádico; cada ruta va con su propio flag para no tragarse lo que sigue.
        ...dirs.flatMap((d) => ["--add-dir", d]),
        "--allowedTools",
        ...chatMcpAllowlist(),
        ...(dirs.length ? READ_ONLY_TOOLS : []),
        "--disallowedTools",
        ...DENIED_TOOLS,
        "--append-system-prompt",
        input.systemPrompt,
        "--max-turns",
        maxTurns,
        ...(input.model ? ["--model", input.model] : []),
        ...(input.sessionId ? ["--resume", input.sessionId] : []),
        "-p",
      ],
    };
  }
  return input.cli === "agy" ? agyChat(input, dirs) : codexChat(input, dirs);
}
