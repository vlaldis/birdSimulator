/** What draws 3D graphics in this browser. */
export type GraphicsSupport = 'hardware' | 'software' | 'none';

/** Names of software that stands in for a graphics card. Browsers do not always admit that it is slow. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render/i;

/** Tries it out with contexts of its own, which it gives back. */
export function findGraphicsSupport(createCanvas: () => HTMLCanvasElement): GraphicsSupport {
  /** Name of what draws, or null when the browser refuses. */
  const tryOut = (failIfMajorPerformanceCaveat: boolean): string | null => {
    // The same graphics card as in `scene.ts`.
    const options = { failIfMajorPerformanceCaveat, powerPreference: 'high-performance' } as const;
    const gl = createCanvas().getContext('webgl2', options) as WebGL2RenderingContext | null;
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  };
  const name = tryOut(true);
  if (name !== null) return SOFTWARE.test(name) ? 'software' : 'hardware';
  return tryOut(false) === null ? 'none' : 'software';
}
