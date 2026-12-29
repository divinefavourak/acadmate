import {
  Box3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Path,
  PMREMGenerator,
  Shape,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Object3D,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { LOGO_PARTS, logoShape } from "./logo";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The site's 3D objects, drawn in code (no model files). Used live by the 404
 * page and the landing page, and by scripts/hero-art/build.mjs, which renders
 * the stills in public/3d/.
 */

type P = readonly [number, number];

/** Traces a closed polygon with rounded corners into a Shape or a hole Path. */
export function roundedPolygon<T extends Path>(path: T, points: P[], radius: number): T {
  const n = points.length;
  points.forEach((corner, i) => {
    const c = new Vector2(...corner);
    const prev = new Vector2(...points[(i + n - 1) % n]);
    const next = new Vector2(...points[(i + 1) % n]);
    const r = Math.min(radius, c.distanceTo(prev) / 2, c.distanceTo(next) / 2);
    const from = c.clone().add(prev.sub(c).setLength(r));
    const to = c.clone().add(next.sub(c).setLength(r));
    if (i === 0) path.moveTo(from.x, from.y);
    else path.lineTo(from.x, from.y);
    path.quadraticCurveTo(c.x, c.y, to.x, to.y);
  });
  path.closePath();
  return path;
}

/** A soft five-pointed star, 2 units across. */
export function starShape(): Shape {
  const points: P[] = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 0.56 : 1;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  });
  return roundedPolygon(new Shape(), points, 0.3);
}

/**
 * Extrudes a shape and paints it with a diagonal gradient, or one from left to
 * right (`across`). `grow` pushes the outline out by that much.
 */
export function solid(
  shape: Shape,
  depth: number,
  bevel: number,
  from: string,
  to: string,
  { across = false, grow = 0, center = true } = {},
): BufferGeometry {
  const extruded = new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: grow - bevel,
    bevelSegments: 5,
    curveSegments: 28,
  });
  // Smooth across the curves and bevels, crisp at real corners.
  const geometry = toCreasedNormals(extruded, 0.7);
  extruded.dispose();
  if (center) geometry.center();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const a = new Color(from);
  const b = new Color(to);
  const mixed = new Color();
  const position = geometry.attributes.position;
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = (position.getX(i) - min.x) / (max.x - min.x);
    const y = (position.getY(i) - min.y) / (max.y - min.y);
    mixed.lerpColors(a, b, across ? x : (x + (1 - y)) / 2);
    colors.push(mixed.r, mixed.g, mixed.b);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
}

/** From the middle of the pencil to its tip, and its whole length. */
export const PENCIL = { tip: 1.38, length: 2.94 };

/** An HB pencil along the y axis, tip pointing down. */
export function buildPencil(): Group {
  const pencil = new Group();
  const part = (geometry: BufferGeometry, color: string, y: number, extra = {}) => {
    const mesh = new Mesh(
      geometry,
      new MeshStandardMaterial({ color, roughness: 0.45, flatShading: true, ...extra }),
    );
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pencil.add(mesh);
    return mesh;
  };
  const smooth = { flatShading: false };
  part(new CylinderGeometry(0.15, 0.15, 2.1, 6), "#feb12c", 0.1);
  part(new CylinderGeometry(0.152, 0.152, 0.2, 32), "#c9d3de", 1.25, { ...smooth, metalness: 0.9, roughness: 0.25 });
  part(new CylinderGeometry(0.14, 0.145, 0.22, 32), "#f58aa0", 1.45, { ...smooth, roughness: 0.8 });
  part(new ConeGeometry(0.15, 0.42, 6), "#f2d3a4", -1.16, { roughness: 0.8 }).rotation.x = Math.PI;
  part(new ConeGeometry(0.056, 0.155, 24), "#1c2733", -1.3, smooth).rotation.x = Math.PI;
  return pencil;
}

/** The glossy finish. Colours come from the gradients painted by `solid`. */
export function glossMaterial(): MeshStandardMaterial {
  // Not MeshPhysicalMaterial: its clear coat is too slow on built-in laptop graphics.
  return new MeshStandardMaterial({ vertexColors: true, roughness: 0.24 });
}

/** Soft studio reflections for the glossy finish. Dispose of it with the scene. */
export function studioEnvironment(renderer: WebGLRenderer): WebGLRenderTarget {
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  return environment;
}

export function disposeObject(root: Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    (object.material as Material).dispose();
  });
}

// ─── Landing page objects ────────────────────────────────────────────────────

function box(width: number, height: number, radius: number): Shape {
  const x = width / 2;
  const y = height / 2;
  return roundedPolygon(new Shape(), [[-x, -y], [x, -y], [x, y], [-x, y]], radius);
}

