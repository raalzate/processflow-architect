import { describe, it, expect } from "vitest";
import { buildGenerateLaunch, buildLaunch, claudeMcpConfig, DEFAULT_MAX_TURNS } from "../args";
import { parseLine, resultText, splitLines } from "../parse";
import { focusSystemPrompt } from "../prompt";
import { cliInstalado, estadoCli, publicarEstadoCli, resetEstadoCli } from "../capability";
import { MCP_SERVER_NAME } from "../types";

const base = { prompt: "pulí esta caja", mcpUrl: "http://127.0.0.1:7331/mcp", systemPrompt: "SYS" };

describe("buildLaunch — Claude Code", () => {
  it("lanza headless con stream-json, el MCP de la app inline y sólo sus tools", () => {
    const l = buildLaunch({ cli: "claude", ...base });
    expect(l.command).toBe("claude");
    // #462: el prompt va por STDIN; en los argumentos no aparece (ni tope ni flag).
    expect(l.args[l.args.length - 1]).toBe("-p");
    expect(l.stdin).toBe("pulí esta caja");
    expect(l.args).not.toContain("pulí esta caja");
    expect(l.args).toContain("stream-json");
    expect(l.args).toContain("--include-partial-messages");
    const i = l.args.indexOf("--mcp-config");
    expect(JSON.parse(l.args[i + 1])).toEqual({
      mcpServers: { [MCP_SERVER_NAME]: { type: "http", url: base.mcpUrl } },
    });
    expect(l.args).toContain("--strict-mcp-config");
    expect(l.args[l.args.indexOf("--setting-sources") + 1]).toBe("");
    // #461: allowlist explícita, nunca el comodín del servidor.
    const allowed = l.args.slice(l.args.indexOf("--allowedTools") + 1, l.args.indexOf("--disallowedTools"));
    expect(allowed).toEqual(chatMcpAllowlist());
    expect(l.args).not.toContain(`mcp__${MCP_SERVER_NAME}__*`);
    expect(l.args[l.args.indexOf("--append-system-prompt") + 1]).toBe("SYS");
    expect(l.args[l.args.indexOf("--max-turns") + 1]).toBe(String(DEFAULT_MAX_TURNS));
    expect(l.args).not.toContain("--resume");
  });

  it("con sesión previa reanuda la conversación", () => {
    const l = buildLaunch({ cli: "claude", ...base, sessionId: "abc" });
    expect(l.args[l.args.indexOf("--resume") + 1]).toBe("abc");
    expect(l.args.indexOf("--resume")).toBeLessThan(l.args.indexOf("-p"));
  });

  it("la config MCP es JSON válido con la URL dada", () => {
    expect(JSON.parse(claudeMcpConfig("http://127.0.0.1:9999/mcp")).mcpServers[MCP_SERVER_NAME].url).toBe(
      "http://127.0.0.1:9999/mcp"
    );
  });
});

describe("buildLaunch — Codex", () => {
  const overrides = (args: string[]) => args.filter((_, i) => args[i - 1] === "-c");

  it("usa exec --json con el MCP como override de config y el prompt por stdin", () => {
    const l = buildLaunch({ cli: "codex", ...base });
    expect(l.command).toBe("codex");
    expect(l.args[0]).toBe("exec");
    expect(l.args).toContain("--json");
    expect(overrides(l.args)).toContain(`mcp_servers.${MCP_SERVER_NAME}.url="${base.mcpUrl}"`);
    // #791: `-` final = el prompt sale de stdin, con el contexto de la caja delante.
    expect(l.args[l.args.length - 1]).toBe("-");
    expect(l.stdin).toContain("SYS");
    expect(l.stdin!.endsWith("pulí esta caja")).toBe(true);
    expect(l.args).not.toContain("pulí esta caja");
  });

  it("#791: la barrera — sólo las tools permitidas, aprobadas, sin shell ni ajustes del usuario", () => {
    const l = buildLaunch({ cli: "codex", ...base });
    const o = overrides(l.args);
    const lista = o.find((x) => x.startsWith(`mcp_servers.${MCP_SERVER_NAME}.enabled_tools=`))!;
    expect(JSON.parse(lista.split("=")[1])).toEqual([...CHAT_MCP_TOOLS]);
    expect(lista).not.toContain("delete_view");
    expect(o).toContain(`mcp_servers.${MCP_SERVER_NAME}.default_tools_approval_mode="approve"`);
    expect(o).toContain("features.shell_tool=false");
    expect(l.args).toContain("--ignore-user-config");
    expect(l.args).toContain("--ignore-rules");
    expect(l.args[l.args.indexOf("-s") + 1]).toBe("read-only");
  });

  it("con sesión previa usa exec … resume <id>, sin repetir el contexto", () => {
    const l = buildLaunch({ cli: "codex", ...base, sessionId: "t1" });
    const i = l.args.indexOf("resume");
    expect(l.args[i + 1]).toBe("t1");
    // `-s` y `-C` son de `exec`: `resume` no los acepta y van antes.
    expect(l.args.indexOf("-s")).toBeLessThan(i);
    expect(l.stdin).toBe("pulí esta caja");
  });
});

