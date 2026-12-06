import { describe, expect, it, vi } from "vitest";
import { MAX_TURNOS_REENVIADOS, motorPorGenerador, transcripcion } from "../agent-motor";

describe("motor del analista sobre un generador de un solo tiro", () => {
  it("un tiro: junta los mensajes de sistema y los de usuario", async () => {
    const generar = vi.fn(async () => "ok");
    const r = await motorPorGenerador(generar).generate([
      { role: "system", content: "S1" },
      { role: "user", content: "U1" },
      { role: "user", content: "U2" },
    ]);
    expect(r).toBe("ok");
    expect(generar).toHaveBeenCalledWith("U1\n\nU2", "S1");
  });

  it("sin mensaje de sistema no manda uno vacío", async () => {
    const generar = vi.fn(async () => "ok");
    await motorPorGenerador(generar).generate([{ role: "user", content: "U" }]);
    expect(generar).toHaveBeenCalledWith("U", undefined);
  });

  it("la conversación mantiene el system y reenvía lo ya hablado en cada turno", async () => {
    const generar = vi.fn(async (prompt: string, _system?: string) => (prompt.includes("segundo") ? "R2" : "R1"));
    const c = await motorPorGenerador(generar).conversation("SYS");
    expect(await c.send("primero")).toBe("R1");
    expect(generar).toHaveBeenLastCalledWith("primero", "SYS");
    expect(await c.send("segundo")).toBe("R2");
    const [prompt, system] = generar.mock.calls[1];
    expect(system).toBe("SYS");
    expect(prompt).toContain("primero");
    expect(prompt).toContain("R1");
    expect(prompt.indexOf("R1")).toBeLessThan(prompt.indexOf("segundo"));
  });

  it("entrega el texto al streaming de una vez y no acepta turnos tras cerrarse", async () => {
    const c = await motorPorGenerador(async () => "hola").conversation("S");
    const trozos: string[] = [];
    await c.send("x", (t) => trozos.push(t));
    expect(trozos).toEqual(["hola"]);
    await c.close();
    await expect(c.send("y")).rejects.toThrow(/cerró/);
  });

  it("un fallo del generador no deja un turno a medias en la conversación", async () => {
    let falla = true;
    const generar = vi.fn(async (p: string) => {
      if (falla) throw new Error("sin sesión");
      return p;
    });
    const c = await motorPorGenerador(generar).conversation("S");
    await expect(c.send("uno")).rejects.toThrow("sin sesión");
    falla = false;
    expect(await c.send("dos")).toBe("dos");
  });

  it("una conversación larga conserva el pedido inicial y los últimos turnos", () => {
    const turnos = Array.from({ length: 30 }, (_, i) => ({ user: `u${i}.`, assistant: `a${i}.` }));
    const t = transcripcion(turnos, "último");
    expect(t).toContain("u0.");
    expect(t).toContain("u29.");
    expect(t).not.toContain("u5.");
    expect(t.match(/\[Tu respuesta\]/g)).toHaveLength(MAX_TURNOS_REENVIADOS);
    expect(transcripcion([], "solo")).toBe("solo");
  });
});
