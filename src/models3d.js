/* Low-poly paper-craft hallway hazards (build-2c), shared by render3d.js and tools/hitbox_test.js.
 * Pure builders: every function takes THREE and a material factory, imports nothing, touches no DOM.
 * Board scale: 1 logical px = 0.01 world units. Each model is centred on x = 0, stands on y = 0, and its length along x
 * is EXACTLY its drawn length (HAZ_LEN, logical px): the builder measures the finished geometry and fits it. The flat
 * footprint strip under it has that same length. tools/hitbox_test.js measures these models and Shiv's card against the
 * sim's hitbox (sim.js: SHIV_HALF, HAZ_INSET), so this table is the drawn truth and must not be derived from the sim. */

// drawn length along the lane, logical px (= world x 100)
export const HAZ_LEN = { cart: 104, chain: 168, buffer: 72, question: 40, card: 40, adan: 40,
  // HALL PASS (sim.js HALL.KINDS w = these + 24)
  kids: 96, lunch: 112, ball: 32, vacuum: 40, tuba: 128, hover: 56, volcano: 88, mascot: 64, chaser: 40 };
export const SOFT = { question: true, card: true, kids: true, ball: true, mascot: true, chaser: true };
const KIDS = ['#e8862a', '#2a6fd6', '#3c9a5f', '#d9472b', '#8a5ad6', '#f5c842', '#3aa6a0'];
const SKIN = ['#e0b48c', '#b98260', '#f0c9a2', '#8a5a3c', '#d9a77e'];
// Shiv's sprite card: world height of the sprite part (render3d Card.set hw). With the shiv_idle sprite (opaque 177 of
// 372 px) and the 2.8% paper border this draws him 56 px wide; tools/hitbox_test.js measures it from the PNG.
export const SHIV_CARD_H = 1.055;
export const FOOT_DEPTH = 0.42; // footprint strip depth (z), world units; lanes are 0.65 apart

const SC = 0.01;

