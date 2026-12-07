import RAPIER from "@dimforge/rapier3d-compat";
import {
  cavityAnchor,
  MAJOR_R,
  MINOR_R,
  pointToTorus,
  torusPoint,
  tubeDistance,
  unposePoint,
  type Drive,
  type TorusPose,
  type Vec3,
} from "./motion.ts";
import { shapeRadius, type ProbeSpec, type ShapeId } from "./types.ts";

type Actor = {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  shape: ShapeId;
  scale: number;
  live: boolean;
  held: boolean;
};

/**
 * Rigid bodies inside the glass, stepped by Rapier (dimforge/rapier).
 * The shell is a fixed triangle mesh. Gravity follows the tilt of the ring,
 * so a shape that is switched on falls to the bottom of the cavity and stays
 * inside the surface. A hard clamp catches anything that tunnels.
 */
export class CavityWorld {
  private world: RAPIER.World;
  private actors: Actor[] = [];
  private grab: Vec3 | null = null;
  private grabIndex = -1;
  private pose: TorusPose = { yaw: 0, pitch: 0, vy: 0, vp: 0 };

  private constructor(world: RAPIER.World) {
    this.world = world;
  }

  static async create(): Promise<CavityWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.2, z: 0 });
    const shell = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const mesh = inwardTorus();
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(mesh.vertices, mesh.indices, RAPIER.TriMeshFlags.ORIENTED)
        .setFriction(0.55)
        .setRestitution(0.12),
      shell,
    );
    return new CavityWorld(world);
  }

  /** World-down, expressed in the torus frame, so tilting the ring rolls the shapes. */
  setPose(pose: TorusPose): void {
    this.pose = pose;
    const g = unposePoint(pose, { x: 0, y: -9.2, z: 0 });
    this.world.gravity = g;
  }

  hold(index: number, local: Vec3): void {
    this.grabIndex = index;
    this.grab = local;
  }

  release(): void {
    this.grabIndex = -1;
    this.grab = null;
  }

  forget(index: number): void {
    const actor = this.actors[index];
    if (!actor) return;
    this.world.removeCollider(actor.collider, true);
    this.world.removeRigidBody(actor.body);
    this.actors.splice(index, 1);
    if (this.grabIndex === index) this.release();
    else if (this.grabIndex > index) this.grabIndex -= 1;
  }

  /** Match the live roster. New shapes appear at `poses`. Existing ones keep their motion. */
  sync(specs: ProbeSpec[], poses: Vec3[]): void {
    while (this.actors.length > specs.length) this.forget(this.actors.length - 1);
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      if (!spec) continue;
      const actor = this.actors[i];
      const pose = poses[i] ?? cavityAnchor(Math.PI / 2, Math.PI / 2, 0.2);
      if (!actor || actor.shape !== spec.shape || Math.abs(actor.scale - spec.scale) > 0.02) {
        const keep = actor ? vec(actor.body.translation()) : pose;
        if (actor) {
          this.world.removeCollider(actor.collider, true);
          this.world.removeRigidBody(actor.body);
        }
        const next = this.makeActor(spec, keep);
        if (actor) this.actors[i] = next;
        else this.actors.push(next);
      }
    }
  }

  nudge(drive: Drive): void {
    const scale = 0.55;
    const local = unposePoint(this.pose, { x: drive.screenX, y: drive.screenY, z: 0 });
    for (const actor of this.actors) {
      if (!actor.live || actor.held) continue;
      actor.body.applyImpulse(
        { x: local.x * scale, y: local.y * scale, z: local.z * scale },
        true,
      );
    }
  }

  step(dt: number, specs: ProbeSpec[], held: number | null): void {
    const step = Math.min(0.05, Math.max(dt, 0));
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      const spec = specs[i];
      if (!actor || !spec) continue;
      const grabbing = held === i && this.grab !== null && this.grabIndex === i;
      const live = spec.on && !grabbing;
      if (grabbing && this.grab) {
        this.mode(actor, false, true);
        actor.body.setNextKinematicTranslation(this.grab);
      } else if (!live) {
        this.mode(actor, false, false);
        actor.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        actor.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      } else {
        this.mode(actor, true, false);
        actor.body.wakeUp();
      }
    }
    this.world.timestep = step > 0 ? step : 1 / 60;
    this.world.step();
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      const spec = specs[i];
      if (!actor || !spec || !spec.on) continue;
      const radius = shapeRadius(spec.shape, spec.scale);
      const at = vec(actor.body.translation());
      // Only catch a body that has tunneled through the glass. Resting on the
      // inside wall is left to the contact solver.
      if (tubeDistance(at) <= MINOR_R - 0.02) continue;
      const back = pullInside(at, Math.max(0.08, MINOR_R - radius - 0.08));
      actor.body.setTranslation(back, true);
      const vel = actor.body.linvel();
      actor.body.setLinvel({ x: vel.x * 0.25, y: Math.min(0, vel.y), z: vel.z * 0.25 }, true);
    }
  }

  locals(): Vec3[] {
    return this.actors.map((actor) => vec(actor.body.translation()));
  }

  dispose(): void {
    this.world.free();
    this.actors = [];
  }

  private mode(actor: Actor, live: boolean, held: boolean): void {
    if (actor.live === live && actor.held === held) return;
    actor.live = live;
    actor.held = held;
    const type = live ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.KinematicPositionBased;
    actor.body.setBodyType(type, true);
  }

  private makeActor(spec: ProbeSpec, at: Vec3): Actor {
    const live = false;
    const desc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(at.x, at.y, at.z)
      .setCcdEnabled(true)
      .setLinearDamping(0.35)
      .setAngularDamping(0.4)
      .setCanSleep(false);
    const body = this.world.createRigidBody(desc);
    const collider = this.world.createCollider(colliderFor(spec), body);
    collider.setFriction(0.45);
    collider.setRestitution(0.28);
    collider.setDensity(1.1);
    return { body, collider, shape: spec.shape, scale: spec.scale, live, held: false };
  }
}

