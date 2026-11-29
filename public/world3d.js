// Money Bags 3D city: a neon night town ("futuristic Tokyo"). Zoomed out, every building has its own
// size and style, matching the work done inside (a glass trading tower, a civic Town Hall with a dome,
// a data centre, a fortress for Cyber, a stacked-books publisher...). Click one and its shell lifts
// away into a dollhouse view: each floor with its desks, decor and agents, and a sky lounge on top
// where free agents hang out.
// Art: Kenney Furniture Kit + Kenney Mini Characters (CC0). Engine: three.js (MIT). See public/assets/LICENSES.md.
import * as THREE from '/vendor/three/build/three.module.js';
import { GLTFLoader } from '/vendor/three/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from '/vendor/three/jsm/utils/SkeletonUtils.js';
import { OrbitControls } from '/vendor/three/jsm/controls/OrbitControls.js';
import { EffectComposer } from '/vendor/three/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/three/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/three/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/three/jsm/postprocessing/OutputPass.js';

const S = 2.4; // Kenney kits are ~1 unit = 1 m at small scale; this sizes them for the town
const SIT_Y = 0.12;
const FH = 3.6; // floor height of the closed building (shell)
const FX = 6.2; // floor spacing in the opened dollhouse view
const WALL_H = 3.0;
const FURN = ['desk', 'chairDesk', 'chair', 'computerScreen', 'computerKeyboard', 'loungeSofa', 'loungeChair', 'kitchenCoffeeMachine', 'plantSmall1', 'plantSmall2', 'pottedPlant', 'tableCoffee', 'bookcaseOpen', 'lampRoundFloor', 'rugRectangle', 'televisionModern', 'kitchenFridgeSmall', 'cabinetTelevision', 'tableRound'];
const CHARS = ['char-female-a', 'char-male-a', 'char-female-b', 'char-male-b', 'char-female-c', 'char-male-c'];

// Japanese for the neon signs (Tokyo vibes)
const JP = { research: '研究所', scripts: '脚本', creative: '創作', social: 'ソーシャル', email: '郵便', ads: '広告', sales: '営業', analytics: '分析', compliance: '法務', dev: '開発', rnd: '研究開発', cyber: 'サイバー', finance: '銀行', 'wall-street': '証券', 'town-hall': '市役所', 'ads-studio': '広告スタジオ', 'digital-kdp': '出版', affiliate: '商店街', 'plot-4': '空き地', 'plot-5': '空き地' };

// City plan: [x, z] centres, building style, footprint, desks per floor, how tall the shell reads.
const HUB = new THREE.Vector3(0, 0, -3);
const SPEC = {
  research: { at: [-64, -44], style: 'lab', w: 11, d: 9, per: 4, tall: 1.3 },
  rnd: { at: [-40, -44], style: 'dome', w: 13, d: 10, per: 5, tall: 1.0 },
  'town-hall': { at: [0, -44], style: 'civic', w: 20, d: 12, per: 4, tall: 1.2 },
  'wall-street': { at: [38, -44], style: 'tower', w: 12, d: 10, per: 5, tall: 2.3 },
  finance: { at: [62, -44], style: 'bank', w: 12, d: 9, per: 4, tall: 1.3 },
  creative: { at: [-64, -18], style: 'gallery', w: 11, d: 9, per: 4, tall: 1.2 },
  scripts: { at: [-40, -18], style: 'townhouse', w: 10, d: 8, per: 4, tall: 1.0 },
  social: { at: [-14, -18], style: 'broadcast', w: 10, d: 9, per: 4, tall: 1.7 },
  ads: { at: [14, -18], style: 'billboard', w: 11, d: 9, per: 4, tall: 1.2 },
  sales: { at: [40, -18], style: 'glass', w: 11, d: 9, per: 4, tall: 1.5 },
  email: { at: [64, -18], style: 'post', w: 10, d: 8, per: 3, tall: 1.0 },
  analytics: { at: [-64, 12], style: 'datacenter', w: 13, d: 9, per: 4, tall: 0.9 },
  compliance: { at: [-40, 12], style: 'court', w: 11, d: 9, per: 3, tall: 1.1 },
  dev: { at: [-14, 12], style: 'workshop', w: 12, d: 9, per: 3, tall: 1.0 },
  cyber: { at: [40, 12], style: 'fortress', w: 11, d: 10, per: 6, tall: 1.8 },
  'ads-studio': { at: [-64, 42], style: 'agency', w: 13, d: 10, per: 3, tall: 1.4 },
  'digital-kdp': { at: [-40, 42], style: 'books', w: 12, d: 10, per: 3, tall: 1.3 },
  affiliate: { at: [-12, 42], style: 'mall', w: 16, d: 10, per: 3, tall: 0.9 },
  'plot-4': { at: [14, 42], style: 'plot', w: 14, d: 10 },
  'plot-5': { at: [40, 42], style: 'plot', w: 14, d: 10 },
};
const PARK = [14, 12];

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const srand = (seed) => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909)) >>> 0) / 4294967296;

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch { return false; }
}

const loader = new GLTFLoader();
const cache = new Map();
function loadGLB(url) {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)));
  return cache.get(url);
}

/** A furniture piece centred on x/z with its base at y=0, scaled to town size. */
async function furniture(name, scale = 1) {
  const g = await loadGLB(`/assets/models/furniture/${name}.glb`);
  const obj = g.scene.clone(true);
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.set(-c.x, -box.min.y, -c.z);
  const pivot = new THREE.Group();
  pivot.add(obj);
  pivot.scale.setScalar(S * scale);
  pivot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return pivot;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.userData.canvas = c;
  return t;
}

const FONT = "'Hiragino Sans','Yu Gothic','Noto Sans JP','IPAGothic',system-ui,sans-serif";
const glowMat = (c, k = 2.4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });

function neonSign(jp, en, color, w = 6, h = 1.6) {
  const tex = canvasTexture(768, 200, (g, W, H) => {
    g.fillStyle = 'rgba(6,8,20,0.88)'; g.fillRect(0, 0, W, H);
    g.strokeStyle = color; g.lineWidth = 6; g.shadowColor = color; g.shadowBlur = 24; g.strokeRect(8, 8, W - 16, H - 16);
    g.fillStyle = '#fff'; g.shadowBlur = 30; g.font = `900 92px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(jp, 34, 92);
    g.shadowBlur = 16; g.fillStyle = color; g.font = `800 40px ${FONT}`; g.textAlign = 'right'; g.fillText(en.toUpperCase(), W - 34, 150);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, side: THREE.DoubleSide }));
  m.material.color.setScalar(1.6);
  return m;
}

/** A tall Tokyo-style vertical sign: characters stacked top to bottom. */
function verticalSign(jp, color, h = 6) {
  const chars = [...jp];
  const tex = canvasTexture(128, 128 * chars.length + 40, (g, W, H) => {
    g.fillStyle = 'rgba(8,6,20,0.92)'; g.fillRect(0, 0, W, H);
    g.strokeStyle = color; g.lineWidth = 6; g.shadowColor = color; g.shadowBlur = 20; g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = '#fff'; g.shadowBlur = 26; g.font = `900 92px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    chars.forEach((ch, i) => g.fillText(ch, W / 2, 84 + i * 128));
  });
  const w = h * (128 / (128 * chars.length + 40));
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), [new THREE.MeshBasicMaterial({ color: '#111' }), new THREE.MeshBasicMaterial({ color: '#111' }), new THREE.MeshBasicMaterial({ color: '#111' }), new THREE.MeshBasicMaterial({ color: '#111' }), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })]);
  m.material[4].color.setScalar(1.7); m.material[5].color.setScalar(1.7);
  return m;
}

function screenTexture(color) {
  return canvasTexture(128, 96, (g, W, H) => {
    g.fillStyle = '#031016'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 9; i++) { g.fillStyle = i % 3 === 0 ? color : '#7cf7d4'; g.fillRect(8 + (i % 2) * 10, 8 + i * 9, 30 + ((i * 37) % 70), 4); }
  });
}

/** Facade windows: a grid of panes, some lit. Each building gets its own pattern. */
function facadeTexture(seed, tint, cols = 8, rows = 8) {
  const r = srand(seed);
  return canvasTexture(256, 256, (g, W, H) => {
    g.fillStyle = '#070917'; g.fillRect(0, 0, W, H);
    const cw = W / cols, ch = H / rows;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const lit = r() < 0.55;
      g.fillStyle = lit ? (r() < 0.2 ? tint : ['#ffe7a8', '#bfe9ff', '#ffd1f0'][(r() * 3) | 0]) : '#121734';
      g.globalAlpha = lit ? 0.65 + r() * 0.35 : 1;
      g.fillRect(x * cw + 3, y * ch + 4, cw - 6, ch - 8);
    }
    g.globalAlpha = 1;
  });
}

