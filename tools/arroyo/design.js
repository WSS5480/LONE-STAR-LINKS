// butte placement: centre = midpoint of the chord P->G pushed to the inside by (r - k): it covers k metres of the chord
exports.butte = (P, G, side, r, k, h, frac) => { frac = frac || 0.5; const dx = G[0] - P[0], dy = G[1] - P[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  const lx = -uy, ly = ux; // left of the chord direction... in x-right/y-forward coords, left of (ux,uy) is (-uy, ux)
  const s = side === 'L' ? 1 : -1, M = [P[0] + dx * frac, P[1] + dy * frac];
  return [+(M[0] + s * lx * (r - k)).toFixed(1), +(M[1] + s * ly * (r - k)).toFixed(1), r, r, 0, h]; };
