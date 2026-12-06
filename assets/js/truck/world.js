// A small floating toy island at dusk: tiled ground, giant name letters,
// crates, a ramp, aspens, Flatirons slabs, lamps, and glowing link zones.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

export const ISLAND = { hx: 55, hz: 40, corner: 6 };
export const FALL_Y = -28;
export const spawn = { x: -38, z: 16, yaw: 0 };       // yaw 0 = facing +X

// Link zones: id matches a data-* attribute on #zone-links in the page
export const ZONES = [
    { id: 'about', label: 'About', x: -16, z: 31 },
    { id: 'cv',    label: 'CV',    x: 12,  z: 33 },
    { id: 'map',   label: 'Map',   x: 40,  z: 22 },
    { id: 'koda',  label: 'Koda',  x: 44,  z: -14 },
    { id: 'more',  label: 'Back',  x: -45, z: -22 },
];

function mulberry32(seed) {
    return function () {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rand = mulberry32(1337);
const R = (a, b) => a + rand() * (b - a);

function roundedRectShape(hx, hz, r) {
    const s = new THREE.Shape();
    s.moveTo(-hx + r, -hz);
    s.lineTo(hx - r, -hz); s.quadraticCurveTo(hx, -hz, hx, -hz + r);
    s.lineTo(hx, hz - r); s.quadraticCurveTo(hx, hz, hx - r, hz);
    s.lineTo(-hx + r, hz); s.quadraticCurveTo(-hx, hz, -hx, hz - r);
    s.lineTo(-hx, -hz + r); s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
    return s;
}

function canvasTex(w, h, draw, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
}

export async function buildWorld(scene, physics) {
    const FOG = new THREE.Color(0x6a4880);
    scene.fog = new THREE.FogExp2(FOG, 0.0042);
    const sunDir = new THREE.Vector3(-0.5, 0.55, 0.62).normalize();

    // ── Lights ────────────────────────────────────────────────────────────
    scene.add(new THREE.HemisphereLight(0xb8aaff, 0x8a5a4c, 1.7));
    const sun = new THREE.DirectionalLight(0xffc89a, 3.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.near = 1; sc.far = 220; sc.left = sc.bottom = -46; sc.right = sc.top = 46;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    scene.add(sun, sun.target);

    // ── Sky: dusk gradient fading into a deep violet void below ───────────
    const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uFog: { value: FOG }, uSun: { value: sunDir } },
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */`
            uniform vec3 uFog; uniform vec3 uSun; varying vec3 vDir;
            void main(){
                vec3 d = normalize(vDir);
                vec3 top = vec3(0.07, 0.05, 0.22);
                vec3 glow = vec3(0.95, 0.46, 0.38);
                vec3 deep = vec3(0.045, 0.02, 0.11);
                vec3 col;
                if (d.y > 0.0) {
                    col = mix(uFog, top, pow(clamp(d.y, 0.0, 1.0), 0.45));
                    col = mix(col, glow, exp(-d.y * 9.0) * 0.55);
                } else {
                    col = mix(uFog, deep, smoothstep(0.0, -0.75, d.y));
                }
                float s = max(dot(d, uSun), 0.0);
                col += vec3(1.0, 0.7, 0.45) * (pow(s, 700.0) * 2.5 + pow(s, 14.0) * 0.12);
                gl_FragColor = vec4(col, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
    sky.frustumCulled = false; sky.renderOrder = -2;
    scene.add(sky);

    { // stars
        const n = 700, p = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            const a = rand() * 6.283, y = 0.08 + rand() * 0.92, r = Math.sqrt(1 - y * y);
            p.set([Math.cos(a) * r * 850, y * 850, Math.sin(a) * r * 850], i * 3);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
        const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffe9d6, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false }));
        stars.renderOrder = -1; stars.frustumCulled = false; scene.add(stars);
        stars.userData.follow = true;
        sky.userData.stars = stars;
    }

    // ── Island: tiled top, rocky underbelly ───────────────────────────────
    {
        const depth = 3;
        const shape = roundedRectShape(ISLAND.hx, ISLAND.hz, ISLAND.corner);
        const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
        geo.rotateX(-Math.PI / 2); geo.translate(0, -depth, 0);

        // paver texture (one texture tile = 4×4 pavers = 12 m)
        const tiles = canvasTex(512, 512, (g, w, h) => {
            const n = 4, s = w / n;
            const base = [[0xf5b184, 0xeea578], [0xf8bb92, 0xf0aa7e]];
            for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
                const c = new THREE.Color(base[(x + y) % 2][(x * 7 + y * 3) % 2]);
                const v = 0.94 + Math.random() * 0.1;
                g.fillStyle = `rgb(${c.r * 255 * v | 0},${c.g * 255 * v | 0},${c.b * 255 * v | 0})`;
                g.fillRect(x * s, y * s, s, s);
            }
            g.strokeStyle = 'rgba(150,75,60,0.3)'; g.lineWidth = 3;
            for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
            for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(90,40,30,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
        }, [1 / 12, 1 / 12]);
        const top = new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.95 });
        const side = new THREE.MeshStandardMaterial({ color: 0x8a5a4e, roughness: 1, flatShading: true });
        const island = new THREE.Mesh(geo, [top, side]);
        island.receiveShadow = true; scene.add(island);

        // hanging rock
        const rockGeo = new THREE.CylinderGeometry(52, 7, 38, 11, 5, true);
        const p = rockGeo.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const y = p.getY(i), k = 1 + (rand() - 0.5) * 0.28 * (1 - (y + 19) / 38 * 0.2);
            p.setXYZ(i, p.getX(i) * k, y + (rand() - 0.5) * 2.4, p.getZ(i) * k);
        }
        rockGeo.computeVertexNormals();
        const rock = new THREE.Mesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0x6e4a50, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
        rock.scale.set(1.12, 1, 0.82); rock.position.y = -3 - 19 + 1.5;
        scene.add(rock);

        // ground collider (top face at y = 0)
        physics.addStaticBox({ x: ISLAND.hx, y: 4, z: ISLAND.hz }, { x: 0, y: -4, z: 0 });
    }

    // ── Clouds under and around the island ────────────────────────────────
    const clouds = new THREE.Group();
    {
        const puff = new THREE.IcosahedronGeometry(1, 1);
        const mat = new THREE.MeshStandardMaterial({ color: 0xffd6e8, roughness: 1, flatShading: true, emissive: 0xb06aa8, emissiveIntensity: 0.55 });
        for (let i = 0; i < 26; i++) {
            const c = new THREE.Group(), n = 4 + Math.floor(rand() * 4);
            for (let k = 0; k < n; k++) {
                const m = new THREE.Mesh(puff, mat), s = R(10, 22);
                m.scale.set(s * 1.5, s * 0.55, s); m.position.set((k - n / 2) * 15 + R(-5, 5), R(0, 5), R(-10, 10));
                c.add(m);
            }
            const a = rand() * 6.283, d = R(70, 260);
            c.position.set(Math.cos(a) * d, R(-75, -30), Math.sin(a) * d);
            clouds.add(c);
        }
        scene.add(clouds);
    }

    // ── Grass patches with spiky tufts ────────────────────────────────────
    const patches = [
        [-42, 6, 8], [-47, -8, 7], [-30, -26, 9], [30, -28, 10], [50, 8, 6], [-5, 18, 5],
        [22, -22, 6], [-20, 34, 5], [28, 34, 6], [-52, 30, 5],
    ];
    {
        const mat = new THREE.MeshStandardMaterial({ color: 0x7f9a45, roughness: 1 });
        for (const [x, z, r] of patches) {
            const m = new THREE.Mesh(new THREE.CircleGeometry(r, 28), mat);
            m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z); m.receiveShadow = true; scene.add(m);
        }
        const blade = (ox, oz, tilt) => { const g = new THREE.ConeGeometry(0.1, 0.9, 3); g.translate(0, 0.45, 0); g.rotateZ(tilt); g.rotateY(ox * 9); g.translate(ox, 0, oz); return g; };
        const tuft = mergeGeometries([blade(0, 0, 0.1), blade(0.15, 0.05, -0.3), blade(-0.12, 0.1, 0.35), blade(0.05, -0.14, -0.1), blade(-0.1, -0.1, 0.2)]);
        const spots = [];
        for (const [x, z, r] of patches) for (let i = 0; i < r * r * 3.2; i++) {
            const a = rand() * 6.283, d = Math.sqrt(rand()) * r * 0.97;
            spots.push([x + Math.cos(a) * d, z + Math.sin(a) * d]);
        }
        const mesh = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, side: THREE.DoubleSide }), spots.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
        spots.forEach(([x, z], i) => {
            const s = R(0.8, 1.7);
            m4.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, rand() * 6.28, 0)), new THREE.Vector3(s, s * R(0.8, 1.5), s));
            mesh.setMatrixAt(i, m4); col.setHSL(R(0.17, 0.27), R(0.45, 0.65), R(0.3, 0.45)); mesh.setColorAt(i, col);
        });
        mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh);
    }

    // ── Aspens + a few pines ──────────────────────────────────────────────
    {
        const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 5, 6); trunkGeo.translate(0, 2.5, 0);
        const blobs = [];
        for (let i = 0; i < 6; i++) {
            const g = new THREE.IcosahedronGeometry(R(1.2, 1.9), 0);
            g.translate(R(-1.1, 1.1), 5 + R(0, 2.8), R(-1.1, 1.1)); blobs.push(g);
        }
        const canopyGeo = mergeGeometries(blobs);
        const pineGeo = mergeGeometries([[2.2, 3.2, 2.6], [1.7, 2.8, 4.3], [1.1, 2.4, 5.8]].map(([r, h, y]) => { const g = new THREE.ConeGeometry(r, h, 7); g.translate(0, y, 0); return g; }));

        const aspens = [], pines = [];
        const clear = (x, z, r) => [...ZONES, { x: spawn.x, z: spawn.z }].every(o => Math.hypot(o.x - x, o.z - z) > r);
        const groves = [[-48, 18, 9], [-50, -10, 6], [-8, -33, 8], [50, 34, 5], [52, -30, 8], [20, -34, 7], [-30, 36, 5]];
        for (const [gx, gz, gr] of groves) {
            for (let i = 0; i < 9; i++) {
                const a = rand() * 6.283, d = Math.sqrt(rand()) * gr;
                const x = gx + Math.cos(a) * d, z = gz + Math.sin(a) * d;
                if (Math.abs(x) > ISLAND.hx - 3 || Math.abs(z) > ISLAND.hz - 3) continue;
                if (!clear(x, z, 9)) continue;
                (rand() < 0.28 ? pines : aspens).push({ x, z, s: R(0.85, 1.35) });
            }
        }
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
        const place = (list, ...meshes) => list.forEach((t, i) => {
            m4.compose(new THREE.Vector3(t.x, 0, t.z), q.setFromEuler(e.set(0, rand() * 6.28, 0)), new THREE.Vector3(t.s, t.s * R(0.9, 1.2), t.s));
            meshes.forEach(m => m.setMatrixAt(i, m4));
            physics.addStaticBox({ x: 0.4, y: 2.5, z: 0.4 }, { x: t.x, y: 2.5, z: t.z });
        });
        const aTrunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0xece4d6, roughness: 0.9 }), aspens.length);
        const aCanopy = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), aspens.length);
        place(aspens, aTrunk, aCanopy);
        const palette = [0xffb02e, 0xff8c2e, 0xf2c94c, 0xe8642c, 0xffa04a];
        aspens.forEach((_, i) => aCanopy.setColorAt(i, col.set(palette[Math.floor(rand() * palette.length)])));
        const pTrunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a3b30, roughness: 1 }), pines.length);
        const pFol = new THREE.InstancedMesh(pineGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), pines.length);
        place(pines, pTrunk, pFol);
        pines.forEach((_, i) => pFol.setColorAt(i, col.setHSL(R(0.33, 0.42), 0.4, R(0.16, 0.24))));
        for (const m of [aTrunk, aCanopy, pTrunk, pFol]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
    }

    // ── Flatirons backdrop ────────────────────────────────────────────────
    {
        const slabs = [[-36, 15, 26, 7], [-13, 19, 36, 8], [11, 16, 31, 7.5], [34, 14, 24, 6.5]];
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
        const cLow = new THREE.Color(0xa24a37), cHigh = new THREE.Color(0xe08a62), c = new THREE.Color();
        for (const [x, w, h, d] of slabs) {
            const g = new THREE.BoxGeometry(w, h, d, 3, 10, 1);
            const p = g.attributes.position, col = [];
            for (let i = 0; i < p.count; i++) {
                const t = (p.getY(i) + h / 2) / h;                 // 0 bottom … 1 top
                const taper = 1 - t * 0.55;                         // narrower toward the top
                p.setX(i, p.getX(i) * taper + (rand() - 0.5) * 0.6);
                p.setZ(i, p.getZ(i) * (1 - t * 0.45) + (rand() - 0.5) * 0.3);
                const band = 0.5 + 0.5 * Math.sin(t * 14 + x);
                c.copy(cLow).lerp(cHigh, t * 0.8 + band * 0.18); col.push(c.r, c.g, c.b);
            }
            g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
            g.computeVertexNormals();
            const tilt = -0.42;                                     // lean away from the viewer
            const slab = new THREE.Mesh(g, mat);
            const pivot = new THREE.Group();
            pivot.position.set(x, 0, -ISLAND.hz + 6); pivot.rotation.x = tilt;
            slab.position.y = h / 2 - 1; pivot.add(slab); slab.castShadow = slab.receiveShadow = true;
            scene.add(pivot);
            const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0));
            const ctr = new THREE.Vector3(0, h / 2 - 1, 0).applyQuaternion(q).add(pivot.position);
            physics.addStaticBox({ x: w * 0.4, y: h / 2, z: d * 0.45 }, ctr, q);
        }
    }

    // ── Crates, cones, balls ──────────────────────────────────────────────
    {
        const woodTex = canvasTex(128, 128, (g, w, h) => {
            g.fillStyle = '#c98a4b'; g.fillRect(0, 0, w, h);
            g.fillStyle = '#b3743a'; for (let i = 0; i < 4; i++) g.fillRect(0, i * 32 + 2, w, 3);
            g.fillStyle = '#8a5428'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10); g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h);
            g.strokeStyle = '#8a5428'; g.lineWidth = 9; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.stroke();
        });
        const crateGeo = new THREE.BoxGeometry(1.3, 1.3, 1.3);
        const crateMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.9 });
        const crate = (x, y, z, ry = 0) => {
            const m = new THREE.Mesh(crateGeo, crateMat); m.castShadow = m.receiveShadow = true; scene.add(m);
            physics.addDynamicBox(m, { x: 0.65, y: 0.65, z: 0.65 }, 5, { x, y, z }, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry));
        };
        // pyramid wall (knock it over after the ramp)
        for (let layer = 0; layer < 4; layer++) for (let i = 0; i < 4 - layer; i++) {
            crate(28, 0.66 + layer * 1.31, 14 + (i - (3 - layer) / 2) * 1.36);
        }
        // loose crates, kept clear of the letter row, ramp, zones and trees
        const loose = [[-30, 30, 1], [-26, -20, 2], [-12, -23, 1], [4, -23, 1], [15, -21, 2], [22, -29, 1],
            [34, -5, 1], [37, 5, 1], [20, 1, 1], [-3, 11, 1], [8, 11, 1], [41, -27, 3], [-23, -29, 2]];
        loose.forEach(([x, z, n]) => { for (let k = 0; k < n; k++) crate(x + R(-0.15, 0.15), 0.66 + k * 1.31, z, rand() * 3); });

        const coneGeo = mergeGeometries([
            new THREE.ConeGeometry(0.32, 0.95, 14).translate(0, 0.0, 0),
            new THREE.BoxGeometry(0.8, 0.07, 0.8).translate(0, -0.5, 0),
        ].map(g => g.toNonIndexed ? g.toNonIndexed() : g));
        const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a1f, roughness: 0.6 });
        for (let i = 0; i < 12; i++) {
            const m = new THREE.Mesh(coneGeo, coneMat); m.castShadow = true; scene.add(m);
            physics.addDynamicBox(m, { x: 0.38, y: 0.5, z: 0.38 }, 0.8, { x: -26 + i * 2.6, y: 0.55, z: 4 + Math.sin(i * 0.9) * 2 });
        }
        const ballMat = [0xff5d8f, 0x4cc9f0, 0xffd166].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 }));
        [[10, 24], [-4, 6], [30, -10]].forEach(([x, z], i) => {
            const m = new THREE.Mesh(new THREE.SphereGeometry(1.4, 24, 16), ballMat[i]); m.castShadow = true; scene.add(m);
            physics.addDynamicSphere(m, 1.4, 3, { x, y: 1.6, z });
        });
    }

    // ── Ramp ──────────────────────────────────────────────────────────────
    {
        const L = 11, H = 2.8, W = 7, x0 = -17, z0 = 16;
        const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(L, 0); tri.lineTo(L, H); tri.closePath();
        const g = new THREE.ExtrudeGeometry(tri, { depth: W, bevelEnabled: false });
        g.translate(0, 0, -W / 2);
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd9b36a, roughness: 0.85, flatShading: true }));
        m.position.set(x0, 0, z0); m.castShadow = m.receiveShadow = true; scene.add(m);
        const a = Math.atan2(H, L), hyp = Math.hypot(L, H), th = 0.2;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
        physics.addStaticBox({ x: hyp / 2, y: th, z: W / 2 },
            { x: x0 + L / 2 + Math.sin(a) * th, y: H / 2 - Math.cos(a) * th, z: z0 }, q);
        // chevrons painted on the ramp
        const stripe = new THREE.MeshStandardMaterial({ color: 0x2b2438, roughness: 1 });
        for (let i = 0; i < 4; i++) {
            const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, W * 0.8), stripe);
            const t = (i + 1) / 5;
            s.position.set(x0 + L * t, H * t + 0.03, z0); s.rotation.z = a; scene.add(s);
        }
    }

    // ── Lamps ─────────────────────────────────────────────────────────────
    const lampLights = [];
    {
        const post = new THREE.MeshStandardMaterial({ color: 0x3a3340, roughness: 0.7 });
        const glow = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffb24a, emissiveIntensity: 2.2 });
        [[-34, 9], [-14, 24], [10, 25], [38, 16], [40, -8], [-41, -17], [-4, -2]].forEach(([x, z]) => {
            const g = new THREE.Group();
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 3.4, 8), post); p.position.y = 1.7; p.castShadow = true; g.add(p);
            const h = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), post); h.position.y = 3.5; g.add(h);
            const l = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.8, 0.62), glow); l.position.y = 3.95; g.add(l);
            const c = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.45, 4), post); c.position.y = 4.55; c.rotation.y = Math.PI / 4; g.add(c);
            g.position.set(x, 0, z); scene.add(g);
            physics.addStaticBox({ x: 0.25, y: 1.7, z: 0.25 }, { x, y: 1.7, z });
            const pl = new THREE.PointLight(0xffa850, 18, 22, 1.6); pl.position.set(x, 4, z); scene.add(pl); lampLights.push(pl);
        });
    }

    // ── Zones (rings on the ground + hand-lettered labels) ────────────────
    try { await document.fonts.load("700 80px 'Caveat'"); } catch (_) { /* fall back to cursive */ }
    const zones = ZONES.map(def => {
        const g = new THREE.Group(); g.position.set(def.x, 0.05, def.z);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(3.5, 3.85, 64), ringMat); ring.rotation.x = -Math.PI / 2; g.add(ring);
        const fillMat = new THREE.MeshBasicMaterial({ color: 0xffb35a, transparent: true, opacity: 0.12, depthWrite: false });
        const fill = new THREE.Mesh(new THREE.CircleGeometry(3.5, 48), fillMat); fill.rotation.x = -Math.PI / 2; g.add(fill);
        const tex = canvasTex(512, 160, (c, w, h) => {
            c.font = "700 140px 'Caveat', 'Segoe Script', cursive"; c.textAlign = 'center'; c.textBaseline = 'middle';
            c.fillStyle = '#3b1f33'; c.fillText(def.label, w / 2 + 4, h / 2 + 5);
            c.fillStyle = '#fff3d6'; c.fillText(def.label, w / 2, h / 2);
        });
        const label = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.8), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
        label.rotation.x = -Math.PI / 2; label.position.y = 0.02;
        const labelRig = new THREE.Group(); labelRig.rotation.y = Math.PI / 4;   // read along the screen's horizontal
        labelRig.add(label); g.add(labelRig);
        scene.add(g);
        return { ...def, group: g, ringMat, fillMat, active: 0 };
    });

    // ── Giant 3D name letters (each one is a physics body) ────────────────
    try {
        const font = await new Promise((res, rej) => new FontLoader().load(
            'https://cdn.jsdelivr.net/npm/three@0.160/examples/fonts/helvetiker_bold.typeface.json', res, undefined, rej));
        const mat = new THREE.MeshStandardMaterial({ color: 0xffc24d, roughness: 0.4, metalness: 0.1, emissive: 0x4a2a00, emissiveIntensity: 0.5 });
        const text = 'ZACH CATERER', size = 4.4, gap = 0.55;
        const glyphs = [];
        let total = 0;
        for (const ch of text) {
            if (ch === ' ') { glyphs.push({ ch, w: 2.6 }); total += 2.6; continue; }
            const geo = new TextGeometry(ch, { font, size, height: 1.7, depth: 1.7, curveSegments: 5, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.1, bevelSegments: 2 });
            geo.computeBoundingBox(); geo.center();
            const bb = geo.boundingBox, w = bb.max.x - bb.min.x;
            glyphs.push({ ch, geo, w, h: bb.max.y - bb.min.y, d: bb.max.z - bb.min.z });
            total += w + gap;
        }
        let cx = -total / 2 + 1;
        for (const gl of glyphs) {
            if (!gl.geo) { cx += gl.w; continue; }
            const m = new THREE.Mesh(gl.geo, mat); m.castShadow = m.receiveShadow = true; scene.add(m);
            physics.addDynamicBox(m, { x: gl.w / 2, y: gl.h / 2, z: gl.d / 2 }, 7, { x: cx + gl.w / 2, y: gl.h / 2 + 0.02, z: -9 });
            cx += gl.w + gap;
        }
    } catch (err) {
        console.warn('Could not load font for the name letters:', err);
    }

    // ── Per-frame ─────────────────────────────────────────────────────────
    function update(dt, camPos, focus, carPos, t) {
        sky.position.copy(camPos); sky.userData.stars.position.copy(camPos);
        sun.position.set(focus.x + sunDir.x * 100, focus.y + sunDir.y * 100, focus.z + sunDir.z * 100);
        sun.target.position.copy(focus);
        for (const c of clouds.children) { c.position.x += dt * 1.6; if (c.position.x > 280) c.position.x = -280; }
        let nearest = null;
        for (const z of zones) {
            const d = Math.hypot(z.x - carPos.x, z.z - carPos.z);
            const inside = d < 4.2;
            z.active += ((inside ? 1 : 0) - z.active) * Math.min(1, dt * 8);
            z.ringMat.opacity = 0.55 + 0.4 * z.active + 0.08 * Math.sin(t * 3 + z.x);
            z.fillMat.opacity = 0.1 + 0.3 * z.active;
            z.group.children[0].scale.setScalar(1 + 0.06 * z.active * Math.sin(t * 8) + 0.05 * z.active);
            if (inside) nearest = z;
        }
        for (const l of lampLights) l.intensity = 17 + Math.sin(t * 2.3 + l.position.x) * 1.2;
        return nearest;
    }

    return { update, sun, zones, spawn };
}
