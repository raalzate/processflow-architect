#!/usr/bin/env tsx
/**
 * Imprime el bloque de configuración del servidor MCP DIRECTO con las rutas
 * absolutas de ESTE clon (feature 029, #780), en el formato del arnés que se
 * pida (feature 030, #791). El `.mcp.json` del repo usa rutas relativas: sólo
 * sirve con el repo como directorio de trabajo. Este bloque sirve desde
 * cualquier carpeta y conecta aunque la app esté cerrada.
 *
 *   npm run mcp:config                → bloque para Claude Code (JSON `mcpServers`)
 *   npm run mcp:config -- --codex     → tabla TOML + `codex mcp add …`
 *   npm run mcp:config -- --agy       → JSON de Antigravity + `agy mcp add …`
 *   npm run mcp:config -- --opencode  → JSON de opencode
 *   npm run mcp:config -- --claude    → JSON + `claude mcp add-json …`
 *   … --command                       → sólo el comando, para pegar o encadenar
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARNESS_IDS, HARNESSES, mcpConfigBlock, type HarnessId, type McpServerSpec } from "../src/lib/harnesses";
import { MCP_CLIENT_NAME } from "../src/lib/mcp-settings";

const repo = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const servidor: McpServerSpec = {
  kind: "stdio",
  command: "node",
  args: [path.join(repo, "node_modules", "tsx", "dist", "cli.mjs"), path.join(repo, "mcp-server", "index.ts"), "--direct"],
};

const args = process.argv.slice(2);
const pedido = HARNESS_IDS.find((h) => args.includes(`--${h}`));
const harness: HarnessId = pedido ?? "claude";
const bloque = mcpConfigBlock(harness, MCP_CLIENT_NAME, servidor);

if (args.includes("--command")) {
  if (!bloque.command) {
    console.error(`${HARNESSES[harness].label} no tiene un comando de alta de una línea: pegá el bloque en ${bloque.file}.`);
    process.exit(1);
  }
  console.log(bloque.command);
} else if (!pedido) {
  // Sin arnés: el JSON solo, como siempre (hay quien lo redirige a un archivo).
  console.log(bloque.text);
} else {
  console.log(`# ${HARNESSES[harness].label} — va en ${bloque.file}\n`);
  console.log(bloque.text);
  if (bloque.command) console.log(`\n# O con un comando:\n${bloque.command}`);
}
