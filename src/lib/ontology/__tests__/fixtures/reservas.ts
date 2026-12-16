/**
 * Proyecto de referencia «Reservas» (#771): el segundo proyecto del banco de
 * evaluación del agente. Pedidos tiene 17 elementos y un solo contexto; con eso
 * no se distinguía si achicar el contexto de la IA la empeoraba. Acá hay dos
 * contextos delimitados con una política que cruza de uno a otro, un BPMN con
 * dos compuertas y un lazo, un C4 con dos personas y dos sistemas externos, y
 * un MER —una notación que Pedidos no cubre—.
 *
 * Como Pedidos, se construye con el constructor del MCP para tener la forma de
 * un proyecto real. Los nombres repetidos entre vistas (Huésped, los sistemas
 * externos) son a propósito: es lo que pasa en un proyecto de verdad.
 */
import { addContainer, addEdge, addNode, emptyDiagram, toGraphData, type BuilderEdge, type DiagramModel } from "@/lib/mcp/diagram-builder";
import type { NotationId } from "@/lib/notations";
import type { DesignView } from "@/lib/views-types";

export const PROYECTO_RESERVAS = "reservas";

type Caja = { id: string; nombre: string; tipo: string; en?: string };

function modelo(notation: NotationId, contenedores: Caja[], cajas: Caja[], aristas: BuilderEdge[]): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "Reservas", notation, fecha_analisis: "2026-11-16" });
  for (const c of contenedores) m = addContainer(m, { id: c.id, nombre: c.nombre, tipo_elemento: c.tipo }).model;
  for (const c of cajas) m = addNode(m, { id: c.id, nombre: c.nombre, tipo_elemento: c.tipo, container: c.en }).model;
  for (const a of aristas) m = addEdge(m, a);
  return m;
}

