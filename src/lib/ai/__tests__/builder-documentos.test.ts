import { describe, expect, it } from "vitest";
import { MAX_DOCUMENTOS_CHARS, seccionDeDocumentos } from "../builder-documentos";
import { builderAnswerTask, creativeDiagramTask, refineDiagramTask } from "../tasks";

// #822: el Constructor construía sin leer el adjunto ni el contexto de referencia.
describe("seccionDeDocumentos", () => {
  it("sin documentos no agrega nada al prompt", () => {
    expect(seccionDeDocumentos(undefined)).toBe("");
    expect(seccionDeDocumentos([{ name: "vacío", text: "  ", origen: "adjunto" }])).toBe("");
  });

  it("nombra cada documento y su origen, con los adjuntos del turno primero", () => {
    const s = seccionDeDocumentos([
      { name: "Glosario", text: "Póliza: contrato.", origen: "referencia" },
      { name: "requisitos.pdf", text: "El sistema cobra en línea.", origen: "adjunto" },
    ]);
    expect(s).toContain("requisitos.pdf");
    expect(s).toContain("El sistema cobra en línea.");
    expect(s).toContain("Glosario");
    expect(s.indexOf("requisitos.pdf")).toBeLessThan(s.indexOf("Glosario"));
    expect(s).toMatch(/adjunto/i);
    expect(s).toMatch(/referencia/i);
  });

  it("respeta el tope total y avisa que recortó, sin dejar afuera al segundo documento", () => {
    const largo = "x".repeat(MAX_DOCUMENTOS_CHARS * 2);
    const s = seccionDeDocumentos([
      { name: "enorme.pdf", text: largo, origen: "adjunto" },
      { name: "Glosario", text: "Póliza: contrato.", origen: "referencia" },
    ]);
    expect(s.length).toBeLessThan(MAX_DOCUMENTOS_CHARS + 1000);
    expect(s).toContain("recortado");
    // Un documento enorme no se come al resto: cada uno tiene su parte.
    expect(s).toContain("Póliza: contrato.");
  });
});

describe("las tareas del Constructor llevan los documentos", () => {
  const documentos = [{ name: "arquitectura.pdf", text: "Usar colas SQS entre servicios.", origen: "adjunto" as const }];

  it("proponer un diagrama", () => {
    const { prompt } = creativeDiagramTask.buildPrompt!({ pedido: "propuesta", notation: "c4", documentos });
    expect(prompt).toContain("Usar colas SQS entre servicios.");
    expect(creativeDiagramTask.buildPrompt!({ pedido: "propuesta", notation: "c4" }).prompt).not.toContain("DOCUMENTOS");
  });

  it("corregir la vista", () => {
    const { prompt } = refineDiagramTask.buildPrompt!({ correccion: "c", existente: "flowchart LR\n a", notation: "c4", documentos });
    expect(prompt).toContain("Usar colas SQS entre servicios.");
  });

  it("responder una consulta", () => {
    const { prompt } = builderAnswerTask.buildPrompt!({ pregunta: "¿qué dice el adjunto?", documentos });
    expect(prompt).toContain("Usar colas SQS entre servicios.");
  });
});
