/**
 * Banco de intenciones del chat del Constructor (#800).
 *
 * Frases como las escribe la gente, etiquetadas con lo que QUIERE quien las
 * escribe. Lo usa `intent-bank.test.ts` (en el gate, sin modelo) y
 * `scripts/eval-chat-intent.ts` (en vivo, con el arnés). Nació de un caso real:
 * «¿para qué dos ALB?» recibía «¿proponer el diagrama completo o cambiar algo
 * puntual?» porque el clasificador sólo sabía de verbos de construcción.
 *
 *  - `consulta`: quiere una respuesta. No se toca el lienzo.
 *  - `creativo`: quiere un diagrama entero.
 *  - `editor`:   quiere UN cambio sobre lo que ya está.
 *  - `refinar`:  corrige o mejora lo que ya está dibujado, diciendo cómo tiene
 *                que quedar; la vista se rehace con eso (#806).
 *  - `ambiguo`:  la frase sola no alcanza; las reglas NO deben adivinar. Con un
 *                modelo capaz lo desempata el modelo (`esperadaConModelo`).
 *
 * Agregar una frase es agregar una fila. No se quita una fila porque falle:
 * si la etiqueta estaba mal, se corrige en un commit aparte que lo diga (§P2).
 */

export type IntencionEsperada = "consulta" | "creativo" | "editor" | "refinar" | "ambiguo";

export interface CasoDeIntencion {
  frase: string;
  esperada: IntencionEsperada;
  /** Para los `ambiguo`: lo que un lector humano entiende con el contexto de un diagrama abierto. */
  esperadaConModelo?: Exclude<IntencionEsperada, "ambiguo">;
}

const consulta = (frase: string): CasoDeIntencion => ({ frase, esperada: "consulta" });
const creativo = (frase: string): CasoDeIntencion => ({ frase, esperada: "creativo" });
const editor = (frase: string): CasoDeIntencion => ({ frase, esperada: "editor" });
const refinar = (frase: string): CasoDeIntencion => ({ frase, esperada: "refinar" });
const ambiguo = (frase: string, esperadaConModelo: CasoDeIntencion["esperadaConModelo"]): CasoDeIntencion => ({
  frase,
  esperada: "ambiguo",
  esperadaConModelo,
});

