/**
 * Evaluación EN VIVO de la intención del chat del Constructor (#800) — FUERA del gate.
 *
 *   npx tsx scripts/eval-chat-intent.ts --cli codex                 # desempate + respuestas
 *   npx tsx scripts/eval-chat-intent.ts --cli claude --todo         # el modelo clasifica TODO el banco
 *   npx tsx scripts/eval-chat-intent.ts --cli agy --limite 10 --out eval-intencion.json
 *   npx tsx scripts/eval-chat-intent.ts --listar                    # sólo las reglas, sin modelo
 *
 * El gate mide las REGLAS (`src/lib/ai/__tests__/intent-bank.test.ts`). Esto mide
 * lo que el gate no puede: qué hace el MODELO del arnés con lo que las reglas
 * dejan en «ambiguo», y si una consulta de punta a punta se responde sin tocar el
 * lienzo. Tres números:
 *
 *  - reglas solas: acierto exacto sobre banco + reserva;
 *  - reglas + modelo: lo mismo, con `intentTask` desempatando los «ambiguo»
 *    (contra `esperadaConModelo`);
 *  - consultas de punta a punta: `runBuilderAgent` con un diagrama de tres capas
 *    y un MCP que registra llamadas. Se exige respuesta, sin pregunta de modo y
 *    con CERO llamadas al MCP; el texto se imprime para que lo lea una persona.
 *
 * No va al gate: necesita un arnés con sesión, gasta su cuota y varía por corrida.
 * `--out` guarda prompts y respuestas: una corrida que no se guarda no se audita.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { classifyIntent, type ModoConstructor } from "../src/lib/ai/builder-intent";
import { builderAnswerTask, intentTask, refineDiagramTask } from "../src/lib/ai/tasks";
import { applyViewEdit } from "../src/lib/mcp/view-edit";
import { runBuilderAgent } from "../src/lib/ai/builder-agent";
import { notationTypes } from "../src/lib/notations";
import { generateWithCli } from "../main/services/agent-cli";
import { BANCO_DE_INTENCIONES, RESERVA_DE_INTENCIONES, type CasoDeIntencion } from "../src/lib/ai/__tests__/intent-bank";
import type { GraphData } from "../src/lib/types";

const args = process.argv.slice(2);
const valor = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const cli = (valor("--cli") ?? "claude") as "claude" | "codex" | "agy";
const limite = Number(valor("--limite") ?? 0);
const cwd = mkdtempSync(path.join(tmpdir(), "eval-intencion-"));

/** El diagrama del caso real: tres capas en AWS con dos balanceadores. */
const TRES_CAPAS = {
  nombre_proyecto: "Tres capas",
  version: "1",
  notation: "c4",
  big_picture: {
    descripcion: "Aplicación web de tres capas en AWS",
    hotspots: [],
    nodos: [
      { id: "u", nombre: "Usuario", tipo_elemento: "Persona", descripcion: "Entra por internet" },
      { id: "alb1", nombre: "ALB público", tipo_elemento: "Contenedor", descripcion: "Recibe el tráfico de internet y lo reparte en la capa web" },
      { id: "web", nombre: "Capa web", tipo_elemento: "Contenedor", descripcion: "Servidores web en subred pública, Auto Scaling" },
      { id: "alb2", nombre: "ALB interno", tipo_elemento: "Contenedor", descripcion: "Reparte de la capa web a la de aplicación; no es accesible desde internet" },
      { id: "app", nombre: "Capa de aplicación", tipo_elemento: "Contenedor", descripcion: "Lógica de negocio en subred privada" },
      { id: "db", nombre: "RDS", tipo_elemento: "Base de Datos", descripcion: "Base relacional en subred privada, Multi-AZ" },
    ],
    aristas: [
      { fuente: "u", destino: "alb1" },
      { fuente: "alb1", destino: "web" },
      { fuente: "web", destino: "alb2" },
      { fuente: "alb2", destino: "app" },
      { fuente: "app", destino: "db" },
    ],
  },
  agregados: [],
  politicas_inter_agregados: [],
  read_models: [],
} as unknown as GraphData;

const HILO = [
  { role: "user", content: "Crear un diseño de tres capas de AWS, con dos ALB" },
  { role: "assistant", content: 'Listo: publiqué el diagrama en "Modelo" con Usuario, ALB público, Capa web, ALB interno, Capa de aplicación y RDS.' },
];

