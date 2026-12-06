// Procedural lifted 4x4: chunky toy-truck proportions, built from primitives.
// Model space: origin on the ground under the truck, nose toward +Z, left = +X.
// Wheels are separate groups (positioned by the physics) so the body can bounce
// independently of them.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const WHEEL_R = 0.62;
export const WHEEL_W = 0.5;
// [modelX, modelZ, isFront]
export const WHEEL_LAYOUT = [
    [+1.08, +1.6, true], [-1.08, +1.6, true],
    [+1.08, -1.6, false], [-1.08, -1.6, false],
];

export const PAINT_COLORS = [0xe8531e, 0x2f7de1, 0xf2c230, 0x3cae6a, 0xd9407f, 0xf1ece4];

let wheelParts = null;
function getWheelParts() {
    if (wheelParts) return wheelParts;
    const R = WHEEL_R;
    const s = R / 0.58;                                    // everything below is drawn for R = .58
    const profile = [[.33, -.22], [.45, -.255], [.54, -.24], [.575, -.17], [.585, -.08], [.585, .08],
        [.575, .17], [.54, .24], [.45, .255], [.33, .22]].map(([r, a]) => new THREE.Vector2(r * s, a * s));
    const tire = new THREE.LatheGeometry(profile, 28); tire.rotateZ(Math.PI / 2);

    const lugs = [];
    const n = 14;
    for (let row = 0; row < 2; row++) {
        for (let k = 0; k < n; k++) {
            const g = new THREE.BoxGeometry(0.22 * s, 0.11 * s, 0.19 * s);
            g.translate((row ? 0.13 : -0.13) * s, (0.585 + 0.02) * s, 0);
            g.rotateX(((k + row * 0.5) / n) * Math.PI * 2);
            lugs.push(g);
        }
    }
    const tread = mergeGeometries(lugs);

    const rim = new THREE.CylinderGeometry(0.34 * s, 0.34 * s, 0.48 * s, 24, 1, true); rim.rotateZ(Math.PI / 2);
    const disc = new THREE.CylinderGeometry(0.33 * s, 0.33 * s, 0.05 * s, 24); disc.rotateZ(Math.PI / 2);
    const spokes = [];
    for (let k = 0; k < 3; k++) {
        const g = new THREE.BoxGeometry(0.42 * s, 0.64 * s, 0.07 * s); g.rotateX((k * Math.PI) / 3); spokes.push(g);
    }
    const hub = new THREE.CylinderGeometry(0.12 * s, 0.12 * s, 0.5 * s, 14); hub.rotateZ(Math.PI / 2);
    spokes.push(hub);
    const spokeGeo = mergeGeometries(spokes);

    wheelParts = { tire, tread, rim, disc, spokeGeo };
    return wheelParts;
}

function makeWheel(mats) {
    const p = getWheelParts();
    const g = new THREE.Group();
    const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; g.add(m); return m; };
    add(p.tire, mats.tire); add(p.tread, mats.tire);
    add(p.rim, mats.rim); add(p.disc, mats.black); add(p.spokeGeo, mats.darkMetal);
    return g;
}

