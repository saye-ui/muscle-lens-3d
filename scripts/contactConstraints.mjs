import { readFileSync } from 'node:fs';
import { Euler, Quaternion, Vector3 } from 'three';

const { rest, leftPalm, soleHeight, heelZ, toeZ } = JSON.parse(
  readFileSync(new URL('../src/data/rigGeometry.json', import.meta.url), 'utf8'),
);

// All contacts use the same Y-up rest offsets as the live FK solver (metres).
const q = (joint) => new Quaternion().setFromEuler(new Euler(...joint.rot));
const angles = (rotation) => new Euler().setFromQuaternion(rotation).toArray().slice(0, 3);
const GRIP_WIDTH = {
  barbell_bench_press: 0.77,
  overhead_press: 0.72,
  lat_pulldown: 0.96,
  bent_over_row: 0.65,
  parallel_bar_dip: 0.66,
};

function constrainGrip(p, width, id) {
  // Mirror-symmetric poses. Rotate the complete arm by the shortest arc to the
  // constant-width grip plane, preserving the elbow hinge and segment lengths.
  const arm = q(p.LeftArm);
  const reach = new Vector3(...leftPalm)
    .applyQuaternion(q(p.LeftForeArm))
    .add(new Vector3(...rest.LeftForeArm))
    .applyQuaternion(arm);
  const x = width / 2 - rest.LeftArm[0];
  if (Math.abs(x) >= reach.length()) throw Error('Grip outside arm reach');
  const target = new Vector3(0, reach.y, reach.z)
    .setLength(Math.sqrt(reach.lengthSq() - x * x))
    .setX(x);
  const vertical = id === 'overhead_press' || id === 'lat_pulldown';
  if (vertical) {
    // Author a smooth rack-to-lockout arc in the world sagittal plane. Deriving
    // its direction from the unconstrained wrist can put the bar behind the head.
    const press = id === 'overhead_press';
    const bent = p.gripBend;
    const angle = press ? 0.045 + bent * 1.23 : 0.34 + bent * 1.43;
    const radius = Math.sqrt(reach.lengthSq() - x * x);
    target
      .set(x, radius * Math.cos(angle), radius * Math.sin(angle))
      .applyQuaternion(q(p.Spine).invert());
  }
  arm.premultiply(new Quaternion().setFromUnitVectors(reach.normalize(), target.normalize()));
  if (vertical) {
    // Resolve the remaining twist about the shoulder-to-hand axis. Keep the
    // elbow lateral and below the bar throughout the movement.
    const elbow = new Vector3(...rest.LeftForeArm)
      .applyQuaternion(arm)
      .projectOnPlane(target)
      .normalize();
    const pole = new Vector3(1, -1.2, 0.2).projectOnPlane(target).normalize();
    const twist = Math.atan2(target.dot(elbow.clone().cross(pole)), elbow.dot(pole));
    arm.premultiply(new Quaternion().setFromAxisAngle(target, twist));
  }
  p.LeftArm.rot = angles(arm);
  p.RightArm.rot = angles(new Quaternion(arm.x, -arm.y, -arm.z, arm.w));
}

function hand(p) {
  return new Vector3(...leftPalm)
    .applyQuaternion(q(p.LeftForeArm))
    .add(new Vector3(...rest.LeftForeArm))
    .applyQuaternion(q(p.LeftArm))
    .add(new Vector3(...rest.LeftArm))
    .applyQuaternion(q(p.Spine))
    .add(new Vector3(...rest.Spine))
    .applyQuaternion(q(p.Hips))
    .add(new Vector3(...p.Hips.pos));
}

function sole(p, toeOnly) {
  const thigh = q(p.LeftUpLeg);
  const shin = q(p.Hips).multiply(thigh).multiply(q(p.LeftLeg));
  if (!toeOnly) {
    p.LeftFoot.rot = angles(shin.clone().invert());
    const [x, y, z] = p.LeftFoot.rot;
    p.RightFoot.rot = [x, -y, -z];
  }
  return new Vector3(0, -soleHeight, toeOnly ? toeZ : heelZ)
    .applyQuaternion(q(p.LeftFoot))
    .add(new Vector3(...rest.LeftFoot))
    .applyQuaternion(q(p.LeftLeg))
    .add(new Vector3(...rest.LeftLeg))
    .applyQuaternion(thigh)
    .add(new Vector3(...rest.LeftUpLeg))
    .applyQuaternion(q(p.Hips))
    .add(new Vector3(...p.Hips.pos));
}

export function bakeContacts(id, poses) {
  const width = GRIP_WIDTH[id];
  if (width) for (const pose of poses) constrainGrip(pose, width, id);
  if (id === 'parallel_bar_dip') {
    const fixed = hand(poses[0]);
    for (const p of poses) {
      const delta = fixed.clone().sub(hand(p));
      p.Hips.pos[1] += delta.y;
      p.Hips.pos[2] += delta.z;
    }
  }
  const toeOnly = id === 'standing_calf_raise';
  if (
    !toeOnly &&
    !['barbell_back_squat', 'romanian_deadlift', 'conventional_deadlift', 'bent_over_row'].includes(
      id,
    )
  )
    return;
  const fixed = sole(poses[0], toeOnly);
  for (const p of poses) {
    if (!toeOnly) {
      // Solve stance width separately from pelvis translation to pin both feet.
      let lo = -0.2,
        hi = 0.5;
      for (let i = 0; i < 20; i++) {
        p.LeftUpLeg.rot[2] = (lo + hi) / 2;
        if (sole(p, false).x < fixed.x) lo = p.LeftUpLeg.rot[2];
        else hi = p.LeftUpLeg.rot[2];
      }
      p.RightUpLeg.rot[2] = -p.LeftUpLeg.rot[2];
    }
    const contact = sole(p, toeOnly);
    p.Hips.pos[1] -= contact.y;
    p.Hips.pos[2] += fixed.z - contact.z;
  }
}
