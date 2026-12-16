import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CollaborationEngine } from "../engine";
import { Journal } from "../journal";
import { Vault, parseVaultKey } from "../vault";
import { BranchStore } from "../branches";
import { SharedDocument } from "../../../../src/lib/collaboration/document";
import type { CollaborationEvent, SharedProject } from "../../../../src/lib/collaboration/types";

const MARCA = "ZafiroConfidencial";
const initial: SharedProject = {
  name: `${MARCA}-nombre`,
  content: {
    nombre_proyecto: `${MARCA}-nombre`,
    version: "1",
    fecha_analisis: "",
    responsables: [],
    notas: `${MARCA}-notas`,
    transcript: "",
    read_models: [],
    agregados: [],
    big_picture: {
      descripcion: "",
      hotspots: [],
      nodos: [{ id: "n1", nombre: `${MARCA}-nodo`, tipo_elemento: "Comando", estado_comparativo: "nuevo", x: 1, y: 1 }],
      aristas: [],
    },
    politicas_inter_agregados: [],
  },
  customViews: [],
  references: [],
  agent: { versions: [], lineages: [], artifacts: [] },
  analysis: {},
};

/** Todo archivo bajo `dir`, como un solo buffer: en claro, en base64 y en cualquiera de sus 3 fases. */
function rastros(dir: string): string[] {
  const hallados: string[] = [];
  const fases = [0, 1, 2].map(n => Buffer.from(" ".repeat(n) + MARCA).toString("base64").slice(n ? 4 : 0, -4));
  for (const rel of readdirSync(dir, { recursive: true }) as string[]) {
    const file = join(dir, rel);
    if (!statSync(file).isFile()) continue;
    const texto = readFileSync(file).toString("latin1");
    if ([MARCA, ...fases].some(m => texto.includes(m))) hallados.push(rel);
  }
  return hallados;
}

async function escenario<T>(
  fn: (s: { root: string; host: CollaborationEngine; guest: CollaborationEngine; carpeta: string; reabrir: () => Promise<CollaborationEngine>; eventos: CollaborationEvent[] }) => Promise<T>,
) {
  const root = mkdtempSync(join(tmpdir(), "pf-vault-"));
  const eventos: CollaborationEvent[] = [];
  const abiertos: CollaborationEngine[] = [];
  const motor = (quien: string) => {
    const e = new CollaborationEngine(join(root, quien), ev => quien === "guest" && eventos.push(ev), { publicNetwork: false });
    abiertos.push(e);
    return e;
  };
  const host = motor("host"), guest = motor("guest");
  try {
    const created = await host.command({ type: "create", fileId: "host", initial, options: {} });
    const inv = await host.command({ type: "invite", fileId: "host", role: "editor" });
    const joined = await guest.command({ type: "join", fileId: "guest", invitation: inv.invitation! });
    expect(joined.status?.error ?? joined.error).toBeUndefined();
    await fn({
      root, host, guest, eventos,
      carpeta: join(root, "guest", created.status!.projectId),
      reabrir: async () => { const g = motor("guest"); await g.start(); return g; },
    });
  } finally {
    await Promise.all(abiertos.map(e => e.close().catch(() => {})));
    rmSync(root, { recursive: true, force: true });
  }
}

describe("Vault", () => {
  it("cifra y descifra, y cada sellado sale distinto", () => {
    const v = new Vault(randomBytes(32), "p1");
    const a = v.seal(Buffer.from("hola")), b = v.seal(Buffer.from("hola"));
    expect(a.equals(b)).toBe(false);
    expect(Buffer.from(v.open(a)).toString()).toBe("hola");
  });
  it("otra llave, otro proyecto o un byte alterado no abren", () => {
    const key = randomBytes(32), v = new Vault(key, "p1"), s = v.seal(Buffer.from("hola"));
    expect(() => new Vault(randomBytes(32), "p1").open(s)).toThrow();
    expect(() => new Vault(key, "p2").open(s)).toThrow();
    const roto = Buffer.from(s); roto[roto.length - 1] ^= 1;
    expect(() => v.open(roto)).toThrow();
  });
  it("borrada la llave ya no abre ni cifra", () => {
    const v = new Vault(randomBytes(32), "p1"), s = v.seal(Buffer.from("hola"));
    v.wipe();
    expect(() => v.open(s)).toThrow();
    expect(() => v.seal(Buffer.from("x"))).toThrow();
  });
  it("una llave que llega mal formada por la red se trata como ausente", () => {
    expect(parseVaultKey(randomBytes(32).toString("base64"))?.length).toBe(32);
    for (const malo of [undefined, null, 3, "", "corta", randomBytes(16).toString("base64"), "x".repeat(5000)])
      expect(parseVaultKey(malo)).toBeUndefined();
  });
});

