"use client";
import type { Presence } from "@/lib/collaboration/presence";
import { agentLabel } from "@/lib/mcp/agent-presence";

interface Box {
  x: number;
  y: number;
  width?: number;
  height?: number;
}
export function PresenceLayer({
  peers,
  viewId,
  nodes,
  links,
  zoom,
}: {
  peers: Presence[];
  viewId: string;
  nodes: Map<string, Box>;
  links: ReadonlyMap<string, unknown>;
  zoom: number;
}) {
  return (
    <g pointerEvents="none" aria-hidden="true">
      {peers
        .filter(peer => peer.viewId === viewId)
        .map(peer => (
          <g key={peer.id} data-presence-name={peer.name}>
            {peer.selectedIds.map(id => {
              const box = nodes.get(id);
              if (!box) return null;
              return (
                <rect
                  key={id}
                  x={box.x - 4}
                  y={box.y - 4}
                  width={(box.width ?? 180) + 8}
                  height={(box.height ?? 80) + 8}
                  rx={5}
                  fill="none"
                  stroke={peer.color}
                  strokeWidth={2 / zoom}
                  strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                />
              );
            })}
            {peer.connecting &&
              (() => {
                if (peer.connecting.id && links.has(peer.connecting.id)) return null;
                const from = nodes.get(peer.connecting.sourceId);
                if (!from) return null;
                const x = from.x + (from.width ?? 180) * (peer.connecting.anchor?.x ?? 0.5),
                  y = from.y + (from.height ?? 80) * (peer.connecting.anchor?.y ?? 0.5);
                const dx = peer.connecting.x - x,
                  dy = peer.connecting.y - y;
                const angle = Math.atan2(dy, dx),
                  length = Math.hypot(dx, dy);
                return (
                  <g data-presence-connecting={peer.connecting.sourceId}>
                    <g
                      style={{
                        transform: `translate(${x}px, ${y}px) rotate(${angle}rad) scale(${length}, 1)`,
                        transition: "transform 80ms linear",
                      }}
                    >
                      <path
                        d="M0 0 L1 0"
                        fill="none"
                        stroke={peer.color}
                        strokeWidth={2}
                        strokeDasharray="6 4"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                    <g
                      data-presence-arrow-tip=""
                      style={{
                        transform: `translate(${peer.connecting.x}px, ${peer.connecting.y}px) rotate(${angle}rad) scale(${1 / zoom})`,
                        transition: "transform 80ms linear",
                      }}
                    >
                      <path d="M0 0 L-10 -5 L-10 5 Z" fill={peer.color} />
                    </g>
                    <text x={x} y={y - 12 / zoom} fontSize={12 / zoom} fill={peer.color}>
                      {peer.name} conectando
                    </text>
                  </g>
                );
              })()}
            {peer.moving?.map(box => (
              <g
                key={`moving-${box.id}`}
                data-presence-moving={box.id}
                style={{
                  transform: `translate(${box.x}px, ${box.y}px)`,
                  transition: "transform 80ms linear",
                }}
              >
                <rect
                  width={box.width}
                  height={box.height}
                  rx={4}
                  fill={peer.color}
                  fillOpacity={0.12}
                  stroke={peer.color}
                  strokeWidth={2 / zoom}
                />
                <text y={-8 / zoom} fontSize={12 / zoom} fill={peer.color}>
                  {peer.name} moviendo
                </text>
              </g>
            ))}
            {/* Interpolar los paquetes evita saltos entre muestras de red a 25 Hz. */}
            {(() => {
              // El agente se ancla a la caja real: sigue al elemento aunque el
              // humano lo mueva, y viaja más despacio para que se vea a dónde va.
              const anchor = peer.anchorId ? nodes.get(peer.anchorId) : undefined;
              const at = anchor
                ? { x: anchor.x + (anchor.width ?? 180) / 2, y: anchor.y + (anchor.height ?? 80) / 2 }
                : peer.pointer;
              if (!at) return null;
              const label = peer.agent ? agentLabel(peer.name, peer.note) : peer.name.slice(0, 28);
              return (
              <g
                data-presence-pointer=""
                data-presence-agent={peer.agent ? "" : undefined}
                style={{
                  transform: `translate(${at.x}px, ${at.y}px) scale(${1 / zoom})`,
                  // Anclado a una caja, el agente salta de parada en parada y la
                  // transición larga deja ver a dónde va. Cuando trabaja manda
                  // cuadros seguidos con el puntero (gestos.ts): una transición
                  // larga lo dejaría detrás de la caja que arrastra.
                  transition: peer.agent && peer.anchorId ? "transform 450ms ease-out" : "transform 80ms linear",
                }}
              >
                <path
                  d="M0 0 L0 19 L5 14 L9 23 L13 21 L9 12 L17 12 Z"
                  fill={peer.color}
                  stroke="white"
                  strokeWidth={1.5}
                />
                <rect
                  x={15}
                  y={18}
                  width={label.length * 7 + 16}
                  height={24}
                  rx={4}
                  fill={peer.color}
                />
                <text x={23} y={34} fill="white" fontSize={12} fontWeight={600}>
                  {label}
                </text>
              </g>
              );
            })()}
          </g>
        ))}
    </g>
  );
}
