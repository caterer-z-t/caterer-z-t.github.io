// Thin wrapper around cannon-es: one world, a few materials, and a list of
// (mesh, body) pairs that get copied across every frame.

import * as CANNON from 'cannon-es';

export { CANNON };

export function createPhysics() {
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -24, 0) });
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.allowSleep = true;
    world.solver.iterations = 14;
    world.defaultContactMaterial.friction = 0.4;

    const mats = {
        ground: new CANNON.Material('ground'),
        prop: new CANNON.Material('prop'),
        car: new CANNON.Material('car'),
    };
    const contact = (a, b, friction, restitution) =>
        world.addContactMaterial(new CANNON.ContactMaterial(mats[a], mats[b], { friction, restitution }));
    contact('prop', 'ground', 0.55, 0.12);
    contact('prop', 'prop', 0.4, 0.1);
    contact('car', 'prop', 0.08, 0.05);   // slippery chassis: the car shoves props instead of snagging
    contact('car', 'ground', 0.0, 0.0);   // wheels are raycasts, so chassis-on-ground friction should be nil

    const synced = [];

    function addStaticBox(half, pos, quat) {
        const body = new CANNON.Body({ mass: 0, material: mats.ground });
        body.addShape(new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)));
        body.position.set(pos.x, pos.y, pos.z);
        if (quat) body.quaternion.set(quat.x, quat.y, quat.z, quat.w);
        world.addBody(body);
        return body;
    }

    function addDynamic(mesh, shape, mass, pos, quat) {
        const body = new CANNON.Body({ mass, material: mats.prop, sleepSpeedLimit: 0.15, sleepTimeLimit: 0.8 });
        body.addShape(shape);
        body.position.set(pos.x, pos.y, pos.z);
        if (quat) body.quaternion.set(quat.x, quat.y, quat.z, quat.w);
        body.linearDamping = 0.08;
        body.angularDamping = 0.12;
        world.addBody(body);
        mesh.position.copy(body.position);
        mesh.quaternion.copy(body.quaternion);
        synced.push({ mesh, body });
        return body;
    }

    const addDynamicBox = (mesh, half, mass, pos, quat) =>
        addDynamic(mesh, new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)), mass, pos, quat);
    const addDynamicSphere = (mesh, r, mass, pos) =>
        addDynamic(mesh, new CANNON.Sphere(r), mass, pos);

    function step(dt) {
        world.step(1 / 60, dt, 4);
        for (const { mesh, body } of synced) {
            if (body.sleepState === CANNON.Body.SLEEPING) continue;
            mesh.position.copy(body.position);
            mesh.quaternion.copy(body.quaternion);
        }
    }

    return { world, mats, addStaticBox, addDynamicBox, addDynamicSphere, step, synced };
}
