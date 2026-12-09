#!/usr/bin/env node
/**
 * Self-test del arnés — prueba de vida.
 *
 * Un hook roto o un config que apunta a la nada fallan EN SILENCIO: ninguna otra señal
 * los ve. Este script responde, para cada regla, la única pregunta que importa:
 * «¿qué comando falla si alguien la viola?». La respuesta es este comando.
 *
 * Cubre:
 *   1. cada hook declarado en .claude/settings.json existe y es ejecutable por node;
 *   2. cada ruta y cada regex de .claude/harness.config.json resuelve/compila;
 *   3. los hooks BLOQUEAN de verdad lo que dicen bloquear (se ejecutan con payloads reales);
 *   4. el clasificador SDD no se degrada (casos de ruteo fijos);
 *   5. subagentes y comandos citados por el arnés existen;
 *   6. el kit de SDD está instalado (en CI se reporta "omitido", nunca "pasó").
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { RUTAS_INDEXABLES, sealVerdict } from "./graph-seal.mjs";
import { fileURLToPath } from "node:url";
import { resolverEjecutable, rutaDeMarcador } from "../.claude/hooks/harness.mjs";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const abs = (p) => path.join(REPO_ROOT, p);
const config = JSON.parse(fs.readFileSync(abs(".claude/harness.config.json"), "utf8"));
const settings = JSON.parse(fs.readFileSync(abs(".claude/settings.json"), "utf8"));
// El package.json real: los frenos que lo tocan parten de él y cambian UNA clave,
// para que el caso de prueba no se quede viejo cuando el manifiesto cambie.
const pkgDelRepo = JSON.parse(fs.readFileSync(abs("package.json"), "utf8"));

let failures = 0;
const ok = (name) => console.log(`  ✓ ${name}`);
const bad = (name, detail) => {
  failures += 1;
  console.error(`  ✗ ${name}\n      ${detail}`);
};
const skip = (name, detail) => console.log(`  – ${name} (omitido: ${detail})`);
const section = (title) => console.log(`\n${title}`);

/** Ejecuta un hook con un payload de entrada y devuelve {status, stderr, stdout}. */
function runHook(hookFile, payload, args = []) {
  const res = spawnSync("node", [abs(`.claude/hooks/${hookFile}`), ...args], {
    input: JSON.stringify({ cwd: REPO_ROOT, ...payload }),
    encoding: "utf8",
  });
  return { status: res.status, stderr: res.stderr ?? "", stdout: res.stdout ?? "" };
}

const writeInput = (file, content = "x") => ({
  hook_event_name: "PreToolUse",
  tool_name: "Write",
  tool_input: { file_path: abs(file), content },
});

// ── 1. Hooks declarados vs. hooks que existen ────────────────────────────────
section("1. settings.json → hooks declarados");
const declared = [];
for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
  for (const group of groups) {
    for (const hook of group.hooks ?? []) {
      const file = /node\s+(\S+)/.exec(hook.command)?.[1];
      declared.push({ event, command: hook.command, file });
    }
  }
}
if (!declared.length) bad("hay hooks declarados", "settings.json no declara ninguno: el arnés está instalado y muerto");
for (const d of declared) {
  if (!d.file || !fs.existsSync(abs(d.file))) bad(`${d.event} → ${d.command}`, "el archivo del hook no existe");
  else {
    const syntax = spawnSync("node", ["--check", abs(d.file)], { encoding: "utf8" });
    if (syntax.status !== 0) bad(`${d.event} → ${d.file}`, syntax.stderr.trim());
    else ok(`${d.event} → ${d.file}`);
  }
}

// ── 2. El config no apunta a la nada ─────────────────────────────────────────
section("2. harness.config.json → rutas y regex");
const mustExist = [
  config.notation.source,
  config.purity.dir,
  config.webgpu.file,
  config.status.file,
  config.lint.command[1],
  config.aiSurface.extensionPoint,
  config.incidents.file,
  ...config.aiSurface.closedFiles,
  ...config.notation.allow,
  ...(config.reuse ?? []).map((r) => r.see),
];
for (const p of mustExist) {
  if (fs.existsSync(abs(p))) ok(`existe ${p}`);
  else bad(`existe ${p}`, "referenciado por la config y no está en el repo");
}

const regexes = [
  ...(config.protectedPaths ?? []).map((r) => ["protectedPaths", r.pattern]),
  ...(config.bash?.deny ?? []).map((r) => ["bash.deny", r.pattern]),
  ...(config.reuse ?? []).flatMap((r) => [["reuse.pattern", r.pattern], ["reuse.appliesTo", r.appliesTo]]),
  ...(config.sdd?.routes ?? []).flatMap((r) => (r.patterns ?? []).map((p) => [`sdd.${r.route}`, p])),
  ...(config.graph?.questionPatterns ?? []).map((p) => ["graph.questionPatterns", p]),
];
let badRegex = 0;
for (const [where, pattern] of regexes) {
  try {
    new RegExp(pattern, "i");
  } catch (e) {
    badRegex += 1;
    bad(`regex de ${where}`, `\`${pattern}\` no compila: ${e.message}`);
  }
}
if (!badRegex) ok(`${regexes.length} expresiones regulares compilan`);

// ── 3. Los hooks bloquean lo que dicen bloquear ──────────────────────────────
section("3. los frenos muerden");
const blocks = [
  ["protected-paths.mjs", ".env editable", writeInput(".env"), 2],
  ["protected-paths.mjs", "package-lock.json editable", writeInput("package-lock.json"), 2],
  ["protected-paths.mjs", "build/ editable", writeInput("build/main.js"), 2],
  ["protected-paths.mjs", "código normal pasa", writeInput("src/lib/graph-processor.ts"), 0],
  ["bash-guard.mjs", "--no-verify", { tool_input: { command: "git commit -m x --no-verify" } }, 2],
  ["bash-guard.mjs", "reset --hard", { tool_input: { command: "git reset --hard HEAD~1" } }, 2],
  ["bash-guard.mjs", "git add .", { tool_input: { command: "git add ." } }, 2],
  ["bash-guard.mjs", "sed -i sobre src", { tool_input: { command: "sed -i '' 's/a/b/g' src/lib/*.ts" } }, 2],
  ["bash-guard.mjs", "rm -rf de fuente", { tool_input: { command: "rm -rf src/components" } }, 2],
  ["bash-guard.mjs", "find -delete", { tool_input: { command: "find . -name '*.tmp' -delete" } }, 2],
  ["bash-guard.mjs", "comando inocuo pasa", { tool_input: { command: "npm run test" } }, 0],
  ["reuse-guard.mjs", "ipcRenderer en el renderer", writeInput("src/hooks/useX.ts", 'ipcRenderer.invoke("x")'), 2],
  ["reuse-guard.mjs", "SDK de nube instanciado", writeInput("main/services/x.ts", "const c = new Anthropic({});"), 2],
  ["reuse-guard.mjs", "código sin boilerplate pasa", writeInput("src/hooks/useX.ts", "export const useX = () => 1;"), 0],
];
for (const [hook, name, payload, expected] of blocks) {
  const res = runHook(hook, payload);
  if (res.status === expected) ok(`${hook}: ${name}`);
  else bad(`${hook}: ${name}`, `esperaba exit ${expected}, salió ${res.status}. stderr: ${res.stderr.trim().slice(0, 200)}`);
}