describe("parseLine — Claude Code", () => {
  it("init da la sesión, los deltas dan texto, assistant da tool_use, user da tool_result, result cierra", () => {
    const ev = (o: unknown) => parseLine("claude", JSON.stringify(o));
    expect(ev({ type: "system", subtype: "init", session_id: "s1" })).toEqual([{ type: "session", sessionId: "s1" }]);
    expect(ev({ type: "stream_event", event: { delta: { type: "text_delta", text: "Ho" } } })).toEqual([
      { type: "text", delta: "Ho" },
    ]);
    expect(
      ev({ type: "assistant", message: { content: [{ type: "text", text: "x" }, { type: "tool_use", name: "mcp__processflow__get_focused_element", input: {} }] } })
    ).toEqual([{ type: "tool_use", name: "mcp__processflow__get_focused_element", input: {} }]);
    expect(ev({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "text", text: "ficha" }] }] } })).toEqual([
      { type: "tool_result", text: "ficha" },
    ]);
    expect(ev({ type: "result", subtype: "success", result: "listo", num_turns: 3, total_cost_usd: 0.4, session_id: "s1" })).toEqual([
      { type: "result", ok: true, text: "listo", turns: 3, costUsd: 0.4, sessionId: "s1" },
    ]);
    expect(ev({ type: "result", subtype: "error_max_turns", is_error: true, result: "" })[0]).toMatchObject({ type: "result", ok: false });
  });

  it("ignora ruido y líneas que no son JSON sin lanzar", () => {
    expect(parseLine("claude", "no es json")).toEqual([]);
    expect(parseLine("claude", JSON.stringify({ type: "rate_limit_event" }))).toEqual([]);
    expect(parseLine("claude", "")).toEqual([]);
  });
});

describe("parseLine — Codex", () => {
  it("thread.started da la sesión, agent_message texto, mcp_tool_call tool_use+result, turn.* cierra", () => {
    const ev = (o: unknown) => parseLine("codex", JSON.stringify(o));
    expect(ev({ type: "thread.started", thread_id: "t1" })).toEqual([{ type: "session", sessionId: "t1" }]);
    expect(ev({ type: "item.completed", item: { type: "agent_message", text: "hola" } })).toEqual([{ type: "text", delta: "hola" }]);
    expect(
      ev({ type: "item.completed", item: { type: "mcp_tool_call", server: "processflow", tool: "get_focused_element", arguments: {}, result: { content: [{ type: "text", text: "ficha" }] } } })
    ).toEqual([
      { type: "tool_use", name: "processflow.get_focused_element", input: {} },
      { type: "tool_result", text: "ficha" },
    ]);
    expect(ev({ type: "turn.completed" })).toEqual([{ type: "result", ok: true, text: "" }]);
    expect(ev({ type: "turn.failed", error: { message: "boom" } })).toEqual([{ type: "result", ok: false, text: "boom" }]);
    expect(ev({ type: "error", message: "sin sesión" })).toEqual([{ type: "error", message: "sin sesión" }]);
  });
});

