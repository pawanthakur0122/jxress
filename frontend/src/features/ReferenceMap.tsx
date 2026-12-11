import { useEffect, useMemo, useRef, useState } from "react";
import type { GraphResponse } from "../contracts";
import { usePalette } from "../state/theme";
import { shortCourse } from "./presentation";
import { InterfaceIcon } from "../components/InterfaceIcon";
export function ReferenceMap({
  graph,
  selected,
  onSelect,
}: {
  graph: GraphResponse;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const palette = usePalette(),
    svg = useRef<SVGSVGElement>(null),
    [hover, setHover] = useState<string | null>(null),
    [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{
    x: number;
    y: number;
    originalX: number;
    originalY: number;
  } | null>(null);
  const layout = useMemo(() => {
    const centers = graph.courses.map((course, i) => {
      const presets = [
        [190, 210],
        [505, 170],
        [135, 430],
        [500, 430],
      ];
      const [x, y] = presets[i] ?? [
        110 + (i % 4) * 155,
        110 + Math.floor(i / 4) * 180,
      ];
      return { ...course, x, y };
    });
    const nodes = graph.nodes.map((n) => {
      const hub = centers.find((c) => c.id === n.courseId)!;
      const siblings = graph.nodes.filter((c) => c.courseId === n.courseId),
        index = siblings.findIndex((c) => c.id === n.id);
      const angles =
        siblings.length <= 4
          ? [-135, 125, -60, 40]
          : siblings.map((_, i) => (i * 360) / siblings.length - 135);
      const angle = (angles[index] * Math.PI) / 180,
        r = hub.x === 190 ? 130 : 90;
      return {
        ...n,
        x: Math.max(60, Math.min(635, hub.x + Math.cos(angle) * r)),
        y: Math.max(45, Math.min(485, hub.y + Math.sin(angle) * r)),
        unassessed: (n as typeof n & { unassessed?: boolean }).unassessed,
      };
    });
    return { centers, nodes };
  }, [graph]);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setView((v) => ({
        ...v,
        k: Math.max(0.6, Math.min(2.5, v.k * Math.exp(-event.deltaY * 0.001))),
      }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const focus = hover ?? selected;
  const connected = new Set([
    focus,
    ...graph.edges
      .filter((e) => e.source === focus || e.target === focus)
      .map((e) => (e.source === focus ? e.target : e.source)),
  ]);
  const color = (retention: number) =>
    retention < 0.4
      ? palette.retention(0)
      : retention < 0.6
        ? "#fa8b32"
        : retention < 0.75
          ? palette.retention(0.5)
          : palette.retention(1);
  return (
    <>
      <svg
        ref={svg}
        className="reference-map-svg"
        viewBox="0 0 690 530"
        role="group"
        aria-label="Interactive knowledge map. Select a labeled concept; drag the empty map to pan and scroll to zoom."
        onPointerDown={(e) => {
          if ((e.target as Element).closest('[role="button"]')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            originalX: view.x,
            originalY: view.y,
          };
        }}
        onPointerMove={(e) => {
          const origin = drag.current;
          if (!origin) return;
          const ratio = 690 / e.currentTarget.getBoundingClientRect().width;
          setView((v) => ({
            ...v,
            x: origin.originalX + (e.clientX - origin.x) * ratio,
            y: origin.originalY + (e.clientY - origin.y) * ratio,
          }));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <g
          transform={`translate(${345 + view.x} ${265 + view.y}) scale(${view.k}) translate(-345 -265)`}
        >
          {layout.nodes.map((n) => {
            const h = layout.centers.find((c) => c.id === n.courseId)!;
            return (
              <line
                key={"hub-" + n.id}
                x1={h.x}
                y1={h.y}
                x2={n.x}
                y2={n.y}
                stroke={palette.edge}
                strokeWidth="1"
              />
            );
          })}
          {graph.edges.map((e, i) => {
            const from = layout.nodes.find((n) => n.id === e.source),
              to = layout.nodes.find((n) => n.id === e.target);
            return (
              from &&
              to && (
                <line
                  key={i}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={e.isCrossCourse ? palette.accent : palette.edge}
                  strokeDasharray={e.isCrossCourse ? "4 5" : undefined}
                  opacity={
                    focus && e.source !== focus && e.target !== focus ? 0.55 : 1
                  }
                  strokeWidth="1"
                />
              )
            );
          })}
          {layout.centers.map((c) => (
            <g key={c.id}>
              <circle
                cx={c.x}
                cy={c.y}
                r="31"
                fill={palette.page}
                stroke={palette.hubStroke}
                strokeDasharray="3 3"
              />
              <text
                x={c.x}
                y={c.y + 4}
                textAnchor="middle"
                fill={palette.hubText}
                fontSize="11"
                letterSpacing=".6"
              >
                {shortCourse(c.name).length > 14
                  ? shortCourse(c.name)
                      .split(" ")
                      .map((w) => w[0])
                      .join("")
                  : shortCourse(c.name).toUpperCase()}
              </text>
            </g>
          ))}
          {layout.nodes.map((n) => (
            <g
              className="graph-concept"
              key={n.id}
              role="button"
              tabIndex={0}
              aria-label={`${n.label}, ${n.unassessed ? "not assessed" : Math.round(n.retention * 100) + " percent estimated retention"}`}
              onClick={() => onSelect(n.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(n.id);
                }
              }}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
            >
              <title>{n.label}</title>
              <circle
                className="node-halo"
                cx={n.x}
                cy={n.y}
                r="28"
                fill={palette.accent}
                opacity={selected === n.id ? 0.18 : 0}
              />
              <circle
                cx={n.x}
                cy={n.y}
                r={11 + Math.min(6, n.connectionCount) * 0.5}
                fill={palette.page}
                stroke={n.confidence === null ? palette.muted : palette.ink}
                strokeWidth={
                  n.confidence === null
                    ? 1
                    : n.confidence > 0.75
                      ? 3
                      : n.confidence > 0.4
                        ? 2
                        : 1
                }
                strokeDasharray={n.confidence === null ? "2 2" : undefined}
              />
              <circle
                cx={n.x}
                cy={n.y}
                r={8 + Math.min(6, n.connectionCount) * 0.5}
                fill={n.unassessed ? "#6c7685" : color(n.retention)}
              />
              <text
                x={n.x}
                y={n.y + 31}
                fill={selected === n.id ? palette.ink : palette.muted}
                textAnchor="middle"
                fontSize="11"
                opacity={!focus || connected.has(n.id) ? 1 : 0.7}
              >
                {n.label.length > 26 ? n.label.slice(0, 24) + "…" : n.label}
              </text>
            </g>
          ))}
        </g>
      </svg>
      {(view.k !== 1 || view.x !== 0 || view.y !== 0) && (
        <button
          className="btn btn-small map-reset"
          onClick={() => setView({ x: 0, y: 0, k: 1 })}
        >
          Reset view
          <InterfaceIcon name="review" size={13} />
        </button>
      )}
    </>
  );
}
