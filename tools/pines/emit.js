// node tools/pines/emit.js: write tools/pines/holes.js into golf.js as holes 72-89 (after Diablo Ridge), once
const fs = require('fs'), defs = require('./holes.js'), F = __dirname + '/../../golf.js'; let src = fs.readFileSync(F, 'utf8');
if (src.includes("name: 'Loblolly'")) { console.log('already in'); process.exit(0); }
const J = v => JSON.stringify(v).replace(/,/g, ', ').replace(/:/g, ': ').replace(/"(\w+)":/g, '$1:').replace(/\{/g, '{ ').replace(/\}/g, ' }').replace(/"/g, "'");
const S = v => "'" + v.replace(/'/g, "\\'") + "'";
const head = ['name', 'par', 'blurb', 'seed', 'theme', 'links', 'sea', 'tee', 'teeElev', 'fairStart'], body = ['route', 'green', 'pins', 'bunkers', 'waste', 'water', 'path', 'trees', 'palmsAt', 'walls', 'mesas', 'ob', 'elev'];
const one = d => { const L = k => d[k] === undefined ? null : k + ': ' + (typeof d[k] === 'string' ? S(d[k]) : J(d[k])); return '      {\n        ' + head.map(L).filter(Boolean).join(', ') + ',\n' + body.map(L).filter(Boolean).map(s => '        ' + s).join(',\n') + '\n      }'; };
let out = ',\n      // ---------------- PINEY WOODS 1-9 and BIG THICKET 10-18 (Dec 18 2026; an original East Texas pine-forest parkland eighteen — Steve sent a\n      // clip of a tall-pine championship course and asked for that look. Our own routing, holes and names. Source: tools/pines; check.js finds a\n      // regulation route on every hole.)\n';
out += defs.map(one).join(',\n');
const anchor = "        walls: [6, 6],\n        ob: 46,\n        elev: { a: 3, trend: 0 }\n      }\n    ]\n  };";
if (!src.includes(anchor)) throw new Error('anchor not found');
src = src.replace(anchor, anchor.replace('      }\n    ]\n  };', '      }' + out + '\n    ]\n  };'));
fs.writeFileSync(F, src); console.log('spliced 18 pine holes');