function ring(outer: number, inner: number): Shape {
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2);
  const hole = new Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2);
  shape.holes.push(hole);
  return shape;
}

function disc(radius: number): Shape {
  const shape = new Shape();
  shape.absarc(0, 0, radius, 0, Math.PI * 2);
  return shape;
}

function letterA(): Shape {
  const shape = roundedPolygon(
    new Shape(),
    [[-0.12, 0.5], [0.12, 0.5], [0.44, -0.5], [0.2, -0.5], [0.13, -0.26], [-0.13, -0.26], [-0.2, -0.5], [-0.44, -0.5]],
    0.03,
  );
  shape.holes.push(roundedPolygon(new Path(), [[0, 0.24], [0.08, -0.07], [-0.08, -0.07]], 0.015));
  return shape;
}

function letterB(): Shape {
  const shape = new Shape();
  shape.moveTo(-0.4, -0.5);
  shape.lineTo(-0.4, 0.5);
  shape.lineTo(0.05, 0.5);
  shape.bezierCurveTo(0.44, 0.5, 0.44, 0.08, 0.2, 0.03);
  shape.bezierCurveTo(0.52, 0, 0.52, -0.5, 0.08, -0.5);
  shape.closePath();
  const top = new Path();
  top.moveTo(-0.16, 0.3);
  top.lineTo(0.02, 0.3);
  top.bezierCurveTo(0.15, 0.3, 0.15, 0.12, 0.02, 0.12);
  top.lineTo(-0.16, 0.12);
  top.closePath();
  const bottom = new Path();
  bottom.moveTo(-0.16, -0.09);
  bottom.lineTo(0.04, -0.09);
  bottom.bezierCurveTo(0.21, -0.09, 0.21, -0.3, 0.04, -0.3);
  bottom.lineTo(-0.16, -0.3);
  bottom.closePath();
  shape.holes.push(top, bottom);
  return shape;
}

function letterC(): Shape {
  const shape = new Shape();
  shape.absarc(0.05, 0, 0.52, Math.PI * 0.27, Math.PI * 1.73, false);
  shape.absarc(0.05, 0, 0.27, Math.PI * 1.73, Math.PI * 0.27, true);
  shape.closePath();
  return shape;
}

