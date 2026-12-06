/**
 * @fileOverview Servidor MCP DIRECTO — stdio, sin la app (feature 029, #780).
 *
 * Un cliente MCP lo lanza desde cualquier carpeta y conecta aunque Processflow
 * esté cerrado. Es un servidor frontal con dos clientes detrás:
 *
 *   cliente MCP ──stdio──▶ frontal ─┬─ memoria ─▶ registro local (workspace de la app)
 *                                   └─ HTTP ────▶ la app, si está abierta (lienzo en vivo)
 *
 * Cada petición elige destino en el momento (`src/lib/mcp/bridge.ts`), así que
 * abrir o cerrar la app a mitad de sesión no obliga a reconectar: el cliente
 * recibe `tools/list_changed` y sigue. No usa Electron: corre igual con `tsx`
 * en el repo que con el binario instalado en modo Node.
 */

import os from "node:os";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { registerProcessflowTools } from "./mcp-tools";
import {
  configDirecta,
  elegirDestino,
  instruccionesDelPuente,
  urlDeApp,
  type ConfigDirecta,
} from "../../src/lib/mcp/bridge";
import { nombreDeAgente } from "../../src/lib/mcp/agent-presence";

/** Cuánto se espera a la app al conectar: en loopback, cerrada, rechaza al instante. */
const CONEXION_MS = 1500;
/** Cada cuánto se mira si la app apareció o se fue, para avisar sin esperar una llamada. */
const SONDEO_MS = 5000;
/**
 * Plazo de una llamada reenviada a la app. El del SDK (60 s) corta las acciones
 * que esperan una confirmación del humano; diez minutos no cortan a nadie y
 * tampoco dejan una sesión colgada para siempre.
 */
const LLAMADA_MS = 600_000;

export interface DirectOptions extends ConfigDirecta {
  /**
   * Cómo conectar con la app (los tests lo reemplazan por un servidor en memoria).
   * Devuelve null si la app no está.
   */
  connectApp?: (agent: string) => Promise<Client | null>;
  sondeoMs?: number;
}

const conPlazo = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e))
    );
  });