export const BANCO_DE_INTENCIONES: CasoDeIntencion[] = [
  // ── Preguntas sobre el modelo ──────────────────────────────────────────────
  consulta("para que dos alb?"),
  consulta("¿para qué dos ALB?"),
  consulta("¿Por qué hay dos balanceadores?"),
  consulta("por que la base de datos está en otra subred"),
  consulta("¿qué tiene esta vista?"),
  consulta("qué hace el servicio de pagos?"),
  consulta("¿Qué es un bounded context?"),
  consulta("cuál es la diferencia entre el ALB público y el interno?"),
  consulta("¿cuántos elementos hay?"),
  consulta("cuantas capas tiene el diseño"),
  consulta("¿Dónde se guarda la sesión del usuario?"),
  consulta("quién llama a la API de inventario?"),
  consulta("¿cómo se comunica el front con el back?"),
  consulta("como fluye un pedido desde que entra"),
  consulta("¿Cuándo se dispara el evento Pedido creado?"),
  consulta("¿hay algún punto único de falla?"),
  consulta("hay algo que no escale?"),
  consulta("¿está bien usar una sola base de datos?"),
  consulta("esta bien modelado el agregado Pedido?"),
  consulta("¿es correcto que la política dependa del actor?"),
  consulta("¿tiene sentido separar lectura y escritura acá?"),
  consulta("¿conviene poner una cola entre los dos servicios?"),
  consulta("¿deberíamos usar NAT Gateway?"),
  consulta("¿vale la pena un segundo AZ?"),
  consulta("¿falta algo en este diagrama?"),
  consulta("¿sirve este diseño para alta disponibilidad?"),
  consulta("¿y la seguridad?"),
  consulta("¿y por qué no una sola?"),
  consulta("¿entonces el tráfico pasa primero por el WAF?"),
  consulta("¿en qué capa vive la lógica de negocio?"),
  consulta("¿a qué se conecta la caché?"),
  consulta("¿de qué depende el servicio de envíos?"),
  consulta("¿con qué se autentica el usuario?"),
  consulta("¿son necesarios los dos balanceadores?"),
  consulta("¿existe alguna relación entre Pagos y Facturación?"),
  // ── Pedir una explicación, un resumen o una opinión ────────────────────────
  consulta("explicame el diagrama"),
  consulta("explicá por qué hay dos ALB"),
  consulta("explica la capa de datos"),
  consulta("contame qué hace cada capa"),
  consulta("describí el flujo de compra"),
  consulta("describe la arquitectura"),
  consulta("resumí esta vista en tres líneas"),
  consulta("resume lo que hay"),
  consulta("analizá los riesgos de este diseño"),
  consulta("revisá si el modelo es consistente"),
  consulta("evaluá la escalabilidad"),
  consulta("compará esta opción con usar un solo balanceador"),
  consulta("justificá el uso de dos zonas"),
  consulta("decime qué mejorarías"),
  consulta("dime qué falta"),
  consulta("qué opinás del diseño?"),
  consulta("qué te parece la separación en capas"),
  consulta("no entiendo por qué hay dos ALB"),
  consulta("no me queda claro el rol del API Gateway"),
  consulta("tengo una duda sobre la capa de persistencia"),
  consulta("una pregunta: el ALB interno es obligatorio?"),
  consulta("quiero entender el flujo de autenticación"),
  consulta("quiero saber para qué sirve la cola"),
  consulta("necesito saber qué servicios son públicos"),
  consulta("me explicás la diferencia entre contenedor y componente?"),
  consulta("¿me podés explicar el diagrama?"),
  consulta("¿podrías resumir la vista?"),
  consulta("¿cómo agrego una caja nueva?"),
  consulta("¿cómo se crea una vista?"),
  consulta("¿cómo hago para conectar dos elementos?"),
  consulta("¿qué pasa si borro el balanceador?"),
  consulta("¿qué cambiarías?"),
  // ── Charla: se contesta, no se pregunta el modo ────────────────────────────
  consulta("hola"),
  consulta("Hola!"),
  consulta("buenas"),
  consulta("buen día"),
  consulta("gracias"),
  consulta("muchas gracias, quedó bien"),
  consulta("perfecto"),
  consulta("genial"),
  consulta("ok"),
  consulta("¿qué podés hacer?"),
  consulta("ayuda"),

  // ── Diagrama entero ────────────────────────────────────────────────────────
  creativo("crear un ejemplo MVC de un producto en Spring Boot"),
  creativo("Crear un diseño de tres capas de AWS, con dos ALB"),
  creativo("hacéme un diagrama C4 de la tienda"),
  creativo("haz un diagrama de la arquitectura de pagos"),
  creativo("modelá el proceso de alta"),
  creativo("modela el dominio de logística"),
  creativo("diseñá una arquitectura hexagonal con Spring Boot y RabbitMQ"),
  creativo("dibujá el flujo de checkout"),
  creativo("generá un event storming de devoluciones"),
  creativo("armá un diagrama de microservicios para un e-commerce"),
  creativo("completá esto con la capa de persistencia"),
  creativo("proponé una arquitectura serverless"),
  creativo("esbozá el modelo de un sistema de turnos"),
  creativo("crear una nueva vista que hable sobre arquitectura hexagonal"),
  creativo("¿podés hacer un diagrama de la tienda?"),
  creativo("podrías crear un diagrama C4 del sistema de pagos"),
  creativo("quiero que generes un modelo de inventario"),
  creativo("necesito que diseñes la arquitectura de notificaciones"),
  creativo("por favor, creá un diagrama de tres capas"),
  creativo("me ayudás a modelar el proceso de facturación"),
  creativo("como arquitecto, creá un diagrama de pagos"),
  creativo("sí, proponé el diagrama completo"),

  // ── Un cambio puntual ──────────────────────────────────────────────────────
  editor("agregá un elemento Persona llamado Cliente"),
  editor("agrega un nuevo elemento en la vista actual, elemento persona"),
  editor("añadí una caja llamada Repositorio"),
  editor("sumá una base de datos de réplica"),
  editor("poné una caché entre la API y la base"),
  editor("invertí la flecha entre Controlador y Servicio"),
  editor("invierte la relación entre Web y API"),
  editor("borrá el Servicio de Pagos"),
  editor("eliminá la relación entre A y B"),
  editor("quitá el segundo ALB"),
  editor("sacá la cola"),
  editor("renombrá Web a Portal"),
  editor("cambiá el nombre de API a Gateway"),
  editor("conectá Web con la API"),
  editor("relacioná Pedido con Cliente"),
  editor("corregí el tipo de la base de datos"),
  editor("mové el servicio de pagos al contenedor Backend"),
  editor("reemplazá el ALB por un NLB"),
  editor("¿podés agregar una caché?"),
  editor("podrías borrar el segundo balanceador?"),
  editor("¿puedes renombrar Web a Portal?"),
  editor("quiero que agregues un WAF adelante del ALB"),
  editor("necesito que elimines la cola"),
  editor("por favor agregá un elemento Sistema llamado CRM"),
  editor("me agregás una Persona llamada Operador?"),
  editor("hay que agregar un balanceador interno"),
  editor("¿Podrías, por favor, agregar un WAF?"),
  editor("hola, agregá una caja llamada Cache"),
  editor("no, mejor borrá el ALB"),

  // ── La frase sola no alcanza: no se adivina ────────────────────────────────
  ambiguo("¿y si agregamos una caché?", "consulta"),
  ambiguo("¿qué tal si sacamos el segundo ALB?", "consulta"),
  ambiguo("¿por qué no agregás un WAF?", "editor"),
  ambiguo("¿se puede agregar una réplica?", "consulta"),
  ambiguo("el servicio de pagos hace demasiadas cosas", "consulta"),
  ambiguo("la base de datos debería estar replicada", "consulta"),
  ambiguo("esto no escala", "consulta"),
  ambiguo("falta un balanceador", "editor"),
  ambiguo("un WAF", "editor"),
  ambiguo("tres capas en AWS", "creativo"),
  ambiguo("lo mismo pero con Azure", "creativo"),
  ambiguo("otra vez", "consulta"),
  ambiguo("dale, hacelo", "editor"),
  ambiguo("agregá un WAF, ¿puede ser?", "editor"),

  // ── Retroalimentación sobre lo dibujado (#806) ─────────────────────────────
  // El caso real: terminaba en «No tengo disponibles las herramientas de Processflow».
  refinar("para esa vista usar ECS con fargate y postgres"),
  refinar("mejor con postgres"),
  refinar("no, que la base sea postgres"),
  refinar("prefiero aurora"),
  refinar("usá fargate en vez de ec2"),
  refinar("¿podés usar postgres?"),
  refinar("simplificalo"),
  refinar("con postgres"),
  refinar("pasar a serverless"),
  refinar("que tenga dos zonas de disponibilidad"),
  refinar("sin el alb interno"),
  refinar("en este diagrama usá kubernetes"),
  refinar("usar DynamoDB en lugar de RDS"),
  refinar("migrá la base a Aurora"),
  refinar("que use colas en vez de llamadas directas"),
  refinar("prefiero que sea serverless"),
  refinar("en vez de EC2, lambdas"),
  refinar("utilizá Redis para la sesión"),
  refinar("para este modelo usar eventos en lugar de llamadas síncronas"),
  refinar("mejoralo"),
  refinar("optimizá el diseño para alta disponibilidad"),
  refinar("que quede en una sola región"),
  refinar("por favor usá postgres"),
  refinar("no, mejor con SQS"),
  refinar("adaptalo a GCP"),
  refinar("pasalo a microservicios"),
  // Lo que la frase sola no decide: un deseo sin instrucción, o una preferencia
  // en forma de pregunta. Con el hilo a la vista lo desempata el modelo.
  ambiguo("le falta una caché", "refinar"),
  ambiguo("necesito alta disponibilidad", "refinar"),
  ambiguo("¿y con Postgres?", "refinar"),
  ambiguo("¿mejor con Aurora?", "refinar"),
  ambiguo("otra opción con kubernetes", "refinar"),
  ambiguo("demasiado acoplado, algo con colas", "refinar"),
];