function vec(v: { x: number; y: number; z: number }): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

function pullInside(p: Vec3, limit: number): Vec3 {
  const radial = Math.hypot(p.x, p.z);
  const cx = (radial > 1e-4 ? p.x / radial : 1) * MAJOR_R;
  const cz = (radial > 1e-4 ? p.z / radial : 0) * MAJOR_R;
  const dx = p.x - cx;
  const dy = p.y;
  const dz = p.z - cz;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { x: cx + (dx / len) * limit, y: (dy / len) * limit, z: cz + (dz / len) * limit };
}

function colliderFor(spec: ProbeSpec): RAPIER.ColliderDesc {
  const radius = shapeRadius(spec.shape, spec.scale);
  if (spec.shape === "sphere") return RAPIER.ColliderDesc.ball(radius);
  if (spec.shape === "box") {
    const h = 0.13 * spec.scale;
    return RAPIER.ColliderDesc.cuboid(h, h, h);
  }
  const t = 0.2 * spec.scale;
  const raw = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ];
  const points = new Float32Array(12);
  raw.forEach((p, i) => {
    const len = Math.hypot(p[0]!, p[1]!, p[2]!);
    points[i * 3] = (p[0]! / len) * t;
    points[i * 3 + 1] = (p[1]! / len) * t;
    points[i * 3 + 2] = (p[2]! / len) * t;
  });
  return RAPIER.ColliderDesc.convexHull(points) ?? RAPIER.ColliderDesc.ball(radius);
}

/** Triangle mesh whose normals point into the tube, so bodies inside the cavity collide. */
function inwardTorus(): { vertices: Float32Array; indices: Uint32Array } {
  const nu = 36;
  const nv = 18;
  const vertices = new Float32Array(nu * nv * 3);
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      const u = (iu / nu) * Math.PI * 2;
      const v = (iv / nv) * Math.PI * 2;
      const p = torusPoint(u, v);
      const o = (iv * nu + iu) * 3;
      vertices[o] = p.x;
      vertices[o + 1] = p.y;
      vertices[o + 2] = p.z;
    }
  }
  const indices = new Uint32Array(nu * nv * 6);
  let k = 0;
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      const a = iv * nu + iu;
      const b = iv * nu + ((iu + 1) % nu);
      const c = ((iv + 1) % nv) * nu + iu;
      const d = ((iv + 1) % nv) * nu + ((iu + 1) % nu);
      // Flipped winding: normals face the cavity.
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = d;
    }
  }
  return { vertices, indices };
}

/** Where a resting shape is heard: the glass it is leaning on. */
export function heardAt(local: Vec3): { u: number; v: number } {
  return pointToTorus(local);
}
