import { describe, it, expect } from "vitest";
import {
  clientConfigBlock,
  clientConfigJson,
  directClientConfigBlock,
  directClientConfigJson,
  mcpUrl,
  readMcpPrefs,
  MCP_DEFAULT_PORT,
  MCP_ENABLED_KEY,
  MCP_PORT_KEY,
} from "../mcp-settings";

describe("mcp-settings", () => {
  it("genera la URL y el bloque de configuración del cliente", () => {
    expect(mcpUrl(7331)).toBe("http://127.0.0.1:7331/mcp");
    const cfg = JSON.parse(clientConfigJson(8000));
    expect(cfg.mcpServers["processflow-architect"]).toEqual({
      type: "http",
      url: "http://127.0.0.1:8000/mcp",
    });
  });

  it("readMcpPrefs lee enabled y puerto válido", () => {
    const store = new Map<string, string>([
      [MCP_ENABLED_KEY, "1"],
      [MCP_PORT_KEY, "9000"],
    ]);
    expect(readMcpPrefs({ getItem: (k) => store.get(k) ?? null })).toEqual({
      enabled: true,
      port: 9000,
    });
  });

  it("readMcpPrefs cae a defaults ante valores inválidos o storage roto", () => {
    expect(
      readMcpPrefs({ getItem: () => "no-numero" })
    ).toEqual({ enabled: false, port: MCP_DEFAULT_PORT });
    expect(
      readMcpPrefs({ getItem: (k) => (k === MCP_PORT_KEY ? "80" : "0") }) // puerto <1024
    ).toEqual({ enabled: false, port: MCP_DEFAULT_PORT });
    expect(
      readMcpPrefs({ getItem: (k) => (k === MCP_PORT_KEY ? "99999" : "0") }) // puerto >65535
    ).toEqual({ enabled: false, port: MCP_DEFAULT_PORT });
    expect(
      readMcpPrefs({
        getItem: () => {
          throw new Error("boom");
        },
      })
    ).toEqual({ enabled: false, port: MCP_DEFAULT_PORT });
  });

  // Feature 029: conectar sin abrir la app.
  it("el bloque directo lanza el binario en modo Node sobre el workspace de la app", () => {
    const launch = { execPath: "/Apps/PF.app/Contents/MacOS/PF", entry: "/Apps/PF.app/Contents/Resources/app.asar/build/main/mcp-stdio.js", workspace: "/data/mcp-workspace" };
    const s = JSON.parse(directClientConfigJson(launch, 7331)).mcpServers["processflow-architect"];
    expect(s).toEqual({
      type: "stdio",
      command: launch.execPath,
      args: [launch.entry],
      env: { ELECTRON_RUN_AS_NODE: "1", PROCESSFLOW_WORKSPACE: "/data/mcp-workspace" },
    });
    expect(JSON.parse(directClientConfigJson(launch, 7400)).mcpServers["processflow-architect"].env.PROCESSFLOW_MCP_PORT).toBe("7400");
  });

  // Feature 030 (#791): el mismo servidor, en el formato de cada arnés.
  it("el bloque de la app sale en el formato del arnés elegido", () => {
    expect(clientConfigBlock("codex", 8000).text).toBe('[mcp_servers.processflow-architect]\nurl = "http://127.0.0.1:8000/mcp"\n');
    expect(JSON.parse(clientConfigBlock("agy", 8000).text).mcpServers["processflow-architect"]).toEqual({
      serverUrl: "http://127.0.0.1:8000/mcp",
    });
    expect(JSON.parse(clientConfigBlock("opencode", 8000).text).mcp["processflow-architect"].type).toBe("remote");
    expect(clientConfigBlock("claude", 8000).text).toBe(clientConfigJson(8000));
  });

  it("el bloque directo lleva binario, entrada y entorno en los cuatro arneses", () => {
    const launch = { execPath: "/Apps/PF.app/Contents/MacOS/PF", entry: "/r/build/main/mcp-stdio.js", workspace: "/data/ws" };
    const codex = directClientConfigBlock("codex", launch, 7400);
    expect(codex.text).toContain('command = "/Apps/PF.app/Contents/MacOS/PF"');
    expect(codex.text).toContain('ELECTRON_RUN_AS_NODE = "1"');
    expect(codex.text).toContain('PROCESSFLOW_MCP_PORT = "7400"');
    expect(codex.command).toContain("codex mcp add processflow-architect --env ELECTRON_RUN_AS_NODE=1");
    expect(JSON.parse(directClientConfigBlock("agy", launch, 7331).text).mcpServers["processflow-architect"].env).toEqual({
      ELECTRON_RUN_AS_NODE: "1",
      PROCESSFLOW_WORKSPACE: "/data/ws",
    });
    expect(JSON.parse(directClientConfigBlock("opencode", launch, 7331).text).mcp["processflow-architect"].command).toEqual([
      launch.execPath,
      launch.entry,
    ]);
    expect(directClientConfigBlock("claude", launch, 7331).text).toBe(directClientConfigJson(launch, 7331));
  });
});
