import { describe, expect, it } from 'vitest';
import { edgesAlong, grownOutline, outlinesOf, rectangle, withoutArea, type Outline } from './outline';

/** Positive for an outline that is counter-clockwise seen from above. */
const areaOf = (outline: Outline) =>
  outline.reduce((sum, [x, z], i) => {
    const [nextX, nextZ] = outline[(i + 1) % outline.length]!;
    return sum + (nextX * z - x * nextZ) / 2;
  }, 0);

const long = { x: 0, z: 0, width: 10, depth: 4 };
const wing = { x: 3, z: 4, width: 4, depth: 4 };

describe('outlines', () => {
  it('go around areas that touch in one line', () => {
    const [outline, ...others] = outlinesOf([long, wing]);
    expect(others).toEqual([]);
    expect(outline).toHaveLength(6);
    expect(areaOf(outline!)).toBe(56);
    expect(edgesAlong(outline!).filter(({ isInnerStart }) => isInnerStart)).toHaveLength(1);
  });

  it('are separate on both sides of a gap', () => {
    const outlines = outlinesOf([long], [{ x: 0, z: 0, width: 2, depth: 20 }]);
    expect(outlines.map(areaOf)).toEqual([16, 16]);
  });

  it('grow by the same distance on all sides, also at inner corners', () => {
    const [outline] = outlinesOf([long, wing]);
    // Five corners add a square each, and the inner one takes a square away.
    const around = edgesAlong(outline!).reduce((sum, { length }) => sum + length, 0);
    expect(areaOf(grownOutline(outline!, 1, 0))).toBeCloseTo(56 + around + 4);
    expect(grownOutline(outline!, 2, 3, 1)).toHaveLength(grownOutline(outline!, 1, 2, 2).length);
  });
});

describe('a shape without an area', () => {
  it('keeps exactly the rest', () => {
    const triangle: Outline = [[-10, -10], [-10, 10], [10, 10]];
    const hole = { x: -5, z: 5, width: 4, depth: 4 };
    const total = (parts: readonly Outline[]) => parts.reduce((sum, part) => sum + areaOf(part), 0);
    expect(total(withoutArea(triangle, hole))).toBeCloseTo(200 - 16);
    expect(total(withoutArea(triangle, { ...hole, x: 50 }))).toBeCloseTo(200);
    expect(total(withoutArea(rectangle(hole), { ...hole, width: 9, depth: 9 }))).toBeCloseTo(0);
  });
});