// El freno del FORCE-PUSH necesita un remoto de verdad para medir qué se
// perdería: se arma un repo con su origen en un temporal (sin red) y se le pide
// al hook el push que borraría el commit del "humano". Sin este caso, el freno
// que evita perder trabajo ajeno no tendría quién lo despierte (#306).
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "harness-push-"));
  try {
    const origen = path.join(tmp, "origen");
    const clon = path.join(tmp, "clon");
    const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
    spawnSync("git", ["init", "-q", "--bare", "-b", "main", origen], { encoding: "utf8" });
    spawnSync("git", ["clone", "-q", origen, clon], { encoding: "utf8" });
    git(clon, "config", "user.email", "selftest@example.com");
    git(clon, "config", "user.name", "selftest");
    git(clon, "checkout", "-q", "-b", "main");
    fs.writeFileSync(path.join(clon, "a.txt"), "a\n");
    git(clon, "add", "a.txt");
    git(clon, "commit", "-qm", "base");
    git(clon, "push", "-q", "origin", "main");
    // El "humano" empuja algo más a la rama…
    fs.writeFileSync(path.join(clon, "b.txt"), "b\n");
    git(clon, "add", "b.txt");
    git(clon, "commit", "-qm", "merge del humano");
    git(clon, "push", "-q", "origin", "main");
    // …y el agente reescribe su historia sin ese commit.
    git(clon, "reset", "-q", "--hard", "HEAD~1");
    git(clon, "fetch", "-q", "origin");

    const casos = [
      ["force-push que borra trabajo del remoto", "git push --force-with-lease origin main", 2],
      ["force-push a una rama que el remoto no tiene", "git push --force-with-lease origin rama-nueva", 0],
      ["push normal no lo mira", "git push origin main", 0],
    ];
    for (const [nombre, command, esperado] of casos) {
      const res = spawnSync("node", [abs(".claude/hooks/bash-guard.mjs")], {
        input: JSON.stringify({ cwd: clon, tool_input: { command } }),
        encoding: "utf8",
      });
      if (res.status === esperado) ok(`bash-guard.mjs: ${nombre}`);
      else
        bad(
          `bash-guard.mjs: ${nombre}`,
          `esperaba exit ${esperado}, salió ${res.status}. stderr: ${(res.stderr ?? "").trim().slice(0, 200)}`,
        );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

// gate-stop: bloquea con marcador presente, deja pasar sin él. Se restaura el estado real.
{
  const marker = rutaDeMarcador(config.gate.marker, REPO_ROOT);
  const had = fs.existsSync(marker);
  const previous = had ? fs.readFileSync(marker, "utf8") : null;
  try {
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, "selftest");
    const blocked = runHook("gate-stop.mjs", { hook_event_name: "Stop" });
    if (blocked.status === 2) ok("gate-stop.mjs: cierre bloqueado con gate pendiente");
    else bad("gate-stop.mjs: cierre bloqueado con gate pendiente", `esperaba exit 2, salió ${blocked.status}`);

    fs.rmSync(marker);
    const free = runHook("gate-stop.mjs", { hook_event_name: "Stop" });
    if (free.status === 0) ok("gate-stop.mjs: cierre libre con gate verde");
    else bad("gate-stop.mjs: cierre libre con gate verde", `esperaba exit 0, salió ${free.status}`);
  } finally {
    if (had) fs.writeFileSync(marker, previous);
    else if (fs.existsSync(marker)) fs.rmSync(marker);
  }
}

/**
 * `.githooks/pre-push`: el trabajo entra a main por PR, no de un empujón. Se prueba con
 * la entrada que git le pasa de verdad al hook. El freno fuerte es la protección de rama
 * de GitHub (activada a mano, anotada en STATUS): esto avisa antes de la red.
 */
{
  const empujar = (rama) =>
    spawnSync(resolverEjecutable("bash"), [abs(".githooks/pre-push")], {
      cwd: REPO_ROOT,
      input: `refs/heads/${rama} aaa refs/heads/${rama} bbb\n`,
      encoding: "utf8",
    });
  for (const rama of config.branches?.protected ?? []) {
    const r = empujar(rama);
    if (r.status === 1) ok(`pre-push frena el empujón directo a \`${rama}\``);
    else bad(`pre-push frena \`${rama}\``, `exit ${r.status}: el push directo pasa`);
  }
  const libre = empujar("feat/rama-de-prueba");
  if (libre.status === 0) ok("pre-push deja pasar una rama de feature");
  else bad("pre-push deja pasar una rama de feature", `exit ${libre.status}: bloquea de más`);
}

/**
 * «Una pregunta se contesta; una acción se pide». El freno que faltaba: el usuario
 * preguntaba y el agente se iba a editar archivos. El clasificador es lo único que lo
 * separa de un estorbo, así que se prueba con pedidos REALES en las dos direcciones.
 */
{
  const marker = rutaDeMarcador(config.askFirst?.marker ?? ".git/agent-answer-first", REPO_ROOT);
  const habia = fs.existsSync(marker);
  const previo = habia ? fs.readFileSync(marker, "utf8") : null;
  const edicion = {
    hook_event_name: "PreToolUse",
    tool_name: "Write",
    cwd: REPO_ROOT,
    tool_input: { file_path: abs("src/lib/ejemplo-selftest.ts"), content: "x" },
  };
  const tras = (prompt) => {
    runHook("ask-first.mjs", { hook_event_name: "UserPromptSubmit", prompt });
    return runHook("action-guard.mjs", edicion).status === 2;
  };
  const casos = [
    ["¿por qué el lienzo queda vacío?", true],
    ["qué hace graph-processor", true],
    ["cómo se agrega una notación", true],
    ["pero lo probaste en el binario empaquetado?", true],
    ["arreglá el filtro de notación", false],
    ["dale, hacelo", false],
    ["¿podés arreglar el lienzo?", false],
  ];
  for (const [prompt, debe] of casos) {
    const frena = tras(prompt);
    if (frena === debe) ok(`ask-first: «${prompt.slice(0, 34)}» ${debe ? "frena" : "deja actuar"}`);
    else bad(`ask-first: «${prompt.slice(0, 34)}»`, `esperaba ${debe ? "bloqueo" : "paso libre"}`);
  }
  if (previo !== null) fs.writeFileSync(marker, previo);
  else fs.rmSync(marker, { force: true });
}

/**
 * `.githooks/commit-msg` en un repo git DE VERDAD (temporal, fuera del árbol):
 * el hook lee `git diff --cached`, así que probarlo con payloads falsos no
 * probaría nada. Es el freno que faltaba cuando cuatro arreglos de una sesión
 * llegaron a estar listos sin una sola issue abierta.
 */
{
  const hook = abs(".githooks/commit-msg");

  /**
   * Repo git NUEVO por caso: los archivos staged de un caso anterior seguían
   * ahí (nada se commitea) y el caso "sólo documentación" veía código staged.
   */
  const correr = (archivos, mensaje, configOverride = null) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "harness-commitmsg-"));
    try {
      const git = (...args) => spawnSync("git", args, { cwd: tmp, encoding: "utf8" });
      git("init", "-q");
      git("config", "user.email", "selftest@example.com");
      git("config", "user.name", "selftest");
      // El hook lee `tracker` y `commitMsg` del config del CWD: los patrones ya no
      // están cableados en el bash. `configOverride` es lo que permite probar que
      // el freno sirve con otra forja sin tocar el config del repo.
      fs.mkdirSync(path.join(tmp, ".claude"), { recursive: true });
      const cfg = JSON.parse(fs.readFileSync(abs(".claude/harness.config.json"), "utf8"));
      if (configOverride) Object.assign(cfg, configOverride);
      fs.writeFileSync(path.join(tmp, ".claude/harness.config.json"), JSON.stringify(cfg));
      for (const [rel, contenido] of Object.entries(archivos)) {
        const dest = path.join(tmp, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, contenido);
      }
      // Sólo los archivos del caso: un `git add -A` staged también el config copiado
      // acá arriba, que cae bajo `codePattern` y ensuciaba el caso de documentación.
      for (const rel of Object.keys(archivos)) git("add", rel);
      const msgFile = path.join(tmp, "MSG");
      fs.writeFileSync(msgFile, mensaje);
      const res = spawnSync(resolverEjecutable("bash"), [hook, msgFile], { cwd: tmp, encoding: "utf8" });
      return { status: res.status, stderr: res.stderr ?? "" };
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  };

  const casos = [
    ["código sin issue ni declaración", { "src/lib/x.ts": "export const x = 1;\n" }, "fix(lienzo): algo", 1],
    ["código con issue referenciada", { "src/lib/y.ts": "export const y = 2;\n" }, "fix(lienzo): algo\n\nRefs #130", 0],
    ["código con `sin-issue:` y motivo", { "src/lib/z.ts": "export const z = 3;\n" }, "chore: renombrar\n\nsin-issue: renombre interno, sin cambio de comportamiento", 0],
    ["`sin-issue:` sin motivo NO alcanza", { "src/lib/w.ts": "export const w = 4;\n" }, "chore: algo\n\nsin-issue:", 1],
    ["sólo documentación no pide issue", { "docs/algo.md": "# hola\n" }, "docs: notas", 0],
    ["merge lo escribe git, no pide issue", { "src/lib/m.ts": "export const m = 5;\n" }, "Merge branch 'main'", 0],
    ["un hook del arnés también cuenta como código", { ".claude/hooks/x.mjs": "// x\n" }, "chore: hook nuevo", 1],
  ];
  for (const [nombre, archivos, mensaje, esperado] of casos) {
    const res = correr(archivos, mensaje);
    if (res.status === esperado) ok(`commit-msg: ${nombre}`);
    else bad(`commit-msg: ${nombre}`, `esperaba exit ${esperado}, salió ${res.status}. stderr: ${res.stderr.trim().slice(0, 160)}`);
  }

  /**
   * El freno no conoce GitHub: lee `tracker.issuePattern`. Con la config de otra
   * forja (Azure Boards, `AB#123`) tiene que aceptar SU referencia y rechazar la
   * de acá. Es lo que separa un mecanismo portable de uno cableado, y sin este
   * caso el config podría dejar de leerse sin que nada se ponga rojo.
   */
  const otraForja = { tracker: { kind: "azure-devops", issuePattern: "\\bAB#[0-9]+\\b", issueExample: "AB#123" } };
  const conAB = correr({ "src/lib/a.ts": "export const a = 1;\n" }, "fix: algo\n\nFixes AB#77", otraForja);
  if (conAB.status === 0) ok("commit-msg: acepta la referencia de otra forja (AB#77)");
  else bad("commit-msg: acepta la referencia de otra forja", `exit ${conAB.status}: ${conAB.stderr.trim().slice(0, 160)}`);

  const conGH = correr({ "src/lib/b.ts": "export const b = 2;\n" }, "fix: algo\n\nRefs #77", otraForja);
  if (conGH.status === 1) ok("commit-msg: con otra forja, `#77` ya no alcanza");
  else bad("commit-msg: con otra forja, `#77` ya no alcanza", `exit ${conGH.status}: el patrón del config no se está leyendo`);
}