function person(T, M, g, x, dir, cols, k, still) {
  // a stocky paper person, ~0.3 wide at k = 1, facing dir along x. Legs hang from hip pivots so render3d can swing them
  // (build-2d walk cycle: p.userData.walk); "still" riders (the hoverboard) never walk.
  const p = new T.Group(); p.position.x = x; p.scale.setScalar(k || 1);
  const add = (geo, m, px, py, pz) => { const o = new T.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
  const legs = [];
  for (const lz of [0.045, -0.045]) {
    const hip = new T.Group(); hip.position.set(0, 0.22, lz); p.add(hip);
    const l = new T.Mesh(new T.BoxGeometry(0.07, 0.22, 0.08), M(cols.legs)); l.position.y = -0.11; l.castShadow = true; hip.add(l);
    legs.push(hip);
  }
  if (!still) p.userData.walk = { legs, phase: (x * 7.3 + (k || 1) * 3.1) % 6.28 };
  add(new T.BoxGeometry(0.16, 0.25, 0.2), M(cols.shirt), 0, 0.345, 0);
  add(new T.IcosahedronGeometry(0.085, 0), M(cols.skin), dir * 0.01, 0.56, 0);
  add(new T.BoxGeometry(0.17, 0.04, 0.17), M(cols.hair), -dir * 0.005, 0.635, 0);
  add(new T.BoxGeometry(0.2, 0.05, 0.05), M(cols.shirt), dir * 0.06, 0.38, 0.12);
  add(new T.BoxGeometry(0.2, 0.05, 0.05), M(cols.shirt), dir * 0.06, 0.38, -0.12);
  g.add(p);
  return p;
}
const PEOPLE = [
  { legs: '#3b4a6b', shirt: '#6a9ac9', skin: '#e0b48c', hair: '#4a3222' },
  { legs: '#4a4038', shirt: '#c96a5a', skin: '#b98260', hair: '#1f1a17' },
  { legs: '#2f3b33', shirt: '#7fae6a', skin: '#f0c9a2', hair: '#9a6a32' }
];

function box(T, g, M, col, w, h, d, x, y, z) {
  const o = new T.Mesh(new T.BoxGeometry(w, h, d), M(col)); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o;
}
function wheel(T, g, M, x, z, r) {
  const o = new T.Mesh(new T.CylinderGeometry(r, r, 0.035, 10).rotateX(Math.PI / 2), M('#222222')); o.position.set(x, r, z); o.castShadow = true; g.add(o); return o;
}

// Build one hazard model. kind: cart | chain | buffer | question | card | adan. dir: +1 moves right, -1 left.
// M(color) -> material; label(text, w, h) -> material for a small printed face (optional).
export function buildHazard(T, kind, dir, variant, M, label) {
  const L = (HAZ_LEN[kind] || 40) * SC, g = new T.Group(), body = new T.Group();
  g.add(body);
  const d = dir >= 0 ? 1 : -1;
  if (kind === 'cart') {
    // Chromebook cart pushed by a staff member at the back
    person(T, M, body, -d * (L / 2 - 0.15), d, PEOPLE[(variant + 1) % 3], 1.3);
    const cl = L - 0.31, cx = d * (L / 2 - cl / 2);
    box(T, body, M, '#7d8590', cl, 0.04, 0.42, cx, 0.1, 0);
    box(T, body, M, '#7d8590', cl, 0.04, 0.42, cx, 0.3, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(T, body, M, '#5d636c', 0.03, 0.26, 0.03, cx + sx * (cl / 2 - 0.02), 0.2, sz * 0.19);
    const lids = ['#555b66', '#636a76', '#4d535d', '#2a6fd6'];
    for (let i = 0; i < 4; i++) box(T, body, M, lids[i], cl - 0.1, 0.03, 0.32, cx, 0.34 + i * 0.035, 0);
    box(T, body, M, '#3d3f44', 0.2, 0.025, 0.36, -d * (L / 2 - 0.29), 0.38, 0); // handle bar to the pusher's hands
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(T, body, M, cx + sx * (cl / 2 - 0.06), sz * 0.17, 0.05);
  } else if (kind === 'chain') {
    // reply-all chain: three envelopes on a string
    const cs = [-(L / 2 - 0.25), 0, L / 2 - 0.25];
    box(T, body, M, '#8a8a92', L - 0.5, 0.015, 0.015, 0, 0.34, 0);
    cs.forEach((x, i) => {
      const e = new T.Group(); e.position.set(x, 0.32, 0); e.rotation.x = -0.55; e.userData.bob = i; body.add(e); // lean back to face the camera
      box(T, e, M, '#fbfbf6', 0.5, 0.34, 0.05, 0, 0, 0);
      const fs = new T.Shape(); fs.moveTo(-0.24, 0.165); fs.lineTo(0.24, 0.165); fs.lineTo(0, -0.02); fs.lineTo(-0.24, 0.165);
      const flap = new T.Mesh(new T.ShapeGeometry(fs), M('#c9c9c2')); flap.position.set(0, 0, 0.027); e.add(flap); // the envelope flap, point down
      const re = new T.Mesh(new T.BoxGeometry(0.16, 0.08, 0.012), label ? label('RE:', '#d23a2a') : M('#d23a2a'));
      re.position.set(0, -0.08, 0.032); e.add(re);
      box(T, e, M, '#6a6a70', 0.012, 0.32, 0.012, -0.244, -0.17, 0); // the string down to the floor shadow
    });
  } else if (kind === 'buffer') {
    // floor buffer: round pad, red motor, handle leaning back
    const fx = d * (L / 2 - 0.2);
    const base = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.06, 16), M('#555b66')); base.position.set(fx, 0.03, 0); base.castShadow = true; body.add(base);
    const motor = new T.Mesh(new T.CylinderGeometry(0.15, 0.17, 0.14, 12), M('#c8473a')); motor.position.set(fx, 0.13, 0); motor.castShadow = true; body.add(motor);
    const pole = box(T, body, M, '#555555', 0.5, 0.03, 0.03, fx - d * 0.2, 0.32, 0);
    pole.rotation.z = d * -0.75;
    box(T, body, M, '#333333', 0.05, 0.04, 0.32, -d * (L / 2 - 0.03), 0.52, 0);
    const tag = new T.Mesh(new T.BoxGeometry(0.16, 0.06, 0.01), label ? label('BUFF', '#ffffff', '#c8473a') : M('#ffffff'));
    tag.position.set(fx, 0.14, 0.17); body.add(tag);
  } else if (kind === 'question') {
    // a colleague with a quick question (the "?" card above the head)
    person(T, M, body, 0, d, PEOPLE[variant % 3], 1.35);
    const q = new T.Mesh(new T.BoxGeometry(0.2, 0.16, 0.02), label ? label('?', '#2a2622', '#fffaf0') : M('#fffaf0'));
    q.position.set(0, 1.13, 0); q.castShadow = true; body.add(q);
  } else if (kind === 'card') {
    // "Approve sign-in?" notification tile
    box(T, body, M, '#2a6fd6', 0.4, 0.27, 0.03, 0, 0.36, 0);
    const face = new T.Mesh(new T.BoxGeometry(0.36, 0.23, 0.01), label ? label('Approve sign-in?', '#2a2622', '#ffffff') : M('#ffffff'));
    face.position.set(0, 0.36, 0.02); body.add(face);
    box(T, body, M, '#2a6fd6', 0.03, 0.2, 0.03, 0, 0.1, 0);
  } else if (kind === 'kids') {
    // passing period: three generic cut-paper kids walking in a line, mixed sizes, backpacks (nobody in particular).
    // One of them reads a phone while walking; another hugs a stack of books (by variant). Shiv (1.05 tall) stays the
    // biggest figure: kids are 0.63-0.79 tall here (build-2d: about 1.7x the 2c kids).
    const phoneKid = variant % 3, bookKid = (variant + 1) % 3, LEGS = ['#3b4a6b', '#4a4038', '#2f3b33', '#5a5f6a'];
    for (let i = 0; i < 3; i++) {
      const k = (variant + i * 3) % 7, x = (i - 1) * (L / 3), ks = 0.95 + 0.12 * ((i * 2 + variant) % 3);
      const p = person(T, M, body, x, d, { legs: LEGS[(variant + i) % 4], shirt: KIDS[k], skin: SKIN[(variant + i) % 5], hair: i % 2 ? '#2a1d14' : '#6a4422' }, ks);
      p.position.z = ((i + variant) % 3 - 1) * 0.05;
      box(T, p, M, KIDS[(k + 3) % 7], 0.08, 0.19, 0.16, -d * 0.125, 0.37, 0); // backpack
      box(T, p, M, '#2a2622', 0.012, 0.2, 0.012, -d * 0.085, 0.4, 0.07); // strap
      if (i === phoneKid) {
        box(T, p, M, '#2a2622', 0.035, 0.075, 0.05, d * 0.15, 0.5, 0.0); // the phone, held up in front of the face
        const scr = box(T, p, M, '#9ad0f0', 0.008, 0.06, 0.04, d * 0.17, 0.5, 0.0); scr.castShadow = false;
        box(T, p, M, KIDS[k], 0.12, 0.05, 0.05, d * 0.09, 0.46, 0.0); // forearm up to it
        p.userData.phone = true;
      } else if (i === bookKid) {
        ['#b0262a', '#2a6fd6', '#f5c842'].forEach((c, j) => box(T, p, M, c, 0.09, 0.03, 0.14, d * 0.1, 0.3 + j * 0.032, 0));
      }
    }
  } else if (kind === 'lunch') {
    // the lunch cart: trays and a big pot, pushed from behind
    person(T, M, body, -d * (L / 2 - 0.15), d, { legs: '#444444', shirt: '#ffffff', skin: '#c9926a', hair: '#2a2622' }, 1.3);
    const cl = L - 0.31, cx = d * (L / 2 - cl / 2);
    box(T, body, M, '#c8ccd2', cl, 0.05, 0.42, cx, 0.12, 0); box(T, body, M, '#c8ccd2', cl, 0.05, 0.42, cx, 0.34, 0);
    for (let i = 0; i < 3; i++) box(T, body, M, ['#3c9a5f', '#ee8a24', '#2a6fd6'][i], cl / 3.4, 0.03, 0.3, cx + (i - 1) * cl / 3.1, 0.38, 0);
    const pot = new T.Mesh(new T.CylinderGeometry(0.11, 0.1, 0.16, 12), M('#9aa0a8')); pot.position.set(cx + d * cl / 4, 0.48, 0); pot.castShadow = true; body.add(pot);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(T, body, M, cx + sx * (cl / 2 - 0.06), sz * 0.17, 0.05);
  } else if (kind === 'ball') {
    const b = new T.Mesh(new T.IcosahedronGeometry(0.16, 1), M('#e0701e')); b.position.set(0, 0.16, 0); b.castShadow = true; body.add(b);
    box(T, b, M, '#3a2a1a', 0.33, 0.012, 0.012, 0, 0, 0); box(T, b, M, '#3a2a1a', 0.012, 0.33, 0.012, 0, 0, 0);
    body.userData.ball = b;
  } else if (kind === 'vacuum') {
    const v = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.08, 18), M('#3d3f44')); v.position.set(0, 0.05, 0); v.castShadow = true; body.add(v);
    const eye = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.02, 10), M('#7fe07a')); eye.position.set(d * 0.08, 0.1, 0); body.add(eye);
  } else if (kind === 'tuba') {
    // the marching-band tuba line: three players, three brass bells
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * (L / 3);
      person(T, M, body, x, d, { legs: '#1f2a44', shirt: '#b0262a', skin: SKIN[(variant + i * 2) % 5], hair: '#1f1a17' }, 1.2);
      const bell = new T.Mesh(new T.CylinderGeometry(0.15, 0.05, 0.2, 14), M('#d9b03a')); bell.position.set(x - d * 0.02, 0.96, 0); bell.rotation.z = -d * 0.35; bell.castShadow = true; body.add(bell);
      box(T, body, M, '#ffffff', 0.12, 0.06, 0.12, x, 0.84, 0); // plume hat
    }
  } else if (kind === 'hover') {
    box(T, body, M, '#2b2f36', L, 0.04, 0.16, 0, 0.06, 0);
    for (const sx of [-1, 1]) wheel(T, body, M, sx * (L / 2 - 0.05), 0, 0.05);
    person(T, M, body, 0, d, PEOPLE[(variant + 2) % 3], 1.2, true).position.y = 0.08;
  } else if (kind === 'volcano') {
    // science-fair volcano on a rolling cart
    const cl = L - 0.06;
    box(T, body, M, '#7d8590', cl, 0.04, 0.42, 0, 0.12, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(T, body, M, sx * (cl / 2 - 0.06), sz * 0.17, 0.05);
    const cone = new T.Mesh(new T.ConeGeometry(0.24, 0.36, 10), M('#7a5230')); cone.position.set(0, 0.32, 0); cone.castShadow = true; body.add(cone);
    const lava = new T.Mesh(new T.ConeGeometry(0.1, 0.12, 8), M('#e8462f')); lava.position.set(0, 0.47, 0); body.add(lava);
    box(T, body, M, '#fffaf0', 0.22, 0.12, 0.01, d * 0.3, 0.22, 0.22); // the poster board
  } else if (kind === 'mascot') {
    // a big fuzzy school-mascot costume (no particular school)
    person(T, M, body, 0, d, { legs: '#6a4a2a', shirt: '#8a6a3a', skin: '#a07a4a', hair: '#6a4a2a' }, 1.45);
    box(T, body, M, '#f5c842', 0.06, 0.12, 0.06, 0.06, 1.0, 0.06); box(T, body, M, '#f5c842', 0.06, 0.12, 0.06, -0.06, 1.0, -0.06); // ears
  } else if (kind === 'adan' || kind === 'chaser') {
    // Adan's office chair (render3d stands his card on the seat, sized to the same length)
    box(T, body, M, '#333333', 0.4, 0.03, 0.06, 0, 0.05, 0);
    box(T, body, M, '#333333', 0.06, 0.03, 0.4, 0, 0.05, 0);
    for (const sx of [-1, 1]) wheel(T, body, M, sx * 0.17, 0, 0.03);
    box(T, body, M, '#555555', 0.04, 0.16, 0.04, 0, 0.14, 0);
    box(T, body, M, '#3a4a66', 0.34, 0.06, 0.34, 0, 0.24, 0);
    box(T, body, M, '#3a4a66', 0.06, 0.3, 0.32, -d * 0.15, 0.42, 0);
  }
  // fit: the drawn length along x is exactly L (rotations and wheels can push a few mm past the plan)
  const bb = new T.Box3().setFromObject(body), w = bb.max.x - bb.min.x;
  if (w > 0) { body.scale.x = L / w; body.position.x = -(bb.min.x + bb.max.x) / 2 * (L / w); }
  // the footprint: a flat strip exactly as long as the hitbox the sim uses for this hazard
  const foot = new T.Mesh(new T.PlaneGeometry(L, FOOT_DEPTH).rotateX(-Math.PI / 2), M(SOFT[kind] ? '#f5c842' : '#e8462f', 'foot'));
  foot.position.y = 0.006; foot.receiveShadow = false; foot.renderOrder = 1;
  g.add(foot);
  const walkers = []; body.traverse((o) => { if (o.userData.walk) { o.userData.walk.y0 = o.position.y; walkers.push(o); } });
  g.userData = { kind, L, body, foot, walkers };
  return g;
}
