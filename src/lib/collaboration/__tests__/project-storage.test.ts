import { describe, expect, it } from "vitest";
import { ProjectStorage, draftKey } from "../project-storage";
import type { KeyValueStore } from "../borrowed-storage";

const id = "Proyecto compartido-1731234567890";
const MARCA = "ZafiroConfidencial";

function memory(entries: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(entries));
  return {
    data,
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: k => void data.delete(k),
  };
}
const enDisco = (s: { data: Map<string, string> }) => JSON.stringify([...s.data]);
const ajeno = { id, name: `${MARCA}.json`, orgId: "org-1", content: { notas: MARCA }, driversResult: { x: MARCA } };
const propio = { id: "mio-1", name: "Propio", content: { notas: "mías" } };

describe("almacenamiento de proyectos prestados (#756, US4)", () => {
  it("lo de un proyecto propio se guarda tal cual", () => {
    const disco = memory(), s = new ProjectStorage(() => disco);
    s.setItem("views_mio-1", "v");
    s.setItem("saved_json_files", JSON.stringify([propio]));
    expect(disco.data.get("views_mio-1")).toBe("v");
    expect(JSON.parse(disco.data.get("saved_json_files")!)).toEqual([propio]);
  });
  it("lo prestado se lee en la sesión pero no llega al disco, tampoco con alcance de rama", () => {
    const disco = memory(), s = new ProjectStorage(() => disco);
    s.begin(id);
    for (const k of [`views_${id}`, `refdocs_${id}::main`, `agent_state_${id}`, draftKey("a1", id)]) {
      s.setItem(k, MARCA);
      expect(s.getItem(k)).toBe(MARCA);
    }
    s.setItem("saved_json_files", JSON.stringify([propio, ajeno]));
    expect(JSON.parse(s.getItem("saved_json_files")!)).toEqual([propio, ajeno]);
    expect(enDisco(disco)).not.toContain(MARCA);
    s.removeItem(`views_${id}`);
    expect(s.getItem(`views_${id}`)).toBeNull();
  });
  it("otra sesión ve la entrada del catálogo sin contenido, y con la forma que espera el lienzo", () => {
    const disco = memory(), s = new ProjectStorage(() => disco);
    s.begin(id);
    s.setItem("saved_json_files", JSON.stringify([ajeno]));
    const [entrada] = JSON.parse(new ProjectStorage(() => disco).getItem("saved_json_files")!);
    expect(entrada).toMatchObject({ id, orgId: "org-1", name: "Proyecto compartido" });
    expect(entrada.content.big_picture.nodos).toEqual([]);
    expect(entrada.driversResult).toBeUndefined();
  });
  it("al saber que un proyecto ya guardado es prestado, retira lo que quedó en claro y conserva la sesión", () => {
    const disco = memory({
      saved_json_files: JSON.stringify([propio, ajeno]),
      [`views_${id}`]: MARCA,
      [`agent_state_${id}`]: JSON.stringify({ artifacts: [{ id: "a1", titulo: MARCA }] }),
      artifact_draft_a1: MARCA,
      artifact_draft_b2: "borrador propio",
      "views_mio-1": "v",
    });
    const s = new ProjectStorage(() => disco);
    s.reconcile([id]);
    expect(enDisco(disco)).not.toContain(MARCA);
    expect(s.getItem(`views_${id}`)).toBe(MARCA);
    expect(s.getItem(draftKey("a1", id))).toBe(MARCA);
    expect(disco.data.get("artifact_draft_b2")).toBe("borrador propio");
    expect(disco.data.get("views_mio-1")).toBe("v");
    expect(JSON.parse(disco.data.get("saved_json_files")!)[0]).toEqual(propio);
  });
  it("si la unión falla, el proyecto es propio y lo escrito no se pierde", () => {
    const disco = memory(), s = new ProjectStorage(() => disco);
    s.begin(id);
    s.setItem(`views_${id}`, "v");
    s.setItem("saved_json_files", JSON.stringify([ajeno]));
    s.reconcile([]); // una unión en curso todavía no figura en el motor: sigue prestada
    expect(disco.data.get(`views_${id}`)).toBeUndefined();
    s.end(id, false);
    expect(disco.data.get(`views_${id}`)).toBe("v");
    expect(JSON.parse(disco.data.get("saved_json_files")!)).toEqual([ajeno]);
  });
  it("una marca que el motor no reconoce se levanta", () => {
    const disco = memory(), s = new ProjectStorage(() => disco);
    s.begin(id); s.end(id, true);
    const otra = new ProjectStorage(() => disco);
    expect(otra.isBorrowed(id)).toBe(true);
    otra.reconcile([]);
    expect(otra.isBorrowed(id)).toBe(false);
  });
  it("devuelta la copia, una escritura rezagada no la resucita en disco", () => {
    const disco = memory(), s = new ProjectStorage(() => disco);
    s.begin(id); s.end(id, true);
    s.setItem(`views_${id}`, MARCA);
    s.retire(id);
    expect(s.getItem(`views_${id}`)).toBeNull();
    s.setItem(`views_${id}`, MARCA);
    s.reconcile([]);
    expect(enDisco(disco)).not.toContain(MARCA);
    expect(enDisco(disco)).not.toContain(id);
  });
  it("un catálogo o una marca ilegibles no rompen la carga", () => {
    const disco = memory({ borrowed_projects: "{", saved_json_files: "[" }), s = new ProjectStorage(() => disco);
    expect(s.getItem("saved_json_files")).toBe("[");
    s.reconcile([id]);
    expect(s.isBorrowed(id)).toBe(true);
  });
  it("el borrador de un proyecto propio conserva su clave de siempre", () => {
    expect(draftKey("a1")).toBe("artifact_draft_a1");
  });
});