describe("la copia del invitado en disco es ilegible sin el anfitrión (#756, US4)", () => {
  it("SC-003: ni un texto del proyecto queda en claro, y la llave tampoco", () =>
    escenario(async ({ root, host, guest, carpeta, eventos }) => {
      expect(rastros(join(root, "host")).length).toBeGreaterThan(0); // el detector detecta
      const abierto = await guest.command({ type: "open", fileId: "guest", initial });
      expect(abierto.snapshot?.content.notas).toBe(`${MARCA}-notas`);
      const r = await guest.command({
        type: "patch", fileId: "guest", before: abierto.snapshot!,
        after: { ...abierto.snapshot!, name: `${MARCA}-editado` },
      });
      expect(r.error).toBeUndefined();
      expect(rastros(join(root, "guest"))).toEqual([]);
      expect(readdirSync(carpeta).length).toBeGreaterThan(0);
      const llave = (JSON.parse(readFileSync(join(root, "host", "device.json"), "utf8")) as { rooms: { vaultKey: string }[] }).rooms[0].vaultKey;
      expect(parseVaultKey(llave)).toBeDefined();
      expect(readFileSync(join(root, "guest", "device.json"), "utf8")).not.toContain(llave);
      expect(JSON.stringify(eventos)).not.toContain(llave);
      void host;
    }), 60_000);

  it("reiniciado sin anfitrión no muestra nada ni deja editar; al volver recupera contenido y cambios sin entregar", () =>
    escenario(async ({ root, host, guest, reabrir }) => {
      const antes = await guest.command({ type: "open", fileId: "guest", initial });
      await host.close();
      // Edición que el anfitrión no llegó a ver.
      await guest.command({
        type: "patch", fileId: "guest", before: antes.snapshot!,
        after: { ...antes.snapshot!, content: { ...antes.snapshot!.content, notas: `${MARCA}-sin-entregar` } },
      });
      await guest.close();
      expect(rastros(join(root, "guest"))).toEqual([]);

      const g2 = await reabrir();
      const sellado = await g2.command({ type: "open", fileId: "guest", initial });
      expect(sellado.snapshot).toBeUndefined();
      expect(sellado.workspace).toBeUndefined();
      expect(sellado.status?.initialized).toBe(false);
      expect(sellado.status?.lease?.state).toBe("locked");
      for (const type of ["undo", "redo", "recover"] as const)
        expect((await g2.command({ type, fileId: "guest" })).error).toBeTruthy();
      expect((await g2.command({ type: "patch", fileId: "guest", before: initial, after: { ...initial, name: "x" } })).error).toBeTruthy();

      const h2 = new CollaborationEngine(join(root, "host"), undefined, { publicNetwork: false });
      try {
        await h2.start();
        await expect.poll(async () => (await g2.command({ type: "retry", fileId: "guest" })).status?.connected, { timeout: 20_000, interval: 300 }).toBe(true);
        const abierto = await g2.command({ type: "open", fileId: "guest", initial });
        expect(abierto.snapshot?.content.notas).toBe(`${MARCA}-sin-entregar`);
        await g2.command({ type: "retry", fileId: "guest" });
        expect((await h2.command({ type: "open", fileId: "host", initial })).snapshot?.content.notas).toBe(`${MARCA}-sin-entregar`);
      } finally {
        await h2.close();
      }
    }), 90_000);

  it("una copia en claro de una versión anterior se cifra al volver el anfitrión y conserva lo suyo", () =>
    escenario(async ({ root, guest, carpeta, reabrir }) => {
      await guest.close();
      // Como la dejaba la versión anterior: historial y ramas en claro, sin archivos sellados.
      const llave = parseVaultKey((JSON.parse(readFileSync(join(root, "host", "device.json"), "utf8")) as { rooms: { vaultKey: string; projectId: string }[] }).rooms[0].vaultKey)!;
      const v = new Vault(llave, carpeta.split(/[\\/]/).pop()!);
      const sellados = readdirSync(carpeta).filter(f => f.endsWith(".sealed"));
      const diario = new Journal(join(carpeta, sellados.find(f => f.startsWith("updates"))!), v);
      const viejo = new Journal(join(carpeta, "updates.bin"));
      for (const u of diario.updates) viejo.append(u);
      diario.close(); viejo.close();
      const ramas = sellados.find(f => f.startsWith("branches"))!;
      writeFileSync(join(carpeta, "branches.json"), v.open(readFileSync(join(carpeta, ramas))));
      for (const f of sellados) rmSync(join(carpeta, f));
      expect(rastros(carpeta).length).toBeGreaterThan(0);

      const g2 = await reabrir();
      await expect.poll(async () => (await g2.command({ type: "retry", fileId: "guest" })).status?.connected, { timeout: 20_000, interval: 300 }).toBe(true);
      expect((await g2.command({ type: "open", fileId: "guest", initial })).snapshot?.content.notas).toBe(`${MARCA}-notas`);
      expect(existsSync(join(carpeta, "updates.bin"))).toBe(false);
      expect(existsSync(join(carpeta, "branches.json"))).toBe(false);
      expect(rastros(join(root, "guest"))).toEqual([]);
    }), 60_000);

  it("un anfitrión anterior no entrega llave: el invitado trabaja igual y no deja nada legible", async () => {
    const root = mkdtempSync(join(tmpdir(), "pf-vault-old-"));
    const host = new CollaborationEngine(join(root, "host"), undefined, { publicNetwork: false });
    let guest = new CollaborationEngine(join(root, "guest"), undefined, { publicNetwork: false });
    try {
      await host.command({ type: "create", fileId: "host", initial, options: {} });
      const sala = (host as unknown as { rooms: Map<string, { stored: { vaultKey?: string } }> }).rooms.get("host")!;
      const llave = sala.stored.vaultKey;
      sala.stored.vaultKey = undefined;
      const inv = await host.command({ type: "invite", fileId: "host", role: "editor" });
      const joined = await guest.command({ type: "join", fileId: "guest", invitation: inv.invitation! });
      expect(joined.status?.connected).toBe(true);
      expect(rastros(join(root, "guest"))).toEqual([]);
      await guest.close();
      // El anfitrión se actualiza y ahora sí la entrega: lo sellado con la llave efímera no estorba.
      sala.stored.vaultKey = llave;
      guest = new CollaborationEngine(join(root, "guest"), undefined, { publicNetwork: false });
      await guest.start();
      const r = await guest.command({ type: "retry", fileId: "guest" });
      expect(r.status?.error).toBeUndefined();
      expect(r.status?.connected).toBe(true);
      expect((await guest.command({ type: "open", fileId: "guest", initial })).snapshot?.name).toBe(initial.name);
    } finally {
      await Promise.all([host.close(), guest.close()]);
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("BranchStore sellado", () => {
  it("restaura con la llave y falla sin ella", () => {
    const root = mkdtempSync(join(tmpdir(), "pf-vault-branch-")), file = join(root, "b.sealed");
    const v = new Vault(randomBytes(32), "p"), doc = new SharedDocument();
    doc.patch({}, initial);
    const s = new BranchStore(file, doc, undefined, v);
    s.activate({ id: "h", name: "Ana", owner: true, role: "editor" });
    s.close();
    expect(rastros(root)).toEqual([]);
    const otro = new SharedDocument(), r = new BranchStore(file, otro, undefined, v);
    expect(r.defaultSnapshot().content.notas).toBe(`${MARCA}-notas`);
    r.close();
    expect(() => new BranchStore(file, new SharedDocument(), undefined, new Vault(randomBytes(32), "p"))).toThrow();
    renameSync(file, `${file}.x`);
    doc.destroy(); otro.destroy();
    rmSync(root, { recursive: true, force: true });
  });
});
