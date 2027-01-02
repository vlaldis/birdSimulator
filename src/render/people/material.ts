import * as THREE from 'three';
import { SEAT_HEIGHT } from '../../sim/furniture';
import { JUMP_DURATION, OUTRAGE_DURATION, SEAT_BEHIND, STARTLE_DURATION, STRIDE_LENGTH } from '../../sim/people';
import { DISSOLVE } from '../dissolve';
import { MODEL_HEIGHT, PAINT, READING, SHOUT, SPLAT } from './geometry';
import { OPTION } from './looks';
import { HIP_HEIGHT, HIP_ON_SEAT } from './seated';

/**
 * How far towards the sun people look for shadows, in metres: past themselves, because the shadow map is too coarse
 * for the shadow of an arm on its own body.
 */
const SHADOW_REACH = 2.2;

const float = (value: number) => value.toFixed(5);

/** Moves the joints of a person. Lengths are metres of the model, which faces -Z and has its right at +X. */
const POSE = /* glsl */ `
  attribute vec4 part; // joint, option, paint, brightness
  attribute vec3 pivot;
  attribute vec4 placement; // x, z, yaw, height in metres
  attribute vec4 motion; // stride in radians, which never changes for those who sit, speed, seconds since the outrage began or -1, dirt from 0 to 1
  attribute vec4 form; // build, shape, options, solidity
  attribute vec2 moment; // seconds since a peck or -1, share of sitting
  uniform float clock; // seconds

  const float HIP = ${float(HIP_HEIGHT)};
  const float ANKLE = 0.08;
  /** Slightly too large, as in a comic. */
  const float HEAD_SIZE = 1.16;
  const float HALF_PACE = ${float((STRIDE_LENGTH * MODEL_HEIGHT) / 4)};
  const float JUMP_END = ${float(JUMP_DURATION)};
  const float OUTRAGE_END = ${float(OUTRAGE_DURATION)};
  const float STARTLE_END = ${float(STARTLE_DURATION)};
  const float TURN = 2.0 * PI;

  // What people do on a bench.
  const int WATCHES = 0;
  const int SWINGS_FEET = 1;
  const int HOLDS_PHONE = 2;
  const int HOLDS_PAPER = 3;

  /** A number from 0 to 1 of somebody who sits. */
  float habit() {
    return fract(motion.x * 1.7);
  }
  int pastime() {
    float h = habit();
    return h < 0.35 ? WATCHES : h < 0.55 ? SWINGS_FEET : h < 0.78 ? HOLDS_PHONE : HOLDS_PAPER;
  }

  bool hasOption(int option) {
    return ((int(form.z + 0.5) >> option) & 1) == 1;
  }

  /** Positive leans back. */
  vec3 turnX(vec3 v, float angle) {
    float s = sin(angle), c = cos(angle);
    return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
  }
  /** Positive turns to the right, like the yaw of the simulation. */
  vec3 turnY(vec3 v, float angle) {
    float s = sin(angle), c = cos(angle);
    return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
  }

  /**
   * Places a point of a hanging limb that reaches from one joint to a target. The middle joint bends towards
   * bendSide * front.
   */
  vec3 bendLimb(vec3 v, inout vec3 n, bool lower, vec3 from, vec3 target, float halfLength, vec3 front, float bendSide) {
    vec3 way = target - from;
    float reach = clamp(length(way), 0.08, 2.0 * halfLength - 0.002);
    way = normalize(way);
    vec3 aside = normalize(front - way * dot(front, way)) * bendSide;
    vec3 middle = from + way * (reach * 0.5) + aside * sqrt(halfLength * halfLength - reach * reach * 0.25);
    vec3 end = from + way * reach;
    vec3 up = normalize(lower ? middle - end : from - middle);
    front = normalize(front - up * dot(front, up));
    mat3 turn = mat3(cross(front, up), up, -front);
    n = turn * n;
    return (lower ? middle : from) + turn * v;
  }

  /**
   * Lift of the ankle and its distance behind the hip. The foot on the ground moves back evenly, like the street, and
   * rolls over the heel and then over the ball.
   */
  vec2 ankleAt(float phase, float walk, out float pitch) {
    vec2 ankle;
    if (phase < 0.5) {
      float s = phase * 2.0;
      pitch = 0.32 * (1.0 - smoothstep(0.0, 0.2, s)) - 0.6 * smoothstep(0.55, 1.0, s);
      ankle = vec2(0.0, HALF_PACE * (2.0 * s - 1.0));
    } else {
      float s = phase * 2.0 - 1.0;
      pitch = mix(-0.6, 0.32, smoothstep(0.1, 0.9, s));
      ankle = vec2(0.07 * sin(PI * s), HALF_PACE * (1.0 - 2.0 * smoothstep(0.0, 1.0, s)));
    }
    pitch *= walk;
    vec3 support = vec3(0.0, -ANKLE, pitch < 0.0 ? -0.12 : 0.075);
    return ankle * walk + (support - turnX(support, pitch)).yz;
  }

  /** The vertex in the world; turns the normal too. */
  vec3 posePerson(vec3 v, inout vec3 n) {
    int joint = int(part.x + 0.5);
    int option = int(part.y + 0.5);
    float phase = motion.x / TURN;
    float walk = clamp(motion.y / 0.4, 0.0, 1.0);
    float hurry = smoothstep(1.6, 2.5, motion.y);

    float sincePeck = moment.x;
    float sits = moment.y;
    int doing = pastime();
    bool reads = doing == HOLDS_PHONE || doing == HOLDS_PAPER;

    // First hands on head and two hops, then a shaking fist.
    float age = motion.z;
    float upset = step(0.0, age);
    float despair = upset * smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(JUMP_END - 0.05, JUMP_END + 0.2, age));
    float fist = upset * smoothstep(JUMP_END, JUMP_END + 0.25, age) * (1.0 - smoothstep(OUTRAGE_END - 0.3, OUTRAGE_END, age));
    float airborne = upset * abs(sin(clamp(age / JUMP_END, 0.0, 1.0) * TURN));
    // One big leap with arms and legs flung out, then ducking with hands on head and looking around. Outrage takes over
    // only when its own hands are on the head.
    float startled = step(0.0, sincePeck) * smoothstep(0.0, 0.08, sincePeck)
      * (1.0 - smoothstep(STARTLE_END - 0.35, STARTLE_END, sincePeck)) * (1.0 - upset * smoothstep(0.1, 0.35, age));
    float fling = 1.0 - smoothstep(0.38, 0.62, sincePeck);
    float leap = startled * sin(PI * clamp(sincePeck / 0.55, 0.0, 1.0));
    float ducked = startled * (1.0 - fling);
    float glance = ducked * clamp(2.4 * sin((sincePeck - 0.55) * 5.2), -1.0, 1.0);
    float hop = max(0.17 * airborne, 0.3 * leap);
    airborne = max(airborne, leap);
    float crouch = max(0.07 * despair * (1.0 - airborne), 0.1 * ducked);

    float shown = 1.0;
    if (option == ${SPLAT}) shown = motion.w;
    else if (option == ${SHOUT}) shown = max(max(despair, fist * (0.7 + 0.3 * sin(age * 23.0))), startled * (0.35 + 0.3 * fling));
    else if (option == ${READING}) shown = reads ? sits : 0.0;
    else if (option > 0) shown = hasOption(option) ? 1.0 : 0.0;
    if (option == ${SPLAT} && joint == 1) {
      float hat = hasOption(${OPTION.crown}) || hasOption(${OPTION.headscarf}) ? 1.0 : 0.0;
      float curls = hasOption(${OPTION.curls}) ? 1.0 : 0.0;
      v.y += 0.03 * hat + 0.05 * curls;
      v.xz *= 1.0 + 0.1 * hat + 0.28 * curls;
      // Drips stop at the brim.
      if (hasOption(${OPTION.brim})) v.y = max(v.y, 0.29);
    }
    v = mix(pivot, v, shown);

    float build = form.x;
    float girth = mix(1.0, build, 0.7);
    float shoulders = mix(1.0, build, 0.75) * (1.0 + 0.1 * form.y);
    float hips = build * (1.0 - 0.1 * form.y);
    // The bench is equally high for everybody. Those who shrink in the distance count as small people.
    float metre = ${float(MODEL_HEIGHT)} / max(placement.w, 1.5);
    vec3 hip = vec3(0.0, HIP - 0.02 * walk - 0.022 * walk * cos(2.0 * TURN * phase) + hop - crouch, 0.0);
    hip = mix(hip, vec3(0.0, ${float(SEAT_HEIGHT)} * metre + ${float(HIP_ON_SEAT)}, ${float(SEAT_BEHIND)} * metre), sits);

    vec3 result;
    if (joint >= 6) {
      bool right = joint >= 9;
      int segment = joint - (right ? 9 : 6);
      float side = right ? 1.0 : -1.0;
      float pitch;
      vec2 pace = ankleAt(fract(phase + (right ? 0.5 : 0.0)), walk, pitch);
      // One foot a little ahead of the other, or both swinging above the ground.
      float ahead = -0.05 - 0.07 * (habit() * 20.0 - floor(habit() * 20.0)) * side;
      if (doing == SWINGS_FEET) {
        float swing = sin(clock * 4.0 + habit() * 60.0 + side * 1.3);
        pace.x += 0.06 * sits;
        ahead = -0.06 + 0.08 * swing;
        pitch += 0.25 * swing * sits;
      }
      pace.y = mix(pace.y, ahead, sits);
      // Toes point down in the air.
      pitch -= 0.7 * airborne;
      float apart = max(max(despair, fist), startled);
      vec3 from = hip + vec3(side * 0.085 * hips, 0.0, 0.0);
      vec3 ankle = vec3(from.x + side * (0.05 * apart + 0.17 * leap), ANKLE + pace.x + hop * 1.15, pace.y);
      if (segment < 2) {
        v.xz *= girth;
        result = bendLimb(v, n, segment == 1, from, ankle, 0.41, normalize(vec3(side * (0.12 + 0.4 * max(despair, ducked)), 0.0, -1.0)), 1.0);
      } else {
        // A stretched leg lifts the foot off the ground.
        vec3 way = ankle - from;
        ankle = from + way * min(1.0, 0.818 / length(way));
        n = turnY(turnX(n, pitch), side * 0.12);
        result = ankle + turnY(turnX(v, pitch), side * 0.12);
      }
    } else {
      float lean = -walk * (0.03 + 0.14 * hurry) + 0.1 * fist - 0.05 * despair - 0.08 * ducked;
      // Leans forward on the way up and down.
      lean += sits * (reads ? -0.02 : 0.06) - 1.4 * sits * (1.0 - sits);
      float twist = -0.09 * walk * cos(TURN * phase) + 0.25 * glance;
      // Looks from one side to the other and rests there; those who read only look up from time to time.
      float gaze = 0.7 * clamp(1.8 * sin(clock * 0.6 + habit() * 50.0), -1.0, 1.0);
      float absorbed = reads ? 1.0 - smoothstep(0.55, 0.8, sin(clock * 0.45 + habit() * 90.0)) : 0.0;
      if (option == ${READING}) {
        if (doing == HOLDS_PHONE) v = pivot + (v - pivot) * vec3(0.19, 0.5, 0.5);
      } else if (joint == 0) {
        float chest = smoothstep(0.85, 1.3, v.y);
        float belly = max(build - 1.0, 0.0) * 1.3 * (1.0 - smoothstep(0.1, 0.4, abs(v.y - 1.08)));
        v.x *= mix(hips, shoulders, chest);
        v.z *= mix(hips, girth, chest) * (1.0 + (v.z < 0.0 ? belly : 0.0));
        if (option == ${OPTION.skirt}) {
          float hem = max(0.0, 0.9 - v.y) * walk;
          v.z += hem * 0.14 * sin(2.0 * TURN * phase);
          v.x += hem * 0.1 * cos(TURN * phase);
          // Lies on the thighs.
          float hangs = sits * smoothstep(0.9, 0.8, v.y);
          vec3 laid = vec3(v.x, HIP, 0.0) + turnX(vec3(0.0, v.y - HIP, v.z * 0.45), 1.36);
          v = mix(v, laid, hangs);
          n = normalize(mix(n, turnX(n, 1.36), hangs));
        }
        // Stands on the bench.
        if (option == ${OPTION.handbag}) v.y += 0.08 * sits;
      } else if (joint == 1) {
        float pitch = 0.42 * max(despair, fist) - 0.1 * hurry + startled * 0.2 * fling - sits * absorbed * (doing == HOLDS_PHONE ? 0.42 : 0.28);
        float shake = 0.35 * despair * sin(age * 19.0) + 0.95 * glance - twist + sits * gaze * (1.0 - absorbed);
        v = turnY(turnX(v * HEAD_SIZE, pitch), shake) + vec3(0.0, 1.42, 0.0);
        n = turnY(turnX(n, pitch), shake);
      } else {
        bool right = joint >= 4;
        float side = right ? 1.0 : -1.0;
        vec3 from = vec3(side * 0.185 * shoulders, 1.37, 0.0);
        // Arms swing against the legs: the right one is in front together with the left leg.
        float swing = side * cos(TURN * phase) * walk * (0.5 + 0.25 * hurry);
        float armLength = 0.5 - 0.06 * walk - 0.13 * hurry;
        vec3 hand = from + vec3(side * (0.045 + 0.05 * (girth - 1.0)), -cos(swing) * armLength, -sin(swing) * armLength - 0.03 - 0.1 * hurry);
        // Away from the elbow.
        vec3 front = vec3(-side * 0.25, 0.0, -1.0);
        // On the knees, beside the hips or around what they read.
        vec3 resting = doing == WATCHES ? vec3(side * 0.13, 1.0, -0.27) : doing == SWINGS_FEET ? vec3(side * 0.26 * hips, 0.85, -0.03)
          : vec3(side * (doing == HOLDS_PHONE ? 0.065 : 0.21), 1.1, -0.3);
        hand = mix(hand, resting, sits);
        front = mix(front, vec3(-side * 0.5, 0.2, -1.0), sits);
        vec3 onHead = vec3(side * 0.145, 1.75, -0.02);
        vec3 elbowIn = vec3(-side, -0.35, 0.25);
        hand = mix(hand, mix(onHead, vec3(side * 0.56, 1.68, -0.08), fling), startled);
        front = mix(front, elbowIn, startled);
        hand = mix(hand, onHead, despair);
        front = mix(front, elbowIn, despair);
        hand = mix(hand, right ? vec3(0.27, 1.75 + 0.045 * cos(age * 26.0), -0.16 + 0.11 * sin(age * 26.0)) : vec3(-0.19 * hips, 0.99, -0.03), fist);
        front = mix(front, right ? vec3(-1.0, 0.4, 0.2) : vec3(1.0, 0.0, -0.5), fist);
        v.xz *= girth;
        v = bendLimb(v, n, joint == 3 || joint == 5, from, hand, 0.27, normalize(front), -1.0);
      }
      result = hip + turnY(turnX(v - vec3(0.0, HIP, 0.0), lean), twist);
      n = turnY(turnX(n, lean), twist);
    }
    n = turnY(n, placement.z);
    return turnY(result, placement.z) * (placement.w / ${float(MODEL_HEIGHT)}) + vec3(placement.x, 0.0, placement.y);
  }
`;

