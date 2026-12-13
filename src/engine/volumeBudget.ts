import { Vector3, type BufferGeometry } from 'three';

/** Redistribute mass on a closed rest mesh. For a face (a,b,c) the first
 * variation of its swept volume is dot(cross(b-a,c-a), da+db+dc)/6.
 * Cancel the integral by moving the flanks in the opposite direction.
 * The slope of the original bulge also gives a size-dependent displacement
 * budget. This is a first-order correction, not an incompressibility solver. */
export function balanceBelly(g: BufferGeometry, weights: Float32Array): number {
  const index = g.index,
    pos = g.getAttribute('position'),
    normal = g.getAttribute('normal');
  if (!index || !normal) return 0;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3();
  let volume = 0,
    core = 0,
    flank = 0;
  for (let t = 0; t < index.count; t += 3) {
    const i = index.getX(t),
      j = index.getX(t + 1),
      k = index.getX(t + 2);
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j).sub(a);
    c.fromBufferAttribute(pos, k).sub(a);
    b.cross(c);
    volume += a.dot(b);
    for (const v of [i, j, k]) {
      const pressure = n.fromBufferAttribute(normal, v).normalize().dot(b);
      const f = weights[v]!;
      core += pressure * f * f;
      flank += pressure * f * (1 - f);
    }
  }
  if (Math.abs(flank) < 1e-9 || core / flank <= 0) return 0;
  const compensation = core / flank;
  // Scale both lobes together. Pointwise clipping would break the integral.
  const scale = Math.min(1, (4 * (1 + compensation)) / (compensation * compensation));
  for (let i = 0; i < weights.length; i++) {
    const f = weights[i]!;
    weights[i] = scale * (f * f - compensation * f * (1 - f));
  }
  return Math.min(0.0015, 0.075 * Math.abs(volume / core));
}
