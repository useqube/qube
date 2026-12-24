import * as THREE from 'three';

// Scene extras around the QUBE: a 3D network (nodes, links and data pulses travelling
// along them) and two conveyor belts whose rollers carry data cubes into the cube.

const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

export class Network {
  constructor({ nodes = 110, pulses = 46, ink = 0x6f6352, signal = 0xe0521b } = {}) {
    this.group = new THREE.Group();

    // Nodes spread through a wide volume behind and around the cube, never too close to it.
    const pts = [];
    while (pts.length < nodes) {
      const v = new THREE.Vector3(rand(-13, 13), rand(-6.5, 6.5), rand(-14, 1.5));
      if (v.length() > 4.2) pts.push(v);
    }
    this.nodes = pts;

    // Link each node to its 3 nearest neighbours (no duplicates).
    const edges = [];
    const seen = new Set();
    pts.forEach((a, i) => {
      pts
        .map((b, j) => [j, a.distanceToSquared(b)])
        .filter(([j]) => j !== i)
        .sort((x, y) => x[1] - y[1])
        .slice(0, 3)
        .forEach(([j]) => {
          const key = i < j ? `${i}-${j}` : `${j}-${i}`;
          if (!seen.has(key)) {
            seen.add(key);
            edges.push([i, j]);
          }
        });
    });
    this.edges = edges;
    this.adj = pts.map(() => []);
    edges.forEach(([a, b], e) => {
      this.adj[a].push(e);
      this.adj[b].push(e);
    });

    const linePos = new Float32Array(edges.length * 6);
    edges.forEach(([a, b], e) => {
      pts[a].toArray(linePos, e * 6);
      pts[b].toArray(linePos, e * 6 + 3);
    });
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    this.lineMat = new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity: 0.16, depthWrite: false });
    this.group.add(new THREE.LineSegments(lineGeo, this.lineMat));

    // Nodes: small spheres, a few of them in the signal colour.
    const nodeGeo = new THREE.SphereGeometry(0.042, 10, 8);
    this.nodeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    const mesh = new THREE.InstancedMesh(nodeGeo, this.nodeMat, pts.length);
    const m = new THREE.Matrix4();
    const inkC = new THREE.Color(ink);
    const sigC = new THREE.Color(signal);
    pts.forEach((p, i) => {
      const s = Math.random() < 0.12 ? 1.6 : rand(0.7, 1.15);
      m.makeScale(s, s, s).setPosition(p);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, Math.random() < 0.18 ? sigC : inkC);
    });
    this.group.add(mesh);

    // Pulses: points that walk the graph edge by edge.
    this.pulses = Array.from({ length: pulses }, () => this.newPulse());
    this.pulsePos = new Float32Array(pulses * 3);
    const pulseGeo = new THREE.BufferGeometry();
    pulseGeo.setAttribute('position', new THREE.BufferAttribute(this.pulsePos, 3));
    this.pulseMat = new THREE.PointsMaterial({
      color: signal,
      size: 0.16,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      map: dotTexture(),
      alphaTest: 0.05,
    });
    this.pulsePoints = new THREE.Points(pulseGeo, this.pulseMat);
    this.group.add(this.pulsePoints);
    this.tmp = new THREE.Vector3();
  }

  newPulse(fromNode) {
    const start = fromNode ?? Math.floor(Math.random() * this.nodes.length);
    const options = this.adj[start];
    const e = options[Math.floor(Math.random() * options.length)];
    const [a, b] = this.edges[e];
    return { from: start, to: a === start ? b : a, t: fromNode == null ? Math.random() : 0, speed: rand(0.35, 0.9) };
  }

  update(dt, { spin = 0, opacity = 1 } = {}) {
    this.group.rotation.y = spin;
    this.lineMat.opacity = 0.2 * opacity;
    this.nodeMat.opacity = 0.9 * opacity;
    this.pulseMat.opacity = 0.95 * opacity;
    this.pulses.forEach((p, i) => {
      p.t += dt * p.speed;
      if (p.t >= 1) Object.assign(p, this.newPulse(p.to));
      this.tmp.lerpVectors(this.nodes[p.from], this.nodes[p.to], p.t).toArray(this.pulsePos, i * 3);
    });
    this.pulsePoints.geometry.attributes.position.needsUpdate = true;
  }
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.9)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Conveyor belts
// ---------------------------------------------------------------------------

const BELT_LEN = 7.5; // from the far end to the cube
const BELT_GAP = 1.05; // where the belt stops, measured from the cube centre
const ROLLER_STEP = 0.34;
const ROLLER_R = 0.085;
const BELT_W = 0.62;
const CUBES_PER_BELT = 7;
const CUBE_SPEED = 0.7; // units per second

