import { DirectionalLight, NeutralToneMapping, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { createObject, OBJECT_NAMES, studioEnvironment } from "../../app/components/three/objects";
import { CAMERA_FOV, STUDIO } from "../../app/components/three/studio";

/** Runs in headless Chrome (see build.mjs): returns { name: "data:image/webp;…" }. */
function renderStills(size: number): Record<string, string> {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.toneMapping = NeutralToneMapping;
  const camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 50);
  // The picture is 1.1 units across: a little air round a 1 × 1 object.
  camera.position.z = 0.55 / Math.tan((CAMERA_FOV * Math.PI) / 360);

  const environment = studioEnvironment(renderer).texture;

  const stills: Record<string, string> = {};
  for (const name of OBJECT_NAMES) {
    const scene = new Scene();
    scene.environment = environment;
    scene.environmentIntensity = STUDIO.environment;
    const key = new DirectionalLight("#ffffff", STUDIO.key);
    key.position.set(-3, 5, 7);
    scene.add(key, createObject(name));
    renderer.render(scene, camera);
    stills[name] = renderer.domElement.toDataURL("image/webp", 0.86);
  }
  return stills;
}

Object.assign(window, { renderStills });
