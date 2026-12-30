import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, DirectionalLight, Group, Line, LineBasicMaterial,
  Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, RingGeometry, Scene, SphereGeometry,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { assetColor, type CityAsset, type CityConnection } from './cityModel.js';

interface Runtime { renderer: WebGLRenderer; labels: CSS2DRenderer; scene: Scene; camera: PerspectiveCamera; controls: OrbitControls; objects: Group; draw: () => void }
const material = (color: string, roughness = 0.72) => new MeshStandardMaterial({ color, roughness, metalness: 0.08 });

function makeAsset(asset: CityAsset, selected: boolean): Group {
  const group = new Group(); group.position.set(asset.x, 0, asset.z); group.userData.assetId = asset.id;
  const color = selected ? '#f4d48b' : assetColor(asset);
  const add = (geometry: BufferGeometry, tint = color, y = 0, scale = 1) => {
    const mesh = new Mesh(geometry, material(tint)); mesh.position.y = y; mesh.scale.setScalar(scale); mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.userData.assetId = asset.id; group.add(mesh); return mesh;
  };
  if (asset.kind === 'machine') {
    add(new CylinderGeometry(38, 42, 5, 6), color, 2);
    add(new BoxGeometry(24, 20, 24), '#202b3a', 14);
    add(new BoxGeometry(11, 31, 11), color, 38);
    add(new SphereGeometry(5, 12, 8), asset.id === 'district:dispatch' ? '#d1c1ff' : '#9fb0c5', 59);
  } else if (asset.kind === 'agent') {
    add(new BoxGeometry(31, 18, 27), '#252c3b', 9);
    add(new BoxGeometry(26, 28, 22), color, 30);
    const roof = add(new ConeGeometry(22, 16, 4), selected ? '#ffe0a0' : '#a9a9e0', 52); roof.rotation.y = Math.PI / 4;
    add(new BoxGeometry(7, 14, 2), '#e6dcff', 28).position.z = 12;
  } else if (asset.kind === 'session') {
    add(new CylinderGeometry(asset.active ? 11 : 7, asset.active ? 11 : 7, 3, 16), asset.active ? '#a0f1d7' : '#8993a3', 3);
    add(new SphereGeometry(asset.active ? 8 : 5, 14, 10), color, 13);
    if (asset.active) {
      const ring = add(new RingGeometry(13, 15, 24), '#a0f1d7', 1); ring.rotation.x = -Math.PI / 2;
    }
  } else if (asset.kind === 'ticket') {
    add(new BoxGeometry(19, 8, 14), color, 8);
    add(new BoxGeometry(12, 1, 1), '#fff1ce', 13).position.x = -2;
    add(new BoxGeometry(8, 1, 1), '#fff1ce', 11).position.x = 2;
  } else if (asset.kind === 'file') {
    add(new BoxGeometry(12, 16, 3), color, 9);
    add(new BoxGeometry(7, 1, 1), '#e1f3ff', 12).position.z = 2;
    add(new BoxGeometry(7, 1, 1), '#e1f3ff', 8).position.z = 2;
  } else if (asset.kind === 'folder') {
    add(new BoxGeometry(16, 8, 11), color, 8);
    add(new BoxGeometry(7, 3, 11), color, 13).position.x = -4;
  } else {
    const tint = assetColor(asset);
    add(new SphereGeometry(5, 10, 7), tint, 6);
    if (asset.origin === 'human') {
      const diamond = add(new BoxGeometry(6, 6, 6), tint, 6); diamond.rotation.y = Math.PI / 4;
    }
  }
  if (asset.kind === 'machine' || asset.kind === 'agent' || asset.kind === 'ticket' || asset.kind === 'folder') {
    const element = document.createElement('div');
    element.className = `city-world-label label-${asset.kind}`;
    element.textContent = asset.label;
    const label = new CSS2DObject(element);
    label.position.set(0, asset.kind === 'machine' ? 71 : asset.kind === 'agent' ? 70 : asset.kind === 'folder' ? 17 : 22, 0);
    group.add(label);
  }
  return group;
}

function disposeGroup(group: Group) {
  group.traverse(object => {
    if (object instanceof Mesh || object instanceof Line) {
      object.geometry.dispose();
      const mats = Array.isArray(object.material) ? object.material : [object.material];
      for (const mat of mats) mat.dispose();
    }
  });
}

