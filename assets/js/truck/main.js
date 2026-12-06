import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPhysics } from './physics.js';
import { buildWorld, FALL_Y } from './world.js';
import { createTruck, PAINT_COLORS } from './truckModel.js';
import { Vehicle } from './vehicle.js';
import { Dust } from './fx.js';

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ── Renderer / scene / camera ─────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 1, 1500);

const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// ── Game objects ──────────────────────────────────────────────────────────
const physics = createPhysics();
const world = await buildWorld(scene, physics);
const dust = new Dust(scene);
const truck = createTruck(envMap);
scene.add(truck.root, ...truck.wheels);
truck.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
truck.wheels.forEach(w => w.traverse(o => { if (o.isMesh) o.castShadow = true; }));
const vehicle = new Vehicle(physics, truck, world.spawn, dust);

// ── Input ─────────────────────────────────────────────────────────────────
const keys = new Set();
const input = { throttle: 0, reverse: 0, steer: 0, handbrake: false, boost: false, flip: false };
let started = false;
const overlay = $('overlay');
const zoneLinks = $('zone-links').dataset;

function begin() { if (started) return; started = true; overlay.classList.add('hidden'); }
overlay.addEventListener('click', begin);

window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (!started) { begin(); }
    keys.add(e.code);
    if (e.code === 'KeyR') { if (vehicle.canFlip) input.flip = true; else vehicle.reset(true); }
    if (e.code === 'KeyP') cyclePaint();
    if (e.code === 'KeyH') $('help').classList.toggle('open');
    if ((e.code === 'Enter' || e.code === 'KeyE') && activeZone) go(activeZone);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function pollInput() {
    const k = (...c) => c.some(x => keys.has(x));
    input.throttle = k('KeyW', 'ArrowUp') ? 1 : 0;
    input.reverse = k('KeyS', 'ArrowDown') ? 1 : 0;
    input.steer = (k('KeyA', 'ArrowLeft') ? 1 : 0) - (k('KeyD', 'ArrowRight') ? 1 : 0);
    input.handbrake = k('Space');
    input.boost = k('ShiftLeft', 'ShiftRight');
}

let paintIdx = 0;
function cyclePaint() { paintIdx = (paintIdx + 1) % PAINT_COLORS.length; truck.setPaint(PAINT_COLORS[paintIdx]); }

let activeZone = null;
function go(z) { const url = zoneLinks[z.id]; if (url) window.location.href = url; }

$('btn-reset').addEventListener('click', () => { vehicle.reset(false); });
$('btn-help').addEventListener('click', () => $('help').classList.toggle('open'));
$('btn-paint').addEventListener('click', cyclePaint);
$('prompt').addEventListener('click', () => activeZone && go(activeZone));

// ── Camera rig: fixed diagonal 3/4 view, zoom with the wheel ──────────────
const cam = {
    focus: new THREE.Vector3().copy(vehicle.body.position),
    zoom: 0.55, zoomS: 0.55,
    phi: 0.27 * Math.PI, theta: 0.25 * Math.PI,
};
window.addEventListener('wheel', (e) => { cam.zoom = clamp(cam.zoom - e.deltaY * 0.0006, 0, 1); }, { passive: true });

let drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = { x: e.clientX }; });
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('pointermove', (e) => { if (drag) { cam.theta -= (e.clientX - drag.x) * 0.006; drag.x = e.clientX; } });

function updateCamera(dt) {
    const b = vehicle.body;
    const spd = vehicle.speed;
    const target = new THREE.Vector3(b.position.x + b.velocity.x * 0.35, Math.max(b.position.y, 0), b.position.z + b.velocity.z * 0.35);
    cam.focus.lerp(target, 1 - Math.exp(-7 * dt));
    const zoomTarget = cam.zoom - 0.35 * smoothstep(6, 30, spd);
    cam.zoomS += (zoomTarget - cam.zoomS) * (1 - Math.exp(-3 * dt));
    const radius = 45 + (100 - 45) * (1 - clamp(cam.zoomS, 0, 1)) + (window.innerWidth / window.innerHeight < 1 ? 25 : 0);
    const sp = Math.sin(cam.phi);
    camera.position.set(
        cam.focus.x + sp * Math.sin(cam.theta) * radius,
        cam.focus.y + Math.cos(cam.phi) * radius,
        cam.focus.z + sp * Math.cos(cam.theta) * radius);
    camera.lookAt(cam.focus);
}

// ── Resize ────────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    dust.resize();
});

// ── HUD ───────────────────────────────────────────────────────────────────
const speedEl = $('speed-val'), barEl = $('speed-bar').firstElementChild, promptEl = $('prompt'), flipEl = $('flip-hint');
let promptFor = null;
function updateHud() {
    const mph = vehicle.speed * 2.237;
    speedEl.textContent = Math.round(mph);
    barEl.style.transform = `scaleX(${clamp(vehicle.speed / 38, 0, 1)})`;
    if (activeZone !== promptFor) {
        promptFor = activeZone;
        promptEl.classList.toggle('show', !!activeZone);
        if (activeZone) promptEl.innerHTML = `Press <kbd>Enter</kbd> to visit <b>${activeZone.label === 'Back' ? 'More' : activeZone.label}</b>`;
    }
    flipEl.classList.toggle('show', vehicle.canFlip);
}

// ── Main loop ─────────────────────────────────────────────────────────────
$('loading').classList.add('done');
const clock = new THREE.Clock();
let airborne = false, prevVy = 0;
const landPos = new THREE.Vector3();

function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 1 / 20);
    const t = clock.elapsedTime;

    if (started) pollInput(); else { input.throttle = input.reverse = input.steer = 0; input.handbrake = false; input.boost = false; }
    vehicle.update(dt, input); input.flip = false;
    physics.step(dt);
    vehicle.sync(t);

    // landing puff
    const grounded = vehicle.rc.wheelInfos.some(w => w.isInContact);
    if (grounded && airborne && prevVy < -7) {
        for (let i = 0; i < 4; i++) {
            const tr = vehicle.rc.wheelInfos[i].worldTransform.position;
            dust.burst(tr.x, 0.3, tr.z, 6, 3.5);
        }
    }
    airborne = !grounded; prevVy = vehicle.body.velocity.y;

    // fell off the island → drop back at the start
    if (vehicle.body.position.y < FALL_Y) vehicle.reset(false);

    updateCamera(dt);
    landPos.copy(vehicle.body.position);
    activeZone = world.update(dt, camera.position, cam.focus, landPos, t) || null;
    dust.update(dt);
    updateHud();
    renderer.render(scene, camera);
}
frame();

window.__truck = { vehicle, camera, physics, scene, input, keys };