/**
 * `.githooks/post-merge` en un repo git DE VERDAD: git NO dispara `post-commit`
 * en el commit de merge, así que traer `main` a una rama dejaba el sello del
 * índice apuntando al commit anterior y el gate entero se ponía rojo sin que
 * nadie hubiera tocado código. Se prueba lo único que importa: después de un
 * merge, el sello responde por HEAD.
 */
{
  const hook = abs(".githooks/post-merge");
  if (!fs.existsSync(hook)) bad("post-merge: el hook existe", "sin él, traer main pone el gate en rojo solo");

  const merge = (archivoDeLaRama) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "harness-postmerge-"));
    try {
      const git = (...args) => spawnSync("git", args, { cwd: tmp, encoding: "utf8" });
      git("init", "-q", "-b", "main");
      git("config", "user.email", "selftest@example.com");
      git("config", "user.name", "selftest");
      // Sólo ESTE hook: apuntar a `.githooks/` entero traería el pre-commit del
      // repo, que en un repo ajeno falla y aborta el merge — el caso quedaría
      // verde sin probar nada (HEAD sin moverse coincide con el sello viejo).
      const hooksDir = path.join(tmp, "hooks");
      fs.mkdirSync(hooksDir);
      fs.copyFileSync(hook, path.join(hooksDir, "post-merge"));
      fs.chmodSync(path.join(hooksDir, "post-merge"), 0o755);
      git("config", "core.hooksPath", hooksDir);
      // `graphify` de mentira en el PATH: el hook sale temprano si no lo
      // encuentra, y entonces el caso no probaría nada.
      const bin = path.join(tmp, "bin");
      fs.mkdirSync(bin);
      fs.writeFileSync(path.join(bin, "graphify"), "#!/usr/bin/env bash\nexit 0\n");
      fs.chmodSync(path.join(bin, "graphify"), 0o755);
      fs.mkdirSync(path.join(tmp, "graphify-out"));
      fs.writeFileSync(path.join(tmp, "graphify-out/graph.json"), "{}");

      fs.writeFileSync(path.join(tmp, "base.md"), "# base\n");
      git("add", "-A");
      git("commit", "-q", "-m", "base");
      git("checkout", "-q", "-b", "rama");
      const dest = path.join(tmp, archivoDeLaRama);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, "export const x = 1;\n");
      git("add", "-A");
      git("commit", "-q", "-m", "trabajo\n\nsin-issue: selftest");
      git("checkout", "-q", "main");
      // El sello queda apuntando a `main` ANTES del merge: es el estado que
      // ponía el gate en rojo.
      const antes = spawnSync("git", ["rev-parse", "HEAD"], { cwd: tmp, encoding: "utf8" }).stdout.trim();
      fs.writeFileSync(path.join(tmp, "graphify-out/.indexed-head"), antes + "\n");
      const res = spawnSync("git", ["merge", "--no-ff", "-m", "Merge branch 'rama'", "rama"], {
        cwd: tmp,
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: tmp, encoding: "utf8" }).stdout.trim();
      const sello = fs.existsSync(path.join(tmp, "graphify-out/.indexed-head"))
        ? fs.readFileSync(path.join(tmp, "graphify-out/.indexed-head"), "utf8").trim()
        : "";
      return { head, sello, antes, status: res.status };
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  };

  const conCodigo = fs.existsSync(hook) ? merge("src/lib/nuevo.ts") : null;
  if (!conCodigo) {
    // Sin hook no hay nada más que medir; el fallo ya quedó reportado arriba.
  } else
  // Que el merge HAYA ocurrido es parte de la prueba: si falla, HEAD no se mueve
  // y el sello viejo coincide por accidente — verde sin hook, que es lo peor.
  if (conCodigo.status !== 0 || conCodigo.head === conCodigo.antes)
    bad("post-merge: el caso hace un merge de verdad", `exit ${conCodigo.status}, HEAD no se movió`);
  else if (conCodigo.sello === conCodigo.head) ok("post-merge: el merge deja el índice sellado para HEAD");
  else
    bad(
      "post-merge: el merge deja el índice sellado para HEAD",
      `sello=${conCodigo.sello.slice(0, 7) || "(vacío)"} HEAD=${conCodigo.head.slice(0, 7)}: el gate se pondría rojo tras traer main`
    );

  const sinCodigo = fs.existsSync(hook) ? merge("notas.txt") : null;
  if (!sinCodigo) {
    // idem
  } else if (sinCodigo.status !== 0 || sinCodigo.head === sinCodigo.antes)
    bad("post-merge: el caso sin código hace un merge de verdad", `exit ${sinCodigo.status}, HEAD no se movió`);
  else if (sinCodigo.sello === sinCodigo.head) ok("post-merge: sin archivos indexables también sella");
  else
    bad(
      "post-merge: sin archivos indexables también sella",
      `sello=${sinCodigo.sello.slice(0, 7) || "(vacío)"} HEAD=${sinCodigo.head.slice(0, 7)}`
    );
}