// Feature 021: el CLI como generador de texto para el router (razona el CLI, actúa la app).
describe("buildGenerateLaunch", () => {
  it("Claude: un turno, sin tools, sin MCP, sin persistir sesión, con prompt de sistema", () => {
    const l = buildGenerateLaunch({ cli: "claude", prompt: "P", system: "S" });
    expect(l.command).toBe("claude");
    expect(l.args[l.args.length - 1]).toBe("-p");
    expect(l.stdin).toBe("P");
    // #462: stream-json para medir inactividad y leer el costo del `result`.
    expect(l.args[l.args.indexOf("--output-format") + 1]).toBe("stream-json");
    expect(l.args).toContain("--verbose");
    // #820: sin parciales el CLI calla hasta tener la respuesta entera y una generación
    // larga caía en el corte de inactividad aunque estuviera escribiendo.
    expect(l.args).toContain("--include-partial-messages");
    expect(l.args[l.args.indexOf("--max-turns") + 1]).toBe("1");
    expect(l.args[l.args.indexOf("--tools") + 1]).toBe("");
    expect(JSON.parse(l.args[l.args.indexOf("--mcp-config") + 1])).toEqual({ mcpServers: {} });
    expect(l.args).toContain("--strict-mcp-config");
    expect(l.args).toContain("--no-session-persistence");
    // Sin hooks ni ajustes del repo del usuario: forzaban un 2º turno (error_max_turns).
    expect(l.args[l.args.indexOf("--setting-sources") + 1]).toBe("");
    expect(l.args[l.args.indexOf("--append-system-prompt") + 1]).toBe("S");
    expect(buildGenerateLaunch({ cli: "claude", prompt: "P" }).args).not.toContain("--append-system-prompt");
  });

  it("Codex: exec --json con el sistema dentro del mensaje", () => {
    const l = buildGenerateLaunch({ cli: "codex", prompt: "P", system: "S" });
    expect(l.command).toBe("codex");
    expect(l.args.slice(0, 2)).toEqual(["exec", "--json"]);
    // #791: por stdin, como Claude; generador puro sin shell ni config ajena.
    expect(l.args[l.args.length - 1]).toBe("-");
    expect(l.stdin).toContain("S");
    expect(l.stdin).toContain("P");
    expect(l.args).toContain("--ignore-user-config");
    expect(l.args).toContain("features.shell_tool=false");
  });

  it("Antigravity: el turno por stdin como NDJSON `event: user`, con el sistema dentro y `-p=` al final", () => {
    const l = buildGenerateLaunch({ cli: "agy", prompt: "-P", system: "S" });
    expect(l.command).toBe("agy");
    // `-p` suelto se traga el flag siguiente como prompt (verificado en vivo).
    expect(l.args[l.args.length - 1]).toBe("-p=");
    expect(l.args[l.args.indexOf("--input-format") + 1]).toBe("stream-json");
    expect(l.args[l.args.indexOf("--output-format") + 1]).toBe("stream-json");
    const msg = JSON.parse(l.stdin!);
    expect(msg.event).toBe("user");
    expect(msg.message.content).toContain("S");
    expect(msg.message.content).toContain("-P");
    // El prompt nunca viaja por argv: sin tope de E2BIG ni riesgo de flag.
    expect(l.args.join(" ")).not.toContain("-P");
  });
});