const COLOR = /* glsl */ `
  attribute vec3 paintsA; // skin, hair, top: each 0xRRGGBB
  attribute vec3 paintsB; // bottom, shoes, accent

  vec3 unpackPaint(float value) {
    vec3 channels = vec3(floor(value / 65536.0), mod(floor(value / 256.0), 256.0), mod(value, 256.0)) / 255.0;
    return pow(channels, vec3(2.2));
  }

  vec3 paintPerson() {
    int paint = int(part.z + 0.5);
    if (paint == ${PAINT.paper}) paint = pastime() == HOLDS_PHONE ? ${PAINT.dark} : ${PAINT.white};
    else if (paint == ${PAINT.forearm}) paint = hasOption(${OPTION.shortSleeves}) ? ${PAINT.skin} : ${PAINT.top};
    else if (paint == ${PAINT.shin}) paint = hasOption(${OPTION.bareLegs}) ? ${PAINT.skin} : ${PAINT.bottom};
    else if (paint == ${PAINT.chest}) paint = hasOption(${OPTION.openJacket}) ? ${PAINT.white} : ${PAINT.top};
    else if (paint == ${PAINT.headTop}) {
      if (hasOption(${OPTION.crown}) || hasOption(${OPTION.headscarf})) paint = ${PAINT.accent};
      else paint = hasOption(${OPTION.hair}) || hasOption(${OPTION.curls}) ? ${PAINT.hair} : ${PAINT.skin};
    }
    if (paint == ${PAINT.skin}) return unpackPaint(paintsA.x);
    if (paint == ${PAINT.hair}) return unpackPaint(paintsA.y);
    if (paint == ${PAINT.top}) return unpackPaint(paintsA.z);
    if (paint == ${PAINT.bottom}) return unpackPaint(paintsB.x);
    if (paint == ${PAINT.shoes}) return unpackPaint(paintsB.y);
    if (paint == ${PAINT.accent}) return unpackPaint(paintsB.z);
    if (paint == ${PAINT.white}) return vec3(0.93, 0.89, 0.8);
    if (paint == ${PAINT.dark}) return vec3(0.03, 0.018, 0.02);
    if (paint == ${PAINT.poopCentre}) return vec3(0.42, 0.43, 0.2);
    return vec3(1.0, 0.99, 0.93);
  }
`;

