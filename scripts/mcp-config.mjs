#!/usr/bin/env node
/**
 * Imprime el bloque de configuración del servidor MCP DIRECTO con las rutas
 * absolutas de ESTE clon (feature 029, #780). El `.mcp.json` del repo usa rutas
 * relativas: sólo sirve con el repo como directorio de trabajo. Este bloque sirve
 * desde cualquier carpeta y conecta aunque la app esté cerrada.
 *
 *   npm run mcp:config            → JSON para pegar en el cliente
 *   npm run mcp:config -- --claude → el comando `claude mcp add-json` equivalente
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const servidor = {
  type: "stdio",
  command: "node",
  args: [path.join(repo, "node_modules", "tsx", "dist", "cli.mjs"), path.join(repo, "mcp-server", "index.ts"), "--direct"],
};

if (process.argv.includes("--claude")) {
  console.log(`claude mcp add-json processflow-architect '${JSON.stringify(servidor)}' --scope user`);
} else {
  console.log(JSON.stringify({ mcpServers: { "processflow-architect": servidor } }, null, 2));
}