describe("#791 — Antigravity en el chat de la ficha", () => {
  it("pasa la validación y declara su config MCP como archivo del workspace", () => {
    expect(validarLaunch({ cli: "agy", ...base })).toMatchObject({ ok: true });
    expect(CHAT_ENGINES).toContain("agy");
    const l = buildLaunch({ cli: "agy", ...base });
    expect(l.command).toBe("agy");
    expect(l.files).toHaveLength(1);
    expect(l.files![0].path).toBe(".agents/mcp_config.json");
    expect(JSON.parse(l.files![0].content)).toEqual({
      mcpServers: { [MCP_SERVER_NAME]: { serverUrl: base.mcpUrl, enabledTools: [...CHAT_MCP_TOOLS] } },
    });
    expect(l.subdir).toMatch(/^agy-[a-z0-9]+$/);
  });

  it("cada caja corre en su carpeta: dos fichas abiertas no se pisan la config", () => {
    const a = buildLaunch({ cli: "agy", ...base, mcpUrl: `${base.mcpUrl}?focus=n1` });
    const b = buildLaunch({ cli: "agy", ...base, mcpUrl: `${base.mcpUrl}?focus=n2` });
    expect(a.subdir).not.toBe(b.subdir);
    expect(buildLaunch({ cli: "agy", ...base, mcpUrl: `${base.mcpUrl}?focus=n1` }).subdir).toBe(a.subdir);
  });

  it("la barrera: permite sólo el MCP de la app y deniega shell, escritura y lectura", () => {
    const l = buildLaunch({ cli: "agy", ...base });
    const ajustes = JSON.parse(l.args[l.args.indexOf("--settings") + 1]);
    expect(ajustes.permissions.allow).toEqual([`mcp(${MCP_SERVER_NAME}/*)`]);
    expect(ajustes.permissions.deny).toEqual(["command(*)", "write_file(*)", "read_file(*)"]);
    expect(l.args).toContain("--disable-slash-commands");
    expect(l.args[l.args.length - 1]).toBe("-p=");
  });

  it("el mensaje va por stdin con el contexto delante; al reanudar, sólo el mensaje", () => {
    const primero = JSON.parse(buildLaunch({ cli: "agy", ...base }).stdin!);
    expect(primero.event).toBe("user");
    expect(primero.message.content).toContain("SYS");
    expect(primero.message.content).toContain("pulí esta caja");
    const l = buildLaunch({ cli: "agy", ...base, sessionId: "c1" });
    expect(l.args[l.args.indexOf("--conversation") + 1]).toBe("c1");
    expect(JSON.parse(l.stdin!).message.content).toBe("pulí esta caja");
  });

  it("con carpetas adjuntas las suma y deja de denegar la lectura", () => {
    const l = buildLaunch({ cli: "agy", ...base, dirs: ["/Users/u/repo"] });
    expect(l.args[l.args.indexOf("--add-dir") + 1]).toBe("/Users/u/repo");
    const ajustes = JSON.parse(l.args[l.args.indexOf("--settings") + 1]);
    expect(ajustes.permissions.deny).toEqual(["command(*)", "write_file(*)"]);
  });

  it("muestra las tools: la del MCP con su servidor, su resultado y su error", () => {
    const ev = (o: unknown) => parseLine("agy", JSON.stringify({ event: "step_update", step_update: o }));
    const llamada = { ServerName: "processflow", ToolName: "get_view", Arguments: { view: "v1" } };
    expect(ev({ step_type: "tool", state: "ACTIVE", tool_name: "call_mcp_tool", tool_info: { parameters: llamada } })).toEqual([
      { type: "tool_use", name: "processflow.get_view", input: { view: "v1" } },
    ]);
    expect(ev({ step_type: "tool", state: "DONE", tool_name: "call_mcp_tool", tool_info: { parameters: llamada, output: "ok" } })).toEqual([
      { type: "tool_result", text: "ok" },
    ]);
    expect(
      ev({ step_type: "tool", state: "ERROR", tool_name: "run_command", tool_info: { error: { type: "TOOL_ERROR", message: "permission check failed" } } })
    ).toEqual([{ type: "tool_result", text: "Error: permission check failed" }]);
    expect(ev({ step_type: "tool", state: "ACTIVE", tool_name: "run_command", tool_info: { parameters: { CommandLine: "ls" } } })).toEqual([
      { type: "tool_use", name: "run_command", input: { CommandLine: "ls" } },
    ]);
  });
});

describe("#791 — Codex: una tool rechazada se ve con su motivo", () => {
  it("`result: null` + `error` da un tool_result con el error", () => {
    const item = { type: "mcp_tool_call", server: "processflow", tool: "delete_view", arguments: {}, result: null, error: { message: "no existe" } };
    expect(parseLine("codex", JSON.stringify({ type: "item.completed", item }))).toEqual([
      { type: "tool_use", name: "processflow.delete_view", input: {} },
      { type: "tool_result", text: "Error: no existe" },
    ]);
  });
});

