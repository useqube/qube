import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Conveyors, Network } from './Extras.js';

export const FINISHES = {
  graphite: 0x2c2c2f,
  silver: 0xc9c9cd,
  copper: 0xb5744c,
};

// The cube is 2 units tall, built from four stacked layers (top to bottom).
// `spread` is how far each layer moves vertically in the exploded view.
export const LAYERS = [
  { key: 'lid', y: 0.55, spread: 1.45 },
  { key: 'cooling', y: -0.15, spread: 0.5 },
  { key: 'chip', y: -0.45, spread: -0.25 },
  { key: 'base', y: -0.75, spread: -1.0 },
];

const PARTICLES = 6000;
const SIGNAL = new THREE.Color(0xff6b2c);

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ---------- Particles: dust that assembles into the cube's outline ----------

const particleVertex = /* glsl */ `
  attribute vec3 aDust;
  attribute vec3 aCube;
  attribute float aRand;
  uniform float uTime;
  uniform float uStage;
  uniform float uDisperse;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform mat4 uCubeMatrix;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 dust = aDust + vec3(sin(uTime * 0.2 + aRand * 20.0), cos(uTime * 0.15 + aRand * 12.0), 0.0) * 0.3;
    vec3 cube = (uCubeMatrix * vec4(aCube, 1.0)).xyz;
    float e = clamp((uStage - aRand * 0.35) / 0.65, 0.0, 1.0);
    e = e * e * (3.0 - 2.0 * e);
    vec3 pos = mix(dust, cube, e);
    pos += normalize(cube - (uCubeMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + 0.0001) * uDisperse * (1.5 + aRand * 4.0);

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixelRatio * (0.5 + aRand) * (6.0 / -mv.z);

    vec3 paper = vec3(0.09, 0.08, 0.07);  // ink on a light page
    vec3 dim = vec3(0.26, 0.24, 0.21);
    vec3 signal = vec3(1.0, 0.42, 0.17);
    vColor = aRand > 0.95 ? signal : mix(dim, paper, fract(aRand * 7.0));
    vAlpha = (0.35 + 0.65 * fract(aRand * 13.0)) * (0.75 + 0.25 * sin(uTime * 2.0 + aRand * 40.0));
    vAlpha *= 1.0 - uDisperse * 0.85;
  }
`;

const particleFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor, a * a * vAlpha);
  }
