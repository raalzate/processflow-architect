#!/usr/bin/env node
/**
 * Proyecta el arnés de desarrollo a los otros arneses de agente (feature 030, #791).
 *
 * La fuente es UNA: `.claude/settings.json` (qué hook corre en qué evento),
 * `.claude/agents/*.md` (subagentes) y `.claude/commands/*.md` (comandos). Quien
 * desarrolla el repo con Codex no lee nada de eso: lee `.codex/hooks.json`,
 * `.codex/agents/*.toml` y los skills de `.agents/skills/`. Mantener esas copias
 * a mano es tener dos arneses que divergen en el primer cambio; acá se GENERAN,
 * y `--check` (señal del gate) falla si lo generado no coincide con lo que hay.
 *
 *   node scripts/harness-project.mjs           escribe lo proyectado
 *   node scripts/harness-project.mjs --check   compara; exit 1 si difiere (no escribe)
 *
 * Qué se proyecta y a dónde está en `.claude/harness.config.json` → `harnesses`.
 * Los hooks son los MISMOS scripts de `.claude/hooks/`: reciben `--harness=<id>`
 * y `harness.mjs` adapta entrada y salida. Antigravity no tiene proyección de
 * hooks: en agy 1.4.10 los hooks de workspace no dispararon (verificado el
 * 2026-12-06); ahí las reglas llegan por `AGENTS.md`, los hooks de git y el gate.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const abs = (p) => path.join(REPO_ROOT, p);
const leer = (p) => fs.readFileSync(abs(p), "utf8");
const AVISO = "GENERADO por scripts/harness-project.mjs — no editar: la fuente es .claude/ (npm run harness:project).";

/** Frontmatter YAML plano (`clave: valor`) + cuerpo de un markdown de `.claude/`. */
export function partirMarkdown(md) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(md);
  if (!m) return { meta: {}, cuerpo: md };
  const meta = {};
  for (const linea of m[1].split("\n")) {
    const i = linea.indexOf(":");
    if (i > 0) meta[linea.slice(0, i).trim()] = linea.slice(i + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  return { meta, cuerpo: m[2].replace(/^\n+/, "") };
}

/** `hooks.json` de un arnés a partir de los hooks de Claude Code. */
export function proyectarHooks(settings, spec, id) {
  const hooks = {};
  for (const [evento, grupos] of Object.entries(settings.hooks ?? {})) {
    if (!spec.events.includes(evento)) continue;
    hooks[evento] = grupos.map((g) => ({
      // Un matcher sin traducción declarada se copia tal cual (p. ej. `Bash`).
      ...(g.matcher ? { matcher: spec.matchers?.[g.matcher] ?? g.matcher } : {}),
      hooks: (g.hooks ?? []).map((h) => ({ ...h, command: `${h.command} --harness=${id}` })),
    }));
  }
  // `description` y no `$comment`: Codex valida las claves del archivo y, ante una
  // desconocida, descarta el `hooks.json` ENTERO (verificado en vivo, codex-cli 0.171.0).
  return `${JSON.stringify({ description: AVISO, hooks }, null, 2)}\n`;
}

const tomlMultilinea = (s) => `"""\n${s.replace(/\\/g, "\\\\").replace(/"""/g, '\\"\\"\\"').trimEnd()}\n"""`;

/** Subagente de Codex (`.codex/agents/<name>.toml`) desde uno de `.claude/agents/`. */
export function proyectarAgente(md) {
  const { meta, cuerpo } = partirMarkdown(md);
  return (
    `# ${AVISO}\n` +
    `name = ${JSON.stringify(meta.name ?? "")}\n` +
    `description = ${JSON.stringify(meta.description ?? "")}\n` +
    `developer_instructions = ${tomlMultilinea(cuerpo)}\n`
  );
}

/**
 * Un comando de `.claude/commands/` como skill (`SKILL.md`): Codex, Antigravity y
 * opencode no tienen comandos de proyecto, pero los tres leen skills. `$ARGUMENTS`
 * no existe ahí: se dice de dónde sale.
 */
export function proyectarComando(nombre, md) {
  const { meta, cuerpo } = partirMarkdown(md);
  return (
    `---\nname: ${nombre}\ndescription: ${meta.description ?? nombre}\n---\n\n` +
    `<!-- ${AVISO} -->\n\n` +
    cuerpo.replace(/\$ARGUMENTS/g, "(lo que el humano haya escrito al invocar este skill)")
  );
}

/** Todo lo que debería existir: `{ruta → contenido}`. */
export function proyeccion(config = JSON.parse(leer(".claude/harness.config.json"))) {
  const salida = {};
  const settings = JSON.parse(leer(".claude/settings.json"));
  const mds = (dir) =>
    fs
      .readdirSync(abs(dir))
      .filter((f) => f.endsWith(".md"))
      .sort();
  for (const [id, spec] of Object.entries(config.harnesses ?? {})) {
    if (id.startsWith("$")) continue; // `$comment`
    if (spec.hooks) salida[spec.hooks.file] = proyectarHooks(settings, spec.hooks, id);
    if (spec.agents) {
      for (const f of mds(".claude/agents")) {
        salida[`${spec.agents}/${f.replace(/\.md$/, ".toml")}`] = proyectarAgente(leer(`.claude/agents/${f}`));
      }
    }
    if (spec.commandsAsSkills) {
      for (const f of mds(".claude/commands")) {
        const nombre = f.replace(/\.md$/, "");
        salida[`${spec.commandsAsSkills}/${nombre}/SKILL.md`] = proyectarComando(nombre, leer(`.claude/commands/${f}`));
      }
    }
  }
  return salida;
}

/** Rutas cuyo contenido en disco no es el proyectado. */
export function desfasadas(esperado, leerActual = (p) => (fs.existsSync(abs(p)) ? leer(p) : null)) {
  return Object.entries(esperado)
    .filter(([ruta, contenido]) => leerActual(ruta) !== contenido)
    .map(([ruta]) => ruta);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const esperado = proyeccion();
  const mal = desfasadas(esperado);
  if (process.argv.includes("--check")) {
    if (mal.length) {
      console.error(`harness-project: ${mal.length} archivo(s) no coinciden con la fuente (.claude/):`);
      for (const r of mal) console.error(`  ✗ ${r}`);
      console.error("Corré `npm run harness:project` y commiteá el resultado.");
      process.exit(1);
    }
    console.log(`harness-project: ok (${Object.keys(esperado).length} archivos proyectados al día)`);
  } else {
    for (const r of mal) {
      fs.mkdirSync(path.dirname(abs(r)), { recursive: true });
      fs.writeFileSync(abs(r), esperado[r], "utf8");
      console.log(`  ✎ ${r}`);
    }
    console.log(`harness-project: ${mal.length} escrito(s), ${Object.keys(esperado).length - mal.length} ya al día`);
  }
}
