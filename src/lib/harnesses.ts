/**
 * @fileOverview Registro de arneses de agente (PURO). Feature 030, #791.
 *
 * La app nació hablándole a Claude Code: el bloque de conexión MCP era su
 * `.mcp.json`, los skills iban a `.claude/skills` y los textos lo nombraban.
 * Quien usa Codex, Antigravity u opencode tenía que traducir todo a mano. Acá
 * está, una sola vez, lo que cambia de un arnés a otro —formato y archivo de la
 * config MCP, comando de alta, carpetas de skills, cómo se invoca un skill—; lo
 * demás (Ajustes, la guía `/mcp`, `npm run mcp:config`, `install_skill`) lo lee
 * de acá. Sumar un arnés es sumar una entrada, no buscar literales.
 *
 * Formatos verificados en vivo el 2026-12-06 con Claude Code 2.1.337,
 * codex-cli 0.171.0, agy 1.4.10 y opencode 1.14.25.
 */

export type HarnessId = "claude" | "codex" | "agy" | "opencode";

export const HARNESS_IDS: readonly HarnessId[] = ["claude", "codex", "agy", "opencode"] as const;

export interface Harness {
  id: HarnessId;
  label: string;
  /** Ejecutable del CLI. */
  command: string;
  /** Archivo de usuario donde vive la config MCP (para decirle al humano dónde pegar). */
  mcpFile: string;
  /** Carpeta de skills relativa a la raíz del proyecto. */
  skillsProject: string;
  /** Carpeta de skills global, relativa al HOME. */
  skillsUser: string;
  /** Cómo se invoca un skill ya instalado. */
  invocar: (skillId: string) => string;
  /** El `clientInfo.name` (o User-Agent) con que se presenta al servidor MCP. */
  cliente: RegExp;
}

export const HARNESSES: Record<HarnessId, Harness> = {
  claude: {
    id: "claude",
    label: "Claude Code",
    command: "claude",
    mcpFile: ".mcp.json del proyecto, o ~/.claude.json",
    skillsProject: ".claude/skills",
    skillsUser: ".claude/skills",
    invocar: (id) => `/${id}`,
    cliente: /claude/i,
  },
  codex: {
    id: "codex",
    label: "Codex",
    command: "codex",
    mcpFile: "~/.codex/config.toml",
    skillsProject: ".agents/skills",
    skillsUser: ".agents/skills",
    invocar: (id) => `$${id}`,
    cliente: /codex/i,
  },
  agy: {
    id: "agy",
    label: "Antigravity",
    command: "agy",
    mcpFile: "~/.gemini/config/mcp_config.json",
    skillsProject: ".agents/skills",
    skillsUser: ".gemini/config/skills",
    invocar: (id) => `/${id}`,
    cliente: /antigravity|\bagy\b|gemini/i,
  },
  opencode: {
    id: "opencode",
    label: "opencode",
    command: "opencode",
    mcpFile: "~/.config/opencode/opencode.json",
    skillsProject: ".opencode/skills",
    skillsUser: ".config/opencode/skills",
    invocar: (id) => `pedile que use el skill «${id}»`,
    cliente: /opencode/i,
  },
};

export const esHarnessId = (x: unknown): x is HarnessId =>
  typeof x === "string" && (HARNESS_IDS as readonly string[]).includes(x);

/** Arnés de un cliente MCP por cómo se presenta; null si no se reconoce. */
export function harnessDeCliente(nombre: string | null | undefined): HarnessId | null {
  const n = (nombre ?? "").trim();
  if (!n) return null;
  return HARNESS_IDS.find((id) => HARNESSES[id].cliente.test(n)) ?? null;
}

/** Carpeta de skills de un arnés, relativa a la raíz del proyecto o al HOME. */
export function carpetaDeSkills(harness: HarnessId, scope: "project" | "user"): string {
  return scope === "user" ? HARNESSES[harness].skillsUser : HARNESSES[harness].skillsProject;
}

/** Un servidor MCP tal como hay que declararlo en el cliente. */
export type McpServerSpec =
  | { kind: "http"; url: string }
  | { kind: "stdio"; command: string; args: string[]; env?: Record<string, string> };

export interface McpConfigBlock {
  harness: HarnessId;
  format: "json" | "toml";
  /** Dónde va el bloque. */
  file: string;
  /** El bloque, listo para pegar. */
  text: string;
  /** Comando equivalente del CLI, si lo tiene. */
  command: string | null;
}

