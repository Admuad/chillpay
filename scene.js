// ChillPay 3D scene: a reefer truck on the Lagos to Accra corridor.
// Built with Three.js primitives only (no external models), so it loads
// fast, works offline from the repo, and degrades to a static frame
// when WebGL or motion is unavailable.
import * as THREE from "./vendor/three.module.min.js";

const canvas = document.getElementById("scene3d");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const state = { progress: 0, temp: 2, running: false, warm: false };

function roundedBox(w, h, d, r, color, opts = {}) {
  const shape = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.08, ...opts });
  return new THREE.Mesh(geo, mat);
}

function init() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b2422, 14, 30);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(6.4, 3.4, 8.6);
  camera.lookAt(0, 1.1, 0);

  scene.add(new THREE.HemisphereLight(0xcfeef7, 0x14302c, 1.15));
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
  sun.position.set(6, 9, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  scene.add(sun);
  const coldLight = new THREE.PointLight(0x7fd4f2, 14, 7);
  coldLight.position.set(-0.6, 1.8, 0);
  scene.add(coldLight);

  // Ground and road
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 30),
    new THREE.MeshStandardMaterial({ color: 0x0e2e2a, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 3.4),
    new THREE.MeshStandardMaterial({ color: 0x1a2226, roughness: 0.9 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.01;
  road.receiveShadow = true;
  scene.add(road);

  const dashes = [];
  const dashGeo = new THREE.PlaneGeometry(0.9, 0.12);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf3e5c0 });
  for (let i = 0; i < 26; i++) {
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(-15 + i * 1.25, 0.03, 0);
    scene.add(dash);
    dashes.push(dash);
  }

  // Corridor posts: Lagos, three borders, Accra
  const posts = [];
  const postGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.5, 8);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xd8c9a3, roughness: 0.6 });
  const lampGeo = new THREE.SphereGeometry(0.11, 16, 12);
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group();
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.y = 0.75;
    const lamp = new THREE.Mesh(lampGeo, new THREE.MeshStandardMaterial({
      color: 0x39524c, emissive: 0x000000, roughness: 0.4,
    }));
    lamp.position.y = 1.58;
    g.add(post, lamp);
    g.position.set(-7.2 + i * 3.6, 0, -2.15);
    scene.add(g);
    posts.push(lamp);
  }

  // Truck
  const truck = new THREE.Group();
  const reeferMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf6fa, roughness: 0.18, metalness: 0.05,
    transparent: true, opacity: 0.30, side: THREE.DoubleSide,
  });
  const reefer = roundedBox(3.6, 2.05, 1.9, 0.12, 0xeaf6fa);
  reefer.material = reeferMat;
  reefer.position.set(-0.85, 1.72, 0);
  truck.add(reefer);

  const reeferFrame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(3.62, 2.07, 1.92)),
    new THREE.LineBasicMaterial({ color: 0x9fd8ea, transparent: true, opacity: 0.85 })
  );
  reeferFrame.position.copy(reefer.position);
  truck.add(reeferFrame);

  const roofUnit = roundedBox(0.7, 0.34, 1.2, 0.08, 0x0e5a4e);
  roofUnit.position.set(0.55, 2.92, 0);
  truck.add(roofUnit);

  // Crates with fish silhouettes inside the reefer
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x1d5f82, roughness: 0.7 });
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xdff3fb, roughness: 0.25, emissive: 0x1d4b5e, emissiveIntensity: 0.35 });
  const fishMat = new THREE.MeshStandardMaterial({ color: 0x8fc7dd, roughness: 0.35, metalness: 0.25 });
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const crate = roundedBox(1.02, 0.72, 1.55, 0.05, 0x2b7a9e);
      crate.material = crateMat;
      crate.position.set(-2.05 + col * 1.14, 1.08 + row * 0.82, 0);
      truck.add(crate);
      const ice = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 1.42), iceMat);
      ice.position.set(crate.position.x, crate.position.y + 0.3, 0);
      truck.add(ice);
      const fish = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.62, 10), fishMat);
      fish.rotation.z = Math.PI / 2;
      fish.scale.z = 0.45;
      fish.position.set(crate.position.x, crate.position.y + 0.42, 0.28);
      truck.add(fish);
    }
  }

  // Logger chip glowing inside
  const logger = roundedBox(0.34, 0.2, 0.08, 0.03, 0x0b2422, { emissive: 0x2ee6a8, emissiveIntensity: 0.9 });
  logger.position.set(0.72, 2.35, 0.99);
  truck.add(logger);

  // Cab
  const cab = roundedBox(1.35, 1.5, 1.85, 0.16, 0x0e5a4e);
  cab.position.set(1.78, 1.38, 0);
  cab.castShadow = true;
  truck.add(cab);
  const windshield = roundedBox(0.1, 0.72, 1.6, 0.05, 0xbfe6f2, { roughness: 0.1, metalness: 0.3 });
  windshield.position.set(2.42, 1.72, 0);
  windshield.rotation.z = -0.16;
  truck.add(windshield);
  const bumper = roundedBox(0.22, 0.34, 1.9, 0.06, 0xd8c9a3);
  bumper.position.set(2.5, 0.72, 0);
  truck.add(bumper);
  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffc95e, emissiveIntensity: 2.4 });
  for (const z of [-0.62, 0.62]) {
    const light = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), headlightMat);
    light.position.set(2.62, 0.98, z);
    light.rotation.y = Math.PI / 2;
    truck.add(light);
  }
  const beam = new THREE.SpotLight(0xffd98a, 30, 12, 0.42, 0.65);
  beam.position.set(2.6, 1, 0);
  beam.target.position.set(9, 0.2, 0);
  truck.add(beam, beam.target);

  const chassis = roundedBox(5.6, 0.22, 1.7, 0.05, 0x22303a);
  chassis.position.set(-0.1, 0.62, 0);
  truck.add(chassis);

  const wheels = [];
  const tyreGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 28);
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x14181b, roughness: 0.95 });
  const hubGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.32, 20);
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xd8c9a3, roughness: 0.35, metalness: 0.5 });
  for (const [x, z] of [[-1.95, 0.92], [-1.95, -0.92], [-0.85, 0.92], [-0.85, -0.92], [1.85, 0.92], [1.85, -0.92]]) {
    const wheel = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeo, tyreMat);
    const hub = new THREE.Mesh(hubGeo, hubMat);
    tyre.rotation.x = hub.rotation.x = Math.PI / 2;
    tyre.castShadow = true;
    wheel.add(tyre, hub);
    wheel.position.set(x, 0.42, z);
    truck.add(wheel);
    wheels.push(wheel);
  }
  truck.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  truck.position.set(-3.4, 0, 0);
  scene.add(truck);

  // Frost particles drifting from the reefer
  const COUNT = 260;
  const positions = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = -2.6 + Math.random() * 3.6;
    positions[i * 3 + 1] = 0.8 + Math.random() * 2.2;
    positions[i * 3 + 2] = -1 + Math.random() * 2;
  }
  const frostGeo = new THREE.BufferGeometry();
  frostGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const frostMat = new THREE.PointsMaterial({
    color: 0xbfeaff, size: 0.045, transparent: true, opacity: 0.85, depthWrite: false,
  });
  const frost = new THREE.Points(frostGeo, frostMat);
  truck.add(frost);

  // Stars / dust
  const starPos = new Float32Array(300 * 3);
  for (let i = 0; i < 300; i++) {
    starPos[i * 3] = -18 + Math.random() * 36;
    starPos[i * 3 + 1] = 3.5 + Math.random() * 7;
    starPos[i * 3 + 2] = -9 - Math.random() * 5;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x9fd8ea, size: 0.05, transparent: true, opacity: 0.6 })));

  let mouseX = 0, mouseY = 0;
  addEventListener("pointermove", (e) => {
    mouseX = (e.clientX / innerWidth - 0.5) * 2;
    mouseY = (e.clientY / innerHeight - 0.5) * 2;
  }, { passive: true });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.9 ? 52 : camera.aspect < 1.3 ? 44 : 38;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const cold = new THREE.Color(0x7fd4f2);
  const warm = new THREE.Color(0xff9a4d);
  const clock = new THREE.Clock();
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);

  function frame() {
    requestAnimationFrame(frame);
    if (!visible) return;
    const t = clock.getElapsedTime();
    const speed = state.running ? 1 : 0.12;

    // Truck travels with trip progress, gentle bob and lean
    const targetX = -3.4 + state.progress * 6.8;
    truck.position.x += (targetX - truck.position.x) * 0.045;
    truck.position.y = Math.sin(t * 7) * 0.018 * speed;
    truck.rotation.z = Math.sin(t * 5.2) * 0.004 * speed;

    for (const wheel of wheels) wheel.rotation.z -= 0.09 * speed;
    for (const dash of dashes) {
      dash.position.x -= 0.11 * speed;
      if (dash.position.x < -16) dash.position.x += 32.5;
    }

    // Frost falls and recycles; warm trips melt it away
    const pos = frostGeo.attributes.position;
    for (let i = 0; i < COUNT; i++) {
      pos.array[i * 3 + 1] -= 0.006 + (i % 5) * 0.0012;
      pos.array[i * 3] += Math.sin(t * 2 + i) * 0.0016;
      if (pos.array[i * 3 + 1] < 0.75) pos.array[i * 3 + 1] = 2.9;
    }
    pos.needsUpdate = true;
    const warmMix = THREE.MathUtils.clamp((state.temp - 4) / 8, 0, 1);
    frostMat.opacity = 0.85 * (1 - warmMix * 0.9);
    coldLight.color.copy(cold).lerp(warm, warmMix);
    coldLight.intensity = 14 - warmMix * 6;
    reeferMat.opacity = 0.30 + warmMix * 0.1;
    logger.material.emissiveIntensity = 0.7 + Math.sin(t * 4) * 0.35;

    // Corridor lamps light as the truck passes each post
    posts.forEach((lamp, i) => {
      const passed = state.progress >= i / (posts.length - 1) - 0.02;
      lamp.material.emissive.setHex(passed ? 0xffc95e : 0x000000);
      lamp.material.emissiveIntensity = passed ? 1.6 : 0;
      lamp.material.color.setHex(passed ? 0xffe9a8 : 0x39524c);
    });

    // Camera parallax, eased
    camera.position.x += ((6.4 + mouseX * 0.9) - camera.position.x) * 0.04;
    camera.position.y += ((3.4 - mouseY * 0.5) - camera.position.y) * 0.04;
    camera.lookAt(truck.position.x * 0.35, 1.15, 0);

    renderer.render(scene, camera);
  }
  if (reduceMotion) {
    renderer.render(scene, camera);
  } else {
    frame();
  }
  canvas.classList.add("scene-ready");
}

try {
  init();
} catch (err) {
  canvas.classList.add("scene-fallback");
  console.warn("3D scene unavailable, static hero remains.", err);
}

window.ChillScene = {
  setProgress(p) { state.progress = Math.min(1, Math.max(0, p)); },
  setTemp(c) { state.temp = c; state.warm = c > 4; },
  setRunning(r) { state.running = !!r; },
};