`;

function cubeSurfacePoint(v) {
  // Most points sit on the 12 edges so the cube outline reads clearly.
  const r = () => Math.random() * 2 - 1;
  const s = () => (Math.random() < 0.5 ? -1 : 1);
  if (Math.random() < 0.65) {
    const axis = Math.floor(Math.random() * 3);
    const p = [s(), s(), s()];
    p[axis] = r();
    return v.set(p[0], p[1], p[2]);
  }
  const face = Math.floor(Math.random() * 3);
  const p = [r(), r(), r()];
  p[face] = s();
  return v.set(p[0], p[1], p[2]);
}

function buildParticles() {
  const dust = new Float32Array(PARTICLES * 3);
  const cube = new Float32Array(PARTICLES * 3);
  const rand = new Float32Array(PARTICLES);
  const v = new THREE.Vector3();
  for (let i = 0; i < PARTICLES; i++) {
    v.randomDirection().multiplyScalar(5 + Math.random() * 10);
    dust.set([v.x, v.y, v.z * 0.6], i * 3);
    cubeSurfacePoint(v);
    cube.set([v.x, v.y, v.z], i * 3);
    rand[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3));
  geo.setAttribute('aDust', new THREE.BufferAttribute(dust, 3));
  geo.setAttribute('aCube', new THREE.BufferAttribute(cube, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 30);
  return geo;
}

// ---------- The QUBE product model ----------

export function buildCube(metal) {
  const cube = new THREE.Group();
  const layers = {};
  const glowMaterials = [];

  // Base: brushed metal block with an LED line and a power dot.
  const base = new THREE.Group();
  base.add(new THREE.Mesh(new RoundedBoxGeometry(2, 0.5, 2, 5, 0.1), metal));
  const led = new THREE.MeshBasicMaterial({ color: SIGNAL });
  glowMaterials.push(led);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.025, 0.02), led);
  strip.position.set(0, 0.12, 1.005);
  base.add(strip);
  const power = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 16), led);
  power.position.set(0.78, -0.08, 1.01);
  base.add(power);
  layers.base = base;

  // Neural chip: dark plate with an 8×8 grid of square cores that light up in waves.
  const chip = new THREE.Group();
  chip.add(
    new THREE.Mesh(
      new RoundedBoxGeometry(1.92, 0.1, 1.92, 3, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.45, metalness: 0.6 })
    )
  );
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cores = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.03, 0.15), coreMat, 64);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 64; i++) {
    const x = ((i % 8) - 3.5) * 0.2;
    const z = (Math.floor(i / 8) - 3.5) * 0.2;
    m.makeTranslation(x, 0.065, z);
    cores.setMatrixAt(i, m);
    cores.setColorAt(i, SIGNAL);
  }
  chip.add(cores);
  const chipLight = new THREE.PointLight(0xff7a3d, 2.5, 4, 2);
  chipLight.position.set(0, 0.3, 0);
  chip.add(chipLight);
  layers.chip = chip;

  // Cooling: copper fins.
  const cooling = new THREE.Group();
  const copper = new THREE.MeshStandardMaterial({ color: 0xc07a4e, metalness: 1, roughness: 0.32 });
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.46, 1.8), copper, 16);
  for (let i = 0; i < 16; i++) {
    m.makeTranslation(-0.85 + (i * 1.7) / 15, 0, 0);
    fins.setMatrixAt(i, m);
  }
  cooling.add(fins);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.04, 1.86), copper);
  plate.position.y = -0.23;
  cooling.add(plate);
  layers.cooling = cooling;

  // Lid: clear glass block so you can see the hardware inside.
  const lid = new THREE.Group();
  // Plain transparency instead of `transmission`: it reads as glass reliably on every GPU
  // and keeps the parts inside visible.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xa9bcc6,
    metalness: 0.05,
    roughness: 0.05,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    envMapIntensity: 0.9,
    clearcoat: 0.6,
    clearcoatRoughness: 0.05,
  });
  const lidGlass = new THREE.Mesh(new RoundedBoxGeometry(2, 0.9, 2, 5, 0.1), glass);
  lidGlass.renderOrder = 2; // draw after the opaque parts behind it
  lid.add(lidGlass);
  // Thin metal frame along the glass edges (open in the middle so the inside stays visible).
  const bar = (w, d, x, y, z) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), metal);
    b.position.set(x, y, z);
    lid.add(b);
  };
  for (const y of [-0.43, 0.43]) {
    bar(2.02, 0.06, 0, y, 0.98);
    bar(2.02, 0.06, 0, y, -0.98);
    bar(0.06, 2.02, 0.98, y, 0);
    bar(0.06, 2.02, -0.98, y, 0);
  }
  layers.lid = lid;

  for (const layer of LAYERS) {
    const g = layers[layer.key];
    g.position.y = layer.y;
    g.userData.baseY = layer.y;
    cube.add(g);
  }
  return { cube, layers, cores, chipLight, glowMaterials };
}

export default class CubeScene {
  constructor(canvas, { calloutEls = [], onActiveLayer } = {}) {
    this.calloutEls = calloutEls;
    this.onActiveLayer = onActiveLayer;
    this.activeLayer = -2;
    this.mouse = { x: 0, y: 0 };
    this.smoothMouse = { x: 0, y: 0 };
    // Scroll progress of each section (0..1), filled in from outside by ScrollTrigger.
    this.progress = { intro: 0, burst: 0, ws: 0, engine: 0, lab: 0, closing: 0 };
    this.cam = { z: 10, y: 0 };
    this.shiftX = 0;
    this.rotY = -0.7;
    this.explode = 0;
    this.canvas = canvas;
    this.lift = 0; // portrait screens: how far the cube is raised to make room for text below
    this.paused = false;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // Pure white; the page background shows through via mix-blend-mode: multiply in CSS.
    this.renderer.setClearColor(0xffffff, 1);
    // No tone mapping: it would turn the white background grey. Lighting is tuned for this instead.
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

    // Soft key light from the top left and a warm rim from behind.
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-4, 6, 5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff8a50, 1.2);
    rim.position.set(4, 2, -5);
    this.scene.add(rim);

    this.metal = new THREE.MeshPhysicalMaterial({
      color: FINISHES.graphite,
      metalness: 1,
      roughness: 0.38,
      clearcoat: 0.4,
      clearcoatRoughness: 0.3,
    });
    this.targetColor = new THREE.Color(FINISHES.graphite);

    const built = buildCube(this.metal);
    this.cube = built.cube;
    this.layers = built.layers;
    this.cores = built.cores;
    this.chipLight = built.chipLight;
    this.scene.add(this.cube);

    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: particleVertex,
      fragmentShader: particleFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending, // additive light would vanish on white
      uniforms: {
        uTime: { value: 0 },
        uStage: { value: 0 },
        uDisperse: { value: 0 },
        uSize: { value: 3.4 },
        uPixelRatio: { value: 1 },
        uCubeMatrix: { value: new THREE.Matrix4() },
      },
    });
    this.points = new THREE.Points(buildParticles(), this.particleMat);
    this.scene.add(this.points);

    // Around the cube: a 3D network with data pulses, and conveyor belts feeding it.
    const narrow = window.innerWidth / window.innerHeight < 0.8;
    this.network = new Network({ nodes: narrow ? 70 : 110, pulses: narrow ? 28 : 46 });
    this.scene.add(this.network.group);
    this.conveyors = new Conveyors();
    this.scene.add(this.conveyors.group);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.45, 0.72);
    // Bloom brightens toward white, which washes out a light page, so it stays off.
    this.bloom.enabled = false;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.tmp = new THREE.Vector3();
    this.tmpColor = new THREE.Color();
    this.unitScale = new THREE.Vector3(1, 1, 1);
    this.startTime = performance.now();
    this.lastTime = this.startTime;

    this.onResize = this.onResize.bind(this);
    this.onMouse = this.onMouse.bind(this);
    this.tick = this.tick.bind(this);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointermove', this.onMouse);
    this.onResize();
    this.frame = requestAnimationFrame(this.tick);
  }

  setFinish(name) {
    if (FINISHES[name] !== undefined) this.targetColor.set(FINISHES[name]);
  }

  // Stop drawing while something covers the whole screen (e.g. the chat on a phone).
  setPaused(paused) {
    this.paused = paused;
  }

  onResize() {
    // Use the canvas's CSS size: on phones the browser bar shows and hides while scrolling,
    // and resizing the renderer for that would make the scene jump.
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (w === this.width && h === this.height) return;
    this.portrait = w / h < 0.8;
    // Phones have dense screens but weaker GPUs; cap the resolution there.
    const dpr = Math.min(window.devicePixelRatio || 1, this.portrait ? 1.5 : 1.75);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // On narrow screens, pull the camera back so the cube still fits.
    this.fit = w / h < 0.8 ? 1.6 : 1;
    this.camera.updateProjectionMatrix();
    this.particleMat.uniforms.uPixelRatio.value = dpr;
    this.width = w;
    this.height = h;
  }

  onMouse(e) {
    // Touch drags are scrolls, not pointing; don't sway the camera for them.
    if (e.pointerType === 'touch') return;
    this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  }

  tick(now) {
    this.frame = requestAnimationFrame(this.tick);
    const t = (now - this.startTime) / 1000;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    if (this.paused) return;
    const p = this.progress;

    // Section weights.
    const reveal = smooth(0.15, 0.75, p.burst);
    const disperse = smooth(0.25, 0.9, p.burst);
    const explodeTarget = smooth(0.04, 0.2, p.ws) * (1 - smooth(0.86, 1, p.ws));
    this.explode = lerp(this.explode, explodeTarget, 0.08);
    const closing = smooth(0.15, 0.8, p.closing);

    // Rotation: spins slowly, then settles to a readable angle while exploded.
    this.rotY += dt * lerp(0.35, 0.04, this.explode);
    const settled = Math.round((this.rotY + 0.7) / (Math.PI * 2)) * Math.PI * 2 - 0.7;
    this.cube.rotation.y = lerp(this.rotY, settled, smooth(0.2, 0.9, this.explode));
    this.cube.rotation.x = lerp(0.28, 0.12, this.explode) + Math.sin(t * 0.6) * 0.02;
    const bob = Math.sin(t * 0.9) * 0.04 * (1 - this.explode);
    this.cube.position.y = bob + closing * 0.6;

    // Desktop: keep the cube right of the text column.
    const wide = this.width / this.height > 1.1;
    const shiftTarget = wide ? lerp(lerp(0, 1.5, reveal), 1.1, this.explode) * (1 - closing * 0.7) : 0;
    this.shiftX = lerp(this.shiftX, shiftTarget, 0.06);
    this.cube.position.x = this.shiftX;

    const scale = Math.max(reveal * (1 - closing * 0.15), 0.0001);
    this.cube.scale.setScalar(scale);

    // Exploded view: move each layer apart.
    LAYERS.forEach((layer) => {
      const g = this.layers[layer.key];
      g.position.y = g.userData.baseY + layer.spread * this.explode;
    });

    // Finish colour eases toward the picked one.
    this.metal.color.lerp(this.targetColor, 0.08);

    // Active layer while exploded.
    let active = -1;
    if (this.explode > 0.5) active = Math.min(LAYERS.length - 1, Math.floor(clamp01((p.ws - 0.18) / 0.66) * LAYERS.length));
    if (active !== this.activeLayer) {
      this.activeLayer = active;
      this.onActiveLayer?.(active);
    }

    // Cores light up in waves that sweep across the chip, like activations moving through
    // a network. Brighter when the chip is the active layer.
    const chipBoost = active === 2 ? 1.6 : 1;
    for (let i = 0; i < 64; i++) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      const wave = Math.sin(t * 2.6 - (col + row) * 0.55);
      const flicker = 0.15 * Math.sin(t * 7 + i * 1.7);
      const pulse = 0.25 + 0.75 * Math.max(0, wave) ** 3 + flicker;
      this.tmpColor.copy(SIGNAL).multiplyScalar(Math.max(pulse, 0.15) * chipBoost * 1.9);
      this.cores.setColorAt(i, this.tmpColor);
    }
    this.cores.instanceColor.needsUpdate = true;
    this.chipLight.intensity = 2.5 * chipBoost * (0.8 + 0.2 * Math.sin(t * 2));

    // Particles follow the cube's position and rotation (without its scale).
    this.cube.updateMatrixWorld();
    this.particleMat.uniforms.uCubeMatrix.value.compose(this.cube.position, this.cube.quaternion, this.unitScale);
    this.particleMat.uniforms.uTime.value = t;
    this.particleMat.uniforms.uStage.value = p.intro;
    this.particleMat.uniforms.uDisperse.value = disperse;

    // Camera.
    let z = lerp(11, 8, smooth(0, 1, p.intro));
    z = lerp(z, 6.6, reveal);
    z = lerp(z, 10.2, this.explode);
    z = lerp(z, 10.5, closing);
    const y = lerp(0, 0.4, this.explode) + closing * 1.2;
    this.cam.z = lerp(this.cam.z, z * this.fit, 0.06);
    this.cam.y = lerp(this.cam.y, y, 0.06);
    this.smoothMouse.x = lerp(this.smoothMouse.x, this.mouse.x, 0.04);
    this.smoothMouse.y = lerp(this.smoothMouse.y, this.mouse.y, 0.04);
    this.camera.position.set(this.smoothMouse.x * 0.5, this.cam.y - this.smoothMouse.y * 0.35, this.cam.z);
    this.camera.lookAt(0, closing * 0.6, 0);

    // Portrait: raise the cube into the top part of the screen whenever a text card sits
    // at the bottom (everywhere after it assembles, except the exploded view, which has
    // its own compact menu).
    const liftTarget = this.portrait ? reveal * (1 - this.explode * 0.75) * 0.2 : 0;
    this.lift = lerp(this.lift, liftTarget, 0.06);
    if (this.lift > 0.001) this.camera.setViewOffset(this.width, this.height, 0, this.lift * this.height, this.width, this.height);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();

    this.bloom.strength = 0.55 + Math.sin(p.burst * Math.PI) * 0.6;

    // Network: drifts slowly and turns with the scroll position.
    const doc = document.documentElement;
    const scrolled = window.scrollY / Math.max(1, doc.scrollHeight - window.innerHeight);
    this.network.update(dt, { spin: t * 0.012 + scrolled * 1.4, opacity: this.portrait ? 0.8 : 1 });

    // Conveyors sit at the cube's base and follow it sideways; they step aside while
    // the cube is exploded and run faster while it assembles.
    // In the opening they sit lower, under the title, and rise to the base as the cube forms.
    this.conveyors.group.position.set(this.cube.position.x, this.cube.position.y - 1.12 - (1 - reveal) * 1.15, 0);
    this.conveyors.update(dt, t, {
      speed: 1 + 2.2 * Math.sin(clamp01(p.burst) * Math.PI),
      visible: 1 - this.explode,
    });

    this.updateCallouts();
    this.composer.render();
  }

  // Labels for each layer, pinned to the cube's right-most vertical edge.
  updateCallouts() {
    const visible = smooth(0.55, 0.95, this.explode);
    LAYERS.forEach((layer, i) => {
      const el = this.calloutEls[i];
      if (!el) return;
      const g = this.layers[layer.key];
      let best = null;
      for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        this.tmp.set(cx * 1.02, 0, cz * 1.02);
        g.localToWorld(this.tmp);
        this.tmp.project(this.camera);
        if (!best || this.tmp.x > best.x) best = { x: this.tmp.x, y: this.tmp.y };
      }
      const x = (best.x * 0.5 + 0.5) * this.width;
      const y = (-best.y * 0.5 + 0.5) * this.height;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.opacity = visible.toFixed(3);
      el.style.visibility = visible > 0.01 ? 'visible' : 'hidden';
      el.dataset.active = String(i === this.activeLayer);
    });
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onMouse);
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (Array.isArray(o.material)) o.material.forEach((mat) => mat.dispose());
      else o.material?.dispose();
    });
    this.envTexture.dispose();
    this.conveyors.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
