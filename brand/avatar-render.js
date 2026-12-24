
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildCube, FINISHES, LAYERS } from '/src/scene/CubeScene.js';

const q = new URLSearchParams(location.search);
const dark = q.get('bg') === 'dark';
const finish = q.get('finish') || 'graphite';
const BG = dark ? '#171512' : '#f2e9d8';
const INK = dark ? '#8f887c' : '#6f6352';
const SIG = '#e0521b';
document.getElementById('frame').style.background = dark
  ? 'radial-gradient(60% 60% at 50% 52%, #2a221b 0%, #171512 70%)'
  : 'radial-gradient(60% 60% at 50% 52%, #fbf6ec 0%, #f2e9d8 70%)';

// Background network (seeded, so every render is the same).
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const nodes = [];
while (nodes.length < 46) {
  const x = rnd() * 1000, y = rnd() * 1000;
  if (Math.hypot(x - 500, y - 520) > 300) nodes.push([x, y]);
}
const svg = document.getElementById('net');
let out = '';
const seen = new Set();
nodes.forEach((a, i) => {
  nodes.map((b, j) => [j, Math.hypot(a[0] - b[0], a[1] - b[1])]).filter(([j]) => j !== i).sort((x, y) => x[1] - y[1]).slice(0, 3).forEach(([j]) => {
    const k = i < j ? i + '-' + j : j + '-' + i;
    if (seen.has(k)) return;
    seen.add(k);
    const b = nodes[j];
    out += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${INK}" stroke-opacity="0.28" stroke-width="2"/>`;
  });
});
nodes.forEach(([x, y], i) => {
  const hot = i % 6 === 0;
  out += `<circle cx="${x}" cy="${y}" r="${hot ? 7 : 5}" fill="${hot ? SIG : INK}" fill-opacity="${hot ? 0.95 : 0.6}"/>`;
});
svg.innerHTML = q.get('net') === '0' ? '' : out;

// The QUBE, same model as the site.
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = dark ? 1.15 : 1.0;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.AmbientLight(0xffffff, 0.2));
const key = new THREE.DirectionalLight(0xffffff, 1.7);
key.position.set(-4, 6, 5);
scene.add(key);
const rim = new THREE.DirectionalLight(0xff8a50, dark ? 2.2 : 1.3);
rim.position.set(4, 2, -5);
scene.add(rim);

const metal = new THREE.MeshPhysicalMaterial({ color: FINISHES[finish], metalness: 1, roughness: 0.36, clearcoat: 0.4, clearcoatRoughness: 0.3 });
const { cube, layers, cores } = buildCube(metal);
// Slightly opened, so the glowing chip shows.
const open = Number(q.get('open') ?? 0.3);
LAYERS.forEach((l) => { layers[l.key].position.y = layers[l.key].userData.baseY + l.spread * open; });
const c = new THREE.Color();
for (let i = 0; i < 64; i++) {
  const wave = Math.sin(-((i % 8) + Math.floor(i / 8)) * 0.55 + 1.2);
  c.set(0xff6b2c).multiplyScalar(0.5 + 1.6 * Math.max(0, wave) ** 2);
  cores.setColorAt(i, c);
}
cores.instanceColor.needsUpdate = true;
cube.rotation.set(0.42, -0.72, 0);
cube.position.y = -0.02;
scene.add(cube);

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 0.5, 9.2);
camera.lookAt(0, 0.05, 0);
renderer.setSize(1000, 1000, false);
renderer.setPixelRatio(2);
renderer.render(scene, camera);
window.__done = true;
    