export default function CityCanvas({ assets, connections, selected, onSelect }: {
  assets: CityAsset[]; connections: CityConnection[]; selected?: string; onSelect: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null), runtime = useRef<Runtime | null>(null), select = useRef(onSelect);
  const framed = useRef(false);
  const [failed, setFailed] = useState(false), [ready, setReady] = useState(false);
  select.current = onSelect;

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    let app: Runtime | null = null, observer: ResizeObserver | undefined;
    try {
      const scene = new Scene(); scene.background = null;
      const camera = new PerspectiveCamera(42, 1, 0.1, 5000);
      camera.position.set(440, 500, 560);
      const renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setClearColor('#111722', 1);
      renderer.domElement.setAttribute('aria-label', 'Interactive 3D company activity city');
      renderer.domElement.tabIndex = 0;
      const labels = new CSS2DRenderer();
      labels.domElement.style.position = 'absolute'; labels.domElement.style.inset = '0'; labels.domElement.style.pointerEvents = 'none';
      element.append(renderer.domElement, labels.domElement);
      const keyLight = new DirectionalLight('#fff4dc', 2.4); keyLight.position.set(150, 350, 220); scene.add(keyLight);
      const ambient = new DirectionalLight('#9baed3', 1.45); ambient.position.set(-260, 220, -170); scene.add(ambient);
      const floor = new Mesh(new PlaneGeometry(1900, 1900), material('#171e2a', 0.95)); floor.rotation.x = -Math.PI / 2; floor.position.y = -5; scene.add(floor);
      const grid = new Group();
      const gridMaterial = new LineBasicMaterial({ color: '#2a3444', transparent: true, opacity: 0.43 });
      for (let pos = -900; pos <= 900; pos += 75) {
        const horizontal = new BufferGeometry().setFromPoints([new Vector3(-900, -3, pos), new Vector3(900, -3, pos)]);
        const vertical = new BufferGeometry().setFromPoints([new Vector3(pos, -3, -900), new Vector3(pos, -3, 900)]);
        grid.add(new Line(horizontal, gridMaterial), new Line(vertical, gridMaterial));
      }
      scene.add(grid);
      const objects = new Group(); scene.add(objects);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = false; controls.minDistance = 160; controls.maxDistance = 1450;
      controls.maxPolarAngle = Math.PI * 0.48; controls.target.set(0, 12, 0);
      const draw = () => { if (app) { renderer.render(scene, camera); labels.render(scene, camera); } };
      app = { renderer, labels, scene, camera, controls, objects, draw }; runtime.current = app;
      controls.addEventListener('change', draw);
      observer = new ResizeObserver(() => {
        const width = Math.max(1, element.clientWidth), height = Math.max(1, element.clientHeight);
        camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height, false); labels.setSize(width, height); draw();
      });
      observer.observe(element);
      const raycaster = new Raycaster(), pointer = new Vector2();
      const pick = (event: PointerEvent) => {
        if (event.button !== 0) return;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObjects(objects.children, true)[0]?.object;
        let target = hit ?? undefined;
        while (target && !target.userData.assetId) target = target.parent ?? undefined;
        if (target?.userData.assetId) select.current(String(target.userData.assetId));
      };
      renderer.domElement.addEventListener('pointerup', pick);
      const lost = (event: Event) => { event.preventDefault(); renderer.setAnimationLoop(null); setFailed(true); };
      renderer.domElement.addEventListener('webglcontextlost', lost);
      setReady(true); draw();
      return () => {
        setReady(false); renderer.domElement.removeEventListener('pointerup', pick); renderer.domElement.removeEventListener('webglcontextlost', lost);
        observer?.disconnect(); controls.removeEventListener('change', draw); controls.dispose();
        disposeGroup(objects); disposeGroup(grid); floor.geometry.dispose(); (floor.material as MeshStandardMaterial).dispose();
        renderer.setAnimationLoop(null); renderer.dispose(); renderer.domElement.remove(); labels.domElement.remove(); runtime.current = null; app = null;
      };
    } catch {
      observer?.disconnect(); runtime.current?.controls.dispose(); runtime.current?.renderer.dispose(); runtime.current?.labels.domElement.remove(); runtime.current = null; setFailed(true);
    }
  }, []);

  const drawScene = useCallback(() => {
    const app = runtime.current;
    if (!app) return;
    for (const child of [...app.objects.children]) { app.objects.remove(child); disposeGroup(child as Group); }
    const coords = new Map(assets.map(asset => [asset.id, new Vector3(asset.x, 0, asset.z)]));
    for (const connection of connections) {
      const from = coords.get(connection.from), to = coords.get(connection.to);
      if (!from || !to) continue;
      const route = new BufferGeometry().setFromPoints([new Vector3(from.x, 2, from.z), new Vector3((from.x + to.x) / 2, 2, (from.z + to.z) / 2), new Vector3(to.x, 2, to.z)]);
      const lineColor = connection.kind === 'touches' ? '#5aaed1' : connection.kind === 'works-on' ? '#c79750' : '#566276';
      app.objects.add(new Line(route, new LineBasicMaterial({ color: lineColor, transparent: true, opacity: connection.kind === 'runs-on' ? 0.36 : 0.72 })));
    }
    for (const asset of assets) app.objects.add(makeAsset(asset, selected === asset.id));
    if (assets.length && !framed.current) {
      const minX = Math.min(...assets.map(asset => asset.x)), maxX = Math.max(...assets.map(asset => asset.x));
      const minZ = Math.min(...assets.map(asset => asset.z)), maxZ = Math.max(...assets.map(asset => asset.z));
      const center = new Vector3((minX + maxX) / 2, 8, (minZ + maxZ) / 2);
      const span = Math.max(210, maxX - minX, maxZ - minZ);
      app.controls.target.copy(center);
      app.camera.position.set(center.x + span * .72, center.y + span * .85, center.z + span * .92);
      app.controls.update(); framed.current = true;
    }
    app.draw();
  }, [assets, connections, selected]);

  // Rebuild only when replay state or selection changes. Camera interaction renders on demand.
  useEffect(() => { if (ready) drawScene(); }, [drawScene, ready]);
  return <div className="city-canvas-wrap" data-failed={failed}>
    <div className="city-canvas" ref={host} />
    {failed && <div className="city-renderer-fallback" role="status">3D graphics are unavailable here. Use the activity and asset lists below.</div>}
    {!failed && <div className="city-orbit-hint" aria-hidden="true">DRAG TO ORBIT · SCROLL TO ZOOM</div>}
  </div>;
}
