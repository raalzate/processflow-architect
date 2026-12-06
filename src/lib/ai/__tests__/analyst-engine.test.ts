import { describe, expect, it, vi } from "vitest";
import { motorDelAnalista } from "../agent-engine";
import { motorAnalista } from "../analyst-engine";
import { analystTurnTask } from "../tasks";
import { chooseProvider } from "../router";

const ajustes = (mode: string) => ({ mode, provider: "gemini", model: "x", cli: "codex" }) as any;

describe("motor del analista del chat de la app (feature 030)", () => {
  it("sólo el modo CLI con el arnés disponible saca al analista del motor local", () => {
    expect(motorDelAnalista("cli", { cli: true })).toBe("cli");
    expect(motorDelAnalista("cli", { cli: false })).toBe("local");
    for (const mode of ["local", "hybrid", "remote"] as const) expect(motorDelAnalista(mode, { cli: true })).toBe("local");
  });

  it("sin arnés no hay motor que pasar: el agente usa el local", () => {
    expect(motorAnalista(ajustes("local"), { cliDisponible: () => true })).toBeUndefined();
    expect(motorAnalista(ajustes("cli"), { cliDisponible: () => false })).toBeUndefined();
  });

  it("con arnés, cada turno y cada artefacto salen por el generador", async () => {
    const generar = vi.fn(async (prompt: string, _system?: string) => `R(${prompt.length})`);
    const motor = motorAnalista(ajustes("cli"), { cliDisponible: () => true, generar })!;
    const c = await motor.conversation("SYS");
    await c.send("¿qué hace Crear pedido?");
    expect(generar).toHaveBeenCalledWith("¿qué hace Crear pedido?", "SYS");
    await motor.generate([
      { role: "system", content: "Generás documentos" },
      { role: "user", content: "Documento: ADR" },
    ]);
    expect(generar).toHaveBeenLastCalledWith("Documento: ADR", "Generás documentos");
  });

  it("la tarea del turno pasa el prompt tal cual y en modo CLI la rutea el CLI", () => {
    expect(analystTurnTask.buildPrompt!({ prompt: "P", system: "S" })).toEqual({ prompt: "P", system: "S" });
    expect(analystTurnTask.parse!("  hola \n", { prompt: "P" })).toBe("hola");
    expect(chooseProvider(analystTurnTask, 10, { mode: "local" }).provider).not.toBe("cli");
  });
});