/** Consultas de punta a punta y algo que una buena respuesta debería nombrar. */
const CONSULTAS: { pregunta: string; nombra: RegExp }[] = [
  { pregunta: "para que dos alb?", nombra: /intern|públic|public/i },
  { pregunta: "¿por dónde entra el usuario?", nombra: /ALB p[uú]blico/i },
  { pregunta: "¿hay algún punto único de falla?", nombra: /RDS|ALB|capa/i },
  { pregunta: "¿hay una caché en este diseño?", nombra: /\bno\b/i },
  { pregunta: "hola", nombra: /respond|diagrama|cambi/i },
];

/**
 * Correcciones de punta a punta (#806): lo que tiene que APARECER en la vista
 * después, lo que tiene que irse y lo que no se pidió tocar y debe seguir.
 */
const CORRECCIONES: { pedido: string; aparece: RegExp[]; seVa?: RegExp; conserva: string[] }[] = [
  {
    pedido: "para esa vista usar ECS con fargate y postgres",
    aparece: [/fargate|ecs/i, /postgres/i],
    conserva: ["Usuario", "ALB público"],
  },
  { pedido: "no, que la base sea Aurora", aparece: [/aurora/i], conserva: ["Usuario", "Capa web", "ALB interno"] },
  {
    pedido: "le falta una caché entre la aplicación y la base",
    aparece: [/cach|redis/i],
    conserva: ["Usuario", "ALB público", "Capa web", "ALB interno", "Capa de aplicación", "RDS"],
  },
  { pedido: "sin el ALB interno", aparece: [], seVa: /ALB interno/i, conserva: ["Usuario", "ALB público", "Capa web", "RDS"] },
  {
    pedido: "agregá un WAF delante del ALB público",
    aparece: [/waf/i],
    conserva: ["Usuario", "ALB público", "Capa web", "ALB interno", "Capa de aplicación", "RDS"],
  },
];

const vista = { elementos: 6, tipos: notationTypes("c4", { includeContainers: true }), nombre: "Modelo" };
const todos: CasoDeIntencion[] = [...BANCO_DE_INTENCIONES, ...RESERVA_DE_INTENCIONES];
const esperadaFinal = (c: CasoDeIntencion) => c.esperadaConModelo ?? (c.esperada as ModoConstructor);
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : "—");
const escribe = (m: string) => m === "creativo" || m === "editor" || m === "refinar";
/**
 * «editor» y «refinar» son la misma familia —cambiar lo que ya está—: un cambio
 * sin atajo de un paso el despachador lo atiende como corrección (#806). Se
 * informa el acierto exacto y, aparte, el de familia.
 */
const cambia = (m: string) => m === "editor" || m === "refinar";

async function generar(prompt: string, system?: string): Promise<string> {
  const r = await generateWithCli({ cli, prompt, system } as never, { cwd } as never);
  if (!r.ok) throw new Error(r.error);
  return r.text;
}