/** Event Storming: Reservas cobra el anticipo; Hospedaje reacciona y prepara la estadía. */
export const modeloES = (): DiagramModel =>
  modelo(
    "ddd",
    [
      { id: "ctx-reservas", nombre: "Reservas", tipo: "Contexto Delimitado" },
      { id: "ctx-hospedaje", nombre: "Hospedaje", tipo: "Contexto Delimitado" },
    ],
    [
      { id: "huesped", nombre: "Huésped", tipo: "Actor", en: "Reservas" },
      { id: "reservar", nombre: "ReservarHabitación", tipo: "Comando", en: "Reservas" },
      { id: "habitacion-reservada", nombre: "HabitaciónReservada", tipo: "Evento", en: "Reservas" },
      { id: "solo-con-disponibilidad", nombre: "SóloConDisponibilidad", tipo: "Regla de Negocio", en: "Reservas" },
      { id: "cobrar-anticipo", nombre: "CobrarAnticipo", tipo: "Política", en: "Reservas" },
      { id: "cargar-tarjeta", nombre: "CargarTarjeta", tipo: "Comando", en: "Reservas" },
      { id: "anticipo-cobrado", nombre: "AnticipoCobrado", tipo: "Evento", en: "Reservas" },
      { id: "procesador", nombre: "ProcesadorDePagos", tipo: "Sistema Externo", en: "Reservas" },
      { id: "recepcionista", nombre: "Recepcionista", tipo: "Actor", en: "Reservas" },
      { id: "cancelar-reserva", nombre: "CancelarReserva", tipo: "Comando", en: "Reservas" },
      { id: "reserva-cancelada", nombre: "ReservaCancelada", tipo: "Evento", en: "Reservas" },
      { id: "devolver-anticipo", nombre: "DevolverAnticipo", tipo: "Política", en: "Reservas" },
      { id: "reembolsar", nombre: "Reembolsar", tipo: "Comando", en: "Reservas" },
      { id: "preparar-habitacion", nombre: "PrepararHabitación", tipo: "Política", en: "Hospedaje" },
      { id: "asignar-limpieza", nombre: "AsignarLimpieza", tipo: "Comando", en: "Hospedaje" },
      { id: "limpieza-asignada", nombre: "LimpiezaAsignada", tipo: "Evento", en: "Hospedaje" },
      { id: "registrar-entrada", nombre: "RegistrarEntrada", tipo: "Comando", en: "Hospedaje" },
      { id: "huesped-registrado", nombre: "HuéspedRegistrado", tipo: "Evento", en: "Hospedaje" },
      { id: "dar-bienvenida", nombre: "DarBienvenida", tipo: "Política", en: "Hospedaje" },
      { id: "enviar-bienvenida", nombre: "EnviarBienvenida", tipo: "Comando", en: "Hospedaje" },
      { id: "bienvenida-enviada", nombre: "BienvenidaEnviada", tipo: "Evento", en: "Hospedaje" },
      { id: "correo", nombre: "ServicioDeCorreo", tipo: "Sistema Externo", en: "Hospedaje" },
      // Sin evento a propósito: un hueco que el modelo NO afirma.
      { id: "registrar-salida", nombre: "RegistrarSalida", tipo: "Comando", en: "Hospedaje" },
    ],
    [
      { fuente: "huesped", destino: "reservar", descripcion: "invoca" },
      { fuente: "reservar", destino: "habitacion-reservada", descripcion: "dispara" },
      { fuente: "solo-con-disponibilidad", destino: "reservar", descripcion: "restringe" },
      { fuente: "cobrar-anticipo", destino: "habitacion-reservada", descripcion: "reacciona a" },
      { fuente: "cobrar-anticipo", destino: "cargar-tarjeta", descripcion: "emite" },
      { fuente: "cargar-tarjeta", destino: "anticipo-cobrado", descripcion: "dispara" },
      { fuente: "cargar-tarjeta", destino: "procesador", descripcion: "llama a" },
      { fuente: "huesped", destino: "cancelar-reserva", descripcion: "invoca" },
      { fuente: "cancelar-reserva", destino: "reserva-cancelada", descripcion: "dispara" },
      { fuente: "devolver-anticipo", destino: "reserva-cancelada", descripcion: "reacciona a" },
      { fuente: "devolver-anticipo", destino: "reembolsar", descripcion: "emite" },
      { fuente: "reembolsar", destino: "procesador", descripcion: "llama a" },
      // La política que cruza de contexto: reacciona en Hospedaje a un evento de Reservas.
      { fuente: "preparar-habitacion", destino: "anticipo-cobrado", descripcion: "reacciona a" },
      { fuente: "preparar-habitacion", destino: "asignar-limpieza", descripcion: "emite" },
      { fuente: "asignar-limpieza", destino: "limpieza-asignada", descripcion: "dispara" },
      { fuente: "recepcionista", destino: "registrar-entrada", descripcion: "invoca" },
      { fuente: "registrar-entrada", destino: "huesped-registrado", descripcion: "dispara" },
      { fuente: "dar-bienvenida", destino: "huesped-registrado", descripcion: "reacciona a" },
      { fuente: "dar-bienvenida", destino: "enviar-bienvenida", descripcion: "emite" },
      { fuente: "enviar-bienvenida", destino: "bienvenida-enviada", descripcion: "dispara" },
      { fuente: "enviar-bienvenida", destino: "correo", descripcion: "llama a" },
      { fuente: "recepcionista", destino: "registrar-salida", descripcion: "invoca" },
    ]
  );

/** BPMN: el check-in, con una compuerta que ofrece alternativa y vuelve al camino feliz. */
export const modeloBPMN = (): DiagramModel =>
  modelo(
    "bpmn",
    [{ id: "pool-hotel", nombre: "Hotel", tipo: "Pool" }],
    [
      { id: "llega", nombre: "Huésped llega", tipo: "Evento de Inicio", en: "Hotel" },
      { id: "verificar", nombre: "Verificar reserva", tipo: "Tarea", en: "Hotel" },
      { id: "valida", nombre: "¿Reserva válida?", tipo: "Compuerta Exclusiva", en: "Hotel" },
      { id: "ofrecer", nombre: "Ofrecer alternativa", tipo: "Tarea", en: "Hotel" },
      { id: "acepta", nombre: "¿Acepta alternativa?", tipo: "Compuerta Exclusiva", en: "Hotel" },
      { id: "asignar", nombre: "Asignar habitación", tipo: "Tarea", en: "Hotel" },
      { id: "llave", nombre: "Entregar llave", tipo: "Tarea", en: "Hotel" },
      { id: "completado", nombre: "Check-in completado", tipo: "Evento de Fin", en: "Hotel" },
      { id: "rechazado", nombre: "Huésped rechazado", tipo: "Evento de Fin", en: "Hotel" },
      { id: "reservas-bd", nombre: "Registro de reservas", tipo: "Almacén de Datos", en: "Hotel" },
    ],
    [
      { fuente: "llega", destino: "verificar" },
      { fuente: "verificar", destino: "valida" },
      { fuente: "valida", destino: "asignar", descripcion: "Sí" },
      { fuente: "valida", destino: "ofrecer", descripcion: "No" },
      { fuente: "ofrecer", destino: "acepta" },
      { fuente: "acepta", destino: "asignar", descripcion: "Sí" },
      { fuente: "acepta", destino: "rechazado", descripcion: "No" },
      { fuente: "asignar", destino: "llave" },
      { fuente: "llave", destino: "completado" },
      { fuente: "verificar", destino: "reservas-bd", descripcion: "lee de" },
      { fuente: "asignar", destino: "reservas-bd", descripcion: "escribe en" },
    ]
  );