/**
 * Reserva: frases escritas DESPUÉS de afinar las reglas y sin mirarlas contra el
 * clasificador. El banco de arriba mide que no se rompa lo aprendido; éste, cuánto
 * generalizan las reglas a frases que no vieron. Su acierto exacto no tiene umbral
 * (lo que no se acierta debe caer en `ambiguo`); los errores peligrosos, sí: cero.
 */
export const RESERVA_DE_INTENCIONES: CasoDeIntencion[] = [
  consulta("¿por qué el front no le pega directo a la base?"),
  consulta("qué rol cumple el bastion host"),
  consulta("¿cuál de los dos ALB recibe tráfico de internet?"),
  consulta("¿esto cumple con las buenas prácticas de AWS?"),
  consulta("¿cómo quedaría la latencia con este diseño?"),
  consulta("contame los riesgos"),
  consulta("¿me explicás para qué sirve el Auto Scaling Group?"),
  consulta("no entiendo la flecha entre el ALB interno y la capa de datos"),
  consulta("¿qué diferencia hay entre subred pública y privada acá?"),
  consulta("¿cuánto costaría algo así?"),
  consulta("buenas tardes"),
  consulta("¿quedó completo?"),
  consulta("¿por dónde entra el usuario?"),
  consulta("¿los servicios comparten base de datos?"),
  consulta("listame los componentes de la capa de aplicación"),
  creativo("creá la arquitectura de un sistema de reservas de vuelos"),
  creativo("haceme un BPMN del proceso de onboarding"),
  creativo("generame un diagrama de secuencia del login"),
  creativo("¿podrías diseñar una arquitectura de tres capas en Azure?"),
  creativo("necesito un diagrama de la plataforma de pagos"),
  creativo("quiero un event storming del proceso de devoluciones"),
  editor("agregale una réplica de lectura a la base"),
  editor("sacale el NAT Gateway"),
  editor("unificá los dos ALB en uno"),
  editor("ponele el nombre Capa Web al primer grupo"),
  editor("¿podés conectar el ALB interno con la capa de aplicación?"),
  editor("eliminá todo lo de la zona B"),
  editor("duplicá el servicio de pagos"),
  editor("agregá Redis"),
  editor("cambiale el tipo a Base de Datos"),
  ambiguo("me gustaría tener una caché", "editor"),
  ambiguo("¿le agregamos monitoreo?", "consulta"),
  ambiguo("más simple", "creativo"),
  ambiguo("la capa de datos está muy sola", "consulta"),
  // Retroalimentación (#806), escrita sin mirarla contra el clasificador.
  refinar("usemos Aurora Serverless"),
  refinar("para esta propuesta, mejor contenedores que máquinas virtuales"),
  refinar("que la capa web corra en Fargate"),
  refinar("prefiero una sola base de datos"),
  refinar("sin NAT gateway"),
  refinar("migrar todo a Azure"),
  refinar("en lugar del ALB interno, un service mesh"),
  refinar("replanteá la capa de datos con CQRS"),
  ambiguo("muy complejo, algo más liviano", "refinar"),
  ambiguo("faltaría un CDN adelante", "refinar"),
];
