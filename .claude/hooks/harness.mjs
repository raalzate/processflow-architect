/**
 * Plomería compartida de los hooks del arnés.
 *
 * Los hooks son genéricos a propósito: TODO lo específico del repo vive en
 * `.claude/harness.config.json`. Cambiar una regla debe ser editar JSON, no código.
 *
 * Contrato con Claude Code:
 *  - la entrada llega como JSON por stdin;
 *  - exit 0 = seguir (stdout de UserPromptSubmit/SessionStart entra al contexto);
 *  - exit 2 = bloquear, y stderr es lo que lee el agente.
 *
 * Otros arneses (feature 030, #791). Los mismos hooks corren en Codex: su
 * `hooks.json` (generado por `scripts/harness-project.mjs`) los llama con
 * `--harness=codex`. Lo que cambia, verificado en vivo con codex-cli 0.171.0:
 *  - una edición llega como `apply_patch`, con el parche en texto y varias
 *    rutas posibles (`targetPaths`, `proposedContent`);
 *  - el contexto no entra por stdout plano sino como JSON
 *    `hookSpecificOutput.additionalContext` (`allow`).
 * El bloqueo (exit 2 + stderr) y los nombres de campo son los mismos.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Raíz del repo: dos niveles arriba de .claude/hooks/ (fileURLToPath: rutas con espacios). */
export const REPO_ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

export const CONFIG_PATH = path.join(REPO_ROOT, ".claude", "harness.config.json");

/** Lee el JSON de stdin. Si no hay entrada válida, devuelve {} (nunca revienta el turno). */
export async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    const input = JSON.parse(raw);
    eventoActual = typeof input?.hook_event_name === "string" ? input.hook_event_name : "";
    return input;
  } catch {
    return {};
  }
}

/** Carga la config del arnés. Un config ausente o inválido NO debe bloquear al humano. */
export function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    return null;
  }
}

/** Arnés que invoca este hook: `--harness=<id>` en el comando; sin él, Claude Code. */
export const HARNESS = process.argv.find((a) => a.startsWith("--harness="))?.slice("--harness=".length) || "claude";

/** Eventos cuyo stdout es contexto para el modelo. */
const EVENTOS_CON_CONTEXTO = new Set(["SessionStart", "UserPromptSubmit"]);
let eventoActual = "";

/** Bloquea la herramienta/el cierre. El mensaje es lo único que el agente ve. */
export function deny(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

/** Deja pasar. */
export function allow(message) {
  if (message) process.stdout.write(`${contexto(message, HARNESS, eventoActual)}\n`);
  process.exit(0);
}

/** Cómo se le entrega contexto a cada arnés. Codex ignora el stdout plano. */
export function contexto(message, harness = HARNESS, evento = eventoActual) {
  if (harness !== "codex" || !EVENTOS_CON_CONTEXTO.has(evento)) return message;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: evento, additionalContext: message } });
}

const relativa = (raw, cwd) => {
  const abs = path.isAbsolute(raw) ? raw : path.join(cwd ?? REPO_ROOT, raw);
  return path.relative(REPO_ROOT, abs).split(path.sep).join("/");
};

/** Texto del parche de un `apply_patch` (Codex), o "" si la herramienta es otra. */
function parche(input) {
  if (input?.tool_name !== "apply_patch") return "";
  const ti = input?.tool_input ?? {};
  return [ti.command, ti.input, ti.patch].find((x) => typeof x === "string") ?? "";
}

/**
 * TODAS las rutas que la herramienta va a tocar, relativas al repo. Write/Edit
 * tocan una; un `apply_patch` puede traer varias (`*** Add|Update|Delete File:`
 * y `*** Move to:`), y cada una pasa por los mismos guardas.
 */
export function targetPaths(input) {
  const p = parche(input);
  if (p) {
    const rutas = [...p.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map((m) => m[1].trim());
    return [...new Set(rutas.filter(Boolean).map((r) => relativa(r, input?.cwd)))];
  }
  const una = targetPath(input);
  return una ? [una] : [];
}

/** Ruta del archivo que la herramienta va a tocar, relativa al repo y con `/`. */
export function targetPath(input) {
  const raw = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path ?? "";
  if (!raw) return "";
  return relativa(raw, input?.cwd);
}

/** Contenido que la herramienta quiere escribir (Write, Edit o MultiEdit). */
export function proposedContent(input) {
  const p = parche(input);
  // De un parche, lo propuesto son las líneas que AGREGA (sin el «+» del diff).
  if (p) {
    return p
      .split("\n")
      .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
      .map((l) => l.slice(1))
      .join("\n");
  }
  const ti = input?.tool_input ?? {};
  if (typeof ti.content === "string") return ti.content;
  if (typeof ti.new_string === "string") return ti.new_string;
  if (Array.isArray(ti.edits)) return ti.edits.map((e) => e?.new_string ?? "").join("\n");
  return "";
}

/** Primer patrón de `rules` que casa con `text` (cada regla es {pattern, ...}). */
export function firstMatch(rules, text, flags = "i") {
  for (const rule of rules ?? []) {
    let re;
    try {
      re = new RegExp(rule.pattern, flags);
    } catch {
      continue; // patrón inválido: lo caza el self-test, no el turno del usuario
    }
    if (re.test(text)) return rule;
  }
  return null;
}

/** true si la ruta cae bajo alguno de los prefijos dados. */
export function underAny(relPath, prefixes) {
  return (prefixes ?? []).some((p) => relPath === p || relPath.startsWith(p.endsWith("/") ? p : `${p}/`));
}

/**
 * Carpeta de git REAL del repo. En un clon es `<raíz>/.git`; en un `git worktree`
 * `.git` es un ARCHIVO con `gitdir: <ruta>` y la carpeta vive en otro lado (#818).
 * Se lee el archivo y no se llama a `git rev-parse`: los hooks corren en cada turno.
 */
export function carpetaGit(root = REPO_ROOT) {
  const punto = path.join(root, ".git");
  try {
    if (fs.statSync(punto).isFile()) {
      const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(punto, "utf8"));
      if (m) return path.resolve(root, m[1].trim());
    }
  } catch {
    /* sin .git: se devuelve la ruta de siempre y el que escriba verá el error real */
  }
  return punto;
}