/** Comillas simples de shell POSIX: lo único que no sobrevive adentro es la propia comilla. */
const sh = (s: string): string => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** Cadena TOML básica: JSON la escapa igual para lo que acá viaja (rutas, URLs). */
const toml = (s: string): string => JSON.stringify(s);

const envDe = (spec: McpServerSpec): [string, string][] =>
  spec.kind === "stdio" ? Object.entries(spec.env ?? {}) : [];

function bloqueClaude(nombre: string, spec: McpServerSpec): Pick<McpConfigBlock, "format" | "text" | "command"> {
  const servidor =
    spec.kind === "http"
      ? { type: "http", url: spec.url }
      : { type: "stdio", command: spec.command, args: spec.args, ...(envDe(spec).length ? { env: spec.env } : {}) };
  return {
    format: "json",
    text: JSON.stringify({ mcpServers: { [nombre]: servidor } }, null, 2),
    command: `claude mcp add-json ${sh(nombre)} ${sh(JSON.stringify(servidor))} --scope user`,
  };
}

function bloqueCodex(nombre: string, spec: McpServerSpec): Pick<McpConfigBlock, "format" | "text" | "command"> {
  // Una tabla TOML admite claves sin comillas con letras, dígitos, «-» y «_»; el resto, entre comillas.
  const clave = /^[A-Za-z0-9_-]+$/.test(nombre) ? nombre : toml(nombre);
  if (spec.kind === "http") {
    return {
      format: "toml",
      text: `[mcp_servers.${clave}]\nurl = ${toml(spec.url)}\n`,
      command: `codex mcp add ${sh(nombre)} --url ${sh(spec.url)}`,
    };
  }
  const env = envDe(spec);
  return {
    format: "toml",
    text:
      `[mcp_servers.${clave}]\ncommand = ${toml(spec.command)}\nargs = [${spec.args.map(toml).join(", ")}]\n` +
      (env.length ? `\n[mcp_servers.${clave}.env]\n${env.map(([k, v]) => `${k} = ${toml(v)}`).join("\n")}\n` : ""),
    command: `codex mcp add ${sh(nombre)} ${env.map(([k, v]) => `--env ${sh(`${k}=${v}`)} `).join("")}-- ${[spec.command, ...spec.args].map(sh).join(" ")}`,
  };
}

function bloqueAgy(nombre: string, spec: McpServerSpec): Pick<McpConfigBlock, "format" | "text" | "command"> {
  const env = envDe(spec);
  const servidor =
    spec.kind === "http"
      ? { serverUrl: spec.url }
      : { command: spec.command, args: spec.args, ...(env.length ? { env: spec.env } : {}) };
  return {
    format: "json",
    text: JSON.stringify({ mcpServers: { [nombre]: servidor } }, null, 2),
    // Los flags van ANTES del nombre (agy los rechaza después); `--` protege args que empiezan con «-».
    command:
      spec.kind === "http"
        ? `agy mcp add ${sh(nombre)} ${sh(spec.url)}`
        : `agy mcp add ${env.map(([k, v]) => `-e ${sh(`${k}=${v}`)} `).join("")}${sh(nombre)} -- ${[spec.command, ...spec.args].map(sh).join(" ")}`,
  };
}

function bloqueOpencode(nombre: string, spec: McpServerSpec): Pick<McpConfigBlock, "format" | "text" | "command"> {
  const env = envDe(spec);
  const servidor =
    spec.kind === "http"
      ? { type: "remote", url: spec.url, enabled: true }
      : { type: "local", command: [spec.command, ...spec.args], enabled: true, ...(env.length ? { environment: spec.env } : {}) };
  return {
    format: "json",
    text: JSON.stringify({ $schema: "https://opencode.ai/config.json", mcp: { [nombre]: servidor } }, null, 2),
    // `opencode mcp add` es interactivo: no hay comando de una línea que ofrecer.
    command: null,
  };
}

const BLOQUES: Record<HarnessId, (nombre: string, spec: McpServerSpec) => Pick<McpConfigBlock, "format" | "text" | "command">> = {
  claude: bloqueClaude,
  codex: bloqueCodex,
  agy: bloqueAgy,
  opencode: bloqueOpencode,
};

/** El bloque de conexión de un servidor MCP en el formato de un arnés. */
export function mcpConfigBlock(harness: HarnessId, nombre: string, spec: McpServerSpec): McpConfigBlock {
  return { harness, file: HARNESSES[harness].mcpFile, ...BLOQUES[harness](nombre, spec) };
}
