// Lone Star Links — HOW TO PLAY: paged cards, one idea per page, each with a simple drawn diagram. Our own words and art.
const GOLD = '#ffcf3f', SKY = '#7fd4ff', DIM = 'rgba(255,255,255,0.22)';
// the trackball with its six zones; lit = { b: -1|0|1, f: -1|0|1 }; arrows drawn from the centre
function ball(cx, cy, r, lit, arrows) {
  lit = lit || {}; let s = '';
  const arc = (c, rr, col) => { const a0 = (c - 27) * Math.PI / 180, a1 = (c + 27) * Math.PI / 180, p = a => [cx + Math.sin(a) * rr, cy - Math.cos(a) * rr], P0 = p(a0), P1 = p(a1); return `<path d="M${P0[0].toFixed(1)} ${P0[1].toFixed(1)} A${rr} ${rr} 0 0 1 ${P1[0].toFixed(1)} ${P1[1].toFixed(1)}" stroke="${col}" stroke-width="${r * 0.16}" fill="none" stroke-linecap="round"/>`; };
  [[-1, -62], [0, 0], [1, 62]].forEach(([z, c]) => { s += arc(c, r * 1.22, lit.f === z ? GOLD : DIM); s += arc(180 - c, r * 1.22, lit.b === z ? SKY : DIM); });
  s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#bg)" stroke="rgba(0,0,0,0.5)" stroke-width="3"/>`;
  (arrows || []).forEach(a => { const ang = a.deg * Math.PI / 180, x2 = cx + Math.sin(ang) * a.len, y2 = cy - Math.cos(ang) * a.len; s += `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${a.col}" stroke-width="7" stroke-linecap="round" marker-end="url(#m${a.col === GOLD ? 'g' : 's'})"/>`; });
  return s;
}
const DEFS = `<defs><radialGradient id="bg" cx="0.38" cy="0.32"><stop offset="0" stop-color="#fff"/><stop offset="0.55" stop-color="#d4d7cc"/><stop offset="1" stop-color="#6b7062"/></radialGradient>
  <marker id="mg" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto"><path d="M0 0 L4 2 L0 4z" fill="${GOLD}"/></marker><marker id="ms" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto"><path d="M0 0 L4 2 L0 4z" fill="${SKY}"/></marker></defs>`;
