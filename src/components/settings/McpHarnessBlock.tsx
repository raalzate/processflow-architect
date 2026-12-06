"use client";

/**
 * @fileOverview Bloque de conexión MCP con selector de arnés (feature 030, #791).
 *
 * El mismo servidor se declara distinto en cada cliente: JSON en Claude Code,
 * TOML en Codex, `serverUrl` en Antigravity, `mcp` en opencode. Acá sólo se
 * elige y se muestra; el formato lo decide `src/lib/harnesses.ts`.
 */

import { useEffect, useState } from "react";
import { CodeBlock } from "@/components/ui/code-block";
import { cn } from "@/lib/utils";
import { HARNESS_IDS, HARNESSES, esHarnessId, mcpConfigBlock, type HarnessId, type McpServerSpec } from "@/lib/harnesses";

/** El arnés elegido se recuerda: quien usa Codex no vuelve a ver el bloque de otro. */
const CLAVE = "mcp_harness";

export function useHarnessElegido(): [HarnessId, (h: HarnessId) => void] {
  const [harness, setHarness] = useState<HarnessId>("claude");
  useEffect(() => {
    try {
      const guardado = localStorage.getItem(CLAVE);
      if (esHarnessId(guardado)) setHarness(guardado);
    } catch {
      /* sin storage: queda el default */
    }
  }, []);
  const elegir = (h: HarnessId) => {
    setHarness(h);
    try {
      localStorage.setItem(CLAVE, h);
    } catch {
      /* ignore */
    }
  };
  return [harness, elegir];
}

export function HarnessPicker({ value, onChange }: { value: HarnessId; onChange: (h: HarnessId) => void }) {
  return (
    <div role="radiogroup" aria-label="Arnés del cliente MCP" className="flex flex-wrap gap-1.5">
      {HARNESS_IDS.map((h) => (
        <button
          key={h}
          type="button"
          role="radio"
          aria-checked={value === h}
          onClick={() => onChange(h)}
          className={cn(
            "rounded-md border px-2.5 py-1 text-xs transition-colors",
            value === h ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"
          )}
        >
          {HARNESSES[h].label}
        </button>
      ))}
    </div>
  );
}

export function McpHarnessBlock({
  harness,
  name,
  spec,
  size = "sm",
}: {
  harness: HarnessId;
  name: string;
  spec: McpServerSpec;
  size?: "sm" | "md";
}) {
  const bloque = mcpConfigBlock(harness, name, spec);
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">
        {HARNESSES[harness].label} · va en <code className="bg-muted rounded-md px-1">{bloque.file}</code>
      </p>
      <CodeBlock code={bloque.text} size={size} />
      {bloque.command && (
        <>
          <p className="text-xs text-muted-foreground">O con un comando, desde una terminal:</p>
          <CodeBlock code={bloque.command} size={size} />
        </>
      )}
    </div>
  );
}
