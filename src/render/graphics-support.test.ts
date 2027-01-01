import { describe, expect, it, vi } from 'vitest';
import { findGraphicsSupport } from './graphics-support';

const CARD = 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)';

/** A browser that refuses WebGL 2, or only when it would be slow. */
function setUp(refuses: 'nothing' | 'slow' | 'all', name = CARD) {
  const loseContext = vi.fn();
  const context = {
    RENDERER: 1,
    getParameter: (what: number) => (what === 2 ? name : 'masked'),
    getExtension: (extension: string) =>
      extension === 'WEBGL_lose_context' ? { loseContext } : { UNMASKED_RENDERER_WEBGL: 2 },
  };
  const getContext = vi.fn((_: string, options: WebGLContextAttributes) =>
    refuses === 'all' || (refuses === 'slow' && options.failIfMajorPerformanceCaveat) ? null : context,
  );
  const support = findGraphicsSupport(() => ({ getContext }) as unknown as HTMLCanvasElement);
  return { support, loseContext, getContext };
}

describe('findGraphicsSupport', () => {
  it.each([
    ['nothing', 'hardware', 1],
    ['slow', 'software', 1],
    ['all', 'none', 0],
  ] as const)('when the browser refuses %s, reports %s', (refuses, expected, contexts) => {
    const { support, loseContext, getContext } = setUp(refuses);
    expect(support).toBe(expected);
    expect(getContext.mock.calls.every(([type]) => type === 'webgl2')).toBe(true);
    // Browsers allow only a few contexts at a time.
    expect(loseContext).toHaveBeenCalledTimes(contexts);
  });

  it.each([
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
  ])('recognises software that the browser does not report as slow: %s', (name) => {
    expect(setUp('nothing', name).support).toBe('software');
  });
});
