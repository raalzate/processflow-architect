import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CollaborationEngine } from "../engine";
import type { SharedProject } from "../../../../src/lib/collaboration/types";

const initial: SharedProject = {
  name: "Clínica Local",
  content: {
    nombre_proyecto: "Clínica Local",
    version: "1",
    fecha_analisis: "",
    responsables: [],
    notas: "",
    transcript: "",
    read_models: [],
    agregados: [],
    big_picture: { descripcion: "", hotspots: [], nodos: [], aristas: [] },
    politicas_inter_agregados: [],
  },
  customViews: [],
  references: [],
  agent: { versions: [], lineages: [], artifacts: [] },
  analysis: {},
};

/**
 * #801: desde que la copia del invitado es un préstamo (#756), una revocación
 * purga esa copia. El estado que se le informaba al invitado quedaba en
 * «connecting» —la rama de revocación salía sin tocarlo— y el smoke nativo
 * seguía esperando el contrato anterior. Motores reales, QUIC en loopback.
 */
describe("revocación de un invitado (#801)", () => {
  it("el invitado revocado queda fuera de línea con el motivo, su copia se purga y la sala deja de existir", async () => {
    const root = mkdtempSync(join(tmpdir(), "pf-revoke-"));
    const eventos: { purges?: { fileId: string; reason: string }[] }[] = [];
    const host = new CollaborationEngine(join(root, "host"), undefined, { publicNetwork: false });
    const guest = new CollaborationEngine(join(root, "guest"), (e) => eventos.push(e as never), { publicNetwork: false });
    try {
      const created = await host.command({ type: "create", fileId: "host", initial, options: {} });
      const copia = join(root, "guest", created.status!.projectId);
      const inv = await host.command({ type: "invite", fileId: "host", role: "viewer" });
      const joined = await guest.command({ type: "join", fileId: "guest", invitation: inv.invitation! });
      expect(joined.status?.state).toBe("online");
      expect(existsSync(copia)).toBe(true);

      const abierto = await host.command({ type: "open", fileId: "host", initial });
      const miembro = abierto.status!.members!.find((m) => m.role === "viewer")!;
      expect((await host.command({ type: "revoke", fileId: "host", memberId: miembro.id })).error).toBeUndefined();

      const revocado = await guest.command({ type: "retry", fileId: "guest" });
      expect(revocado.status?.state).toBe("offline");
      expect(revocado.status?.connected).toBe(false);
      expect(revocado.status?.error).toMatch(/revocado/i);

      // La purga corre después de la sincronización que la disparó.
      await expect.poll(() => eventos.flatMap((e) => e.purges ?? []), { timeout: 5000 }).toEqual([{ fileId: "guest", reason: "revoked" }]);
      expect(existsSync(copia)).toBe(false);

      // Ya no hay sala que reconectar: reintentar no la revive.
      const otraVez = await guest.command({ type: "retry", fileId: "guest" });
      expect(otraVez.error).toMatch(/no está vinculado/);
    } finally {
      await Promise.all([host.close(), guest.close()]);
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);

  /**
   * #810: el anfitrión cierra la conexión al revocar. Si el invitado sincroniza
   * antes de que su lado registre ese cierre, reutiliza una conexión muerta y el
   * fallo de transporte tapaba la revocación («ConnectionLost(…)», sin purga).
   * En CI dependía del tiempo; acá se fuerza: el invitado CREE viva su conexión.
   */
  it("si el invitado reutiliza la conexión que el anfitrión acaba de cerrar, reconecta y se entera de la revocación (#810)", async () => {
    const root = mkdtempSync(join(tmpdir(), "pf-revoke-stale-"));
    const eventos: { purges?: { fileId: string; reason: string }[] }[] = [];
    const host = new CollaborationEngine(join(root, "host"), undefined, { publicNetwork: false });
    const guest = new CollaborationEngine(join(root, "guest"), (e) => eventos.push(e as never), { publicNetwork: false });
    try {
      await host.command({ type: "create", fileId: "host", initial, options: {} });
      const inv = await host.command({ type: "invite", fileId: "host", role: "viewer" });
      const joined = await guest.command({ type: "join", fileId: "guest", invitation: inv.invitation! });
      expect(joined.status?.state).toBe("online");

      // El invitado sigue creyendo que su conexión está abierta, pase lo que pase del otro lado.
      const sala = (guest as unknown as { rooms: Map<string, { connection?: { closeReason: () => unknown } }> }).rooms.get("guest")!;
      const conexion = sala.connection!;
      conexion.closeReason = () => null;

      const abierto = await host.command({ type: "open", fileId: "host", initial });
      const miembro = abierto.status!.members!.find((m) => m.role === "viewer")!;
      expect((await host.command({ type: "revoke", fileId: "host", memberId: miembro.id })).error).toBeUndefined();

      const revocado = await guest.command({ type: "retry", fileId: "guest" });
      expect(revocado.status?.state).toBe("offline");
      // El motivo, no el volcado del error de transporte (que también trae la palabra «revocada»).
      expect(revocado.status?.error).toMatch(/revocado/i);
      expect(revocado.status?.error).not.toMatch(/ApplicationClose|ConnectionLost/);
      await expect.poll(() => eventos.flatMap((e) => e.purges ?? []), { timeout: 5000 }).toEqual([{ fileId: "guest", reason: "revoked" }]);
    } finally {
      await Promise.all([host.close(), guest.close()]);
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