/**
 * Corre el lint sobre un archivo QUE NO EXISTE: la ruta elige las reglas y el
 * contenido viaja por stdin. Antes esto se probaba escribiendo temporales dentro
 * de `src/`; con `next dev` vivo, el watcher los veía aparecer y desaparecer y
 * el build moría con `ENOENT ... __harness-selftest-tmp.tsx`. El self-test ya no
 * escribe una sola línea en el árbol de fuentes.
 */
function lintVirtual(rutaVirtual, contenido) {
  const res = spawnSync(
    "node",
    [abs("scripts/repo-lint.mjs"), "--file", rutaVirtual, "--stdin"],
    { cwd: REPO_ROOT, encoding: "utf8", input: contenido },
  );
  return { status: res.status, salida: `${res.stderr}${res.stdout}` };
}

/** Un freno del lint muerde: el caso impuro sale con exit 1 y nombra su regla. */
function frenoDelLint(titulo, rutaVirtual, contenido, regla, extras = []) {
  const { status, salida } = lintVirtual(rutaVirtual, contenido);
  const pega = status === 1 && new RegExp(regla).test(salida);
  const conExtras = extras.every((e) => salida.includes(e));
  if (pega && conExtras) ok(titulo);
  else bad(titulo, `exit ${status}: ${salida.trim().slice(0, 240)}`);
}

// El lint del repo también tiene que morder: se prueba con un archivo impuro virtual.
frenoDelLint(
  "repo-lint: detecta React dentro de src/lib",
  "src/lib/__selftest.ts",
  'import { useState } from "react";\nexport const x = useState;\n',
  "PUREZA",
);

// DEPSHOOK: el freno que faltaba cuando un hook midió con la notación pero no
// reaccionaba a ella. Sin ESLint en el repo, esta regla es el único mecanismo.
frenoDelLint(
  "repo-lint: detecta hook que usa notationId sin declararlo",
  "src/components/__selftest.tsx",
  "export const X = () => {\n  const w = useMemo(() => medir(nodes, notationId), [nodes]);\n  return w;\n};\n",
  "DEPSHOOK",
);

/**
 * El segundo caso del mismo error, que la versión anterior de DEPSHOOK NO veía:
 * el hook tiene cuerpo de bloque (cierra con `}`, no con `)`) y el estado no se
 * llama `notationId`. Así se coló `sendMessage` sin `agentId` en AgentContext:
 * el selector decía «Constructor» y contestaba el analista (#308).
 */
frenoDelLint(
  "repo-lint: detecta un callback con cuerpo de bloque que lee estado sin declararlo",
  "src/context/__selftest.tsx",
  "export function P() {\n  const [agentId, setAgentId] = useState('analista');\n" +
    "  const enviar = useCallback(\n    async (t: string) => {\n      if (agentId === 'constructor') return construir(t);\n      return analizar(t);\n    },\n    [busy]\n  );\n  return enviar;\n}\n",
  "DEPSHOOK",
  ["agentId"],
);

/**
 * Y el contracaso: la regla no puede acusar por una mención en prosa ni por una
 * clave de objeto homónima. Un freno con falsos positivos se termina apagando.
 */
{
  const limpio = lintVirtual(
    "src/components/__selftest-ok.tsx",
    "export function Q() {\n  const [zoom, setZoom] = useState(1);\n" +
      "  // ajusta el zoom al contenido\n" +
      "  const guardar = useCallback(() => escribir({ zoom: 1 }), []);\n" +
      "  const usar = useCallback(() => zoom * 2, [zoom]);\n  return [guardar, usar];\n}\n",
  );
  if (limpio.status === 0) ok("repo-lint: DEPSHOOK no acusa por comentarios ni claves de objeto");
  else bad("repo-lint: DEPSHOOK no acusa por comentarios ni claves de objeto", limpio.salida.trim().slice(0, 240));
}

// REGISTRO: `in` sobre un registro acepta las claves del prototipo. Pasó dos
// veces (#282) y las dos las cazó una prueba escrita a propósito; el freno es
// lo que cubre al registro nuevo que nadie pensó en probar.
frenoDelLint(
  "repo-lint: detecta un registro consultado con `in`",
  "src/lib/__selftest-registro.ts",
  "export const es = (k: string) => k in EDGE_RELATIONS;\n",
  "REGISTRO",
  ["enRegistro"],
);

// La comprobación a mano es correcta pero estaba repetida en tres módulos: el
// freno la manda al único lugar donde está probada.
frenoDelLint(
  "repo-lint: detecta la pertenencia propia escrita a mano",
  "src/lib/__selftest-registro-mano.ts",
  "export const es = (k: string) => Object.prototype.hasOwnProperty.call(FOO, k);\n",
  "REGISTRO",
  ["src/lib/registro.ts"],
);

// TOKENS: el color y la escala salen del tema. Sin este freno, el modo oscuro se
// rompe de a un archivo por vez (spec 003).
frenoDelLint(
  "repo-lint: detecta color crudo y tamaño de letra arbitrario",
  "src/components/__selftest-tokens.tsx",
  'export const X = () => <div className="bg-green-100 text-[11px]" />;\n',
  "TOKENS",
  ["bg-green-100", "text-[11px]"],
);

// SVGFILL: el texto de un <text> SVG sin `fill` cae a negro. Compila, pasa los
// tests y sólo se ve mirando la pantalla: por eso necesita un freno.
frenoDelLint(
  "repo-lint: detecta <text> de SVG sin fill",
  "src/components/__selftest-svg.tsx",
  'export const X = () => <svg><text className="text-sm">hola</text></svg>;\n',
  "SVGFILL",
);

// BOTONMUDO: un botón sólo-icono sin nombre accesible es mudo para el lector de
// pantalla. Compila, se ve bien y sólo lo nota quien no puede ver el icono.
frenoDelLint(
  "repo-lint: detecta un botón sólo-icono sin nombre accesible",
  "src/components/__selftest-boton.tsx",
  'export const X = () => <Button variant="ghost" size="icon" onClick={f}><Trash2 /></Button>;\n',
  "BOTONMUDO",
);

