/** Distances from the middle of the bird between which things in front of it appear, in metres. */
const CLEAR_AROUND_BIRD = [0.16, 0.34] as const;

/**
 * For the fragment shader of a material that gives way to the bird: what hides the bird from the camera dissolves.
 * Without a bird to clear the view to, set it to the place of the camera.
 */
export const DISSOLVE = /* glsl */ `
  /**
   * From 0 in front of a point in the world to 1 behind it or well beside it. What is closer than the inner distance to
   * the line of sight disappears. The last value is the vViewPosition of Three.js.
   */
  float visibleAround(vec3 point, float inner, float outer, vec3 toCamera) {
    vec3 toPoint = (viewMatrix * vec4(point, 1.0)).xyz;
    float pointDistance = length(toPoint);
    // How far from the point this pixel would be at the distance of the point.
    float beside = length(cross(normalize(toCamera), toPoint));
    float behind = smoothstep(pointDistance, pointDistance + 0.15, length(toCamera));
    return max(smoothstep(inner, outer, beside), behind);
  }

  float visibleAroundBird(vec3 bird, vec3 toCamera) {
    return visibleAround(bird, ${CLEAR_AROUND_BIRD[0]}, ${CLEAR_AROUND_BIRD[1]}, toCamera);
  }

  /** From 0 to 1 and different from pixel to pixel: a fine pattern instead of transparency, which would need sorting. */
  float dissolvePattern() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  }

  /** Whether this pixel is left out. */
  bool isDissolved(float visible) {
    return visible <= dissolvePattern();
  }
`;
