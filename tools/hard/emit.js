// node tools/hard/emit.js: write tools/hard/holes.js into golf.js as holes 54-71 (after Arroyo Seco), once
const fs = require('fs'), defs = require('./holes.js'), F = __dirname + '/../../golf.js'; let src = fs.readFileSync(F, 'utf8');
if (src.includes("name: 'Tidal Flat'")) { console.log('already in'); process.exit(0); }
const J = v => JSON.stringify(v).replace(/,/g, ', ').replace(/:/g, ': ').replace(/"(\w+)":/g, '$1:').replace(/\{/g, '{ ').replace(/\}/g, ' }').replace(/"/g, "'");
const S = v => "'" + v.replace(/'/g, "\\'") + "'";
const head = ['name', 'par', 'blurb', 'seed', 'theme', 'links', 'sea', 'tee', 'teeElev', 'fairStart'], body = ['route', 'green', 'pins', 'bunkers', 'waste', 'water', 'path', 'trees', 'palmsAt', 'walls', 'mesas', 'ob', 'elev'];
const one = d => { const L = k => d[k] === undefined ? null : k + ': ' + (typeof d[k] === 'string' ? S(d[k]) : J(d[k])); return '      {\n        ' + head.map(L).filter(Boolean).join(', ') + ',\n' + body.map(L).filter(Boolean).map(s => '        ' + s).join(',\n') + '\n      }'; };
let out = ',\n      // ---------------- LAGUNA MADRE 1-9 (Dec 16 2026; original bay-marsh links — Steve: "Build me a few more courses more difficult".\n      // Forced carries over tidal water, an island green, small pot-bunkered greens, narrow fairways, tight out of bounds, wind off the bay.\n      // Source and checker: tools/hard (node tools/hard/check.js finds a regulation route on every hole.)\n';
out += defs.slice(0, 9).map(one).join(',\n') + ',\n      // ---------------- DIABLO RIDGE 1-9 (Dec 16 2026; original Hill Country ridge course: tight live-oak corridors, the river crossing twice,\n      // limestone bluffs on the corners, small raised greens and big drops)\n' + defs.slice(9).map(one).join(',\n');
const anchor = "        mesas: [[51.3, 247.1, 20, 20, 0, 45], [0, -14, 22, 26, 0, 3]],\n        ob: 58,\n        elev: { a: 1.5, trend: 0 }\n      }\n    ]\n  };";
if (!src.includes(anchor)) throw new Error('anchor not found');
src = src.replace(anchor, anchor.replace('      }\n    ]\n  };', '      }' + out + '\n    ]\n  };'));
fs.writeFileSync(F, src); console.log('spliced 18 holes');
