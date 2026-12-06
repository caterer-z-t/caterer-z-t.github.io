// Raycast-vehicle truck (cannon-es). Chassis forward = +X, up = +Y, right = +Z.
// The visual model is built nose-toward-+Z and rotated into that frame by truckModel.js.

import { CANNON } from './physics.js';
import { WHEEL_R, WHEEL_LAYOUT } from './truckModel.js';

const REST_LENGTH = 0.5;
const CONNECT_Y = 0.15;
// ground contact point is this far below the chassis body origin when at rest
export const RIDE_OFFSET = -(CONNECT_Y - REST_LENGTH) + WHEEL_R;   // 0.97

const ENGINE = 700;           // N per wheel (4x4)
const BRAKE = 22;
const IDLE_BRAKE = 0.6;
const MAX_SPEED = 24;         // m/s without boost
const BOOST_SPEED = 38;
const MAX_STEER = 0.5;

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class Vehicle {
    constructor(physics, truck, spawn, fx) {
        this.physics = physics;
        this.truck = truck;
        this.spawn = spawn;
        this.fx = fx;

        // chassis: low centre of mass (shape is lifted above the body origin)
        const body = new CANNON.Body({ mass: 220, material: physics.mats.car });
        body.addShape(new CANNON.Box(new CANNON.Vec3(2.45, 0.6, 1.0)), new CANNON.Vec3(0, 0.5, 0));
        body.linearDamping = 0.04;
        body.angularDamping = 0.55;
        body.allowSleep = false;
        this.body = body;

        const v = new CANNON.RaycastVehicle({ chassisBody: body, indexRightAxis: 2, indexForwardAxis: 0, indexUpAxis: 1 });
        this.rc = v;
        WHEEL_LAYOUT.forEach(([mx, mz, front]) => {
            v.addWheel({
                radius: WHEEL_R,
                directionLocal: new CANNON.Vec3(0, -1, 0),
                axleLocal: new CANNON.Vec3(0, 0, 1),
                chassisConnectionPointLocal: new CANNON.Vec3(mz, CONNECT_Y, -mx),   // model (x,z) → chassis (forward, right)
                suspensionStiffness: 38,
                suspensionRestLength: REST_LENGTH,
                maxSuspensionTravel: 0.6,
                maxSuspensionForce: 100000,
                dampingRelaxation: 2.6,
                dampingCompression: 4.8,
                frictionSlip: 3.4,
                rollInfluence: 0.06,
                sideFrictionStiffness: 1.1,
                useCustomSlidingRotationalSpeed: true,
                customSlidingRotationalSpeed: -30,
            });
            v.wheelInfos[v.wheelInfos.length - 1].isFront = front;
        });
        v.addToWorld(physics.world);

        this.steer = 0;
        this.engine = 0;
        this.flipTimer = 0;
        this.canFlip = false;
        this.dustAcc = 0;
        this.lastContact = true;
        this.reset();
    }

    reset(inPlace = false) {
        const b = this.body;
        if (inPlace) {
            // upright where we are, keeping heading
            const f = new CANNON.Vec3(1, 0, 0); b.quaternion.vmult(f, f);
            const yaw = Math.atan2(-f.z, f.x);
            b.position.y += 2.5;
            b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
        } else {
            b.position.set(this.spawn.x, 2.2, this.spawn.z);
            b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), this.spawn.yaw);
        }
        b.velocity.setZero(); b.angularVelocity.setZero();
        this.steer = 0; this.flipTimer = 0; this.canFlip = false;
    }

    get speed() { return this.body.velocity.length(); }
    get forwardSpeed() {
        const f = new CANNON.Vec3(1, 0, 0); this.body.quaternion.vmult(f, f);
        return this.body.velocity.dot(f);
    }
    get upDot() {
        const u = new CANNON.Vec3(0, 1, 0); this.body.quaternion.vmult(u, u); return u.y;
    }

    update(dt, inp) {
        const fs = this.forwardSpeed;
        const v = this.rc;
        const top = inp.boost ? BOOST_SPEED : MAX_SPEED;

        // ── Engine / brake ────────────────────────────────────────────────
        let engine = 0, brake = 0;
        const goingForward = fs > 0.7, goingBack = fs < -0.7;
        if (inp.throttle > 0) {
            if (goingBack) brake = BRAKE;                       // switching direction → brake first
            else engine = ENGINE * (inp.boost ? 1.8 : 1) * (1 - smoothstep(top * 0.6, top, fs));
        } else if (inp.reverse > 0) {
            if (goingForward) brake = BRAKE;
            else engine = -ENGINE * 0.6 * (1 - smoothstep(6, 12, -fs));
        } else {
            brake = IDLE_BRAKE;
        }
        // past top speed (e.g. boost released) bleed off gently
        if (fs > top) engine = 0;
        this.engine = engine;

        const hb = inp.handbrake;
        for (let i = 0; i < 4; i++) {
            const rear = !v.wheelInfos[i].isFront;
            v.applyEngineForce(engine, i);
            v.setBrake(hb && rear ? 40 : brake, i);
            v.wheelInfos[i].frictionSlip = hb && rear ? 1.0 : 3.4;
        }

        // ── Steering ──────────────────────────────────────────────────────
        const target = inp.steer * MAX_STEER * (1 - 0.55 * smoothstep(8, 28, Math.abs(fs)));
        this.steer += (target - this.steer) * (1 - Math.exp(-9 * dt));
        for (let i = 0; i < 4; i++) if (v.wheelInfos[i].isFront) v.setSteeringValue(this.steer, i);

        // ── Flip detection + recovery assist ──────────────────────────────
        const up = this.upDot;
        const wheelsOnGround = v.wheelInfos.some(w => w.isInContact);
        if (up < 0.35 && this.speed < 4) this.flipTimer += dt; else this.flipTimer = 0;
        this.canFlip = this.flipTimer > 1.0;
        if (this.canFlip && inp.flip) { this.reset(true); }
        this.lastContact = wheelsOnGround;

        // ── Dust ──────────────────────────────────────────────────────────
        const spd = this.speed;
        if (this.fx && spd > 3 && wheelsOnGround) {
            const slip = hb ? 2.5 : 1;
            this.dustAcc += dt * (spd * 1.6 * slip);
            while (this.dustAcc >= 1) {
                this.dustAcc -= 1;
                for (let i = 2; i < 4; i++) {
                    const w = v.wheelInfos[i];
                    if (!w.isInContact) continue;
                    const p = w.raycastResult.hitPointWorld;
                    this.fx.emit(p.x, p.y + 0.15, p.z, -this.body.velocity.x * 0.12, 0.8 + Math.random(), -this.body.velocity.z * 0.12, 0.7 + Math.random() * 0.6);
                }
            }
        }
    }

    // copy physics → meshes
    sync(t) {
        const b = this.body;
        const root = this.truck.root;
        // root sits at the body origin (so it rotates about it); the model hangs
        // RIDE_OFFSET below, which puts its wheels' ground line at the right height
        root.position.copy(b.position);
        root.quaternion.copy(b.quaternion);
        this.truck.model.position.y = -RIDE_OFFSET;

        for (let i = 0; i < 4; i++) {
            this.rc.updateWheelTransform(i);
            const tr = this.rc.wheelInfos[i].worldTransform;
            const w = this.truck.wheels[i];
            w.position.copy(tr.position);
            w.quaternion.copy(tr.quaternion);
        }
        this.truck.animate(t, this.speed);
    }
}
