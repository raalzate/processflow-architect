import { describe, it, expect } from "vitest";
import {
  planViewEdit,
  planAppAction,
  planCrearSubvista,
  describeAccion,
  esAccionDeProyecto,
  esEdicionDeVista,
  puedeSenalar,
  resolverSubvista,
} from "../app-actions";

const vistas = [
  { id: "design", name: "Modelo", builtin: true },
  { id: "v1", name: "Sandbox · estado real 25-ago" },
  { id: "v2", name: "Proceso de alta" },
];

describe("planAppAction · borrar una vista (#150)", () => {
  it("resuelve por nombre exacto y devuelve el id a borrar", () => {
    expect(planAppAction({ kind: "delete-view", name: "Proceso de alta" }, vistas)).toEqual({
      ok: true,
      id: "v2",
      name: "Proceso de alta",
    });
  });

  it("tolera la caja del nombre, pero NO la coincidencia parcial", () => {
    expect(planAppAction({ kind: "delete-view", name: "proceso de alta" }, vistas)).toMatchObject({ ok: true });
    expect(planAppAction({ kind: "delete-view", name: "Proceso" }, vistas)).toMatchObject({ ok: false });
  });

  it("una vista del sistema no se borra", () => {
    const r = planAppAction({ kind: "delete-view", name: "Modelo" }, vistas);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("Proceso de alta");
  });

  it("un nombre que no existe no borra nada y lista las opciones", () => {
    const r = planAppAction({ kind: "delete-view", name: "Fantasma" }, vistas);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("Sandbox · estado real 25-ago");
  });
});

describe("planAppAction · renombrar (#150)", () => {
  it("acepta un nombre nuevo libre", () => {
    expect(
      planAppAction({ kind: "rename-view", name: "Proceso de alta", newName: "Alta v2" }, vistas)
    ).toMatchObject({ ok: true, id: "v2" });
  });

  it("no crea el duplicado que estamos arreglando", () => {
    const r = planAppAction(
      { kind: "rename-view", name: "Proceso de alta", newName: "sandbox · ESTADO REAL 25-ago" },
      vistas
    );
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/Ya hay una vista/);
  });

  it("rechaza el nombre vacío y el que no cambia nada", () => {
    expect(
      planAppAction({ kind: "rename-view", name: "Proceso de alta", newName: "   " }, vistas)
    ).toMatchObject({ ok: false });
    expect(
      planAppAction({ kind: "rename-view", name: "Proceso de alta", newName: "Proceso de alta" }, vistas)
    ).toMatchObject({ ok: false });
  });
});

describe("describeAccion", () => {
  it("dice qué pasó y cuánto cupo queda", () => {
    expect(describeAccion({ kind: "delete-view", name: "X" }, "X", 2, 50)).toBe(
      'Vista "X" eliminada del proyecto activo. Vistas propias: 2 de 50.'
    );
    expect(describeAccion({ kind: "rename-view", name: "X", newName: " Y " }, "X", 3, 50)).toContain(
      'renombrada a "Y"'
    );
  });
});