// RELOJ: una aserción sobre el reloj de pared pasa en `npm test` y se cae en el
// gate, bajo cobertura (#376, reincidente con el tope «holgado» de ×3).
frenoDelLint(
  "repo-lint: detecta un test que lee el reloj de pared",
  "src/lib/__tests__/__selftest-reloj.test.ts",
  'it("rápido", () => { const t0 = Date.now(); f(); expect(Date.now() - t0).toBeLessThan(200); });\n',
  "RELOJ",
);

// INCIDENTE: P12 medible en lo que una máquina puede ver — un gotcha sin la línea
// `Mecanismo:` es prosa que se va a volver a pagar.
frenoDelLint(
  "repo-lint: detecta un gotcha sin mecanismo",
  config.incidents.file,
  "### GOTCHA: algo se rompió\n\nSíntoma: x\nCausa: y\nRegla: z\n",
  "INCIDENTE",
);

// IATASK: P5 deja de ser sólo REVIEW. Un `task.id === "…"` en el router mata la
// superficie de extensión: desde ahí, cada tarea nueva toca el router.
frenoDelLint(
  "repo-lint: detecta el router conociendo una tarea de IA por nombre",
  config.aiSurface.closedFiles[0],
  'import type { AiTask } from "./router";\nexport const x = (t: AiTask) => t.id === "describe-node";\n',
  "IATASK",
);

// RELEASEJOB: el release 0.6.3 salió VERDE y sin instaladores porque el checkout
// corría después de bajar los artefactos y limpiaba el workspace. El freno lee el
// orden de los pasos del YAML; con el orden malo tiene que morder.
frenoDelLint(
  "repo-lint: detecta el checkout que borra los instaladores",
  ".github/workflows/release-build.yml",
  "jobs:\n  release:\n    steps:\n      - uses: actions/download-artifact@v4\n      - uses: actions/checkout@v4\n      - uses: softprops/action-gh-release@v2\n",
  "RELEASEJOB",
);

// RELEASEJOB (2): un release con los tres instaladores pero SIN los `latest*.yml`
// se publica en verde y deja el botón «Actualizar» de la app pidiendo un archivo
// que no existe (#208). El freno lee que los metadatos estén en la lista.
frenoDelLint(
  "repo-lint: detecta un release sin los metadatos del updater",
  ".github/workflows/release-build.yml",
  "jobs:\n  release:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/download-artifact@v4\n      - uses: softprops/action-gh-release@v2\n        with:\n          files: |\n            installers/*.dmg\n            installers/*.exe\n            installers/*.AppImage\n",
  "RELEASEJOB",
);

// ARTIFACTNAME: la actualización automática en Windows nunca funcionó porque el
// nombre del instalador llevaba espacios: GitHub los sube como puntos y el yml
// del updater los escribe con guiones, así que pedía un archivo inexistente
// (#235). El freno lee el patrón de nombre de cada plataforma.
frenoDelLint(
  "repo-lint: detecta un nombre de instalador con espacios (el updater pediría un 404)",
  "package.json",
  JSON.stringify({
    ...pkgDelRepo,
    build: {
      ...pkgDelRepo.build,
      win: { ...pkgDelRepo.build.win, artifactName: "${productName} Setup ${version}.${ext}" },
    },
  }),
  "ARTIFACTNAME",
);

// ARTIFACTNAME (2): no declararlo es lo mismo que declararlo con espacios — el
// default de electron-builder ya los trae.
frenoDelLint(
  "repo-lint: detecta el instalador SIN nombre declarado (el default trae espacios)",
  "package.json",
  JSON.stringify({
    ...pkgDelRepo,
    build: {
      ...pkgDelRepo.build,
      win: Object.fromEntries(
        Object.entries(pkgDelRepo.build.win).filter(([k]) => k !== "artifactName"),
      ),
    },
  }),
  "ARTIFACTNAME",
);

// ENRUTADO: el enrutado efectivo de una arista tiene UNA respuesta. Tres defaults
// distintos para el mismo campo dieron una ficha que marcaba «Recta» sobre un
// enlace curvo (issue #112) — compila y pasa los tests, sólo se ve en pantalla.
frenoDelLint(
  "repo-lint: detecta un enrutado resuelto a mano en la UI",
  "src/components/__selftest-routing.tsx",
  'export const X = (link) => (link.routing ?? "straight") === "curved";\n',
  "ENRUTADO",
);

// PLATAFORMA: la detección del SO vive en un solo módulo y sin API deprecada.
frenoDelLint(
  "repo-lint: detecta navigator.platform fuera de lib/platform",
  "src/components/__selftest-plat.tsx",
  'export const esMac = () => navigator.platform.includes("Mac");\n',
  "PLATAFORMA",
);

// PUENTE: el renderer no sabe en qué host corre (ADR 0005). Las dos formas en
// que se leía el preload a mano tienen que morder; el módulo del puerto, no.
frenoDelLint(
  "repo-lint: detecta window.electronAPI fuera del puerto del host",
  "src/components/__selftest-puente.tsx",
  "export const copiar = (t) => window.electronAPI?.copyToClipboard(t);\n",
  "PUENTE",
);
frenoDelLint(
  "repo-lint: detecta (window as any).electronAPI fuera del puerto del host",
  "src/lib/__selftest-puente.ts",
  "export const api = () => (window as any).electronAPI;\n",
  "PUENTE",
);
frenoDelLint(
  "repo-lint: detecta electronAPI leído por corchetes",
  "src/hooks/__selftest-puente.ts",
  'export const a = () => window["electronAPI"];\n',
  "PUENTE",
);
frenoDelLint(
  "repo-lint: detecta electronAPI con otro receptor (globalThis, alias)",
  "src/hooks/__selftest-puente2.ts",
  "const w = globalThis as any;\nexport const b = () => w.electronAPI;\n",
  "PUENTE",
);
{
  const { status, salida } = lintVirtual(
    "src/components/__selftest-puente-ok.tsx",
    "// window.electronAPI en un comentario no cuenta\nexport const x = hostBridge();\n",
  );
  if (status === 0) ok("repo-lint: PUENTE ignora la mención en un comentario");
  else bad("repo-lint: PUENTE ignora la mención en un comentario", salida.trim().slice(0, 240));
}
{
  const { status, salida } = lintVirtual(
    config.hostBridge.module,
    "export const delPreload = () => (window as any).electronAPI;\n",
  );
  if (status === 0) ok("repo-lint: el puerto del host sí puede leer el preload");
  else bad("repo-lint: el puerto del host sí puede leer el preload", salida.trim().slice(0, 240));
}

// TILES: el registro de tiles describía un package.json viejo (13 huérfanos, 30 deps
// sin tile — @litert-lm/core entre ellas) y nada moría al divergir: el agente escribía
// esas APIs de memoria. Las dos direcciones tienen que morder.
frenoDelLint(
  "repo-lint: detecta un tile huérfano de una dep removida",
  config.tiles.registry,
  '{"name":"project","dependencies":{"tessl/npm-left-pad":{"version":"1.0.0"}}}',
  "TILES",
  ["left-pad"],
);
frenoDelLint(
  "repo-lint: detecta una dep sin tile ni deuda declarada",
  config.tiles.registry,
  '{"name":"project","dependencies":{}}',
  "TILES",
  ["react"],
);

// Acá vivía el freno de `specs/`: un cebo que exigía rojo si aparecía un spec dentro
// del repo. Se fue con el directorio (#156). La ruta SDD en Issues es hoy convención
// escrita en docs/harness/sdd.md, sin mecanismo que la haga cumplir.