/**
 * Ruta absoluta de un marcador del arnés. Los que el config declara bajo `.git/` van
 * a la carpeta de git real: `path.join(raíz, ".git/…")` chocaba en un worktree con EEXIST.
 */
export function rutaDeMarcador(rel, root = REPO_ROOT) {
  const partes = rel.split(/[\\/]/);
  return partes[0] === ".git" ? path.join(carpetaGit(root), ...partes.slice(1)) : path.join(root, rel);
}

/** Marca que hay código editado sin gate verde (lo lee el hook Stop). */
export function markGateDirty(config) {
  const marker = config?.gate?.marker;
  if (!marker) return;
  const abs = rutaDeMarcador(marker);
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, new Date().toISOString());
  } catch {
    /* si no se puede marcar, el gate sigue siendo responsabilidad del agente */
  }
}

/**
 * Qué ejecuta un hook declarado en `settings.json`: `{file, tipo, etiqueta}`, o `null`.
 *
 * NO todo hook es `node <archivo>`: un repo real declara binarios externos y usa
 * `$CLAUDE_PROJECT_DIR` con comillas, como recomienda la documentación de Claude Code.
 * Asumir `node <archivo>` daba falso rojo sobre hooks que existían y funcionaban.
 *
 * Vive acá y no en el script que lo usaba porque ya son dos los que necesitan leer esa
 * declaración —el self-test y la medición de latencia—, y dos parsers del mismo formato
 * son dos verdades: el día que un repo escriba su comando distinto, uno de los dos miente.
 */
export function parseHookCommand(comando) {
  const limpio = String(comando ?? "")
    .replace(/["']/g, "")
    .replace(/\$\{?CLAUDE_PROJECT_DIR\}?\/?/g, "")
    .trim();
  if (!limpio) return null;

  const conNode = /(?:^|\s)node\s+(?:--\S+\s+)*(\S+)/.exec(limpio);
  // Con `node` el archivo es del repo y se le puede exigir que parsee.
  if (conNode) return { file: conNode[1], tipo: "script", etiqueta: conNode[1] };

  // Sin `node`: un ejecutable. De un binario externo sólo se puede afirmar que EXISTE.
  return { file: limpio.split(/\s+/)[0], tipo: "ejecutable", etiqueta: limpio.split(/\s+/)[0] };
}

/**
 * Windows no ejecuta `npm`, `npx` ni `gradlew` directamente: son `.cmd`/`.bat`, y Node los
 * rechaza con EINVAL salvo que se los busque con su extensión real. Fuera de Windows esto
 * devuelve el nombre tal cual y no cambia nada. Vive acá y no en el gate porque ya son dos los
 * que lanzan comandos del config —el gate y el panel—, y la alternativa (`shell: true`) es
 * interpolar datos del config en una línea de comandos.
 */
export function resolverEjecutable(cmd) {
  if (process.platform === "win32" && cmd === "bash") {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
      const gitBash = path.join(root, "Git", "bin", "bash.exe");
      if (fs.existsSync(gitBash)) return gitBash;
    }
  }
  if (process.platform !== "win32" || path.extname(cmd)) return cmd;
  const exts = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const dirs = [REPO_ROOT, ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean)];
  for (const dir of dirs) {
    for (const ext of exts) {
      const cand = path.join(dir, cmd + ext);
      if (fs.existsSync(cand)) return cand;
    }
  }
  return cmd; // que falle con su propio mensaje: adivinar acá sería peor
}

/** Run npm's JavaScript CLI with Node: Windows cannot spawn .cmd without a shell. */
export function resolverComando(argv) {
  if (process.platform === "win32" && ["npm", "npx"].includes(argv[0])) {
    const name = argv[0] === "npm" ? "npm-cli.js" : "npx-cli.js";
    const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", name);
    if (fs.existsSync(cli)) return [process.execPath, cli, ...argv.slice(1)];
  }
  return [resolverEjecutable(argv[0]), ...argv.slice(1)];
}
