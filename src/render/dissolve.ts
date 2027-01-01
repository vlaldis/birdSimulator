/** Distances from the middle of the bird between which things in front of it appear, in metres. */
const CLEAR_AROUND_BIRD = [0.16, 0.34] as const;

/**
 * For the fragment shader of a material that gives way to the bird: what hides the bird from the camera dissolves.
 * Without a bird to clear the view to, set it to the place of the camera.
 */
export const DISSOLVE = /* glsl */ `
  /** From 0 in front of the bird to 1 behind or well beside it. The second value is the vViewPosition of Three.js. */
  float visibleAroundBird(vec3 bird, vec3 toCamera) {
    vec3 toBird = (viewMatrix * vec4(bird, 1.0)).xyz;
    float birdDistance = length(toBird);
    // How far from the middle of the bird this pixel would be at the distance of the bird.
    float beside = length(cross(normalize(toCamera), toBird));
    float behind = smoothstep(birdDistance, birdDistance + 0.15, length(toCamera));
    return max(smoothstep(${CLEAR_AROUND_BIRD[0]}, ${CLEAR_AROUND_BIRD[1]}, beside), behind);
  }

  /** Whether this pixel is left out: a fine pattern of dots instead of transparency, which would need sorting. */
  bool isDissolved(float visible) {
    return visible <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  }
`;