// El índice de graphify: el hook empuja a consultarlo SÓLO si existe, y la señal
// del gate se omite donde no está (CI). Las dos mitades se prueban acá porque un
// hook que habla sin grafo, o un gate rojo en CI por un derivado, terminan
// desactivados a mano.
{
  const grafoPresente = fs.existsSync(abs(config.graph.graphFile));
  const pregunta = { hook_event_name: "UserPromptSubmit", prompt: "dónde está el graph-processor" };
  const res = runHook("graph-first.mjs", pregunta);
  const hablo = res.stdout.includes("graph-first");
  if (hablo === grafoPresente) {
    ok(`graph-first.mjs: ${grafoPresente ? "empuja al índice cuando el grafo existe" : "callado sin grafo construido"}`);
  } else {
    bad("graph-first.mjs", `grafo ${grafoPresente ? "presente" : "ausente"} y salida ${hablo ? "con" : "sin"} aviso`);
  }

  // Silencio en lo trivial: un hook que habla en cada turno deja de leerse.
  const trivial = runHook("graph-first.mjs", { hook_event_name: "UserPromptSubmit", prompt: "gracias, dale" });
  if (trivial.stdout.trim() === "") ok("graph-first.mjs: callado en lo que no es pregunta de código");
  else bad("graph-first.mjs: callado en lo trivial", trivial.stdout.trim().slice(0, 160));

  const check = spawnSync("node", [abs("scripts/graph-check.mjs")], { cwd: REPO_ROOT, encoding: "utf8" });
  if (check.status === 0) ok("graph-check: verde (índice al día u omitido donde no existe)");
  else bad("graph-check", `${check.stdout}${check.stderr}`.trim().slice(0, 240));

  // El sello es lo que hace verificable la frescura. Este caso existe por un falso
  // rojo real: se medía por mtime contra la fecha de HEAD y `graphify update` no
  // reescribe graph.json cuando no hay nada nuevo, así que un commit sin cambios
  // indexables daba «atrasado 0 minutos» y ponía el gate en rojo sin causa.
  //
  // Y por un SEGUNDO falso rojo (#259): esta aserción exigía que el sello fuera
  // exactamente HEAD, o sea era más estricta que el `graph-check.mjs` que está
  // validando, que tolera un sello viejo si entre él y HEAD no cambió nada
  // indexable. El sello lo escribe el `post-commit` local, así que después de
  // cada merge de PR —el flujo obligatorio del repo— HEAD es un SHA que ningún
  // post-commit vio y el gate se ponía rojo sin causa. Peor: el remedio que el
  // mensaje indicaba (`graph:update`) no escribe el sello, así que no arreglaba
  // nada. Lo que se exige acá es lo que importa: que el índice responda por el
  // árbol de HEAD.
  if (grafoPresente) {
    const sello = abs(config.graph.stampFile);
    const git = (...args) => spawnSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).stdout?.trim() ?? "";
    const head = git("rev-parse", "HEAD");
    const actual = fs.existsSync(sello) ? fs.readFileSync(sello, "utf8").trim() : "";
    const pendientes =
      actual && actual !== head
        ? git("diff", "--name-only", `${actual}..${head}`, "--", ...RUTAS_INDEXABLES)
            .split("\n")
            .filter(Boolean)
        : [];
    // La regla vive en `scripts/graph-seal.mjs` y tiene prueba: es la MISMA que
    // aplica `graph-check.mjs`, así que las dos señales no pueden discrepar.
    // Sin sello: la misma tolerancia por reloj que aplica `graph-check.mjs`. Si
    // acá se exigiera sello, las dos señales volverían a discrepar —que es el
    // incidente de #259, no una hipótesis.
    let frescoPorReloj = false;
    if (!actual) {
      const ultimoIndexable = git("log", "-1", "--format=%cI", "--", ...RUTAS_INDEXABLES);
      const margenMs = (config.graph.freshnessGraceSeconds ?? 300) * 1000;
      const grafo = abs(config.graph.graphFile);
      frescoPorReloj =
        !ultimoIndexable ||
        fs.statSync(grafo).mtimeMs + margenMs >= new Date(ultimoIndexable).getTime();
    }
    const veredicto = sealVerdict({
      sello: actual,
      head,
      pendientes,
      frescoPorReloj,
      updateCommand: config.graph.updateCommand,
    });
    if (veredicto.ok) ok(`graph-check: ${veredicto.mensaje}`);
    else bad("graph-check: sello del índice", veredicto.mensaje);
  }

  // Un índice ENCOGIDO contesta igual, con menos verdad: el freno tiene que morder.
  // El grafo de mentira va fuera de `src/` y se borra siempre (el watcher de Next no
  // debe ver aparecer y desaparecer archivos: ver el ENOENT de docs/harness/gotchas.md).
  const enano = abs(".claude/__selftest-grafo-enano.json");
  try {
    fs.writeFileSync(enano, JSON.stringify({ nodes: [{ id: "a" }], edges: [] }));
    const chico = spawnSync("node", [abs("scripts/graph-check.mjs"), "--graph", enano], { cwd: REPO_ROOT, encoding: "utf8" });
    const salida = `${chico.stdout}${chico.stderr}`;
    if (chico.status === 1 && /se encogió/.test(salida)) ok("graph-check: caza un índice encogido (reindexado a medias)");
    else bad("graph-check: índice encogido", `exit ${chico.status}: ${salida.trim().slice(0, 240)}`);
  } finally {
    fs.rmSync(enano, { force: true });
  }
}

// RELEASE: una versión sin notas en el repo es gate rojo. Sin este freno, el
// borrador del release sale vacío y las notas se improvisan en la web al publicar.
{
  const res = spawnSync("node", [abs("scripts/repo-lint.mjs"), "--release-check", "99.99.99"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  const salida = `${res.stderr}${res.stdout}`;
  if (res.status === 1 && /RELEASE/.test(salida)) ok("repo-lint: exige notas de release para la versión que se empaqueta");
  else bad("repo-lint: exige notas de release", `exit ${res.status}: ${salida.trim().slice(0, 240)}`);

  // Y la versión real SÍ las tiene: si no, el freno estaría midiendo el aire.
  const version = JSON.parse(fs.readFileSync(abs("package.json"), "utf8")).version;
  const real = spawnSync("node", [abs("scripts/repo-lint.mjs"), "--release-check", version], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (real.status === 0) ok(`las notas de ${version} existen y están completas`);
  else bad(`las notas de ${version}`, `${real.stderr}${real.stdout}`.trim().slice(0, 240));
}

// El link-check mide contra `git ls-files`, no contra el disco: un puntero a un
// archivo gitignored existe en TU máquina y no en el clon de CI. Ese fue el gate
// verde local y rojo en CI de `.tessl/RULES.md`.
{
  const linkcheckVirtual = (contenido) => {
    const res = spawnSync(
      "node",
      [abs("scripts/docs-linkcheck.mjs"), "--file", "docs/__virtual.md", "--stdin"],
      { cwd: REPO_ROOT, encoding: "utf8", input: contenido },
    );
    return { status: res.status, salida: `${res.stderr}${res.stdout}` };
  };

  const cebo = abs(".claude/__selftest-ignorado.md");
  try {
    fs.writeFileSync(cebo, "# temporal del self-test\n");
    const { status, salida } = linkcheckVirtual("ver `.claude/__selftest-ignorado.md`\n");
    if (status === 1 && salida.includes("gitignored")) {
      ok("docs-linkcheck: caza un puntero a un archivo gitignored");
    } else {
      bad("docs-linkcheck: caza un puntero a un archivo gitignored", `exit ${status}: ${salida.trim().slice(0, 240)}`);
    }
  } finally {
    fs.rmSync(cebo, { force: true });
  }

  // Y lo declarado como externo (lo genera una herramienta fuera del repo) no molesta.
  const externos = JSON.parse(fs.readFileSync(abs(".claude/harness.config.json"), "utf8")).docs.externalPaths ?? [];
  if (externos.length) {
    const { status } = linkcheckVirtual(`ver \`${externos[0]}RULES.md\`\n`);
    if (status === 0) ok("docs-linkcheck: respeta docs.externalPaths");
    else bad("docs-linkcheck: respeta docs.externalPaths", `exit ${status} para ${externos[0]}`);
  }
}

// El self-test no deja rastro en el árbol de fuentes: si algún freno vuelve a
// escribir un temporal en `src/`, esto lo caza (era el ENOENT del build con dev vivo).
{
  const sospechosos = [];
  const buscar = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) buscar(p);
      else if (/__(harness-)?selftest/.test(e.name)) sospechosos.push(path.relative(REPO_ROOT, p));
    }
  };
  buscar(abs("src"));
  if (!sospechosos.length) ok("el self-test no escribe temporales dentro de src/");
  else bad("el self-test no escribe temporales dentro de src/", `quedaron: ${sospechosos.join(", ")}`);
}