/** Cliente HTTP hacia la app abierta; null si no contesta. */
async function conectarPorHttp(port: number, agent: string): Promise<Client | null> {
  const client = new Client({ name: "processflow-direct", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(urlDeApp(port)), {
    // El nombre del cliente real viaja a la app: es el del cursor en el lienzo.
    // Codificado: una cabecera HTTP sólo lleva Latin-1 y un nombre con otra cosa
    // hacía fallar la conexión entera, sin aviso.
    requestInit: { headers: { "x-processflow-agent": encodeURIComponent(agent) } },
  });
  try {
    await conPlazo(client.connect(transport), CONEXION_MS);
    return client;
  } catch {
    void client.close().catch(() => {});
    return null;
  }
}

export async function createDirectServer(opts: DirectOptions): Promise<{ server: Server; close: () => Promise<void> }> {
  // -- Detrás, lado local: el registro de siempre sobre el workspace de la app.
  const localServer = new McpServer({ name: "processflow-architect", version: "0.1.0" });
  // El cliente del lado local es este puente: el arnés real es el que se conectó adelante (feature 030).
  let nombreDelCliente: () => string | undefined = () => undefined;
  registerProcessflowTools(localServer, {
    clientName: () => nombreDelCliente(),
    workspace: opts.workspace,
    defaultDiagramId: opts.diagram,
    defaultProject: opts.project,
    defaultOrg: opts.org,
    transport: "stdio",
  });
  const local = new Client({ name: "processflow-direct-local", version: "0.1.0" });
  const [aLocal, deLocal] = InMemoryTransport.createLinkedPair();
  await Promise.all([localServer.connect(deLocal), local.connect(aLocal)]);
  const locales = (await local.listTools()).tools.map((t) => t.name);

  // -- Adelante: lo que ve el cliente.
  let app: Client | null = null;
  let ultimaLista: string[] | null = null;
  const server = new Server(
    { name: "processflow-architect", version: "0.1.0" },
    { capabilities: { tools: { listChanged: true } }, instructions: instruccionesDelPuente(opts.port) }
  );
  nombreDelCliente = () => server.getClientVersion()?.name;
  const agente = () => nombreDeAgente({ agente: server.getClientVersion()?.name });
  const conectar = opts.connectApp ?? ((agent: string) => conectarPorHttp(opts.port, agent));

  const soltar = () => {
    const viejo = app;
    app = null;
    void viejo?.close().catch(() => {});
  };
  let conectando: Promise<Client | null> | null = null;

  /** La app, si está. Un cliente que dejó de contestar se descarta y se reintenta. */
  const appViva = async (): Promise<Client | null> => {
    if (app) {
      try {
        await conPlazo(app.ping(), CONEXION_MS);
        return app;
      } catch {
        soltar();
      }
    }
    // Una sola conexión en curso: dos llamadas simultáneas no abren dos clientes.
    conectando ??= conectar(agente()).finally(() => {
      conectando = null;
    });
    app = await conectando;
    return app;
  };

  const listar = async () => {
    const remoto = await appViva();
    if (remoto) {
      try {
        return { viva: true, lista: await remoto.listTools() };
      } catch {
        soltar();
      }
    }
    return { viva: false, lista: await local.listTools() };
  };

  /**
   * Avisa al cliente cuando la app aparece o se va: es lo único que cambia lo que
   * puede llamar. Sondea con `ping`, no con `tools/list`: la app arma un servidor
   * nuevo por petición y listar cada 5 s sería trabajo para nada.
   */
  let vivaAntes: boolean | null = null;
  const sondear = async () => {
    const viva = Boolean(await appViva());
    const cambio = vivaAntes !== null && viva !== vivaAntes;
    vivaAntes = viva;
    if (cambio) await server.sendToolListChanged().catch(() => {});
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { viva, lista } = await listar();
    vivaAntes = viva;
    return lista;
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const remoto = await appViva();
    const destino = elegirDestino({ appViva: Boolean(remoto), herramienta: name, locales, port: opts.port });
    if (destino.destino === "error") {
      return { content: [{ type: "text" as const, text: destino.mensaje }], isError: true };
    }
    if (destino.destino === "app") {
      try {
        return await remoto!.callTool({ name, arguments: args }, undefined, { timeout: LLAMADA_MS });
      } catch (e) {
        // Un error de PROTOCOLO es la respuesta de la app (argumentos inválidos,
        // herramienta desconocida): se devuelve tal cual, la app sigue ahí.
        if (e instanceof McpError && e.code !== -32001 && e.code !== -32000) throw e;
        soltar();
        void sondear().catch(() => {});
        return {
          content: [
            {
              type: "text" as const,
              text: `La app dejó de responder mientras atendía "${name}" (${e instanceof Error ? e.message : String(e)}). Puede que lo haya hecho igual: verificá con get_app_state o get_diagram antes de reintentar.`,
            },
          ],
          isError: true,
        };
      }
    }
    return local.callTool({ name, arguments: args });
  });

  // El sondeo arranca cuando el cliente ya se presentó: antes no hay nombre que
  // mandarle a la app, y el cursor quedaría como «Agente» toda la sesión.
  let sondeo: ReturnType<typeof setInterval> | undefined;
  server.oninitialized = () => {
    sondeo = setInterval(() => void sondear().catch(() => {}), opts.sondeoMs ?? SONDEO_MS);
    sondeo.unref?.();
  };

  return {
    server,
    close: async () => {
      clearInterval(sondeo);
      await app?.close().catch(() => {});
      await local.close().catch(() => {});
      await localServer.close().catch(() => {});
      await server.close().catch(() => {});
    },
  };
}

/** Arranque por stdio: lo llaman `mcp-server/index.ts --direct` y la entrada empaquetada. */
export async function runDirectStdio(
  args: readonly string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env
): Promise<void> {
  const config = configDirecta(args, env, { platform: process.platform, home: os.homedir() });
  const { server } = await createDirectServer(config);
  await server.connect(new StdioServerTransport());
  // stdout es el canal del protocolo: los logs van a stderr.
  process.stderr.write(
    `[processflow-mcp] listo (directo). Workspace: ${config.workspace} · app en ${urlDeApp(config.port)} si está abierta\n`
  );
}