export function createTruck(envMap) {
    const root = new THREE.Group();      // follows the chassis body
    const model = new THREE.Group();     // model space → chassis space (nose +Z → +X)
    model.rotation.y = Math.PI / 2;
    root.add(model);

    const std = (opts) => new THREE.MeshStandardMaterial({ envMap, envMapIntensity: 0.7, ...opts });
    const mats = {
        paint: std({ color: PAINT_COLORS[0], roughness: 0.32, metalness: 0.2 }),
        black: std({ color: 0x17191c, roughness: 0.7, metalness: 0.15 }),
        darkMetal: std({ color: 0x2a2e33, roughness: 0.5, metalness: 0.6 }),
        rim: std({ color: 0xc9ced4, roughness: 0.28, metalness: 0.75, side: THREE.DoubleSide }),
        tire: std({ color: 0x141414, roughness: 0.95, metalness: 0, envMapIntensity: 0.2 }),
        glass: std({ color: 0x1c2b3a, roughness: 0.08, metalness: 0.7, transparent: true, opacity: 0.62, envMapIntensity: 1.2 }),
        interior: std({ color: 0x23211f, roughness: 0.9 }),
        white: std({ color: 0xf4f1ea, roughness: 0.45 }),
        lampWhite: new THREE.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff0b8, emissiveIntensity: 2.2 }),
        lampRed: new THREE.MeshStandardMaterial({ color: 0xff3b2a, emissive: 0xff2a1a, emissiveIntensity: 1.6 }),
        lampAmber: new THREE.MeshStandardMaterial({ color: 0xffb02e, emissive: 0xff9a10, emissiveIntensity: 1.4 }),
    };

    const rbox = (w, h, l, mat, x, y, z, r = 0.07) => {
        const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, l, 3, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, l / 2 - 0.001)), mat);
        m.position.set(x, y, z); m.castShadow = true; model.add(m); return m;
    };
    const box = (w, h, l, mat, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
        m.position.set(x, y, z); m.castShadow = true; model.add(m); return m;
    };
    const cyl = (r, len, mat, x, y, z, axis = 'x', seg = 12) => {
        const g = new THREE.CylinderGeometry(r, r, len, seg);
        if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
        const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = true; model.add(m); return m;
    };

    // ── Frame & body ──────────────────────────────────────────────────────
    box(1.2, 0.24, 4.7, mats.black, 0, 0.82, 0);                         // chassis rails
    rbox(1.95, 0.6, 3.5, mats.paint, 0, 1.3, 0.75, 0.1);                 // tub: cab + engine bay
    rbox(1.8, 0.2, 1.5, mats.paint, 0, 1.7, 1.7, 0.08);                  // hood
    box(0.5, 0.05, 0.7, mats.black, 0, 1.83, 1.85);                      // hood scoop
    // bed
    box(1.8, 0.12, 1.5, mats.black, 0, 1.12, -1.65);                     // bed floor
    for (const s of [-1, 1]) rbox(0.12, 0.62, 1.55, mats.paint, s * 0.91, 1.43, -1.62, 0.04);
    rbox(1.95, 0.62, 0.12, mats.paint, 0, 1.43, -2.4, 0.04);             // tailgate
    rbox(1.8, 0.62, 0.12, mats.paint, 0, 1.43, -0.88, 0.04);             // headboard

    // cab greenhouse (extruded side profile → windshield rake)
    const prof = new THREE.Shape();
    prof.moveTo(-0.95, 0); prof.lineTo(0.95, 0); prof.lineTo(0.55, 0.62); prof.lineTo(-0.9, 0.62); prof.closePath();
    const gh = new THREE.ExtrudeGeometry(prof, { depth: 1.78, bevelEnabled: false });
    gh.rotateY(-Math.PI / 2); gh.translate(0.89, 0, 0);
    const glass = new THREE.Mesh(gh, mats.glass); glass.position.set(0, 1.6, 0.05); glass.castShadow = true; model.add(glass);
    rbox(1.9, 0.07, 1.65, mats.paint, 0, 2.25, -0.28, 0.03);              // roof
    // interior seats seen through glass
    for (const s of [-1, 1]) { box(0.5, 0.18, 0.5, mats.interior, s * 0.45, 1.66, -0.1); box(0.5, 0.5, 0.12, mats.interior, s * 0.45, 1.95, -0.4); }
    box(1.7, 0.2, 0.3, mats.interior, 0, 1.78, 0.62);                     // dash

    // accent stripes
    box(0.46, 0.012, 1.5, mats.white, 0, 1.806, 1.7);
    box(0.46, 0.012, 1.66, mats.white, 0, 2.292, -0.28);

    // roll hoop over the bed
    for (const s of [-1, 1]) cyl(0.045, 1.25, mats.black, s * 0.84, 2.0, -1.0, 'y');
    cyl(0.045, 1.72, mats.black, 0, 2.62, -1.0, 'x');
    for (const s of [-1, 1]) {
        const stay = cyl(0.035, 1.5, mats.black, s * 0.84, 2.0, -1.85, 'y'); stay.rotation.x = -0.45; stay.position.set(s * 0.84, 2.1, -1.75);
    }

    // light bar on the roof
    box(1.35, 0.1, 0.14, mats.black, 0, 2.36, 0.3);
    box(1.25, 0.06, 0.04, mats.lampWhite, 0, 2.36, 0.385);

    // ── Front end ─────────────────────────────────────────────────────────
    box(2.1, 0.3, 0.28, mats.black, 0, 0.98, 2.66);                       // bumper
    cyl(0.14, 0.22, mats.darkMetal, 0, 0.98, 2.84, 'x'); box(0.5, 0.1, 0.12, mats.darkMetal, 0, 0.98, 2.84);   // winch
    box(1.1, 0.4, 0.08, mats.black, 0, 1.38, 2.47);                        // grille
    for (let i = -3; i <= 3; i++) box(0.07, 0.3, 0.05, mats.white, i * 0.14, 1.38, 2.52);
    for (const s of [-1, 1]) {
        cyl(0.17, 0.1, mats.lampWhite, s * 0.74, 1.42, 2.5, 'z', 16);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.03, 8, 20), mats.black); ring.position.set(s * 0.74, 1.42, 2.5); model.add(ring);
        box(0.18, 0.08, 0.06, mats.lampAmber, s * 0.74, 1.14, 2.5);
    }
    // ── Rear ──────────────────────────────────────────────────────────────
    box(2.1, 0.26, 0.24, mats.black, 0, 0.98, -2.5);
    for (const s of [-1, 1]) box(0.12, 0.34, 0.06, mats.lampRed, s * 0.9, 1.45, -2.47);
    // spare tire on the tailgate
    const spare = makeWheel(mats); spare.rotation.y = Math.PI / 2; spare.position.set(0, 1.72, -2.75); spare.scale.setScalar(0.92);
    model.add(spare);

    // ── Sides ─────────────────────────────────────────────────────────────
    for (const s of [-1, 1]) {
        box(0.24, 0.12, 1.9, mats.black, s * 0.98, 0.92, 0.2);              // rock slider
        box(0.1, 0.1, 0.28, mats.black, s * 1.02, 2.0, 0.75).rotation.y = 0; // mirror stalk
        box(0.14, 0.2, 0.26, mats.black, s * 1.12, 2.05, 0.75);              // mirror
        // fender flares
        for (const z of [1.6, -1.6]) {
            const flare = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R + 0.14, 0.07, 8, 22, Math.PI), mats.black);
            flare.rotateY(Math.PI / 2); flare.position.set(s * 1.04, WHEEL_R + 0.18, z); model.add(flare);
        }
    }
    // antenna with a flag
    const ant = cyl(0.012, 1.8, mats.black, -0.86, 2.55, -0.4, 'y', 6);
    const flagPivot = new THREE.Group(); flagPivot.position.set(-0.86, 3.4, -0.4); model.add(flagPivot);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.26), new THREE.MeshStandardMaterial({ color: 0xffd23f, side: THREE.DoubleSide, emissive: 0x663d00 }));
    flag.rotation.y = Math.PI / 2; flag.position.set(0, -0.12, -0.25); flagPivot.add(flag);

    // ── Wheels (world-space groups; physics positions them) ───────────────
    const wheels = WHEEL_LAYOUT.map(() => {
        const wRoot = new THREE.Group();
        const adapter = new THREE.Group();       // model wheel axle (X) → physics axle (Z)
        adapter.rotation.y = Math.PI / 2;
        adapter.add(makeWheel(mats));
        wRoot.add(adapter);
        return wRoot;
    });

    function setPaint(hex) { mats.paint.color.set(hex); }
    function animate(t, speed) {
        flagPivot.rotation.y = Math.sin(t * 18) * Math.min(speed * 0.02, 0.5);
        flagPivot.rotation.z = -Math.min(speed * 0.012, 0.4);
    }

    return { root, model, wheels, setPaint, animate, mats };
}