export class Conveyors {
  constructor({ angles = [-1.0, -2.14], ink = 0x2b2824, signal = 0xe0521b } = {}) {
    this.group = new THREE.Group();
    this.belts = [];
    const rollerMat = new THREE.MeshStandardMaterial({ color: 0x9c958a, metalness: 0.85, roughness: 0.3 });
    const railMat = new THREE.MeshStandardMaterial({ color: ink, metalness: 0.6, roughness: 0.45 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x8a8174, metalness: 0.5, roughness: 0.5, transparent: true, opacity: 0.7 });
    this.cubeMats = [
      new THREE.MeshStandardMaterial({ color: signal, metalness: 0.2, roughness: 0.35, emissive: signal, emissiveIntensity: 0.35 }),
      new THREE.MeshStandardMaterial({ color: 0xf3e6cf, metalness: 0.1, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: ink, metalness: 0.5, roughness: 0.4 }),
    ];
    this.mats = [rollerMat, railMat, legMat, ...this.cubeMats];

    const rollerGeo = new THREE.CylinderGeometry(ROLLER_R, ROLLER_R, BELT_W, 14);
    rollerGeo.rotateX(Math.PI / 2); // axis across the belt (local z)
    const nRollers = Math.floor((BELT_LEN - BELT_GAP) / ROLLER_STEP);
    const cubeGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const railGeo = new THREE.BoxGeometry(BELT_LEN - BELT_GAP + 0.2, 0.05, 0.035);
    const legGeo = new THREE.BoxGeometry(0.03, 0.7, 0.03);

    angles.forEach((angle, bi) => {
      const belt = new THREE.Group();
      belt.rotation.y = angle;

      // Rollers: one instanced mesh; each roller spins around its own axis.
      const rollers = new THREE.InstancedMesh(rollerGeo, rollerMat, nRollers);
      belt.add(rollers);

      // Side rails and a few legs.
      [-1, 1].forEach((side) => {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(-(BELT_GAP + (BELT_LEN - BELT_GAP) / 2), 0, side * (BELT_W / 2 + 0.03));
        belt.add(rail);
        for (let k = 0; k < 3; k++) {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(-(BELT_GAP + 0.8 + k * 2.4), -0.37, side * (BELT_W / 2 + 0.03));
          belt.add(leg);
        }
      });

      // Data cubes riding the belt toward the QUBE.
      const cubes = Array.from({ length: CUBES_PER_BELT }, (_, k) => {
        const c = new THREE.Mesh(cubeGeo, this.cubeMats[(k + bi) % 3]);
        belt.add(c);
        return { mesh: c, d: (k / CUBES_PER_BELT) * (BELT_LEN - BELT_GAP), wobble: rand(0, Math.PI * 2) };
      });

      this.group.add(belt);
      this.belts.push({ belt, rollers, nRollers, cubes });
    });

    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3(1, 1, 1);
    this.spin = 0;
    this.travel = 0;
  }

  update(dt, t, { speed = 1, visible = 1 } = {}) {
    this.group.visible = visible > 0.02;
    if (!this.group.visible) return;
    const move = dt * CUBE_SPEED * speed;
    this.spin -= move / ROLLER_R; // rollers turn so their tops move toward the cube
    const span = BELT_LEN - BELT_GAP;

    this.belts.forEach(({ rollers, nRollers, cubes }) => {
      for (let i = 0; i < nRollers; i++) {
        this.e.set(0, 0, this.spin);
        this.q.setFromEuler(this.e);
        this.v.set(-(BELT_GAP + ROLLER_STEP / 2 + i * ROLLER_STEP), 0, 0);
        rollers.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
      }
      rollers.instanceMatrix.needsUpdate = true;

      cubes.forEach((c) => {
        c.d -= move; // distance from the belt's inner end
        if (c.d < 0) c.d += span;
        const x = -(BELT_GAP + c.d);
        // Fade in at the far end, shrink into the cube at the near end.
        const enter = Math.min(1, (span - c.d) / 0.6);
        const leave = Math.min(1, c.d / 0.5);
        const sc = Math.max(0.001, Math.min(enter, leave) * visible);
        c.mesh.position.set(x, ROLLER_R + 0.12 * sc + Math.sin(t * 6 + c.wobble) * 0.004, 0);
        c.mesh.rotation.y = c.wobble;
        c.mesh.scale.setScalar(sc);
      });
    });
  }

  dispose() {
    this.mats.forEach((m) => m.dispose());
  }
}