describe("resultText", () => {
  it("Antigravity: toma `response` del `result` y el `error` cuando no fue SUCCESS", () => {
    const ok = [
      JSON.stringify({ event: "init", conversation_id: "c" }),
      JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "O" } }),
      JSON.stringify({ event: "result", result: { conversation_id: "c", status: "SUCCESS", response: "OK\n", num_turns: 1 } }),
    ].join("\n");
    expect(resultText("agy", ok)).toEqual({ text: "OK" });
    const mal = JSON.stringify({ event: "result", result: { status: "ERROR", response: "", error: "Error: empty prompt." } });
    expect(resultText("agy", mal)).toEqual({ error: "Error: empty prompt." });
    expect(resultText("agy", "")).toEqual({ error: "Antigravity no devolvió una respuesta." });
  });

  it("Antigravity: los deltas del agente son texto y el init trae la sesión", () => {
    const ev = (o: unknown) => parseLine("agy", JSON.stringify(o));
    expect(ev({ event: "init", conversation_id: "c" })).toEqual([{ type: "session", sessionId: "c" }]);
    expect(ev({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "Ho" } })).toEqual([
      { type: "text", delta: "Ho" },
    ]);
    expect(ev({ event: "step_update", step_update: { step_type: "user_input", state: "DONE" } })).toEqual([]);
  });

  it("Claude: toma `result` del JSON (aunque venga en varias líneas) y el error cuando no fue éxito", () => {
    expect(resultText("claude", '{\n  "type": "result",\n  "subtype": "success",\n  "result": " OK "\n}\n')).toEqual({ text: "OK" });
    expect(resultText("claude", JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, result: "" }))).toEqual({
      error: "Claude Code terminó con error_max_turns.",
    });
    expect(resultText("claude", "")).toEqual({ error: "Claude Code no devolvió una respuesta." });
    expect(resultText("claude", "{no json")).toEqual({ error: "La respuesta de Claude Code no es JSON." });
  });

  it("Codex: junta los agent_message y reporta el error del turno", () => {
    const ok = [
      JSON.stringify({ type: "thread.started", thread_id: "t" }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Hola" } }),
      JSON.stringify({ type: "turn.completed" }),
    ].join("\n");
    expect(resultText("codex", ok)).toEqual({ text: "Hola" });
    expect(resultText("codex", JSON.stringify({ type: "turn.failed", error: { message: "boom" } }))).toEqual({ error: "boom" });
  });
});

describe("capability", () => {
  it("sin publicar no afirma nada; publicado dice qué CLI hay", () => {
    resetEstadoCli();
    expect(estadoCli()).toBeNull();
    expect(cliInstalado("claude")).toBe(false);
    publicarEstadoCli([{ cli: "claude", installed: true, version: "2" }, { cli: "codex", installed: false }]);
    expect(cliInstalado("claude")).toBe(true);
    expect(cliInstalado("codex")).toBe(false);
    resetEstadoCli();
  });
});

describe("splitLines", () => {
  it("devuelve las líneas completas y guarda el trozo cortado", () => {
    const a = splitLines("", '{"a":1}\n{"b":');
    expect(a.lines).toEqual(['{"a":1}']);
    expect(a.rest).toBe('{"b":');
    const b = splitLines(a.rest, '2}\n');
    expect(b.lines).toEqual(['{"b":2}']);
    expect(b.rest).toBe("");
  });
});

describe("focusSystemPrompt", () => {
  it("con ruta base la nombra y habilita leer ahí (#670)", () => {
    const p = focusSystemPrompt({ elementName: "X", viewName: "Modelo", hasSpec: false, rutaBase: "/repo" });
    expect(p).toContain('"/repo"');
    expect(p).toMatch(/Read, Glob y Grep/);
    expect(focusSystemPrompt({ elementName: "X", viewName: "Modelo", hasSpec: false })).not.toMatch(/ruta base/);
  });

  it("nombra la caja, la vista, las tools del MCP y exige proponer antes de escribir", () => {
    const p = focusSystemPrompt({ elementName: "RabbitMQ", viewName: "Modelo", projectName: "Demo", hasSpec: true });
    expect(p).toContain('"RabbitMQ"');
    expect(p).toContain('"Modelo"');
    expect(p).toContain('"Demo"');
    expect(p).toContain(`mcp__${MCP_SERVER_NAME}__get_focused_element`);
    expect(p).toContain(`mcp__${MCP_SERVER_NAME}__set_view_element_spec`);
    expect(p).toContain("merge: true");
    expect(p).toContain("needsClarification");
    expect(p.indexOf("propuesta")).toBeGreaterThan(-1);
    expect(p).toContain("no exportes");
  });

  it("sin spec previa no pide merge", () => {
    expect(focusSystemPrompt({ elementName: "A", viewName: "V", hasSpec: false })).not.toContain("merge: true");
  });
});

