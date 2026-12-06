import { describe, expect, it } from "vitest";
import {
  argumento,
  cambioDeLista,
  configDirecta,
  elegirDestino,
  instruccionesDelPuente,
  puertoDeApp,
  urlDeApp,
  workspaceDeApp,
} from "../bridge";

describe("a dónde apunta el puente", () => {
  it("sólo a loopback, en un puerto válido", () => {
    expect(urlDeApp(7331)).toBe("http://127.0.0.1:7331/mcp");
    expect(puertoDeApp("8123")).toBe(8123);
    expect(puertoDeApp("80")).toBe(7331);
    expect(puertoDeApp("evil.com:80")).toBe(7331);
    expect(puertoDeApp(undefined)).toBe(7331);
  });
  it("usa el workspace de la app en cada sistema", () => {
    expect(workspaceDeApp({ platform: "darwin", home: "/Users/ana" })).toBe(
      "/Users/ana/Library/Application Support/processflow-architect/mcp-workspace"
    );
    expect(workspaceDeApp({ platform: "linux", home: "/home/ana" })).toBe(
      "/home/ana/.config/processflow-architect/mcp-workspace"
    );
    expect(workspaceDeApp({ platform: "linux", home: "/home/ana", env: { XDG_CONFIG_HOME: "/cfg" } })).toBe(
      "/cfg/processflow-architect/mcp-workspace"
    );
    expect(workspaceDeApp({ platform: "win32", home: "C:\\Users\\ana", env: { APPDATA: "C:\\Roam" } })).toBe(
      "C:\\Roam\\processflow-architect\\mcp-workspace"
    );
  });
});

describe("quién atiende una llamada", () => {
  const locales = ["create_diagram", "add_node"];
  it("con la app abierta, siempre la app", () => {
    expect(elegirDestino({ appViva: true, herramienta: "add_node", locales, port: 7331 })).toEqual({ destino: "app" });
    expect(elegirDestino({ appViva: true, herramienta: "get_screen", locales, port: 7331 })).toEqual({ destino: "app" });
  });
  it("con la app cerrada, lo local sigue andando", () => {
    expect(elegirDestino({ appViva: false, herramienta: "add_node", locales, port: 7331 })).toEqual({ destino: "local" });
  });
  it("lo que exige la app dice que hay que abrirla, sin reconectar", () => {
    const r = elegirDestino({ appViva: false, herramienta: "get_screen", locales, port: 7400 });
    expect(r.destino).toBe("error");
    expect(r.destino === "error" && r.mensaje).toContain("Ajustes → Servidor MCP");
    expect(r.destino === "error" && r.mensaje).toContain("127.0.0.1:7400");
    expect(r.destino === "error" && r.mensaje).toContain("No hace falta reconectar");
  });
});

describe("avisos al cliente", () => {
  it("avisa el cambio de lista sólo cuando cambia", () => {
    expect(cambioDeLista(null, ["a"])).toBe(false);
    expect(cambioDeLista(["a"], ["a"])).toBe(false);
    expect(cambioDeLista(["a"], ["a", "b"])).toBe(true);
    expect(cambioDeLista(["a", "b"], ["a", "c"])).toBe(true);
  });
  it("las instrucciones explican los dos modos y que el cambio es solo", () => {
    const t = instruccionesDelPuente(7400);
    expect(t).toContain("127.0.0.1:7400");
    expect(t).toContain("get_screen");
    expect(t).toContain("no hace falta reconectar");
  });
});

describe("configuración del servidor directo", () => {
  const sistema = { platform: "darwin", home: "/Users/ana" };
  it("por defecto, el workspace de la app y el puerto de fábrica", () => {
    expect(configDirecta([], {}, sistema)).toEqual({
      workspace: "/Users/ana/Library/Application Support/processflow-architect/mcp-workspace",
      port: 7331,
      diagram: undefined,
      project: undefined,
      org: undefined,
    });
  });
  it("los argumentos pisan al entorno", () => {
    const c = configDirecta(
      ["--direct", "--app-port", "7400", "--org=acme", "--diagram", "pedidos"],
      { PROCESSFLOW_WORKSPACE: "/ws", PROCESSFLOW_MCP_PORT: "7500", PROCESSFLOW_ORG: "otra" },
      sistema
    );
    expect(c).toMatchObject({ workspace: "/ws", port: 7400, org: "acme", diagram: "pedidos" });
  });
  it("un flag sin valor no se come al siguiente", () => {
    expect(argumento(["--diagram", "--direct"], "diagram")).toBeUndefined();
  });
});