function letterD(): Shape {
  const shape = new Shape();
  shape.moveTo(-0.4, -0.5);
  shape.lineTo(-0.4, 0.5);
  shape.lineTo(-0.02, 0.5);
  shape.bezierCurveTo(0.62, 0.5, 0.62, -0.5, -0.02, -0.5);
  shape.closePath();
  const hole = new Path();
  hole.moveTo(-0.16, 0.28);
  hole.lineTo(-0.02, 0.28);
  hole.bezierCurveTo(0.28, 0.28, 0.28, -0.28, -0.02, -0.28);
  hole.lineTo(-0.16, -0.28);
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

function tickShape(): Shape {
  return roundedPolygon(
    new Shape(),
    [[-0.68, 0.08], [-0.46, 0.3], [-0.14, -0.02], [0.46, 0.58], [0.68, 0.36], [-0.14, -0.46]],
    0.09,
  );
}

type Layer = [shape: Shape, depth: number, bevel: number, from: string, to: string, at?: [number, number, number]];

/** Several glossy solids sharing one material. */
function assemble(layers: Layer[]): Group {
  const group = new Group();
  const gloss = glossMaterial();
  for (const [shape, depth, bevel, from, to, at = [0, 0, 0]] of layers) {
    const mesh = new Mesh(solid(shape, depth, bevel, from, to), gloss);
    mesh.position.fromArray(at);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

const NAVY = "#0d1d2f";

/** An answer key from the CBT keyboard. */
const buildKey = (letter: Shape, from: string, to: string, ink: string) => () =>
  assemble([
    [box(1.5, 1.5, 0.36), 0.6, 0.15, from, to],
    [letter, 0.1, 0.02, ink, ink, [0, 0, 0.33]],
  ]);

/** A past-paper booklet with a row of answer bubbles on the cover, one shaded. */
const buildPaper = () =>
  assemble([
    [box(1.36, 1.84, 0.08), 0.05, 0.02, "#0b966c", "#0b966c", [0, 0, -0.12]],
    [box(1.28, 1.76, 0.04), 0.2, 0.01, "#ffffff", "#e6eef6"],
    [box(1.36, 1.84, 0.08), 0.05, 0.02, "#34d29b", "#16b985", [0, 0, 0.12]],
    [box(0.84, 0.15, 0.06), 0.04, 0.012, "#ffffff", "#ffffff", [-0.12, 0.58, 0.16]],
    [box(0.54, 0.1, 0.045), 0.04, 0.012, "#d0fae7", "#d0fae7", [-0.27, 0.34, 0.16]],
    ...[-0.45, -0.15, 0.15, 0.45].map(
      (x, i): Layer =>
        i === 2
          ? [disc(0.12), 0.06, 0.018, "#ffd166", "#feb12c", [x, -0.5, 0.16]]
          : [ring(0.12, 0.075), 0.05, 0.012, "#ffffff", "#ffffff", [x, -0.5, 0.16]],
    ),
  ]);

/** The exam clock. */
const buildTimer = () => {
  const hand = (length: number, angle: number, color: string): Layer => [
    box(0.075, length, 0.035),
    0.05,
    0.012,
    color,
    color,
    [(Math.sin(angle) * length) / 2, (Math.cos(angle) * length) / 2, 0.12],
  ];
  const clock = assemble([
    [disc(0.84), 0.16, 0.02, "#ffffff", "#eef7ff"],
    [ring(1, 0.78), 0.4, 0.1, "#4fadf9", "#085dab"],
    [box(0.3, 0.2, 0.05), 0.24, 0.05, "#ffd166", "#feb12c", [0, 1.08, 0]],
    hand(0.52, 0, NAVY),
    hand(0.38, 2.1, "#feb12c"),
    [disc(0.08), 0.1, 0.02, NAVY, NAVY, [0, 0, 0.14]],
    ...[0, 1, 2, 3].map((i): Layer => {
      const a = (i * Math.PI) / 2;
      return [disc(0.045), 0.04, 0.01, "#89cafd", "#89cafd", [Math.sin(a) * 0.62, Math.cos(a) * 0.62, 0.09]];
    }),
  ]);
  // The hands are the 4th and 5th layers: turn each to its angle.
  clock.children[4].rotation.z = -2.1;
  return clock;
};

const buildTick = () => assemble([[tickShape(), 0.34, 0.09, "#6be6b8", "#16b985"]]);
const buildStar = () => assemble([[starShape(), 0.6, 0.11, "#ffd166", "#feb12c"]]);

/** The Acadmate figure as an enamel badge: coloured parts on a white base, so it reads on any colour. */
const buildLogo = () => {
  const group = new Group();
  const gloss = glossMaterial();
  for (const { d, from, to } of LOGO_PARTS) {
    const shape = logoShape(d);
    const base = new Mesh(solid(shape, 0.34, 0.06, "#ffffff", "#e3eef8", { grow: 0.13, center: false }), gloss);
    const face = new Mesh(solid(shape, 0.3, 0.05, from, to, { across: true, grow: 0.02, center: false }), gloss);
    base.position.z = -0.3;
    face.position.z = 0.02;
    group.add(base, face);
  }
  return group;
};

/** Seen from above and in front, like keys on a desk. */
const KEY_POSE = [-0.62, 0, 0] as const;

/** Each object with the angle it rests at. */
const OBJECTS = {
  pencil: { build: buildPencil, pose: [0.35, 0.3, -0.7] },
  "key-a": { build: buildKey(letterA(), "#ffd166", "#feb12c", NAVY), pose: KEY_POSE },
  "key-b": { build: buildKey(letterB(), "#6be6b8", "#16b985", NAVY), pose: KEY_POSE },
  "key-c": { build: buildKey(letterC(), "#ffffff", "#d8edff", NAVY), pose: KEY_POSE },
  "key-d": { build: buildKey(letterD(), "#c3f08d", "#8cd851", NAVY), pose: KEY_POSE },
  paper: { build: buildPaper, pose: [-0.2, 0.55, 0.2] },
  timer: { build: buildTimer, pose: [0.15, -0.5, -0.12] },
  tick: { build: buildTick, pose: [0.1, -0.5, 0.05] },
  logo: { build: buildLogo, pose: [0.08, -0.38, 0] },
  star: { build: buildStar, pose: [0.1, 0.5, 0.2] },
} as const satisfies Record<string, { build: () => Group; pose: readonly [number, number, number] }>;

export type ObjectName = keyof typeof OBJECTS;
export const OBJECT_NAMES = Object.keys(OBJECTS) as ObjectName[];

/**
 * An object at its resting angle, centred and scaled to fill a 1 × 1 square, so
 * the live version lines up with its still picture. Turn the group it returns.
 */
export function createObject(name: ObjectName): Group {
  const { build, pose } = OBJECTS[name];
  const posed = build();
  posed.rotation.set(pose[0], pose[1], pose[2]);
  const bounds = new Box3().setFromObject(posed, true);
  const size = bounds.getSize(new Vector3());
  const scale = 1 / Math.max(size.x, size.y);
  posed.position.copy(bounds.getCenter(new Vector3())).multiplyScalar(-scale);
  posed.scale.setScalar(scale);
  return new Group().add(posed);
}