function patch(
  material: THREE.Material,
  name: string,
  chunks: Record<string, string>,
  change?: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
): void {
  material.onBeforeCompile = (shader) => {
    for (const [chunk, code] of Object.entries(chunks)) {
      const include = `#include <${chunk}>`;
      if (!shader.vertexShader.includes(include)) throw new Error(`The shader has no ${chunk}`);
      shader.vertexShader = shader.vertexShader.replace(include, code);
    }
    change?.(shader);
  };
  material.customProgramCacheKey = () => name;
}

export interface PersonMaterials {
  readonly material: THREE.Material;
  /** For the shadow, which has to move with the body. */
  readonly depthMaterial: THREE.Material;
}

/** `bird` is what people in front of the camera make way for, and may change, like the `clock`. Their shadows stay. */
export function createPersonMaterials(bird: THREE.Vector3, clock: THREE.IUniform<number>): PersonMaterials {
  // Hair, hats and skirts are open from below, where a walking bird looks.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  patch(material, 'person', {
    common: `#include <common>\nvarying float solidity;\n${POSE}${COLOR}`,
    color_vertex: 'vColor = vec4(paintPerson() * part.w, 1.0);\nsolidity = form.w;',
    beginnormal_vertex: 'vec3 objectNormal = normal;\nvec3 posed = posePerson(position, objectNormal);',
    begin_vertex: 'vec3 transformed = posed;',
    // The third row of the matrix says how much the depth changes along a metre of sunlight.
    shadowmap_vertex: `#include <shadowmap_vertex>
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        mat4 toShadow = directionalShadowMatrix[0];
        vDirectionalShadowCoord[0] = toShadow * worldPosition;
        vDirectionalShadowCoord[0].z -= ${float(SHADOW_REACH)} * length(vec3(toShadow[0][2], toShadow[1][2], toShadow[2][2]));
      #endif`,
  }, (shader) => {
    shader.uniforms['clock'] = clock;
    shader.uniforms['bird'] = { value: bird };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 bird;\nvarying float solidity;\n${DISSOLVE}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        // The second part is for an arm or a leg of somebody beside the line of sight.
        if (isDissolved(min(solidity, visibleAroundBird(bird, vViewPosition)))) discard;`,
      );
  });
  const depthMaterial = new THREE.MeshDepthMaterial();
  patch(depthMaterial, 'person shadow', {
    common: `#include <common>\n${POSE}`,
    begin_vertex: 'vec3 unused = vec3(0.0, 1.0, 0.0);\nvec3 transformed = posePerson(position, unused);',
  }, (shader) => {
    shader.uniforms['clock'] = clock;
  });
  return { material, depthMaterial };
}
