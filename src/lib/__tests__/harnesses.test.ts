import { describe, expect, it } from "vitest";
import { carpetaDeSkills, esHarnessId, HARNESS_IDS, HARNESSES, harnessDeCliente, mcpConfigBlock, type McpServerSpec } from "../harnesses";

const http: McpServerSpec = { kind: "http", url: "http://127.0.0.1:7331/mcp" };
const stdio: McpServerSpec = {
  kind: "stdio",
  command: "/Applications/Processflow Architect.app/Contents/MacOS/Processflow Architect",
  args: ["/recursos/build/main/mcp-stdio.js"],
  env: { ELECTRON_RUN_AS_NODE: "1", PROCESSFLOW_WORKSPACE: "/datos/mcp workspace" },
};
const N = "processflow-architect";

describe("registro de arneses", () => {
  it("conoce los cuatro, cada uno con su nombre, comando y carpetas", () => {
    expect(HARNESS_IDS).toEqual(["claude", "codex", "agy", "opencode"]);
    expect(HARNESS_IDS.map((h) => HARNESSES[h].label)).toEqual(["Claude Code", "Codex", "Antigravity", "opencode"]);
    for (const h of HARNESS_IDS) expect(HARNESSES[h].id).toBe(h);
    expect(esHarnessId("codex")).toBe(true);
    expect(esHarnessId("cursor")).toBe(false);
  });

  it("deduce el arnés de cómo se presenta el cliente MCP", () => {
    expect(harnessDeCliente("claude-code")).toBe("claude");
    expect(harnessDeCliente("codex-mcp-client")).toBe("codex");
    expect(harnessDeCliente("antigravity-client")).toBe("agy");
    expect(harnessDeCliente("opencode")).toBe("opencode");
    expect(harnessDeCliente("Agente")).toBeNull();
    expect(harnessDeCliente(undefined)).toBeNull();
  });

  it("cada arnés lee los skills de su carpeta, en el proyecto y en el HOME", () => {
    expect(carpetaDeSkills("claude", "project")).toBe(".claude/skills");
    expect(carpetaDeSkills("claude", "user")).toBe(".claude/skills");
    expect(carpetaDeSkills("codex", "project")).toBe(".agents/skills");
    expect(carpetaDeSkills("codex", "user")).toBe(".agents/skills");
    expect(carpetaDeSkills("agy", "project")).toBe(".agents/skills");
    expect(carpetaDeSkills("agy", "user")).toBe(".gemini/config/skills");
    expect(carpetaDeSkills("opencode", "project")).toBe(".opencode/skills");
    expect(carpetaDeSkills("opencode", "user")).toBe(".config/opencode/skills");
  });

  it("dice cómo se invoca un skill en cada uno", () => {
    expect(HARNESSES.claude.invocar("disenar-diagrama")).toBe("/disenar-diagrama");
    expect(HARNESSES.codex.invocar("disenar-diagrama")).toBe("$disenar-diagrama");
    expect(HARNESSES.agy.invocar("disenar-diagrama")).toBe("/disenar-diagrama");
  });
});

describe("bloque de conexión MCP por arnés", () => {
  it("Claude Code: `.mcp.json` y `claude mcp add-json`", () => {
    const b = mcpConfigBlock("claude", N, http);
    expect(b.format).toBe("json");
    expect(JSON.parse(b.text)).toEqual({ mcpServers: { [N]: { type: "http", url: http.url } } });
    expect(b.command).toBe(`claude mcp add-json ${N} '{"type":"http","url":"${http.url}"}' --scope user`);
    const d = JSON.parse(mcpConfigBlock("claude", N, stdio).text).mcpServers[N];
    expect(d).toEqual({ type: "stdio", command: (stdio as any).command, args: (stdio as any).args, env: (stdio as any).env });
  });

  it("Codex: tabla TOML en `~/.codex/config.toml` y `codex mcp add`", () => {
    const b = mcpConfigBlock("codex", N, http);
    expect(b.format).toBe("toml");
    expect(b.file).toBe("~/.codex/config.toml");
    expect(b.text).toBe(`[mcp_servers.${N}]\nurl = "${http.url}"\n`);
    expect(b.command).toBe(`codex mcp add ${N} --url ${http.url}`);
    const d = mcpConfigBlock("codex", N, stdio);
    expect(d.text).toBe(
      `[mcp_servers.${N}]\n` +
        `command = "/Applications/Processflow Architect.app/Contents/MacOS/Processflow Architect"\n` +
        `args = ["/recursos/build/main/mcp-stdio.js"]\n\n` +
        `[mcp_servers.${N}.env]\nELECTRON_RUN_AS_NODE = "1"\nPROCESSFLOW_WORKSPACE = "/datos/mcp workspace"\n`
    );
    // Rutas con espacios entre comillas; el comando va detrás de `--`.
    expect(d.command).toBe(
      `codex mcp add ${N} --env ELECTRON_RUN_AS_NODE=1 --env 'PROCESSFLOW_WORKSPACE=/datos/mcp workspace' -- ` +
        `'/Applications/Processflow Architect.app/Contents/MacOS/Processflow Architect' /recursos/build/main/mcp-stdio.js`
    );
  });

  it("Codex: una ruta de Windows queda escapada en el TOML", () => {
    const b = mcpConfigBlock("codex", N, { kind: "stdio", command: "C:\\Program Files\\PA\\pa.exe", args: [] });
    expect(b.text).toContain(`command = "C:\\\\Program Files\\\\PA\\\\pa.exe"`);
    expect(b.text).not.toContain(".env]");
  });

  it("Antigravity: `serverUrl` para HTTP, y los flags antes del nombre en `agy mcp add`", () => {
    const b = mcpConfigBlock("agy", N, http);
    expect(b.file).toBe("~/.gemini/config/mcp_config.json");
    expect(JSON.parse(b.text)).toEqual({ mcpServers: { [N]: { serverUrl: http.url } } });
    expect(b.command).toBe(`agy mcp add ${N} ${http.url}`);
    const d = mcpConfigBlock("agy", N, stdio);
    expect(JSON.parse(d.text).mcpServers[N]).toEqual({ command: (stdio as any).command, args: (stdio as any).args, env: (stdio as any).env });
    expect(d.command!.startsWith(`agy mcp add -e ELECTRON_RUN_AS_NODE=1 -e 'PROCESSFLOW_WORKSPACE=/datos/mcp workspace' ${N} -- `)).toBe(true);
  });

  it("opencode: clave `mcp`, `remote`/`local` y el comando como arreglo; sin comando de una línea", () => {
    const b = mcpConfigBlock("opencode", N, http);
    expect(JSON.parse(b.text).mcp[N]).toEqual({ type: "remote", url: http.url, enabled: true });
    expect(b.command).toBeNull();
    const d = JSON.parse(mcpConfigBlock("opencode", N, stdio).text).mcp[N];
    expect(d).toEqual({
      type: "local",
      command: [(stdio as any).command, ...(stdio as any).args],
      enabled: true,
      environment: (stdio as any).env,
    });
  });

  it("una comilla simple en una ruta no rompe el comando de shell", () => {
    const b = mcpConfigBlock("codex", N, { kind: "stdio", command: "/Users/o'neil/pa", args: [] });
    expect(b.command).toContain(`'/Users/o'\\''neil/pa'`);
  });
});
