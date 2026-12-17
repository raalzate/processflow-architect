"use client";

/**
 * @fileOverview Llamar al contexto de referencia desde un chat: el botón con la
 * lista y las etiquetas de lo llamado. Lo usan el agente principal y el de la
 * ficha, así los dos ofrecen lo mismo de la misma forma.
 *
 * Nada de la lista entra al prompt por estar ahí: sólo lo marcado, que queda a la
 * vista como etiqueta hasta que el humano lo quita.
 */

import React from "react";
import { FileText, Folder, FolderPlus, Library, FilePlus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { IconAction } from "@/components/ui/icon-action";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { accion } from "@/lib/action-labels";
import { capacidadesHost } from "@/lib/host-bridge";
import { useReference, type OpcionDeContexto } from "@/context/ReferenceContext";

export const IconoDeContexto = ({ tipo }: { tipo: OpcionDeContexto["tipo"] }) =>
  tipo === "carpeta" ? (
    <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
  ) : (
    <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
  );

interface Props {
  llamados: readonly string[];
  onAlternar: (id: string) => void;
  disabled?: boolean;
}

export function ContextPicker({
  llamados,
  onAlternar,
  disabled,
  open,
  onOpenChange,
  onCerrado,
}: Props & {
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
  /** Al cerrarse el menú: el chat recupera el foco para seguir escribiendo. */
  onCerrado?: () => void;
}) {
  const { opciones, agregarRecursos } = useReference();
  const puedeElegir = capacidadesHost().contextoLocal;
  /** Agregar desde el chat es también llamarlo: para eso se lo buscó acá. */
  const agregar = async (tipo: "carpeta" | "archivo") => {
    for (const r of await agregarRecursos(tipo)) if (!llamados.includes(r.ruta)) onAlternar(r.ruta);
  };
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <IconAction
          type="button"
          variant="ghost"
          className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
          disabled={disabled}
          label="Usar contexto de referencia (@)"
          icon={<Library className="h-4 w-4" />}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-80 w-72 overflow-y-auto"
        onCloseAutoFocus={(e) => {
          if (!onCerrado) return;
          e.preventDefault();
          onCerrado();
        }}
      >
        <DropdownMenuLabel>Contexto de referencia</DropdownMenuLabel>
        {opciones.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">Todavía no hay nada en el contexto.</p>
        )}
        {opciones.map((o) => (
          <DropdownMenuCheckboxItem
            key={o.id}
            checked={llamados.includes(o.id)}
            onCheckedChange={() => onAlternar(o.id)}
            // Marcar varios sin que el menú se cierre en cada uno.
            onSelect={(e) => e.preventDefault()}
            title={o.tipo === "texto" ? o.nombre : o.id}
            className="gap-2"
          >
            <IconoDeContexto tipo={o.tipo} />
            <span className="truncate">{o.nombre}</span>
          </DropdownMenuCheckboxItem>
        ))}
        {puedeElegir && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onSelect={() => void agregar("carpeta")}>
              <FolderPlus className="h-3.5 w-3.5 text-muted-foreground" /> {accion("agregar", "carpeta")}
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onSelect={() => void agregar("archivo")}>
              <FilePlus className="h-3.5 w-3.5 text-muted-foreground" /> {accion("agregar", "archivos")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Lo que se va a leer con el próximo mensaje. Vacío → nada. */
export function ContextChips({ llamados, onAlternar, disabled }: Props) {
  const { opciones } = useReference();
  const activas = opciones.filter((o) => llamados.includes(o.id));
  if (!activas.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 border-t px-1 py-2">
      <span className="text-xs text-muted-foreground">Referencia:</span>
      {activas.map((o) => (
        <Badge key={o.id} variant="outline" className="max-w-56 gap-1 text-xs" title={o.tipo === "texto" ? o.nombre : o.id}>
          <IconoDeContexto tipo={o.tipo} />
          <span className="truncate">{o.nombre}</span>
          <button
            type="button"
            onClick={() => onAlternar(o.id)}
            disabled={disabled}
            aria-label={`${accion("quitar")} ${o.nombre}`}
            title={accion("quitar")}
          >
            <X className="h-3 w-3" />
          </button>
        </Badge>
      ))}
    </div>
  );
}