// ── 4. El clasificador SDD no se degrada ─────────────────────────────────────
// ── 3b. Los mismos frenos con la entrada de Codex (feature 030, #791) ────────
// Codex llama a los MISMOS hooks con `--harness=codex`. Lo que cambia es la forma:
// toda edición es un `apply_patch` con el parche en texto (verificado en vivo con
// codex-cli 0.171.0) y el contexto se entrega como JSON. Si el adaptador de
// `harness.mjs` deja de entender eso, los frenos quedan instalados y mudos.
section("3b. los frenos muerden con la entrada de Codex");
{
  const CODEX = ["--harness=codex"];
  const parche = (cuerpo) => ({
    hook_event_name: "PreToolUse",
    tool_name: "apply_patch",
    tool_input: { command: `*** Begin Patch\n${cuerpo}\n*** End Patch` },
  });
  // Una ruta que case con algún patrón protegido del config (no se cablea cuál).
  const rutaProtegida = [".env", "package-lock.json", "build/x.js", "dist/x.js", "coverage/x"].find((cand) =>
    (config.protectedPaths ?? []).some((r) => {
      try {
        return new RegExp(r.pattern, "i").test(cand);
      } catch {
        return false; // patrón inválido: lo reporta la sección 2
      }
    }),
  );
  if (!rutaProtegida) bad("codex · ruta protegida de ejemplo", "ningún candidato casa con protectedPaths: actualizá la lista de la sección 3b");
  else {
    const r = runHook("protected-paths.mjs", parche(`*** Add File: ${rutaProtegida}\n+x`), CODEX);
    if (r.status === 2) ok(`codex · protected-paths: un parche sobre ${rutaProtegida} se bloquea`);
    else bad(`codex · protected-paths: un parche sobre ${rutaProtegida} se bloquea`, `esperaba exit 2, salió ${r.status}`);
    // Un parche con VARIAS rutas: alcanza con que una sea protegida.
    const varias = runHook(
      "protected-paths.mjs",
      parche(`*** Update File: README.md\n@@\n+x\n*** Add File: ${rutaProtegida}\n+x`),
      CODEX,
    );
    if (varias.status === 2) ok("codex · protected-paths: la ruta protegida se ve aunque no sea la primera del parche");
    else bad("codex · protected-paths: la ruta protegida se ve aunque no sea la primera del parche", `salió ${varias.status}`);
  }
  const libre = runHook("protected-paths.mjs", parche("*** Update File: README.md\n@@\n+x"), CODEX);
  if (libre.status === 0) ok("codex · protected-paths: un parche sobre una ruta común pasa");
  else bad("codex · protected-paths: un parche sobre una ruta común pasa", `salió ${libre.status}: ${libre.stderr.slice(0, 120)}`);

  // bash-guard: Codex manda `tool_name: "Bash"` con `command`, igual que Claude Code.
  // El comando se arma por partes: escrito de corrido, el propio guarda frena a quien edite este archivo por shell.
  const destructivo = runHook(
    "bash-guard.mjs",
    { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: ["git", "reset", "--hard", "HEAD~1"].join(" ") } },
    CODEX,
  );
  if (destructivo.status === 2) ok("codex · bash-guard: un reset destructivo se bloquea");
  else bad("codex · bash-guard: un reset destructivo se bloquea", `esperaba exit 2, salió ${destructivo.status}`);

  // El contexto de UserPromptSubmit sale como JSON `additionalContext`: Codex ignora el stdout plano.
  const pedido = { hook_event_name: "UserPromptSubmit", prompt: "agregá una pantalla nueva de reportes con su vista y su flujo" };
  const ruteo = runHook("sdd-router.mjs", pedido, CODEX);
  let comoJson = null;
  try {
    comoJson = JSON.parse(ruteo.stdout);
  } catch {
    comoJson = null;
  }
  const salida = comoJson?.hookSpecificOutput;
  if (ruteo.status === 0 && typeof salida?.additionalContext === "string" && salida.additionalContext.length > 20 && salida.hookEventName === "UserPromptSubmit") {
    ok("codex · sdd-router: el ruteo llega como additionalContext");
  } else bad("codex · sdd-router: el ruteo llega como additionalContext", `stdout no es el JSON esperado: ${ruteo.stdout.slice(0, 120)}`);
  const plano = runHook("sdd-router.mjs", pedido);
  if (plano.stdout.trim() && !plano.stdout.trim().startsWith("{")) ok("claude · sdd-router: el ruteo sigue saliendo como texto plano");
  else bad("claude · sdd-router: el ruteo sigue saliendo como texto plano", plano.stdout.slice(0, 80));
}

