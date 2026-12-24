import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FINISHES, LAYERS, buildCube } from '../scene/CubeScene.js';

// How the mini QUBE behaves in each assistant state.
const STATES = {
  idle: { speed: 0.35, explode: 0, glow: 0.45, wave: 1.6 },
  thinking: { speed: 1.5, explode: 0.15, glow: 1.15, wave: 5 },
  tool: { speed: 0.8, explode: 0.6, glow: 1.35, wave: 3.5 },
  speaking: { speed: 0.6, explode: 0.05, glow: 0.95, wave: 2.6 },
  error: { speed: 0.12, explode: 0, glow: 0.35, wave: 0.8 },
  offline: { speed: 0.08, explode: 0, glow: 0.08, wave: 0.5 },
};

const ORANGE = new THREE.Color(0xff6b2c);
const RED = new THREE.Color(0xff2a2a);
const lerp = (a, b, t) => a + (b - a) * t;

/** A small live QUBE that opens, spins and glows according to what the assistant is doing. */
export default function CoreCube({ state = 'idle', pulse = 0, running = true }) {
  const canvasRef = useRef(null);
  const stateRef = useRef(state);
  const pulseRef = useRef(0);
  const runningRef = useRef(running);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    pulseRef.current = 1; // a new word arrived: flash the chip
  }, [pulse]);
  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  useEffect(() => {
    const canvas = canvasRef.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return undefined; // no WebGL: the CSS fallback glow stays visible
    }
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 1.2, 7.1);
    camera.lookAt(0, 0, 0);
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(-4, 6, 5);
    const rim = new THREE.DirectionalLight(0xff8a50, 1.4);
    rim.position.set(4, 2, -5);
    scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.15));

    const metal = new THREE.MeshPhysicalMaterial({
      color: FINISHES.graphite,
      metalness: 1,
      roughness: 0.38,
      clearcoat: 0.4,
    });
    const { cube, layers, cores, chipLight } = buildCube(metal);
    scene.add(cube);

    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const cur = { ...STATES.idle };
    const tint = new THREE.Color();
    const color = new THREE.Color();
    let rotY = -0.6;
    let last = performance.now();
    let frame;

    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (!runningRef.current) return; // panel closed: keep the GPU idle

      const target = STATES[stateRef.current] || STATES.idle;
      for (const k of Object.keys(cur)) cur[k] = lerp(cur[k], target[k], 0.07);
      pulseRef.current *= 0.9;
      const t = now / 1000;

      rotY += dt * cur.speed;
      cube.rotation.set(0.32, rotY, 0);
      cube.position.y = Math.sin(t * 1.1) * 0.06;
      LAYERS.forEach((layer) => {
        const g = layers[layer.key];
        g.position.y = g.userData.baseY + layer.spread * 0.55 * cur.explode;
      });

      tint.copy(stateRef.current === 'error' ? RED : ORANGE);
      for (let i = 0; i < 64; i++) {
        const wave = Math.sin(t * cur.wave - ((i % 8) + Math.floor(i / 8)) * 0.55);
        const level = cur.glow * (0.25 + 0.75 * Math.max(0, wave) ** 3) + pulseRef.current * 0.6;
        cores.setColorAt(i, color.copy(tint).multiplyScalar(Math.max(level, 0.05) * 1.9));
      }
      cores.instanceColor.needsUpdate = true;
      chipLight.color.copy(tint);
      chipLight.intensity = 0.5 + cur.glow * 2.2 + pulseRef.current * 2;

      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      scene.traverse((o) => {
        o.geometry?.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material?.dispose();
      });
      env.dispose();
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} className="core-cube" aria-hidden="true" />;
}