// #459: sin Claude Code ni Codex, el chat cae a la IA de la app.
import { CHAT_ENGINES, engineLabel, fallbackNotice, resolveChatEngine } from "../engine";

describe("resolveChatEngine", () => {
  const claudeSi = [{ cli: "claude" as const, installed: true }, { cli: "codex" as const, installed: false }];
  const ninguno = [{ cli: "claude" as const, installed: false }, { cli: "codex" as const, installed: false }];

  it("respeta el CLI instalado y la elección de la IA de la app", () => {
    expect(resolveChatEngine("claude", claudeSi)).toEqual({ engine: "claude", fallback: false });
    expect(resolveChatEngine("app", ninguno)).toEqual({ engine: "app", fallback: false });
  });

  it("un CLI que no está cae a la IA de la app y lo declara", () => {
    expect(resolveChatEngine("codex", claudeSi)).toEqual({ engine: "app", fallback: true });
    expect(resolveChatEngine("claude", ninguno)).toEqual({ engine: "app", fallback: true });
    expect(fallbackNotice("claude")).toMatch(/Claude Code no está instalado.*IA de la app/);
  });

  it("sin saber qué hay todavía, no cae (el selector no parpadea al abrir)", () => {
    expect(resolveChatEngine("claude", null)).toEqual({ engine: "claude", fallback: false });
  });

  it("ofrece los tres CLI y la IA de la app con su nombre", () => {
    expect(CHAT_ENGINES).toEqual(["claude", "codex", "agy", "app"]);
    expect(CHAT_ENGINES.map(engineLabel)).toEqual(["Claude Code", "Codex", "Antigravity", "IA de la app"]);
  });
});

// #460: carpetas adjuntas como contexto, sólo lectura.
import { carpetasValidas, DENIED_TOOLS, READ_ONLY_TOOLS } from "../args";

describe("carpetas adjuntas", () => {
  const conCarpeta = { ...base, dirs: ["/Users/u/repo", "/Users/u/docs"] };

  it("Claude: cada carpeta con su --add-dir y herramientas de lectura; escribir y ejecutar denegados", () => {
    const l = buildLaunch({ cli: "claude", ...conCarpeta });
    const i = l.args.indexOf("--add-dir");
    expect(l.args.slice(i, i + 4)).toEqual(["--add-dir", "/Users/u/repo", "--add-dir", "/Users/u/docs"]);
    const allowed = l.args.slice(l.args.indexOf("--allowedTools") + 1, l.args.indexOf("--disallowedTools"));
    expect(allowed).toEqual([...chatMcpAllowlist(), ...READ_ONLY_TOOLS]);
    const denied = l.args.slice(l.args.indexOf("--disallowedTools") + 1, l.args.indexOf("--append-system-prompt"));
    expect(denied).toEqual([...DENIED_TOOLS]);
  });

  it("sin carpetas no hay --add-dir ni herramientas de lectura, pero escribir sigue denegado", () => {
    const l = buildLaunch({ cli: "claude", ...base });
    expect(l.args).not.toContain("--add-dir");
    expect(l.args).not.toContain("Read");
    expect(l.args).toContain("--disallowedTools");
  });

  it("Codex: la primera carpeta es su directorio, en sandbox de sólo lectura", () => {
    const l = buildLaunch({ cli: "codex", ...conCarpeta });
    expect(l.args[l.args.indexOf("-C") + 1]).toBe("/Users/u/repo");
    expect(l.args[l.args.indexOf("-s") + 1]).toBe("read-only");
    // #791: para leer la carpeta necesita la shell; sin carpetas va apagada.
    expect(l.args).not.toContain("features.shell_tool=false");
  });

  it("descarta rutas relativas, las que parecen flags y las repetidas", () => {
    expect(carpetasValidas(["docs", "-rf", " /a ", "/a", "C:\\proy"])).toEqual(["/a", "C:\\proy"]);
    expect(carpetasValidas(undefined)).toEqual([]);
  });

  it("el prompt nombra las carpetas, pide citar el archivo y prohíbe escribir", () => {
    const p = focusSystemPrompt({ elementName: "A", viewName: "V", hasSpec: false, dirs: ["/Users/u/repo"] });
    expect(p).toContain('"/Users/u/repo"');
    expect(p).toMatch(/sólo lectura/);
    expect(p).toMatch(/citá el archivo/);
    expect(focusSystemPrompt({ elementName: "A", viewName: "V", hasSpec: false })).not.toMatch(/carpetas adjuntas/);
  });
});

