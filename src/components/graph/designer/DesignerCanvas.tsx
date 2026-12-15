"use client";

import React from "react";
import {
  TerminalSquare,
  Zap,
  User,
  RectangleHorizontal,
  Gavel,
  HardDrive,
  Package,
  Milestone,
  Box,
  FilePlus,
  Crown,
  Fingerprint,
  Gem,
  Cog,
  Archive,
  Factory,
  Layers,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  // Notaciones BPMN / C4 / UML
  Play,
  StopCircle,
  Circle,
  Square,
  Diamond,
  Boxes,
  FileText,
  Container,
  Rows3,
  Component,
  Database,
  Frame,
  SquareDashedBottom,
  BoxSelect,
  Plug,
  List,
  Server,
  Folder,
  // Mapa de Contexto (DDD estratégico)
  ArrowLeftRight,
  ArrowRightToLine,
  Handshake,
  DoorOpen,
  Languages,
  ShieldHalf,
  Share2,
  Unlink,
  HelpCircle,
  // BPMN (eventos y compuertas de decisión)
  Mail,
  Timer,
  AlertTriangle,
  Split,
  GitFork,
  Workflow,
  CircleDot,
  MessageSquare,
  // UML (máquina de estados y actividad)
  ToggleLeft,
  Disc,
  Target,
  History,
  Activity,
  GitBranch,
  Minus,
  X,
  Plus,
  PersonStanding,
  StickyNote,
  Braces,
  Tag,
  Link2,
  Type,
  Smartphone,
  Cpu,
  FileCode2,
  CircleDashed,
  // MER (entidades, relaciones, atributos y modelo relacional)
  Hexagon,
  Cloud,
  Shapes,
  PanelTop,
  Heading,
  MessageCircle,
  Table,
  Table2,
  TableProperties,
  KeyRound,
  KeySquare,
  Network,
  CopyPlus,
  Sigma,
  Triangle,
  Combine,
  Link,
  ShieldCheck,
  Hash,
  // Genéricos del catálogo de iconos de tecnología (spec 025).
  Globe, Lock, Monitor, Users, Bell, Code, BarChart3, Bot, CreditCard, ShoppingCart,
  Map, Camera, Radio, Webhook, ListOrdered, BrainCircuit, Lambda,
} from "lucide-react";
import { iconoDeCatalogo } from "@/lib/icons/catalog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { NOTATION_HELP } from "@/lib/notation-help";
import { cn } from "@/lib/utils";
import {
  estiloBloque,
  estiloHeredado,
  estiloSilueta,
  estiloTextoHtml,
  estiloTextoSvg,
  xSegunAlineacion,
} from "@/lib/element-style";
import { edgeLabelBox } from "@/lib/edge-label";
import { partesDeEtiqueta } from "@/lib/recorrido-pasos";
import { numeroDe, sinNumero } from "@/lib/mcp/numeracion";
import { edgeIsDashed, relationStyle, type EdgeMarker } from "@/lib/edge-relations";
import {
  clampPanelWidth,
  isAtLimit,
  readPanelWidth,
  TOOLBOX_LIMITS,
  TOOLBOX_WIDTH_KEY,
  TOOLBOX_HIDDEN_KEY,
  readToolboxHidden,
  toolboxHiddenValue,
} from "@/lib/panel-size";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  alternarNotacion,
  notacionesDeVista,
  paletaDeNotaciones,
  rotuloDeNotaciones,
  separarNotaciones,
} from "@/lib/multi-notation";
import {
  ALL_ELEMENTS,
  getNotation,
  isBlobContainer,
  isFragmentContainer,
  isLifelineContainer,
  isSwimlaneContainer,
  labelLayoutOfType,
  labelOutsideOf,
  sizeOfType,
  NOTATION_LIST,
  isFreeformType,
  isTableType,
  textStyleOfType,
  bgDeFill,
  DEFAULT_NOTATION_ID,
  type Notation,
  type NotationId,
  type ShapeKind,
} from "@/lib/notations";
import { MIN_PALETTE_QUERY, filtrarPaleta } from "@/lib/palette-search";
import { CANVAS_CHROME } from "@/lib/canvas-chrome";
import {
  CONTAINER_TREATMENT,
  PLANO_CATEGORIES,
  PLANO_CONTAINER,
  SKIN_DEFAULT,
  edgeTreatment,
  nodeTreatment,
  planoEdgeCategory,
  type SkinId,
} from "@/lib/skin";
import { isContainerType, type DesignerNode, type DesignerLink } from "./serialize";
import { FRAGMENT_OPS, GUARDA_X, esOperador, guardaVisible, type FragmentPart } from "@/lib/sequence/fragments";
import {
  clipToShape,
  handleGeom,
  LIFELINE_HEAD,
  linkEndpoints,
  linkGeometry,
  nodeBox,
  shapeForType,
  simplifyPath,
  AGGREGATE_DEFAULT_WIDTH,
  AGGREGATE_DEFAULT_HEIGHT,
} from "./link-geom";
import { TABLE_BOX, tableBoxLayout } from "@/lib/mer/table-box";
import { anchoPorCaracter, partirEnLineas } from "@/lib/text-fit";

/**
 * Las líneas de un nombre ya partido (`partirEnLineas`), centradas en vertical
 * sobre `y`. Un `<text>` de SVG no parte solo: sin esto un nombre largo salía
 * por los costados de su caja (#845). `x` se repite en cada `<tspan>` porque
 * cada línea vuelve al mismo margen.
 */
function lineasSvg(lineas: string[], x: number, altoLinea: number) {
  return lineas.map((l, i) => (
    <tspan key={i} x={x} dy={i === 0 ? -((lineas.length - 1) * altoLinea) / 2 : altoLinea}>
      {l}
    </tspan>
  ));
}

// La geometría vive en `link-geom.ts` (puro y con pruebas); se reexporta para no
// cambiar los imports de quien ya la tomaba de este archivo.
export {
  clipToShape,
  handleGeom,
  LIFELINE_HEAD,
  linkEndpoints,
  linkGeometry,
  nodeBox,
  shapeForType,
  simplifyPath,
  AGGREGATE_DEFAULT_WIDTH,
  AGGREGATE_DEFAULT_HEIGHT,
};

/**
 * Etiqueta de arista: se dibuja suelta sobre la línea, así que su largo es lo que
 * decide si el diagrama se lee o se convierte en una mancha de texto sobre los
 * nodos. Se acota aquí (el texto completo va al tooltip) y `src/lib/mcp/quality`
 * avisa al agente que la escribió para que la acorte en el modelo.
 */
export const EDGE_LABEL_MAX_CHARS = 34;
/** Ancho aproximado de un carácter a `text-2xs font-semibold`, para el halo. */
export const EDGE_LABEL_CHAR_PX = 5.4;
/** Cuánto más ancho es un carácter en la monoespaciada de «Plano» (spec 026). */
const PLANO_CHAR_FACTOR = 1.25;
/**
 * Halo del color del lienzo detrás de la guarda de un fragmento: el marco es
 * transparente y las líneas de vida lo cruzan, así que sin halo la condición
 * quedaba tachada por los ejes punteados.
 */
const HALO_GUARDA = "stroke-canvas [stroke-width:4px] [stroke-linejoin:round]";

/** Radio del círculo de un número de paso: crece con los dígitos (`2.10`). */
function pasoBadgeRadio(numero: string): number {
  return Math.max(9, 3 + numero.length * 3.4);
}

/** Número de paso en un círculo (#846), para mensajes y cajas numeradas. */
function PasoBadge({ numero, cx, cy }: { numero: string; cx: number; cy: number }) {
  return (
    <g className="pointer-events-none select-none">
      <circle cx={cx} cy={cy} r={pasoBadgeRadio(numero)} className="fill-primary stroke-canvas" strokeWidth={2} />
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fill="currentColor"
        className="text-primary-foreground text-2xs font-bold tabular-nums"
      >
        {numero}
      </text>
    </g>
  );
}

export function truncateEdgeLabel(label: string): string {
  const limpio = label.trim();
  return limpio.length > EDGE_LABEL_MAX_CHARS
    ? `${limpio.slice(0, EDGE_LABEL_MAX_CHARS - 1)}…`
    : limpio;
}

// Resolución NOMBRE → componente de icono (notations.ts referencia iconos por string).
const ICON_MAP: Record<string, React.ElementType> = {
  TerminalSquare, Zap, User, RectangleHorizontal, Gavel, HardDrive, Package,
  Milestone, Box, Crown, Fingerprint, Gem, Cog, Archive, Factory, Layers,
  Play, StopCircle, Circle, Square, Diamond, Boxes, FileText, Container, Rows3,
  Component, Database, Frame, SquareDashedBottom, BoxSelect, Plug, List, Server, Folder,
  ArrowLeftRight, ArrowRightToLine, Handshake, DoorOpen, Languages, ShieldHalf, Share2, Unlink,
  Mail, Timer, AlertTriangle, Split, GitFork, Workflow, CircleDot, MessageSquare,
  ToggleLeft, Disc, Target, History, Activity, GitBranch, Minus, X, Plus,
  PersonStanding, StickyNote,
  // UML: clases (tipo de dato, genérico, asociación, estereotipo), componentes
  // y despliegue (puerto, interfaz requerida, artefacto, dispositivo, entorno).
  Braces, Tag, Link2, Type, Smartphone, Cpu, FileCode2, CircleDashed,
  // MER: entidades (fuerte, débil, asociativa), atributos (clave, compuesto,
  // multivaluado, derivado) y modelo relacional (tabla, PK, FK, restricción, índice).
  Table, Table2, TableProperties, KeyRound, KeySquare, Network, CopyPlus, Sigma,
  Triangle, Combine, Link, ShieldCheck, Hash,
  // General: siluetas de dibujo libre (cuadrado, hexágono, nube, marco, lista…).
  Hexagon, Cloud, Shapes, ChevronRight, PanelTop, Heading, MessageCircle,
  // Genéricos del catálogo de iconos de tecnología (spec 025).
  Globe, Lock, Monitor, Users, Bell, Code, BarChart3, Bot, CreditCard, ShoppingCart,
  Map, Camera, Radio, Webhook, ListOrdered, BrainCircuit, Lambda,
};

export const iconForType = (type: string): React.ElementType =>
  ICON_MAP[ALL_ELEMENTS[type]?.icon ?? ""] || FilePlus;

/**
 * Icono de una caja (spec 025): el de TECNOLOGÍA que eligió el usuario si está
 * en el catálogo, si no el del tipo. Un logo de marca (Simple Icons, Devicon)
 * se incrusta como SVG saneado en tiempo de generación; su color de marca sólo
 * se aplica en la skin canónica (en editorial, el CSS lo aplana a tinta). El
 * genérico es un icono de lucide por nombre.
 */
export const IconoDeElemento: React.FC<{
  icono?: string;
  /** Icono del tipo, el de siempre: la caída cuando no hay logo. */
  Fallback: React.ElementType;
  className?: string;
  /** Color de marca activado (skin canónica). */
  conColor?: boolean;
  /**
   * Pastilla clara detrás del LOGO (#643): sobre el relleno oscuro de la caja un
   * logo de marca oscuro (.NET, OpenAI) no se distinguía. `className` dimensiona
   * y posiciona la pastilla; el logo va adentro con un margen.
   */
  fondo?: boolean;
}> = ({ icono, Fallback, className, conColor = true, fondo = false }) => {
  const entrada = iconoDeCatalogo(icono);
  if (!entrada) return <Fallback className={className} />;
  if (entrada.fuente === "lucide") {
    const Generico = ICON_MAP[entrada.lucide ?? ""] ?? Fallback;
    return <Generico className={className} />;
  }
  // Sobre la pastilla clara, un logo sin color propio no puede heredar el color
  // del texto de la caja (claro): sería blanco sobre blanco.
  const color =
    conColor && entrada.color && entrada.fuente !== "devicon"
      ? `#${entrada.color}`
      : fondo && entrada.fuente !== "devicon"
        ? "#18181b"
        : undefined;
  const logo = (
    <svg
      viewBox={entrada.viewBox}
      className={cn("icono-marca", fondo ? "h-[78%] w-[78%]" : className)}
      style={color ? { color } : undefined}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      // El marcado viene del catálogo generado: pasó por `sanearSvg` al
      // generarse Y `fallasDeIcono` lo verifica en el gate (catalog.test.ts).
      // Las dos capas se sostienen juntas: aflojar una exige mirar la otra.
      // No puede llevar hijos React además de `dangerouslySetInnerHTML`.
      dangerouslySetInnerHTML={{ __html: entrada.svg ?? "" }}
    />
  );
  if (!fondo) return logo;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg bg-white/90 ring-1 ring-black/10",
        className
      )}
    >
      {logo}
    </span>
  );
};

/**
 * Color de caída para un tipo que no está en el registro. Sigue la misma regla
 * que el resto de la simbología —relleno oscuro, letra clara— para que un tipo
 * desconocido se vea neutro pero legible, y no como un agujero blanco.
 */