// ── 3c. Lo proyectado a otros arneses sale de la fuente ──────────────────────
section("3c. arneses proyectados");
{
  const check = spawnSync("node", [abs("scripts/harness-project.mjs"), "--check"], { cwd: REPO_ROOT, encoding: "utf8" });
  if (check.status === 0) ok(check.stdout.trim());
  else bad("lo proyectado coincide con .claude/", (check.stderr || check.stdout).trim());
  for (const [id, spec] of Object.entries(config.harnesses ?? {})) {
    if (id.startsWith("$") || !spec.hooks) continue;
    if (!fs.existsSync(abs(spec.hooks.file))) {
      bad(`${id}: ${spec.hooks.file}`, "no existe: corré `npm run harness:project`");
      continue;
    }
    const archivo = JSON.parse(fs.readFileSync(abs(spec.hooks.file), "utf8"));
    // Codex descarta el archivo entero ante una clave que no conoce: los frenos quedarían
    // instalados y mudos, sin que ningún otro chequeo lo note.
    const ajenas = Object.keys(archivo).filter((k) => !["description", "hooks"].includes(k));
    if (ajenas.length) bad(`${id}: ${spec.hooks.file} sólo trae claves que el arnés acepta`, `sobran: ${ajenas.join(", ")}`);
    else ok(`${id}: ${spec.hooks.file} sólo trae claves que el arnés acepta`);
    const proyectado = archivo.hooks ?? {};
    // Cada hook de la fuente, en un evento que el arnés soporta, tiene que estar del otro lado.
    let faltan = 0;
    for (const d of declared) {
      if (!spec.hooks.events.includes(d.event)) continue;
      const esta = (proyectado[d.event] ?? []).some((g) => (g.hooks ?? []).some((h) => h.command === `${d.command} --harness=${id}`));
      if (!esta) {
        faltan++;
        bad(`${id} · ${d.event} → ${d.command}`, `falta en ${spec.hooks.file}`);
      }
    }
    if (!faltan) ok(`${id}: ${spec.hooks.file} trae los hooks de la fuente con --harness=${id}`);
  }
  // La guía del repo llega a los arneses que leen AGENTS.md y no siguen los `@import` de CLAUDE.md.
  const agentsMd = fs.readFileSync(abs("AGENTS.md"), "utf8");
  for (const guia of ["CLAUDE.md", "CONSTITUTION.md"]) {
    if (agentsMd.includes(`(${guia})`)) ok(`AGENTS.md manda a leer ${guia}`);
    else bad(`AGENTS.md manda a leer ${guia}`, "Codex y Antigravity no la encontrarían: no siguen los @import de CLAUDE.md");
  }
}

section("4. clasificador SDD");
const routeCases = [
  ["quiero una nueva feature de exportación a PDF", "sdd"],
  ["armemos el MVP del merger multi-vista", "sdd"],
  ["hay que soportar una nueva notación ArchiMate", "sdd"],
  ["el canvas se rompe al arrastrar un contenedor", "bugfix"],
  ["esto no funciona cuando la vista está vacía", "bugfix"],
  ["cambiá el system prompt del agente local", "ai"],
  ["corregí un typo en el tooltip del sidebar", null],
  ["explicame cómo funciona graph-processor", null],
  // Ruta `issue`: cualquier intención de cambiar código que no cae en una ruta
  // más específica tiene que recordar PREGUNTAR si se registra la issue. Es el
  // caso que se escapó: un pedido en prosa, sin la palabra "bug" ni "feature".
  ["se vuelve dificil mover las flechas", "issue"],
  ["agregá un botón para exportar a CSV", "issue"],
  ["falta que el panel muestre los nodos sueltos", "issue"],
];
for (const [prompt, expected] of routeCases) {
  const res = runHook("sdd-router.mjs", { hook_event_name: "UserPromptSubmit", prompt });
  const routed = /\*\*(\w+)\*\*/.exec(res.stdout)?.[1] ?? null;
  const matches = expected === null ? res.stdout.trim() === "" : routed === expected;
  if (matches) ok(`«${prompt.slice(0, 40)}…» → ${expected ?? "sin ruteo"}`);
  else bad(`«${prompt.slice(0, 40)}…»`, `esperaba ${expected ?? "silencio"}, obtuvo ${routed ?? "silencio"}`);
}

// La directriz de labels tiene que viajar CON el pedido de registro: un issue sin label
// no se encuentra después, y el modo en que esto falla es silencioso (#158 — GitHub
// descarta los labels si la cuenta activa no tiene triage, y crea el issue igual).
// Se exige que el recordatorio nombre los labels DEL CONFIG, no un literal cableado.
{
  const labels = Object.values(config.tracker?.labels ?? {});
  const res = runHook("sdd-router.mjs", {
    hook_event_name: "UserPromptSubmit",
    prompt: "agregá un botón para exportar a CSV",
  });
  const faltan = labels.filter((l) => !res.stdout.includes(l));
  if (!labels.length) bad("directriz de labels", "`tracker.labels` está vacío: el router no tiene qué recordar");
  else if (!faltan.length && /\*\*label\*\*/.test(res.stdout)) ok(`sdd-router recuerda los ${labels.length} labels del config`);
  else bad("directriz de labels", `el ruteo no nombra: ${faltan.join(", ") || "la línea **label**"}`);
}

// ── 5. Subagentes y comandos ─────────────────────────────────────────────────
section("5. subagentes y comandos");
for (const [dir, expected] of [
  [".claude/agents", ["explorer.md", "reviewer.md", "gate-runner.md"]],
  [".claude/commands", ["gate.md", "lesson.md", "harness-audit.md"]],
]) {
  for (const file of expected) {
    if (fs.existsSync(abs(`${dir}/${file}`))) ok(`${dir}/${file}`);
    else bad(`${dir}/${file}`, "citado por docs/harness/harness.md y no existe: flujo re-tipeado a mano");
  }
}

// ── 6. Kit de SDD instalado ──────────────────────────────────────────────────
section("6. kit de SDD");
// El repo no nombra un kit: cada equipo declara el suyo en `sdd.kitLocal` (gitignored).
const kitFile = config.sdd.kitLocal ? abs(config.sdd.kitLocal) : undefined;
const kitLocal = kitFile && fs.existsSync(kitFile) ? JSON.parse(fs.readFileSync(kitFile, "utf8")) : undefined;
if (!kitLocal) {
  skip("kit de SDD instalado", `sin \`${config.sdd.kitLocal}\` en este equipo: el kit no se versiona ni se nombra en el repo`);
} else {
  const skillRoots = (config.sdd.skillRoots ?? []).map((r) => (r.startsWith("~") ? path.join(os.homedir(), r.slice(1)) : abs(r)));
  const phases = kitLocal.phases ?? [];
  const missingSkills = phases.filter((phase) => !skillRoots.some((root) => fs.existsSync(path.join(root, phase))));
  if (!phases.length) bad("kit de SDD instalado", `\`${config.sdd.kitLocal}\` no declara \`phases\`.`);
  else if (!missingSkills.length) ok(`las ${phases.length} fases del kit \`${kitLocal.kit ?? "local"}\` están instaladas`);
  else if (process.env.CI) skip("kit de SDD instalado", `faltan ${missingSkills.length} fases; el kit no se versiona en el repo`);
  else bad("kit de SDD instalado", `faltan: ${missingSkills.join(", ")}. Instalá el kit o corregí \`${config.sdd.kitLocal}\`.`);
}

// El puntero de feature activa no puede quedar colgado. Desde que los artefactos
// viven en GitHub el puntero guarda el NÚMERO DE LA ISSUE MADRE (`#113`), no una
// carpeta —`specs/` ya no existe (#156)—, así que se valida la FORMA. Resolver la
// issue exigiría red, y este paso corre en el gate y en CI.
const pointer = abs(config.sdd.activeFeaturePointer);
if (fs.existsSync(pointer)) {
  const active = fs.readFileSync(pointer, "utf8").trim();
  if (!active) ok("puntero de feature activa vacío (sin SDD en curso)");
  else if (/^#\d+$/.test(active)) ok(`feature activa: issue ${active}`);
  else
    bad(
      "puntero de feature activa",
      `\`${active}\` no es una issue madre: el puntero guarda \`#<número>\` (ver docs/harness/sdd.md) o queda vacío.`,
    );
} else {
  ok("sin puntero de feature activa");
}

// ── Veredicto ────────────────────────────────────────────────────────────────
console.log("");
if (failures) {
  console.error(`harness-selftest: ${failures} problema(s). El arnés no está vivo.`);
  process.exit(1);
}
console.log("harness-selftest: ok");
