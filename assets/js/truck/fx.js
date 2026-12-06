// Soft dust puffs: one Points object with a ring buffer of particles.

import * as THREE from 'three';

export class Dust {
    constructor(scene, max = 360) {
        this.max = max;
        this.head = 0;
        this.pos = new Float32Array(max * 3);
        this.vel = new Float32Array(max * 3);
        this.age = new Float32Array(max).fill(9);
        this.life = new Float32Array(max).fill(1);
        this.size0 = new Float32Array(max);
        this.aSize = new Float32Array(max);
        this.aAlpha = new Float32Array(max);

        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        g.setAttribute('aSize', new THREE.BufferAttribute(this.aSize, 1));
        g.setAttribute('aAlpha', new THREE.BufferAttribute(this.aAlpha, 1));
        this.uniforms = { uScale: { value: window.innerHeight * 0.9 }, uColor: { value: new THREE.Color(0xf3c9a0) } };
        const m = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, uniforms: this.uniforms,
            vertexShader: /* glsl */`
                attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
                void main() {
                    vA = aAlpha;
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    gl_PointSize = aSize * uScale / -mv.z;
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: /* glsl */`
                uniform vec3 uColor; varying float vA;
                void main() {
                    float d = length(gl_PointCoord - 0.5);
                    float a = smoothstep(0.5, 0.1, d) * vA;
                    if (a < 0.01) discard;
                    gl_FragColor = vec4(uColor, a);
                }`,
        });
        this.points = new THREE.Points(g, m);
        this.points.frustumCulled = false;
        scene.add(this.points);
    }

    emit(x, y, z, vx, vy, vz, size = 1) {
        const i = this.head; this.head = (this.head + 1) % this.max;
        this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
        this.vel[i * 3] = vx + (Math.random() - 0.5) * 1.2;
        this.vel[i * 3 + 1] = vy;
        this.vel[i * 3 + 2] = vz + (Math.random() - 0.5) * 1.2;
        this.age[i] = 0; this.life[i] = 0.7 + Math.random() * 0.6; this.size0[i] = size;
    }

    burst(x, y, z, n = 14, speed = 3) {
        for (let k = 0; k < n; k++) {
            const a = Math.random() * 6.28;
            this.emit(x, y, z, Math.cos(a) * speed, 1 + Math.random() * 1.5, Math.sin(a) * speed, 1 + Math.random());
        }
    }

    resize() { this.uniforms.uScale.value = window.innerHeight * 0.9; }

    update(dt) {
        for (let i = 0; i < this.max; i++) {
            if (this.age[i] >= this.life[i]) { this.aAlpha[i] = 0; continue; }
            this.age[i] += dt;
            const t = this.age[i] / this.life[i];
            this.pos[i * 3] += this.vel[i * 3] * dt;
            this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
            this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
            this.vel[i * 3] *= 0.96; this.vel[i * 3 + 1] *= 0.97; this.vel[i * 3 + 2] *= 0.96;
            this.aSize[i] = this.size0[i] * (0.6 + t * 2.2);
            this.aAlpha[i] = 0.5 * (1 - t) * Math.min(t * 8, 1);
        }
        const g = this.points.geometry;
        g.attributes.position.needsUpdate = true;
        g.attributes.aSize.needsUpdate = true;
        g.attributes.aAlpha.needsUpdate = true;
    }
}
