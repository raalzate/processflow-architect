/**
 * #835: la medida que usa el agente de disposición tiene que ver lo que ve una
 * persona. La del producto no cuenta el cruce de dos relaciones que comparten
 * una caja, aunque se crucen lejos de ella; tampoco el largo de las líneas, los
 * tramos que corren por el borde de un grupo ni las líneas que atraviesan un
 * grupo ajeno. Con esa ceguera el agente reportaba «cruces 25→6» sobre un
 * lienzo que se seguía viendo enredado.
 */
import { describe, expect, it } from "vitest";
import { addContainer, addEdge, addNode, emptyDiagram, type DiagramModel } from "../../../mcp/diagram-builder";
import { percibir } from "../perceptual";

type Geo = Record<string, [number, number, number?, number?]>;

/** Modelo C4 con geometría explícita: cajas de 100×50 salvo que se diga otra cosa. */
function modelo(
  grupos: string[],
  nodos: [string, string?][],
  aristas: [string, string, { puntos?: { x: number; y: number }[] }?][],
  geo: Geo
): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "P", notation: "c4" });
  for (const g of grupos) m = addContainer(m, { nombre: g, tipo_elemento: "Límite de Sistema" }).model;
  for (const [id, en] of nodos) m = addNode(m, { id, nombre: id, tipo_elemento: "Componente", ...(en ? { container: en } : {}) }).model;
  for (const [fuente, destino] of aristas) m = addEdge(m, { fuente, destino });
  m = {
    ...m,
    edges: m.edges.map((e, i) => (aristas[i][2]?.puntos ? { ...e, midpoints: aristas[i][2]!.puntos, routing: "orthogonal" as const } : e)),
  };
  return {
    ...m,
    nodes: m.nodes.map((n) => {
      const g = geo[n.nombre] ?? geo[n.id];
      return g ? { ...n, x: g[0], y: g[1], width: g[2] ?? 100, height: g[3] ?? 50 } : n;
    }),
  };
}

describe("percibir (#835)", () => {
  it("cuenta el cruce de dos relaciones que comparten una caja si se cortan lejos de ella", () => {
    // hub→a sube escalonada y cruza hub→b lejos del hub: se ve una X.
    const m = modelo(
      [],
      [["hub"], ["a"], ["b"]],
      [
        ["hub", "a", { puntos: [{ x: 50, y: 300 }, { x: 600, y: 300 }] }],
        ["hub", "b"],
      ],
      { hub: [0, 0], a: [550, 400], b: [400, 450] }
    );
    expect(percibir(m).crucesEnExtremo).toBe(1);
  });

  it("no cuenta como cruce el toque de dos relaciones junto a la caja que comparten", () => {
    const m = modelo([], [["hub"], ["a"], ["b"]], [["hub", "a"], ["hub", "b"]], {
      hub: [0, 0],
      a: [400, 0],
      b: [400, 300],
    });
    expect(percibir(m).crucesEnExtremo).toBe(0);
  });

  it("cuenta la relación que atraviesa un grupo que no es de ninguno de sus extremos", () => {
    const m = modelo(["G"], [["a"], ["b"], ["g1", "G"]], [["a", "b"]], {
      a: [0, 100],
      b: [800, 100],
      G: [300, 0, 300, 250],
      g1: [320, 180],
    });
    expect(percibir(m).atraviesaGrupo).toBe(1);
  });

  it("no cuenta el grupo propio de un extremo", () => {
    const m = modelo(["G"], [["a"], ["g1", "G"]], [["a", "g1"]], {
      a: [0, 100],
      G: [300, 0, 300, 250],
      g1: [400, 100],
    });
    expect(percibir(m).atraviesaGrupo).toBe(0);
  });

  it("cuenta el tramo que corre pegado al borde de un grupo", () => {
    // a→b baja y corre horizontal a 4 px del borde inferior del grupo.
    const m = modelo(
      ["G"],
      [["a", "G"], ["b"]],
      [["a", "b", { puntos: [{ x: 50, y: 304 }, { x: 650, y: 304 }] }]],
      { G: [0, 0, 400, 300], a: [20, 100], b: [600, 400] }
    );
    expect(percibir(m).porBorde).toBe(1);
  });

  it("la línea por el centro del pasillo entre grupos no está pegada; la del margen interior sí", () => {
    // Grupo de 0..300 en alto; el pasillo de abajo mide 60 px.
    const conTramoEn = (y: number) =>
      modelo(["G"], [["a", "G"], ["b"]], [["a", "b", { puntos: [{ x: 50, y }, { x: 650, y }] }]], {
        G: [0, 0, 400, 300],
        a: [20, 100],
        b: [600, 400],
      });
    expect(percibir(conTramoEn(330)).porBorde).toBe(0); // 30 px por fuera: centro del pasillo
    expect(percibir(conTramoEn(270)).porBorde).toBe(1); // 30 px por dentro: margen del grupo
  });

  it("el largo crece cuando una caja se aleja de lo que conecta", () => {
    const cerca = modelo([], [["a"], ["b"]], [["a", "b"]], { a: [0, 0], b: [200, 0] });
    const lejos = modelo([], [["a"], ["b"]], [["a", "b"]], { a: [0, 0], b: [1200, 0] });
    expect(percibir(lejos).largo).toBeGreaterThan(percibir(cerca).largo * 3);
  });

  /**
   * Lo que se vio en un C4 real tras «organizar mejor las líneas»: el agente
   * intercambió un grupo alto con uno ancho y el alto quedó encima de otros
   * cuatro, tapando sus títulos y quedándose con cajas ajenas. La medida decía
   * «cruces 25→1».
   */
  it("cuenta los grupos encimados: en el lienzo los grupos no se anidan", () => {
    const juntos = modelo(["A", "B"], [], [], { A: [0, 0, 400, 300], B: [300, 200, 400, 300] });
    const aparte = modelo(["A", "B"], [], [], { A: [0, 0, 400, 300], B: [460, 0, 400, 300] });
    expect(percibir(juntos).gruposEncimados).toBe(1);
    expect(percibir(aparte).gruposEncimados).toBe(0);
  });

  it("cuenta la caja que el lienzo le daría a otro grupo (el que más la cubre)", () => {
    // «x» es de A pero también cae entera dentro de B, más chico, que se le
    // encimó: a igual cobertura el lienzo se la da al grupo más chico.
    const m = modelo(["A", "B"], [["x", "A"]], [], {
      A: [0, 0, 400, 300],
      B: [200, 100, 300, 250],
      x: [250, 150],
    });
    expect(percibir(m).robadas).toBe(1);
    const bien = modelo(["A", "B"], [["x", "A"]], [], { A: [0, 0, 400, 300], B: [460, 0, 400, 300], x: [50, 100] });
    expect(percibir(bien).robadas).toBe(0);
  });

  it("cuenta el título de un grupo tapado por algo que no es suyo", () => {
    // «y» es suelta y se apoya sobre la franja del título de G.
    const tapado = modelo(["G"], [["a", "G"], ["y"]], [], { G: [0, 0, 400, 300], a: [20, 100], y: [10, -20] });
    const libre = modelo(["G"], [["a", "G"], ["y"]], [], { G: [0, 0, 400, 300], a: [20, 100], y: [10, -80] });
    expect(percibir(tapado).titulosTapados).toBe(1);
    expect(percibir(libre).titulosTapados).toBe(0);
  });
});
