"use client";

/**
 * Tarjeta del recorrido paso a paso (#846). La lógica —qué es un paso, en qué
 * orden van y qué se cuenta de cada uno— vive en `src/lib/recorrido-pasos.ts`;
 * acá sólo se muestra el paso actual y se mueve el índice.
 */

import React, { useEffect } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { PasoDelRecorrido } from "@/lib/recorrido-pasos";

interface Props {
  pasos: PasoDelRecorrido[];
  indice: number;
  onIr: (indice: number) => void;
  onCerrar: () => void;
}

function Seccion({ titulo, items }: { titulo: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-2">
      <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</p>
      <ul className="mt-0.5 space-y-0.5 text-xs leading-snug">
        {items.map((t, i) => (
          <li key={i} className="wrap-break-word">
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RecorridoPasos({ pasos, indice, onIr, onCerrar }: Props) {
  const paso = pasos[indice];
  const hayAnterior = indice > 0;
  const haySiguiente = indice < pasos.length - 1;

  // Las flechas mueven el recorrido, no la caja seleccionada: se capturan antes
  // que el atajo de «empujar» del lienzo, que si no movería el paso resaltado.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopImmediatePropagation();
        const destino = indice + (e.key === "ArrowRight" ? 1 : -1);
        if (destino >= 0 && destino < pasos.length) onIr(destino);
      } else if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onCerrar();
      }
    };
    window.addEventListener("keydown", handler, { capture: true });
    return () => window.removeEventListener("keydown", handler, { capture: true });
  }, [indice, pasos.length, onIr, onCerrar]);

  if (!paso) return null;

  return (
    <div
      className="pointer-events-auto absolute bottom-16 right-4 z-30 w-80 max-w-[calc(100%-2rem)] rounded-lg border bg-card/95 p-3 shadow-lg backdrop-blur-sm"
      role="dialog"
      aria-label="Recorrido del flujo"
    >
      <div className="flex items-start gap-2">
        <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground tabular-nums">
          {paso.numero}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight wrap-break-word">{paso.titulo}</p>
          {paso.nota && <p className="text-2xs text-muted-foreground">[{paso.nota}]</p>}
          {paso.origen && paso.destino && (
            <p className="mt-0.5 text-xs text-muted-foreground wrap-break-word">
              {paso.origen.nombre} → {paso.destino.nombre}
            </p>
          )}
        </div>
        <button
          onClick={onCerrar}
          title="Cerrar recorrido (Esc)"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-56 overflow-y-auto">
        <Seccion titulo="Entra" items={paso.entradas} />
        <Seccion titulo="Sale" items={paso.salidas} />
        <Seccion titulo="Notas" items={paso.notas} />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          onClick={() => onIr(indice - 1)}
          disabled={!hayAnterior}
          title="Paso anterior (←)"
          className="flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Anterior
        </button>
        <span className="text-xs tabular-nums text-muted-foreground">
          {indice + 1} / {pasos.length}
        </span>
        <button
          onClick={() => onIr(indice + 1)}
          disabled={!haySiguiente}
          title="Paso siguiente (→)"
          className="flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted disabled:opacity-40"
        >
          Siguiente <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