import { nombreCarpeta } from "../engine";

describe("nombreCarpeta", () => {
  it("muestra la última parte de la ruta, en macOS/Linux y en Windows", () => {
    expect(nombreCarpeta("/Users/u/proyectos/pagos-svc")).toBe("pagos-svc");
    expect(nombreCarpeta("/Users/u/docs/")).toBe("docs");
    expect(nombreCarpeta("C:\\proy\\api")).toBe("api");
    expect(nombreCarpeta("/")).toBe("/");
  });
});

// #461: bloqueantes de la validación previa a la entrega.
import { chatMcpAllowlist, CHAT_MCP_TOOLS } from "../args";
import { validarGenerate, validarLaunch } from "../validate";

describe("#461/#462 — un prompt que empieza con «-» nunca es un flag", () => {
  for (const prompt of ["- agregá un criterio", "--permission-mode=bypassPermissions", "--add-dir=/"]) {
    it(`«${prompt}»: los tres CLI lo reciben por stdin, nunca como argumento`, () => {
      for (const l of [buildLaunch({ cli: "claude", ...base, prompt }), buildGenerateLaunch({ cli: "claude", prompt })]) {
        expect(l.stdin).toBe(prompt);
        expect(l.args).not.toContain(prompt);
      }
      for (const l of [
        buildLaunch({ cli: "codex", ...base, prompt }),
        buildLaunch({ cli: "codex", ...base, prompt, sessionId: "s1" }),
        buildGenerateLaunch({ cli: "codex", prompt }),
      ]) {
        // #791: Codex también por stdin (`-` final); antes iba detrás de `--`.
        expect(l.stdin!.endsWith(prompt)).toBe(true);
        expect(l.args).not.toContain(prompt);
        expect(l.args[l.args.length - 1]).toBe("-");
      }
      for (const l of [buildLaunch({ cli: "agy", ...base, prompt, sessionId: "c1" }), buildGenerateLaunch({ cli: "agy", prompt })]) {
        expect(JSON.parse(l.stdin!).message.content).toBe(prompt);
        expect(l.args).not.toContain(prompt);
      }
    });
  }

  it("un prompt enorme no viaja por argv (tope de Linux/Windows)", () => {
    const enorme = "x".repeat(300_000);
    const l = buildGenerateLaunch({ cli: "claude", prompt: enorme, system: "S" });
    expect(Math.max(...l.args.map((a) => a.length))).toBeLessThan(32_000);
    expect(l.stdin?.length).toBe(300_000);
  });
});

describe("#461 — el chat sólo puede usar tools no destructivas del MCP", () => {
  it("la allowlist no incluye nada que borre o reemplace", () => {
    for (const t of ["delete_view", "set_view_graph", "remove_view_element", "remove_view_edge", "delete_org", "install_skill", "export_to_app", "rename_view"]) {
      expect(CHAT_MCP_TOOLS as readonly string[]).not.toContain(t);
    }
    expect(CHAT_MCP_TOOLS).toContain("set_view_element_spec");
    expect(chatMcpAllowlist().every((t) => t.startsWith(`mcp__${MCP_SERVER_NAME}__`) && !t.endsWith("*"))).toBe(true);
  });
});

