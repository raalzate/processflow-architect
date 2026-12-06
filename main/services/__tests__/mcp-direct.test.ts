/**
 * Servidor MCP directo (feature 029, #780): conecta sin la app y, si la app
 * aparece, le reenvía las llamadas sin que el cliente reconecte.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { createDirectServer } from "../mcp-direct";

/** Una «app» mínima en memoria: una herramienta que sólo existe con el lienzo. */
async function appFalsa(vistos: string[]) {
  const server = new McpServer({ name: "app", version: "0" });
  server.registerTool("get_app_state", { description: "estado", inputSchema: {} }, async () => ({
    content: [{ type: "text" as const, text: "Proyecto activo: Pedidos" }],
  }));
  server.registerTool(
    "create_diagram",
    { description: "en la app", inputSchema: { name: z.string(), notation: z.string().optional() } },
    async ({ name }) => ({ content: [{ type: "text" as const, text: `app:${name}` }] })
  );
  const client = new Client({ name: "puente", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  return { client, cerrar: () => server.close(), vistos };
}

describe("servidor MCP directo", () => {
  let ws: string;
  let cerrar: (() => Promise<void>)[] = [];
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-direct-"));
    cerrar = [];
  });
  afterEach(async () => {
    for (const c of cerrar) await c();
    await fs.rm(ws, { recursive: true, force: true });
  });

  /** Cliente MCP conectado al frontal; `app.actual` enciende y apaga la app. */
  async function sesion() {
    const app: { actual: Client | null; agentes: string[] } = { actual: null, agentes: [] };
    const { server, close } = await createDirectServer({
      workspace: ws,
      port: 7331,
      sondeoMs: 20,
      connectApp: async (agent) => {
        app.agentes.push(agent);
        return app.actual;
      },
    });
    const cliente = new Client({ name: "claude-code", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(b), cliente.connect(a)]);
    cerrar.push(close);
    return { cliente, app };
  }
  const texto = (r: any) => r.content.map((c: any) => c.text).join("\n");

  it("con la app cerrada conecta, lista las herramientas locales y diseña en el workspace", async () => {
    const { cliente } = await sesion();
    const nombres = (await cliente.listTools()).tools.map((t) => t.name);
    expect(nombres).toContain("create_diagram");
    expect(nombres).not.toContain("get_screen");
    const r = await cliente.callTool({ name: "create_diagram", arguments: { name: "Pedidos", notation: "ddd" } });
    expect(r.isError).toBeFalsy();
    expect(await fs.readdir(path.join(ws, ".processflow", "diagrams"))).toHaveLength(1);
  });

  it("una herramienta del lienzo con la app cerrada dice que hay que abrirla", async () => {
    const { cliente } = await sesion();
    const r = await cliente.callTool({ name: "get_screen", arguments: {} });
    expect(r.isError).toBe(true);
    expect(texto(r)).toContain("necesita la app abierta");
  });

  it("al abrirse la app, la siguiente llamada pasa por ella con el nombre del cliente, sin reconectar", async () => {
    const { cliente, app } = await sesion();
    await cliente.listTools();
    const falsa = await appFalsa([]);
    cerrar.push(falsa.cerrar);
    app.actual = falsa.client;
    expect(texto(await cliente.callTool({ name: "get_app_state", arguments: {} }))).toContain("Pedidos");
    expect(texto(await cliente.callTool({ name: "create_diagram", arguments: { name: "X" } }))).toBe("app:X");
    expect(app.agentes).toContain("claude-code");
    expect((await cliente.listTools()).tools.map((t) => t.name)).toEqual(["get_app_state", "create_diagram"]);
  });

  it("avisa tools/list_changed cuando la app aparece", async () => {
    const { cliente, app } = await sesion();
    await cliente.listTools();
    const avisado = new Promise<void>((resolve) =>
      cliente.setNotificationHandler(ToolListChangedNotificationSchema, () => resolve())
    );
    const falsa = await appFalsa([]);
    cerrar.push(falsa.cerrar);
    app.actual = falsa.client;
    await expect(Promise.race([avisado, new Promise((_, no) => setTimeout(() => no(new Error("sin aviso")), 2000))])).resolves.toBeUndefined();
  });

  it("si la app se va, vuelve a lo local", async () => {
    const { cliente, app } = await sesion();
    const falsa = await appFalsa([]);
    app.actual = falsa.client;
    expect(texto(await cliente.callTool({ name: "create_diagram", arguments: { name: "X" } }))).toBe("app:X");
    await falsa.cerrar();
    await falsa.client.close();
    app.actual = null;
    const r = await cliente.callTool({ name: "create_diagram", arguments: { name: "Local", notation: "ddd" } });
    expect(r.isError).toBeFalsy();
    expect(texto(r)).not.toBe("app:Local");
  });
});