/** C4: dos personas, dos sistemas propios, una base y los dos externos del Event Storming. */
export const modeloC4 = (): DiagramModel =>
  modelo(
    "c4",
    [],
    [
      { id: "huesped", nombre: "Huésped", tipo: "Persona" },
      { id: "recepcionista", nombre: "Recepcionista", tipo: "Persona" },
      { id: "portal", nombre: "Portal de Reservas", tipo: "Sistema" },
      { id: "pms", nombre: "PMS", tipo: "Sistema" },
      { id: "reservas-db", nombre: "ReservasDB", tipo: "Base de Datos" },
      { id: "procesador", nombre: "ProcesadorDePagos", tipo: "Sistema Externo" },
      { id: "correo", nombre: "ServicioDeCorreo", tipo: "Sistema Externo" },
    ],
    [
      { fuente: "huesped", destino: "portal", descripcion: "Usa" },
      { fuente: "recepcionista", destino: "pms", descripcion: "Usa" },
      { fuente: "portal", destino: "pms", descripcion: "Usa [REST]" },
      { fuente: "portal", destino: "reservas-db", descripcion: "Escribe en [SQL]" },
      { fuente: "pms", destino: "reservas-db", descripcion: "Lee de [SQL]" },
      { fuente: "portal", destino: "procesador", descripcion: "Usa [HTTPS]" },
      { fuente: "pms", destino: "correo", descripcion: "Usa [SMTP]" },
    ]
  );

/** MER: lo que se guarda de una reserva. */
export const modeloMER = (): DiagramModel =>
  modelo(
    "mer",
    [],
    [
      { id: "e-huesped", nombre: "FichaHuésped", tipo: "Entidad Fuerte" },
      { id: "e-reserva", nombre: "Reserva", tipo: "Entidad Fuerte" },
      { id: "e-habitacion", nombre: "Habitación", tipo: "Entidad Fuerte" },
      { id: "e-pago", nombre: "PagoAnticipo", tipo: "Entidad Débil" },
      { id: "a-codigo", nombre: "codigo_reserva", tipo: "Atributo Clave" },
      { id: "a-entrada", nombre: "fecha_entrada", tipo: "Atributo" },
      { id: "a-numero", nombre: "numero_habitacion", tipo: "Atributo Clave" },
    ],
    [
      { fuente: "e-huesped", destino: "e-reserva", descripcion: "1:N" },
      { fuente: "e-habitacion", destino: "e-reserva", descripcion: "1:N" },
      { fuente: "e-reserva", destino: "e-pago", descripcion: "1:N" },
      { fuente: "e-reserva", destino: "a-codigo", descripcion: "tiene atributo" },
      { fuente: "e-reserva", destino: "a-entrada", descripcion: "tiene atributo" },
      { fuente: "e-habitacion", destino: "a-numero", descripcion: "tiene atributo" },
    ]
  );

const vista = (id: string, name: string, notation: NotationId, m: DiagramModel): DesignView => ({
  id,
  name,
  kind: "graph",
  notation,
  graph: toGraphData(m),
  createdAt: "2026-11-16T00:00:00.000Z",
});

/** Las cuatro vistas del proyecto, como las guarda el archivo del tablero. */
export const vistasReservas = (): DesignView[] => [
  vista("v-es", "Event Storming de reservas", "ddd", modeloES()),
  vista("v-bpmn", "Proceso de check-in", "bpmn", modeloBPMN()),
  vista("v-c4", "Paisaje de reservas", "c4", modeloC4()),
  vista("v-mer", "Modelo de datos", "mer", modeloMER()),
];