describe("#461 — validación de lo que llega por IPC", () => {
  const ok = { cli: "claude", prompt: "hola", mcpUrl: "http://127.0.0.1:7331/mcp", systemPrompt: "S" };

  it("acepta la entrada de la app", () => {
    expect(validarLaunch(ok).ok).toBe(true);
    expect(validarLaunch({ ...ok, sessionId: "1a5a06c0-a512-4351", dirs: ["/a"], maxTurns: 25 }).ok).toBe(true);
    expect(validarGenerate({ cli: "codex", prompt: "p", system: "s" }).ok).toBe(true);
  });

  it("rechaza agente desconocido, URL ajena o inyectable, sesión rara y carpetas mal formadas", () => {
    const casos: [Record<string, unknown>, RegExp][] = [
      [{ ...ok, cli: "bash" }, /desconocido/],
      [{ ...ok, prompt: "  " }, /vacío/],
      [{ ...ok, mcpUrl: "http://evil.com/mcp" }, /no es la de la app/],
      [{ ...ok, mcpUrl: 'http://127.0.0.1:7331/mcp" -c x="y' }, /no es la de la app/],
      [{ ...ok, mcpUrl: "http://127.0.0.1:80/mcp" }, /fuera de rango/],
      [{ ...ok, sessionId: "a b" }, /sesión/],
      [{ ...ok, sessionId: "--fork-session" }, /sesión/],
      [{ ...ok, dirs: "/a" }, /carpetas/],
      [{ ...ok, maxTurns: 999 }, /turnos/],
    ];
    for (const [entrada, error] of casos) {
      const r = validarLaunch(entrada);
      expect(r.ok, JSON.stringify(entrada)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(error);
    }
    expect(validarGenerate({ cli: "x", prompt: "p" }).ok).toBe(false);
    expect(validarGenerate(null).ok).toBe(false);
  });
});

describe("#461 — el agente escribe la spec por id, no por nombre", () => {
  it("con id, set_view_element_spec usa el id; sin id, cae al nombre", () => {
    const conId = focusSystemPrompt({ elementName: "RabbitMQ", elementId: "mq", viewName: "V", hasSpec: false });
    expect(conId).toContain('set_view_element_spec con name "mq"');
    expect(conId).toContain('"RabbitMQ"');
    expect(focusSystemPrompt({ elementName: "RabbitMQ", viewName: "V", hasSpec: false })).toContain('name "RabbitMQ"');
  });
});

// #461 dejó a Codex fuera del chat hasta verificar su barrera; #791 la verificó.
import { engineHabilitado, CHAT_CLIS_HABILITADOS } from "../engine";

describe("#791 — los tres CLI habilitados en el chat, cada uno con su barrera verificada", () => {
  it("instalado, atiende él; sin instalar, cae a la IA de la app y lo explica", () => {
    const estados = [
      { cli: "claude" as const, installed: true },
      { cli: "codex" as const, installed: true },
      { cli: "agy" as const, installed: false },
    ];
    expect(CHAT_CLIS_HABILITADOS).toEqual(["claude", "codex", "agy"]);
    for (const e of ["claude", "codex", "agy", "app"] as const) expect(engineHabilitado(e)).toBe(true);
    expect(resolveChatEngine("codex", estados)).toEqual({ engine: "codex", fallback: false });
    expect(resolveChatEngine("agy", estados)).toEqual({ engine: "app", fallback: true });
    expect(fallbackNotice("agy")).toMatch(/Antigravity no está instalado/);
  });
});

// #462: el modo texto puro usa stream-json — varios eventos y el `result` al final, con costo.
describe("resultText con stream-json", () => {
  it("toma el ÚLTIMO result de un stream de eventos, con su costo", () => {
    const stream = [
      JSON.stringify({ type: "system", subtype: "init", session_id: "s" }),
      JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "ho" }] } }),
      JSON.stringify({ type: "result", subtype: "success", result: " Hola ", total_cost_usd: 0.11 }),
      "",
    ].join("\n");
    expect(resultText("claude", stream)).toEqual({ text: "Hola", costUsd: 0.11 });
  });

  it("un result de error trae el motivo y el costo gastado igual", () => {
    const s = JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, result: "", total_cost_usd: 0.2 });
    expect(resultText("claude", s)).toEqual({ error: "Claude Code terminó con error_max_turns.", costUsd: 0.2 });
  });
});