export function createWorld3D(container, { colors, onOpen, onAgent }) {
  const W = () => container.clientWidth, H = () => container.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.setSize(W(), H());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050714');
  scene.fog = new THREE.Fog('#070a1f', 190, 380);

  const view = 60;
  const camera = new THREE.OrthographicCamera(-view * (W() / H()), view * (W() / H()), view, -view, -600, 1200);
  const HOME = { zoom: 1.12, phi: 0.95, theta: Math.PI / 4 };
  camera.position.copy(HUB).add(new THREE.Vector3().setFromSphericalCoords(160, HOME.phi, HOME.theta));
  camera.zoom = HOME.zoom;
  camera.updateProjectionMatrix();

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HUB);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.screenSpacePanning = false;
  controls.minZoom = 0.5; controls.maxZoom = 9;
  controls.minPolarAngle = 0.45; controls.maxPolarAngle = 1.3;
  controls.update();

  // ---- lights ----
  const hemi = new THREE.HemisphereLight('#8fb7ff', '#1a0d2e', 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe8d0', 1.5);
  sun.position.set(70, 110, 50);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 360 });
  sun.target.position.copy(HUB);
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight('#ff3fb4', 0.6); rim.position.set(-80, 40, -60); scene.add(rim);
  // one warm light follows the opened building (many point lights would be slow)
  const roomLight = new THREE.PointLight('#ffe3c2', 0, 40, 1.4); scene.add(roomLight);

  // ---- post: neon bloom ----
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(W(), H()), 0.7, 0.45, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const windowTex = canvasTexture(512, 96, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#1b1446'); grd.addColorStop(1, '#3a1650'); g.fillStyle = grd; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; ) { const bw = 18 + Math.random() * 40, bh = 30 + Math.random() * 60; g.fillStyle = '#0a0a1e'; g.fillRect(x, H - bh, bw, bh); for (let y = H - bh + 5; y < H - 4; y += 7) for (let xx = x + 3; xx < x + bw - 3; xx += 6) if (Math.random() < 0.4) { g.fillStyle = ['#22d3ee', '#ff2fb3', '#ffd166'][(Math.random() * 3) | 0]; g.fillRect(xx, y, 2, 3); } x += bw + 2; }
    g.strokeStyle = '#8fa0ff'; g.lineWidth = 3; for (let x = 0; x <= W; x += W / 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  });
  const clock = new THREE.Clock();
  const animated = []; // fns(dt, t)
  const pickables = [];
  const rooms = new Map();
  const people = new Map();
  const labelLayer = document.createElement('div');
  labelLayer.className = 'w3d-labels';
  container.appendChild(labelLayer);
  let focused = null;

  buildEnvironment();
  buildHub();
  buildPark();

  // ---------------------------------------------------------------- environment: slab, streets, skyline, stars, cars
  function buildEnvironment() {
    const starGeo = new THREE.BufferGeometry();
    const pts = [];
    for (let i = 0; i < 2500; i++) { const r = 300 + Math.random() * 80, th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.55; pts.push(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) - 40, r * Math.sin(ph) * Math.sin(th)); }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#cfe1ff', size: 1.2, sizeAttenuation: false, fog: false })));

    // the city slab: pavement blocks
    const gridTex = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#10142b'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(120,140,255,0.10)'; g.lineWidth = 2;
      for (let i = 0; i <= 16; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); }
    });
    gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping; gridTex.repeat.set(19, 13);
    const side = new THREE.MeshStandardMaterial({ color: '#141a3a', metalness: 0.6, roughness: 0.4 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(156, 3, 110), [side, side, new THREE.MeshStandardMaterial({ map: gridTex, metalness: 0.2, roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: '#0a0d20' }), side, side]);
    slab.position.set(0, -1.5, -1);
    slab.receiveShadow = true;
    scene.add(slab);
    const trim = (w, d, x, z, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), glowMat(color, 2.2)); m.position.set(x, -0.05, z); scene.add(m); };
    trim(156, 0.3, 0, 54, '#ff2fb3'); trim(156, 0.3, 0, -56, '#22d3ee'); trim(0.3, 110, 78, -1, '#22d3ee'); trim(0.3, 110, -78, -1, '#ff2fb3');

    // roads with lane markings, crosswalks and traffic
    const road = new THREE.MeshStandardMaterial({ color: '#0b0e22', roughness: 0.9 });
    const dash = canvasTexture(64, 16, (g) => { g.fillStyle = '#0b0e22'; g.fillRect(0, 0, 64, 16); g.fillStyle = '#c8cde8'; g.fillRect(4, 7, 26, 2); });
    dash.wrapS = THREE.RepeatWrapping;
    const lane = (x1, z1, x2, z2, color) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const t = dash.clone(); t.needsUpdate = true; t.repeat.set(len / 4, 1);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 3.2), [road, road, new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }), road, road, road]);
      m.position.set((x1 + x2) / 2, 0.0, (z1 + z2) / 2); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1); m.receiveShadow = true; scene.add(m);
      for (const off of [-1.7, 1.7]) { const e = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.08), glowMat(color, 1.6)); e.position.copy(m.position); e.position.y = 0.05; e.rotation.y = m.rotation.y; e.translateZ(off); scene.add(e); }
      for (let k = 0; k < 4; k++) {
        const car = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.8), new THREE.MeshStandardMaterial({ color: ['#e8e8f0', '#1d2a55', '#ff5d8f', '#ffd166'][k], metalness: 0.6, roughness: 0.35 }));
        body.position.y = 0.35; car.add(body);
        const top = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.35, 0.7), new THREE.MeshStandardMaterial({ color: '#0d1430', metalness: 0.9, roughness: 0.2 })); top.position.set(-0.1, 0.75, 0); car.add(top);
        const lights = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.6), glowMat(k % 2 ? '#fff3c4' : '#ff3355', 3)); lights.position.set(0.76, 0.35, 0); car.add(lights);
        scene.add(car);
        const ph = Math.random(), sp = 0.025 + Math.random() * 0.03, dir = k % 2 ? 1 : -1;
        animated.push((dt, t) => { const u = ((ph + t * sp * dir) % 1 + 1) % 1; car.position.set(x1 + (x2 - x1) * u, 0.05, z1 + (z2 - z1) * u); car.rotation.y = m.rotation.y + (dir < 0 ? Math.PI : 0); car.translateZ(0.8); });
      }
    };
    for (const z of [-31, 27]) lane(-76, z, 76, z, '#22d3ee');
    lane(-76, -3, -9, -3, '#22d3ee'); lane(9, -3, 76, -3, '#22d3ee');
    for (const x of [-52, -27, 27, 52]) lane(x, -55, x, 53, '#ff2fb3');
    // zebra crossings at junctions
    const zebraTex = canvasTexture(64, 64, (g) => { g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, 64, 64); g.fillStyle = '#e8ebff'; for (let i = 0; i < 8; i++) g.fillRect(i * 8 + 1, 0, 4, 64); });
    for (const x of [-52, -27, 27, 52]) for (const z of [-31, -3, 27]) {
      const zb = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), new THREE.MeshBasicMaterial({ map: zebraTex, transparent: true, opacity: 0.55 }));
      zb.rotation.x = -Math.PI / 2; zb.position.set(x, 0.07, z + 2.6); scene.add(zb);
    }

    // street lamps and pink cherry trees along the pavements (instanced: cheap)
    const lampPos = [], treePos = [];
    for (const z of [-31, 27]) for (let x = -72; x <= 72; x += 12) { lampPos.push([x, z - 2.3]); if ((x / 12) % 2) treePos.push([x + 6, z + 2.6]); }
    for (const x of [-52, -27, 27, 52]) for (let z = -50; z <= 50; z += 12) lampPos.push([x + 2.3, z]);
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 3.2, 6), new THREE.MeshStandardMaterial({ color: '#2a3158', metalness: 0.8 }), lampPos.length);
    const bulb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 8, 8), glowMat('#ffe7b0', 3), lampPos.length);
    const mm = new THREE.Matrix4();
    lampPos.forEach(([x, z], i) => { mm.makeTranslation(x, 1.6, z); pole.setMatrixAt(i, mm); mm.makeTranslation(x, 3.25, z); bulb.setMatrixAt(i, mm); });
    scene.add(pole, bulb);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 1.2, 6), new THREE.MeshStandardMaterial({ color: '#3b2533' }), treePos.length);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.0, 0), new THREE.MeshStandardMaterial({ color: '#ff8fc8', emissive: '#7a1f55', emissiveIntensity: 0.6, roughness: 0.8 }), treePos.length);
    treePos.forEach(([x, z], i) => { mm.makeTranslation(x, 0.6, z); trunk.setMatrixAt(i, mm); mm.compose(new THREE.Vector3(x, 1.7, z), new THREE.Quaternion(), new THREE.Vector3(1, 0.85, 1)); crown.setMatrixAt(i, mm); });
    trunk.castShadow = crown.castShadow = true;
    scene.add(trunk, crown);
    // glowing vending machines (very Tokyo)
    for (const [x, z, c] of [[-27 + 2.4, 20, '#22d3ee'], [27 - 2.4, -10, '#ff2fb3'], [-52 + 2.4, -24, '#ffd166'], [52 - 2.4, 34, '#3ecf8e'], [2.5, 27 + 2.4, '#a78bfa']]) {
      const vm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.7), [new THREE.MeshStandardMaterial({ color: '#dfe3f0' }), new THREE.MeshStandardMaterial({ color: '#dfe3f0' }), new THREE.MeshStandardMaterial({ color: '#dfe3f0' }), new THREE.MeshStandardMaterial({ color: '#dfe3f0' }), glowMat(c, 1.8), new THREE.MeshStandardMaterial({ color: '#dfe3f0' })]);
      vm.position.set(x, 0.95, z); vm.castShadow = true; scene.add(vm);
    }

    // skyline: neon towers beyond the edge of town
    const winTex = canvasTexture(64, 256, (g, w, h) => {
      g.fillStyle = '#05060f'; g.fillRect(0, 0, w, h);
      const cols = ['#22d3ee', '#ff2fb3', '#ffd166', '#a78bfa', '#ffffff'];
      for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) if (Math.random() < 0.35) { g.fillStyle = cols[(Math.random() * cols.length) | 0]; g.globalAlpha = 0.5 + Math.random() * 0.5; g.fillRect(x, y, 4, 4); }
    });
    winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping;
    const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#0a0c1c', map: winTex, emissiveMap: winTex, emissive: '#ffffff', emissiveIntensity: 1.4, roughness: 0.5, metalness: 0.4 }), 160);
    const mtx = new THREE.Matrix4();
    let n = 0;
    for (let i = 0; i < 500 && n < 160; i++) {
      const a = Math.random() * Math.PI * 2, r = 125 + Math.random() * 90;
      const x = HUB.x + Math.cos(a) * r, z = HUB.z + Math.sin(a) * r;
      if (x > 45 && z > 45) continue;
      if (Math.abs(x) < 112 && Math.abs(z + 1) < 88) continue; // keep the town's edges clear
      const w = 6 + Math.random() * 10, d = 6 + Math.random() * 10, h = 30 + Math.random() * 110;
      mtx.compose(new THREE.Vector3(x, h / 2 - 90, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d));
      towers.setMatrixAt(n++, mtx);
    }
    towers.count = n;
    scene.add(towers);
    const city = [['マネーバッグス', 'MONEY BAGS', '#ff2fb3', -80, 12, -135], ['東京', 'TOKYO', '#22d3ee', 45, 16, -145], ['未来', 'FUTURE', '#ffd166', -135, 6, 10], ['二十四時間', 'OPEN 24H', '#a78bfa', 125, -2, -75], ['株価', 'MARKETS', '#3ecf8e', -125, 20, -75]];
    for (const [jp, en, c, x, y, z] of city) { const s = neonSign(jp, en, c, 28, 7.5); s.position.set(x, y, z); s.lookAt(x + 100, y + 60, z + 100); scene.add(s); }

    for (let i = 0; i < 18; i++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 1.6, 4, 8), new THREE.MeshStandardMaterial({ color: '#1b2140', metalness: 0.8, roughness: 0.3 }));
      body.rotation.z = Math.PI / 2; car.add(body);
      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), glowMat(i % 3 ? '#ff2fb3' : '#22d3ee', 3));
      tail.position.x = -1.3; car.add(tail);
      scene.add(car);
      const r = 90 + Math.random() * 45, y = 26 + Math.random() * 26, sp = (0.03 + Math.random() * 0.04) * (i % 2 ? 1 : -1), ph = Math.random() * Math.PI * 2;
      animated.push((dt, t) => { const a = ph + t * sp; car.position.set(HUB.x + Math.cos(a) * r, y + Math.sin(t * 0.5 + i) * 1.5, HUB.z + Math.sin(a) * r * 0.75); car.rotation.y = -a + (sp > 0 ? -Math.PI / 2 : Math.PI / 2); });
    }
  }

  // ---------------------------------------------------------------- The Brain hub
  function buildHub() {
    const g = new THREE.Group(); g.position.copy(HUB); scene.add(g);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.6, 1, 48), new THREE.MeshStandardMaterial({ color: '#141a3a', metalness: 0.7, roughness: 0.3 }));
    base.position.y = 0.5; base.receiveShadow = true; g.add(base);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(5.9, 0.12, 8, 96), glowMat('#22d3ee', 2.5)); edge.rotation.x = Math.PI / 2; edge.position.y = 1.02; g.add(edge);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(3.8, 48), new THREE.MeshBasicMaterial({ color: '#0e3a52', transparent: true, opacity: 0.8 })); disc.rotation.x = -Math.PI / 2; disc.position.y = 1.02; g.add(disc);
    const orbit1 = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.06, 8, 64), glowMat('#ff2fb3', 2)); orbit1.position.y = 5; g.add(orbit1);
    const orbit2 = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.05, 8, 64), glowMat('#22d3ee', 2)); orbit2.position.y = 5; g.add(orbit2);
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#22d3ee').multiplyScalar(2), wireframe: true })); core.position.y = 5; g.add(core);
    const heart = new THREE.Mesh(new THREE.SphereGeometry(0.95, 32, 32), glowMat('#ff5fc8', 1.8)); heart.position.y = 5; g.add(heart);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.4, 70, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 35; g.add(beam);
    animated.push((dt, t) => {
      orbit1.rotation.x = t * 0.7; orbit1.rotation.y = t * 0.4;
      orbit2.rotation.y = -t * 0.5; orbit2.rotation.z = t * 0.3;
      core.rotation.y = t * 0.3; core.rotation.x = t * 0.15;
      heart.scale.setScalar(1 + Math.sin(t * 2.2) * 0.06);
    });
    for (const o of [base, core, heart]) { o.userData.room = 'brain'; pickables.push(o); }
    const sign = neonSign('頭脳', 'The Brain', '#22d3ee', 6, 1.6); sign.position.set(0, 8.8, 0); sign.lookAt(100, 8.8 + 95, 100); g.add(sign);
    rooms.set('brain', { id: 'brain', group: g, center: HUB.clone().setY(1), w: 14, d: 14, label: null, floors: [], shell: null });
  }

  // a small shrine park with a torii gate: the town's quiet corner
  function buildPark() {
    const [x, z] = PARK;
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    const grass = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 10), new THREE.MeshStandardMaterial({ color: '#16382e', roughness: 1 })); grass.position.y = 0.15; grass.receiveShadow = true; g.add(grass);
    const red = new THREE.MeshStandardMaterial({ color: '#e0302f', emissive: '#5a0a0a', emissiveIntensity: 0.6 });
    for (const px of [-2, 2]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.2, 10), red); p.position.set(px, 2.4, 1); p.castShadow = true; g.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.5), red); top.position.set(0, 4.5, 1); g.add(top);
    const top2 = new THREE.Mesh(new THREE.BoxGeometry(5, 0.25, 0.4), red); top2.position.set(0, 3.7, 1); g.add(top2);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.22, 0.7), new THREE.MeshStandardMaterial({ color: '#1a1a1a' })); cap.position.set(0, 4.8, 1); g.add(cap);
    for (const [tx, tz] of [[-4, -3], [4, -3], [-4.2, 3], [4.3, 3.2], [0, -3.6]]) {
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.4, 6), new THREE.MeshStandardMaterial({ color: '#3b2533' })); tr.position.set(tx, 1, tz); g.add(tr);
      const cr = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), new THREE.MeshStandardMaterial({ color: '#ff9fd0', emissive: '#7a1f55', emissiveIntensity: 0.55, flatShading: true })); cr.position.set(tx, 2.4, tz); cr.castShadow = true; g.add(cr);
    }
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.8, 8), glowMat('#ffb347', 2)); lantern.position.set(0, 0.9, -1.5); g.add(lantern);
  }

  // ---------------------------------------------------------------- buildings
  /** Split a building's people into floors (by team where it matters), managers first. */
  function floorPlan(b, spec) {
    const ppl = [...(b.people || [])].sort((a, c) => Number(c.manager) - Number(a.manager));
    if (b.kind === 'wallstreet') {
      const lead = ppl.filter((p) => p.manager);
      const groups = [{ name: 'Trading floor leads', ppl: lead }];
      for (const d of b.desks || []) groups.push({ name: `${d.short} desk`, ppl: ppl.filter((p) => !p.manager && p.desk === d.id), color: d.color });
      groups.push({ name: 'Quant pod (both desks)', ppl: ppl.filter((p) => !p.manager && !p.desk) });
      return groups.filter((g) => g.ppl.length);
    }
    if (b.kind === 'hall') return [{ name: 'Mayor’s office', ppl }];
    const per = spec.per || 4;
    const out = [];
    for (let i = 0; i < Math.max(1, ppl.length); i += per) out.push({ name: out.length ? `Floor ${out.length + 1}` : (b.kind === 'business' ? 'HQ office' : 'Work floor'), ppl: ppl.slice(i, i + per) });
    return out;
  }

  async function buildBuilding(b) {
    const spec = SPEC[b.id];
    if (!spec) return;
    const [px, pz] = spec.at;
    const color = b.kind === 'plot' ? '#7c8db5' : b.kind === 'business' ? b.color : b.kind === 'hall' ? '#ffd166' : b.kind === 'wallstreet' ? '#3ecf8e' : colors[b.id] || '#22d3ee';
    const g = new THREE.Group(); g.position.set(px, 0, pz); scene.add(g);
    const { w, d } = spec;
    const room = { id: b.id, kind: b.kind, spec, group: g, w, d, color, floors: [], screens: new Map(), center: new THREE.Vector3(px, 1, pz), open: 0 };
    rooms.set(b.id, room);

    // plinth (always visible)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 0.5, d + 1.4), new THREE.MeshStandardMaterial({ color: '#1a2046', metalness: 0.5, roughness: 0.5 }));
    plinth.position.y = 0.25; plinth.receiveShadow = true; g.add(plinth);
    for (const [bw, bd, x, z] of [[w + 1.4, 0.12, 0, d / 2 + 0.7], [0.12, d + 1.4, w / 2 + 0.7, 0]]) { const e = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.12, bd), glowMat(color, 2.2)); e.position.set(x, 0.5, z); g.add(e); }
    plinth.userData.room = b.id; pickables.push(plinth);

    if (b.kind === 'plot') {
      buildPlot(room);
    } else {
      const plan = floorPlan(b, spec);
      const nFloors = plan.length + 1; // + sky lounge
      room.nFloors = nFloors;
      room.interior = new THREE.Group(); room.interior.position.y = 0.5; room.interior.visible = false; g.add(room.interior);
      for (let i = 0; i < plan.length; i++) room.floors.push(await buildWorkFloor(room, b, plan[i], i));
      room.lounge = await buildLounge(room, b, plan.length);
      room.floors.push(room.lounge);
      room.shell = buildShell(room, b, nFloors);
      g.add(room.shell);
    }
    g.traverse((o) => { if (o.isMesh && !o.userData.agent && !o.userData.room) o.userData.room = b.id; });

    const el = document.createElement('div');
    el.className = 'w3d-label';
    el.style.setProperty('--c', color);
    el.dataset.open = b.id;
    labelLayer.appendChild(el);
    room.label = el;
    room.labelAnchor = new THREE.Vector3(px, (room.shellH || 6) + 2.4, pz);
  }

  // ---- a floor in the dollhouse: slab, two back walls, window strip, elevator, desks, decor
  function floorShell(room, i, name, accent) {
    const { w, d } = room;
    const f = new THREE.Group(); f.position.y = i * FH; f.userData.idx = i;
    room.interior.add(f);
    const tile = canvasTexture(128, 128, (c, W, H) => { c.fillStyle = '#b6bbd2'; c.fillRect(0, 0, W, H); c.strokeStyle = 'rgba(70,80,120,0.25)'; c.lineWidth = 3; c.strokeRect(0, 0, W, H); });
    tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.repeat.set(w / 2.2, d / 2.2);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), [new THREE.MeshStandardMaterial({ color: '#232a52' }), new THREE.MeshStandardMaterial({ color: '#232a52' }), new THREE.MeshStandardMaterial({ map: tile, roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: '#111632' }), new THREE.MeshStandardMaterial({ color: '#232a52' }), new THREE.MeshStandardMaterial({ color: '#232a52' })]);
    slab.position.y = -0.15; slab.receiveShadow = true; f.add(slab);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, 0.1), glowMat(accent || room.color, 2.2)); edge.position.set(0, 0.0, d / 2); f.add(edge);
    const wallMat = new THREE.MeshStandardMaterial({ color: '#262e5a', roughness: 0.6, metalness: 0.2 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(w, WALL_H, 0.25), wallMat); back.position.set(0, WALL_H / 2, -d / 2 + 0.12); back.receiveShadow = true; f.add(back);
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.25, WALL_H, d), wallMat); left.position.set(-w / 2 + 0.12, WALL_H / 2, 0); left.receiveShadow = true; f.add(left);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, 1.1), new THREE.MeshBasicMaterial({ map: windowTex, toneMapped: false })); win.position.set(w * 0.18, 1.9, -d / 2 + 0.26); f.add(win);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, 0.3), glowMat(accent || room.color, 2)); strip.position.set(0, WALL_H, -d / 2 + 0.12); f.add(strip);
    const strip2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, d), glowMat(accent || room.color, 2)); strip2.position.set(-w / 2 + 0.12, WALL_H, 0); f.add(strip2);
    // elevator on the left wall
    const lift = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.2), new THREE.MeshStandardMaterial({ color: '#9aa6d8', metalness: 0.9, roughness: 0.25, emissive: '#1c2450' }));
    lift.rotation.y = Math.PI / 2; lift.position.set(-w / 2 + 0.26, 1.1, d / 2 - 1.3); f.add(lift);
    const liftLight = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.18), glowMat('#7cf7d4', 2.5)); liftLight.rotation.y = Math.PI / 2; liftLight.position.set(-w / 2 + 0.27, 2.4, d / 2 - 1.3); f.add(liftLight);
    const floorTag = { el: document.createElement('div'), anchor: new THREE.Vector3(), f };
    floorTag.el.className = 'w3d-floor';
    floorTag.el.style.setProperty('--c', accent || room.color);
    floorTag.el.textContent = name;
    labelLayer.appendChild(floorTag.el);
    const fl = { group: f, idx: i, name, desks: [], spots: {}, tag: floorTag, lift: [-w / 2 + 1.1, d / 2 - 1.3] };
    return fl;
  }

  async function buildWorkFloor(room, b, plan, i) {
    const fl = floorShell(room, i, plan.name, plan.color);
    const f = fl.group, { w, d } = room;
    const ppl = plan.ppl;
    const cols = Math.max(1, Math.min(3, Math.ceil(ppl.length / 2)));
    const x0 = -w / 2 + 2.6, z0 = -d / 2 + 1.7;
    const slots = ppl.map((_, k) => ({ x: x0 + (k % cols) * 2.4, z: z0 + Math.floor(k / cols) * 2.9 }));
    for (let k = 0; k < slots.length; k++) {
      const s = slots[k];
      const desk = await furniture('desk'); desk.position.set(s.x, 0, s.z); desk.rotation.y = Math.PI; f.add(desk);
      const scr = await furniture('computerScreen'); scr.position.set(s.x, 0.92, s.z - 0.25); scr.rotation.y = Math.PI; f.add(scr);
      const kb = await furniture('computerKeyboard'); kb.position.set(s.x, 0.92, s.z + 0.15); kb.rotation.y = Math.PI; f.add(kb);
      const chair = await furniture('chairDesk'); chair.position.set(s.x, 0, s.z + 0.95); f.add(chair);
      const glowScr = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.55), new THREE.MeshBasicMaterial({ map: screenTexture(plan.color || room.color), toneMapped: false }));
      glowScr.material.color.setScalar(1.8);
      glowScr.position.set(s.x, 1.28, s.z - 0.2);
      glowScr.visible = false; f.add(glowScr);
      const agentId = ppl[k]?.id;
      if (agentId) { glowScr.userData.agent = agentId; scr.traverse((o) => { if (o.isMesh) o.userData.agent = agentId; }); pickables.push(glowScr, scr); room.screens.set(agentId, glowScr); }
      fl.desks.push({ x: s.x, z: s.z + 0.85, agent: agentId });
    }
    // decor: plants, a bookcase, a lamp, a wall screen that suits the work
    const plant = await furniture('pottedPlant'); plant.position.set(w / 2 - 0.8, 0, d / 2 - 0.8); f.add(plant);
    const book = await furniture('bookcaseOpen'); book.position.set(w / 2 - 1.3, 0, -d / 2 + 0.55); f.add(book);
    const lamp = await furniture('lampRoundFloor'); lamp.position.set(-w / 2 + 0.8, 0, -d / 2 + 0.8); f.add(lamp);
    const plant2 = await furniture('plantSmall2'); plant2.position.set(w / 2 - 0.6, 0, 0.3); f.add(plant2);
    f.add(wallScreen(room, b, plan));
    if (b.kind === 'hall') {
      const globe = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd166').multiplyScalar(2), wireframe: true }));
      globe.position.set(3, 1.9, 0.6); f.add(globe);
      animated.push((dt, t) => { globe.rotation.y = t * 0.5; });
      const sofa = await furniture('loungeChair'); sofa.position.set(1.2, 0, 2.2); sofa.rotation.y = Math.PI; f.add(sofa);
    }
    return fl;
  }

  /** The big screen on each floor's back wall shows something that fits the building. */
  function wallScreen(room, b, plan) {
    const kind = b.kind === 'wallstreet' ? 'ticker' : b.id === 'analytics' || b.id === 'finance' ? 'chart' : b.id === 'cyber' ? 'radar' : b.kind === 'hall' ? 'city' : 'board';
    const tex = canvasTexture(256, 128, (g, W, H) => {
      g.fillStyle = '#04111a'; g.fillRect(0, 0, W, H);
      g.strokeStyle = room.color; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
      g.font = `700 16px ${FONT}`; g.fillStyle = '#cfe9ff';
      if (kind === 'ticker') { const syms = ['SPY', 'QQQ', 'EURUSD', 'XAUUSD', 'BRENT', 'COPPER']; syms.forEach((s, i) => { const up = (hash(s + plan.name) % 3) > 0; g.fillStyle = '#cfe9ff'; g.fillText(s, 14, 24 + i * 18); g.fillStyle = up ? '#3ecf8e' : '#ef5d5d'; g.fillText(`${up ? '▲' : '▼'} ${((hash(s) % 90) / 100).toFixed(2)}%`, 120, 24 + i * 18); }); }
      else if (kind === 'chart') { g.strokeStyle = '#3ecf8e'; g.lineWidth = 3; g.beginPath(); for (let x = 0; x < 10; x++) g.lineTo(16 + x * 24, 100 - x * 6 - (hash(String(x) + b.id) % 20)); g.stroke(); g.fillText(b.id === 'finance' ? 'P&L (R)' : 'Revenue', 16, 22); }
      else if (kind === 'radar') { g.strokeStyle = '#ef5d5d'; for (let r = 15; r < 60; r += 15) { g.beginPath(); g.arc(W / 2, H / 2, r, 0, 7); g.stroke(); } g.fillText('THREAT: LOW', 14, 22); }
      else if (kind === 'city') { g.fillText('MONEY BAGS · CITY STATUS', 14, 24); g.fillStyle = '#3ecf8e'; for (let i = 0; i < 5; i++) g.fillRect(14, 40 + i * 16, 60 + (hash(String(i)) % 150), 8); }
      else { g.fillText('TO DO · DOING · DONE', 14, 24); for (let c = 0; c < 3; c++) for (let r = 0; r < 3 - (c === 2 ? 1 : 0); r++) { g.fillStyle = ['#ffd166', '#22d3ee', '#3ecf8e'][c]; g.fillRect(14 + c * 80, 38 + r * 26, 64, 18); } }
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.material.color.setScalar(1.4);
    m.position.set(-room.w * 0.18, 1.9, -room.d / 2 + 0.27);
    return m;
  }

  async function buildLounge(room, b, i) {
    const fl = floorShell(room, i, 'Sky lounge', '#ff2fb3');
    const f = fl.group, { w, d } = room;
    const bx = -w / 2 + 3.6;
    const rug = await furniture('rugRectangle', 0.95); rug.position.set(bx, 0.01, -d / 2 + 2.3); f.add(rug);
    const sofa = await furniture('loungeSofa'); sofa.position.set(bx, 0, -d / 2 + 1.0); f.add(sofa);
    const table = await furniture('tableCoffee'); table.position.set(bx, 0, -d / 2 + 2.4); f.add(table);
    const lc1 = await furniture('loungeChair'); lc1.position.set(bx - 2.0, 0, -d / 2 + 2.5); lc1.rotation.y = Math.PI / 2; f.add(lc1);
    const tvc = await furniture('cabinetTelevision'); tvc.position.set(bx, 0, -d / 2 + 4.2); tvc.rotation.y = Math.PI; f.add(tvc);
    const tv = await furniture('televisionModern'); tv.position.set(bx, 0.85, -d / 2 + 4.2); tv.rotation.y = Math.PI; f.add(tv);
    const coffee = await furniture('kitchenCoffeeMachine'); coffee.position.set(w / 2 - 0.6, 0, -d / 2 + 1.0); coffee.rotation.y = -Math.PI / 2; f.add(coffee);
    const fridge = await furniture('kitchenFridgeSmall'); fridge.position.set(w / 2 - 0.7, 0, -d / 2 + 2.4); fridge.rotation.y = -Math.PI / 2; f.add(fridge);
    const rt = await furniture('tableRound'); rt.position.set(w / 2 - 2.8, 0, d / 2 - 2.0); f.add(rt);
    for (const [cx, cz, r] of [[-0.9, 0, Math.PI / 2], [0.9, 0, -Math.PI / 2]]) { const c = await furniture('chair'); c.position.set(w / 2 - 2.8 + cx, 0, d / 2 - 2.0 + cz); c.rotation.y = r; f.add(c); }
    const p1 = await furniture('pottedPlant'); p1.position.set(w / 2 - 0.7, 0, d / 2 - 0.7); f.add(p1);
    const p2 = await furniture('plantSmall1'); p2.position.set(bx + 1.8, 0, -d / 2 + 0.5); f.add(p2);
    // ping pong table (no CC0 model in the kit, so a simple one)
    if (w >= 11) {
      const pp = new THREE.Group(); pp.position.set(0.6, 0, d / 2 - 1.6); f.add(pp);
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 1.3), new THREE.MeshStandardMaterial({ color: '#1f7a4d' })); top.position.y = 0.8; pp.add(top);
      const net = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 1.3), new THREE.MeshStandardMaterial({ color: '#eee' })); net.position.y = 0.92; pp.add(net);
      for (const [lx, lz] of [[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.8, 0.08), new THREE.MeshStandardMaterial({ color: '#333' })); leg.position.set(lx, 0.4, lz); pp.add(leg); }
    }
    const neon = neonSign('休憩', 'Lounge', '#ff2fb3', 2.6, 0.7); neon.position.set(w * 0.18, 2.75, -d / 2 + 0.28); f.add(neon);
    fl.spots = {
      breakroom: [[bx - 0.7, -d / 2 + 1.15, 0], [bx, -d / 2 + 1.15, 0], [bx + 0.7, -d / 2 + 1.15, 0], [bx - 2.0, -d / 2 + 2.5, Math.PI / 2]],
      coffee: [[w / 2 - 1.6, -d / 2 + 1.0, Math.PI / 2]],
      water: [[w / 2 - 1.7, -d / 2 + 2.4, Math.PI / 2]],
      window: [[w * 0.12, -d / 2 + 1.3, Math.PI], [w * 0.3, -d / 2 + 1.3, Math.PI]],
      chat: [[w / 2 - 3.7, d / 2 - 2.0, Math.PI / 2], [w / 2 - 1.9, d / 2 - 2.0, -Math.PI / 2], [w / 2 - 2.8, d / 2 - 1.0, Math.PI], [w / 2 - 2.8, d / 2 - 3.0, 0]],
    };
    if (w >= 11) fl.spots.breakroom.push([-0.9, d / 2 - 1.6, Math.PI / 2], [2.1, d / 2 - 1.6, -Math.PI / 2]);
    return fl;
  }

  // ---- exteriors: one style per kind of business
  function buildShell(room, b, nFloors) {
    const { w, d, spec, color } = room;
    const sh = new THREE.Group();
    const H0 = nFloors * FH * (spec.tall || 1);
    room.shellH = H0;
    const face = facadeTexture(hash(b.id), color, Math.round(w / 1.4), Math.round(H0 / 1.8));
    const body = (bw, bh, bd, y = 0, x = 0, z = 0, opts = {}) => {
      const t = face.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(bw / w, bh / H0);
      const mat = new THREE.MeshStandardMaterial({ color: opts.color || '#0d1129', map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.8, metalness: opts.metal ?? 0.5, roughness: opts.rough ?? 0.45 });
      const top = new THREE.MeshStandardMaterial({ color: '#161c3d', metalness: 0.6, roughness: 0.5 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), [mat, mat, top, top, mat, mat]);
      m.position.set(x, y + bh / 2 + 0.5, z); m.castShadow = true; m.receiveShadow = true;
      room.facades = room.facades || []; room.facades.push(mat);
      sh.add(m);
      // neon rim around the roof edge (not a full slab, so the roof stays dark)
      for (const [rw, rd, ox, oz] of [[bw + 0.1, 0.14, 0, bd / 2], [bw + 0.1, 0.14, 0, -bd / 2], [0.14, bd + 0.1, bw / 2, 0], [0.14, bd + 0.1, -bw / 2, 0]]) { const rim = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.14, rd), glowMat(color, 2)); rim.position.set(x + ox, y + bh + 0.5, z + oz); sh.add(rim); }
      return m;
    };
    const add = (m, x, y, z) => { m.position.set(x, y, z); m.castShadow = true; sh.add(m); return m; };
    const std = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.4, roughness: 0.5, ...extra });
    // triangular prism lying along x with its ridge pointing up (pediments, roofs)
    const prism = (len, rad, mat) => { const geo = new THREE.CylinderGeometry(rad, rad, len, 3); geo.rotateY(Math.PI / 2); geo.rotateZ(Math.PI / 2); return new THREE.Mesh(geo, mat); };
    const top = H0 + 0.5;
    switch (spec.style) {
      case 'tower': { // glass trading skyscraper with setbacks, a ticker band and a spire
        body(w, H0 * 0.62, d, 0, 0, 0, { metal: 0.9, rough: 0.15 });
        body(w * 0.78, H0 * 0.24, d * 0.78, H0 * 0.62, 0, 0, { metal: 0.9, rough: 0.15 });
        body(w * 0.52, H0 * 0.14, d * 0.52, H0 * 0.86, 0, 0, { metal: 0.9, rough: 0.15 });
        const ticker = canvasTexture(1024, 64, (g, W, H) => { g.fillStyle = '#020a08'; g.fillRect(0, 0, W, H); g.font = `800 40px ${FONT}`; g.textBaseline = 'middle'; let x = 10; for (const [s, v] of [['SPY', '+0.42%'], ['QQQ', '+0.61%'], ['EURUSD', '-0.12%'], ['XAUUSD', '+0.33%'], ['BRENT', '-0.48%'], ['COPPER', '+0.21%'], ['USDZAR', '+0.08%']]) { g.fillStyle = '#d8ffe9'; g.fillText(s, x, H / 2); x += g.measureText(s).width + 12; g.fillStyle = v.startsWith('-') ? '#ff5a6a' : '#3ecf8e'; g.fillText(v, x, H / 2); x += g.measureText(v).width + 40; } });
        ticker.wrapS = THREE.RepeatWrapping;
        const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 1.1, d + 0.3), new THREE.MeshBasicMaterial({ map: ticker, toneMapped: false }));
        band.material.color.setScalar(1.6); band.position.y = H0 * 0.3 + 0.5; sh.add(band);
        animated.push((dt) => { ticker.offset.x = (ticker.offset.x + dt * 0.06) % 1; });
        const spire = add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.25, 8, 8), std('#9aa6d8', { metalness: 0.9 })), 0, top + 4, 0);
        const blink = add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), glowMat('#ff3355', 3)), 0, top + 8.2, 0);
        animated.push((dt, t) => { blink.visible = Math.sin(t * 3) > 0; });
        spire.userData.keep = true;
        break;
      }
      case 'civic': { // Town Hall: wide hall, columns, pediment, golden dome, flag
        body(w, H0, d);
        const col = std('#e8e3d6', { metalness: 0.1, roughness: 0.7 });
        for (let k = 0; k < 7; k++) add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, H0 * 0.8, 12), col), -w / 2 + 1.5 + k * ((w - 3) / 6), H0 * 0.4 + 0.5, d / 2 + 0.8);
        const ped = prism(w + 0.6, 1.6, col); add(ped, 0, H0 * 0.8 + 1.2, d / 2 + 0.6); ped.scale.set(1, 1, 0.5);
        add(new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 1.6, 24), std('#d9c99b')), 0, top + 0.8, -1);
        add(new THREE.Mesh(new THREE.SphereGeometry(3.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), std('#ffcc4d', { metalness: 0.9, roughness: 0.25, emissive: '#5a3a00', emissiveIntensity: 0.5 })), 0, top + 1.6, -1);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), std('#ccc')), 0, top + 6.5, -1);
        const flag = add(new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.MeshStandardMaterial({ color: '#ff2fb3', side: THREE.DoubleSide, emissive: '#5a0030' })), 0.8, top + 8, -1);
        animated.push((dt, t) => { flag.rotation.y = Math.sin(t * 2) * 0.3; });
        break;
      }
      case 'bank': { // Bank: stone columns and a round vault door with a rand sign
        body(w, H0, d, 0, 0, 0, { color: '#2a2440' });
        const col = std('#d8d2c2', { metalness: 0.1, roughness: 0.7 });
        for (let k = 0; k < 5; k++) add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, H0 * 0.7, 12), col), -w / 2 + 1.4 + k * ((w - 2.8) / 4), H0 * 0.35 + 0.5, d / 2 + 0.7);
        const ped = prism(w + 0.4, 1.3, col); add(ped, 0, H0 * 0.7 + 1, d / 2 + 0.5); ped.scale.set(1, 1, 0.5);
        const vault = add(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.3, 32), std('#c9a227', { metalness: 1, roughness: 0.2, emissive: '#3a2a00' })), 0, top + 2, 0);
        vault.rotation.x = Math.PI / 2;
        const r = neonSign('R', 'ZAR', '#ffd166', 2, 1.2); r.position.set(0, top + 2, 0.2); sh.add(r);
        animated.push((dt, t) => { vault.rotation.z = t * 0.4; });
        break;
      }
      case 'lab': { // Research lab: block, glass cylinder wing, satellite dish
        body(w * 0.7, H0, d, 0, -w * 0.15, 0);
        add(new THREE.Mesh(new THREE.CylinderGeometry(w * 0.2, w * 0.2, H0 * 0.8, 24), new THREE.MeshStandardMaterial({ color: '#6ee7f9', transparent: true, opacity: 0.45, emissive: '#0d6a7a', emissiveIntensity: 0.8, metalness: 0.9, roughness: 0.1 })), w * 0.3, H0 * 0.4 + 0.5, 0);
        const dish = add(new THREE.Mesh(new THREE.SphereGeometry(1.6, 20, 10, 0, Math.PI * 2, 0, Math.PI / 3), std('#d8dbe8', { side: THREE.DoubleSide })), -w * 0.15, top + 1.6, 0);
        dish.rotation.x = -Math.PI * 0.7;
        animated.push((dt, t) => { dish.rotation.z = Math.sin(t * 0.3) * 0.8; });
        break;
      }
      case 'dome': { // R&D: octagonal tower under a big glass dome with orbiting ideas
        const oct = add(new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, H0, 8), new THREE.MeshStandardMaterial({ color: '#0d1129', map: face, emissiveMap: face, emissive: '#fff', emissiveIntensity: 0.8 })), 0, H0 / 2 + 0.5, 0);
        room.facades = [oct.material];
        add(new THREE.Mesh(new THREE.SphereGeometry(w / 2 - 0.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#7cf7d4', transparent: true, opacity: 0.35, emissive: '#0f7a5a', emissiveIntensity: 1, metalness: 0.9, roughness: 0.05 })), 0, top, 0);
        const orbit = new THREE.Group(); orbit.position.y = top + 2; sh.add(orbit);
        for (let k = 0; k < 5; k++) { const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8), glowMat(['#ffd166', '#3ecf8e', '#22d3ee', '#ff2fb3', '#a78bfa'][k], 3)); bulb.position.set(Math.cos(k * 1.256) * (w / 2 + 0.8), 0, Math.sin(k * 1.256) * (w / 2 + 0.8)); orbit.add(bulb); }
        animated.push((dt, t) => { orbit.rotation.y = t * 0.5; });
        break;
      }
      case 'townhouse': { // Writers room: brick townhouse with a pitched roof
        body(w, H0, d, 0, 0, 0, { color: '#3a1f2a', metal: 0.1, rough: 0.8 });
        const roof = prism(w + 0.6, d * 0.6, std('#5b2a2a', { roughness: 0.9 })); roof.scale.set(1, 0.55, 1); add(roof, 0, top + d * 0.6 * 0.5 * 0.55, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.8, 0.8), std('#4a2a2a')), w * 0.3, top + 1.6, -d * 0.2);
        break;
      }
      case 'gallery': { // Creative: offset colourful cubes
        const cols = ['#ff7a59', '#ffd166', '#a78bfa'];
        const h = H0 / 3;
        for (let k = 0; k < 3; k++) { const m = body(w - k * 1.2, h, d - k * 1.0, k * h, (k - 1) * 0.9, (1 - k) * 0.5, { color: cols[k], metal: 0.1, rough: 0.6 }); m.material[0].emissiveIntensity = 0.5; }
        add(new THREE.Mesh(new THREE.TorusKnotGeometry(0.8, 0.25, 64, 8), glowMat('#ff7a59', 2)), 0, top + 1.6, 0);
        break;
      }
      case 'broadcast': { // Social: slim tower, spinning ring, a giant like-heart
        body(w * 0.8, H0, d * 0.8);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.3, 9, 8), std('#cfd6ff', { metalness: 0.9 })), 0, top + 4.5, 0);
        const ring = add(new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 8, 48), glowMat('#7b6cd9', 2.5)), 0, top + 3, 0);
        const heart = neonSign('♥', '', '#ff2fb3', 2.2, 2.2); heart.position.set(0, top + 6.5, 0); heart.lookAt(100, top + 100, 100); sh.add(heart);
        animated.push((dt, t) => { ring.rotation.x = Math.PI / 2 + Math.sin(t) * 0.4; ring.rotation.y = t; });
        break;
      }
      case 'billboard': // Paid ads: building with a huge rooftop billboard
      case 'agency': { // Ads Studio: loft with a giant LED screen on the front
        body(w, H0, d);
        const adTex = canvasTexture(512, 256, () => {});
        const paint = (t) => { const c = adTex.userData.canvas, g = c.getContext('2d'); const grd = g.createLinearGradient(0, 0, c.width, c.height); const hue = (t * 40) % 360; grd.addColorStop(0, `hsl(${hue},90%,55%)`); grd.addColorStop(1, `hsl(${(hue + 120) % 360},90%,45%)`); g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.font = `900 92px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(spec.style === 'agency' ? 'AD STUDIO' : '広告', c.width / 2, c.height / 2 - 20); g.font = `700 40px ${FONT}`; g.fillText(spec.style === 'agency' ? 'creatives that sell' : 'NOW SHOWING', c.width / 2, c.height / 2 + 60); adTex.needsUpdate = true; };
        let last = -1; animated.push((dt, t) => { const k = Math.floor(t * 2); if (k !== last) { last = k; paint(t); } });
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, w * 0.4), new THREE.MeshBasicMaterial({ map: adTex, toneMapped: false }));
        if (spec.style === 'agency') { scr.position.set(0, H0 * 0.55 + 0.5, d / 2 + 0.06); }
        else { scr.position.set(0, top + w * 0.25, 0); for (const lx of [-w * 0.3, w * 0.3]) add(new THREE.Mesh(new THREE.BoxGeometry(0.2, w * 0.25, 0.2), std('#444')), lx, top + w * 0.06, 0); }
        sh.add(scr);
        break;
      }
      case 'glass': { // Sales: blue glass office with a $ crown
        body(w, H0, d, 0, 0, 0, { color: '#1b3a7a', metal: 0.95, rough: 0.1 });
        const sign = neonSign('¥$€', 'Sales', '#3ecf8e', 3.4, 1.1); sign.position.set(0, top + 0.9, d / 2 - 0.5); sh.add(sign);
        break;
      }
      case 'post': { // Email: post office with a radio mast
        body(w, H0, d, 0, 0, 0, { color: '#1d2b55' });
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.2, 7, 6), std('#ccc')), w * 0.3, top + 3.5, -d * 0.2);
        const env = neonSign('✉', 'Mail', '#5f8fd9', 2.2, 1.2); env.position.set(-w * 0.15, top + 1, 0); env.lookAt(100, top + 100, 100); sh.add(env);
        break;
      }
      case 'datacenter': { // Analytics: low wide block, blinking server lights, roof fans
        body(w, H0, d, 0, 0, 0, { color: '#0e1630' });
        const lights = [];
        for (let k = 0; k < 10; k++) { const l = add(new THREE.Mesh(new THREE.BoxGeometry(0.12, H0 * 0.7, 0.05), glowMat(k % 2 ? '#4aa3df' : '#3ecf8e', 2.5)), -w / 2 + 1 + k * ((w - 2) / 9), H0 * 0.45 + 0.5, d / 2 + 0.03); lights.push(l); }
        animated.push((dt, t) => { lights.forEach((l, k) => { l.visible = Math.sin(t * 4 + k * 1.7) > -0.3; }); });
        for (const fx of [-w * 0.25, w * 0.25]) { const fan = add(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.4, 16), std('#2a3158')), fx, top + 0.2, 0); const blade = add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.05, 0.3), std('#9aa6d8')), fx, top + 0.45, 0); animated.push((dt, t) => { blade.rotation.y = t * 6; }); fan.userData.k = 1; }
        break;
      }
      case 'court': { // Compliance: courthouse with columns and pediment
        body(w, H0, d, 0, 0, 0, { color: '#2a2a3a' });
        const col = std('#e6e1d3', { metalness: 0.1, roughness: 0.7 });
        for (let k = 0; k < 4; k++) add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, H0 * 0.8, 12), col), -w / 2 + 1.6 + k * ((w - 3.2) / 3), H0 * 0.4 + 0.5, d / 2 + 0.7);
        const ped = prism(w + 0.4, 1.5, col); add(ped, 0, H0 * 0.8 + 1.1, d / 2 + 0.5); ped.scale.set(1, 1, 0.5);
        const scales = neonSign('⚖', 'Rules', '#8c8c6a', 2, 1.1); scales.position.set(0, top + 0.9, 0); scales.lookAt(100, top + 100, 100); sh.add(scales);
        break;
      }
      case 'workshop': { // Engineering: sawtooth factory roof, roller door
        body(w, H0, d, 0, 0, 0, { color: '#2b2f3a', metal: 0.3 });
        for (let k = 0; k < 4; k++) { const t = prism(d, 1.1, std('#46506a')); t.rotation.y = Math.PI / 2; add(t, -w / 2 + 1.5 + k * ((w - 3) / 3), top + 0.55, 0); }
        add(new THREE.Mesh(new THREE.PlaneGeometry(3, 2.2), std('#ffb000', { emissive: '#4a3000' })), w * 0.2, 1.6, d / 2 + 0.03);
        break;
      }
      case 'fortress': { // Cyber: dark hex tower, rotating shield, sweeping red scanner
        const hexm = new THREE.MeshStandardMaterial({ color: '#0a0d1a', map: face, emissiveMap: face, emissive: '#ff5566', emissiveIntensity: 0.5, metalness: 0.8, roughness: 0.3 });
        add(new THREE.Mesh(new THREE.CylinderGeometry(w / 2 - 0.4, w / 2, H0, 6), hexm), 0, H0 / 2 + 0.5, 0);
        room.facades = [hexm];
        const shield = add(new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#22d3ee').multiplyScalar(2), wireframe: true })), 0, top + 3, 0);
        const scan = add(new THREE.Mesh(new THREE.ConeGeometry(4, 10, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#ff3355', transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })), 0, top + 3, 0);
        scan.rotation.z = Math.PI / 2.4;
        animated.push((dt, t) => { shield.rotation.y = t * 0.6; shield.rotation.x = t * 0.2; scan.rotation.y = t * 0.8; });
        break;
      }
      case 'books': { // Digital & KDP: a publisher shaped like a stack of books
        const cols = ['#8f6ad8', '#ff7a9a', '#5fc9b0', '#ffd166'];
        const h = H0 / 4;
        for (let k = 0; k < 4; k++) { const m = body(w - (k % 2) * 1.0, h * 0.95, d - (k % 2 ? 0.6 : 0), k * h, (k % 2 ? 0.4 : -0.3), 0, { color: cols[k], metal: 0.1, rough: 0.7 }); m.material[0].emissiveIntensity = 0.45; m.rotation.y = (k - 1.5) * 0.04; }
        const pencil = add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 6, 6), std('#ffcc33')), w * 0.25, top + 0.6, 0); pencil.rotation.z = Math.PI / 2.6;
        break;
      }
      case 'mall': { // Affiliate: low shopping arcade, striped awnings, rooftop SALE sign and parcels
        body(w, H0, d, 0, 0, 0, { color: '#14213d' });
        const cols = ['#3aa57a', '#ffd166', '#ff7a9a', '#22d3ee'];
        for (let k = 0; k < 4; k++) { const aw = add(new THREE.Mesh(new THREE.BoxGeometry(w / 4 - 0.3, 0.12, 1.4), std(cols[k], { emissive: cols[k], emissiveIntensity: 0.25 })), -w / 2 + w / 8 + k * (w / 4), FH * 0.75, d / 2 + 0.6); aw.rotation.x = 0.25; }
        const sale = neonSign('セール', 'Deals', '#3aa57a', 5, 1.4); sale.position.set(0, top + 1.1, 0); sale.lookAt(100, top + 100, 100); sh.add(sale);
        for (let k = 0; k < 5; k++) add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.6), std('#b98a52')), w / 2 + 1 + (k % 2) * 0.3, 0.8 + Math.floor(k / 2) * 0.6, d / 2 - 1 - k * 0.2);
        break;
      }
      default: body(w, H0, d);
    }
    // a vertical Tokyo sign on the front corner of most buildings, plus the English name
    if (JP[b.id] && !['civic', 'mall'].includes(spec.style)) { const v = verticalSign(JP[b.id], color, Math.min(H0 * 0.7, 7)); v.position.set(w / 2 + 0.25, Math.min(H0 * 0.7, 7) / 2 + 1.4, d / 2 - 0.4); v.rotation.y = Math.PI / 2; sh.add(v); }
    else if (JP[b.id]) { const s = neonSign(JP[b.id], b.name, color, 6, 1.5); s.position.set(0, H0 * 0.92 + 0.5, d / 2 + 1.0); sh.add(s); }
    sh.traverse((o) => { if (o.isMesh) { o.userData.room = b.id; pickables.push(o); } });
    return sh;
  }

  function buildPlot(room) {
    const { w, d, group: g, id } = room;
    const holo = new THREE.Mesh(new THREE.BoxGeometry(w - 1, 8, d - 1), new THREE.MeshBasicMaterial({ color: '#22d3ee', wireframe: true, transparent: true, opacity: 0.25 }));
    holo.position.y = 4.5; g.add(holo);
    animated.push((dt, t) => { holo.material.opacity = 0.16 + Math.sin(t * 1.5 + w) * 0.08; });
    // a little construction crane: this plot is waiting for the next business
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.4, 12, 0.4), new THREE.MeshStandardMaterial({ color: '#ffb000' })); mast.position.set(-w / 2 + 1.2, 6.5, -d / 2 + 1.2); g.add(mast);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: '#ffb000' })); jib.position.set(-w / 2 + 4.5, 12.4, -d / 2 + 1.2); g.add(jib);
    animated.push((dt, t) => { jib.position.x = -w / 2 + 1.2 + Math.cos(t * 0.2) * 3.3; jib.position.z = -d / 2 + 1.2 + Math.sin(t * 0.2) * 3.3; jib.rotation.y = -t * 0.2; });
    const sign = neonSign('空き地', 'For lease', '#7c8db5', 4, 1.1); sign.position.set(0, 1.4, d / 2 - 0.2); g.add(sign);
    room.shellH = 9;
  }

  // ---------------------------------------------------------------- characters
  async function makePerson(p) {
    const idx = hash(p.id) % CHARS.length;
    const gltf = await loadGLB(`/assets/models/characters/${CHARS[idx]}.glb`);
    const obj = SkeletonUtils.clone(gltf.scene);
    obj.scale.setScalar(S * 0.95);
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.agent = p.id; o.frustumCulled = false; } });
    const root = new THREE.Group(); root.add(obj);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(colors[p.dept] || '#22d3ee').multiplyScalar(2), side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.userData.agent = p.id; root.add(ring);
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(128, 96, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.roundRect(8, 8, 112, 60, 22); g.fill(); g.beginPath(); g.moveTo(40, 66); g.lineTo(30, 90); g.lineTo(62, 66); g.fill(); g.fillStyle = '#ff2fb3'; for (const x of [40, 64, 88]) { g.beginPath(); g.arc(x, 38, 8, 0, 7); g.fill(); } }), depthTest: false }));
    bubble.scale.set(1.0, 0.75, 1); bubble.position.y = 2.6; bubble.visible = false; root.add(bubble);
    const mixer = new THREE.AnimationMixer(obj);
    const clip = (n) => THREE.AnimationClip.findByName(gltf.animations, n);
    const actions = Object.fromEntries(['idle', 'walk', 'sit', 'emote-yes', 'interact-right'].map((n) => [n, clip(n) ? mixer.clipAction(clip(n)) : null]));
    pickables.push(obj, ring);
    const person = { id: p.id, root, obj, mixer, actions, bubble, current: null, target: null, floor: null, room: null };
    play(person, 'idle');
    return person;
  }

  function play(person, name) {
    if (person.current === name || !person.actions[name]) return;
    const next = person.actions[name];
    next.reset().fadeIn(0.25).play();
    if (person.current && person.actions[person.current]) person.actions[person.current].fadeOut(0.25);
    person.current = name;
  }

  // Where should this person be (which floor, local x/z), and doing what?
  function placement(room, p, used) {
    let deskFloor = null, desk = null;
    for (const fl of room.floors) { const dk = fl.desks.find((x) => x.agent === p.id); if (dk) { deskFloor = fl; desk = dk; break; } }
    if (p.status === 'working' || p.location === 'desk' || (p.manager && p.status !== 'home')) {
      if (desk) return { floor: deskFloor, x: desk.x, y: SIT_Y, z: desk.z, rot: Math.PI, pose: 'sit' };
    }
    if (p.status === 'home') return null;
    const L = room.lounge;
    if (!L) return null;
    const kind = p.location === 'chat' ? 'chat' : L.spots[p.location] ? p.location : 'breakroom';
    const list = L.spots[kind] || L.spots.breakroom;
    const k = (used[kind] = (used[kind] || 0) + 1) - 1;
    const [sx, sz, rot] = list[k % list.length];
    const ring = Math.floor(k / list.length);
    const ox = ring * 0.8 * ((k % 2) ? 1 : -1), oz = ring * 0.6;
    const seated = kind === 'breakroom' && ring === 0;
    const pose = seated ? 'sit' : kind === 'chat' ? 'talk' : 'idle';
    return { floor: L, x: sx + ox, y: seated ? SIT_Y + 0.05 : 0, z: sz + oz, rot: seated ? (rot ?? 0) : rot, pose };
  }

  // ---------------------------------------------------------------- update from server state
  let building = null;
  async function ensureBuilt(state) {
    if (building) return building;
    building = (async () => {
      await Promise.all(FURN.map((n) => loadGLB(`/assets/models/furniture/${n}.glb`)));
      await Promise.all(CHARS.map((n) => loadGLB(`/assets/models/characters/${n}.glb`)));
      for (const b of state.buildings) if (b.kind !== 'brain') await buildBuilding(b);
      for (const b of state.buildings) for (const p of b.people || []) if (!people.has(p.id)) { const pp = await makePerson(p); pp.room = b.id; people.set(p.id, pp); }
      // glowing data lines from The Brain to every building, with packets when it is busy
      for (const room of rooms.values()) {
        if (room.id === 'brain' || room.kind === 'plot') continue;
        const a = HUB.clone().setY(0.1), bpt = room.center.clone().setY(0.1);
        const len = bpt.distanceTo(a);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, len), new THREE.MeshBasicMaterial({ color: new THREE.Color(room.color).multiplyScalar(0.9), transparent: true, opacity: 0.35 }));
        strip.position.copy(a).add(bpt).multiplyScalar(0.5); strip.lookAt(bpt.x, strip.position.y, bpt.z); scene.add(strip);
        const packet = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), glowMat(room.color, 3));
        scene.add(packet);
        const ph = Math.random();
        animated.push((dt, t) => { packet.visible = room.busy > 0; const u = (ph + t * 0.12) % 1; packet.position.lerpVectors(bpt, a, u).setY(0.35); });
      }
      ready = true;
    })();
    return building;
  }

  let ready = false;
  async function update(state) {
    await ensureBuilt(state);
    const night = state.clock.minute < 7 * 60 || state.clock.minute >= 19 * 60;
    hemi.intensity = night ? 0.75 : 1.15;
    sun.intensity = night ? 0.5 : 1.5;
    for (const b of state.buildings) {
      const room = rooms.get(b.id);
      if (!room) continue;
      const ppl = b.people || [];
      const working = ppl.filter((p) => p.status === 'working').length;
      const free = ppl.filter((p) => p.status === 'idle').length;
      room.busy = working;
      const off = b.switch && b.switch !== 'run';
      // lit windows follow how busy the building is
      const glow = off ? 0.15 : 0.35 + (ppl.length ? working / ppl.length : 0) * 1.3 + (night ? 0.2 : 0);
      for (const m of room.facades || []) m.emissiveIntensity = glow;
      if (room.label) {
        const rate = state.currency?.usdzar || 18;
        const sub = b.kind === 'business' ? `R${((b.today?.revenue || 0) * rate).toFixed(0)} today · mock` : b.kind === 'plot' ? (b.tagline || '').replace('Reserved: ', '') : b.kind === 'wallstreet' ? b.desks.map((d) => `${d.short} L${d.level}`).join(' · ') : b.kind === 'hall' ? 'Mayor + command center' : b.dept || '';
        const html = `<div class="t"><i></i>${b.kind === 'plot' ? `Plot ${b.plot}` : b.name}${off ? ` <b class="off">${b.switch.toUpperCase()}</b>` : ''}</div><div class="s">${sub}</div>${ppl.length ? `<div class="c"><span class="w">● ${working}</span> working <span class="f">● ${free}</span> free</div>` : ''}`;
        if (room.label.__html !== html) { room.label.innerHTML = html; room.label.__html = html; }
      }
      const used = {};
      for (const p of ppl) {
        const person = people.get(p.id);
        if (!person) continue;
        const scr = room.screens.get(p.id);
        if (scr) scr.visible = p.status === 'working';
        const where = placement(room, p, used);
        if (!where) { person.root.visible = false; person.target = null; continue; }
        if (person.floor !== where.floor) {
          // change floors: step out of the lift on the new floor, then walk
          where.floor.group.add(person.root);
          const fresh = !person.floor;
          person.floor = where.floor;
          if (fresh) person.root.position.set(where.x, where.y, where.z);
          else person.root.position.set(where.floor.lift[0], 0, where.floor.lift[1]);
        }
        person.root.visible = true;
        person.target = where;
        person.bubble.visible = p.location === 'chat' && p.status === 'idle';
      }
    }
  }

  // ---------------------------------------------------------------- open / close a building (dollhouse)
  function setOpen(room, open) {
    if (!room || !room.interior) return;
    room.targetOpen = open ? 1 : 0;
    if (open) room.interior.visible = true;
  }

  // ---------------------------------------------------------------- loop
  const tmp = new THREE.Vector3();
  let raf = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
    controls.update();
    for (const fn of animated) fn(dt, t);
    // animate building opening: the shell drops into the ground while floors spread apart
    for (const room of rooms.values()) {
      if (!room.interior) continue;
      const sinkT = room.sunk ? 1 : 0;
      room.sink = (room.sink || 0) + (sinkT - (room.sink || 0)) * Math.min(1, dt * 6);
      if (room.targetOpen == null) { room.shell.position.y = -room.sink * (room.shellH + 2); room.shell.visible = room.sink < 0.98; continue; }
      const k = room.open + ((room.targetOpen - room.open) * Math.min(1, dt * 6));
      room.open = Math.abs(k - room.targetOpen) < 0.002 ? room.targetOpen : k;
      const down = Math.max(room.open, room.sink);
      room.shell.visible = down < 0.98;
      room.shell.position.y = -down * (room.shellH + 2);
      room.shell.scale.y = 1 - room.open * 0.6;
      room.floors.forEach((fl, i) => { fl.group.position.y = i * (FH + (FX - FH) * room.open); });
      room.interior.visible = room.open > 0.02;
    }
    for (const person of people.values()) {
      const room = rooms.get(person.room);
      if (!room?.interior?.visible) continue; // nobody to animate inside a closed building
      person.mixer.update(dt);
      const tg = person.target;
      if (!tg || !person.root.visible) continue;
      const pos = person.root.position;
      const flat = Math.hypot(tg.x - pos.x, tg.z - pos.z);
      if (flat > 0.08) {
        play(person, 'walk');
        const step = Math.min(flat, dt * 3.2);
        const ang = Math.atan2(tg.x - pos.x, tg.z - pos.z);
        person.root.rotation.y = ang;
        pos.x += Math.sin(ang) * step;
        pos.z += Math.cos(ang) * step;
        pos.y += (0 - pos.y) * 0.3;
      } else {
        pos.y += (tg.y - pos.y) * 0.3;
        person.root.rotation.y += ((tg.rot ?? 0) - person.root.rotation.y) * 0.25;
        play(person, tg.pose === 'sit' ? 'sit' : tg.pose === 'talk' ? ((Math.floor(t / 3) + hash(person.id)) % 2 ? 'emote-yes' : 'idle') : 'idle');
      }
    }
    // labels: compact pills when zoomed out, full cards when zoomed in; floor tags for the open building
    const w = W(), h = H();
    const compact = camera.zoom < 2.2;
    if (labelLayer.__compact !== compact) { labelLayer.__compact = compact; labelLayer.classList.toggle('compact', compact); }
    const place = (el, v, show) => {
      tmp.copy(v).project(camera);
      const x = (tmp.x * 0.5 + 0.5) * w, y = (-tmp.y * 0.5 + 0.5) * h;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.display = show && tmp.z < 1 && x > -200 && x < w + 50 && y > -80 && y < h + 50 ? '' : 'none';
    };
    for (const room of rooms.values()) {
      if (room.label) {
        const openH = room.floors.length ? room.floors.length * FX + 1 : room.shellH;
        room.labelAnchor.y = 0.5 + (room.open > 0.5 ? openH : room.shellH) + 2.4;
        place(room.label, room.labelAnchor, true);
      }
      for (const fl of room.floors) {
        fl.tag.anchor.set(room.group.position.x - room.w / 2, fl.group.position.y + 0.5 + WALL_H + 0.3, room.group.position.z + room.d / 2);
        place(fl.tag.el, fl.tag.anchor, room.open > 0.6);
      }
    }
    roomLight.intensity = focused && rooms.get(focused)?.interior ? 70 : 0;
    composer.render();
  }
  frame();

  // ---------------------------------------------------------------- picking + focus
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || e.button !== 0) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    for (const hit of ray.intersectObjects(pickables, true)) {
      if (!shown(hit.object)) continue;
      let o = hit.object;
      while (o && !o.userData.agent && !o.userData.room) o = o.parent;
      if (!o) continue;
      if (o.userData.agent) { onAgent(o.userData.agent); return; }
      if (o.userData.room) { focus(o.userData.room); onOpen(o.userData.room); return; }
    }
  });
  renderer.domElement.addEventListener('mousemove', (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    renderer.domElement.style.cursor = ray.intersectObjects(pickables, true).some((h) => shown(h.object)) ? 'pointer' : 'grab';
  });

  let tween = null;
  /** Fly to a building and open it into its floors (or back home with id 'brain' and a zoom). */
  function focus(id, zoom) {
    const room = rooms.get(id);
    if (!room) return;
    for (const r of rooms.values()) if (r !== room) setOpen(r, false);
    const opening = zoom == null && !!room.interior;
    setOpen(room, opening);
    // buildings standing between the camera and the opened one step aside (sink) so the floors are visible
    for (const r of rooms.values()) {
      if (!r.shell || r === room) continue;
      const dx = r.center.x - room.center.x, dz = r.center.z - room.center.z;
      r.sunk = opening && dx + dz > 4 && dx + dz < 70 && Math.abs(dx - dz) < 34;
    }
    focused = opening ? id : null;
    const openH = opening ? room.floors.length * FX : 4;
    const fitH = opening ? openH + 6 : Math.max(room.w, room.d) * 1.6;
    const z1 = zoom ?? Math.min(7.5, Math.max(1.6, 120 / Math.max(fitH * 1.25, (room.w + room.d) * 1.15)));
    const phi1 = zoom != null ? HOME.phi : opening ? 1.18 : 0.95;
    const to = room.center.clone().setY(opening ? openH / 2 : 1);
    if (zoom == null) {
      // the drawer covers the right side: shift so the building sits in the visible left part
      const right = new THREE.Vector3(1, 0, -1).normalize();
      const frustumW = (camera.right - camera.left) / z1;
      const drawerFrac = Math.min(0.55, 760 / Math.max(1, W()));
      to.addScaledVector(right, frustumW * drawerFrac * 0.5);
    }
    const from = controls.target.clone();
    const sph0 = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const theta1 = zoom != null || opening ? HOME.theta : sph0.theta;
    const z0 = camera.zoom, start = performance.now();
    cancelAnimationFrame(tween);
    const stepT = () => {
      const u = Math.min(1, (performance.now() - start) / 800), e = 1 - Math.pow(1 - u, 3);
      controls.target.lerpVectors(from, to, e);
      const sp = new THREE.Spherical(160, sph0.phi + (phi1 - sph0.phi) * e, sph0.theta + (theta1 - sph0.theta) * e);
      camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sp));
      camera.zoom = z0 + (z1 - z0) * e; camera.updateProjectionMatrix();
      if (u < 1) tween = requestAnimationFrame(stepT);
    };
    stepT();
    roomLight.position.copy(room.center).setY(openH + 4);
  }
  function home() { focus('brain', HOME.zoom); }

  function resize() {
    const a = W() / H();
    camera.left = -view * a; camera.right = view * a; camera.top = view; camera.bottom = -view;
    camera.updateProjectionMatrix();
    renderer.setSize(W(), H());
    composer.setSize(W(), H());
  }
  const ro = new ResizeObserver(resize); ro.observe(container);

  function dispose() {
    cancelAnimationFrame(raf); ro.disconnect();
    renderer.dispose(); composer.dispose?.();
    container.innerHTML = '';
  }

  /** Screen position of an agent (used by the screenshot test). */
  function debugAgentScreen(id) {
    const p = people.get(id); if (!p || !shown(p.root)) return null;
    const v = p.root.getWorldPosition(new THREE.Vector3()); v.y += 1.2; v.project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  }

  return { update, focus, home, dispose, ready: () => ready, debugAgentScreen, isOpen: (id) => (rooms.get(id)?.open || 0) > 0.9 };
}
