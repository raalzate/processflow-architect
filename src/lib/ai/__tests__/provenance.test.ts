import { describe, it, expect } from "vitest";
import { describeEngine, describeAgentEngine } from "../provenance";
import type { AiRemoteSettings } from "../remote-settings";

const base: AiRemoteSettings = { mode: "local", provider: "gemini", models: {} };

// Feature 021: el CLI del usuario razona; el badge lo nombra y no miente "local".
describe("describeEngine — modo cli", () => {
  const cli: AiRemoteSettings = { ...base, mode: "cli" };

  it("con el CLI instalado dice «Claude Code» y que actúa la app", () => {
    const d = describeEngine(cli, {}, { estadoLocal: "disponible", cliDisponible: true });
    expect(d).toMatchObject({ available: true, isLocal: false, label: "Claude Code" });
    expect(d.detail).toMatch(/sin llave/);
    expect(d.detail).toMatch(/app/);
  });

  it("nombra el arnés elegido en Ajustes (Codex, Antigravity), no siempre Claude Code", () => {
    const agy = describeEngine({ ...cli, cli: "agy" }, {}, { estadoLocal: "disponible", cliDisponible: true });
    expect(agy.label).toBe("Antigravity");
    expect(agy.detail).toMatch(/Antigravity/);
    const codex = describeEngine({ ...cli, cli: "codex" }, {}, { estadoLocal: "disponible", cliDisponible: false });
    expect(codex.detail).toMatch(/Codex no está instalado/);
  });

  it("sin CLI cae a local como respaldo, y sin local tampoco hay IA", () => {
    expect(describeEngine(cli, {}, { estadoLocal: "disponible", cliDisponible: false })).toMatchObject({
      isLocal: true,
      label: "IA local (respaldo)",
    });
    expect(describeEngine(cli, {}, { estadoLocal: "sin-webgpu", cliDisponible: false }).available).toBe(false);
  });
});

describe("describeEngine", () => {
  it("modo local → siempre IA local (aunque haya llave)", () => {
    const d = describeEngine({ ...base, mode: "local" }, { gemini: true });
    expect(d.isLocal).toBe(true);
    expect(d.label).toBe("IA local");
  });

  it("modo remoto CON llave → nube con el nombre del proveedor", () => {
    const d = describeEngine({ ...base, mode: "remote", provider: "anthropic" }, { anthropic: true });
    expect(d.isLocal).toBe(false);
    expect(d.label).toBe("IA en la nube");
    expect(d.detail).toContain("Anthropic");
  });

  it("modo remoto SIN llave → cae a local y lo dice (no miente 'nube')", () => {
    const d = describeEngine({ ...base, mode: "remote", provider: "openai" }, { openai: false });
    expect(d.isLocal).toBe(true);
    expect(d.label).toContain("respaldo");
    expect(d.detail).toContain("OpenAI");
  });

  it("modo híbrido CON llave → híbrida (parte local)", () => {
    const d = describeEngine({ ...base, mode: "hybrid", provider: "gemini" }, { gemini: true });
    expect(d.isLocal).toBe(true);
    expect(d.label).toBe("IA híbrida");
  });

  it("sin estado de llaves → confía en la configuración (nube)", () => {
    const d = describeEngine({ ...base, mode: "remote", provider: "gemini" });
    expect(d.isLocal).toBe(false);
    expect(d.label).toBe("IA en la nube");
  });
});

// -----------------------------------------------------------------------------
// El equipo sin motor local (#202): el badge no puede decir «IA local»
// -----------------------------------------------------------------------------

describe("cuando el equipo no puede con la IA local", () => {
  const sinLocal = { estadoLocal: "sin-webgpu" as const };

  it("en modo local no hay IA: lo dice, y dice por qué", () => {
    const e = describeEngine({ mode: "local", provider: "gemini" } as never, undefined, sinLocal);
    expect(e.available).toBe(false);
    expect(e.isLocal).toBe(false);
    expect(e.label).toMatch(/sin ia/i);
    expect(e.detail).toMatch(/WebGPU/);
  });

  it("en híbrido con llave, TODO va a la nube (y el detalle no promete local)", () => {
    const e = describeEngine(
      { mode: "hybrid", provider: "gemini" } as never,
      { gemini: true } as never,
      sinLocal
    );
    expect(e.available).toBe(true);
    expect(e.isLocal).toBe(false);
    expect(e.detail).not.toMatch(/[Ll]igero en local/);
  });

  it("en remoto con llave, nada cambia: la nube no necesita GPU", () => {
    const e = describeEngine(
      { mode: "remote", provider: "gemini" } as never,
      { gemini: true } as never,
      sinLocal
    );
    expect(e.available).toBe(true);
    expect(e.isLocal).toBe(false);
    expect(e.label).toMatch(/nube/i);
  });

  it("sin llave y sin motor local no queda nada: no se ofrece un respaldo que no existe", () => {
    const e = describeEngine(
      { mode: "remote", provider: "gemini" } as never,
      { gemini: false } as never,
      sinLocal
    );
    expect(e.available).toBe(false);
    expect(e.label).toMatch(/sin ia/i);
  });

  it("con motor local disponible, todo se comporta como antes", () => {
    const e = describeEngine({ mode: "local", provider: "gemini" } as never, undefined, {
      estadoLocal: "disponible",
    });
    expect(e.available).toBe(true);
    expect(e.isLocal).toBe(true);
    expect(e.label).toBe("IA local");
  });

  it("sin decir nada del estado local, se asume que sirve (compatibilidad)", () => {
    expect(describeEngine({ mode: "local", provider: "gemini" } as never).available).toBe(true);
  });
});

describe("describeAgentEngine — el chat del agente corre SIEMPRE en local (#358)", () => {
  it("con llave y modo remoto sigue diciendo local: el agente no pasa por el router", () => {
    const d = describeAgentEngine(
      { mode: "remote", provider: "gemini", model: "x" } as any,
      { gemini: true },
      { estadoLocal: "disponible" }
    );
    expect(d.isLocal).toBe(true);
    expect(d.label).toBe("IA local");
    expect(d.detail).toMatch(/agente/i);
  });

  // Feature 030 (#791): con el modo «Arnés», el analista razona en el CLI del usuario.
  it("en modo CLI con el arnés disponible lo nombra, sea cual sea", () => {
    for (const [cli, label] of [["claude", "Claude Code"], ["codex", "Codex"], ["agy", "Antigravity"]] as const) {
      const d = describeAgentEngine({ mode: "cli", provider: "gemini", model: "x", cli } as any, {}, {
        estadoLocal: "disponible",
        cliDisponible: true,
      });
      expect(d).toMatchObject({ available: true, isLocal: false, label });
      expect(d.detail).toContain(label);
    }
  });

  it("en modo CLI sin el arnés instalado sigue en local", () => {
    const d = describeAgentEngine({ mode: "cli", provider: "gemini", model: "x", cli: "codex" } as any, {}, {
      estadoLocal: "disponible",
      cliDisponible: false,
    });
    expect(d).toMatchObject({ isLocal: true, label: "IA local" });
  });

  it("sin WebGPU no hay agente: lo dice en vez de prometerlo", () => {
    const d = describeAgentEngine(
      { mode: "local", provider: "gemini", model: "x" } as any,
      {},
      { estadoLocal: "sin-webgpu" }
    );
    expect(d.available).toBe(false);
  });
});
