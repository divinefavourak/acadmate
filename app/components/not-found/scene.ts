import {
  CanvasTexture,
  CircleGeometry,
  DirectionalLight,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  Path,
  PCFShadowMap,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Shape,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { buildPencil, glossMaterial, roundedPolygon, solid, starShape, studioEnvironment } from "../three/objects";

/** Size of the artwork in world units, with room for the pencil and for tilting. */
const FRAME = { width: 6.7, height: 3.7 };
const DEPTH = 0.55;

function fourShape(): Shape {
  const shape = roundedPolygon(
    new Shape(),
    [
      [0.12, 1.2],
      [0.66, 1.2],
      [0.66, -0.28],
      [0.95, -0.28],
      [0.95, -0.72],
      [0.66, -0.72],
      [0.66, -1.2],
      [0.14, -1.2],
      [0.14, -0.72],
      [-0.95, -0.72],
      [-0.95, -0.3],
    ],
    0.09,
  );
  shape.holes.push(
    roundedPolygon(new Path(), [[0.14, 0.46], [0.14, -0.28], [-0.36, -0.28]], 0.05),
  );
  return shape;
}

/** The zero is an answer-sheet bubble, left unshaded. */
function zeroShape(): Shape {
  const shape = new Shape();
  shape.absellipse(0, 0, 1.04, 1.2, 0, Math.PI * 2);
  const hole = new Path();
  hole.absellipse(0, 0, 0.6, 0.76, 0, Math.PI * 2);
  shape.holes.push(hole);
  return shape;
}

function softShadowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(2,8,16,0.75)");
  gradient.addColorStop(0.5, "rgba(2,8,16,0.28)");
  gradient.addColorStop(1, "rgba(2,8,16,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

/**
 * Draws the 3D 404 on `canvas`, sized to its parent. Throws if WebGL is
 * unavailable. With `still` it draws a frame only when something changes.
 * Returns a function that stops it and frees the GPU memory.
 */
export function mountScene(canvas: HTMLCanvasElement, { still }: { still: boolean }): () => void {
  const host = canvas.parentElement!;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 0.1, 60);

  // Soft studio reflections for the glossy finish.
  const environment = studioEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.55;

  const key = new DirectionalLight("#ffffff", 2.4);
  key.position.set(-3, 5, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.03;
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 3, bottom: -3, near: 1, far: 16 });
  const rim = new DirectionalLight("#6be6b8", 1.6);
  rim.position.set(5, 1, -3);
  scene.add(key, rim);

  const art = new Group();
  scene.add(art);

  const gloss = glossMaterial();
  const four = fourShape();
  const digits = [
    { shape: four, x: -2.12, tilt: 0.2, from: "#1a91f0", to: "#0874d4" },
    { shape: zeroShape(), x: 0, tilt: 0, from: "#ffffff", to: "#d8edff" },
    { shape: four, x: 2.12, tilt: -0.2, from: "#16b985", to: "#8cd851" },
  ].map(({ shape, x, tilt, from, to }, i) => {
    const mesh = new Mesh(solid(shape, DEPTH, 0.09, from, to), gloss);
    mesh.position.x = x;
    mesh.rotation.y = tilt;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    art.add(mesh);
    // `spin` eases towards `target`; a tap adds a full turn to the target.
    return { mesh, tilt, phase: i * 1.1, spin: 0, target: 0 };
  });

  // The pencil passes through the bubble: eraser behind, tip towards the viewer.
  const pencil = buildPencil();
  const pencilDirection = new Vector3(0.42, 0.5, -0.76).normalize();
  const pencilHolder = new Group();
  pencilHolder.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), pencilDirection);
  pencilHolder.add(pencil);
  art.add(pencilHolder);

  const star = new Mesh(solid(starShape(), 0.6, 0.11, "#ffd166", "#feb12c"), gloss);
  star.scale.setScalar(0.27);
  star.castShadow = true;
  art.add(star);

  const ground = new Mesh(
    new CircleGeometry(1, 48),
    new MeshBasicMaterial({ map: softShadowTexture(), transparent: true, depthWrite: false }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.scale.set(3.9, 1.5, 1);
  ground.position.y = -1.6;
  scene.add(ground);

  const pointer = new Vector2();
  const lean = new Vector2();
  const raycaster = new Raycaster();

  const draw = (time: number, delta: number) => {
    const ease = 1 - Math.exp(-delta * 5);
    lean.lerp(pointer, ease);
    art.rotation.set(0.06 - lean.y * 0.16, lean.x * 0.32, 0);
    for (const d of digits) {
      d.spin += (d.target - d.spin) * (1 - Math.exp(-delta * 4));
      d.mesh.position.y = Math.sin(time * 1.1 + d.phase) * 0.07;
      d.mesh.rotation.y = d.tilt + d.spin + Math.sin(time * 0.6 + d.phase) * 0.07;
    }
    pencilHolder.position.copy(pencilDirection).multiplyScalar(0.1 + Math.sin(time * 0.9) * 0.14);
    pencil.rotation.y = time * 0.5;
    star.position.set(3.0, 1.22 + Math.sin(time * 1.4) * 0.06, 0.35);
    star.rotation.set(0, Math.sin(time * 0.9) * 0.6, 0.2);
    renderer.render(scene, camera);
  };

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Back off until the whole artwork fits, whichever side is tighter.
    const fitHeight = Math.max(FRAME.height, FRAME.width / camera.aspect);
    camera.position.set(0, 0.35, fitHeight / 2 / Math.tan((camera.fov * Math.PI) / 360) + 0.6);
    camera.lookAt(0, -0.1, 0);
    camera.updateProjectionMatrix();
    draw(elapsed, 0);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    pointer.set((event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2);
  };

  const onClick = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    const at = new Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    );
    raycaster.setFromCamera(at, camera);
    const [hit] = raycaster.intersectObjects(digits.map((d) => d.mesh));
    const digit = digits.find((d) => d.mesh === hit?.object);
    if (digit) digit.target += Math.PI * 2;
  };

  let elapsed = 0;
  let last = 0;
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  if (!still) {
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    canvas.addEventListener("click", onClick);
    renderer.setAnimationLoop((now) => {
      // Capped, so coming back to a hidden tab doesn't jump.
      const delta = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      elapsed += delta;
      draw(elapsed, delta);
    });
  }

  return () => {
    renderer.setAnimationLoop(null);
    observer.disconnect();
    window.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("click", onClick);
    scene.traverse((object: Object3D) => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      const material = object.material as Material & { map?: CanvasTexture | null };
      material.map?.dispose();
      material.dispose();
    });
    key.dispose();
    environment.dispose();
    renderer.dispose();
  };
}