const svg = (body, h) => `<svg viewBox="0 0 300 ${h || 200}" width="100%" style="max-height:34vh" font-family="system-ui,sans-serif" font-weight="900">${DEFS}${body}</svg>`;
const btn = (x, y, t, w) => `<rect x="${x}" y="${y}" width="${w || 44}" height="44" rx="22" fill="rgba(8,16,10,0.85)" stroke="rgba(255,220,120,0.5)"/><text x="${x + (w || 44) / 2}" y="${y + 29}" text-anchor="middle" fill="${GOLD}" font-size="20">${t}</text>`;
function shapePic(b, f, x, y, w, h, name) { // tiny flight drawn from the bottom of a cell: start line from (f-b), curve from (f+b)
  const s = f - b, c = f + b, x0 = x + w / 2, y0 = y + h - 18, top = y + 8, xe = x0 + s * w * 0.12 + c * w * 0.18, xm = x0 + s * w * 0.14 - c * w * 0.1;
  return `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="8" fill="rgba(255,255,255,0.06)"/><path d="M${x0} ${y0} Q${xm} ${(y0 + top) / 2} ${xe} ${top}" stroke="${GOLD}" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="${x0}" cy="${y0}" r="4" fill="#fff"/><text x="${x0}" y="${y + h - 3}" text-anchor="middle" fill="#fff" font-size="10.5">${name}</text>`;
}
function nine() {
  const Z = window.Golf.zoneShot, W = 300, cw = 84, ch = 70, ox = 42, oy = 22; let s = `<text x="${ox + cw * 1.5}" y="14" text-anchor="middle" fill="${GOLD}" font-size="11">ROLL FORWARD ← · ↑ · →</text>`;
  [-1, 0, 1].forEach((b, row) => { s += `<text x="20" y="${oy + row * ch + ch / 2 + 4}" text-anchor="middle" fill="${SKY}" font-size="11">${b < 0 ? 'BACK ↙' : b > 0 ? 'BACK ↘' : 'BACK ↓'}</text>`.replace('x="20"', 'x="22" transform="rotate(-90 22 ' + (oy + row * ch + ch / 2) + ')"');
    [-1, 0, 1].forEach((f, col) => { s += shapePic(b, f, ox + col * cw, oy + row * ch, cw, ch, Z(b, f).name.toUpperCase()); }); });
  return svg(s, oy + ch * 3 + 4);
}
const PAGES = () => [
  { h: 'Aim', t: 'Tap ◀ or ▶ to turn. The gold arc shows where the ball will go and the ring is where it lands.', d: svg(`<path d="M150 180 Q150 40 205 52" stroke="${GOLD}" stroke-width="6" fill="none"/><ellipse cx="205" cy="60" rx="26" ry="9" fill="none" stroke="#fff" stroke-width="3"/>${btn(40, 140, '◀')}${btn(216, 140, '▶')}<circle cx="150" cy="180" r="6" fill="#fff"/>`) },
  { h: 'Pick a club', t: 'Use ▲ and ▼. The yards under the club name is a full shot with that club.', d: svg(`<rect x="100" y="20" width="100" height="160" rx="14" fill="rgba(8,16,10,0.85)" stroke="rgba(255,220,120,0.5)"/><text x="150" y="58" text-anchor="middle" fill="${GOLD}" font-size="24">▲</text><text x="150" y="102" text-anchor="middle" fill="#fff" font-size="22">7 IRON</text><text x="150" y="126" text-anchor="middle" fill="#cfe3c7" font-size="14">154 YDS</text><text x="150" y="166" text-anchor="middle" fill="${GOLD}" font-size="24">▼</text>`) },
  { h: 'Backswing', t: 'Roll the ball back. Straight back = straight. Back-left or back-right sets up a curve. Lift your thumb — it stays set. RESET starts over.', d: svg(ball(150, 92, 52, { b: 0 }, [{ deg: 180, len: 50, col: SKY }, { deg: 218, len: 46, col: SKY }, { deg: 142, len: 46, col: SKY }]) + `<text x="150" y="196" text-anchor="middle" fill="${SKY}" font-size="13">1 · ROLL BACK</text>`) },
  { h: 'Hit', t: 'Now roll forward. Faster = farther. Roll forward straight, left or right to finish the shape.', d: svg(ball(150, 104, 52, { f: 0 }, [{ deg: 0, len: 50, col: GOLD }, { deg: -38, len: 46, col: GOLD }, { deg: 38, len: 46, col: GOLD }]) + `<text x="150" y="20" text-anchor="middle" fill="${GOLD}" font-size="13">2 · ROLL FORWARD</text>`) },
  { h: 'The nine shapes', t: 'Your back roll (left side) plus your forward roll (top) makes the shape.', d: nine() },
  { h: 'Spin', t: 'Tap SPIN before you swing. NORMAL, BACKSPIN (stops and backs up), ROLL (lands and runs out).', d: svg(`<line x1="20" y1="170" x2="280" y2="170" stroke="#4f8a2b" stroke-width="6"/><path d="M30 168 Q120 20 190 168" stroke="${SKY}" stroke-width="5" fill="none"/><path d="M190 166 l-22 0" stroke="${SKY}" stroke-width="4" marker-end="url(#ms)"/><text x="150" y="40" fill="${SKY}" font-size="13">BACKSPIN</text><path d="M30 168 Q110 80 160 168 L262 168" stroke="${GOLD}" stroke-width="5" fill="none"/><text x="200" y="152" fill="${GOLD}" font-size="13">ROLL</text>`) },
  { h: 'Wind', t: 'The arrow and the mph number show the wind for this shot. The gold arc already allows for it.', d: svg(`<circle cx="150" cy="90" r="56" fill="rgba(8,16,10,0.85)" stroke="rgba(255,255,255,0.3)" stroke-width="3"/><path d="M150 130 L150 56" stroke="${GOLD}" stroke-width="10" marker-end="url(#mg)" transform="rotate(40 150 90)"/><text x="150" y="182" text-anchor="middle" fill="#fff" font-size="26">10 MPH</text>`) },
  { h: 'Putting', t: 'Aim with ◀ ▶. READ shows the slope. Roll back a little and forward gently — the speed is the pace.', d: svg(`<ellipse cx="150" cy="110" rx="140" ry="70" fill="#4f9a3a"/><path d="M80 150 Q120 70 200 80" stroke="${GOLD}" stroke-width="4" fill="none" stroke-dasharray="2 8" stroke-linecap="round"/><circle cx="200" cy="80" r="8" fill="#111"/><line x1="200" y1="80" x2="200" y2="20" stroke="#fff" stroke-width="3"/><path d="M200 20 l26 8 l-26 8z" fill="#c8202c"/><circle cx="80" cy="150" r="6" fill="#fff"/>`) },
  { h: 'Putting course', t: 'Nine famous holes rebuilt at putting size, putter only. Stay on the short grass: rough slows the ball, sand nearly stops it, water or out of bounds costs a stroke and you play again from where you were. MAP shows the hole.', d: svg(`<rect x="20" y="20" width="260" height="160" rx="14" fill="#3c8628"/><path d="M60 170 L60 100 Q60 60 110 60 L210 60" stroke="#62b03c" stroke-width="34" fill="none" stroke-linecap="round"/><ellipse cx="225" cy="60" rx="34" ry="24" fill="#86cf4a"/><ellipse cx="160" cy="125" rx="40" ry="26" fill="#4a90d0"/><ellipse cx="248" cy="96" rx="14" ry="8" fill="#f2e6c4"/><circle cx="60" cy="168" r="6" fill="#fff"/><circle cx="232" cy="58" r="4" fill="#111"/><line x1="232" y1="58" x2="232" y2="30" stroke="#fff" stroke-width="2.5"/><path d="M232 30 l16 5 l-16 5z" fill="#c8202c"/>`) },
  { h: 'Short rolls', t: 'A short roll back is a full backswing. Keep your thumb on the ball — you never need to reach the edge of the screen.', d: svg(ball(150, 92, 52, { b: 0 }, [{ deg: 180, len: 46, col: SKY }]) + `<rect x="10" y="176" width="280" height="20" rx="6" fill="rgba(255,90,40,0.25)"/><text x="150" y="191" text-anchor="middle" fill="#ffb59a" font-size="11">NO NEED TO REACH THE EDGE</text>`) }
];
export function showHowTo(root, onClose, start) {
  const pages = PAGES(); let i = start || 0;
  const el = document.createElement('div'); el.className = 'screen dim'; el.id = 'howto'; el.style.zIndex = 4;
  el.innerHTML = `<div class="sheet panel" style="box-sizing:border-box;width:min(380px,94vw);max-height:92vh;display:flex;flex-direction:column;gap:10px;padding:16px 14px">
    <div style="display:flex;justify-content:space-between;align-items:center"><b class="hp" style="font-size:13px;color:#cfe3c7;letter-spacing:1px"></b><button class="x hx" aria-label="Close">&#215;</button></div>
    <h2 class="hh" style="margin:0;text-align:left;font-size:26px"></h2><div class="hd"></div><div class="ht" style="font-size:18px;font-weight:800;line-height:1.35"></div>
    <div style="display:flex;gap:10px;margin-top:4px"><button class="btn alt hb" style="width:auto;flex:1;margin:0;height:52px">BACK</button><button class="btn hn" style="width:auto;flex:1.4;margin:0;height:52px">NEXT</button></div></div>`;
  const q = s => el.querySelector(s);
  const close = () => { try { localStorage.setItem('lsl-howto', '1'); } catch (e) {} el.remove(); onClose && onClose(); };
  const draw = () => { const p = pages[i]; q('.hp').textContent = (i + 1) + ' / ' + pages.length; q('.hh').textContent = p.h; q('.hd').innerHTML = p.d; q('.ht').textContent = p.t; q('.hb').style.visibility = i ? 'visible' : 'hidden'; q('.hn').textContent = i === pages.length - 1 ? "LET'S PLAY" : 'NEXT'; };
  q('.hn').onclick = () => { if (i < pages.length - 1) { i++; draw(); } else close(); };
  q('.hb').onclick = () => { if (i) { i--; draw(); } };
  q('.hx').onclick = close;
  draw(); root.appendChild(el); return { el, go: n => { i = n; draw(); }, n: pages.length };
}
