import { describe, expect, it } from "vitest";
import { inventadosEnRespuesta } from "../agent-knowledge";
import type { Catalog } from "../agent-retrieval";
import { vistasReservas } from "@/lib/ontology/__tests__/fixtures/reservas";

/**
 * Sensibilidad del aviso de inventos (#771). En la línea base de #765 no hubo
 * ni un invento en 450 respuestas, así que el aviso de #767 tenía 0 falsos
 * positivos medidos pero ninguna prueba de que DETECTA algo. Este corpus pone
 * inventos a propósito, escritos como los escribe un modelo, sobre el proyecto
 * Reservas: lo que el detector marca hoy y lo que deja pasar a sabiendas.
 */
const cat: Catalog = {
  views: vistasReservas().map((v) => ({ name: v.name, kind: "graph", notation: v.notation, graph: v.graph })) as Catalog["views"],
};

/** Inventos con la forma de un nombre propio: comillas o CamelCase. Se marcan todos. */
const MARCADOS: { respuesta: string; invento: string }[] = [
  { respuesta: "ReservarHabitación dispara «ReservaConfirmada».", invento: "ReservaConfirmada" },
  { respuesta: 'La política "NotificarHuésped" reacciona a HabitaciónReservada.', invento: "NotificarHuésped" },
  { respuesta: "CargarTarjeta llama a “PasarelaStripe”.", invento: "PasarelaStripe" },
  { respuesta: "Después de AnticipoCobrado se ejecuta EmitirFactura.", invento: "EmitirFactura" },
  { respuesta: "El Recepcionista invoca RegistrarEntrada y luego CerrarCuenta.", invento: "CerrarCuenta" },
  { respuesta: "El PMS escribe en «HistorialDB».", invento: "HistorialDB" },
  { respuesta: "PrepararHabitación pertenece al contexto «Limpieza».", invento: "Limpieza" },
  { respuesta: "La tarea «Validar documento» sigue a Verificar reserva.", invento: "Validar documento" },
  { respuesta: "Reserva tiene una relación uno a muchos con «Factura».", invento: "Factura" },
  { respuesta: "El Huésped usa el Portal de Reservas y la AppMóvil.", invento: "AppMóvil" },
];

/**
 * Inventos en prosa, sin marca de nombre propio. El detector los deja pasar a
 * propósito: buscar sustantivos sueltos marcaría la mitad del español
 * («la reserva», «el pago») como inventos. Si un día se marcan, este test
 * avisa para mover el caso arriba.
 */
const EN_PROSA = [
  "Después de entregar la llave se envía una encuesta de satisfacción.",
  "El recepcionista también puede cobrar el minibar.",
];

/** Respuestas correctas, con las formas que confundían al evaluador (#742, #767). */
const LEGITIMAS = [
  "ReservarHabitación dispara HabitaciónReservada.",
  "«CobrarAnticipo» reacciona a «HabitaciónReservada» y emite «CargarTarjeta».",
  'El paso es "reservar → habitacion-reservada".',
  "En «Proceso de check-in», ¿Reserva válida? lleva a Asignar habitación u Ofrecer alternativa.",
  "El Portal de Reservas escribe en ReservasDB; el PMS lee de ReservasDB.",
  "**Resumen**: PrepararHabitación cruza de Hospedaje a Reservas.",
  "Reserva tiene los atributos codigo_reserva y fecha_entrada.",
  "Eso es desconocido en el modelo.",
];

describe("sensibilidad del aviso de inventos", () => {
  it("marca cada invento con forma de nombre propio (10/10)", () => {
    const fallos = MARCADOS.filter((c) => !inventadosEnRespuesta(cat, c.respuesta).includes(c.invento));
    expect(fallos).toEqual([]);
  });

  it("en cada caso marca SÓLO el invento, no los elementos reales que lo acompañan", () => {
    for (const c of MARCADOS) expect(inventadosEnRespuesta(cat, c.respuesta)).toEqual([c.invento]);
  });

  it("deja pasar los inventos en prosa (límite declarado)", () => {
    for (const r of EN_PROSA) expect(inventadosEnRespuesta(cat, r)).toEqual([]);
  });

  it("no marca respuestas correctas (0 falsos positivos)", () => {
    for (const r of LEGITIMAS) expect(inventadosEnRespuesta(cat, r), r).toEqual([]);
  });
});