const defaultColor = {
  bg: "fill-muted",
  border: "border-border",
  text: "text-muted-foreground",
};

/**
 * Estados del cambio (estado_comparativo) editables por el usuario: clasifican
 * el elemento en «Elementos Principales» (nuevo / modificado / eliminado…).
 * `dot` colorea la insignia en el lienzo y en el selector del editor.
 */
export const CHANGE_STATES: Array<{
  value: NonNullable<DesignerNode["estado_comparativo"]>;
  label: string;
  dot: string;
  /** Relleno SVG de la insignia en el lienzo ("" = sin insignia). */
  badgeFill: string;
}> = [
  { value: "nuevo", label: "Nuevo", dot: "bg-emerald-500", badgeFill: "fill-emerald-500" },
  { value: "modificado", label: "Modificado", dot: "bg-amber-500", badgeFill: "fill-amber-500" },
  { value: "sin_cambios", label: "Sin cambios", dot: "bg-zinc-300", badgeFill: "" },
  { value: "existente", label: "Existente", dot: "bg-zinc-400", badgeFill: "" },
  { value: "eliminado", label: "Eliminar", dot: "bg-red-500", badgeFill: "fill-red-500" },
];

/** Insignia de estado del nodo: punto de color en la esquina superior derecha. */
const ChangeStateBadge: React.FC<{ estado?: DesignerNode["estado_comparativo"]; x: number }> = ({
  estado,
  x,
}) => {
  const s = CHANGE_STATES.find((c) => c.value === estado);
  if (!s?.badgeFill) return null;
  return (
    <g className="pointer-events-none">
      <title>{s.label}</title>
      <circle cx={x} cy={0} r={5.5} className="fill-white" />
      <circle cx={x} cy={0} r={4} className={s.badgeFill} />
    </g>
  );
};

// Colores derivados del registro GLOBAL de notaciones (cualquier tipo de cualquier grupo).
const colorForType = (
  type: string
): { bg: string; border: string; text: string } => {
  const e = ALL_ELEMENTS[type];
  return e ? { bg: e.bg, border: e.border, text: e.text } : defaultColor;
};

/**
 * Skin con que se dibuja el lienzo (spec 022) y qué elementos son FOCO (los
 * hotspots, por nombre). Lo provee `ComponentDesigner` alrededor del `<svg>`;
 * nodo y arista lo leen. Sin proveedor —la paleta, un test— es la canónica.
 */
export const SkinContext = React.createContext<{ skin: SkinId; focal: ReadonlySet<string> }>({
  skin: SKIN_DEFAULT,
  focal: new Set(),
});

/**
 * Clases con que se pinta un nodo en la skin activa. En la canónica son las del
 * registro; en la editorial, las de su tratamiento (foco si es hotspot,
 * contenedor si agrupa). `dash` sólo viene con tratamiento: el canónico decide
 * el trazo por simbología, no por skin.
 */
function useNodeColor(
  type: string,
  nombre: string,
  notation: NotationId | undefined,
  /** Categoría fijada a mano (sólo la lee «Plano», spec 026). */
  categoria?: string
): { bg: string; border: string; text: string; dash?: string; editorial: boolean; plano: boolean } {
  const { skin, focal } = React.useContext(SkinContext);
  const canon = colorForType(type);
  // `editorial` quiere decir «la skin trata al nodo»: sin sombra, icono
  // monocromo y contorno del tratamiento. Lo cumplen editorial y plano.
  if (skin === "canon") return { ...canon, editorial: false, plano: false };
  const plano = skin === "plano";
  if (isContainerType(type)) return { ...(plano ? PLANO_CONTAINER : CONTAINER_TREATMENT), editorial: true, plano };
  const t = nodeTreatment(skin, notation, type, focal.has(nombre), categoria);
  return t ? { ...t, editorial: true, plano } : { ...canon, editorial: true, plano };
}


/**
 * Dibuja la silueta SVG de un nodo NO contenedor según su forma. `fill` y `stroke`
 * son propiedades heredables en SVG: la className (clases fill y stroke de Tailwind)
 * se aplica al elemento (o al grupo en el cilindro) y los hijos heredan.
 */
