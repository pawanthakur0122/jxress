import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph3D, { type ForceGraphMethods } from "react-force-graph-3d";
import * as THREE from "three";
import type { GraphResponse } from "../contracts";
import { usePalette } from "../state/theme";
interface Node3 {
  id: string;
  label: string;
  hub?: boolean;
  retention?: number;
  confidence?: number | null;
  unassessed?: boolean;
  x?: number;
  y?: number;
  z?: number;
}
function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Sprite) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const material of materials) {
        if (material instanceof THREE.SpriteMaterial) material.map?.dispose();
        material.dispose();
      }
    }
  });
}
function courseLabel(text: string, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.font = '500 44px "Geist Sans", system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && ctx.measureText(line + " " + word).width > 600) {
      lines.push(line);
      line = word;
    } else line = line ? line + " " + word : word;
  }
  if (line) lines.push(line);
  lines
    .slice(0, 2)
    .forEach((value, index) =>
      ctx.fillText(value, 320, lines.length > 1 ? 50 + index * 60 : 80),
    );
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    }),
  );
  sprite.scale.set(140, 35, 1);
  sprite.position.set(0, -31, 0);
  return sprite;
}
export default function Map3D({
  graph,
  onSelect,
  sizeMode,
}: {
  graph: GraphResponse;
  onSelect: (id: string) => void;
  sizeMode: "connections" | "uniform";
}) {
  const palette = usePalette(),
    ref = useRef<ForceGraphMethods<Node3> | undefined>(undefined),
    wrap = useRef<HTMLDivElement>(null),
    objects = useRef(new Map<string, THREE.Object3D>()),
    [size, setSize] = useState({ width: 600, height: 540 }),
    [hover, setHover] = useState("");
  const data = useMemo(
    () => ({
      nodes: [
        ...graph.courses.map((c) => ({
          id: "hub:" + c.id,
          label: c.name,
          hub: true,
        })),
        ...graph.nodes.map((c) => ({ ...c, hub: false })),
      ],
      links: [
        ...graph.nodes.map((n) => ({
          source: "hub:" + n.courseId,
          target: n.id,
          kind: "hub",
        })),
        ...graph.edges.map((e) => ({
          source: e.source,
          target: e.target,
          kind: e.relationType,
        })),
      ],
    }),
    [graph],
  );
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight)
        setSize((previous) =>
          previous.width === el.clientWidth &&
          previous.height === el.clientHeight
            ? previous
            : { width: el.clientWidth, height: el.clientHeight },
        );
    });
    ro.observe(el);
    ref.current
      ?.renderer()
      .setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    const io = new IntersectionObserver(([e]) =>
      e.isIntersecting
        ? ref.current?.resumeAnimation()
        : ref.current?.pauseAnimation(),
    );
    io.observe(el);
    const visibility = () =>
      document.hidden || !el.getClientRects().length
        ? ref.current?.pauseAnimation()
        : ref.current?.resumeAnimation();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(
    () => () => {
      for (const object of objects.current.values()) disposeObject(object);
      objects.current.clear();
    },
    [],
  );
  const makeNode = useCallback(
    (n: Node3) => {
      const previous = objects.current.get(n.id);
      if (previous) disposeObject(previous);
      const group = new THREE.Group(),
        r = n.hub
          ? 10
          : sizeMode === "uniform"
            ? 4
            : Math.min(
                7,
                3 +
                  (graph.nodes.find((c) => c.id === n.id)?.connectionCount ??
                    0) *
                    0.5,
              );
      const fill = n.hub
        ? palette.hubFill
        : n.unassessed
          ? palette.muted
          : palette.retention(n.retention ?? 0);
      group.add(
        new THREE.Mesh(
          new THREE.SphereGeometry(r, 18, 12),
          new THREE.MeshLambertMaterial({ color: fill }),
        ),
      );
      if (!n.hub) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(
            r + 1.6,
            n.confidence === null ? 0.25 : 0.3 + (n.confidence ?? 0) * 0.75,
            6,
            32,
          ),
          new THREE.MeshBasicMaterial({ color: palette.ink2 }),
        );
        group.add(ring);
      }
      if (n.hub) {
        const label = courseLabel(n.label, palette.ink2);
        if (label) group.add(label);
      }
      objects.current.set(n.id, group);
      return group;
    },
    [graph.nodes, palette, sizeMode],
  );
  return (
    <div className="map-three" ref={wrap}>
      <ForceGraph3D
        ref={ref}
        width={size.width}
        height={size.height}
        graphData={data}
        backgroundColor={palette.surface}
        showNavInfo={false}
        nodeLabel={() => ""}
        linkColor={(link) =>
          link.kind === "cross-course" ? palette.accent : palette.edgeStrong
        }
        linkOpacity={0.65}
        linkWidth={(link) => (link.kind === "cross-course" ? 0.8 : 0)}
        linkDirectionalArrowLength={(link) =>
          link.kind === "prerequisite" ? 3 : 0
        }
        nodeThreeObject={makeNode}
        onNodeHover={(n) => setHover(n?.label ?? "")}
        onNodeClick={(n) => {
          if (!n.hub) {
            onSelect(n.id);
            if (n.x !== undefined && n.y !== undefined && n.z !== undefined) {
              const distance = 110,
                ratio = 1 + distance / Math.max(1, Math.hypot(n.x, n.y, n.z));
              ref.current?.cameraPosition(
                { x: n.x * ratio, y: n.y * ratio, z: n.z * ratio },
                { x: n.x, y: n.y, z: n.z },
                700,
              );
            }
          }
        }}
        cooldownTicks={100}
        onEngineStop={() => ref.current?.zoomToFit(500, 55)}
      />
      <div className="map-three-label" aria-live="polite">
        {hover || "Drag to rotate · scroll to zoom · right-drag to pan"}
      </div>
      <button
        className="btn btn-small map-reset"
        onClick={() => ref.current?.zoomToFit(500, 55)}
      >
        Reset view
      </button>
    </div>
  );
}
