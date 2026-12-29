import { DirectionalLight, Group, NeutralToneMapping, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { buildPencil, createObject, disposeObject, PENCIL, studioEnvironment, type ObjectName } from "./objects";
import { CAMERA_FOV, STILL_FRAME, STUDIO } from "./studio";
import type { Trail } from "./trail";

/** World units are hundreds of CSS pixels, which keeps the light and shadow numbers sensible. */
const PX = 100;
const BURST = 22;
/** Sharpness steps, tried in turn while frames come too slowly. */
const QUALITY = [1, 0.75, 0.55];
const SLOW_FRAME = 1 / 40;
const HOPELESS_FRAME = 1 / 22;

/** Where an element sits, in world units: x from the middle of the window, y down from the top of the page. */
interface Spot {
  element: HTMLElement;
  x: number;
  y: number;
  size: number;
}
interface Item extends Spot {
  object: Group;
  phase: number;
  spin: number;
  target: number;
  /** Keys stand still until pressed; everything else floats. */
  isKey: boolean;
  press: number;
  shake: number;
}
interface Particle {
  object: Group;
  velocity: [number, number, number];
  turn: number;
  age: number;
}

export interface Stage {
  /** Push the 3D key for an option down. A right answer throws stars. */
  press(label: string, correct: boolean): void;
  dispose(): void;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * One see-through canvas over the whole window that draws the page's 3D
 * objects. Every position comes from the page itself:
 *
 *  - [data-object] elements hold a still picture; the live object sits on it.
 *  - The pencil's tip follows the line being drawn down the page (trail.ts).
 *
 * No live shadows: they cost too much on the phones and laptops students use.
 * If frames still come slowly it draws less sharply, and if that isn't enough
 * it calls onTooSlow once. Throws if WebGL is unavailable.
 */
export function mountStage(canvas: HTMLCanvasElement, root: HTMLElement, trail: Trail | null, onTooSlow: () => void): Stage {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  let quality = 0;
  const applyQuality = () => renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * QUALITY[quality]);
  applyQuality();
  renderer.toneMapping = NeutralToneMapping;

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA_FOV, 1, 1, 200);
  const environment = studioEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = STUDIO.environment;
  const key = new DirectionalLight("#ffffff", STUDIO.key);
  key.position.set(-6, 10, 14);
  scene.add(key);

  const items: Item[] = [...root.querySelectorAll<HTMLElement>("[data-object]")].map((element, i) => {
    const name = element.dataset.object as ObjectName;
    const object = createObject(name);
    scene.add(object);
    return { element, object, isKey: name.startsWith("key-"), phase: i * 1.7, x: 0, y: 0, size: 0, spin: 0, target: 0, press: 0, shake: 0 };
  });
  // Hung from its tip, so turning it never moves the point off the line.
  const pencil = new Group();
  const pencilBody = buildPencil();
  pencilBody.position.y = PENCIL.tip;
  pencil.add(pencilBody);
  pencil.visible = trail !== null;
  scene.add(pencil);

  // Made once and reused: hidden until a right answer.
  const particles: Particle[] = Array.from({ length: BURST }, (_, i) => {
    const object = createObject(i % 4 === 0 ? "tick" : "star");
    object.visible = false;
    scene.add(object);
    return { object, velocity: [0, 0, 0], turn: 0, age: Infinity };
  });

  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  // The way the pencil is moving, smoothed: it leans into the stroke.
  let strokeX = 0;
  let strokeY = 0;
  let elapsed = 0;
  let width = 1;
  let height = 1;

  const draw = (delta: number) => {
    const ease = 1 - Math.exp(-delta * 4);
    lean.x += (pointer.x - lean.x) * ease;
    lean.y += (pointer.y - lean.y) * ease;
    const scroll = window.scrollY / PX;
    const toScreenY = (pageY: number) => height / 2 - (pageY - scroll);
    // Everything starts on top of its still picture, then eases into motion.
    const wake = Math.min(elapsed / 2, 1);

    for (const item of items) {
      const { object, phase, size } = item;
      const y = toScreenY(item.y);
      object.visible = size > 0 && Math.abs(y) < height / 2 + size;
      if (!object.visible) continue;
      if (item.isKey) {
        item.press += (0 - item.press) * (1 - Math.exp(-delta * 7));
        item.shake = Math.max(0, item.shake - delta * 2);
        object.position.set(
          item.x + Math.sin(item.shake * 38) * item.shake * 0.1,
          y - item.press * size * 0.16 + lean.y * 0.03,
          -item.press * size * 0.5,
        );
        object.rotation.set(-lean.y * 0.08 * wake, lean.x * 0.22 * wake, 0);
        object.scale.set(size, size * (1 - item.press * 0.1), size);
        continue;
      }
      item.spin += (item.target - item.spin) * ease;
      const depth = 0.12 + (phase % 1) * 0.16;
      object.position.set(item.x + lean.x * depth, y + lean.y * depth + Math.sin(elapsed * 0.9 + phase) * 0.1 * wake, 0);
      object.rotation.set(
        -lean.y * 0.3 + Math.sin(elapsed * 0.6 + phase) * 0.12 * wake,
        lean.x * 0.45 + Math.cos(elapsed * 0.5 + phase) * 0.25 * wake + item.spin,
        Math.sin(elapsed * 0.4 + phase) * 0.08 * wake,
      );
      object.scale.setScalar(size);
    }

    if (trail) {
      const { x, y, size, speed } = trail.head;
      // Held in front of everything; nearer things look further from the middle, so pull it back in.
      const z = 1.5;
      const near = (camera.position.z - z) / camera.position.z;
      pencil.position.set((x / PX - width / 2) * near, (height / 2 - (y / PX - scroll)) * near, z);
      strokeX += (clamp(speed.x / 1600, -1, 1) - strokeX) * (1 - Math.exp(-delta * 2.5));
      strokeY += (clamp(speed.y / 1600, -1, 1) - strokeY) * (1 - Math.exp(-delta * 2.5));
      const idle = 1 - Math.min(Math.hypot(strokeX, strokeY) * 2, 1);
      pencil.rotation.set(
        0.55 + strokeY * 0.12 + Math.sin(elapsed * 1.1) * 0.03 * idle,
        strokeX * 0.15,
        -0.62 + strokeX * 0.16 + Math.sin(elapsed * 0.9) * 0.03 * idle,
      );
      pencil.scale.setScalar(((size / PX) * near) / PENCIL.length);
    }

    for (const p of particles) {
      if (p.age > 1.7) {
        p.object.visible = false;
        continue;
      }
      p.age += delta;
      p.velocity[1] -= 13 * delta;
      p.object.position.x += p.velocity[0] * delta;
      p.object.position.y += p.velocity[1] * delta;
      p.object.position.z += p.velocity[2] * delta;
      p.object.rotation.z += p.turn * delta;
      p.object.rotation.y += p.turn * 1.3 * delta;
    }
    renderer.render(scene, camera);
  };

  const measure = () => {
    const frame = canvas.getBoundingClientRect();
    if (!frame.width || !frame.height) return;
    if (canvas.width !== Math.floor(frame.width * renderer.getPixelRatio()) || height * PX !== frame.height) {
      renderer.setSize(frame.width, frame.height, false);
    }
    width = frame.width / PX;
    height = frame.height / PX;
    camera.aspect = width / height;
    camera.position.z = height / 2 / Math.tan((CAMERA_FOV * Math.PI) / 360);
    camera.updateProjectionMatrix();
    for (const spot of items) {
      const box = spot.element.getBoundingClientRect();
      spot.size = box.width / PX / STILL_FRAME;
      spot.x = (box.left + box.width / 2 - frame.left) / PX - width / 2;
      spot.y = (box.top + box.height / 2 + window.scrollY - frame.top) / PX;
    }
    draw(0);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = 1 - (event.clientY / window.innerHeight) * 2;
  };
  const onClick = (event: MouseEvent) => {
    const item = items.find(({ element, isKey }) => !isKey && element === event.target);
    if (item) item.target += Math.PI * 2;
  };

  let last = 0;
  // Average time between frames, judged once a second or so.
  let frames = 0;
  let spent = 0;
  const judge = (gap: number) => {
    // Skips the busy first moments, and pauses from switching tabs.
    if (elapsed < 1.5 || gap > 0.5) return;
    frames++;
    spent += gap;
    if (spent < 1.2) return;
    const average = spent / frames;
    frames = 0;
    spent = 0;
    if (average < SLOW_FRAME) return;
    if (quality < QUALITY.length - 1) {
      quality++;
      applyQuality();
    } else if (average > HOPELESS_FRAME) {
      renderer.setAnimationLoop(null);
      onTooSlow();
    }
  };
  measure();
  // The page's height changes when pictures load or a menu opens, and moves everything below.
  const resizing = new ResizeObserver(measure);
  resizing.observe(canvas);
  resizing.observe(root);
  // A box around an object can also grow without changing the page's height, as when the next question is longer.
  for (const { element } of items) {
    for (let box = element.parentElement; box && box !== root; box = box.parentElement) resizing.observe(box);
  }
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  root.addEventListener("click", onClick);
  renderer.setAnimationLoop((now) => {
    const gap = last ? (now - last) / 1000 : 0;
    // Capped, so coming back to a hidden tab doesn't jump.
    const delta = Math.min(gap, 0.05);
    last = now;
    elapsed += delta;
    draw(delta);
    judge(gap);
  });

  return {
    press(label, correct) {
      const item = items.find(({ element }) => element.dataset.object === `key-${label.toLowerCase()}`);
      if (!item) return;
      item.press = 1;
      if (!correct) {
        item.shake = 1;
        return;
      }
      const y = height / 2 - (item.y - window.scrollY / PX);
      for (const p of particles) {
        p.age = 0;
        p.object.visible = true;
        p.object.position.set(item.x, y, 1);
        p.object.scale.setScalar(0.2 + Math.random() * 0.35);
        p.velocity = [(Math.random() - 0.5) * 9, 5 + Math.random() * 5, Math.random() * 3];
        p.turn = (Math.random() - 0.5) * 12;
      }
    },
    dispose() {
      renderer.setAnimationLoop(null);
      resizing.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("click", onClick);
      [...items, ...particles].forEach(({ object }) => disposeObject(object));
      disposeObject(pencil);
      key.dispose();
      environment.dispose();
      renderer.dispose();
    },
  };
}