describe("planViewEdit · la edición cae en la vista correcta (015, #341)", () => {
  const vistas = [
    { id: "design", name: "Modelo", builtin: true },
    { id: "v1", name: "Pagos", builtin: false },
    { id: "v2", name: "Envíos", builtin: false },
  ];

  it("sin `view`, la acción cae en la vista ABIERTA", () => {
    const r = planViewEdit({ kind: "add-element", name: "Ana", type: "Persona" }, vistas, vistas[1]);
    expect(r).toMatchObject({ ok: true, id: "v1", name: "Pagos", builtin: false });
  });

  it("la vista del sistema es un destino válido para editar el grafo", () => {
    const r = planViewEdit({ kind: "add-element", name: "Ana", type: "Persona" }, vistas, vistas[0]);
    expect(r).toMatchObject({ ok: true, id: "design", builtin: true });
  });

  it("con `view`, resuelve por nombre sin distinguir mayúsculas ni acentos", () => {
    expect(planViewEdit({ kind: "remove-element", name: "X", view: "envios" }, vistas, vistas[1])).toMatchObject({
      ok: true,
      id: "v2",
    });
  });

  it("una vista que no existe se dice con las que hay", () => {
    const r = planViewEdit({ kind: "remove-element", name: "X", view: "Compras" }, vistas, vistas[1]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('"Pagos"');
  });

  it("sin vista abierta y sin `view`, no se adivina un destino", () => {
    const r = planViewEdit({ kind: "add-element", name: "Ana", type: "Persona" }, vistas);
    expect(r.ok).toBe(false);
  });
});

describe("clasificar una acción: proyecto, vista o edición de grafo (#534)", () => {
  it("las acciones sobre proyectos NO son ediciones de vista", () => {
    const deProyecto = [
      { kind: "move-project", project: "X", org: null },
      { kind: "rename-project", project: "X", newName: "Y" },
      { kind: "delete-project", project: "X" },
      { kind: "export-project", name: "X", graph: {}, mode: "new", org: null },
    ];
    for (const r of deProyecto) {
      expect(esAccionDeProyecto(r as never)).toBe(true);
      expect(esEdicionDeVista(r as never)).toBe(false);
    }
  });

  it("las de vista siguen siendo de vista, y las de grafo de grafo", () => {
    expect(esAccionDeProyecto({ kind: "delete-view", name: "A" })).toBe(false);
    expect(esEdicionDeVista({ kind: "delete-view", name: "A" })).toBe(false);
    expect(esEdicionDeVista({ kind: "remove-element", name: "A" })).toBe(true);
    expect(esAccionDeProyecto({ kind: "remove-element", name: "A" })).toBe(false);
  });
});

describe("subprocesos por MCP (#638)", () => {
  it("resolverSubvista encuentra la vista por nombre y devuelve su id", () => {
    expect(resolverSubvista("proceso de alta", vistas, "v1")).toEqual({ ok: true, id: "v2", name: "Proceso de alta" });
  });

  it("un nombre vacío desenlaza", () => {
    expect(resolverSubvista("  ", vistas, "v1")).toEqual({ ok: true, id: null });
  });

  it("no enlaza un elemento a su propia vista ni a la del sistema", () => {
    expect(resolverSubvista("Proceso de alta", vistas, "v2")).toMatchObject({ ok: false });
    expect(resolverSubvista("Modelo", vistas, "v1")).toMatchObject({ ok: false });
  });

  it("si la vista no existe, lo dice con las que hay y cómo crearla", () => {
    const r = resolverSubvista("Detalle", vistas, "v1");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("Proceso de alta");
    expect(r.error).toContain("add_subview");
  });

  it("planCrearSubvista nombra la vista como el elemento si no se dice otra cosa", () => {
    expect(planCrearSubvista({ element: "Validar póliza" }, vistas, 50)).toEqual({ ok: true, name: "Validar póliza" });
    expect(planCrearSubvista({ element: "X", name: " Detalle de X " }, vistas, 50)).toEqual({ ok: true, name: "Detalle de X" });
  });

  it("no crea una segunda vista con un nombre que ya existe: dice que la enlace", () => {
    const r = planCrearSubvista({ element: "Proceso de alta" }, vistas, 50);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("subview");
  });

  it("respeta el cupo de vistas propias", () => {
    expect(planCrearSubvista({ element: "Nueva" }, vistas, 2)).toMatchObject({ ok: false });
  });

  it("create-subview no es una edición de vista ni una acción de proyecto", () => {
    const r = { kind: "create-subview", element: "X" } as const;
    expect(esEdicionDeVista(r)).toBe(false);
    expect(esAccionDeProyecto(r)).toBe(false);
  });
});

// Feature 029 (#780): el cursor del agente.
describe("point-at", () => {
  it("no es una edición de vista: no pasa por applyViewEdit", () => {
    expect(esEdicionDeVista({ kind: "point-at", element: "Pago" })).toBe(false);
  });
  it("en una copia prestada sellada sólo deja esconder el cursor (#756)", () => {
    expect(puedeSenalar({ kind: "point-at", element: "Pago" }, false)).toBe(true);
    expect(puedeSenalar({ kind: "point-at", element: "Pago" }, true)).toBe(false);
    expect(puedeSenalar({ kind: "point-at", note: "hola" }, true)).toBe(false);
    expect(puedeSenalar({ kind: "point-at", hide: true }, true)).toBe(true);
  });
});
