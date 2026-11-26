import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Model } from '../lib/model';

interface Props {
  model: Model | null;
  palette: string[];
  size: number;
}

interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  group: THREE.Group;
  key: THREE.DirectionalLight;
  ground: THREE.Mesh;
  dirty: boolean;
  resetView: (size: number) => void;
}

export function Preview({ model, palette, size }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 1, 5000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 40;
    controls.maxDistance = 900;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d0c4, 1.35));
    // light from the north-west, like a classic hillshade
    const key = new THREE.DirectionalLight(0xfff6ea, 2.7);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.15;
    key.shadow.radius = 3;
    scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xdde8ff, 0.4);
    fill.position.set(120, 80, 160);
    scene.add(fill);

    // model space is z-up (as printed); the viewer is y-up
    const group = new THREE.Group();
    group.rotation.x = -Math.PI / 2;
    scene.add(group);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.16 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);

    const st: Stage = {
      renderer,
      scene,
      camera,
      controls,
      group,
      key,
      ground,
      dirty: true,
      resetView: (s: number) => {
        // back off on narrow panels so the whole coaster stays in view
        const k = 1 / Math.min(1, camera.aspect * 0.92);
        camera.position.set(0, s * 1.75 * k, s * 1.25 * k);
        controls.target.set(0, 2, 0);
        controls.update();
        st.dirty = true;
      },
    };
    stage.current = st;
    st.resetView(sizeRef.current);
    controls.addEventListener('change', () => (st.dirty = true));

    let fitted = false;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      renderer.setSize(r.width, r.height);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
      if (!fitted) {
        fitted = true;
        st.resetView(sizeRef.current);
      }
      st.dirty = true;
    });
    ro.observe(el);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      if (st.dirty) {
        st.dirty = false;
        renderer.render(scene, camera);
      }
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      stage.current = null;
    };
  }, []);

  // geometry
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    for (const child of [...st.group.children]) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      st.group.remove(mesh);
    }
    if (model) {
      for (const body of model.bodies) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(body.positions, 3));
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: palette[body.slot] ?? '#888888',
          roughness: 0.78,
          metalness: 0,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.slot = body.slot;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        st.group.add(mesh);
      }
    }
    const s = sizeRef.current;
    st.key.position.set(-s * 1.0, s * 1.05, -s * 0.8);
    const cam = st.key.shadow.camera;
    cam.left = cam.bottom = -s;
    cam.right = cam.top = s;
    cam.near = 1;
    cam.far = s * 5;
    cam.updateProjectionMatrix();
    st.dirty = true;
    // colours are applied by the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  // colours
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    for (const child of st.group.children) {
      const mesh = child as THREE.Mesh;
      (mesh.material as THREE.MeshStandardMaterial).color.set(palette[mesh.userData.slot] ?? '#888888');
    }
    st.dirty = true;
  }, [palette, model]);

  return (
    <div className="preview">
      <div ref={host} className="preview-host" />
      <button className="ghost-btn preview-reset" onClick={() => stage.current?.resetView(size)}>
        Reset view
      </button>
    </div>
  );
}