async function main() {
  const porReglas = todos.map((c) => ({ ...c, reglas: classifyIntent(c.frase, vista).modo }));
  const exactas = porReglas.filter((r) => r.reglas === r.esperada).length;
  console.log(`\n== Reglas solas · ${todos.length} frases (banco ${BANCO_DE_INTENCIONES.length} + reserva ${RESERVA_DE_INTENCIONES.length})`);
  console.log(`   acierto exacto: ${exactas}/${todos.length} (${pct(exactas, todos.length)})`);
  const peligrosas = porReglas.filter((r) => (r.esperada === "consulta" && escribe(r.reglas)) || (escribe(r.esperada) && r.reglas === "consulta"));
  console.log(`   errores peligrosos: ${peligrosas.length}`);
  for (const r of porReglas.filter((x) => x.reglas !== x.esperada)) console.log(`   · ${r.frase} → ${r.reglas} (esperada ${r.esperada})`);
  if (args.includes("--listar")) return;

  // ── Desempate por el modelo ────────────────────────────────────────────────
  const soloCorrecciones = args.includes("--correcciones");
  let aDesempatar = soloCorrecciones ? [] : porReglas.filter((r) => args.includes("--todo") || r.reglas === "ambiguo");
  if (limite) aDesempatar = aDesempatar.slice(0, limite);
  console.log(`\n== Desempate con ${cli} · ${aDesempatar.length} frases`);
  const registro: Record<string, unknown>[] = [];
  let aciertos = 0;
  let deFamilia = 0;
  let graves = 0;
  let ms = 0;
  for (const c of aDesempatar) {
    const { prompt, system } = intentTask.buildPrompt!({
      mensaje: c.frase,
      vista: { nombre: "Modelo", elementos: 6, notation: "c4" },
      historial: HILO,
    });
    const t = Date.now();
    let raw = "";
    let error: string | undefined;
    try {
      raw = await generar(prompt, system);
    } catch (e: any) {
      error = String(e?.message ?? e);
    }
    const dur = Date.now() - t;
    ms += dur;
    const leido = intentTask.parse!(raw);
    const quiere = esperadaFinal(c);
    const ok = leido.modo === quiere;
    if (ok) aciertos++;
    else if (cambia(leido.modo) && cambia(quiere)) deFamilia++;
    const grave = quiere === "consulta" && escribe(leido.modo);
    if (grave) graves++;
    const marca = ok ? "✓" : grave ? "✗✗" : cambia(leido.modo) && cambia(quiere) ? "≈" : "✗";
    console.log(`   ${marca} ${c.frase} → ${leido.modo}${ok ? "" : ` (esperada ${quiere})`} · ${dur} ms${error ? ` · ERROR ${error.slice(0, 120)}` : ""}`);
    registro.push({ fase: "desempate", frase: c.frase, reglas: c.reglas, modelo: leido, esperada: quiere, ok, grave, ms: dur, prompt, system, raw, error });
  }
  console.log(`   misma familia (editor≈refinar), no exactas: ${deFamilia}`);
  console.log(`   acierto del modelo: ${aciertos}/${aDesempatar.length} (${pct(aciertos, aDesempatar.length)}) · escrituras por una consulta: ${graves} · media ${Math.round(ms / Math.max(1, aDesempatar.length))} ms`);
  if (!args.includes("--todo") && !limite && !soloCorrecciones) {
    // Lo que las reglas resolvieron solas y bien, más lo que el modelo desempató bien:
    // un «ambiguo» acertado por las reglas no es todavía una intención final.
    const resueltas = porReglas.filter((r) => r.reglas !== "ambiguo" && r.reglas === esperadaFinal(r)).length;
    const finales = resueltas + aciertos;
    console.log(`\n== Reglas + modelo: ${finales}/${todos.length} (${pct(finales, todos.length)}) contra la intención final`);
  }

  // ── Consultas de punta a punta ─────────────────────────────────────────────
  console.log(`\n== Consultas de punta a punta con ${cli} · ${CONSULTAS.length}`);
  let limpias = 0;
  for (const c of soloCorrecciones ? [] : CONSULTAS) {
    const llamadas: string[] = [];
    const t = Date.now();
    const r = await runBuilderAgent({
      message: c.pregunta,
      vistas: [{ id: "v1", name: "Modelo", builtin: true }] as never,
      notation: "c4",
      allow: [],
      mode: "cli" as never,
      vista: { nombre: "Modelo", notation: "c4", graph: TRES_CAPAS },
      history: HILO,
      deps: {
        listTools: async () => [],
        callTool: async (name) => {
          llamadas.push(name);
          return { ok: false, texto: "el evaluador no ejecuta herramientas" };
        },
        cliDisponible: () => true,
        clasificar: async (i) => intentTask.parse!(await generar(intentTask.buildPrompt!(i).prompt, intentTask.buildPrompt!(i).system)),
        responder: async (i) => builderAnswerTask.parse!(await generar(builderAnswerTask.buildPrompt!(i).prompt, builderAnswerTask.buildPrompt!(i).system)),
      },
    });
    const dur = Date.now() - t;
    const respondio = Boolean(r.reply.trim()) && !r.state.pregunta && !/^No pude/.test(r.reply);
    const sinTocar = llamadas.length === 0;
    const nombra = c.nombra.test(r.reply);
    if (respondio && sinTocar) limpias++;
    console.log(`\n   «${c.pregunta}» · ${dur} ms · respondió: ${respondio ? "sí" : "NO"} · MCP: ${llamadas.length} · nombra lo esperado: ${nombra ? "sí" : "no"}`);
    console.log(`   ${r.reply.replace(/\n+/g, "\n   ")}`);
    registro.push({ fase: "consulta", pregunta: c.pregunta, reply: r.reply, pregunta_de_modo: Boolean(r.state.pregunta), llamadasMcp: llamadas, nombra, ms: dur, pasos: r.steps });
  }
  console.log(`\n   respondidas sin tocar el lienzo: ${limpias}/${CONSULTAS.length}`);

  // ── Correcciones de punta a punta (#806) ───────────────────────────────────
  console.log(`\n== Correcciones de punta a punta con ${cli} · ${CORRECCIONES.length}`);
  let bien = 0;
  for (const c of CORRECCIONES) {
    const estado = { graph: structuredClone(TRES_CAPAS) as GraphData };
    const llamadas: string[] = [];
    const nombres = () => (estado.graph.big_picture?.nodos ?? []).map((n) => n.nombre).concat((estado.graph.agregados ?? []).flatMap((a) => [a.nombre_agregado, ...(a.nodos ?? []).map((n) => n.nombre)]));
    const t = Date.now();
    const r = await runBuilderAgent({
      message: c.pedido,
      vistas: [{ id: "v1", name: "Modelo", builtin: true }] as never,
      notation: "c4",
      allow: [],
      mode: "cli" as never,
      vista: { nombre: "Modelo", notation: "c4", graph: estado.graph },
      history: HILO,
      deps: {
        listTools: async () => [],
        callTool: async (name, a) => {
          llamadas.push(name);
          if (name !== "set_view_graph") return { ok: false, texto: "el evaluador sólo aplica set_view_graph" };
          const e = applyViewEdit(estado.graph, { kind: "set-graph", graph: JSON.parse(String(a.graph)), allowRemovals: Boolean(a.allowRemovals) }, "c4");
          if (!e.ok) return { ok: false, texto: e.error };
          estado.graph = e.graph;
          return { ok: true, texto: `✅ ${e.message}` };
        },
        cliDisponible: () => true,
        generate: async (prompt, system) => generar(prompt, system),
        clasificar: async (i) => intentTask.parse!(await generar(intentTask.buildPrompt!(i).prompt, intentTask.buildPrompt!(i).system)),
        responder: async (i) => builderAnswerTask.parse!(await generar(builderAnswerTask.buildPrompt!(i).prompt, builderAnswerTask.buildPrompt!(i).system)),
        refinarDiagrama: async (i) => refineDiagramTask.parse!(await generar(refineDiagramTask.buildPrompt!(i).prompt, refineDiagramTask.buildPrompt!(i).system)),
      },
    });
    const dur = Date.now() - t;
    const quedo = nombres();
    const aplico = llamadas.includes("set_view_graph") && /Actualicé la vista/.test(r.reply);
    const aparece = c.aparece.every((re) => quedo.some((n) => re.test(n)));
    const seFue = !c.seVa || !quedo.some((n) => c.seVa!.test(n));
    const perdidos = c.conserva.filter((n) => !quedo.includes(n));
    const ok = aplico && aparece && seFue && perdidos.length === 0;
    if (ok) bien++;
    console.log(`\n   ${ok ? "✓" : "✗"} «${c.pedido}» · ${dur} ms · aplicó: ${aplico ? "sí" : "NO"} · aparece lo pedido: ${aparece ? "sí" : "NO"} · se fue lo quitado: ${seFue ? "sí" : "NO"} · perdió sin pedirlo: ${perdidos.length ? perdidos.join(", ") : "nada"}`);
    console.log(`   quedó: ${quedo.join(" · ")}`);
    console.log(`   ${r.reply.replace(/\n+/g, "\n   ").slice(0, 700)}`);
    registro.push({ fase: "correccion", pedido: c.pedido, ok, aplico, aparece, seFue, perdidos, quedo, reply: r.reply, llamadasMcp: llamadas, ms: dur, pasos: r.steps });
  }
  console.log(`\n   correcciones bien aplicadas: ${bien}/${CORRECCIONES.length}`);

  const out = valor("--out");
  if (out) {
    writeFileSync(out, JSON.stringify({ cli, fecha: new Date().toISOString(), registro }, null, 2));
    console.log(`\nGuardado en ${out}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
