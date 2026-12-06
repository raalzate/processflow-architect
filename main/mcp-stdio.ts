/**
 * @fileOverview Entrada del servidor MCP directo en la app INSTALADA (feature 029).
 *
 * No es el proceso de la app: se lanza con el binario en modo Node
 * (`ELECTRON_RUN_AS_NODE=1 "<binario>" "<recursos>/app.asar/build/main/mcp-stdio.js"`),
 * así que no abre ventana, no toma el candado de instancia única y puede convivir
 * con la app abierta —a la que le reenvía las llamadas—. El bloque de
 * configuración con las rutas reales está en Ajustes → Servidor MCP.
 */
import { runDirectStdio } from "./services/mcp-direct";

runDirectStdio().catch((e) => {
  process.stderr.write(`[processflow-mcp] error fatal: ${e?.stack || e}\n`);
  process.exit(1);
});