export const NodeShape: React.FC<{
  shape: ShapeKind;
  w: number;
  h: number;
  className: string;
  strokeWidth: number;
  /** Símbolo compacto BPMN: círculo/rombo cuadrado centrado (r = h/2). */
  compact?: boolean;
  /**
   * Anillo canónico BPMN para eventos compactos (círculo): "thick" = trazo
   * grueso (Evento de Fin), "double" = doble anillo (Evento Intermedio). Sin
   * valor → anillo simple (Evento de Inicio y demás).
   */
  ring?: "thick" | "double";
  /**
   * Contorno EXTRA que declara la notación (`NotationElement.outline`):
   * "double" repite la figura por dentro (entidad débil, relación
   * identificadora, atributo multivaluado del MER) y "dashed" la puntea
   * (atributo derivado). Se resuelve acá para que valga en cualquier forma.
   */
  outline?: "double" | "dashed";
  /** Estilo inline (p. ej. fill personalizado); prevalece sobre las clases. */
  style?: React.CSSProperties;
}> = ({ shape, w, h, className, strokeWidth, compact, ring, outline, style }) => {
  // Radio del símbolo compacto: la altura del nodo manda (círculo perfecto).
  const r = Math.min(w, h) / 2;
  // Contorno doble: la MISMA figura encogida por dentro, sin relleno, para que
  // se lea la segunda línea. Se resuelve antes del switch: así una forma nueva
  // lo hereda sin tocar este componente.
  if (outline === "double") {
    const inset = 4;
    return (
      <g>
        <NodeShape shape={shape} w={w} h={h} className={className} strokeWidth={strokeWidth} compact={compact} style={style} />
        <g transform={`translate(${inset},${inset})`}>
          <NodeShape
            shape={shape}
            w={w - inset * 2}
            h={h - inset * 2}
            className={className}
            strokeWidth={strokeWidth}
            compact={compact}
            style={{ ...style, fill: "none" }}
          />
        </g>
      </g>
    );
  }
  // Contorno punteado: el atributo derivado no se almacena, y en Chen eso se
  // dice con la línea, no con el color.
  if (outline === "dashed") {
    return (
      <NodeShape
        shape={shape}
        w={w}
        h={h}
        className={className}
        strokeWidth={strokeWidth}
        compact={compact}
        style={{ ...style, strokeDasharray: "5 3" }}
      />
    );
  }
  switch (shape) {
    case "ellipse":
      if (!compact)
        return <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} className={className} strokeWidth={strokeWidth} style={style} />;
      // Evento de Fin: un solo anillo grueso (convención BPMN).
      if (ring === "thick")
        return <circle cx={w / 2} cy={h / 2} r={r} className={className} strokeWidth={strokeWidth + 2.5} style={style} />;
      // Evento Intermedio: doble anillo (el interior sólo traza, sin relleno).
      if (ring === "double")
        return (
          <g>
            <circle cx={w / 2} cy={h / 2} r={r} className={className} strokeWidth={strokeWidth} style={style} />
            <circle cx={w / 2} cy={h / 2} r={r - 4} className={className} strokeWidth={strokeWidth} style={{ ...style, fill: "none" }} />
          </g>
        );
      return <circle cx={w / 2} cy={h / 2} r={r} className={className} strokeWidth={strokeWidth} style={style} />;
    case "diamond": {
      // Compacto: rombo cuadrado centrado; si no, ocupa toda la caja del nodo.
      const hw = compact ? r : w / 2;
      return (
        <polygon
          points={`${w / 2},${h / 2 - (compact ? r : h / 2)} ${w / 2 + hw},${h / 2} ${w / 2},${h / 2 + (compact ? r : h / 2)} ${w / 2 - hw},${h / 2}`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "rect":
      return <rect width={w} height={h} rx={2} className={className} strokeWidth={strokeWidth} style={style} />;
    case "triangle": {
      // Jerarquía ISA del MER: la punta ARRIBA (mira al supertipo) y la base
      // abajo, de donde salen los subtipos.
      const hw = compact ? r : w / 2;
      const hh = compact ? r : h / 2;
      return (
        <polygon
          points={`${w / 2},${h / 2 - hh} ${w / 2 + hw},${h / 2 + hh} ${w / 2 - hw},${h / 2 + hh}`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "cylinder": {
      const e = Math.min(12, h / 4);
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <ellipse cx={w / 2} cy={h - e} rx={w / 2} ry={e} />
          <rect x={0} y={e} width={w} height={h - 2 * e} />
          <ellipse cx={w / 2} cy={e} rx={w / 2} ry={e} />
        </g>
      );
    }
    // --- Siluetas de propósito general (paleta «General») -------------------
    case "hexagon": {
      // El corte de los lados crece con el ancho, pero se topa: en una caja
      // angosta un corte fijo se come la mitad de la figura.
      const i = Math.min(24, w * 0.18);
      return (
        <polygon
          points={`${i},0 ${w - i},0 ${w},${h / 2} ${w - i},${h} ${i},${h} 0,${h / 2}`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "parallelogram": {
      const i = Math.min(28, w * 0.18);
      return (
        <polygon
          points={`${i},0 ${w},0 ${w - i},${h} 0,${h}`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "step": {
      // Cinta de una secuencia: punta a la derecha y la MISMA muesca a la
      // izquierda, para que dos pasos encajen uno con otro.
      const i = Math.min(24, w * 0.16);
      return (
        <polygon
          points={`0,0 ${w - i},0 ${w},${h / 2} ${w - i},${h} 0,${h} ${i},${h / 2}`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "cloud": {
      // Nube en cinco lóbulos, definida en una caja 100×60 y ESCALADA a la del
      // nodo: escrita con las medidas reales, cada tamaño necesitaba su path.
      const d =
        "M25,50 C10,50 5,40 12,32 C6,22 16,12 27,16 C31,6 46,4 53,13 C64,6 78,12 76,24 C90,26 92,44 78,50 Z";
      return (
        <g transform={`scale(${w / 100},${h / 60})`} className={className} strokeWidth={strokeWidth} style={style}>
          <path d={d} vectorEffect="non-scaling-stroke" />
        </g>
      );
    }
    case "cube": {
      // Perspectiva: cara frontal + tapa + costado. La profundidad se topa para
      // que en una caja chica el cubo siga teniendo cara.
      const d = Math.min(20, w * 0.14, h * 0.28);
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <rect x={0} y={d} width={w - d} height={h - d} />
          <path d={`M0,${d} L${d},0 L${w},0 L${w - d},${d} Z`} />
          <path d={`M${w - d},${d} L${w},0 L${w},${h - d} L${w - d},${h} Z`} />
        </g>
      );
    }
    case "document": {
      // Hoja con el borde inferior ondulado (informe, impreso).
      const o = Math.min(14, h * 0.18);
      return (
        <path
          d={`M0,0 H${w} V${h - o} C${w * 0.75},${h} ${w * 0.25},${h - o * 2} 0,${h - o} Z`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "note": {
      // Esquina doblada: la silueta y el pliegue son dos trazos, y el pliegue va
      // sin relleno para que se lea como doblez y no como recorte.
      const f = Math.min(22, w * 0.16, h * 0.3);
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <path d={`M0,0 H${w - f} L${w},${f} V${h} H0 Z`} />
          <path d={`M${w - f},0 V${f} H${w}`} style={{ fill: "none" }} />
        </g>
      );
    }
    case "callout": {
      // Globo rectangular: la cola sale de abajo a la izquierda, que es como se
      // dibuja cuando el globo está sobre lo que comenta.
      const t = Math.min(16, h * 0.22);
      const x = Math.min(46, w * 0.3);
      return (
        <path
          d={`M4,0 H${w - 4} Q${w},0 ${w},4 V${h - t - 4} Q${w},${h - t} ${w - 4},${h - t} H${x} L${x - 12},${h} L${x - 10},${h - t} H4 Q0,${h - t} 0,${h - t - 4} V4 Q0,0 4,0 Z`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "callout-oval": {
      const t = Math.min(16, h * 0.22);
      const rx = w / 2;
      const ry = (h - t) / 2;
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <ellipse cx={rx} cy={ry} rx={rx} ry={ry} />
          {/* La cola se dibuja pegada al óvalo y con su mismo relleno. */}
          <path d={`M${rx - 14},${h - t - 4} L${rx - 22},${h} L${rx + 4},${h - t - 2} Z`} />
        </g>
      );
    }
    case "semicircle":
      return (
        <path
          d={`M0,${h} A${w / 2},${h} 0 0 1 ${w},${h} Z`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    case "dshape": {
      // Rectángulo con el lado derecho redondeado del todo (forma «D»).
      const r = Math.min(w * 0.45, h / 2);
      return (
        <path
          d={`M0,0 H${w - r} A${r},${h / 2} 0 0 1 ${w - r},${h} H0 Z`}
          className={className}
          strokeWidth={strokeWidth}
          style={style}
        />
      );
    }
    case "process": {
      // Rectángulo con dos barras verticales: el «proceso predefinido» de los
      // diagramas de flujo. Las barras van sin relleno (son sólo líneas).
      const b = Math.min(14, w * 0.1);
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <rect width={w} height={h} />
          <path d={`M${b},0 V${h} M${w - b},0 V${h}`} style={{ fill: "none" }} />
        </g>
      );
    }
    case "frame":
    case "list": {
      // Marco con banda de título; la lista agrega las filas. Las líneas van sin
      // relleno para que la banda no tape lo que se escribe dentro.
      const banda = Math.min(22, h * 0.22);
      const filas = shape === "list" ? [0.45, 0.62, 0.79] : [];
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <rect width={w} height={h} />
          <path
            d={[`M0,${banda} H${w}`, ...filas.map((f) => `M0,${h * f} H${w}`)].join(" ")}
            style={{ fill: "none" }}
          />
        </g>
      );
    }
    case "person": {
      // Figura de palitos: cabeza rellena y cuerpo de líneas. El cuerpo va sin
      // relleno o los brazos y las piernas se dibujarían como una mancha.
      const cx = w / 2;
      const cabeza = Math.min(w, h) * 0.16;
      const hombros = cabeza * 2.6;
      const cadera = h * 0.62;
      const brazo = Math.min(w / 2 - 2, cabeza * 2.2);
      return (
        <g className={className} strokeWidth={strokeWidth} style={style}>
          <circle cx={cx} cy={cabeza + 2} r={cabeza} />
          <path
            d={[
              `M${cx},${cabeza * 2 + 2} V${cadera}`,
              `M${cx - brazo},${hombros} H${cx + brazo}`,
              `M${cx},${cadera} L${cx - brazo * 0.8},${h}`,
              `M${cx},${cadera} L${cx + brazo * 0.8},${h}`,
            ].join(" ")}
            style={{ fill: "none" }}
          />
        </g>
      );
    }
    case "text":
      // Rótulo suelto: NO hay silueta. El rectángulo transparente existe sólo
      // para poder agarrar el nodo con el mouse (sin él, el texto se arrastra
      // pero el hueco entre letras no responde al clic).
      return (
        <rect
          width={w}
          height={h}
          className="fill-transparent stroke-transparent"
          strokeWidth={strokeWidth}
        />
      );
    default:
      return <rect width={w} height={h} rx={8} className={className} strokeWidth={strokeWidth} style={style} />;
  }
};

// =============================================================================
// Toolbox — paleta de elementos, agrupada en secciones colapsables
// =============================================================================

const PaletteItem: React.FC<{
  type: string;
  onDragStart: (e: React.DragEvent, item: any) => void;
  onHelp: (type: string) => void;
}> = ({ type, onDragStart, onHelp }) => {
  const isContainer = isContainerType(type);
  const Icon = iconForType(type);
  const color = colorForType(type);
  const item = { tipo_elemento: type, nombre: type };
  const hasHelp = !!NOTATION_HELP[type];
  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, item)}
      className={cn(
        // Tile vertical: en la rejilla de dos columnas el nombre necesita el ancho
        // entero de la celda; el «?» va en la esquina para no robárselo.
        "relative flex min-w-0 flex-col items-center gap-1 px-1.5 pb-1.5 pt-2.5 border rounded-md shadow-xs cursor-grab active:cursor-grabbing transition-all",
        // `bg` es `fill-*` (SVG del lienzo); en el chip HTML lo traducimos a `bg-*`
        // para que el chip se vea como se verá el nodo: mismo relleno, mismo texto.
        bgDeFill(color.bg),
        color.border,
        // El chip lleva el MISMO texto que el nodo: con la app oscura, su fondo y
        // el del nodo son el mismo, y un tono pensado para fondo blanco quedaba
        // negro sobre negro.
        color.text,
        // El chip anticipa la simbología: frontera lógica = punteado; swimlane
        // BPMN = línea continua (como se dibujará en el lienzo).
        isContainer && "font-semibold",
        isContainer && !isSwimlaneContainer(type) && "border-dashed"
      )}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {/* Hasta dos líneas y luego se corta; title = tooltip con el nombre
          completo (los largos como "Servicio de Host Abierto (OHS)"). */}
      <span className="line-clamp-2 w-full break-words text-center text-2xs font-semibold leading-tight" title={type}>
        {type}
      </span>
      {hasHelp && (
        <button
          type="button"
          // No arrastrable: evita iniciar drag al pulsar el "?".
          draggable={false}
          onDragStart={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onHelp(type);
          }}
          title={`¿Qué es "${type}"?`}
          className="absolute right-0.5 top-0.5 rounded-full p-0.5 opacity-50 hover:opacity-100 hover:bg-black/10"
        >
          <HelpCircle className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

/** Paleta de las notaciones de la vista: la principal más las sumadas. */
export const Toolbox: React.FC<{
  notation?: NotationId;
  /** Notaciones sumadas a la principal (vista multinotación). */
  notacionesExtra?: NotationId[];
  /** Si se pasa, muestra el selector (multiselección) encima de la paleta. */
  onNotacionesChange?: (principal: NotationId, extras: NotationId[] | undefined) => void;
}> = ({ notation, notacionesExtra, onNotacionesChange }) => {
  // Todas las secciones abiertas por defecto; se guarda el set de colapsadas.
  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>({});
  // Elemento cuya ayuda (modal) está abierta.
  const [helpType, setHelpType] = React.useState<string | null>(null);
  // Texto del buscador de elementos (UML tiene decenas de tipos en 5 grupos).
  const [query, setQuery] = React.useState("");
  const buscadorRef = React.useRef<HTMLInputElement | null>(null);
  const notationId = notation ?? DEFAULT_NOTATION_ID;
  const active: Notation = getNotation(notationId);
  const help = helpType ? NOTATION_HELP[helpType] : null;
  // Lista efectiva (principal primero). La combinación la decide
  // `src/lib/multi-notation.ts`; acá sólo se dibuja.
  const notaciones = React.useMemo(
    () => notacionesDeVista(notationId, notacionesExtra),
    [notationId, notacionesExtra]
  );
  const claveNotaciones = notaciones.join("+");
  const varias = notaciones.length > 1;
  const gruposBase = React.useMemo(() => paletaDeNotaciones(notaciones), [notaciones]);

  // El filtro lo decide `src/lib/palette-search.ts`; acá sólo se dibuja.
  const { grupos, total, filtrando } = React.useMemo(
    () => filtrarPaleta(gruposBase, query),
    [gruposBase, query]
  );

  // Cambiar de notación limpia la búsqueda: un texto que filtraba UML deja la
  // paleta de BPMN vacía y parece que la notación no tiene elementos.
  React.useEffect(() => {
    setQuery("");
  }, [claveNotaciones]);

  const alternar = (id: NotationId) => {
    if (!onNotacionesChange) return;
    const { principal, extras } = separarNotaciones(alternarNotacion(notaciones, id));
    onNotacionesChange(principal, extras);
  };

  // Ancho flexible pero con topes (src/lib/panel-size.ts): la paleta se adapta a
  // nombres largos sin comerse el lienzo. Se recuerda entre sesiones.
  const [width, setWidth] = React.useState(TOOLBOX_LIMITS.default);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const [resizing, setResizing] = React.useState(false);
  // Oculta: cuando el trabajo es leer o reacomodar el lienzo, hasta el ancho
  // mínimo de la paleta es lienzo perdido (#255). El ancho elegido se conserva
  // aparte, así que al volver a mostrarla vuelve al que tenía.
  const [hidden, setHidden] = React.useState(false);

  React.useEffect(() => {
    try {
      setWidth(readPanelWidth(localStorage.getItem(TOOLBOX_WIDTH_KEY), TOOLBOX_LIMITS));
      setHidden(readToolboxHidden(localStorage.getItem(TOOLBOX_HIDDEN_KEY)));
    } catch {
      /* sin localStorage: se queda con el default */
    }
  }, []);

  const aplicarOculta = React.useCallback((v: boolean) => {
    setHidden(v);
    try {
      const guardar = toolboxHiddenValue(v);
      if (guardar === null) localStorage.removeItem(TOOLBOX_HIDDEN_KEY);
      else localStorage.setItem(TOOLBOX_HIDDEN_KEY, guardar);
    } catch {
      /* ignore quota */
    }
  }, []);

  const aplicarAncho = React.useCallback((px: number) => {
    const w = clampPanelWidth(px, TOOLBOX_LIMITS);
    setWidth(w);
    try {
      localStorage.setItem(TOOLBOX_WIDTH_KEY, String(w));
    } catch {
      /* ignore quota */
    }
  }, []);

  // El arrastre se escucha en `window`: si el puntero se sale del tirador (y con
  // los topes se sale seguro), el gesto tiene que seguir vivo.
  React.useEffect(() => {
    if (!resizing) return;
    const izquierda = panelRef.current?.getBoundingClientRect().left ?? 0;
    const mover = (e: MouseEvent) => aplicarAncho(e.clientX - izquierda);
    const soltar = () => setResizing(false);
    window.addEventListener("mousemove", mover);
    window.addEventListener("mouseup", soltar);
    return () => {
      window.removeEventListener("mousemove", mover);
      window.removeEventListener("mouseup", soltar);
    };
  }, [resizing, aplicarAncho]);

  const limite = isAtLimit(width, TOOLBOX_LIMITS);

  const handleDragStart = (e: React.DragEvent, item: any) => {
    e.dataTransfer.setData("application/json", JSON.stringify(item));
    e.dataTransfer.effectAllowed = "copy";
  };

  const toggle = (label: string) =>
    setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }));

  // Oculta: queda un riel angosto con el único botón que la trae de vuelta. No
  // se desmonta a un ancho 0 porque entonces no habría de dónde reabrirla, y el
  // tirador de ancho NO se renderiza acá: no hay ancho que arrastrar.
  if (hidden) {
    return (
      <div className="relative flex w-9 shrink-0 flex-col items-center border-r bg-background pt-3 shadow-lg z-10">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Mostrar la paleta de elementos"
          onClick={() => aplicarOculta(false)}
        >
          <PanelLeftOpen className="h-4 w-4" />
          <span className="sr-only">Mostrar la paleta de elementos</span>
        </Button>
      </div>
    );
  }

  return (
    // El scroll vive en el hijo: así el tirador queda fijo al borde y no se va
    // con el contenido al bajar por la paleta.
    <div
      ref={panelRef}
      style={{ width }}
      className={cn(
        "relative shrink-0 flex flex-col bg-background shadow-lg z-10 border-r",
        resizing && "select-none"
      )}
    >
      {/* Tirador de ancho. Doble clic vuelve al ancho por defecto; con foco,
          las flechas mueven de a 16 px (y de a 1 con Shift). */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Ancho de la paleta"
        aria-valuenow={width}
        aria-valuemin={TOOLBOX_LIMITS.min}
        aria-valuemax={TOOLBOX_LIMITS.max}
        tabIndex={0}
        title={
          limite === "min"
            ? "Ancho mínimo alcanzado"
            : limite === "max"
              ? "Ancho máximo alcanzado"
              : "Arrastrar para cambiar el ancho · doble clic para restablecer"
        }
        onMouseDown={(e) => {
          e.preventDefault();
          setResizing(true);
        }}
        onDoubleClick={() => aplicarAncho(TOOLBOX_LIMITS.default)}
        onKeyDown={(e) => {
          const paso = e.shiftKey ? 1 : 16;
          if (e.key === "ArrowLeft") aplicarAncho(width - paso);
          else if (e.key === "ArrowRight") aplicarAncho(width + paso);
          else if (e.key === "Home") aplicarAncho(TOOLBOX_LIMITS.min);
          else if (e.key === "End") aplicarAncho(TOOLBOX_LIMITS.max);
          else return;
          e.preventDefault();
        }}
        className={cn(
          "absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize transition-colors",
          "hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-hidden",
          resizing && "bg-primary/60",
          // Pegado a un tope: el cursor lo dice antes de que el usuario insista.
          limite === "min" && "cursor-e-resize",
          limite === "max" && "cursor-w-resize"
        )}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mb-2 flex items-center justify-between gap-1 px-1">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase">
            Elementos
          </h3>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            title="Ocultar la paleta de elementos"
            onClick={() => aplicarOculta(true)}
          >
            <PanelLeftClose className="h-4 w-4" />
            <span className="sr-only">Ocultar la paleta de elementos</span>
          </Button>
        </div>

        {/* Selector de notaciones (multiselección): la primera marcada es la
            principal —la que leen la IA y la validación—; las demás suman su
            paleta. El menú queda abierto al marcar para poder elegir varias. */}
        {onNotacionesChange && (
          <div className="mb-3 flex items-center gap-1.5 px-1">
            <Layers className="h-4 w-4 shrink-0 text-muted-foreground" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-8 flex-1 justify-between px-2.5 font-normal"
                  title={`Notaciones de esta vista: ${notaciones.map((n) => getNotation(n).label).join(", ")}`}
                >
                  <span className="truncate">{rotuloDeNotaciones(notaciones)}</span>
                  <ChevronDown className="opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[--radix-dropdown-menu-trigger-width] min-w-56">
                <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">
                  Marcá una o varias · la primera es la principal
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {NOTATION_LIST.map((n) => {
                  const marcada = notaciones.includes(n.id);
                  return (
                    <DropdownMenuCheckboxItem
                      key={n.id}
                      checked={marcada}
                      // La última marcada no se puede quitar: sin notación no hay paleta.
                      disabled={marcada && notaciones.length === 1}
                      onSelect={(e) => e.preventDefault()}
                      onCheckedChange={() => alternar(n.id)}
                      className="text-xs"
                    >
                      <span className="flex-1">{n.label}</span>
                      {varias && n.id === notaciones[0] && (
                        <span className="ml-2 text-2xs text-muted-foreground">principal</span>
                      )}
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        <p className="text-xs text-muted-foreground mb-3 px-1">
          {varias
            ? `Elementos de ${notaciones.map((n) => getNotation(n).label).join(" + ")}.`
            : active.description}{" "}
          Arrastra al lienzo; los contenedores (borde discontinuo) agrupan los
          nodos que coloques dentro.
        </p>

        {/* Buscador: filtra por nombre del tipo, etiqueta del grupo y texto de
            ayuda, así que sirve tanto para «interfaz» como para «base de datos». */}
        <div className="relative mb-3 px-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={buscadorRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
            placeholder={`Buscar elemento (${rotuloDeNotaciones(notaciones)})`}
            aria-label="Buscar elemento en la paleta"
            className="h-8 pl-8 pr-7 text-xs"
          />
          {query && (
            <button
              type="button"
              title="Limpiar la búsqueda"
              onClick={() => {
                setQuery("");
                buscadorRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
              <span className="sr-only">Limpiar la búsqueda</span>
            </button>
          )}
        </div>

        {/* Con una sola letra el filtro no corre (MIN_PALETTE_QUERY): se dice,
            en vez de dejar al usuario creyendo que el buscador no responde. */}
        {!filtrando && query.trim().length > 0 && (
          <p className="mb-2 px-1 text-2xs text-muted-foreground">
            Escribí al menos {MIN_PALETTE_QUERY} caracteres para filtrar.
          </p>
        )}
        {filtrando && (
          <p className="mb-2 px-1 text-2xs text-muted-foreground" aria-live="polite">
            {total === 0
              ? "Ningún elemento coincide"
              : `${total} ${total === 1 ? "elemento" : "elementos"} coinciden`}
          </p>
        )}

        <div className="space-y-3">
          {grupos.map((group) => {
            // Buscando, los grupos se abren: un resultado dentro de una sección
            // colapsada es un resultado que no se ve.
            const isOpen = filtrando || !collapsed[group.label];
            return (
              <div key={group.label}>
                <button
                  type="button"
                  onClick={() => toggle(group.label)}
                  className="flex w-full items-center gap-1 px-1 py-1 text-xs font-bold uppercase tracking-wide text-muted-foreground hover:text-foreground"
                >
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">{group.label}</span>
                  <span className="ml-auto text-2xs font-medium text-muted-foreground/70">
                    {group.types.length}
                  </span>
                </button>
                {isOpen && (
                  // Dos columnas: con una sola, las notaciones con muchos tipos
                  // (UML, BPMN) obligaban a desplazarse para ver el grupo entero.
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {group.types.map((type) => (
                      <PaletteItem
                        key={type}
                        type={type}
                        onDragStart={handleDragStart}
                        onHelp={setHelpType}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {filtrando && total === 0 && (
            <p className="px-1 py-4 text-xs text-muted-foreground">
              Nada en <span className="font-semibold">{rotuloDeNotaciones(notaciones)}</span> coincide con «
              {query.trim()}». Probá con otro término o cambiá el grupo de
              componentes.
            </p>
          )}
        </div>
      </div>

      {/* Modal de ayuda por elemento: explicación + ejemplo */}
      <Dialog open={!!helpType} onOpenChange={(o) => !o && setHelpType(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {helpType && React.createElement(iconForType(helpType), { className: "w-5 h-5 shrink-0" })}
              {helpType}
            </DialogTitle>
            {help && <DialogDescription className="pt-2 text-sm leading-relaxed">{help.description}</DialogDescription>}
          </DialogHeader>
          {help && (
            <div className="rounded-md border bg-muted/40 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                Ejemplo
              </p>
              <p className="text-sm leading-relaxed">{help.example}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

// =============================================================================
// Nodo del lienzo (SVG)
// =============================================================================

interface NodeComponentProps {
  node: DesignerNode;
  /**
   * Notación de la vista. Hace falta porque hay tipos con el mismo nombre en dos
   * notaciones ("Sistema Externo" en DDD y en C4) que se dibujan distinto.
   */
  notation?: NotationId;
  isSelected: boolean;
  /**
   * Emparentado con la selección: hay una arista entre este nodo y algo
   * seleccionado (#256). Se dibuja distinto del seleccionado —el azul de
   * selección no se comparte— para que se lea «con esto habla», no «esto
   * también está elegido».
   */
  isRelated?: boolean;
  /**
   * Operandos ya resueltos del fragmento (rango derivado de la geometría). Se
   * reciben calculados: el nodo no sabe qué mensajes hay, y calcularlo acá
   * obligaría a pasarle el diagrama entero.
   */
  fragmentParts?: FragmentPart[];
  onMouseDown?: (e: React.MouseEvent) => void;
  onResizeMouseDown?: (e: React.MouseEvent) => void;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  /**
   * Doble clic sobre el TEXTO del nombre o de la descripción (#643): se edita
   * ahí mismo en vez de abrir la ficha. `editandoTexto` dice qué campo muestra
   * el editor; `onEditarTexto` recibe el valor nuevo (o `null` si se canceló).
   */
  onPedirEdicion?: (campo: CampoEnLienzo) => void;
  editandoTexto?: CampoEnLienzo | null;
  onEditarTexto?: (campo: CampoEnLienzo, valor: string | null) => void;
  /** Clic derecho sobre el elemento: abre el menú contextual del lienzo. */
  onContextMenu?: (e: React.MouseEvent) => void;
  /** Una conexión está en curso (origen ya elegido); todos los nodos actúan como posible destino. */
  connecting?: boolean;
  /** Arrancar una conexión arrastrando desde un puerto de este nodo. */
  onStartConnect?: (e: React.MouseEvent) => void;
  /** Soltar el arrastre sobre este nodo para completar la conexión. */
  onFinishConnect?: () => void;
  /** Si el nodo embebe una vista (subproceso), abrir esa vista. */
  onOpenSubView?: () => void;
  /** Al pasar el ratón: muestra la ficha flotante con nombre/tipo/descripción. */
  onHover?: (e: React.MouseEvent) => void;
  /** Al salir del nodo: oculta la ficha. */
  onHoverEnd?: () => void;
}

// Marca de subproceso (estilo BPMN "call activity"): cuadro con [+] centrado en
// el borde inferior. Al pulsarlo se entra a la vista embebida. Detiene la
// propagación para no arrastrar/seleccionar/editar el nodo al hacer clic.
const SubProcessMarker: React.FC<{ cx: number; y: number; onOpen: () => void }> = ({
  cx,
  y,
  onOpen,
}) => (
  <g
    className="cursor-pointer"
    onMouseDown={(e) => e.stopPropagation()}
    onDoubleClick={(e) => e.stopPropagation()}
    onClick={(e) => {
      e.stopPropagation();
      onOpen();
    }}
  >
    <title>Abrir subproceso</title>
    <rect
      x={cx - 9}
      y={y}
      width={18}
      height={14}
      rx={2}
      className="fill-white dark:fill-zinc-800 stroke-gray-400 dark:stroke-zinc-500 transition-colors hover:fill-blue-50 dark:hover:fill-blue-950 hover:stroke-blue-500"
      strokeWidth={1.5}
    />
    <line x1={cx} y1={y + 3} x2={cx} y2={y + 11} className="stroke-gray-600" strokeWidth={1.5} />
    <line x1={cx - 4} y1={y + 7} x2={cx + 4} y2={y + 7} className="stroke-gray-600" strokeWidth={1.5} />
  </g>
);

/**
 * Marca de MATERIAL ADJUNTO (feature 016). Mismo lenguaje visual que el
 * marcador de subproceso —chapita apoyada sobre el borde— porque dice lo mismo:
 * esta caja tiene algo más adentro de lo que se ve. No es clicable: el material
 * se lee en la ficha, y un segundo gesto sobre el lienzo sería ruido.
 */
const AdjuntosMarker: React.FC<{ x: number; y: number; cuantos: number }> = ({ x, y, cuantos }) => (
  <g>
    <title>{`${cuantos} adjunto(s): el material con el que se construye`}</title>
    <rect
      x={x - 8}
      y={y}
      width={16}
      height={14}
      rx={2}
      className="fill-white dark:fill-zinc-800 stroke-gray-400 dark:stroke-zinc-500"
      strokeWidth={1.5}
    />
    {/* Clip: un trazo en U invertida, la forma universal del adjunto. */}
    <path
      d={`M ${x - 2.5} ${y + 10.5} L ${x - 2.5} ${y + 4.5} a 2.5 2.5 0 0 1 5 0 L ${x + 2.5} ${y + 10}`}
      className="fill-none stroke-gray-600 dark:stroke-zinc-300"
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </g>
);

// Puertos de conexión (4 lados). Aparecen al pasar el ratón sobre el nodo y
// permiten arrastrar para crear un enlace, al estilo de React Flow / Figma.
const ConnectPorts: React.FC<{
  w: number;
  h: number;
  connecting: boolean;
  onStartConnect?: (e: React.MouseEvent) => void;
  /** Para símbolos compactos: acerca los puertos laterales al borde del círculo/rombo. */
  sideInset?: number;
}> = ({ w, h, connecting, onStartConnect, sideInset = 0 }) => {
  if (!onStartConnect) return null;
  const ports = [
    { x: w / 2, y: 0 },
    { x: w - sideInset, y: h / 2 },
    { x: w / 2, y: h },
    { x: sideInset, y: h / 2 },
  ];
  return (
    <g
      className={cn(
        "transition-opacity",
        // Mientras se conecta, ocultamos los puertos: el nodo entero es destino.
        connecting ? "opacity-0 pointer-events-none" : "opacity-0 group-hover:opacity-100"
      )}
    >
      {ports.map((p, i) => (
        <g key={i} onMouseDown={onStartConnect} className="cursor-crosshair">
          {/* Área de impacto ampliada (invisible) para facilitar el agarre. */}
          <circle cx={p.x} cy={p.y} r={11} className="fill-transparent" />
          <circle
            cx={p.x}
            cy={p.y}
            r={6}
            className="fill-blue-500 stroke-white transition-all hover:fill-blue-600"
            strokeWidth={2}
          />
        </g>
      ))}
    </g>
  );
};

/**
 * Silueta de un CONTENEDOR: elipse en los blob (mapa de conceptos), rectángulo
 * en el resto. Vive a nivel de módulo a propósito: definida dentro del render,
 * cada pasada crearía un tipo de componente distinto y React desmontaría la
 * figura —perdiendo sus transiciones justo al arrastrar o seleccionar—.
 */
const ContainerShape: React.FC<{
  blob: boolean;
  width: number;
  height: number;
  radius: number;
  strokeDash?: string;
  className: string;
  strokeWidth: number;
  style?: React.CSSProperties;
}> = ({ blob, width, height, radius, strokeDash, className, strokeWidth, style }) =>
  blob ? (
    <ellipse
      cx={width / 2}
      cy={height / 2}
      rx={width / 2}
      ry={height / 2}
      className={className}
      strokeWidth={strokeWidth}
      strokeDasharray={strokeDash}
      style={style}
    />
  ) : (
    <rect
      width={width}
      height={height}
      rx={radius}
      className={className}
      strokeWidth={strokeWidth}
      strokeDasharray={strokeDash}
      style={style}
    />
  );

/** Texto de una caja que se edita directamente en el lienzo (#643). */
export type CampoEnLienzo = "nombre" | "descripcion";

/**
 * Editor de texto sobre el lienzo (#643): un campo encima de la caja. Enter o
 * salir del campo guarda; Esc cancela. En la DESCRIPCIÓN, Shift+Enter es salto
 * de línea y el cuadro crece con el texto (la caja la muestra recortada). Las
 * teclas no llegan al lienzo —Supr borraría la caja mientras se escribe—.
 */
const EditorEnLienzo: React.FC<{
  campo: CampoEnLienzo;
  w: number;
  h: number;
  valor: string;
  onTerminar: (valor: string | null) => void;
}> = ({ campo, w, h, valor, onTerminar }) => {
  const [texto, setTexto] = React.useState(valor);
  // Enter guarda y el campo se desmonta, lo que dispara `blur`: sin esta marca
  // se guardaría dos veces (o se guardaría después de un Esc).
  const terminado = React.useRef(false);
  const terminar = (nombre: string | null) => {
    if (terminado.current) return;
    terminado.current = true;
    onTerminar(nombre);
  };
  return (
    <foreignObject
      x={0}
      y={0}
      width={w}
      height={h}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {campo === "nombre" ? (
        <div className="flex h-full w-full items-center justify-center p-1.5">
          <input
            autoFocus
            value={texto}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") terminar(texto);
              else if (e.key === "Escape") terminar(null);
            }}
            onBlur={() => terminar(texto)}
            aria-label="Nombre del elemento"
            className="w-full rounded-md border border-primary bg-background px-2 py-1 text-center text-sm font-bold text-foreground shadow-md outline-none"
          />
        </div>
      ) : (
        <div className="h-full w-full p-1">
          <textarea
            autoFocus
            value={texto}
            onFocus={(e) => {
              const t = e.currentTarget;
              t.setSelectionRange(t.value.length, t.value.length);
            }}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                terminar(texto);
              } else if (e.key === "Escape") terminar(null);
            }}
            onBlur={() => terminar(texto)}
            aria-label="Descripción del elemento"
            placeholder="Qué es y qué hace…"
            className="h-full w-full resize-none rounded-md border border-primary bg-background px-2 py-1.5 text-xs leading-snug text-foreground shadow-md outline-none"
          />
        </div>
      )}
    </foreignObject>
  );
};

export const DesignerNodeComponent: React.FC<NodeComponentProps> = ({
  node: nodoCompleto,
  notation,
  isSelected,
  isRelated = false,
  fragmentParts,
  onMouseDown,
  onResizeMouseDown,
  onClick,
  onDoubleClick: abrirFicha,
  onPedirEdicion,
  editandoTexto = null,
  onEditarTexto,
  onContextMenu,
  connecting = false,
  onStartConnect,
  onFinishConnect,
  onOpenSubView,
  onHover,
  onHoverEnd,
}) => {
  // Paso numerado (`2. Aprobar`): el número va en un círculo en la esquina y
  // el nombre se dibuja sin él (#846). Sólo cambia lo que se VE: el editor en
  // el lienzo y el color siguen leyendo el nombre completo, o editar el nombre
  // borraría el número y el color de la caja cambiaría al numerarla.
  const numeroPaso = numeroDe(nodoCompleto.nombre);
  const node = numeroPaso ? { ...nodoCompleto, nombre: sinNumero(nodoCompleto.nombre) } : nodoCompleto;
  // El doble clic sobre el TEXTO del nombre o de la descripción lo edita en el
  // lienzo (#643); en cualquier otra parte de la caja abre la ficha, como
  // siempre. El texto no recibe eventos (`pointer-events-none`: la caja entera
  // se arrastra), así que no sirve mirar `e.target`: se busca la hoja cuyo
  // texto ES ese campo y se mira si el clic cayó dentro de su rectángulo.
  const onDoubleClick = (e: React.MouseEvent) => {
    const raiz = e.currentTarget as Element;
    const sobre = (valor: string | undefined): boolean => {
      const buscado = valor?.trim();
      if (!buscado) return false;
      const hojas = Array.from(raiz.querySelectorAll("p, span, text, div")).filter(
        (el) => el.childElementCount === 0 && el.textContent?.trim() === buscado
      );
      const M = 6;
      return hojas.some((el) => {
        const r = el.getBoundingClientRect();
        return e.clientX >= r.left - M && e.clientX <= r.right + M && e.clientY >= r.top - M && e.clientY <= r.bottom + M;
      });
    };
    const campo: CampoEnLienzo | null = !onPedirEdicion
      ? null
      : sobre(node.nombre)
        ? "nombre"
        : sobre(node.descripcion)
          ? "descripcion"
          : null;
    if (campo) {
      e.stopPropagation();
      onPedirEdicion!(campo);
    } else abrirFicha?.();
  };
  /**
   * El editor del campo en curso. El nombre ocupa la franja `hNombre`; la
   * descripción, la caja entera y al menos 120 px (la caja la muestra recortada
   * y para editarla hay que verla completa).
   */
  const editorEnLienzo = (w: number, hNombre: number) =>
    editandoTexto && onEditarTexto ? (
      <EditorEnLienzo
        campo={editandoTexto}
        w={editandoTexto === "nombre" ? w : Math.max(w, 240)}
        h={editandoTexto === "nombre" ? hNombre : Math.max(hNombre, 120)}
        valor={(editandoTexto === "nombre" ? nodoCompleto.nombre : node.descripcion) ?? ""}
        onTerminar={(v) => onEditarTexto(editandoTexto, v)}
      />
    ) : null;

  const color = useNodeColor(node.tipo_elemento, nodoCompleto.nombre, notation, node.categoria);
  // En editorial no hay sombra (bordes, no sombras) y el contorno propio del
  // tipo (`meta.stroke`) cede ante el del tratamiento.
  const editorial = color.editorial;
  const hasSubView = !!node.viewRef && !!onOpenSubView;
  // El trazo que MANDA sobre el propio del tipo: azul si está seleccionado,
  // ámbar si está emparentado con la selección (#256). Son colores distintos a
  // propósito: el mismo azul haría leer al vecino como seleccionado.
  const trazoResalte = isSelected
    ? "stroke-blue-600"
    : isRelated
      ? "stroke-amber-500"
      : null;
  const Icon = iconForType(node.tipo_elemento);
  const meta = ALL_ELEMENTS[node.tipo_elemento];
  const strokeTipo = editorial ? undefined : meta?.stroke;

  // Sólo completa la conexión en mouseup cuando hay un arrastre activo; en caso
  // contrario dejamos burbujear el evento (p. ej. para cerrar un arrastre de mover).
  const handleMouseUp = (e: React.MouseEvent) => {
    if (connecting && onFinishConnect) {
      e.stopPropagation();
      onFinishConnect();
    }
  };

  const isDeleted = node.estado_comparativo === "eliminado";

  // Estilo elegido por el usuario (`element-style.ts`). Sólo trae las claves que
  // tocó, y aplicarlo EN LÍNEA es lo que le gana a la clase de Tailwind que pone
  // la silueta: lo que no tocó lo sigue decidiendo la notación.
  const estiloTxt = estiloTextoHtml(node.estilo);
  const estiloTxtSvg = estiloTextoSvg(node.estilo);
  const estiloBlq = estiloBloque(node.estilo);
  // Con la caja seleccionada el contorno propio no se aplica: manda el azul de
  // selección (por eso el borde viaja sólo cuando no hay trazo de resalte).
  const estiloForma = {
    ...estiloSilueta(
      node.estilo,
      { color: node.color, borderColor: node.borderColor },
      { conBorde: !trazoResalte }
    ),
    // Trazo discontinuo del tratamiento editorial (opcional, seguridad).
    ...(color.dash ? { strokeDasharray: color.dash } : {}),
  };
  const trazoPropio = estiloForma.stroke;
  // Con un tamaño elegido a mano el recorte por líneas estorba: el usuario sube
  // la letra justo para leer el nombre entero, y el `line-clamp` se lo comía
  // («Cotización emitida…» quedaba en «Cotizac»). Sin tamaño propio, el recorte
  // sigue: es lo que impide que un nombre largo invada al vecino.
  const recorta = !node.estilo?.tamano;

  if (isContainerType(node.tipo_elemento)) {
    const width = node.width || AGGREGATE_DEFAULT_WIDTH;
    const height = node.height || AGGREGATE_DEFAULT_HEIGHT;
    const isContext = node.tipo_elemento === "Contexto Delimitado";
    // Swimlane (Pool/Carril BPMN): línea CONTINUA, esquinas rectas y banda
    // lateral con el nombre rotado — la simbología canónica del participante.
    // El resto de contenedores son fronteras lógicas: marco punteado.
    const swimlane = isSwimlaneContainer(node.tipo_elemento);
    // Blob (mapa de conceptos DDD): elipse punteada, nombre en el borde inferior.
    const blob = isBlobContainer(node.tipo_elemento);
    // Línea de vida (secuencia UML): caja con el nombre ARRIBA y la línea del
    // tiempo bajando punteada por el centro. El marco se mantiene tenue porque
    // además es zona de SOLTAR (las activaciones y notas van dentro).
    const lifeline = isLifelineContainer(node.tipo_elemento);
    const fragmento = isFragmentContainer(node.tipo_elemento);
    const strokeDash = swimlane ? undefined : isContext ? "10 10" : "5 5";
    const radius = swimlane || lifeline || fragmento ? 0 : 12;
    // Operador del fragmento: es lo que dice qué HACE lo que encierra. Un
    // fragmento sin operador se sigue dibujando —no se pierde el trabajo—, pero
    // la pestaña queda vacía y eso es visible, que es lo que se quiere.
    const fragOp = fragmento && esOperador(node.fragmentOp) ? node.fragmentOp : null;
    // La medida la declara `link-geom.ts`: la geometría del mensaje también la
    // necesita, y con el número en dos archivos se desincronizan (#261).
    const HEAD = LIFELINE_HEAD;
    /** Silueta del contenedor: elipse en los blobs, rectángulo en el resto. */
    const BAND = 28; // ancho de la banda del nombre, en coords del lienzo
    // El nombre se parte al ancho que le toca (#845). El tamaño es el que pide
    // el usuario o, sin él, el de la clase que lo dibuja.
    const tamanoNombre = (base: number) => node.estilo?.tamano ?? base;
    const nombreEn = (ancho: number, base: number, maxLineas: number) =>
      partirEnLineas(node.nombre ?? "", ancho, anchoPorCaracter(tamanoNombre(base)), maxLineas);
    return (
      <g
        transform={`translate(${node.x},${node.y})`}
        onMouseDown={onMouseDown}
        onMouseUp={handleMouseUp}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onMouseEnter={onHover}
        onMouseMove={onHover}
        onMouseLeave={onHoverEnd}
        className={cn(
          editorial ? "group" : "group filter-[drop-shadow(0_1px_2px_rgb(0_0_0/0.08))]",
          connecting ? "cursor-crosshair" : onMouseDown ? "cursor-move" : "cursor-pointer",
          // Marcado para eliminar: atenuado (la insignia roja da el motivo).
          isDeleted && "opacity-60"
        )}
      >
        <ContainerShape
          blob={blob}
          width={width}
          height={height}
          radius={radius}
          strokeDash={strokeDash}
          className={cn(
            "stroke-2 transition-all",
            meta?.transparent ? "fill-transparent" : color.bg,
            trazoResalte ?? strokeTipo ?? color.border
          )}
          strokeWidth={isSelected ? 3 : isRelated ? 2.5 : 2}
          // El marco de una línea de vida es ZONA DE SOLTAR, no una caja: se
          // atenúa para que no compita con la cabecera y el eje, que son el
          // participante. Vuelve a verse al seleccionarla o mientras hay un
          // arrastre encima —ahí sí importa saber dónde cae lo que se suelta.
          // Colores personalizados del contenedor: fondo siempre; borde sólo sin selección.
          style={{
            ...estiloForma,
            // Sin seleccionar, invisible del todo (#845): a 0,25 los bordes
            // laterales se leían como dos líneas de vida más junto al eje.
            // Con opacidad 0 sigue recibiendo el puntero, que es lo que la
            // hace zona de soltar.
            ...(lifeline && !isSelected && !connecting ? { opacity: 0 } : {}),
          }}
        />
        {fragmento && (
          /* Pestaña del operador, arriba a la izquierda: es la forma canónica
             de UML. Sin ella un `loop` era un rectángulo con un nombre. */
          <>
            <path
              d={`M0,0 L86,0 L86,16 L74,28 L0,28 Z`}
              className={cn("stroke-2", color.bg, strokeTipo ?? color.border)}
            />
            <text
              x={8}
              y={14}
              dominantBaseline="central"
              fill="currentColor"
              className={cn("text-[11px] font-bold select-none pointer-events-none", color.text)}
            >
              {fragOp ? FRAGMENT_OPS[fragOp].etiqueta : "?"}
            </text>
            {node.nombre && (
              /* La guarda: la condición bajo la que ocurre lo que encierra. */
              <text
                x={GUARDA_X}
                y={14}
                dominantBaseline="central"
                fill="currentColor"
                className={cn("text-[11px] select-none pointer-events-none opacity-80", color.text, HALO_GUARDA)}
                style={{ paintOrder: "stroke" }}
              >
                {guardaVisible(node.nombre, width - GUARDA_X - 8)}
              </text>
            )}
          </>
        )}
        {fragmento && fragmentParts && fragmentParts.length > 1 && (
          /* Divisores entre casos de un `alt`: sin ellos el «si no» no existe
             visualmente y el fragmento parece un solo bloque. */
          <>
            {fragmentParts.slice(1).map((parte, i) => {
              const y = ((i + 1) / fragmentParts.length) * height;
              return (
                <g key={`op-${parte.desde}`}>
                  <line
                    x1={0}
                    y1={y}
                    x2={width}
                    y2={y}
                    strokeDasharray="6 6"
                    strokeWidth={1.5}
                    className={cn(strokeTipo ?? color.border)}
                  />
                  <text
                    x={8}
                    y={y + 12}
                    fill="currentColor"
                    className={cn("text-[11px] select-none pointer-events-none opacity-80", color.text, HALO_GUARDA)}
                    style={{ paintOrder: "stroke" }}
                  >
                    {guardaVisible(parte.guarda, width - 16) || "[…]"}
                  </text>
                </g>
              );
            })}
          </>
        )}
        {lifeline ? (
          // Caja del participante + línea del tiempo. El nombre va DENTRO de la
          // caja: en secuencia se lee de arriba abajo, no por las esquinas.
          <>
            <rect
              x={0}
              y={0}
              width={width}
              height={HEAD}
              className={cn(
                "stroke-2",
                meta?.transparent ? "fill-canvas" : color.bg,
                trazoResalte ?? strokeTipo ?? color.border
              )}
              style={trazoPropio ? { stroke: trazoPropio } : undefined}
            />
            <line
              x1={width / 2}
              y1={HEAD}
              x2={width / 2}
              y2={height}
              strokeDasharray="6 6"
              strokeWidth={2}
              className={cn(trazoResalte ?? strokeTipo ?? color.border)}
              style={trazoPropio ? { stroke: trazoPropio } : undefined}
            />
            <text
              x={xSegunAlineacion(node.estilo, width)}
              y={HEAD / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fill="currentColor"
              className={cn(
                "text-sm font-semibold pointer-events-none select-none",
                color.text,
                isDeleted && "line-through"
              )}
              style={estiloTxtSvg}
            >
              {/* Dos líneas caben en la cabecera; lo que sobra, con «…». */}
              {lineasSvg(
                nombreEn(width - 16, 14, Math.max(1, Math.floor((HEAD - 6) / (tamanoNombre(14) * 1.15)))),
                xSegunAlineacion(node.estilo, width),
                tamanoNombre(14) * 1.15
              )}
            </text>
          </>
        ) : swimlane ? (
          // Banda del participante: línea divisoria + nombre rotado 90° (BPMN).
          <>
            <line
              x1={BAND}
              y1={0}
              x2={BAND}
              y2={height}
              className={cn(trazoResalte ?? strokeTipo ?? color.border)}
              strokeWidth={2}
              style={trazoPropio ? { stroke: trazoPropio } : undefined}
            />
            <text
              // Rotado sobre el centro de la banda; el nombre lee de abajo a arriba.
              transform={`translate(${BAND / 2},${height / 2}) rotate(-90)`}
              textAnchor="middle"
              dominantBaseline="central"
              // En SVG el color del texto es `fill`; sin esto cae a negro.
              fill="currentColor"
              className={cn(
                "text-sm font-semibold pointer-events-none select-none",
                color.text,
                isDeleted && "line-through"
              )}
              style={estiloTxtSvg}
            >
              {/* Rotado, su ancho es el ALTO del carril; la banda da una línea. */}
              {nombreEn(height - 16, 14, 1)[0]}
            </text>
          </>
        ) : fragmento ? (
          // El nombre del fragmento ES su guarda y ya se pinta junto a la
          // pestaña: repetirlo como título grande lo montaba sobre el «alt».
          null
        ) : blob ? (
          // El nombre va DENTRO del borde de abajo: en una elipse las esquinas
          // no existen, y ahí el óvalo ya no tapa a ningún hijo.
          <text
            x={xSegunAlineacion(node.estilo, width)}
            y={height - 14}
            textAnchor="middle"
            fill="currentColor"
            className={cn(
              "text-base font-semibold pointer-events-none select-none",
              color.text,
              isDeleted && "line-through"
            )}
            style={estiloTxtSvg}
          >
            {/* Cerca del borde de abajo la elipse se estrecha: ~60 % del ancho. */}
            {nombreEn(width * 0.6, 16, 1)[0]}
          </text>
        ) : (
          <>
            {node.icono && (
              /* Logo de tecnología del contenedor (spec 025), delante del nombre. */
              <foreignObject x={12} y={10} width={20} height={20} className="pointer-events-none">
                <div className={cn("flex h-5 w-5 items-center justify-center", color.text)}>
                  <IconoDeElemento icono={node.icono} Fallback={Icon} conColor={!editorial} className="h-4 w-4" />
                </div>
              </foreignObject>
            )}
          <text
            // Este nombre nace pegado a la izquierda (no lleva `textAnchor`), así
            // que sólo se recoloca si el usuario eligió una alineación.
            x={
              node.estilo?.alineacion && node.estilo.alineacion !== "izquierda"
                ? xSegunAlineacion(node.estilo, width)
                : node.icono
                  ? 36
                  : 12
            }
            y="24"
            fill="currentColor"
            className={cn(
              "text-lg font-bold pointer-events-none select-none",
              color.text,
              isDeleted && "line-through"
            )}
            style={estiloTxtSvg}
          >
            {/* Una línea: debajo empiezan los hijos. Se descuenta el margen
                izquierdo (con o sin logo) y la insignia de la esquina. */}
            {nombreEn(width - (node.icono ? 36 : 12) - 20, 18, 1)[0]}
          </text>
          </>
        )}
        {numeroPaso && <PasoBadge numero={numeroPaso} cx={0} cy={0} />}
        <ChangeStateBadge estado={node.estado_comparativo} x={width - 2} />
        {editorEnLienzo(width, 34)}
        {onResizeMouseDown && (
          <g onMouseDown={onResizeMouseDown} className="cursor-nwse-resize">
            <rect
              x={width - 12}
              y={height - 12}
              width="12"
              height="12"
              className="fill-transparent"
            />
            <path
              d={`M${width - 10},${height} L${width},${height - 10}`}
              className={cn(trazoResalte ?? strokeTipo ?? (editorial ? color.border : "stroke-gray-400 dark:stroke-zinc-500"))}
              strokeWidth="2"
            />
            <path
              d={`M${width - 6},${height} L${width},${height - 6}`}
              className={cn(trazoResalte ?? strokeTipo ?? (editorial ? color.border : "stroke-gray-400 dark:stroke-zinc-500"))}
              strokeWidth="2"
            />
          </g>
        )}
        {/* Resalte al pasar por encima mientras se conecta (posible destino). */}
        {connecting && (
          <ContainerShape
            blob={blob}
            width={width}
            height={height}
            radius={radius}
            strokeDash={strokeDash}
            className="fill-transparent stroke-blue-400 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity"
            strokeWidth={3}
          />
        )}
        {hasSubView && <SubProcessMarker cx={width / 2} y={height - 18} onOpen={onOpenSubView!} />}
        <ConnectPorts w={width} h={height} connecting={connecting} onStartConnect={onStartConnect} />
      </g>
    );
  }

  // Símbolos compactos (eventos, compuertas, pseudoestados): forma pequeña
  // centrada e icono dentro; el nombre va DEBAJO (convención BPMN). El rombo
  // no compacto tampoco tiene ancho útil en sus vértices → etiqueta fuera.
  const shape = shapeForType(node.tipo_elemento);
  const compact = !!meta?.compact;
  const isTable = isTableType(node.tipo_elemento);
  // Forma de dibujo libre: su tipo ES la silueta (ver `isFreeformType`).
  const libre = isFreeformType(node.tipo_elemento);
  // La caja lleva un LOGO de tecnología (no el icono del tipo): se dibuja más grande.
  const conLogo = !!iconoDeCatalogo(node.icono);
  // En la tarjeta, el logo va al costado salvo en el óvalo (no hay franja recta).
  const logoAlCostado = conLogo && shape !== "ellipse";
  // Anillo BPMN canónico: Fin = grueso, Intermedio = doble; el resto simple.
  const eventRing: "thick" | "double" | undefined =
    node.tipo_elemento === "Evento de Fin"
      ? "thick"
      : node.tipo_elemento === "Evento Intermedio"
        ? "double"
        : undefined;
  // Rombo y triángulo no tienen ancho útil en sus vértices: el nombre va fuera
  // (igual que en los símbolos compactos).
  // La regla vive en el registro (`labelOutsideOf`): decide sobre qué fondo se
  // lee el nombre, y la verificación de contraste mide contra ese mismo fondo.
  const labelOutside = labelOutsideOf({ compact, shape });
  // Tamaño declarado por la notación del tipo (C4 es más grande: su ficha lleva
  // tres líneas); la caja de tabla mide lo que miden sus filas. Lo resuelve
  // `nodeBox`, el mismo que usan el recorte de aristas y el minimapa.
  const { w: nodeW, h: nodeH } = nodeBox(node, notation);
  const sideInset = compact ? (nodeW - nodeH) / 2 : 0;
  // Ficha C4: icono chico arriba a la izquierda, y nombre · descripción · [Tipo].
  // El rótulo suelto («Texto Libre») es TEXTO: la ficha con `[Tipo]` y su
  // descripción convertiría una etiqueta en una tarjeta.
  const detail =
    !labelOutside &&
    shape !== "text" &&
    !libre &&
    // En «Plano» (spec 026) toda caja rectangular es ficha: icono arriba a la
    // izquierda, nombre y descripción, como en la lámina de referencia.
    (labelLayoutOfType(node.tipo_elemento, notation) === "detail" ||
      (color.plano && !compact && (shape === "rect" || shape === "rounded")));

  // CAJA DE TABLA (MER físico): el nombre arriba y un compartimento por
  // estereotipo —«column», «FK», «index», «PK»—. Se dibuja con <text> y no con
  // foreignObject porque son filas de ancho fijo: el texto tiene que alinearse
  // columna a columna, y el HTML dentro del SVG las descuadra al hacer zoom.
  if (isTable) {
    const layout = tableBoxLayout(node.nombre, node.columnas ?? []);
    const trazo = trazoResalte ?? strokeTipo ?? color.border;
    return (
      <g
        transform={`translate(${node.x},${node.y})`}
        onMouseDown={onMouseDown}
        onMouseUp={handleMouseUp}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onMouseEnter={onHover}
        onMouseMove={onHover}
        onMouseLeave={onHoverEnd}
        className={cn(
          editorial ? "group" : "group filter-[drop-shadow(0_1px_2px_rgb(0_0_0/0.12))]",
          connecting ? "cursor-crosshair" : onMouseDown ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
          isDeleted && "opacity-60"
        )}
      >
        <rect
          width={layout.w}
          height={layout.h}
          rx={2}
          className={cn(
            "stroke-2 transition-all",
            color.bg,
            trazo,
            connecting && "group-hover:stroke-blue-500 group-hover:stroke-[3px]"
          )}
          strokeWidth={isSelected ? 3 : isRelated ? 2.5 : 2}
          style={estiloForma}
        />
        {/* Banda del nombre: la tabla se identifica de un vistazo aunque la caja
            esté llena de filas. */}
        <text
          x={xSegunAlineacion(node.estilo, layout.w)}
          y={TABLE_BOX.altoTitulo / 2 + 4}
          textAnchor="middle"
          fill="currentColor"
          className={cn("select-none text-[11px] font-bold", color.text, isDeleted && "line-through")}
          style={estiloTxtSvg}
        >
          {node.nombre}
        </text>
        {layout.bloques.map((b) => (
          <g key={b.estereotipo}>
            {/* Separador del compartimento (la línea horizontal del dibujo clásico). */}
            <line
              x1={0}
              y1={b.y}
              x2={layout.w}
              y2={b.y}
              className={cn("opacity-70", trazo)}
              strokeWidth={1}
            />
            <text
              x={TABLE_BOX.padX}
              y={b.y + TABLE_BOX.padCompartimento + TABLE_BOX.altoEstereotipo - 4}
              fill="currentColor"
              className={cn("select-none text-[9px] italic opacity-80", color.text)}
            >
              «{b.estereotipo}»
            </text>
            {b.filas.map((fila, i) => (
              <text
                key={fila}
                x={TABLE_BOX.padX}
                y={
                  b.y +
                  TABLE_BOX.padCompartimento +
                  TABLE_BOX.altoEstereotipo +
                  (i + 1) * TABLE_BOX.altoFila -
                  3
                }
                fill="currentColor"
                className={cn("select-none font-mono text-[9px]", color.text)}
              >
                {fila}
              </text>
            ))}
          </g>
        ))}
        <ChangeStateBadge estado={node.estado_comparativo} x={layout.w - 2} />
        {editorEnLienzo(layout.w, 34)}
        <ConnectPorts
          w={layout.w}
          h={layout.h}
          connecting={connecting}
          onStartConnect={onStartConnect}
        />
      </g>
    );
  }

  return (
    <g
      transform={`translate(${node.x},${node.y})`}
      onMouseDown={onMouseDown}
      onMouseUp={handleMouseUp}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onMouseEnter={onHover}
      onMouseMove={onHover}
      onMouseLeave={onHoverEnd}
      className={cn(
        editorial ? "group" : "group filter-[drop-shadow(0_1px_2px_rgb(0_0_0/0.12))]",
        connecting ? "cursor-crosshair" : onMouseDown ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        // Marcado para eliminar: atenuado (la insignia roja da el motivo).
        isDeleted && "opacity-60"
      )}
    >
      <NodeShape
        shape={shape}
        w={nodeW}
        h={nodeH}
        compact={compact}
        ring={eventRing}
        outline={meta?.outline}
        className={cn(
          "stroke-2 transition-all",
          // Sólo los contenedores son transparentes; los símbolos llevan su tinte.
          meta?.transparent ? "fill-transparent" : color.bg,
          // El trazo: azul si está seleccionado; si no, el contorno propio del tipo.
          trazoResalte ?? strokeTipo ?? color.border,
          // Resalte como destino al pasar por encima mientras se conecta.
          connecting && "group-hover:stroke-blue-500 group-hover:stroke-[3px]"
        )}
        strokeWidth={isSelected ? 3 : isRelated ? 2.5 : 2}
        // Colores personalizados: fondo siempre; borde sólo si no está seleccionado
        // (al seleccionar manda el contorno azul de selección).
        style={estiloForma}
      />
      <foreignObject
        width={nodeW}
        height={nodeH}
        // El texto libre no tiene silueta: si la fuente es más alta que la caja
        // (44px por defecto), debe DESBORDAR en vez de recortarse (#415).
        className={cn("pointer-events-none", shape === "text" && "overflow-visible")}
      >
        {shape === "text" ? (
          // Texto SIN silueta. El «encabezado» separa jerarquía: título grande
          // arriba y el cuerpo debajo, más chico. El rótulo es una sola línea.
          textStyleOfType(node.tipo_elemento) === "heading" ? (
            <div
              className={cn("flex h-full w-full flex-col justify-center px-1", color.text)}
              style={estiloBlq}
            >
              <p
                className={cn("text-base font-bold leading-tight select-none wrap-break-word", isDeleted && "line-through")}
                style={estiloTxt}
              >
                {node.nombre}
              </p>
              {!!node.descripcion && (
                <p className="mt-0.5 text-2xs leading-snug opacity-80 select-none wrap-break-word line-clamp-4">
                  {node.descripcion}
                </p>
              )}
            </div>
          ) : (
            // En COLUMNA (y no en fila) a propósito: así la alineación vertical
            // del estilo es `justifyContent` en todas las siluetas por igual.
            <div
              className={cn(
                "flex h-full w-full flex-col items-center justify-center px-1 text-center",
                color.text
              )}
              style={estiloBlq}
            >
              <p
                // Sin `line-clamp`: el texto libre se dibuja a su tamaño real y
                // desborda la caja en vez de recortarse (#415).
                className={cn(
                  "text-sm font-bold leading-tight select-none wrap-break-word",
                  isDeleted && "line-through"
                )}
                style={estiloTxt}
              >
                {node.nombre}
              </p>
            </div>
          )
        ) : libre ? (
          // Forma de propósito general: dentro va el NOMBRE (y su descripción si
          // la tiene). El `[Tipo]` sería repetir la silueta que ya se ve, y el
          // icono en la esquina, adornar; sin los dos, la caja respira.
          <div
            className={cn(
              "flex h-full w-full flex-col items-center justify-center gap-0.5 p-2 text-center",
              color.text,
              shape === "ellipse" && "px-6"
            )}
            style={estiloBlq}
          >
            <p
              className={cn(
                "text-sm font-bold leading-tight select-none wrap-break-word max-w-full",
                recorta && "line-clamp-3",
                isDeleted && "line-through"
              )}
              style={estiloTxt}
            >
              {node.nombre}
            </p>
            {!!node.descripcion && (
              <p className="text-2xs leading-tight opacity-80 select-none wrap-break-word max-w-full line-clamp-3">
                {node.descripcion}
              </p>
            )}
          </div>
        ) : detail ? (
          // La FICHA: el icono no compite con el texto —va chico, arriba a la
          // izquierda— y el bloque central se lee como una tarjeta: qué es, para
          // qué sirve y de qué tipo es. Es el rotulado de todas las notaciones.
          <div
            className={cn(
              "w-full h-full relative pt-5 pb-2",
              color.text,
              // En un óvalo el ancho útil se angosta al alejarse del eje: con el
              // padding del rectángulo, el nombre se sale por los costados.
              // Con LOGO, el texto deja libre la franja izquierda donde va el logo.
              shape === "ellipse" ? "px-9" : logoAlCostado ? "pl-14 pr-3" : "px-3",
            )}
            style={estiloHeredado(node.estilo)}
          >
            {/* En el óvalo el icono se mete hacia adentro para no caer fuera de la curva.
                Un LOGO de tecnología va GRANDE a la izquierda, centrado en la altura,
                como en los diagramas de arquitectura (#643): arriba y a 16 px un
                logo de marca no se reconocía. El icono del tipo sigue chico arriba. */}
            {!meta?.hideIcon && logoAlCostado ? (
              <>
                <Icon className="w-3.5 h-3.5 absolute top-2 left-2 opacity-70" />
                <IconoDeElemento
                  icono={node.icono}
                  Fallback={Icon}
                  conColor={!editorial}
                  fondo
                  className="w-10 h-10 absolute left-2.5 top-1/2 -translate-y-1/2"
                />
              </>
            ) : (
              !meta?.hideIcon && (
                <IconoDeElemento
                  icono={node.icono}
                  Fallback={Icon}
                  conColor={!editorial}
                  fondo
                  className={cn("w-4 h-4 absolute top-2 opacity-90", shape === "ellipse" ? "left-8" : "left-2")}
                />
              )
            )}
            <div
              className="h-full flex flex-col items-center justify-center text-center gap-0.5"
              style={estiloBlq}
            >
              <p
                className={cn(
                  "text-sm font-bold leading-tight select-none wrap-break-word max-w-full",
                  recorta && "line-clamp-2",
                  isDeleted && "line-through"
                )}
                style={estiloTxt}
              >
                {node.nombre}
              </p>
              {!!node.descripcion && (
                <p className="text-2xs leading-tight opacity-80 select-none wrap-break-word max-w-full line-clamp-2">
                  {node.descripcion}
                </p>
              )}
              {/* En «Plano» la categoría ya la dice el color y la leyenda: el
                  `[Tipo]` sería una tercera línea que la lámina no lleva. */}
              {!color.plano && (
                <p className="text-2xs leading-tight opacity-70 select-none truncate max-w-full">
                  [{node.tipo_elemento}
                  {node.tags_tecnologia?.length ? `: ${node.tags_tecnologia.join(", ")}` : ""}]
                </p>
              )}
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "w-full h-full flex flex-col items-center justify-center p-2 text-center",
              color.text,
              // En un óvalo el ancho útil se angosta al alejarse del eje: con el
              // padding del rectángulo, el nombre se salía por los costados.
              shape === "ellipse" && !compact && "px-5",
              // Deja aire para el badge de subproceso apoyado en el borde inferior.
              hasSubView && !labelOutside && "pb-3"
            )}
            style={estiloBlq}
          >
            {/* Símbolos UML canónicos (punto inicial, rombo de decisión): sin
                icono. Una forma LIBRE tampoco lo lleva: la silueta ya dice lo
                que es y el icono dentro del rombo sólo compite con el nombre. */}
            {!meta?.hideIcon && !libre && (
              <IconoDeElemento
                icono={node.icono}
                Fallback={Icon}
                conColor={!editorial}
                fondo
                className={cn(conLogo ? "w-8 h-8" : "w-6 h-6", "shrink-0", !labelOutside && "mb-1")}
              />
            )}
            {!labelOutside && (
              <p
                className={cn(
                  // Ajusta el texto y lo acota con elipsis DENTRO de la caja en vez
                  // de desbordarse: nombres cortos se ven completos; los largos se
                  // recortan con «…» sin invadir nodos vecinos.
                  "text-xs font-bold leading-tight select-none wrap-break-word max-w-full",
                  recorta && (meta?.hideIcon ? "line-clamp-3" : "line-clamp-2"),
                  isDeleted && "line-through"
                )}
                style={estiloTxt}
              >
                {node.nombre}
              </p>
            )}
            {/* Línea de tecnología al estilo C4: [java, spring mvc]. */}
            {!labelOutside && !!node.tags_tecnologia?.length && (
              <p className="text-2xs italic leading-tight opacity-80 truncate max-w-full select-none">
                [{node.tags_tecnologia.join(", ")}]
              </p>
            )}
          </div>
        )}
      </foreignObject>
      {labelOutside && (
        <foreignObject
          y={nodeH + 4}
          width={nodeW}
          height={44}
          className="pointer-events-none overflow-visible"
        >
          <p
            className={cn(
              // Evento/compuerta: el nombre va debajo; se ajusta a 2 líneas con
              // elipsis para no solaparse con el nodo de al lado.
              "text-center text-xs font-bold leading-tight select-none wrap-break-word",
              recorta && "line-clamp-2",
              color.text,
              isDeleted && "line-through"
            )}
            style={estiloTxt}
          >
            {node.nombre}
          </p>
        </foreignObject>
      )}
      {/* Badge de subproceso apoyado sobre el borde inferior (mitad fuera),
          como el marcador estándar BPMN: no invade el área del nombre. */}
      {hasSubView && <SubProcessMarker cx={nodeW / 2} y={nodeH - 7} onOpen={onOpenSubView!} />}
      {/* Material adjunto: al lado del marcador de subproceso, corrido para que
          los dos convivan en la misma caja. */}
      {!!node.adjuntos?.length && (
        <AdjuntosMarker
          x={hasSubView ? nodeW / 2 + 20 : nodeW / 2}
          y={nodeH - 7}
          cuantos={node.adjuntos.length}
        />
      )}
      {editorEnLienzo(nodeW, nodeH)}
      {numeroPaso && <PasoBadge numero={numeroPaso} cx={compact ? nodeW / 2 - nodeH / 2 : 0} cy={0} />}
      <ChangeStateBadge
        estado={node.estado_comparativo}
        // Esquina superior derecha de la FORMA dibujada (no de la caja lógica).
        x={compact ? nodeW / 2 + nodeH / 2 : nodeW - 2}
      />
      <ConnectPorts
        w={nodeW}
        h={nodeH}
        sideInset={sideInset}
        connecting={connecting}
        onStartConnect={onStartConnect}
      />
      {/* Grip de resize del texto libre: deja estirar el ancho para acomodar el
          rótulo en una línea (o varias). Sólo cuando está seleccionado, para no
          ensuciar un rótulo sin caja. #415/#417. */}
      {shape === "text" && isSelected && onResizeMouseDown && (
        <g onMouseDown={onResizeMouseDown} className="cursor-nwse-resize">
          <rect x={nodeW - 12} y={nodeH - 12} width="12" height="12" className="fill-transparent" />
          <path
            d={`M${nodeW - 10},${nodeH} L${nodeW},${nodeH - 10}`}
            className="stroke-gray-400 dark:stroke-zinc-500"
            strokeWidth="2"
          />
          <path
            d={`M${nodeW - 6},${nodeH} L${nodeW},${nodeH - 6}`}
            className="stroke-gray-400 dark:stroke-zinc-500"
            strokeWidth="2"
          />
        </g>
      )}
    </g>
  );
};

// =============================================================================
// Enlace del lienzo (SVG)
// =============================================================================

interface LinkComponentProps {
  link: DesignerLink;
  nodes: Map<string, DesignerNode>;
  /** Notación de la vista: decide el trazo y el tamaño de los nodos que une. */
  notation?: NotationId;
  isSelected: boolean;
  /** Emparentado: tiene una punta en la selección (#256). */
  isRelated?: boolean;
  /** Arrancar el reordenamiento por arrastre (sólo mensajes de secuencia). */
  onLineMouseDown?: (e: React.MouseEvent) => void;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  /** Clic derecho sobre el enlace: abre el menú contextual del lienzo. */
  onContextMenu?: (e: React.MouseEvent) => void;
  /** Doble clic sobre la LÍNEA (no la etiqueta): añade un punto de quiebre ahí. */
  onLineDoubleClick?: (e: React.MouseEvent) => void;
  /** Arrastre de la ETIQUETA: la separa del trazo cuando tapa algo. */
  onLabelMouseDown?: (e: React.MouseEvent) => void;
}


export const DesignerLinkComponent: React.FC<LinkComponentProps> = ({
  link,
  nodes,
  notation,
  isSelected,
  isRelated = false,
  onLineMouseDown,
  onClick,
  onDoubleClick,
  onContextMenu,
  onLineDoubleClick,
  onLabelMouseDown,
}) => {
  // Skin editorial (spec 022): atenuada, enlace si toca un externo, acento
  // entre dos focos. En la canónica es `undefined` y manda el cromo del lienzo.
  const skinCtx = React.useContext(SkinContext);
  const extremos = [link.sourceId, link.targetId]
    .map((id) => nodes.get(id))
    .filter((n): n is DesignerNode => !!n)
    .map((n) => ({ tipo: n.tipo_elemento, focal: skinCtx.focal.has(n.nombre), categoria: n.categoria }));
  const trazoSkin = edgeTreatment(skinCtx.skin, notation, extremos);
  // «Plano» (spec 026): la arista, su punta y su píldora son del color de la
  // categoría del ORIGEN. Fuera de plano es `null` y nada cambia.
  const planoCat =
    skinCtx.skin === "plano" && extremos.length ? planoEdgeCategory(notation, extremos[0]) : null;
  const geo = linkGeometry(link, nodes, notation, skinCtx.skin);
  if (!geo) return null;
  const { path, labelX, labelY } = geo;

  // Etiqueta: se acota al ancho legible y el halo se ajusta al texto resultante.
  // `consume [HTTPS/JSON]` se parte en dos renglones: la acción y, debajo y más
  // tenue, la tecnología — como en C4, donde esa segunda línea es la mitad del
  // valor de la relación y en un solo renglón se pierde.
  // El número del paso (`1. redirige…`) sale de la etiqueta y va en un círculo
  // al lado (#846): dentro del texto competía con la acción y se leía como
  // parte de ella. Un mensaje de secuencia sin prefijo muestra su `orden`.
  const { numero, texto, nota } = partesDeEtiqueta(link.descripcion);
  const numeroPaso = numero ?? (link.orden !== undefined ? String(link.orden) : undefined);
  const labelText = truncateEdgeLabel(texto);
  const notaText = nota ? truncateEdgeLabel(nota) : "";
  const { width: labelWidth, height: labelHeight } = edgeLabelBox(
    labelText,
    notaText,
    // La monoespaciada de «Plano» es más ancha que la proporcional: medida con
    // el factor de siempre, la píldora quedaba corta y el texto la desbordaba.
    planoCat ? EDGE_LABEL_CHAR_PX * PLANO_CHAR_FACTOR : EDGE_LABEL_CHAR_PX
  );
  const sinEtiqueta = !labelText && !notaText;

  // Dirección de la(s) flecha(s) y RELACIÓN (UML): la relación manda sobre la
  // punta —un triángulo hueco dice "hereda" y una flecha no— pero `arrow:
  // "none"` sigue ganando: si el usuario pidió sin puntas, es sin puntas.
  const arrow = link.arrow ?? "end";
  const sel = isSelected ? "-selected" : "";
  const rel = relationStyle(link.relation);
  const marca = (m: EdgeMarker, punta: "end" | "start"): string | undefined => {
    if (m === "none") return undefined;
    if (m === "arrow") {
      // En plano la punta lleva el color del trazo: un marcador por categoría.
      if (planoCat && !sel && !isRelated && !link.color) return `url(#arrow-${punta}-pl-${planoCat})`;
      return `url(#arrow-${punta}${sel})`;
    }
    // Cada marca tiene dos variantes: la de destino (orient auto) y la de
    // origen (`-rev`, auto-start-reverse). Sin la reversa, la pata de gallo del
    // extremo de origen apuntaría hacia el nodo equivocado.
    return `url(#mark-${m}-${punta}${sel})`;
  };
  const markerEnd = arrow === "none" ? undefined : marca(rel.end, "end");
  const markerStart =
    arrow === "none"
      ? undefined
      : rel.start !== "none"
        ? marca(rel.start, "start")
        : arrow === "both"
          ? marca("arrow", "start")
          : undefined;
  const dashed = edgeIsDashed(link);

  return (
    <g onClick={onClick} onContextMenu={onContextMenu} className="cursor-pointer">
      <path
        d={path}
        stroke="transparent"
        strokeWidth="15"
        fill="none"
        // Arrastrar la línea de un MENSAJE lo reordena (T18). El handler decide
        // si aplica: sólo lo hace en secuencia, así que en las demás notaciones
        // este `onMouseDown` no cambia nada.
        onMouseDown={onLineMouseDown}
        className={onLineMouseDown ? "cursor-ns-resize" : undefined}
        onDoubleClick={onLineDoubleClick}
      />
      <path
        d={path}
        className={cn(
          "transition-all",
          isSelected
            ? "stroke-blue-600"
            : isRelated
              ? "stroke-amber-500"
              : link.color
                ? ""
                : (trazoSkin ?? `${CANVAS_CHROME.arista} opacity-80 dark:opacity-90`)
        )}
        strokeWidth={isSelected ? 2.5 : isRelated ? 2 : 1.5}
        markerEnd={markerEnd}
        markerStart={markerStart}
        fill="none"
        // Trazo discontinuo: puesto a mano, o exigido por la relación
        // (realización y dependencia son punteadas en UML).
        strokeDasharray={dashed ? "8 5" : undefined}
        // Color de línea personalizado (prevalece sobre el gris por defecto).
        style={!isSelected && !isRelated && link.color ? { stroke: link.color } : undefined}
      />
      {/* FLUJO (#643): en la relación resaltada —seleccionada, o de la caja
          seleccionada— corren puntos del origen al destino, para leer hacia
          dónde va sin buscar la punta. Sólo ahí: animar todo el lienzo sería
          ruido. El trazo va de `fuente` a `destino`, así que el desplazamiento
          negativo del guion lo hace avanzar en ese sentido. Sin animación si
          el sistema pide movimiento reducido. */}
      {(isSelected || isRelated) && arrow !== "none" && (
        <path
          d={path}
          fill="none"
          pointerEvents="none"
          className="stroke-white motion-reduce:hidden"
          strokeWidth={isSelected ? 4 : 3.5}
          strokeLinecap="round"
          strokeDasharray="4 12"
        >
          <animate
            attributeName="stroke-dashoffset"
            from="16"
            to="0"
            dur="0.6s"
            repeatCount="indefinite"
          />
        </path>
      )}
      <g
        onDoubleClick={onDoubleClick}
        // Sin etiqueta no hay nada que separar del trazo: arrastrar movería un
        // halo invisible.
        onMouseDown={sinEtiqueta ? undefined : onLabelMouseDown}
        className={sinEtiqueta ? "cursor-pointer" : onLabelMouseDown ? "cursor-move" : "cursor-text"}
      >
        {/* Sin etiqueta, el halo se pinta transparente pero se pinta: es el único
            blanco del doble clic que abre la ficha del enlace (#619). `fill`
            transparente —no `none`— para que siga recibiendo el puntero. */}
        {sinEtiqueta && (
          <rect
            x={labelX - labelWidth / 2}
            y={labelY - labelHeight / 2}
            width={labelWidth}
            height={labelHeight}
            fill="transparent"
          >
            <title>Doble clic para editar el enlace</title>
          </rect>
        )}
        {/* El halo se dimensiona con el texto. Antes era un rect fijo de 80×20 y
            una etiqueta larga («cotiza y diligencia su solicitud [navegador web]»,
            ~240 px) se desbordaba sin fondo, cruzando líneas, nodos y títulos de
            contenedor. Se acota a EDGE_LABEL_MAX_CHARS y el texto completo queda
            en el tooltip: una relación bien documentada no debe tapar el diagrama. */}
        {!sinEtiqueta && (
          <>
            <title>{link.descripcion}</title>
            {planoCat ? (
              // Píldora de «Plano»: fondo de la lámina, borde y texto del color
              // del trazo, extremos redondos (rx = media altura).
              <rect
                x={labelX - labelWidth / 2 - 4}
                y={labelY - labelHeight / 2}
                width={labelWidth + 8}
                height={labelHeight}
                className={cn("fill-pl-bg", PLANO_CATEGORIES[planoCat].border)}
                strokeWidth={1}
                rx={Math.min(labelHeight / 2, 10)}
              />
            ) : (
              <rect
                x={labelX - labelWidth / 2}
                y={labelY - labelHeight / 2}
                width={labelWidth}
                height={labelHeight}
                className="fill-canvas/90"
                rx="4"
              />
            )}
            {!!labelText && (
              <text
                x={labelX}
                // Con dos renglones, la acción sube para dejar sitio a la nota.
                y={notaText ? labelY - 4 : labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="currentColor"
                className={cn(
                  "text-2xs font-semibold select-none pointer-events-none",
                  planoCat ? PLANO_CATEGORIES[planoCat].text : "text-foreground"
                )}
              >
                {labelText}
              </text>
            )}
            {!!notaText && (
              <text
                x={labelX}
                y={labelText ? labelY + 8 : labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="currentColor"
                className={cn(
                  "text-2xs select-none pointer-events-none",
                  planoCat ? "text-pl-muted" : "text-muted-foreground"
                )}
              >
                [{notaText}]
              </text>
            )}
          </>
        )}
        {numeroPaso && (
          <PasoBadge
            numero={numeroPaso}
            cx={sinEtiqueta ? labelX : labelX - labelWidth / 2 - pasoBadgeRadio(numeroPaso) - 3}
            cy={labelY}
          />
        )}
      </g>
    </g>
  );
};

/**
 * Manijas de reanclado de un enlace seleccionado. Se renderizan en una CAPA
 * SUPERIOR (encima de los nodos) para que no queden tapadas por ellos.
 */
export const LinkEndpointHandles: React.FC<{
  link: DesignerLink;
  nodes: Map<string, DesignerNode>;
  /** Notación de la vista: sin ella las manijas no caen sobre el trazo en C4. */
  notation?: NotationId;
  /** Zoom del lienzo: las manijas se dibujan en píxeles de pantalla, no del viewBox. */
  zoom?: number;
  onEndpointMouseDown: (e: React.MouseEvent, which: "source" | "target" | "bend") => void;
  onWaypointMouseDown: (e: React.MouseEvent, index: number) => void;
  onWaypointDoubleClick: (index: number) => void;
  /** Doble clic en la manija del arco: vuelve a la comba por defecto. */
  onBendDoubleClick?: () => void;
}> = ({
  link,
  nodes,
  notation,
  zoom = 1,
  onEndpointMouseDown,
  onWaypointMouseDown,
  onWaypointDoubleClick,
  onBendDoubleClick,
}) => {
  const { skin } = React.useContext(SkinContext);
  const geo = linkGeometry(link, nodes, notation, skin);
  if (!geo) return null;
  const { start, end, bend, bendKind, waypoints } = geo;
  const esArco = bendKind === "curve";
  const H = handleGeom(zoom);
  return (
    <g>
      {/* Manija del doblez: en curva es el VÉRTICE del arco (arrástralo al otro
          lado para invertir la comba); en escalonada, la esquina sugerida.
          El agarre es el rect transparente grande; el chico sólo se ve. */}
      {bend && (
        <g className="cursor-move">
          <rect
            x={bend.x - H.hitHalf}
            y={bend.y - H.hitHalf}
            width={H.hitHalf * 2}
            height={H.hitHalf * 2}
            className="fill-transparent"
            onMouseDown={(e) => onEndpointMouseDown(e, "bend")}
            onDoubleClick={(e) => {
              if (!esArco || !onBendDoubleClick) return;
              e.stopPropagation();
              onBendDoubleClick();
            }}
          >
            <title>
              {esArco
                ? "Arrastra para curvar (al otro lado invierte la comba) · doble clic para restablecer"
                : "Arrastra para crear un punto de quiebre"}
            </title>
          </rect>
          <rect
            x={bend.x - H.half}
            y={bend.y - H.half}
            width={H.half * 2}
            height={H.half * 2}
            rx={esArco ? H.half : 2 / (zoom || 1)}
            className="fill-white stroke-blue-400"
            strokeWidth={H.stroke}
            strokeDasharray={`${3 / (zoom || 1)} ${2 / (zoom || 1)}`}
            pointerEvents="none"
          />
        </g>
      )}
      {/* Puntos de quiebre del usuario: arrastrar para mover, doble clic para quitar. */}
      {waypoints.map((w, i) => (
        <g key={i} className="cursor-move">
          <rect
            x={w.x - H.hitHalf}
            y={w.y - H.hitHalf}
            width={H.hitHalf * 2}
            height={H.hitHalf * 2}
            className="fill-transparent"
            onMouseDown={(e) => onWaypointMouseDown(e, i)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onWaypointDoubleClick(i);
            }}
          >
            <title>Arrastra para mover · doble clic para quitar</title>
          </rect>
          <rect
            x={w.x - H.half}
            y={w.y - H.half}
            width={H.half * 2}
            height={H.half * 2}
            rx={2 / (zoom || 1)}
            className="fill-white stroke-blue-600"
            strokeWidth={H.stroke}
            pointerEvents="none"
          />
        </g>
      ))}
      {(
        [
          { p: start, which: "source" as const, titulo: "Arrastra para mover la punta de origen" },
          { p: end, which: "target" as const, titulo: "Arrastra para mover la punta de destino" },
        ]
      ).map(({ p, which, titulo }) => (
        <g key={which} className="group cursor-move">
          <circle
            cx={p.x}
            cy={p.y}
            r={H.hit}
            className="fill-transparent"
            onMouseDown={(e) => onEndpointMouseDown(e, which)}
          >
            <title>{titulo}</title>
          </circle>
          <circle
            cx={p.x}
            cy={p.y}
            r={H.radius}
            className="fill-white stroke-blue-600 group-hover:fill-blue-100"
            strokeWidth={H.stroke}
            pointerEvents="none"
          />
        </g>
      ))}
    </g>
  );
};