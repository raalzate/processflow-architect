"use client";

/**
 * @fileOverview Guía in-app del servidor MCP.
 *
 * Documenta cómo conectar Claude Code / Codex al servidor MCP de la app para
 * DISEÑAR diagramas y traerlos al lienzo con «Importar diagrama», con un sidebar
 * de navegación (scroll-spy) y un playground para probar las herramientas a mano.
 */

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plug,
  Copy,
  CopyCheck,
  Wrench,
  ListChecks,
  BookOpen,
  Workflow,
  FileUp,
  Terminal,
  FlaskConical,
  Download,
  Sparkles,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { HarnessPicker, McpHarnessBlock, useHarnessElegido } from "@/components/settings/McpHarnessBlock";
import { carpetaDeSkills, HARNESSES, type HarnessId } from "@/lib/harnesses";
import { MCP_CLIENT_NAME, MCP_DEFAULT_PORT, appServerSpec } from "@/lib/mcp-settings";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Toaster } from "@/components/ui/toaster";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { McpPlayground } from "@/components/mcp/McpPlayground";
import { listSkills } from "@/lib/mcp-skill";
import { buildZip } from "@/lib/zip";

// Secciones de la guía: alimentan el sidebar de navegación y los anchors.
const SECTIONS = [
  { id: "que-es", label: "¿Qué es?", icon: Terminal },
  { id: "conexion", label: "Conexión", icon: Plug },
  { id: "configuracion", label: "Configuración", icon: Settings },
  { id: "flujo", label: "Flujo de trabajo", icon: Workflow },
  { id: "herramientas", label: "Herramientas", icon: Wrench },
  { id: "skill", label: "Skill descargable", icon: Sparkles },
  { id: "playground", label: "Playground", icon: FlaskConical },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

/** Bloque de código con botón de copiar (usa el portapapeles de Electron si existe). */
const MCP_STDIO_JSON = `{
  "mcpServers": {
    "processflow-architect": {
      "type": "stdio",
      "command": "npx",
      "args": ["tsx", "mcp-server/index.ts"]
    }
  }
}`;

const MCP_STDIO_CONFIG_JSON = `{
  "mcpServers": {
    "processflow-architect": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "tsx", "mcp-server/index.ts",
        "--diagram", "enrollment-v2",
        "--project", "Enrollment v2"
      ]
    }
  }
}`;

const EXAMPLE_PROMPT = `Lee docs/requisitos.md y diseña un diagrama de Event Storming (DDD)
con el MCP processflow-architect: crea el diagrama, añade los agregados,
comandos y eventos que encuentres, conéctalos y expórtalo. Muéstrame el
Mermaid antes de exportar.`;

const TOOLS: { name: string; desc: string }[] = [
  { name: "get_app_state", desc: "Qué proyecto está activo, con qué notación, qué vistas existen y cuánto cupo queda. Es la primera llamada: evita que el agente exporte a ciegas y pise tu trabajo." },
  { name: "list_skills / install_skill", desc: "Instalar los skills de este MCP en la carpeta que lee tu arnés (proyecto o global) con la configuración de tu servidor ya inyectada: transporte real, herramientas disponibles y límites." },
  { name: "list_notations", desc: "Ver las notaciones (DDD, BPMN, C4, UML) y su guía de diseño." },
  { name: "describe_notation", desc: "Tipos válidos de una notación (el valor exacto para «type»), si son contenedores y su forma." },
  { name: "create_diagram", desc: "Abrir un diagrama nuevo (nombre + notación). Devuelve un diagramId." },
  { name: "list_diagrams / get_diagram", desc: "Listar diagramas en curso · ver resumen + vista previa Mermaid." },
  { name: "add_container", desc: "Añadir contenedor (Agregado, Contexto, Pool, Carril, Límite de Sistema, Paquete…) con su cita de la fuente." },
  { name: "add_node", desc: "Añadir nodo (Comando, Evento, Tarea, Clase…) dentro de un contenedor, con «source» = de dónde sale en tu documento." },
  { name: "add_edge", desc: "Conectar dos elementos. La app ubica la arista sola (interna / política / big picture)." },
  { name: "remove_element", desc: "Borrar un nodo o contenedor y las aristas que lo tocan." },
  { name: "record_ambiguity / resolve_ambiguity", desc: "Lo que tu documento no decide queda registrado en el modelo: se pregunta una vez y lo pendiente te llega declarado, no inventado." },
  { name: "validate_diagram", desc: "Validez (tipos, ids, aristas colgantes, nodos aislados) y CALIDAD de modelado por notación: inicio/fin, ramas con condición, cadena Comando→Evento, relaciones C4 etiquetadas." },
  { name: "suggest_views", desc: "Propone el conjunto de vistas: cortes cuando el diagrama pasa el tamaño legible y complementos que el material sostiene." },
  { name: "review_diagram", desc: "El paquete que TÚ revisas: la historia en Mermaid, la tabla «elemento ← fuente», decisiones y pendientes, hallazgos y veredicto." },
  { name: "render_mermaid", desc: "Vista previa del diagrama en Mermaid." },
  { name: "export_to_app", desc: "Cargar el diagrama directo al lienzo (servidor de la app activo) o escribir un .json importable (modo stdio)." },
  { name: "export_as_view / export_mermaid_view", desc: "Sumar el diagrama (o código Mermaid) como pestaña del proyecto activo, con su propia notación. Sólo con la app conectada." },
  { name: "import_diagram", desc: "Cargar un .json exportado como diagrama editable (retomar un diseño previo)." },
  { name: "import_mermaid", desc: "Redibujar un Mermaid (.mmd o bloque de Markdown; flowchart y sequenceDiagram) como diagrama editable, con ledger de lo que no llegó al dibujo." },
  { name: "add_view_element / update_view_element / remove_view_element", desc: "Editar el grafo de la vista ABIERTA sin reemplazar la pestaña: agregar, corregir o quitar UN elemento, nombrándolo como se llama en el lienzo. Con «tags» el logo de la tecnología se pone solo. Sin «view», cae en la vista que estás mirando." },
  { name: "add_view_edge / update_view_edge / remove_view_edge", desc: "Lo mismo con las relaciones: conectar, reetiquetar, invertir («invert») o borrar. Encuentra la relación aunque la nombres al revés de como está dibujada." },
  { name: "set_view_graph", desc: "Reemplazar el contenido de una vista con un GraphData completo, conservando la posición que le diste a lo que ya estaba (se reconcilia por nombre). Es la puerta del modo creativo del constructor; un grafo sin elementos se rechaza." },
  { name: "get_view_image", desc: "Una imagen de la vista abierta tal como la ves vos, encuadrada a todo el contenido: el agente ve líneas cruzadas o cajas encimadas que el grafo no dice, y comprueba el resultado después de reacomodar." },
  { name: "get_screen", desc: "Una imagen de la VENTANA ENTERA tal como la ves —pestañas, lienzo con tu zoom, ficha, paneles, cursores— más el estado en texto. Es como el agente entiende qué tenés delante cuando decís «acá»." },
  { name: "point_at", desc: "El agente mueve SU cursor en tu lienzo a un elemento, con una nota corta de lo que va a hacer. Cada edición de vista también lo mueve sola: lo ves trabajar como a un colaborador." },
  { name: "get_focused_element", desc: "La caja cuya ficha tenés ABIERTA, entera: tipo, descripción, spec, metadatos, adjuntos y vecinos. Es lo que hace que «pulí esta caja» no necesite dictarle el nombre al agente; el botón «Enviar al agente» de la ficha le deja el prompt listo." },
  { name: "set_view_element_spec", desc: "Escribir la especificación de UNA caja de la vista abierta, nombrándola como en el lienzo; con «merge» completa sin pisar lo que escribiste vos. La ficha la muestra al momento en su tab Spec." },
];

const STEPS: { icon: React.ElementType; title: string; body: string }[] = [
  { icon: Plug, title: "1 · Conectar", body: "Activa el servidor en Ajustes → Servidor MCP y añade el bloque de tu arnés (Claude Code, Codex, Antigravity u opencode). Alternativa dev: abrir el repo, que trae el modo stdio en .mcp.json." },
  { icon: Sparkles, title: "2 · Instalar el skill", body: "Pídele «instala el skill de Processflow en este proyecto» (install_skill) o descárgalo aquí abajo. Llega con la configuración de tu servidor inyectada." },
  { icon: Wrench, title: "3 · Ingesta", body: "El agente llama get_app_state y describe_notation: sabe qué proyecto tienes abierto y qué tipos son válidos antes de construir nada." },
  { icon: BookOpen, title: "4 · Leer lo que ya hiciste", body: "list_views / get_view traen tus vistas (incluso de otro proyecto guardado) y list_artifacts / get_artifact los documentos que generó la IA local: el agente continúa y cita tu trabajo en vez de rehacerlo." },
  { icon: Workflow, title: "5 · Diseñar con trazabilidad", body: "create_diagram + add_container/add_node/add_edge, cada elemento con su cita de la fuente; lo que el documento no decide se registra como ambigüedad y te lo pregunta una sola vez." },
  { icon: ListChecks, title: "6 · Revisar", body: "validate_diagram (validez + calidad de modelado) y review_diagram: recibes la historia, la tabla elemento ← fuente, las decisiones, los pendientes y un veredicto." },
  { icon: FileUp, title: "7 · Exportar", body: "Con tu aprobación: export_to_app carga el modelo en el lienzo y export_as_view suma pestañas al proyecto activo. En modo stdio genera un .json que importas." },
];

/**
 * Tarjeta del skill descargable «documento-a-processflow»: convierte un
 * documento de negocio en un portafolio de diagramas usando este MCP. La
 * descarga genera el SKILL.md desde la constante embebida (sin depender del
 * repo), listo para colocar en la carpeta de skills del arnés elegido.
 */
function SkillDownloadCard({ harness }: { harness: HarnessId }) {
  const carpeta = carpetaDeSkills(harness, "project");
  const carpetaGlobal = `~/${carpetaDeSkills(harness, "user")}`;
  // Un solo .zip con la estructura estándar de skills (la misma en todos los arneses):
  // <skill>/SKILL.md + <skill>/references/…  →  descomprimir en la carpeta del arnés.
  // Se entregan TODOS los skills: el flujo completo (documento → portafolio) y el
  // puntual (un diagrama). La vía recomendada es `install_skill` por MCP, que
  // además inyecta la configuración real del servidor; el zip es el plan B.
  const downloadZip = () => {
    const zip = buildZip(
      listSkills().flatMap((s) =>
        s.files.map((f) => ({ name: `${s.id}/${f.path}`, content: f.content }))
      )
    );
    const blob = new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "processflow-skills.zip";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="w-5 h-5" /> Skills para tu agente
        </CardTitle>
        <CardDescription>
          El skill es el arnés del agente externo: lo obliga a mirar el estado de tu app antes de
          tocarla, a citar de dónde sale cada elemento, a preguntarte UNA vez lo que tu documento
          no decide, a validar la calidad del modelado y a pasarte un paquete de revisión antes de
          exportar. Lo más cómodo es pedirle a tu agente que lo instale él mismo.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-2">
          <p className="font-medium">Recomendado — que el agente se auto-configure:</p>
          <pre className="text-xs bg-background rounded-md p-2 overflow-x-auto">
            Instala los skills de Processflow en este proyecto (usa install_skill con
            scope=&quot;project&quot; y projectDir = la raíz del repo)
          </pre>
          <p className="text-muted-foreground text-xs">
            <code>install_skill</code> escribe <code>{carpeta}/&lt;skill&gt;/</code> (la carpeta que lee{" "}
            {HARNESSES[harness].label}; el servidor la deduce de tu cliente) con la
            configuración de ESTE servidor inyectada: transporte (HTTP a la app o stdio del repo),
            herramientas realmente disponibles, workspace y límites. Reinicia la sesión del agente
            para que cargue el skill.
          </p>
        </div>

        <ul className="text-sm space-y-2">
          {listSkills().map((s) => (
            <li key={s.id} className="rounded-md border p-3">
              <code className="font-medium">{HARNESSES[harness].invocar(s.id)}</code>
              <p className="text-muted-foreground mt-1">{s.summary}</p>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-3 flex-wrap">
          <Button variant="outline" onClick={downloadZip}>
            <Download className="w-4 h-4 mr-2" /> Descargar skills (.zip)
          </Button>
          <span className="text-xs text-muted-foreground">
            Plan B sin MCP: descomprime en <code>{carpeta}/</code> de tu proyecto (o en{" "}
            <code>{carpetaGlobal}/</code> para tenerlo global). Sin la configuración inyectada.
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

export default function McpGuidePage() {
  const [harness, setHarness] = useHarnessElegido();
  const [activeSection, setActiveSection] = useState<SectionId>("que-es");
  const scrollRef = useRef<HTMLElement | null>(null);

  // Resalta en el sidebar la sección visible (scroll-spy sobre el contenedor).
  useEffect(() => {
    const rootEl = scrollRef.current;
    if (!rootEl) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActiveSection(visible.target.id as SectionId);
      },
      { root: rootEl, rootMargin: "-10% 0px -60% 0px" }
    );
    SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  const scrollToSection = (id: SectionId) => {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex flex-col h-screen bg-background">
      <header className="bg-card border-b shadow-xs w-full p-4 z-10 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold text-foreground font-headline flex items-center gap-2">
            <Plug className="w-5 h-5" /> Guía MCP · Diseñar con tu agente
          </h1>
          <p className="text-sm text-muted-foreground">
            Conecta Claude Code, Codex, Antigravity u opencode al servidor MCP para diseñar diagramas desde tus documentos y traerlos al lienzo.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Analizador
          </Link>
        </Button>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Sidebar de navegación entre secciones (scroll-spy). */}
        <aside className="w-56 shrink-0 border-r bg-card p-4 hidden md:block">
          <nav className="space-y-1 sticky top-4">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => scrollToSection(s.id)}
                className={cn(
                  "w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-left transition-colors",
                  activeSection === s.id
                    ? "bg-primary/10 text-primary font-medium"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <s.icon className="w-4 h-4 shrink-0" />
                {s.label}
              </button>
            ))}
          </nav>
        </aside>

        <main ref={scrollRef} className="flex-1 overflow-y-auto p-8">
          <div className="w-full max-w-3xl mx-auto space-y-6">
            {/* Qué es */}
            <section id="que-es" className="scroll-mt-4">
              <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Terminal className="w-5 h-5" /> ¿Qué es?
                </CardTitle>
                <CardDescription>
                  Un servidor <b>MCP (Model Context Protocol)</b> que expone herramientas para que
                  un agente (Claude Code, Codex, Antigravity, opencode…) <b>diseñe diagramas</b> — Event Storming DDD, BPMN, C4, UML —
                  analizando tus documentos, y los exporte al formato que esta app importa. Todo local, sin nube.
                </CardDescription>
              </CardHeader>
              </Card>
            </section>

            {/* Conexión: HTTP (app) como modo principal */}
            <section id="conexion" className="scroll-mt-4 space-y-6">
              <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Plug className="w-5 h-5" /> Conexión (recomendada): servidor de la app
                </CardTitle>
                <CardDescription>
                  Activa el servidor en <Link href="/settings" className="underline text-primary">Ajustes → Servidor MCP</Link> y
                  añade el bloque de tu arnés (Claude Code, Codex, Antigravity u opencode). Los diagramas que el agente exporte
                  <b> llegan directo al lienzo</b>, sin importar archivos. Sólo escucha en tu equipo (127.0.0.1).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <HarnessPicker value={harness} onChange={setHarness} />
                <McpHarnessBlock harness={harness} name={MCP_CLIENT_NAME} spec={appServerSpec(MCP_DEFAULT_PORT)} size="md" />
                <p className="text-xs text-muted-foreground">
                  El puerto (7331 por defecto) se cambia en Ajustes. La app debe estar abierta con el
                  servidor activo para que el cliente conecte: si tu cliente arranca con la app cerrada, usá la
                  conexión directa de abajo.
                </p>
              </CardContent>
            </Card>

            {/* Conexión directa: sin abrir la app (feature 029) */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Plug className="w-5 h-5" /> Conexión directa: sin abrir la app
                </CardTitle>
                <CardDescription>
                  El cliente lanza el servidor él mismo (stdio), así que <b>conecta aunque la app esté cerrada</b> y
                  trabaja sobre el mismo workspace. Cuando la app está abierta con el servidor activo, le pasa las
                  llamadas: las ediciones se ven en el lienzo al momento, con el cursor del agente. Abrir o cerrar
                  la app a mitad de sesión no obliga a reconectar.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm">
                  El bloque con las rutas de tu instalación está en{" "}
                  <Link href="/settings" className="underline text-primary">Ajustes → Servidor MCP</Link>, bajo
                  «Conexión directa», en el formato de tu arnés. Con el repo clonado,{" "}
                  <code>npm run mcp:config -- --codex</code> (o <code>--claude</code>, <code>--agy</code>,{" "}
                  <code>--opencode</code>) lo imprime con rutas absolutas: sirve desde cualquier carpeta.
                </p>
                <p className="text-xs text-muted-foreground">
                  Con la app cerrada quedan las herramientas que no necesitan el lienzo (diseñar, validar,
                  revisar, exportar a <code>.json</code>); una que sí lo necesita responde que hay que abrir la app.
                </p>
              </CardContent>
            </Card>

            {/* Conexión alternativa: stdio con el repo (desarrollo) */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Terminal className="w-5 h-5" /> Alternativa (desarrollo): stdio con el repo
                </CardTitle>
                <CardDescription>
                  Si tienes el repositorio clonado, Claude Code descubre el servidor por el <code>.mcp.json</code> del
                  repo (no necesita la app abierta); para otro arnés, <code>npm run mcp:config -- --codex</code>{" "}
                  (o <code>--agy</code>, <code>--opencode</code>) imprime su bloque. Los exports quedan como <code>.json</code> para importar a mano:
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <CodeBlock code={MCP_STDIO_JSON} />
                <p className="text-xs text-muted-foreground">
                  Corre con <code>npx tsx mcp-server/index.ts</code>; workspace configurable con{" "}
                  <code>PROCESSFLOW_WORKSPACE</code>.
                </p>
              </CardContent>
            </Card>

            {/* Configuración del servidor: qué se puede fijar y cómo, por transporte */}
            <section id="configuracion" className="scroll-mt-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Settings className="w-5 h-5" /> Configuración
                  </CardTitle>
                  <CardDescription>
                    El agente trabaja sobre <b>un diagrama</b> del servidor y entrega a <b>un proyecto</b> de la app.
                    Los dos se pueden fijar para no repetirlos en cada paso — y <b>cómo</b> se fijan depende del
                    transporte:
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-1.5 pr-3 font-medium">Qué se fija</th>
                          <th className="py-1.5 pr-3 font-medium">Conectado a la app (HTTP)</th>
                          <th className="py-1.5 font-medium">Repo (stdio)</th>
                        </tr>
                      </thead>
                      <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0">
                        <tr>
                          <td className="py-1.5 pr-3">Diagrama de trabajo</td>
                          <td className="py-1.5 pr-3"><code>use_diagram</code></td>
                          <td className="py-1.5"><code>use_diagram</code> o <code>--diagram &lt;id&gt;</code></td>
                        </tr>
                        <tr>
                          <td className="py-1.5 pr-3">Proyecto destino</td>
                          <td className="py-1.5 pr-3"><code>use_project</code></td>
                          <td className="py-1.5"><code>--project &quot;&lt;nombre&gt;&quot;</code></td>
                        </tr>
                        <tr>
                          <td className="py-1.5 pr-3">Workspace</td>
                          <td className="py-1.5 pr-3">fijo (datos de la app)</td>
                          <td className="py-1.5"><code>PROCESSFLOW_WORKSPACE</code></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Conectado por HTTP, el bloque del cliente sólo lleva la URL: <b>no hay argumentos que pasarle
                    al servidor</b>. Se fija desde la conversación con <code>use_diagram</code> y{" "}
                    <code>use_project</code>, y queda guardado (sobrevive reinicios). Sin fijar nada,{" "}
                    <code>export_to_app</code> actualiza el proyecto que tengas <b>abierto</b>.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Con el repo por stdio también podés dejarlo escrito en <code>.mcp.json</code>:
                  </p>
                  <CodeBlock code={MCP_STDIO_CONFIG_JSON} />
                  <p className="text-xs text-muted-foreground">
                    Precedencia, de más fuerte a más débil: lo que dice <b>la llamada</b> →{" "}
                    <code>use_diagram</code>/<code>use_project</code> → la configuración del servidor → el único
                    diagrama que haya, o el proyecto abierto.
                  </p>
                </CardContent>
              </Card>
            </section>

            {/* Prompt de ejemplo */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Terminal className="w-5 h-5" /> Prompt de ejemplo
                </CardTitle>
                <CardDescription>
                  Pégalo en tu agente apuntando a tus propios documentos. Si trabajas con el
                  repo, también existe el skill <code>{HARNESSES[harness].invocar("disenar-diagrama")}</code> (instalalo con{" "}
                  <code>install_skill</code>) que guía todo el flujo automáticamente:
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CodeBlock code={EXAMPLE_PROMPT} />
              </CardContent>
              </Card>
            </section>

            {/* Flujo de trabajo + traer al lienzo */}
            <section id="flujo" className="scroll-mt-4 space-y-6">
              <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Workflow className="w-5 h-5" /> Flujo de trabajo
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {STEPS.map((s) => {
                  const Icon = s.icon;
                  return (
                    <div key={s.title} className="flex items-start gap-3">
                      <div className="mt-0.5 rounded-md bg-primary/10 p-2 text-primary shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-sm">{s.title}</div>
                        <p className="text-sm text-muted-foreground">{s.body}</p>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Importar */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileUp className="w-5 h-5" /> Traer el diseño al lienzo
                </CardTitle>
                <CardDescription>
                  Con el <b>servidor de la app activo</b>, <code>export_to_app</code> carga el diagrama
                  directo al lienzo como proyecto nuevo — verás la app traerse al frente con el diseño.
                  En modo stdio (repo), genera un <code>.json</code> que cargas con <b>«Importar diagrama»</b>{" "}
                  o arrastrándolo a la pantalla de bienvenida.
                </CardDescription>
              </CardHeader>
              </Card>
            </section>

            {/* Herramientas de referencia */}
            <section id="herramientas" className="scroll-mt-4">
              <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wrench className="w-5 h-5" /> Herramientas disponibles
              </CardTitle>
              <CardDescription>
                El agente las llama solo; esta lista es de referencia.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
                {TOOLS.map((t) => (
                  <div key={t.name} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 border-b pb-2">
                    <code className="text-xs bg-muted rounded-md px-1.5 py-0.5 shrink-0 sm:w-44">{t.name}</code>
                    <span className="text-sm text-muted-foreground">{t.desc}</span>
                  </div>
                ))}
              </div>
            </CardContent>
              </Card>
            </section>

            {/* Skill descargable: flujo completo documento → portafolio */}
            <section id="skill" className="scroll-mt-4">
              <SkillDownloadCard harness={harness} />
            </section>

            {/* Playground: probar las herramientas sin cliente externo */}
            <section id="playground" className="scroll-mt-4">
              <McpPlayground />
            </section>
          </div>
        </main>
      </div>
      <Toaster />
    </div>
  );
}
