/* 3D renderer (three.js r170, vendored): a tabletop paper diorama of the IT floor seen from a slanted 3/4 camera.
 * Reads the same sim state and the same 1280x720 logical coordinates as the 2D renderer (logical x,y -> world x,z on
 * the board, 100 logical px = 1 world unit). Characters are the cast sprites as standing cut-out cards (white paper
 * border, dark cut edge, real shadows); everything the 2D renderer drew in code is painted once into cards by
 * render.js (R.paint*). HUD, captions, banners and stamps stay on the 2D overlay canvas (R.drawOverlay). */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildHazard, HAZ_LEN, SHIV_CARD_H } from './models3d.js';

const U = window.UPTIME, S = U.Sim, A = U.Assets, R = U.Render;
const R3 = U.R3 = { ok: false };
const SC = 0.01, CARDK = 1.45;
// hallway traffic enters and leaves through the board edges, not over the table
const CLIP = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 6.42), new THREE.Plane(new THREE.Vector3(-1, 0, 0), 6.42)];
const wx = (x) => (x - 640) * SC, wz = (y) => (y - 400) * SC;
// raised floors: the hallway is recessed, the patch aisle is a catwalk
const H_SERVER = 0.08, H_AISLE = 0.12, H_CLOSET = 0.09, H_PATH = 0.115;
function groundY(y) { return y < 320 ? H_SERVER : y < 380 ? H_AISLE : y < 640 ? 0 : H_CLOSET; }

let renderer, scene, camera, composer, bloom, key, built = false, hq = true, W = 1280, H = 720;
let camBase = { d: 16, el: 56, az: -4, tx: 0, ty: 0, tz: 0.15 }, camAz = 0, shakeA = 0, shakeT = 0, clock = 0;
const tmpV = new THREE.Vector3(), ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.06);

// ------------------------------------------------------------------ init / quality / resize
R3.init = function (canvas) {
  try {
    const t = document.createElement('canvas');
    if (!(t.getContext('webgl2') || t.getContext('webgl'))) return false;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !U.phone, powerPreference: 'high-performance' });
  } catch (e) { return false; }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#1b130e');
  scene.fog = new THREE.Fog('#1b130e', 26, 46);
  camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 80);
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.42, 0.45, 1.15);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const st = U.UI && U.UI.settings;
  hq = !(st && st.hq === false);
  R3.ok = true;
  R.setProjector(R3.project);
  return true;
};
R3.setQuality = function (on) {
  hq = !!on;
  if (!renderer) return;
  renderer.shadowMap.enabled = hq;
  if (key) key.castShadow = hq;
  scene && scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
  R3.resize(W, H, window.devicePixelRatio || 1);
};
R3.resize = function (w, h, dpr) {
  if (!renderer) return;
  W = w; H = h;
  const pr = hq ? Math.min(1.5, dpr || 1) : 1;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr); composer.setSize(w, h);
  bloom.setSize(Math.round(w * pr / 2), Math.round(h * pr / 2));
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = hq;
  fitCamera();
};
function placeCamera(c, extraAz, extraEl, sx, sy) {
  const el = THREE.MathUtils.degToRad(c.el + (extraEl || 0)), az = THREE.MathUtils.degToRad(c.az + (extraAz || 0));
  camera.position.set(c.tx + Math.sin(az) * Math.cos(el) * c.d + (sx || 0), c.ty + Math.sin(el) * c.d + (sy || 0), c.tz + Math.cos(az) * Math.cos(el) * c.d);
  camera.lookAt(c.tx + (sx || 0) * 0.5, c.ty, c.tz);
  camera.updateMatrixWorld();
  camAz = Math.atan2(camera.position.x - c.tx, camera.position.z - c.tz);
}
// smallest distance at which the whole board (and the wall top) sits inside the frame, under the HUD + caption band
// HALL PASS (build-2d): a tighter, lower camera that shows HALL_HW world units either side of its centre (about two
// thirds of the hallway) and pans with Shiv, so kids and Shiv read big; the school wall fills the top of the frame.
const HALL_HW = 4.3, HALL_PAN = 2.1;
let hallCam = false;
function fitCamera() {
  const H = HALL_HW, wallZ = wz(312);
  const pts = hallCam ? [[-H, 0, 3.25], [H, 0, 3.25], [-H, 1.3, wallZ], [H, 1.3, wallZ]]
    : [[-6.45, 0, 3.25], [6.45, 0, 3.25], [-6.45, 1.3, -3.45], [6.45, 1.3, -3.45], [-6.45, 0, -3.4], [6.45, 0, -3.4]];
  const tx = camBase.tx; if (hallCam) camBase.tx = 0;
  for (let d = 5; d < 40; d += 0.05) {
    camBase.d = d; placeCamera(camBase);
    let ok = true, top = -2, bot = 2;
    for (const p of pts) {
      tmpV.set(p[0], p[1], p[2]).project(camera);
      if (Math.abs(tmpV.x) > 0.995) ok = false;
      top = Math.max(top, tmpV.y); bot = Math.min(bot, tmpV.y);
    }
    if (hallCam) { tmpV.set(0, 0, wz(705)).project(camera); if (ok && top < 0.97 && tmpV.y > -0.78) break; }
    else if (ok && top < 0.83 && bot > -0.995) break;
  }
  if (hallCam) { camBase.tx = tx; placeCamera(camBase); }
}
R3.project = function (x, y, h) {
  tmpV.set(wx(x), groundY(y) + (h == null ? 0.35 : h), wz(y)).project(camera);
  return { x: (tmpV.x + 1) / 2 * 1280, y: (1 - tmpV.y) / 2 * 720 };
};
R3.pick = function (lx, ly) {
  ray.setFromCamera(new THREE.Vector2(lx / 1280 * 2 - 1, -(ly / 720 * 2 - 1)), camera);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(plane, hit)) return null;
  return { x: hit.x / SC + 640, y: hit.z / SC + 400 };
};

// ------------------------------------------------------------------ materials and textures
const matCache = {};
function paperTex(repeat) {
  const k = 'paper' + repeat;
  if (matCache[k]) return matCache[k];
  if (!A.paperImg || !A.paperImg.naturalWidth) return null;
  // copy the grain into a canvas first: a JPEG image element uploaded straight to WebGL came out black on SwiftShader
  if (!matCache.paperCv) { const c = document.createElement('canvas'); c.width = 512; c.height = 288; c.getContext('2d').drawImage(A.paperImg, 0, 0, 512, 288); matCache.paperCv = c; }
  const t = new THREE.CanvasTexture(matCache.paperCv); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  return (matCache[k] = t);
}
function mat(color, o) {
  o = o || {};
  const k = color + JSON.stringify(o);
  if (matCache[k]) return matCache[k];
  const m = new THREE.MeshStandardMaterial({ color, roughness: o.rough == null ? 0.88 : o.rough, metalness: 0, map: o.paper ? paperTex(o.paper) : null });
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei || 1; }
  return (matCache[k] = m);
}
function glow(r, g, b) { return new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: true }); }
function mesh(geo, m, x, y, z, cast, recv) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z);
  o.castShadow = !!cast; o.receiveShadow = recv !== false; scene.add(o); return o;
}
function canvasTex(cv) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
// hallway hazard models (models3d.js): paper materials clipped at the board edges; the footprint is a flat see-through strip
const hzCache = {};
function hzMat(color, foot) {
  const k = color + (foot ? '|f' : '');
  if (hzCache[k]) return hzCache[k];
  const m = foot ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, map: paperTex(2) });
  m.clippingPlanes = CLIP; m.clipShadows = true;
  return (hzCache[k] = m);
}
function hzLabel(txt, ink, bg) {
  const k = 'lab|' + txt + ink + bg;
  if (hzCache[k]) return hzCache[k];
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d'); g.fillStyle = bg || '#fbfbf6'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = 96; g.font = '900 ' + fs + 'px "Arial Black",Impact,sans-serif';
  while (g.measureText(txt).width > 236 && fs > 20) { fs -= 4; g.font = '900 ' + fs + 'px "Arial Black",Impact,sans-serif'; }
  if (txt.length > 10) { const w = txt.split(' '), h = Math.ceil(w.length / 2); fs = 52; g.font = '900 ' + fs + 'px Arial,sans-serif'; g.fillText(w.slice(0, h).join(' '), 128, 40); g.fillText(w.slice(h).join(' '), 128, 92); }
  else g.fillText(txt, 128, 66);
  const m = new THREE.MeshStandardMaterial({ map: canvasTex(cv), roughness: 0.8 });
  m.clippingPlanes = CLIP; m.clipShadows = true;
  return (hzCache[k] = m);
}

// the top of the board, painted once: raised-floor tiles, aisle, terrazzo hallway with lane seams and arrows, pegboard closet
function boardCanvas() {
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1152;
  const g = cv.getContext('2d'); g.scale(1.6, 1.6);
  let gr = g.createLinearGradient(0, 66, 0, 320); gr.addColorStop(0, '#24474b'); gr.addColorStop(1, '#2f6466');
  g.fillStyle = gr; g.fillRect(0, 0, 1280, 320);
  for (let x = 0; x < 1280; x += 64) for (let y = 66; y < 320; y += 64) {
    g.fillStyle = (x / 64 + y / 64) % 2 < 1 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)'; g.fillRect(x + 1, y + 1, 62, 62);
    g.fillStyle = 'rgba(0,0,0,.2)'; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { g.beginPath(); g.arc(x + 14 + a * 12, y + 14 + b * 12, 1.4, 0, 6.3); g.fill(); }
  }
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1.5;
  for (let x = 0; x <= 1280; x += 64) { g.beginPath(); g.moveTo(x, 66); g.lineTo(x, 320); g.stroke(); }
  g.fillStyle = '#9a9ca3'; g.fillRect(0, 320, 1280, 60);
  for (let x = -20; x < 1300; x += 28) { g.fillStyle = '#f5c842'; g.beginPath(); g.moveTo(x, 320); g.lineTo(x + 14, 320); g.lineTo(x + 6, 328); g.lineTo(x - 8, 328); g.fill(); }
  g.fillStyle = '#e9dcbb'; g.fillRect(0, 380, 1280, 260);
  for (let i = 0; i < 2600; i++) { g.fillStyle = ['rgba(120,100,70,.25)', 'rgba(70,110,130,.2)', 'rgba(170,80,60,.18)'][i % 3]; g.fillRect((i * 997) % 1280, 380 + (i * 613) % 260, 2, 2); }
  g.strokeStyle = 'rgba(150,125,85,.22)'; g.lineWidth = 1;
  for (let x = 0; x <= 1280; x += 64) { g.beginPath(); g.moveTo(x, 380); g.lineTo(x, 640); g.stroke(); }
  [445, 510, 575].forEach((yy) => { g.setLineDash([22, 12]); g.strokeStyle = '#c4ae7e'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, yy); g.lineTo(1280, yy); g.stroke(); g.setLineDash([]); });
  [1, 2, 3, 4].forEach((ln) => {
    const L = S.LANES[ln];
    for (let ax = 96; ax < 1280; ax += 320) {
      g.save(); g.translate(ax + (ln * 70) % 160, L.y); g.scale(L.dir * 1.4, 1.4);
      g.beginPath(); [-14, -6, 4, -6, 4, -13, 18, 0, 4, 13, 4, 6, -14, 6].forEach((v, i, a) => { if (i % 2) return; i ? g.lineTo(v, a[i + 1]) : g.moveTo(v, a[i + 1]); });
      g.closePath(); g.fillStyle = 'rgba(150,115,60,.26)'; g.fill(); g.restore();
    }
  });
  g.fillStyle = '#6e4f35'; g.fillRect(0, 640, 1280, 80);
  g.fillStyle = 'rgba(0,0,0,.28)'; for (let x = 10; x < 1280; x += 16) for (let y = 648; y < 716; y += 16) { g.beginPath(); g.arc(x, y, 1.6, 0, 6.3); g.fill(); }
  if (A.paperImg) { g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.5; g.fillStyle = g.createPattern(A.paperImg, 'repeat'); g.fillRect(0, 0, 1280, 720); }
  return cv;
}
function regionTex(base, y0, y1) {
  const t = base.clone(); t.needsUpdate = true;
  t.repeat.set(1, (y1 - y0) / 720); t.offset.set(0, 1 - y1 / 720);
  return t;
}

// ------------------------------------------------------------------ static diorama
let beacon = null, glowMat = null, glowFar = null, glowNear = null, schoolGroup = null, serverObjs = [], shelfMeshes = [], ticketTile = null, snowMeshes = [];
// side-scroll: the TD board's own floors (hidden in HALL PASS, where each wing brings its own long floors) + the board texture
let baseObjs = [], boardTex = null;
let holi = null; // HOLIDAY decorations (title screen only): wreath, presents, candy-cane path edges, coloured lights
let lampMeshes = [], jackLamps = [], cables = [], padRings = [], bulbs, leds, ledState = [], snow, sheen, deskGroup, shelfCards = [];
// build-2c: team colours (blue = ours, red = enemies), tower pedestals, enemy path arrows, Shiv's footprint
const TEAM_BLUE = '#2f7bff', TEAM_RED = '#e23a2a', PED_H = 0.14;
let pedestals = [], teamRings = [], pathArrows, shivFoot, enRingGeo, enRingMat, enArrowGeo, enArrowMat;
const ARROW_GAP = 64;
let litMat, outMat, liveMat, warnMat, offMat;
const BULB_C = [[3.2, 0.7, 0.5], [3.2, 2.4, 0.5], [0.6, 2.2, 3.4], [0.9, 3.2, 0.8], [3.2, 0.9, 2.6]];
function build() {
  built = true;
  const base = canvasTex(boardCanvas());
  base.wrapS = base.wrapT = THREE.ClampToEdgeWrapping;
  boardTex = base;
  const kraft = mat('#b8925f', { paper: 2 }), edge = mat('#a47f50', { paper: 3 });
  // table and slab
  mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), mat('#3b2a1f', { paper: 10, rough: 0.7 }), 0, -0.38, 0, false, true);
  baseObjs.push(mesh(new RoundedBoxGeometry(13.2, 0.38, 7.05, 3, 0.09), kraft, 0, -0.19, -0.05, true, true));
  // hallway floor (recessed), with a satin finish
  const hall = mesh(new THREE.PlaneGeometry(12.8, 2.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: regionTex(base, 380, 640), roughness: 0.42 }), 0, 0.002, wz(510));
  hall.receiveShadow = true; baseObjs.push(hall);
  // raised server row, aisle catwalk, closet: cardboard sides, painted tops
  function raised(y0, y1, h, sideM) {
    const top = new THREE.MeshStandardMaterial({ map: regionTex(base, y0, y1), roughness: 0.8 });
    return mesh(new THREE.BoxGeometry(12.8, h, (y1 - y0) * SC), [sideM, sideM, top, sideM, sideM, sideM], 0, h / 2, wz((y0 + y1) / 2), true, true);
  }
  raised(66, 320, H_SERVER, edge); baseObjs.push(raised(320, 380, H_AISLE, mat('#7c7e86', { paper: 2 })), raised(640, 720, H_CLOSET, edge));
  // back wall, trim, windows with snow
  const wallZ = wz(66) - 0.06;
  mesh(new THREE.BoxGeometry(13.2, 1.45, 0.14), mat('#22434a', { paper: 3 }), 0, 0.72, wallZ, true, true);
  mesh(new THREE.BoxGeometry(13.3, 0.08, 0.22), mat('#e8dcc0', { paper: 2 }), 0, 1.46, wallZ + 0.02, true, true);
  const winX = [215, 505, 815];
  const sky = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.16, 0.26, 0.5) });
  winX.forEach((x) => {
    mesh(new THREE.BoxGeometry(0.86, 0.5, 0.04), mat('#efe6cf', { paper: 2 }), wx(x), 0.98, wallZ + 0.07, true, true);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.4), sky); pane.position.set(wx(x), 0.98, wallZ + 0.095); scene.add(pane);
    mesh(new THREE.BoxGeometry(0.03, 0.4, 0.02), mat('#efe6cf'), wx(x), 0.98, wallZ + 0.1, false, false);
  });
  const sn = new Float32Array(90 * 3);
  snow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#ffffff', size: 3, sizeAttenuation: false }));
  snow.geometry.setAttribute('position', new THREE.BufferAttribute(sn, 3));
  snow.userData.win = winX.map(wx); snow.userData.z = wallZ + 0.11; scene.add(snow);
  // server racks (instanced) with glowing LEDs
  const rackGeo = new RoundedBoxGeometry(0.62, 0.98, 0.34, 2, 0.03), rx = [];
  for (let x = -6.05; x < 6.2; x += 0.88) if (!winX.some((w) => Math.abs(wx(w) - x) < 0.62) && x < 5.0) rx.push(x);
  const racks = new THREE.InstancedMesh(rackGeo, mat('#1c2d31', { paper: 2, rough: 0.6 }), rx.length);
  racks.castShadow = true; racks.receiveShadow = true;
  const dm = new THREE.Object3D();
  rx.forEach((x, i) => { dm.position.set(x, H_SERVER + 0.49, wallZ + 0.26); dm.updateMatrix(); racks.setMatrixAt(i, dm.matrix); });
  scene.add(racks);
  leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.026, 0.012), new THREE.MeshBasicMaterial({ color: '#ffffff' }), rx.length * 12);
  let n = 0;
  rx.forEach((x) => { for (let r = 0; r < 6; r++) for (let c = 0; c < 2; c++) { dm.position.set(x - 0.2 + c * 0.08, H_SERVER + 0.2 + r * 0.13, wallZ + 0.435); dm.updateMatrix(); leds.setMatrixAt(n, dm.matrix); ledState.push(Math.random()); n++; } });
  // the rack fronts: slots
  const slots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.07, 0.01), mat('#33494e'), rx.length * 6);
  n = 0; rx.forEach((x) => { for (let r = 0; r < 6; r++) { dm.position.set(x + 0.06, H_SERVER + 0.2 + r * 0.13, wallZ + 0.432); dm.updateMatrix(); slots.setMatrixAt(n++, dm.matrix); } });
  scene.add(slots); scene.add(leds);
  // winter string lights (a swag along the wall top) + wire
  const bp = [];
  for (let i = 0; i < 70; i++) { const x = -6.4 + i * (12.8 / 69), sag = Math.abs(Math.sin((x + 6.4) / 1.6 * Math.PI)) * 0.16; bp.push(new THREE.Vector3(x, 1.38 - sag, wallZ + 0.2)); }
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bp), new THREE.LineBasicMaterial({ color: '#111' })));
  bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.034, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), bp.length);
  bp.forEach((p, i) => { dm.position.copy(p); dm.position.y -= 0.035; dm.updateMatrix(); bulbs.setMatrixAt(i, dm.matrix); });
  scene.add(bulbs);
  // the path: a raised paper ribbon with a darker cut edge
  const P = S.PATH.slice(); P.push([S.CORE.x - 20, S.CORE.y]);
  const ribbon = mat('#e6d6ae', { paper: 4 }), ribEdge = mat('#a98f5d', { paper: 4 });
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) * SC, cx = wx((a[0] + b[0]) / 2), cz = wz((a[1] + b[1]) / 2), horiz = a[1] === b[1];
    mesh(new THREE.BoxGeometry(horiz ? len : 0.6, 0.025, horiz ? 0.6 : len), ribEdge, cx, H_SERVER + 0.012, cz, false, true);
    mesh(new THREE.BoxGeometry(horiz ? len : 0.52, 0.035, horiz ? 0.52 : len), ribbon, cx, H_PATH - 0.017, cz, true, true);
  }
  for (let i = 1; i < P.length - 1; i++) {
    mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.025, 24), ribEdge, wx(P[i][0]), H_SERVER + 0.012, wz(P[i][1]), false, true);
    mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.035, 24), ribbon, wx(P[i][0]), H_PATH - 0.017, wz(P[i][1]), true, true);
  }
  // enemy path arrows: red chevrons that crawl along the ribbon toward the DATA CENTER
  const chev = new THREE.Shape(); chev.moveTo(0.13, 0); chev.lineTo(-0.07, 0.13); chev.lineTo(-0.02, 0); chev.lineTo(-0.07, -0.13); chev.lineTo(0.13, 0);
  const nArrows = Math.floor(S.PATH_LEN / ARROW_GAP);
  pathArrows = new THREE.InstancedMesh(new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: TEAM_RED, transparent: true, opacity: 0.75, depthWrite: false }), nArrows);
  pathArrows.renderOrder = 2; scene.add(pathArrows);
  // enemy rings + heading chevrons share one geometry each
  enRingGeo = new THREE.RingGeometry(0.2, 0.27, 28).rotateX(-Math.PI / 2);
  enRingMat = new THREE.MeshBasicMaterial({ color: TEAM_RED, transparent: true, opacity: 0.9, depthWrite: false });
  enArrowGeo = new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2); enArrowMat = enRingMat;
  // Shiv's footprint: a blue strip exactly as wide as his card and his hitbox (sim SHIV_HALF; tools/hitbox_test.js)
  shivFoot = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: TEAM_BLUE, transparent: true, opacity: 0.55, depthWrite: false }));
  shivFoot.renderOrder = 1; scene.add(shivFoot);
  // pads, jacks, cables
  litMat = glow(0.4, 3.0, 0.8); outMat = mat('#2a2a2a'); liveMat = mat('#2a6fd6', { rough: 0.5 }); warnMat = glow(3.2, 1.3, 0.2); offMat = mat('#6d7078');
  const padGeo = new THREE.CylinderGeometry(0.33, 0.37, 0.05, 32), padM = mat('#d9ceb2', { paper: 2 });
  const ringM = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false });
  S.PADS.forEach((Pd, i) => {
    mesh(padGeo, padM, wx(Pd.x), H_SERVER + 0.025, wz(Pd.y + 18), true, true);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.39, 0.43, 40).rotateX(-Math.PI / 2), ringM); ring.position.set(wx(Pd.x), H_SERVER + 0.06, wz(Pd.y + 18)); scene.add(ring); padRings.push(ring);
    // a visible pedestal under every tower and a blue team ring round it (hidden while the pad is empty)
    const ped = new THREE.Group(); ped.position.set(wx(Pd.x), H_SERVER + 0.05, wz(Pd.y + 18));
    const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.32, PED_H, 8), mat('#e9dcc0', { paper: 2 })); pm.position.y = PED_H / 2; pm.castShadow = true; pm.receiveShadow = true; ped.add(pm);
    const pt = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.03, 8), mat(TEAM_BLUE, { rough: 0.6 })); pt.position.y = PED_H - 0.012; pt.receiveShadow = true; ped.add(pt);
    const tr = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.45, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: TEAM_BLUE, transparent: true, opacity: 0.85, depthWrite: false }));
    tr.position.y = 0.012; ped.add(tr);
    ped.visible = false; scene.add(ped); pedestals.push(ped); teamRings.push(tr);
    const jx = wx(S.cellX(Pd.col));
    mesh(new THREE.BoxGeometry(0.26, 0.1, 0.16), mat('#f2ece0', { paper: 2 }), jx, H_AISLE + 0.05, wz(334), true, true);
    jackLamps.push(mesh(new THREE.SphereGeometry(0.038, 10, 8), offMat, jx + 0.07, H_AISLE + 0.07, wz(334) + 0.085, false, false));
    const len = wz(326) - wz(Pd.y + 18) - 0.36;
    const cab = mesh(new THREE.BoxGeometry(0.055, 0.03, len), liveMat, jx, H_SERVER + 0.016, wz(Pd.y + 18) + 0.36 + len / 2, false, true);
    cab.userData.len = len; cables.push(cab);
  });
  // core switch: the uptime bar in the world (10 lamps)
  const cx = wx(1226), cz = wz(165);
  mesh(new RoundedBoxGeometry(0.62, 1.6, 1.5, 3, 0.05), mat('#2b2f36', { paper: 2, rough: 0.55 }), cx, H_SERVER + 0.8, cz, true, true);
  // the DATA CENTER sign (build-2c): what the Kris copies are walking to, in letters you can read from across the room
  const lab = document.createElement('canvas'); lab.width = 512; lab.height = 176;
  const lg = lab.getContext('2d');
  lg.fillStyle = '#173f80'; lg.fillRect(0, 0, 512, 176); lg.fillStyle = '#fffaf0'; lg.fillRect(10, 10, 492, 156);
  lg.fillStyle = '#2a2622'; lg.font = '900 74px "Arial Black",Impact,sans-serif'; lg.textAlign = 'center'; lg.textBaseline = 'middle';
  lg.fillText('DATA', 256, 52); lg.fillText('CENTER', 256, 124);
  const lp = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.52), new THREE.MeshBasicMaterial({ map: canvasTex(lab), side: THREE.DoubleSide }));
  lp.position.set(cx - 0.4, H_SERVER + 2.05, cz + 0.2); lp.rotation.x = -0.35; scene.add(lp);
  mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), mat('#555'), cx - 0.4, H_SERVER + 1.6, cz + 0.2, true, false);
  const ul = document.createElement('canvas'); ul.width = 256; ul.height = 64;
  const ug = ul.getContext('2d'); ug.fillStyle = '#fffaf0'; ug.fillRect(4, 4, 248, 56); ug.fillStyle = '#2a2622'; ug.font = '900 40px "Arial Black",Impact,sans-serif'; ug.textAlign = 'center'; ug.textBaseline = 'middle'; ug.fillText('UPTIME', 128, 34);
  const up = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), new THREE.MeshBasicMaterial({ map: canvasTex(ul) })); up.position.set(cx, H_SERVER + 1.45, cz + 0.755); scene.add(up);
  for (let i = 0; i < 10; i++) lampMeshes.push(mesh(new THREE.SphereGeometry(0.052, 12, 10), litMat, cx - 0.13 + (i % 2) * 0.26, H_SERVER + 0.3 + Math.floor(i / 2) * 0.22, cz + 0.76, false, false));
  // ---- HOLIDAY dressing (assets.js HOLIDAY switch): title screen only, hidden in play. Wreath, presents, candy-cane path edges, coloured bulbs.
  holi = new THREE.Group(); holi.visible = false; scene.add(holi);
  if (A.HOLIDAY) {
    const hm = (geo, m, x, y, z, rx_, ry_, rz_) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); if (rx_) o.rotation.x = rx_; if (ry_) o.rotation.y = ry_; if (rz_) o.rotation.z = rz_; o.castShadow = true; o.receiveShadow = true; holi.add(o); return o; };
    const hRed = mat('#cf2a35', { paper: 2 }), hGreen = mat('#2f7d46', { paper: 2 }), hWhite = mat('#fffaf0', { paper: 2 }), hGold = mat('#f2c230', { paper: 2 });
    // wreath on the DATA CENTER sign (top-left corner, facing the camera): green ring, red berries, red bow
    const wxp = cx - 0.4 - 0.55, wyp = H_SERVER + 2.2, wzp = cz + 0.3;
    hm(new THREE.TorusGeometry(0.2, 0.065, 8, 24), hGreen, wxp, wyp, wzp, -0.35);
    for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.3; hm(new THREE.SphereGeometry(0.03, 8, 6), hRed, wxp + Math.cos(a) * 0.2, wyp + Math.sin(a) * 0.2 * 0.94, wzp + 0.07 + Math.sin(a) * 0.07, 0); }
    hm(new THREE.BoxGeometry(0.2, 0.07, 0.03), hRed, wxp - 0.07, wyp - 0.2, wzp + 0.1, -0.35, 0, 0.5); hm(new THREE.BoxGeometry(0.2, 0.07, 0.03), hRed, wxp + 0.07, wyp - 0.2, wzp + 0.1, -0.35, 0, -0.5);
    // presents: a stack under the first server rack and a pile front-left of Shiv. (colour, w, h, d, x, y, z, yaw)
    const gift = (col, rib, w, h, d, x, y, z, yaw) => {
      hm(new THREE.BoxGeometry(w, h, d), mat(col, { paper: 2 }), x, y + h / 2, z, 0, yaw);
      hm(new THREE.BoxGeometry(w + 0.012, h + 0.012, d * 0.2), mat(rib, { paper: 2 }), x, y + h / 2, z, 0, yaw);
      hm(new THREE.BoxGeometry(w * 0.2, h + 0.012, d + 0.012), mat(rib, { paper: 2 }), x, y + h / 2, z, 0, yaw);
      hm(new THREE.BoxGeometry(w * 0.34, 0.05, 0.05), mat(rib, { paper: 2 }), x, y + h + 0.02, z, 0, yaw + 0.5); hm(new THREE.BoxGeometry(w * 0.34, 0.05, 0.05), mat(rib, { paper: 2 }), x, y + h + 0.02, z, 0, yaw - 0.5);
    };
    const gx0 = rx[1] != null ? rx[1] : -3, gz0 = wallZ + 0.62;
    gift('#cf2a35', '#fffaf0', 0.3, 0.26, 0.3, gx0 - 0.25, H_SERVER, gz0, 0.2); gift('#2a6fd6', '#f2c230', 0.26, 0.2, 0.26, gx0 + 0.12, H_SERVER, gz0 + 0.05, -0.25);
    gift('#2f7d46', '#cf2a35', 0.2, 0.34, 0.2, gx0 - 0.02, H_SERVER, gz0 - 0.12, 0.6); gift('#f2c230', '#cf2a35', 0.18, 0.16, 0.18, gx0 - 0.02, H_SERVER + 0.34, gz0 - 0.12, 0.1);
    gift('#8a5ad6', '#fffaf0', 0.5, 0.4, 0.46, wx(200), 0, wz(650), 0.3); gift('#cf2a35', '#fffaf0', 0.38, 0.3, 0.38, wx(262), 0, wz(668), -0.3); gift('#3aa6a0', '#f2c230', 0.3, 0.24, 0.3, wx(206), 0.4, wz(650), 0.8);
    // candy-cane edges: red and white blocks along both sides of the path ribbon
    const nStr = Math.floor(S.PATH_LEN / 12), cRed = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.03, 0.045), hRed, nStr * 2), cWhite = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.03, 0.045), hWhite, nStr * 2);
    let nr = 0, nw = 0;
    for (let i = 0; i < nStr; i++) {
      const p0 = S.posAt(i * 12 + 6), p1 = S.posAt(i * 12 + 12), yaw = Math.atan2(-(p1.y - p0.y), p1.x - p0.x);
      for (const sd of [-1, 1]) {
        dm.position.set(wx(p0.x) + Math.sin(yaw) * 0.285 * sd, H_PATH + 0.012, wz(p0.y) + Math.cos(yaw) * 0.285 * sd); dm.rotation.set(0, yaw, 0); dm.scale.setScalar(1); dm.updateMatrix();
        if (i % 2) cRed.setMatrixAt(nr++, dm.matrix); else cWhite.setMatrixAt(nw++, dm.matrix);
      }
    }
    cRed.count = nr; cWhite.count = nw; holi.add(cRed); holi.add(cWhite);
    // coloured bulbs: a second string just under the white one
    const cb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), bp.length), cols = ['#ff3b3b', '#3bd16f', '#ffd23b', '#3b8cff'];
    bp.forEach((p, i) => { dm.position.set(p.x + 0.09, p.y - 0.12, p.z + 0.02); dm.rotation.set(0, 0, 0); dm.updateMatrix(); cb.setMatrixAt(i, dm.matrix); cb.setColorAt(i, new THREE.Color(cols[i % 4])); });
    holi.add(cb);
  }
  // closet shelves with label cards
  const shelfM = mat('#b48a5a', { paper: 2 });
  for (let i = 0; i < 10; i++) {
    const x = wx(i * 128 + 64);
    shelfMeshes.push(mesh(new THREE.BoxGeometry(1.18, 0.07, 0.62), shelfM, x, H_CLOSET + 0.035, wz(682), true, true));
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const tex = canvasTex(cv);
    const card = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 0.57), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05, toneMapped: false }));
    card.position.set(x, H_CLOSET + 0.36, wz(668)); card.rotation.x = -0.62; scene.add(card); // behind Shiv's spot (z 692)
    shelfCards.push({ card, tex, g: cv.getContext('2d'), sig: null });
  }
  // Adan's desk (boss rounds and the title)
  deskGroup = new THREE.Group();
  const dk = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; deskGroup.add(o); return o; };
  dk(new THREE.BoxGeometry(1.35, 0.06, 0.62), mat('#a77d4f', { paper: 2 }), 0, 0.6, 0);
  dk(new THREE.BoxGeometry(1.25, 0.56, 0.5), mat('#8d6640', { paper: 2 }), 0, 0.3, 0.02);
  dk(new THREE.BoxGeometry(0.56, 0.4, 0.05), mat('#2b2f36'), -0.32, 0.88, -0.12);
  deskGroup.userData.screen = dk(new THREE.PlaneGeometry(0.48, 0.32), glow(0.5, 0.75, 1.1), -0.32, 0.88, -0.094);
  dk(new THREE.BoxGeometry(0.2, 0.06, 0.14), mat('#e5e5e0'), 0.32, 0.66, 0.08);
  deskGroup.position.set(wx(S.DESK.x - 6), H_SERVER, wz(S.DESK.y + 78));
  deskGroup.visible = false; scene.add(deskGroup);
  // hallway sheen: a soft highlight that drifts along the floor
  const sc = document.createElement('canvas'); sc.width = 256; sc.height = 8;
  const sg = sc.getContext('2d'), sgr = sg.createLinearGradient(0, 0, 256, 0);
  sgr.addColorStop(0, 'rgba(255,255,255,0)'); sgr.addColorStop(0.5, 'rgba(255,248,230,.5)'); sgr.addColorStop(1, 'rgba(255,255,255,0)');
  sg.fillStyle = sgr; sg.fillRect(0, 0, 256, 8);
  sheen = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(sc), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, clippingPlanes: CLIP }));
  sheen.position.set(0, 0.004, wz(510)); sheen.rotation.y = 0; scene.add(sheen);
  // lights
  scene.add(new THREE.HemisphereLight('#c9dcff', '#5a4632', 1.15));
  key = new THREE.DirectionalLight('#ffe0b5', 2.3);
  key.position.set(-4.5, 11, 7.5); key.target.position.set(0.5, 0, -0.3); scene.add(key.target);
  key.castShadow = hq;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -8.5, right: 8.5, top: 6.5, bottom: -6.5, near: 1, far: 32 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025; key.shadow.radius = 4;
  scene.add(key);
  const fill = new THREE.DirectionalLight('#9ec4ff', 0.55); fill.position.set(7, 4, -4); scene.add(fill);
  const warm = new THREE.PointLight('#ffb070', 5, 9, 1.6); warm.position.set(0, 1.5, -2.6); scene.add(warm);
  renderer.shadowMap.enabled = hq;
  buildFx();
}

// ------------------------------------------------------------------ cut-out cards
const PLANE = new THREE.PlaneGeometry(1, 1); PLANE.translate(0, 0.5, 0);
const texEntries = {};
function borderize(src, sw, sh, maxH) {
  const s = Math.min(1, maxH / sh), w = Math.max(2, Math.round(sw * s)), h = Math.max(2, Math.round(sh * s)), p = Math.max(3, Math.round(h * 0.028));
  const cv = document.createElement('canvas'); cv.width = w + p * 2; cv.height = h + p * 2;
  const g = cv.getContext('2d');
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g.drawImage(src, p + Math.cos(a) * p, p + Math.sin(a) * p, w, h); }
  g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fbf6ea'; g.fillRect(0, 0, cv.width, cv.height);
  g.globalCompositeOperation = 'source-over'; g.drawImage(src, p, p, w, h);
  return { cv, w, h, p };
}
function entry(key, src, sw, sh, ax, ay, maxH) {
  let E = texEntries[key];
  if (E) return E;
  const b = borderize(src, sw, sh, maxH || 360), tex = canvasTex(b.cv);
  const front = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
  const grey = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: '#6f6f6f' });
  const back = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: '#4a3b2b' });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
  if (/^(hz|pk|en)\|/.test(key)) [front, grey, back, depth].forEach((m) => { m.clippingPlanes = CLIP; m.clipShadows = true; });
  E = texEntries[key] = {
    front, grey, back, depth, aspect: b.cv.width / b.cv.height, hScale: (b.h + b.p * 2) / b.h,
    ax: (ax * b.w + b.p) / (b.w + b.p * 2), ay: (ay * b.h + b.p) / (b.h + b.p * 2)
  };
  return E;
}
function spriteE(name) {
  const m = A.MAN[name], im = A.imgs[name];
  if (!m || !im || !im.naturalWidth) return null;
  const E = entry('sp|' + name, im, m[0], m[1], m[2], m[3]);
  if (m[4] && !E.hatFix) { E.hScale *= m[1] / m[4]; E.hatFix = true; } // Santa-hat canvas is taller: keep the figure's size
  return E;
}
// a paper name tag for the title cast ("SHIV", "ADAN"): a small sign card that stands in front of the character
function nameTagE(txt, bg, ink) {
  if (texEntries['nt|' + txt + bg]) return texEntries['nt|' + txt + bg]; // perf: draw each tag once, not every frame
  const cv = document.createElement('canvas'); cv.width = 300; cv.height = 110;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.roundRect ? g.roundRect(4, 4, 292, 102, 18) : g.rect(4, 4, 292, 102); g.fill();
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.35)'; g.stroke();
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; let fs = 64; g.font = '900 ' + fs + 'px "Arial Black",Impact,sans-serif';
  while (g.measureText(txt).width > 264 && fs > 20) { fs -= 2; g.font = '900 ' + fs + 'px "Arial Black",Impact,sans-serif'; } // long names (MONEY BAGS) shrink to fit
  g.fillText(txt, 150, 60);
  return entry('nt|' + txt + bg, cv, cv.width, cv.height, 0.5, 1.0, 110);
}
function paintedE(pc) { return pc ? entry(pc.key, pc.canvas, pc.canvas.width, pc.canvas.height, pc.ax, pc.ay, 300) : null; }

class Card {
  constructor() {
    this.g = new THREE.Group(); this.g.rotation.order = 'YXZ';
    this.front = new THREE.Mesh(PLANE); this.front.castShadow = true;
    this.back = new THREE.Mesh(PLANE);
    this.g.add(this.back); this.g.add(this.front);
    this.born = clock; this.E = null;
  }
  set(E, hw, flip, grey) {
    if (!E) { this.g.visible = false; return this; }
    this.g.visible = true;
    const th = hw * E.hScale, tw = th * E.aspect, f = flip ? -1 : 1;
    if (this.E !== E || this.grey !== grey) { this.front.material = grey ? E.grey : E.front; this.front.customDepthMaterial = E.depth; this.back.material = E.back; this.E = E; this.grey = grey; }
    this.front.scale.set(tw * f, th, 1); this.back.scale.set(tw * f, th, 1);
    const ox = -(E.ax - 0.5) * tw * f, oy = -(1 - E.ay) * th;
    this.front.position.set(ox, oy, 0); this.back.position.set(ox + 0.016, oy - 0.014, -0.014);
    return this;
  }
  at(x, y, z, pop) {
    this.g.position.set(x, y, z); this.g.rotation.y = camAz;
    const a = Math.min(1, (pop == null ? clock - this.born : pop) / 0.2);
    this.g.rotation.x = a >= 1 ? 0 : -(1 - easeBack(a)) * Math.PI / 2;
    this.g.rotation.z = 0;
    return this;
  }
}
function easeBack(t) { const c = 1.7; t -= 1; return 1 + (c + 1) * t * t * t + c * t * t; }
const pools = {};
function card(pool, id) {
  const P = pools[pool] || (pools[pool] = { m: new Map(), seen: new Set() });
  let c = P.m.get(id);
  if (!c) { c = new Card(); P.m.set(id, c); scene.add(c.g); }
  P.seen.add(id);
  return c;
}
function sweep(pool) {
  const P = pools[pool]; if (!P) return;
  for (const [id, c] of P.m) if (!P.seen.has(id)) { scene.remove(c.g); P.m.delete(id); }
  P.seen.clear();
}
function sweepAll(except) { Object.keys(pools).forEach((k) => { if (k !== except) { pools[k].seen.clear(); sweep(k); } }); }

// ------------------------------------------------------------------ effects: confetti, spit wads, shockwave rings
let conf, confP = [], wads, rings = [], antic = 0, screamQueued = null;
const CONF_C = ['#e8862a', '#2a6fd6', '#f5c842', '#3aa6a0', '#d9472b', '#ffffff'];
const dummy = new THREE.Object3D();
function buildFx() {
  conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.075, 0.05), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 240);
  conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage); conf.frustumCulled = false;
  for (let i = 0; i < 240; i++) { dummy.scale.setScalar(0); dummy.updateMatrix(); conf.setMatrixAt(i, dummy.matrix); conf.setColorAt(i, new THREE.Color('#fff')); }
  scene.add(conf);
  wads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), mat('#f7f4ec'), 80);
  wads.castShadow = true; wads.frustumCulled = false; scene.add(wads);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false; scene.add(m); rings.push({ m, t: 9, d: 1, r: 1 });
  }
}
function burstConf(x, y, z, n, cols, spread, up) {
  for (let i = 0; i < n; i++) {
    if (confP.length >= 240) confP.shift();
    const a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random()) * (spread || 1.4);
    confP.push({ p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(Math.cos(a) * sp, (up || 2.6) + Math.random() * 1.6, Math.sin(a) * sp * 0.7),
      r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), vr: (Math.random() - 0.5) * 16, life: 0, max: 1.6 + Math.random() * 1.2,
      col: new THREE.Color(cols[i % cols.length]), g: 0 });
  }
}
function ring(x, z, r, col, d, y) {
  const R0 = rings.find((q) => q.t >= q.d) || rings[0];
  Object.assign(R0, { t: 0, d: d || 0.5, r });
  R0.m.material.color.set(col); R0.m.position.set(x, (y || H_SERVER) + 0.03, z); R0.m.visible = true;
}
function shake(a) { if (R.opts.reduced) return; shakeA = Math.max(shakeA, a); shakeT = 0.35; }
R3.onEvent = function (e, s) {
  if (!built) return;
  switch (e.type) {
    case 'closed': burstConf(wx(e.x), H_PATH + 0.45, wz(e.y), e.big ? 16 : 9, CONF_C, 1.2, 2.4); shake(0.012); break;
    case 'splash': burstConf(wx(e.x), H_PATH + 0.3, wz(e.y), 14, CONF_C, 1.6, 2); ring(wx(e.x), wz(e.y), (e.r || 60) * SC, '#ffffff', 0.35); shake(0.02); break;
    case 'pulse': ring(wx(e.x), wz(e.y), (e.r || 90) * SC, '#7cc8ff', 0.6); break;
    case 'build': case 'upgrade': { const Pd = S.PADS[e.pad]; if (Pd) burstConf(wx(Pd.x), H_SERVER + 0.6, wz(Pd.y + 18), 12, ['#f5c842', '#ffffff'], 1, 2.2); break; }
    case 'leak': burstConf(wx(S.CORE.x), H_SERVER + 0.9, wz(S.CORE.y), 12, ['#555', '#777', '#999'], 1, 1.5); shake(0.045); break;
    case 'shivHit': shake(0.055); break;
    case 'mbLand': if (e.inView) shake(e.first ? 0.09 : 0.03); break; // the beam lands him: strong on the first arrival, light after (off with reduced motion)
    case 'mistake': shake(0.11); break;
    case 'scream': antic = R.opts.reduced ? 0 : 0.15; screamQueued = true; break;
    case 'roundWon': burstConf(wx(S.DESK.x), 1.3, wz(S.DESK.y + 60), 24, ['#f5c842', '#2a6fd6', '#ffffff'], 1.6, 3); break;
    case 'bossDefeated': for (let i = 0; i < 4; i++) burstConf(-4.5 + i * 3, 1.6, -1.6, 20, CONF_C, 2, 3); break;
    case 'zipLand': burstConf(wx(e.x), 0.12, wz(e.y + 6), 14, ['#e9dcc0', '#b9a37c', '#4aa3ff'], 0.9, 1.6); shake(0.015); break;
    case 'pickup': burstConf(wx(e.x), 0.4, wz(e.y), 8, ['#f5c842', '#ffffff'], 0.8, 2); break;
  }
};
function updateFx(dt, s) {
  if (antic > 0) { antic -= dt; }
  if (screamQueued && antic <= 0) {
    screamQueued = null;
    const Pd = S.PADS[S.NANDO_PAD];
    ring(wx(Pd.x), wz(Pd.y + 18), 9, '#ffffff', 0.75); ring(wx(Pd.x), wz(Pd.y + 18), 5, '#ffb35c', 0.55);
    for (let i = 0; i < 8; i++) burstConf(-6 + i * 1.7, 2.4, -2.2 + Math.random() * 1.5, 8, ['#ffffff', '#fbf3dc'], 1, 0.4);
    shake(0.08);
  }
  for (let i = confP.length - 1; i >= 0; i--) {
    const q = confP[i]; q.life += dt;
    if (q.life >= q.max) { confP.splice(i, 1); continue; }
    const gy = groundY(q.p.z / SC + 400) + 0.01;
    if (q.p.y > gy) {
      q.v.y -= 6.5 * dt; q.v.x *= 0.985; q.v.z *= 0.985;
      if (q.v.y < -1.2) q.v.y = -1.2 + Math.sin(q.life * 9) * 0.3; // flutter
      q.p.addScaledVector(q.v, dt); q.r.x += q.vr * dt; q.r.y += q.vr * 0.7 * dt;
    } else { q.p.y = gy; q.r.set(-Math.PI / 2, q.r.y, 0); }
  }
  for (let i = 0; i < 240; i++) {
    const q = confP[i];
    if (q) { dummy.position.copy(q.p); dummy.rotation.copy(q.r); dummy.scale.setScalar(Math.min(1, (q.max - q.life) * 3)); conf.setColorAt(i, q.col); }
    else dummy.scale.setScalar(0);
    dummy.updateMatrix(); conf.setMatrixAt(i, dummy.matrix);
  }
  conf.instanceMatrix.needsUpdate = true; if (conf.instanceColor) conf.instanceColor.needsUpdate = true;
  for (const r of rings) {
    if (r.t >= r.d) { r.m.visible = false; continue; }
    r.t += dt; const f = Math.min(1, r.t / r.d);
    r.m.scale.setScalar(0.15 + f * r.r); r.m.material.opacity = (1 - f) * 0.85;
  }
  // goat-spit paper wads (and the Two-Step code cards) arc to their targets
  let n = 0;
  if (s) for (const p of s.projectiles) {
    if (n >= 80) break;
    const ph = p.age != null ? Math.sin(Math.min(1, p.age / 0.4) * Math.PI) * 0.3 : 0.15;
    dummy.position.set(wx(p.x), H_SERVER + 0.55 + ph, wz(p.y + 40)); // sim y carries the 2D lift; +40 puts the shot on the pad's line dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(p.kind === 'spit' ? 1 : 1.4); dummy.updateMatrix(); wads.setMatrixAt(n++, dummy.matrix);
  }
  for (let i = n; i < 80; i++) { dummy.scale.setScalar(0); dummy.updateMatrix(); wads.setMatrixAt(i, dummy.matrix); }
  wads.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------------ per-frame ambient animation
let blinkT = 0;
function ambient(dt, now) {
  blinkT -= dt;
  if (blinkT <= 0) {
    blinkT = 0.22;
    const c = new THREE.Color();
    for (let i = 0; i < bulbs.count; i++) {
      const on = R.opts.reduced || Math.floor(now * 2 + i * 0.7) % 3 !== 0, b = BULB_C[i % 5];
      c.setRGB(on ? b[0] : 0.12, on ? b[1] : 0.12, on ? b[2] : 0.12); bulbs.setColorAt(i, c);
    }
    bulbs.instanceColor.needsUpdate = true;
    for (let i = 0; i < leds.count; i++) {
      const s = ledState[i], on = (Math.sin(now * (2 + s * 9) + s * 40) > -0.3);
      if (s < 0.6) c.setRGB(on ? 0.3 : 0.05, on ? 2.6 : 0.2, on ? 0.6 : 0.05); else if (s < 0.85) c.setRGB(on ? 2.8 : 0.2, on ? 1.6 : 0.1, 0.1); else c.setRGB(0.3, 0.9, on ? 3 : 0.2);
      leds.setColorAt(i, c);
    }
    leds.instanceColor.needsUpdate = true;
  }
  const pos = snow.geometry.attributes.position.array, win = snow.userData.win;
  for (let i = 0; i < 90; i++) {
    const w = win[i % 3], f = ((now * 0.12 + i * 0.137) % 1);
    pos[i * 3] = w - 0.36 + ((i * 0.618) % 1) * 0.72 + Math.sin(now + i) * 0.02; pos[i * 3 + 1] = 1.17 - f * 0.38; pos[i * 3 + 2] = snow.userData.z;
  }
  snow.geometry.attributes.position.needsUpdate = true;
  snow.visible = R.opts.winter && !hallOn; bulbs.visible = R.opts.winter && !hallOn; // HALL PASS: the server-row lights stay off
  sheen.position.x = R.opts.reduced ? 0 : ((now * 1.1) % 18) - 9;
}

// ------------------------------------------------------------------ game frame
const KH = { copy: 64, chair: 54, unplug: 70, forty: 72, spoof: 66, replyall: 66, mini: 38, phish: 40 };
function drawShiv(s, now) {
  const sh = s.shiv, x = S.shivX(s);
  let z, jump = 0, name = 'shiv_idle', sy = 1;
  const hopF = sh.hop ? Math.min(1, sh.hop.t / sh.hop.dur) : 0;
  if (sh.hop) {
    z = S.ROW_Y[sh.hop.fr] + (S.ROW_Y[sh.hop.tr] - S.ROW_Y[sh.hop.fr]) * hopF;
    jump = sh.hop.slide ? 0 : sh.hop.zip ? Math.sin(hopF * Math.PI) * 0.1 : Math.sin(hopF * Math.PI) * 0.28;
    name = 'shiv_walk_' + (Math.floor(hopF * 3.99) % 4);
    if (!R.opts.reduced) sy = hopF < 0.15 ? 0.86 : 1.07;
  } else z = S.ROW_Y[sh.row];
  if (sh.stunT > 0) name = 'shiv_stunned';
  else if (!sh.hop && sh.streak >= 6) name = Math.floor(now * 2) % 2 ? 'shiv_cheer' : 'shiv_idle';
  // card height SHIV_CARD_H draws him exactly as wide as his hitbox (2 x sim SHIV_HALF = 56 px; tools/hitbox_test.js)
  const g = groundY(z + 1), c = card('shiv', 'shiv').set(spriteE(name), SHIV_CARD_H * sy, sh.face < 0 && name.indexOf('walk') >= 0, false);
  c.at(wx(x), g + jump, wz(z + 12), 1);
  if (sh.stunT > 0) c.g.rotation.z = Math.sin(now * 14) * 0.15;
  else if (s.hall && s.hall.fixT > 0) { c.g.rotation.z = Math.sin(now * 32) * 0.07; c.g.position.y += Math.abs(Math.sin(now * 16)) * 0.05; }
  shivFoot.scale.x = 2 * S.SHIV_HALF * SC; shivFoot.position.set(wx(x), g + 0.008, wz(z + 12));
  if (sh.carry) {
    const ic = card('shiv', 'carry').set(paintedE(R.paintItem(sh.carry.item)), 0.42, false, false);
    ic.at(wx(x), g + jump + SHIV_CARD_H * 0.85 + Math.sin(now * 5) * 0.03, wz(z + 12), 1);
  }
}
function drawTowers(s, now) {
  for (let i = 0; i < 9; i++) {
    const t = s.towers[i]; if (!t) { padRings[i].visible = true; pedestals[i].visible = false; continue; }
    padRings[i].visible = false; pedestals[i].visible = true;
    teamRings[i].material.opacity = 0.6 + Math.sin(now * 3 + i) * 0.25;
    const Pd = S.PADS[i];
    let E, h;
    if (t.kind === 'goat' && t.nando) {
      let n = t.fireT < 0.22 ? 'goatnando_spit' : (Math.sin(now * 2.6 + i) > 0.55 ? 'goatnando_chew' : 'goatnando_idle');
      if (antic > 0 || (screamHold > 0)) n = 'goatnando_scream';
      E = spriteE(n); h = 0.9 * CARDK;
    } else if (t.kind === 'tyrus') { E = spriteE(now % 6 < 1.2 ? 'tyrus_fix' : 'tyrus_idle'); h = 0.84 * CARDK; }
    else { const pc = R.paintTower(t, i); E = paintedE(pc); h = pc.h * SC * CARDK; }
    const c = card('tw', i + ':' + t.id).set(E, h, false, t.unplugged || t.darkT > 0 || t.jamT > 0 || t.paper > 0);
    c.at(wx(Pd.x), H_SERVER + 0.05 + PED_H, wz(Pd.y + 18), t.popT);
    if (t.nando && antic > 0) c.g.rotation.x = -0.25;
    // build-2d OVERDRIVE: a hot tower shivers, a jammed one rocks
    c.g.rotation.z = t.heat > 0 ? Math.sin(now * 45 + i) * 0.05 * Math.min(1, t.heat / 50) : (t.jamT > 0 || t.paper > 0) ? Math.sin(now * 9 + i) * 0.08 : 0;
  }
}
let screamHold = 0;
function drawEnemies(s, now) {
  for (const e of s.enemies) {
    if (!e.alive || e.d < -60) continue;
    const moving = e.stunT <= 0 && e.holdT <= 0;
    const fr = e.type === 'phish' || e.type === 'chair' ? 0 : (moving ? Math.floor((now * (e.type === 'mini' ? 10 : 6) + (e.wob || 0)) % 4) : 0);
    const pc = R.paintEnemy(e, fr);
    const c = card('en', e.id).set(paintedE(pc), pc.h * SC * CARDK, false, false);
    const bob = e.type === 'phish' ? 0.25 + Math.sin(now * 14 + (e.wob || 0)) * 0.04 : 0;
    c.at(wx(e.x), H_PATH + bob, wz(e.y));
    // red team ring under every enemy and a chevron on the ground in front pointing where it is walking
    const rk = enemyMarks(e.id), ahead = S.posAt(e.d + 12), back = S.posAt(e.d - 12), ang = Math.atan2(-(ahead.y - back.y), ahead.x - back.x);
    const big = e.type === 'forty' || e.type === 'unplug' ? 1.3 : e.type === 'phish' || e.type === 'mini' ? 0.75 : 1;
    rk.ring.position.set(wx(e.x), H_PATH + 0.006, wz(e.y)); rk.ring.scale.setScalar(big);
    rk.arrow.position.set(wx(e.x) + Math.cos(ang) * 0.36 * big, H_PATH + 0.008, wz(e.y) - Math.sin(ang) * 0.36 * big); rk.arrow.rotation.y = ang;
    if (e.lean > 0 || e.flash > 0) c.g.rotation.x = -0.12;
    if (e.stunT > 0) c.g.rotation.z = Math.sin(now * 10 + e.id) * 0.1;
  }
}
const enMarks = new Map(), enSeen = new Set();
function enemyMarks(id) {
  let m = enMarks.get(id);
  if (!m) { m = { ring: new THREE.Mesh(enRingGeo, enRingMat), arrow: new THREE.Mesh(enArrowGeo, enArrowMat) }; m.ring.renderOrder = 2; m.arrow.renderOrder = 2; scene.add(m.ring); scene.add(m.arrow); enMarks.set(id, m); }
  enSeen.add(id);
  return m;
}
function sweepMarks() {
  for (const [id, m] of enMarks) if (!enSeen.has(id)) { scene.remove(m.ring); scene.remove(m.arrow); enMarks.delete(id); }
  enSeen.clear();
}
// hallway hazards: low-poly paper models (models3d.js) whose length and footprint equal the sim hitbox
const hzModels = new Map(), hzSeen = new Set();
function hazardModel(h) {
  let m = hzModels.get(h.id);
  if (!m) { m = buildHazard(THREE, h.kind, h.dir, h.variant || 0, hzMat, hzLabel); scene.add(m); hzModels.set(h.id, m); }
  hzSeen.add(h.id);
  return m;
}
function sweepHazards() {
  // perf: free each departed hazard's geometry (materials/labels are shared caches: keep them). Without this every
  // kid group / cart / buffer that walked off leaked its meshes, and the GC pauses showed up as frame jitter.
  for (const [id, m] of hzModels) if (!hzSeen.has(id)) { scene.remove(m); m.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); hzModels.delete(id); }
  hzSeen.clear();
}
function drawHall(s, now) {
  const frozen = s.freezeT > 0;
  for (const h of s.hazards) {
    const m = hazardModel(h), body = m.userData.body, t = frozen ? 0 : now;
    m.position.set(wx(h.x), 0, wz(h.y + 12));
    if (s.mode === 'hall') m.visible = Math.abs(wx(h.x) - camBase.tx) < 9.5; // side-scroll: only what is near the view
    if (h.kind === 'ball' && body.userData.ball) { body.userData.ball.position.y = 0.16 + Math.abs(Math.sin(t * 7 + h.id)) * 0.35; body.userData.ball.rotation.z = -t * 8 * h.dir; }
    body.position.y = (h.kind === 'cart' || h.kind === 'question' || h.kind === 'kids' || h.kind === 'tuba' || h.kind === 'lunch' || h.kind === 'mascot') ? Math.abs(Math.sin(t * 9 + h.id)) * 0.025 : h.kind === 'buffer' ? Math.abs(Math.sin(t * 40)) * 0.006 : h.kind === 'card' ? Math.sin(t * 6 + h.id) * 0.03 : 0;
    // build-2d walk cycle: every walking person swings both legs from the hip and bobs (models3d person(): userData.walk)
    const WK = m.userData.walkers;
    if (WK) for (const p of WK) { const k = p.userData.walk, a = Math.sin(t * (p.userData.phone ? 7 : 11) + k.phase); k.legs[0].rotation.z = a * 0.6; k.legs[1].rotation.z = -a * 0.6; p.position.y = k.y0 + Math.abs(a) * 0.03; }
    if (h.kind === 'chain') body.children.forEach((e) => { if (e.userData.bob != null) e.position.y = 0.32 + Math.sin(t * 8 + e.userData.bob) * 0.03; });
    if (h.kind === 'adan') {
      // Adan rides his chair: his card is as wide as the chair (and the hitbox)
      const E = spriteE('adan_boss_idle'), L = HAZ_LEN.adan * SC;
      if (E) card('hz', 'adan' + h.id).set(E, L / (E.aspect * E.hScale), h.dir > 0, false).at(wx(h.x), 0.27, wz(h.y + 12), 1);
    }
  }
  if (s.mode === 'hall') { drawChaser(s, now); drawBossRoom(s, now); drawMoneyBagsHall(s, now); }
  sweepHazards();
  for (const p of s.pickups) {
    const pc = p.kind === 'coffee' || p.kind === 'brew' ? R.paintItem('coffee') : p.kind === 'treat' ? R.paintTreat() : R.paintPickup(p.kind === 'stack' ? 'stub' : p.kind);
    card('pk', 'p' + p.col + ':' + p.row + ':' + p.kind).set(paintedE(pc), pc.h * SC * CARDK, false, false).at(wx(S.cellX(p.col)), groundY(S.ROW_Y[p.row]) + 0.05 + Math.sin(now * 4 + p.col) * 0.04, wz(S.ROW_Y[p.row] + 8));
  }
  for (const d of s.drops) {
    if (!(d.t > 2 || Math.floor(d.t * 3) % 2)) continue;
    const pc = R.paintItem(d.carry.item);
    card('pk', 'd' + d.col + ':' + d.row).set(paintedE(pc), 0.4, false, false).at(wx(S.cellX(d.col)), groundY(S.ROW_Y[d.row]), wz(S.ROW_Y[d.row] + 8), 1);
  }
  const b = s.boss;
  if (b && b.usb) {
    const pc = R.paintItem('usb'), u = b.usb;
    const c = card('pk', 'usb' + b.roundId).set(paintedE(pc), 0.42, false, false).at(wx(u.x), groundY(S.ROW_Y[u.row]) + 0.08 + Math.abs(Math.sin(now * 5)) * 0.05, wz(S.ROW_Y[u.row] + 8));
    c.g.rotation.z = Math.sin(now * 3) * 0.15;
  }
  if (b && b.note) {
    const pc = R.paintItem('sticky'), n = b.note;
    const c = card('pk', 'note').set(paintedE(pc), 0.45, false, false).at(wx(n.x), groundY(S.ROW_Y[n.row]) + 0.35 + Math.sin(now * 3) * 0.05, wz(S.ROW_Y[n.row]), 1);
    c.g.rotation.z = Math.sin(now * 2.2) * 0.4;
  }
}
// ------------------------------------------------------------------ HALL PASS: the school hallway diorama
function setHall(on) {
  if (!schoolGroup || hallOn === on) return;
  hallOn = on;
  schoolGroup.visible = on;
  serverObjs.forEach((o) => { o.visible = !on; });
  baseObjs.forEach((o) => { o.visible = !on; });
  shelfMeshes.forEach((o) => { o.visible = !on; });
  jackLamps.forEach((o) => { o.visible = !on; }); cables.forEach((o) => { o.visible = !on; });
  if (on) shelfCards.forEach((sc) => { sc.card.visible = false; });
}
let hallOn = null;
function plate(txt, w, h, bg, ink, px) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = Math.round(256 * h / w);
  const g = cv.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = ink; g.font = '900 ' + (px || 64) + 'px "Arial Black",Impact,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 128, cv.height / 2 + 2);
  return new THREE.MeshBasicMaterial({ map: canvasTex(cv), toneMapped: false });
}
function buildSchool() {
  const skip = new Set(); Object.keys(pools).forEach((k) => pools[k].m.forEach((c) => skip.add(c.g))); hzModels.forEach((m) => skip.add(m));
  // everything that sits on the server row (racks, lights, pads, sign, rack instances): judged by its world bounds
  const bb = new THREE.Box3();
  serverObjs = scene.children.filter((o) => {
    if (o.isLight || skip.has(o) || o === deskGroup || o.position.y < -0.3 || baseObjs.indexOf(o) >= 0) return false;
    bb.setFromObject(o); if (bb.isEmpty()) return o.position.z < wz(318);
    return bb.max.z < wz(330) && bb.max.x - bb.min.x < 12.9;
  });
  const g = new THREE.Group(); schoolGroup = g; scene.add(g);
  // the lit ticket tile (the wing itself is built per level by buildWing)
  ticketTile = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.6, toneMapped: false }));
  g.add(ticketTile);
  // HALL PASS ticket beacon: a bouncing red "FIX ME!" pin above the ticket door and a pulsing glow frame around it
  // (pure decoration, positioned in drawSchool from the sim's ticket; hidden when Settings "Show hints" is off)
  beacon = new THREE.Group();
  const bm = new THREE.MeshBasicMaterial({ color: '#ff3b30', toneMapped: false });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.46, 4).rotateX(Math.PI), bm); cone.position.y = 0.23;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.34, 0.17), bm); shaft.position.y = 0.63;
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.26), plate('FIX ME!', 0.9, 0.26, '#ffd23f', '#b0262a', 64)); tag.position.y = 0.98;
  beacon.add(cone, shaft, tag); beacon.userData.tag = tag; g.add(beacon);
  glowMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false });
  // hollow frames (bars in FRONT of the neighbours' lockers, so the glow is never hidden): far door 0.62 x 1.0, near door 0.56 x 0.22
  const frame = (w, h, th, d) => { const f = new THREE.Group(); [[0, h / 2 + th / 2, w + 2 * th, th], [-(w / 2 + th / 2), 0, th, h], [w / 2 + th / 2, 0, th, h], [0, -(h / 2 + th / 2), w + 2 * th, th]].forEach((b) => { const m = new THREE.Mesh(new THREE.BoxGeometry(b[2], b[3], d), glowMat); m.position.set(b[0], b[1], 0); f.add(m); }); return f; };
  glowFar = frame(0.62, 1.0, 0.09, 0.03); glowNear = frame(0.56, 0.22, 0.06, 0.03);
  g.add(glowFar, glowNear);
  g.visible = false;
}
// ------------------------------------------------------------------ HALL PASS side-scroll: one WING per level
// Each level is a wing S.boardCols(s) columns long (sim HALL.WING_COLS). The wing is rebuilt when the level changes, in one
// of six themes (sim HALL_WINGS order); after six levels the themes repeat on the next floor with a hue shift.
const WING_THEMES = [
  { wall: '#eee4cc', stripe: '#2f5a99', stripe2: '#f5c842', lock: ['#2f5a99', '#3f6fb5'], door: '#b98a55', plate: '#1f3a66', floor: '#ffffff',
    posters: ['GO TEAM', 'READ!', 'BE KIND'], signs: ['ROOM', 'MATH', 'ENGLISH'] },
  { wall: '#e2eee6', stripe: '#2e8b57', stripe2: '#f2f2f2', lock: ['#3c8f6a', '#4fa37c'], door: '#7fb3c4', plate: '#1d5a40', floor: '#eef8f2',
    posters: ['LAB SAFETY', 'GOGGLES ON', 'H He Li Be'], signs: ['LAB', 'CHEM', 'BIO'] },
  { wall: '#f2e4f0', stripe: '#7a3fa0', stripe2: '#f5c842', lock: ['#8a4fb0', '#a066c4'], door: '#b5523b', plate: '#4a2366', floor: '#fbf1f6',
    posters: ['BAND', 'ART SHOW', 'PRACTICE!'], signs: ['BAND', 'ART', 'CHOIR'] },
  { wall: '#f0e2d8', stripe: '#b0262a', stripe2: '#ffffff', lock: ['#b0262a', '#c94040'], door: '#8a6a4a', plate: '#6a1418', floor: '#fff4ea',
    posters: ['GO TEAM!', 'HUSTLE', 'NO DUNKING'], signs: ['GYM', 'LOCKER RM', 'COACH'] },
  { wall: '#f6ead0', stripe: '#e07b22', stripe2: '#3c9a5f', lock: ['#e0902a', '#d9a63a'], door: '#a8734a', plate: '#7a3a0a', floor: '#fff6e0',
    posters: ['TODAY: PIZZA', 'TACO TUESDAY', 'WASH HANDS'], signs: ['KITCHEN', 'LUNCH', 'MILK'] },
  { wall: '#e9dfcf', stripe: '#5a3e2b', stripe2: '#c8a24a', lock: null, door: '#6b4a2e', plate: '#3a2618', floor: '#f4eee4',
    posters: ['QUIET PLEASE', 'SHHH...', 'FRONT OFFICE'], signs: ['LIBRARY', 'OFFICE', 'NURSE'] }
];
let wingGroup = null, wingLevel = -1, exitParts = null, camLevel = -1, bossParts = null, giftMesh = null, giftRing = null;
const HALL_LEAD = 0.9; // camera look-ahead in Shiv's travel direction (world units)
function disposeWing(o) {
  const seen = new Set();
  o.traverse((m) => {
    if (m.geometry) m.geometry.dispose();
    (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => {
      if (seen.has(x) || !x.userData.own) return; seen.add(x);
      if (x.userData.ownMap && x.map) x.map.dispose();
      x.dispose();
    });
  });
}
function fitPx(txt, base) { return Math.max(18, Math.min(base, Math.floor(330 / Math.max(1, txt.length)))); }
function buildWing(s) {
  if (wingGroup) { schoolGroup.remove(wingGroup); disposeWing(wingGroup); }
  const H = s.hall, WG = S.hallWing(H.level), TH = WING_THEMES[WG.theme], cols = S.boardCols(s), ww = S.boardW(s);
  wingLevel = H.level; snowMeshes = [];
  const g = new THREE.Group(); wingGroup = g; schoolGroup.add(g);
  const tint = (hex) => { const c = new THREE.Color(hex); if (WG.cycle) c.offsetHSL(0.11 * WG.cycle, 0.05, -0.03 * Math.min(2, WG.cycle)); return c; };
  const own = new Map();
  const M = (hex, o) => { const k = hex + JSON.stringify(o || {}); if (!own.has(k)) { const m = mat(hex, o).clone(); m.color = tint(hex); m.userData.own = true; own.set(k, m); } return own.get(k); };
  const P = (txt, w, h, bg, ink, px) => { const m = plate(txt, w, h, bg, ink, px); m.userData.own = true; m.userData.ownMap = true; return m; };
  const add = (geo, m, x, y, z, cast) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = !!cast; o.receiveShadow = true; g.add(o); return o; };
  let seed = 17 + H.level * 31; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const x0 = wx(0), x1 = wx(ww), L = x1 - x0, cx = (x0 + x1) / 2;
  // floors: the table slab, the recessed hallway (the board's painted lanes, repeated along the wing), the aisle and the
  // near-side strips, and the classroom floor behind the wall
  add(new RoundedBoxGeometry(L + 0.4, 0.38, 7.05, 3, 0.09), M('#b8925f', { paper: 2 }), cx, -0.19, -0.05, true);
  const ft = boardTex.clone(); ft.needsUpdate = true; ft.wrapS = THREE.RepeatWrapping; ft.repeat.set(cols / 20, 260 / 720); ft.offset.set(0, 1 - 640 / 720);
  const fm = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.42, color: tint(TH.floor) }); fm.userData.own = true; fm.userData.ownMap = true;
  add(new THREE.PlaneGeometry(L, 2.6).rotateX(-Math.PI / 2), fm, cx, 0.002, wz(510));
  const lino = M('#ddd3bb', { paper: 3 }), wallM = M(TH.wall, { paper: 2 }), wood = M('#6b4a2e', { paper: 2 }), doorM = M(TH.door, { paper: 2 });
  add(new THREE.BoxGeometry(L, H_AISLE, 0.6), M('#7c7e86', { paper: 2 }), cx, H_AISLE / 2, wz(350), true);
  add(new THREE.PlaneGeometry(L, 0.58).rotateX(-Math.PI / 2), lino, cx, H_AISLE + 0.004, wz(350));
  add(new THREE.BoxGeometry(L, H_CLOSET, 0.8), M('#a47f50', { paper: 3 }), cx, H_CLOSET / 2, wz(680), true);
  add(new THREE.PlaneGeometry(L, 0.74).rotateX(-Math.PI / 2), lino, cx, H_CLOSET + 0.004, wz(681));
  add(new THREE.BoxGeometry(L, 0.1, 3.0), lino, cx, 0.05, wz(150));
  const glass = new THREE.MeshStandardMaterial({ color: '#bfe0f0', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.75 }); glass.userData.own = true;
  const caseGlass = new THREE.MeshStandardMaterial({ color: '#dff2fb', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false }); caseGlass.userData.own = true;
  // the back wall (full length), the stripe, the upper wall, wall-mounted ceiling lights, clocks
  const wallZ = wz(312);
  add(new THREE.BoxGeometry(L, 1.45, 0.12), wallM, cx, 0.72, wallZ - 0.06, true);
  add(new THREE.BoxGeometry(L, 1.5, 0.12), wallM, cx, 2.2, wallZ - 0.06, false);
  add(new THREE.BoxGeometry(L, 0.1, 0.02), M(TH.stripe, { paper: 2 }), cx, 1.52, wallZ + 0.01);
  add(new THREE.BoxGeometry(L, 0.04, 0.02), M(TH.stripe2, { paper: 2 }), cx, 1.45, wallZ + 0.01);
  add(new THREE.BoxGeometry(L, 0.07, 0.03), wood, cx, 0.035, wallZ + 0.01);
  const lampM = new THREE.MeshBasicMaterial({ color: '#fffbe8', toneMapped: false }); lampM.userData.own = true;
  for (let x = x0 + 0.7; x <= x1 - 0.3; x += 1.9) {
    add(new THREE.BoxGeometry(0.95, 0.06, 0.16), M('#c8ccd2'), x, 1.78, wallZ + 0.08);
    add(new THREE.BoxGeometry(0.88, 0.035, 0.12), lampM, x, 1.745, wallZ + 0.09);
  }
  for (let x = x0 + 6.45; x < x1 - 2; x += 11) {
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 20).rotateX(Math.PI / 2), M('#ffffff'), x, 1.27, wallZ + 0.02);
    add(new THREE.BoxGeometry(0.015, 0.09, 0.01), M('#2a2622'), x, 1.3, wallZ + 0.04);
    add(new THREE.BoxGeometry(0.07, 0.015, 0.01), M('#2a2622'), x + 0.03, 1.27, wallZ + 0.04);
  }
  // the wing's name painted on the upper wall, near the start
  add(new THREE.PlaneGeometry(2.4, 0.3), P(WG.name.split(' - ')[0], 2.4, 0.3, TH.stripe, '#fffaf0', fitPx(WG.name.split(' - ')[0], 46)), x0 + 2.2, 1.27, wallZ + 0.02);
  const doors = S.hallDoors(cols), NC = ['#fffaf0', '#f5c842', '#9ad0f0', '#f0a0b0', '#a8e0a0'];
  function caseAt(x) { // a glass display case; returns the centre the theme's exhibit goes in
    add(new THREE.BoxGeometry(1.15, 0.85, 0.04), wood, x, 0.43, wallZ + 0.02, true); // back
    add(new THREE.BoxGeometry(1.15, 0.1, 0.28), wood, x, 0.05, wallZ + 0.14, true); // base
    add(new THREE.BoxGeometry(1.15, 0.06, 0.28), wood, x, 0.83, wallZ + 0.14, true); // top
    [-1, 1].forEach((k) => add(new THREE.BoxGeometry(0.04, 0.85, 0.28), wood, x + k * 0.555, 0.43, wallZ + 0.14, true));
    add(new THREE.PlaneGeometry(1.07, 0.72), caseGlass, x, 0.44, wallZ + 0.285);
    return { x, y: 0.12, z: wallZ + 0.15 };
  }
  function exhibit(c) { // the theme's prop in the case: procedural, cheap
    const t = WG.theme;
    if (t === 0) { for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.05, 0.03, 0.18, 8), M('#d9b03a', { rough: 0.3 }), c.x - 0.4 + i * 0.2, 0.5 + (i % 2) * 0.22, c.z, true); }
    if (t === 1) { // the science-fair volcano on its cart (it lives here)
      add(new THREE.BoxGeometry(0.62, 0.05, 0.18), M('#8a8f98'), c.x, 0.2, c.z, true);
      add(new THREE.ConeGeometry(0.2, 0.32, 10), M('#7a5034', { paper: 2 }), c.x, 0.39, c.z, true);
      add(new THREE.CylinderGeometry(0.05, 0.07, 0.04, 10), new THREE.MeshBasicMaterial({ color: '#ff5a1f', toneMapped: false }), c.x, 0.56, c.z);
      add(new THREE.PlaneGeometry(0.62, 0.12), P('SCIENCE FAIR', 0.62, 0.12, '#fffaf0', '#2e8b57', 34), c.x, 0.76, c.z + 0.12);
    }
    if (t === 2) { // a bass drum and cymbals
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 18).rotateX(Math.PI / 2), M('#f2f2f2'), c.x - 0.15, 0.33, c.z, true);
      add(new THREE.CylinderGeometry(0.205, 0.205, 0.03, 18).rotateX(Math.PI / 2), M('#b0262a'), c.x - 0.15, 0.33, c.z + 0.07);
      for (let i = 0; i < 2; i++) add(new THREE.CylinderGeometry(0.12, 0.12, 0.012, 16), M('#d9b03a', { rough: 0.25 }), c.x + 0.25, 0.42 + i * 0.16, c.z, true);
    }
    if (t === 3) { for (let i = 0; i < 3; i++) add(new THREE.SphereGeometry(0.11, 14, 10), M('#e0782a'), c.x - 0.3 + i * 0.3, 0.23 + (i % 2) * 0.28, c.z, true); }
    if (t === 4) { for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.42, 0.025, 0.2), M(i % 2 ? '#3c9a5f' : '#e0902a'), c.x, 0.15 + i * 0.05, c.z, true); add(new THREE.PlaneGeometry(0.5, 0.12), P('LUNCH', 0.5, 0.12, '#fffaf0', '#e07b22', 44), c.x, 0.74, c.z + 0.12); }
    if (t === 5) { // the robot vacuum's charging dock
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 20), M('#2a2d33', { rough: 0.4 }), c.x, 0.2, c.z, true);
      add(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 10), new THREE.MeshBasicMaterial({ color: '#3cff8a', toneMapped: false }), c.x, 0.245, c.z + 0.1);
      add(new THREE.PlaneGeometry(0.62, 0.12), P('ROBO-VAC', 0.62, 0.12, '#fffaf0', '#3a2618', 40), c.x, 0.74, c.z + 0.12);
    }
  }
  for (let c = 0; c < cols; c++) {
    const x = wx(S.cellX(c));
    if (H.boss && c === H.boss.col) {
      // the Superintendent's printer stands in this doorway (bossParts: animated by drawBossRoom)
    } else if (doors.indexOf(c) >= 0) {
      add(new THREE.BoxGeometry(0.62, 1.0, 0.05), wood, x, 0.5, wallZ + 0.02, true);
      add(new THREE.BoxGeometry(0.52, 0.94, 0.04), doorM, x, 0.47, wallZ + 0.05, true);
      add(new THREE.PlaneGeometry(0.16, 0.3), glass, x + 0.1, 0.68, wallZ + 0.075);
      add(new THREE.BoxGeometry(0.04, 0.04, 0.06), M('#d9b03a'), x - 0.18, 0.46, wallZ + 0.09);
      add(new THREE.PlaneGeometry(0.34, 0.13), P(String(100 + c * 2), 0.34, 0.13, TH.plate, '#fffaf0', 80), x, 1.1, wallZ + 0.02);
      if (WG.theme === 1) add(new THREE.PlaneGeometry(0.12, 0.12), P('!', 0.12, 0.12, '#f5c842', '#2a2622', 150), x - 0.05, 0.75, wallZ + 0.075); // lab hazard placard
      const sg = TH.signs[(c / 3) % TH.signs.length];
      if (c % 2 === 0) add(new THREE.PlaneGeometry(0.5, 0.11), P(sg, 0.5, 0.11, '#fffaf0', TH.plate, fitPx(sg, 52)), x, 1.25, wallZ + 0.02);
    } else if (c === 1) {
      exhibit(caseAt((wx(S.cellX(0)) + wx(S.cellX(1))) / 2));
    } else if (c === 0) {
      // (the case spans columns 0-1)
    } else if (c % 12 === 7 && c < cols - 6) {
      exhibit(caseAt(x));
    } else if (c >= cols - 3) {
      // the run-up to the NEXT WING doors: a plain wall with an arrow sign
      if (c === cols - 2) add(new THREE.PlaneGeometry(0.9, 0.2), P('NEXT WING >>', 0.9, 0.2, '#3c9a5f', '#fffaf0', 30), x, 1.0, wallZ + 0.02);
    } else if (c % 12 === 10 && WG.theme !== 5) { // water fountain
      add(new THREE.BoxGeometry(0.4, 0.12, 0.3), M('#b8bcc4', { rough: 0.3 }), x, 0.62, wallZ + 0.15, true);
      add(new THREE.BoxGeometry(0.12, 0.55, 0.12), M('#9aa0a8'), x, 0.3, wallZ + 0.06, true);
    } else if (!TH.lock) { // library: bookshelves with coloured spines
      add(new THREE.BoxGeometry(0.62, 1.0, 0.2), wood, x, 0.5, wallZ + 0.1, true);
      const BK = ['#b0262a', '#2f5a99', '#3c9a5f', '#d9b03a', '#7a3fa0', '#e0782a'];
      for (let sh = 0; sh < 3; sh++) for (let b = 0; b < 4; b++) add(new THREE.BoxGeometry(0.11, 0.22, 0.04), M(BK[(c + sh * 2 + b) % BK.length]), x - 0.2 + b * 0.135, 0.22 + sh * 0.3, wallZ + 0.205);
    } else {
      for (let k = 0; k < 2; k++) {
        const lx = x + (k - 0.5) * 0.31;
        add(new THREE.BoxGeometry(0.29, 0.98, 0.1), M(TH.lock[(c + k) % 2], { paper: 2 }), lx, 0.49, wallZ + 0.05, true);
        for (let v = 0; v < 3; v++) add(new THREE.BoxGeometry(0.14, 0.012, 0.01), M('#1d2f4f'), lx, 0.86 - v * 0.03, wallZ + 0.105);
        add(new THREE.BoxGeometry(0.03, 0.08, 0.02), M('#c8ccd2'), lx + 0.1, 0.5, wallZ + 0.11);
      }
    }
    if (c % 9 === 4 && c < cols - 5) { // a bulletin board / poster with the theme's words and paper notes
      const pt = TH.posters[Math.floor(c / 9) % TH.posters.length];
      add(new THREE.BoxGeometry(1.1, 0.34, 0.03), M('#b88a55', { paper: 3 }), x + 0.32, 1.22, wallZ + 0.01);
      add(new THREE.PlaneGeometry(0.62, 0.18), P(pt, 0.62, 0.18, '#fffaf0', TH.stripe, fitPx(pt, 48)), x + 0.1, 1.22, wallZ + 0.03);
      for (let i = 0; i < 2; i++) add(new THREE.PlaneGeometry(0.15, 0.17), M(NC[(c + i) % NC.length]), x + 0.58 + i * 0.2, 1.22 + (i ? 0.03 : -0.03), wallZ + 0.03);
    }
  }
  // theme floor touches on the safe strips
  if (WG.theme === 2) for (let i = 0; i < 26; i++) { const sp = add(new THREE.CircleGeometry(0.05 + rnd() * 0.07, 10).rotateX(-Math.PI / 2), M(['#e23a2a', '#2f7bff', '#f5c842', '#3c9a5f', '#a066c4'][i % 5]), x0 + 0.5 + rnd() * (L - 1), (i % 2 ? H_AISLE : H_CLOSET) + 0.006, i % 2 ? wz(350) + (rnd() - 0.5) * 0.4 : wz(681) + (rnd() - 0.5) * 0.5); sp.castShadow = false; }
  if (WG.theme === 3) add(new THREE.PlaneGeometry(L, 0.05).rotateX(-Math.PI / 2), M('#b0262a'), cx, H_CLOSET + 0.006, wz(660));
  if (WG.theme === 5) add(new THREE.PlaneGeometry(L - 1, 0.42).rotateX(-Math.PI / 2), M('#7a2a2a', { paper: 3 }), cx, H_CLOSET + 0.006, wz(684));
  if (WG.theme === 4) for (let x = x0 + 0.32; x < x1; x += 0.64) add(new THREE.PlaneGeometry(0.3, 0.56).rotateX(-Math.PI / 2), M('#e9e2d0'), x, H_AISLE + 0.006, wz(350));
  // the near side: a low cut-away wall with the other classrooms' doors (low, so it never hides Shiv)
  const fz = wz(724);
  add(new THREE.BoxGeometry(L, 0.2, 0.08), wallM, cx, H_CLOSET + 0.1, fz, true);
  doors.forEach((c) => {
    const x = wx(S.cellX(c));
    add(new THREE.BoxGeometry(0.56, 0.22, 0.09), doorM, x, H_CLOSET + 0.11, fz + 0.01, true);
    add(new THREE.PlaneGeometry(0.3, 0.11), P(String(101 + c * 2), 0.3, 0.11, TH.plate, '#fffaf0', 80), x, H_CLOSET + 0.13, fz + 0.06);
  });
  // the wing's two ends. Left: where Shiv came in (no way back; traffic comes out of its dark doorway). Right: the NEXT WING
  // double doors, locked until the last ticket is fixed (sim exit lock), then lit green.
  const dark = new THREE.MeshBasicMaterial({ color: '#141a22' }); dark.userData.own = true;
  const d0 = wz(384), d1 = wz(636), z0 = wallZ - 0.12, z1 = fz + 0.12, zc = (z0 + z1) / 2, zl = z1 - z0;
  const prev = H.level > 1 ? S.hallWing(H.level - 1).name.split(' - ')[0] : 'FRONT DOOR';
  [-1, 1].forEach((sd) => {
    const ex = sd < 0 ? x0 - 0.07 : x1 + 0.07;
    add(new THREE.BoxGeometry(0.12, 2.95, zl), wallM, ex, 1.47, zc, false);
    const door = add(new THREE.PlaneGeometry(d1 - d0, 1.15), dark, ex - sd * 0.065, 0.575, (d0 + d1) / 2);
    door.rotation.y = -sd * Math.PI / 2;
    const frame = add(new THREE.BoxGeometry(0.04, 0.1, d1 - d0 + 0.16), wood, ex - sd * 0.07, 1.2, (d0 + d1) / 2); frame.castShadow = false;
    const txt = sd < 0 ? prev : 'NEXT WING >>';
    const sign = add(new THREE.PlaneGeometry(1.3, 0.22), P(txt, 1.3, 0.22, sd < 0 ? TH.stripe : '#3c9a5f', '#fffaf0', fitPx(txt, 40)), ex - sd * 0.07, 1.42, (d0 + d1) / 2);
    sign.rotation.y = -sd * Math.PI / 2;
  });
  // the exit: two door leaves across the whole end (they swing open when lit), a LOCKED / OPEN plate, floor arrows on both
  // safe rows of the last column (where walking in takes Shiv through)
  const lockM = new THREE.MeshStandardMaterial({ color: '#4a5a52', roughness: 0.6 }); lockM.userData.own = true;
  const leaves = [], ez = [wz(330), wz(720)], ex1 = x1 - 0.04;
  for (let i = 0; i < 2; i++) {
    const piv = new THREE.Group(); piv.position.set(ex1, 0, i ? ez[1] : ez[0]); g.add(piv);
    const lf = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.3, (ez[1] - ez[0]) / 2 - 0.02), lockM); lf.position.set(0, 0.65, (i ? -1 : 1) * ((ez[1] - ez[0]) / 4)); lf.castShadow = true; piv.add(lf);
    leaves.push(piv);
  }
  const bud = !!(H.mb && H.mb.budget), plLock = add(new THREE.PlaneGeometry(bud ? 1.15 : 0.7, 0.18), P(bud ? 'NOT IN THE BUDGET' : 'LOCKED', bud ? 1.15 : 0.7, 0.18, '#b0262a', '#fffaf0', bud ? 30 : 44), x1 - 0.09, 1.0, (ez[0] + ez[1]) / 2); plLock.rotation.y = -Math.PI / 2;
  const plOpen = add(new THREE.PlaneGeometry(0.7, 0.18), P('OPEN', 0.7, 0.18, '#3c9a5f', '#fffaf0', 50), x1 - 0.09, 1.0, (ez[0] + ez[1]) / 2); plOpen.rotation.y = -Math.PI / 2;
  const glowM = new THREE.MeshBasicMaterial({ color: '#7dffa8', transparent: true, opacity: 0.0, toneMapped: false, side: THREE.DoubleSide }); glowM.userData.own = true;
  const glowP = add(new THREE.PlaneGeometry(ez[1] - ez[0], 1.4), glowM, x1 - 0.005, 0.7, (ez[0] + ez[1]) / 2); glowP.rotation.y = -Math.PI / 2;
  const arrows = [0, 5].map((r) => { const a = add(new THREE.PlaneGeometry(0.56, 0.4).rotateX(-Math.PI / 2), P('>>', 0.56, 0.4, '#3c9a5f', '#fffaf0', 150), wx(S.cellX(cols - 1)), groundY(S.ROW_Y[r]) + 0.014, wz(S.ROW_Y[r] + 10)); a.material.transparent = true; return a; });
  exitParts = { leaves, plLock, plOpen, glowM, arrows };

  // ---- the Superintendent's office (hall-boss): a rug, the printer on its table, and him, seen only from BEHIND:
  // a big chair back, shoulders, the back of his head, one arm out pointing at the jammed printer. No face, ever.
  bossParts = null;
  if (H.boss) {
    const B = H.boss, px = wx(S.cellX(B.col)) + 0.2, sx = wx(B.superX), top = H_AISLE, zc = wz(350) - 0.12;
    const MB = (hex) => { const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false }); m.userData.own = true; return m; };
    add(new THREE.PlaneGeometry(2.7, 0.52).rotateX(-Math.PI / 2), M('#7a2a2e', { paper: 2 }), (px + sx) / 2 + 0.1, top + 0.006, wz(350));
    add(new THREE.PlaneGeometry(2.5, 0.44).rotateX(-Math.PI / 2), M('#a8484c', { paper: 2 }), (px + sx) / 2 + 0.1, top + 0.009, wz(350));
    add(new THREE.PlaneGeometry(2.4, 0.26), P(S.hallWing(H.level).name, 2.4, 0.26, '#1f2f55', '#f5c842', 36), px - 0.45, 1.22, wallZ + 0.03);
    // printer on a table against the wall
    add(new THREE.BoxGeometry(1.05, 0.06, 0.3), wood, px, top + 0.46, wallZ + 0.19, true);
    [-0.46, 0.46].forEach((k) => add(new THREE.BoxGeometry(0.06, 0.46, 0.06), wood, px + k, top + 0.23, wallZ + 0.19, true));
    add(new THREE.BoxGeometry(0.9, 0.36, 0.26), M('#d9dce2', { paper: 2 }), px, top + 0.67, wallZ + 0.19, true);
    add(new THREE.BoxGeometry(0.9, 0.05, 0.28), M('#9aa0aa'), px, top + 0.87, wallZ + 0.19, true);
    add(new THREE.BoxGeometry(0.62, 0.02, 0.16), M('#ffffff'), px - 0.06, top + 0.9, wallZ + 0.27); // input tray
    add(new THREE.BoxGeometry(0.62, 0.025, 0.14), M('#c9ccd3'), px, top + 0.55, wallZ + 0.36); // output tray
    add(new THREE.BoxGeometry(0.2, 0.1, 0.02), M('#23262c'), px + 0.28, top + 0.74, wallZ + 0.33); // panel
    const light = add(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 12).rotateX(Math.PI / 2), MB('#ff4a3a'), px + 0.2, top + 0.74, wallZ + 0.345);
    const lcdTx = ['PAPER JAM', 'NO TONER', 'OFFLINE', 'PRINTING'], lcdBg = ['#b0262a', '#c46a12', '#2a6fd6', '#2e8b57'];
    const lcd = lcdTx.map((tx, i) => { const m = add(new THREE.PlaneGeometry(0.17, 0.065), P(tx, 0.17, 0.065, lcdBg[i], '#ffffff', 52), px + 0.31, top + 0.745, wallZ + 0.332); m.visible = false; return m; });
    const jam = new THREE.Group(); jam.position.set(px - 0.12, top + 0.95, wallZ + 0.2); g.add(jam); // crumpled page sticking out of the top
    [[0, 0.12, 0.08, 0.16], [0.1, 0.07, -0.2, 0.2], [-0.08, 0.09, 0.3, 0.12]].forEach((q) => { const sh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.26), M('#fffdf6', { paper: 3 })); sh.position.set(q[0], q[1] / 2, 0); sh.rotation.set(q[2], q[3], q[2] * 0.6); jam.add(sh); });
    const toner = add(new THREE.BoxGeometry(0.18, 0.12, 0.12), M('#2a2d33'), px - 0.3, top + 0.67, wallZ + 0.4, true); // the toner drawer, pulled out
    add(new THREE.BoxGeometry(0.06, 0.1, 0.1), M('#d9472b'), px - 0.3, top + 0.72, wallZ + 0.42);
    const sheet = add(new THREE.BoxGeometry(0.46, 0.012, 0.34), M('#ffffff'), px, top + 0.57, wallZ + 0.44); sheet.visible = false; // the page that prints
    const sheetTx = add(new THREE.PlaneGeometry(0.4, 0.16).rotateX(-Math.PI / 2), P('THANK YOU', 0.4, 0.16, '#fffdf6', '#2a2d33', 40), px, top + 0.58, wallZ + 0.44); sheetTx.visible = false;
    // him: from behind. chair, then shoulders, head, arm
    const cz = zc + 0.02, leather = M('#262a33', { paper: 2 }), suit = M('#1d2b4e', { paper: 2 });
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 14), M('#15171c'), sx, top + 0.04, cz, true);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 8), M('#8a8f98'), sx, top + 0.21, cz, true);
    add(new THREE.BoxGeometry(0.66, 0.09, 0.5), leather, sx, top + 0.4, cz - 0.02, true);
    const back = add(new RoundedBoxGeometry(0.74, 0.86, 0.13, 3, 0.05), leather, sx, top + 0.8, cz + 0.2, true);
    add(new THREE.BoxGeometry(0.5, 0.42, 0.012), M('#343a46'), sx, top + 0.9, cz + 0.27); // tufted panel
    [-1, 1].forEach((k) => { add(new THREE.BoxGeometry(0.09, 0.06, 0.4), leather, sx + k * 0.36, top + 0.62, cz - 0.02, true); add(new THREE.BoxGeometry(0.05, 0.22, 0.05), leather, sx + k * 0.36, top + 0.5, cz - 0.02); });
    add(new THREE.BoxGeometry(0.98, 0.26, 0.3), suit, sx, top + 1.28, cz + 0.02, true); // shoulders
    add(new THREE.BoxGeometry(0.86, 0.3, 0.26), suit, sx, top + 1.1, cz + 0.02, true); // upper back above the chair
    add(new THREE.BoxGeometry(0.2, 0.08, 0.2), M('#f3f3f3'), sx, top + 1.46, cz + 0.03); // collar
    add(new THREE.SphereGeometry(0.2, 16, 12), M('#3b3a3f', { paper: 2 }), sx, top + 1.65, cz + 0.02, true); // back of the head
    [-1, 1].forEach((k) => add(new THREE.SphereGeometry(0.045, 8, 6), M('#c99a7a'), sx + k * 0.2, top + 1.62, cz + 0.02)); // ears
    const arm = new THREE.Group(); arm.position.set(sx - 0.46, top + 1.3, cz + 0.08); g.add(arm); // his left arm (screen left): out toward the printer
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.45, 10).rotateZ(Math.PI / 2), suit); up.position.set(-0.22, 0, 0); up.castShadow = true; arm.add(up);
    const fo = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.06, 0.34, 10).rotateZ(Math.PI / 2), suit); fo.position.set(-0.56, -0.02, 0); arm.add(fo);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M('#c99a7a')); hand.position.set(-0.76, -0.03, 0); arm.add(hand);
    const fing = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.2, 8).rotateZ(Math.PI / 2), M('#c99a7a')); fing.position.set(-0.88, -0.03, 0); arm.add(fing);
    const rarm = add(new THREE.CylinderGeometry(0.07, 0.065, 0.55, 10).rotateZ(Math.PI / 2), suit, sx + 0.52, top + 0.7, cz + 0.05, true); rarm.rotation.z = 0.25; // the other arm, on the armrest
    arm.rotation.z = -0.14;
    bossParts = { light, lcd, jam, toner, sheet, sheetTx, arm, fing };
  }
  // winter skin: paper snowflakes along the wall
  for (let x = x0 + 0.3; x < x1; x += 0.88) snowMeshes.push(add(new THREE.CircleGeometry(0.06 + (Math.round(x * 7) % 3) * 0.02, 6), M('#ffffff'), x, 1.3 + (Math.round(x * 5) % 3) * 0.05, wallZ + 0.02));
}
function drawExit(s, now) {
  if (!exitParts) return;
  const H = s.hall, open = H.exitOpen || H.phase === 'clear', E = exitParts;
  const k = open ? (H.phase === 'clear' ? 1 : 0.75) : 0;
  E.leaves.forEach((p, i) => { const tgt = (i ? -1 : 1) * k * 1.25; /* swing out, into the next wing */ p.rotation.y += (tgt - p.rotation.y) * 0.12; });
  E.plLock.visible = !open; E.plOpen.visible = open;
  E.glowM.opacity = open ? 0.35 + 0.2 * Math.abs(Math.sin(now * 4)) : 0;
  E.arrows.forEach((a) => { a.visible = open; a.material.opacity = 0.55 + 0.45 * Math.abs(Math.sin(now * 5)); });
}
function drawChaser(s, now) {
  const H = s.hall;
  // Adan's chase: his card on his chair, rolling after Shiv
  const C = H.chaser;
  if (C && C.x > -30 && C.x < S.boardW(s) + 30) {
    const y = S.chaserY(C), h = { id: 'chaser', kind: 'chaser', dir: C.dir, variant: 0 };
    const m = hazardModel(h); m.position.set(wx(C.x), groundY(y), wz(y + 12)); m.scale.x = C.dir >= 0 ? 1 : -1;
    const E = spriteE(H.cardT > 0 ? 'adan_boss_click' : 'adan_boss_idle'), L = HAZ_LEN.chaser * SC;
    if (E) card('hz', 'chaserAdan').set(E, L / (E.aspect * E.hScale), C.dir > 0, false).at(wx(C.x), groundY(y) + 0.27 + (C.dash ? Math.abs(Math.sin(now * 20)) * 0.05 : 0), wz(y + 12), 1);
  }
}

// hall-boss: animate the printer by stage, the pointing arm, Adan on his chair, the gift card in the air and the floor ring
function drawBossRoom(s, now) {
  const H = s.hall, B = H.boss, P = bossParts;
  if (!B || !P || wingLevel !== H.level) { if (giftMesh) giftMesh.visible = false; if (giftRing) giftRing.visible = false; return; }
  const st = B.printed ? 3 : Math.min(2, H.done), blink = Math.sin(now * (B.printed ? 3 : 9)) > 0;
  P.lcd.forEach((m, i) => { m.visible = i === st; });
  P.jam.visible = !B.printed && st === 0; P.toner.visible = st === 1;
  P.light.material.color.set(B.printed ? '#3cff8a' : st === 0 ? (blink ? '#ff4a3a' : '#5a1a14') : st === 1 ? (blink ? '#ffb02a' : '#5a3a10') : (blink ? '#4aa3ff' : '#12305a'));
  P.sheet.visible = P.sheetTx.visible = B.printed; if (B.printed) { const k = Math.min(1, B.printT / 1.2); P.sheet.position.z = wz(312) + 0.44 + 0.22 * k; P.sheetTx.position.z = P.sheet.position.z; }
  P.arm.rotation.z = -0.14 + (B.printed ? 0.5 : Math.sin(now * 5) * 0.04); P.fing.rotation.z = Math.sin(now * 10) * (B.printed ? 0 : 0.08);
  // Adan on his office chair, on the near safe row
  const A = B.adan, y = S.ROW_Y[5], h = { id: 'bossAdan', kind: 'chaser', dir: A.dir, variant: 0 };
  const m = hazardModel(h); m.position.set(wx(A.x), groundY(y), wz(y + 12)); m.scale.x = A.dir >= 0 ? 1 : -1;
  const pose = A.wind > 0 ? 'adan_boss_click' : (A.mode === 'give' && !A.moving ? 'adan_boss_laugh' : 'adan_boss_idle'), E = spriteE(pose), L = HAZ_LEN.chaser * SC;
  if (E) card('hz', 'bossAdanCard').set(E, L / (E.aspect * E.hScale), A.dir > 0, false).at(wx(A.x), groundY(y) + 0.27 + (A.wind > 0 ? Math.abs(Math.sin(now * 24)) * 0.03 : 0), wz(y + 12), 1);
  // the gift card and its landing ring
  if (!giftMesh) {
    const gm = new THREE.MeshBasicMaterial({ map: canvasTex((() => { const cv = document.createElement('canvas'); cv.width = 128; cv.height = 80; const g = cv.getContext('2d'); g.fillStyle = '#fffdf6'; g.fillRect(0, 0, 128, 80); g.fillStyle = '#d9472b'; g.fillRect(0, 0, 128, 22); g.fillStyle = '#2a2622'; g.font = '900 22px Arial Black,Impact,sans-serif'; g.textAlign = 'center'; g.fillText('GIFT', 64, 54); g.fillText('CARD', 64, 74); g.strokeStyle = '#2a2622'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 74); return cv; })()), toneMapped: false, side: THREE.DoubleSide });
    giftMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.29), gm); giftMesh.renderOrder = 6; schoolGroup.add(giftMesh);
    giftRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.8, toneMapped: false, side: THREE.DoubleSide })); giftRing.renderOrder = 5; schoolGroup.add(giftRing);
  }
  const tg = A.wind > 0 ? A.tgt : (B.card ? { col: B.card.tcol, row: B.card.trow } : null);
  giftRing.visible = !!tg;
  if (tg) { const ty = S.ROW_Y[tg.row]; giftRing.position.set(wx(S.cellX(tg.col)), groundY(ty) + 0.02, wz(ty + 10)); const k = A.wind > 0 ? 1 + (1 - A.wind / S.HALL.BOSS_WIND) * -0.3 : 0.7; giftRing.scale.set(k, 1, k); giftRing.material.opacity = A.wind > 0 ? 0.45 + 0.4 * Math.abs(Math.sin(now * 16)) : 0.95; }
  giftMesh.visible = !!B.card;
  if (B.card) {
    const c = B.card, f = Math.min(1, c.t / c.dur), ty = S.ROW_Y[c.trow], x0 = wx(c.fx), x1 = wx(S.cellX(c.tcol)), z0 = wz(y + 12), z1 = wz(ty + 10);
    giftMesh.position.set(x0 + (x1 - x0) * f, groundY(y) + 0.5 + (groundY(ty) + 0.25 - groundY(y) - 0.5) * f + Math.sin(f * Math.PI) * 0.9, z0 + (z1 - z0) * f);
    giftMesh.rotation.set(-0.5 + f * 4, 0, f * 9);
  }
}

// ---- MONEY BAGS in the hall (phase 1): five money trees on the far wall, the UFO that beams him in/out, him, the red "$" ring, the bill in
// the air, floor cash, and the bills above Adan while he counts. Pure drawing from s.hall.mb (the sim decides everything).
let mbRing = null, mbDollar = null, mbCashRings = [], mbPool = [], mbStar = null, mbCutM = null;
let mbPoolG = [], mbGlyphs = {};
function mbGlyph(ch, fill, stroke) { // "!" (red ring: hurts) and "$" (green ring: money)
  if (!mbGlyphs[ch]) { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = fill; g.font = '900 104px "Arial Black",Impact,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = stroke; g.strokeText(ch, 64, 70); g.fillText(ch, 64, 70); mbGlyphs[ch] = canvasTex(cv); }
  return mbGlyphs[ch];
}
function mbPoolGet(i, green) { // red ring + "!" = dodge it (office stuff); green ring + "$" = grab it (money)
  const arr = green ? mbPoolG : mbPool;
  if (!arr[i]) {
    const mkM = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, toneMapped: false, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.46, 32).rotateX(-Math.PI / 2), mkM(green ? '#1fbf55' : '#ff2a1e', 0.9)), disc = new THREE.Mesh(new THREE.CircleGeometry(0.3, 32).rotateX(-Math.PI / 2), mkM(green ? '#3cdc6a' : '#ff3b30', 0.28));
    const dol = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: green ? mbGlyph('$', '#3cdc6a', '#0c5a24') : mbGlyph('!', '#ff3b30', '#7a1a10'), transparent: true, toneMapped: false, depthWrite: false, depthTest: false }));
    ring.renderOrder = disc.renderOrder = 8; dol.renderOrder = 9; schoolGroup.add(ring); schoolGroup.add(disc); schoolGroup.add(dol); arr[i] = { ring: ring, disc: disc, dol: dol };
  }
  return arr[i];
}
function drawMoneyBagsHall(s, now) {
  const H = s.hall, M = H.mb;
  if (!mbRing) {
    mbRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.8, toneMapped: false, side: THREE.DoubleSide, depthWrite: false })); mbRing.renderOrder = 5;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    g.fillStyle = '#ff3b30'; g.font = '900 104px "Arial Black",Impact,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = '#7a1a10'; g.strokeText('$', 64, 70); g.fillText('$', 64, 70);
    mbDollar = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(cv), transparent: true, toneMapped: false, depthWrite: false })); mbDollar.renderOrder = 6;
    schoolGroup.add(mbRing); schoolGroup.add(mbDollar);
    for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.29, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3cdc6a', transparent: true, opacity: 0.85, toneMapped: false, side: THREE.DoubleSide, depthWrite: false })); r.renderOrder = 5; r.visible = false; schoolGroup.add(r); mbCashRings.push(r); }
  }
  if (!M || wingLevel !== H.level) { mbRing.visible = mbDollar.visible = false; mbCashRings.forEach((r) => { r.visible = false; }); mbPool.concat(mbPoolG).forEach((q) => { q.ring.visible = q.disc.visible = q.dol.visible = false; }); if (mbStar) mbStar.visible = false; if (mbCutM) mbCutM.visible = false; return; } // (the global pool sweep in R3.draw removes the cards)
  const K = SHIV_CARD_H / 1.055, rowY = S.ROW_Y[0], gy = groundY(rowY), zT = wz(rowY + 2), HOLD = S.HALL.MB_ADAN_COUNT;
  // the trees (every wing but the boss's): bills, ornaments, a star. Level 1 has a "BACK IN 5 MIN" sign on the first one; rush levels hang the meeting sign
  M.trees.forEach((col, i) => {
    const x = wx(S.cellX(col));
    card('mbp', 'tree' + i).set(spriteE('prop_moneytree'), 1.5 * K, false, false).at(x, gy, zT, 1);
    const txt = M.budget ? 'BUDGET FREEZE' : M.meeting ? 'IN A BUDGET MEETING' : (H.level === 1 && i === 0 ? 'BACK IN 5 MIN' : null);
    if (txt) card('mbp', 'sign' + i).set(nameTagE(txt, '#fff3c2', '#7a1a10'), 0.62 * K, false, false).at(x, gy + 0.02, zT + 0.12, 1);
  });
  const A = M.act, sh = s.shiv, shx = S.shivX(s);
  let bx = 0, bz = zT + 0.12;
  if (A) {
    const tx = wx(S.cellX(A.col)), side = (A.col % 2 ? -1 : 1);
    bx = tx + 0.75; // beside the tree
    let mvLift = 0, mvTilt = 0, mvBob = 0, mvUfo = false;
    if (A.mv) { // relocating: a comic shuffle along the back wall (near trees) or carried by a short UFO hop (far trees)
      const m = A.mv, f = Math.min(1, m.t / m.dur), fx = wx(S.cellX(m.from)) + 0.75, tx2 = tx + 0.75;
      if (m.mode === 'ufo') { bx = fx + (tx2 - fx) * sm(0.25, 0.75, f); mvLift = 1.1 * K * (sm(0, 0.25, f) - sm(0.75, 1, f)); mvUfo = true; }
      else { bx = fx + (tx2 - fx) * (f * f * (3 - 2 * f)); mvBob = Math.abs(Math.sin(now * 17)) * 0.09; mvTilt = Math.sin(now * 17) * 0.1; }
    }
    const far = tx + side * 7, hereX = tx + 0.2, hereY = gy + 1.5 * K;
    let ufoX = null, ufoY = hereY, beam = 0, vis = 1;
    if (A.phase === 'beam' || (A.age < 2.8 && A.phase !== 'leave')) {
      const a = A.age;
      if (a < 0.9) { const u = sm(0, 0.9, a); ufoX = far + (hereX - far) * u; ufoY = hereY - 0.35 * (1 - u); }
      else if (a < 1.9) { ufoX = hereX; ufoY = hereY + Math.sin(a * 5) * 0.03; }
      else { const u = sm(1.9, 2.8, a); ufoX = hereX + (far - hereX) * u; ufoY = hereY - 0.2 * u; }
      beam = sm(0.7, 1.0, a) * (1 - sm(1.6, 1.9, a)); vis = sm(0.9, 1.7, a);
    } else if (A.phase === 'leave') {
      const a = A.leaveT;
      if (a < 0.5) { const u = sm(0, 0.5, a); ufoX = far + (hereX - far) * u; } else if (a < 1.1) ufoX = hereX; else { const u = sm(1.1, 1.6, a); ufoX = hereX + (far - hereX) * u; }
      beam = sm(0.4, 0.6, a) * (1 - sm(1.2, 1.4, a)); vis = 1 - sm(0.55, 1.3, a);
    }
    if (ufoX != null) {
      const u = card('mbp', 'ufo').set(spriteE('prop_ufo'), 0.7 * K, false, false).at(ufoX, ufoY, bz - 0.2, 1); u.g.rotation.z = Math.sin(now * 3) * 0.05;
      ufoBeam(bx, bz, beam, ufoY - 0.1, now, ufoX, bz - 0.2);
      if (beam > 0.05) for (let i = 0; i < 6; i++) {
        const an = now * 3 + i * 1.05, rr = 0.28 * beam, yy = gy + 0.1 + ((now * 0.7 + i / 6) % 1) * 1.6 * K;
        const c = card('mbp', 'sw' + i).set(spriteE('prop_bill'), 0.22 * K, false, false).at(bx + Math.cos(an) * rr, yy, bz + Math.sin(an) * rr, 1);
        c.g.rotation.z = an * 2; c.g.scale.setScalar(beam);
      }
    }
    if (vis > 0.02) {
      let pose = 'moneybags_idle';
      if (vis < 1 || mvUfo) pose = 'moneybags_grab';
      else if (M.panicT > 0) pose = 'moneybags_panic';
      else if (M.laughT > 0) pose = 'moneybags_laugh';
      else if (A.phase === 'wind') pose = 'moneybags_throw_wind';
      else if (M.air.length && M.air[0].t < 0.3) pose = 'moneybags_throw';
      const bob = (M.laughT > 0 ? Math.abs(Math.sin(now * 18)) * 0.05 : 0) + mvBob + mvLift;
      const sp = card('mbp', 'mb').set(spriteE(pose), 1.25 * K, shx > bx, false).at(bx, gy + bob + (1 - vis) * 0.6, bz, 1);
      if (vis < 1) { sp.g.scale.setScalar(0.25 + 0.75 * vis); sp.g.rotation.y += (1 - vis) * Math.PI * 4; } else sp.g.scale.setScalar(1);
      sp.g.rotation.z = mvTilt;
      if (mvUfo) { card('mbp', 'ufo').set(spriteE('prop_ufo'), 0.7 * K, false, false).at(bx, gy + mvLift + 1.45 * K, bz - 0.2, 1); ufoBeam(bx, bz, 0.8, gy + mvLift + 1.35 * K, now, bx, bz - 0.2); }
      const tg = card('mbp', 'tag').set(nameTagE(S.HALL.MB_NAME.toUpperCase(), '#c8102e', '#ffffff'), 0.36 * K, false, false).at(bx, gy + 1.42 * K + bob, bz + 0.05, 1); tg.g.scale.setScalar(0.4 + 0.6 * vis);
      if (A.phase === 'idle' && H.fixT > 0) { const w = card('mbp', 'wait').set(nameTagE('WAITING...', '#fff3c2', '#7a1a10'), 0.3 * K, false, false).at(bx, gy + 1.42 * K + 0.3, bz + 0.05, 1); void w; }
    }
  }
  // AUDIT MODE: Money Bags on foot along the safe rows (beamed in / out by the UFO)
  const Q = M.audit;
  if (Q) {
    const qy = S.chaserY(Q), qgy = groundY(qy), qx = wx(Q.x), qz = wz(qy + 12) + 0.06; let qvis = 1, qbeam = 0, qufo = null;
    if (Q.phase === 'beam') { const a = Q.age; qvis = sm(0.4, 1.1, a); qbeam = sm(0, 0.5, a) * (1 - sm(1.1, 1.4, a)); qufo = qx + 5 * (1 - sm(0, 0.5, a)) + 5 * sm(1.1, 1.4, a); }
    else if (Q.phase === 'leave') { const a = Q.leaveT; qvis = 1 - sm(0.5, 1.3, a); qbeam = sm(0.3, 0.6, a) * (1 - sm(1.2, 1.5, a)); qufo = qx + 5 * (1 - sm(0, 0.5, a)) + 5 * sm(1.2, 1.6, a); }
    if (qufo != null) { card('mbp', 'aufo').set(spriteE('prop_ufo'), 0.7 * K, false, false).at(qufo, qgy + 1.7 * K, qz - 0.2, 1); ufoBeam(qx, qz, qbeam, qgy + 1.6 * K, now, qufo, qz - 0.2); }
    if (qvis > 0.02) {
      const running = Q.phase === 'chase' && Q.wind <= 0 && !(Q.bump > 0);
      let qpose = 'moneybags_idle';
      if (Q.phase !== 'chase') qpose = 'moneybags_grab'; else if (Q.bump > 0) qpose = 'moneybags_panic'; else if (Q.wind > 0) qpose = 'moneybags_throw_wind'; else if (M.air.some((b) => b.fx != null && b.t < 0.3)) qpose = 'moneybags_throw'; else if (M.laughT > 0) qpose = 'moneybags_laugh';
      const qb = running ? Math.abs(Math.sin(now * 14)) * 0.07 : 0, sq = card('mbp', 'aud').set(spriteE(qpose), 1.25 * K, Q.dir > 0, false).at(qx, qgy + qb + (1 - qvis) * 0.6, qz, 1);
      sq.g.scale.setScalar(0.25 + 0.75 * qvis); sq.g.rotation.z = running ? Math.sin(now * 14) * 0.05 : 0;
      card('mbp', 'atag').set(nameTagE('AUDIT!', '#c8102e', '#ffffff'), 0.36 * K, false, false).at(qx, qgy + 1.42 * K + qb, qz + 0.05, 1);
    }
  }
  // the marked squares: RED "$" rings (big, bright, pulsing, drawn over the floor decals and Shiv's feet), a GOLD STAR + "CATCH!" for the golden PO, the budget cut lane line
  mbRing.visible = mbDollar.visible = false;
  mbPool.concat(mbPoolG).forEach((q) => { q.ring.visible = q.disc.visible = q.dol.visible = false; });
  const golds = M.marks.filter((m) => m.kind === 'gold'); let nRed = 0, nGreen = 0;
  M.marks.filter((m) => m.kind !== 'gold').slice(0, 6).forEach((mk) => {
    const green = mk.kind === 'bill', q = mbPoolGet(green ? nGreen++ : nRed++, green), ty = S.ROW_Y[mk.row], f = Math.min(1, (s.t - mk.t0) / Math.max(0.01, mk.dur - S.HALL.MB_FLIGHT));
    q.ring.position.set(wx(S.cellX(mk.col)), groundY(ty) + 0.04, wz(ty + 10)); q.disc.position.copy(q.ring.position); q.dol.position.copy(q.ring.position); q.dol.position.y += 0.005;
    const k = 1.25 - 0.3 * f, pul = 0.55 + 0.45 * Math.abs(Math.sin(now * (green ? 7 : f < 1 ? 14 : 22)));
    q.ring.scale.set(k, 1, k); q.disc.scale.set(k, 1, k); q.dol.scale.set(k * 0.9, 1, k * 0.9); q.ring.material.opacity = 0.55 + 0.45 * pul; q.disc.material.opacity = 0.18 + 0.2 * pul; q.dol.material.opacity = 1;
    q.ring.visible = q.disc.visible = q.dol.visible = true;
  });
  if (!mbStar) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'); g.translate(128, 132); g.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 52 : 118, an = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(an) * r, Math.sin(an) * r); } g.closePath();
    g.fillStyle = '#ffd23f'; g.fill(); g.lineWidth = 10; g.strokeStyle = '#8a5a00'; g.stroke(); g.fillStyle = '#fff6b0'; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
    mbStar = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(cv), transparent: true, toneMapped: false, depthWrite: false, depthTest: false })); mbStar.renderOrder = 8; schoolGroup.add(mbStar);
  }
  mbStar.visible = golds.length > 0;
  if (golds.length) {
    const mk = golds[0], ty = S.ROW_Y[mk.row], sp = 1 + 0.12 * Math.sin(now * 9);
    mbStar.position.set(wx(S.cellX(mk.col)), groundY(ty) + 0.05, wz(ty + 10)); mbStar.scale.set(sp, 1, sp); mbStar.rotation.y = Math.sin(now * 3) * 0.25;
    const lb = card('mbp', 'catch').set(nameTagE('CATCH!', '#f5c842', '#5a3a00'), 0.3 * K, false, false).at(mbStar.position.x, groundY(ty) + 0.75 + Math.abs(Math.sin(now * 6)) * 0.06, mbStar.position.z, 1); void lb;
  }
  if (!mbCutM) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 64; const g = cv.getContext('2d'); g.fillStyle = 'rgba(255,40,30,0.30)'; g.fillRect(0, 0, 512, 64);
    g.strokeStyle = '#ff2a1e'; g.lineWidth = 8; g.setLineDash([26, 16]); g.strokeRect(6, 8, 500, 48);
    mbCutM = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(cv), transparent: true, toneMapped: false, depthWrite: false, depthTest: false })); mbCutM.renderOrder = 7; schoolGroup.add(mbCutM);
  }
  mbCutM.visible = !!M.cut;
  if (M.cut) {
    const C = M.cut, ty = S.ROW_Y[C.row], x0 = wx(S.cellX(C.c0)) - 0.32, x1 = wx(S.cellX(C.c1)) + 0.32, cx = (x0 + x1) / 2;
    mbCutM.position.set(cx, groundY(ty) + 0.045, wz(ty + 10)); mbCutM.scale.set(x1 - x0, 1, 0.5); mbCutM.material.opacity = 0.65 + 0.35 * Math.abs(Math.sin(now * 8));
    card('mbp', 'cutlbl').set(nameTagE('BUDGET CUT', '#c8102e', '#ffffff'), 0.34 * K, false, false).at(cx, groundY(ty) + 0.55, wz(ty + 10), 1);
    card('mbp', 'cutl0').set(nameTagE('SNIP', '#fff3c2', '#7a1a10'), 0.24 * K, false, false).at(x0 + 0.2, groundY(ty) + 0.4, wz(ty + 10), 1);
    card('mbp', 'cutl1').set(nameTagE('SNIP', '#fff3c2', '#7a1a10'), 0.24 * K, false, false).at(x1 - 0.2, groundY(ty) + 0.4, wz(ty + 10), 1);
  }
  // BUDGET SEASON: the Grand Money Tree with him in front of it, his desk clock; bills rain when the tree pays out
  if (M.meet) {
    const Z = M.meet, gx = wx(S.cellX(S.HALL.MB_MEET_COL));
    card('mbp', 'gtree').set(spriteE('prop_moneytree'), 2.3 * K, false, false).at(gx, gy, zT - 0.05, 1);
    const pose = M.panicT > 0 ? 'moneybags_panic' : M.laughT > 0 ? 'moneybags_laugh' : Z.wind > 0 ? 'moneybags_throw_wind' : 'moneybags_idle';
    card('mbp', 'mbm').set(spriteE(pose), 1.25 * K, shx > gx, false).at(gx + 0.95, gy, zT + 0.15, 1);
    card('mbp', 'mbmtag').set(nameTagE(S.HALL.MB_NAME.toUpperCase(), '#c8102e', '#ffffff'), 0.36 * K, false, false).at(gx + 0.95, gy + 1.42 * K, zT + 0.2, 1);
    const lf = Math.max(0, Math.ceil(Z.left)), clk = Z.won ? 'FISCAL YEAR CLOSED' : Z.entered ? 'FISCAL YEAR ENDS IN 0:' + (lf < 10 ? '0' : '') + lf : 'BUDGET SEASON';
    card('mbp', 'mbclk').set(nameTagE(clk, Z.entered && lf <= 10 && !Z.won ? '#b0262a' : '#fff3c2', Z.entered && lf <= 10 && !Z.won ? '#ffffff' : '#7a1a10'), 0.34 * K, false, false).at(gx - 0.2, gy + 2.0 * K, zT + 0.2, 1);
    if (Z.won && Z.winT != null && s.t - Z.winT < 2.5) for (let i = 0; i < 14; i++) { const ph = (now * 0.9 + i * 0.37) % 1, cc = card('mbp', 'rain' + i).set(spriteE('prop_bill'), 0.24 * K, false, false).at(gx - 2.5 + (i / 13) * 5 + Math.sin(now * 3 + i) * 0.2, gy + 2.4 * K * (1 - ph), zT + 0.3, 1); cc.g.rotation.z = now * 3 + i; }
  }
  // the bill in the air
  M.air.forEach((b, i) => {
    const f = Math.min(1, b.t / b.dur), ty = S.ROW_Y[b.row], x0 = b.fx != null ? wx(b.fx) : bx, y0 = b.fy != null ? groundY(b.fy) + 0.7 * K : gy + 0.7 * K, x1 = wx(S.cellX(b.col)), z0 = b.fy != null ? wz(b.fy + 12) : bz, z1 = wz(ty + 10);
    const hurt = b.kind === 'hurt' && b.prop && b.prop !== 'audit';
    const c = card('mbp', 'air' + i).set(spriteE(hurt ? 'prop_' + b.prop : 'prop_bill'), (hurt ? 0.4 : 0.3) * K, false, false).at(x0 + (x1 - x0) * f, y0 + (groundY(ty) + 0.12 - y0) * f + Math.sin(f * Math.PI) * 0.8, z0 + (z1 - z0) * f, 1);
    c.g.rotation.z = f * (hurt ? 14 : 10);
  });
  // floor cash: a bill lying on the square with a green ring; blinks in its last 1.5 s
  mbCashRings.forEach((r, i) => {
    const c = M.cash[i]; r.visible = !!c;
    if (!c) return;
    const ty = S.ROW_Y[c.row], blink = c.t < 1.5 && Math.floor(now * 8) % 2 === 0;
    r.position.set(wx(S.cellX(c.col)), groundY(ty) + 0.02, wz(ty + 10)); r.material.opacity = blink ? 0.2 : 0.85;
    if (!blink) { const w = card('mbp', 'cash' + i).set(spriteE('prop_cashwad'), 0.3 * K, false, false).at(r.position.x, groundY(ty) + 0.1 + Math.sin(now * 4 + i) * 0.04, r.position.z, 1); void w; }
  });
  // Adan counting: bills fan out above his head
  const C = H.chaser;
  if (C && C.count > 0) {
    const y = S.chaserY(C);
    for (let i = 0; i < 3; i++) { const c = card('mbp', 'cnt' + i).set(spriteE('prop_bill'), 0.22 * K, false, false).at(wx(C.x) + (i - 1) * 0.3, groundY(y) + 0.95 + Math.abs(Math.sin(now * 6 + i * 2)) * 0.12, wz(y + 12) + 0.05, 1); c.g.rotation.z = (i - 1) * 0.5; }
  }
}

function drawSchool(s, now) {
  const H = s.hall, T = H.ticket;
  if (wingLevel !== H.level || !wingGroup) buildWing(s);
  drawExit(s, now);
  snowMeshes.forEach((m) => { m.visible = !!R.opts.winter; });
  ticketTile.visible = !!T;
  const hintsOn = R.opts.hints !== false, bw = hintsOn && T && !s.over;
  beacon.visible = !!bw; glowFar.visible = !!bw && T.row === 0; glowNear.visible = !!bw && T.row !== 0;
  if (bw) {
    const far = T.row === 0, bx = wx(S.cellX(T.col)), pulse = 0.5 + 0.5 * Math.sin(now * 7), bob = Math.abs(Math.sin(now * 4.5)) * 0.22;
    const fixing = H.fixT > 0, k = fixing ? 0.6 : 1;
    glowMat.color.set(pulse > 0.5 ? '#ffd23f' : '#ff7a1a'); glowMat.opacity = (0.55 + 0.45 * pulse) * k;
    if (far) { glowFar.position.set(bx, 0.5, wz(312) + 0.13); beacon.position.set(bx, H_AISLE + 0.04 + bob, wz(352)); }
    else { glowNear.position.set(bx, H_CLOSET + 0.11, wz(724) + 0.08); beacon.position.set(bx, H_CLOSET + 0.42 + bob, wz(724) + 0.1); }
    beacon.scale.setScalar((fixing ? 0.75 : 1) * (far ? 1 : 0.7));
  }
  if (T) { ticketTile.position.set(wx(S.cellX(T.col)), groundY(S.ROW_Y[T.row]) + 0.012, wz(S.ROW_Y[T.row] + 10)); ticketTile.material.opacity = H.fixT > 0 ? 0.9 : 0.45 + 0.3 * Math.abs(Math.sin(now * 4)); }

}
function drawBossAndBack(s, now) {
  const bm = s.backman;
  if (bm && bm.active) {
    const n = bm.variant === 1 ? 'edit_cup_stack' : (Math.floor(now) % 4 === 0 ? 'edit_sip' : 'edit_idle');
    card('bk', 'edit').set(spriteE(n), 0.5 * CARDK, false, false).at(wx(bm.x), H_SERVER, wz(118), 1);
  }
  const b = s.boss;
  let show = b && (b.active || b.stage === 'outro');
  let ox = 0;
  if (show) {
    const rollIn = b.stage === 'intro' ? Math.max(0, 1 - b.t / 2.2) : 0;
    const rollOut = b.stage === 'outro' ? Math.min(1, Math.max(0, (b.t - 1.6) / 1.6)) : 0;
    if (rollOut >= 1) show = false;
    ox = (rollIn - rollOut) * 2.6;
  }
  deskGroup.visible = !!show;
  if (!show) return;
  deskGroup.position.set(wx(S.DESK.x - 6) + ox, H_SERVER, wz(S.DESK.y + 78));
  deskGroup.userData.screen.material.color.setRGB(b.stage === 'round' ? 0.7 : 0.35, b.stage === 'round' ? 1.0 : 0.5, b.stage === 'round' ? 1.6 : 0.8);
  let pose = b.pose === 'click' ? 'adan_boss_click' : b.pose === 'happy' ? 'adan_boss_laugh' : b.pose === 'defeated' ? 'adan_boss_defeated' : 'adan_boss_idle';
  if (b.stage === 'round' && b.windMax > 0 && b.windT / b.windMax < 0.3 && b.cfg && b.cfg.key !== 'sticky' && b.cfg.key !== 'usb') pose = 'adan_boss_click';
  const talk = U.UI && U.UI.adanTalkT > 0;
  if (talk && pose === 'adan_boss_click') pose = 'adan_boss_idle';
  if (b.adan && !b.adan.dead) return;
  if (b.stage === 'finale') pose = 'adan_boss_laugh';
  const hb = 1.3 * CARDK, ax = wx(S.DESK.x + 26) + ox, az = wz(S.DESK.y + 48), ay = H_SERVER + Math.sin(now * 2) * 0.01;
  card('boss', 'adan').set(spriteE(pose), hb, false, false).at(ax, ay, az, 1);
  // lip flap: the head sprites share the body's origin, drawn a hair in front of the body
  if (talk && pose === 'adan_boss_idle') {
    const m = 'adan_head_m' + [0, 2, 1, 3, 2, 1][Math.floor(now * 12) % 6];
    const hh = hb * (252 / 572) * (0.96 / 0.9589);
    card('boss', 'head').set(spriteE(m), hh, false, false).at(ax + Math.sin(camAz) * 0.02, ay, az + Math.cos(camAz) * 0.02, 1);
  }
}
function drawBoard(s) {
  const bb = s.boss, fin = bb && bb.active && bb.fight === 2 && (bb.stage === 'finale' || (bb.stage === 'round' && bb.cfg && bb.cfg.key === 'down'));
  const lit = fin ? bb.lamps : Math.ceil(Math.max(0, s.uptime) / 10 - 0.001);
  lampMeshes.forEach((m, i) => { m.material = i < lit ? litMat : outMat; });
  for (let i = 0; i < 9; i++) {
    const t = s.towers[i];
    cables[i].visible = !!t;
    jackLamps[i].material = !t ? offMat : (t.unplugged || t.darkT > 0) ? warnMat : litMat;
    if (t) { cables[i].material = t.unplugged ? offMat : liveMat; cables[i].scale.z = t.unplugged ? 0.55 : 1; cables[i].position.z = wz(S.PADS[i].y + 18) + 0.36 + cables[i].userData.len * (t.unplugged ? 0.55 : 1) / 2; }
  }
  for (let i = 0; i < 10; i++) {
    const sc = shelfCards[i], sig = R.shelfSig(i, s);
    if (sig !== sc.sig) { sc.sig = R.paintShelf(i, s, sc.g); sc.tex.needsUpdate = true; }
    sc.card.visible = sig !== '';
  }
}
function render(dt, now, el, az) {
  if (shakeT > 0) shakeT -= dt;
  const a = shakeT > 0 ? shakeA * shakeT / 0.35 : 0;
  if (shakeT <= 0) shakeA = 0;
  const drift = R.opts.reduced ? 0 : 1;
  placeCamera(camBase, (az || 0) + Math.sin(now * 0.13) * 1.2 * drift, (el || 0) + Math.sin(now * 0.09) * 0.6 * drift, (Math.random() - 0.5) * 2 * a, (Math.random() - 0.5) * 2 * a);
  if (hq) composer.render(dt); else renderer.render(scene, camera);
}
R3.draw = function (s, now, dt) {
  if (holi) holi.visible = false;
  if (!A.ready) return;
  if (!built) build();
  clock = now;
  if (R3.mode !== 'play') { R3.mode = 'play'; hallCam = false; camBase = Object.assign(camBase, { el: 56, az: -4, tx: 0, ty: 0, tz: 0.15 }); fitCamera(); sweepAll(); }
  if (antic > 0) screamHold = 0.9; else if (screamHold > 0) screamHold -= dt;
  ambient(dt, now);
  const hall = s.mode === 'hall';
  if (hall !== hallCam) {
    hallCam = hall;
    Object.assign(camBase, hall ? { el: 44, az: 0, tx: 0, ty: 0.25, tz: 1.0 } : { el: 56, az: -4, tx: 0, ty: 0, tz: 0.15 });
    fitCamera();
    camLevel = -1;
  }
  if (hall) {
    // side-scroll: the camera follows Shiv along the wing with a little look-ahead in his travel direction, clamped to the
    // wing's two ends; on a level clear it glides on right through the NEXT WING doors (the wing card covers the cut)
    const HS = s.hall, lo = -HALL_PAN, hi = Math.max(lo, wx(S.boardW(s)) - (6.4 - HALL_PAN));
    let ct = Math.max(lo, Math.min(hi, wx(S.shivX(s)) + (s.shiv.face || 1) * HALL_LEAD));
    if (HS.phase === 'clear') ct = hi + 5 * Math.min(1, (S.HALL.CLEAR_T - HS.clearT) / 1.2);
    if (camLevel !== HS.level) { camLevel = HS.level; camBase.tx = ct; } else camBase.tx += (ct - camBase.tx) * Math.min(1, (dt || 0.016) * 3);
    CLIP[1].constant = wx(S.boardW(s)) + 0.02;
    key.position.x = -4.5 + camBase.tx; key.target.position.x = 0.5 + camBase.tx;
  } else { CLIP[1].constant = 6.42; key.position.x = -4.5; key.target.position.x = 0.5; }
  if (hall && !schoolGroup) buildSchool();
  setHall(hall);
  if (!hall) drawBoard(s);
  shivFoot.visible = true; pathArrows.visible = !hall;
  drawShiv(s, now); if (!hall) { drawTowers(s, now); drawEnemies(s, now); }
  drawHall(s, now); if (hall) drawSchool(s, now); else drawBossAndBack(s, now);
  Object.keys(pools).forEach(sweep); sweepMarks(); drawPathArrows(now);
  updateFx(dt, s);
  render(dt, now);
};

function drawPathArrows(now) {
  const off = R.opts.reduced ? 0 : (now * 45) % ARROW_GAP;
  for (let i = 0; i < pathArrows.count; i++) {
    const d = i * ARROW_GAP + off + 20, p = S.posAt(d), q = S.posAt(d + 6);
    dummy.position.set(wx(p.x), H_PATH + 0.004, wz(p.y)); dummy.rotation.set(0, Math.atan2(-(q.y - p.y), q.x - p.x), 0); dummy.scale.setScalar(1);
    dummy.updateMatrix(); pathArrows.setMatrixAt(i, dummy.matrix);
  }
  pathArrows.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------------ title: a low 3D shot of the diorama, the cast staged in front
const TITLE_TOWERS = [
  { i: 0, t: { id: -1, kind: 'goat', level: 2, unplugged: false, popT: 1, fireT: 9, aim: 0, nando: false, shots: 0, replugT: 0, fixT: 0 } },
  { i: 5, t: { id: -2, kind: 'shredder', level: 2, unplugged: false, popT: 1, fireT: 9, aim: 0, nando: false, shots: 0, replugT: 0, fixT: 0 } },
  { i: 6, t: { id: -3, kind: 'beacon', level: 1, unplugged: false, popT: 1, fireT: 9, aim: 0, nando: false, shots: 0, replugT: 0, fixT: 0 } },
  { i: 3, t: { id: -4, kind: 'lock', level: 1, unplugged: false, popT: 1, fireT: 9, aim: 0, nando: false, shots: 0, replugT: 0, fixT: 0 } }
];
const titleState = { uptime: 100, towers: [], tickets: 999, wave: 9, boss: null, shiv: {} };
// ------------------------------------------------------------------ MONEY BAGS cameo (title) + reusable UFO beam
// ufoBeam(x, z, t, topY, now): one shared translucent pale-green/yellow cone + floor glow + rising sparkles. t = 0..1 strength (0 hides it).
// (x, z) = world position of the floor spot; topY = height of the saucer's underside; ux, uz = the saucer's own x, z (default: straight above, so the beam is vertical). HALL PASS reuses it: R3.ufoBeam(x, z, t, topY, now).
let beam = null;
function ufoBeam(x, z, t, topY, now, ux, uz) {
  if (!beam) {
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128; const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, 'rgba(210,255,170,.95)'); gr.addColorStop(0.6, 'rgba(235,255,170,.55)'); gr.addColorStop(1, 'rgba(255,255,190,.18)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
    const dc = document.createElement('canvas'); dc.width = dc.height = 32; const dg = dc.getContext('2d');
    const rg = dg.createRadialGradient(16, 16, 0, 16, 16, 16); rg.addColorStop(0, 'rgba(255,255,230,1)'); rg.addColorStop(1, 'rgba(255,255,200,0)'); dg.fillStyle = rg; dg.fillRect(0, 0, 32, 32);
    const dotTex = canvasTex(dc), group = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.8, 1, 28, 1, true).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ map: canvasTex(cv), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.95, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#d9ff9a', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.position.y = 0.02; const inner = new THREE.Group(); inner.add(cone); group.add(inner); group.add(glow);
    const sp = [];
    for (let i = 0; i < 16; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); inner.add(s); sp.push(s); }
    scene.add(group); beam = { group, inner, cone, glow, sp };
  }
  const B = beam; B.group.visible = t > 0.01; if (!B.group.visible) return;
  B.group.position.set(x, H_SERVER, z);
  const dx = (ux == null ? x : ux) - x, dz = (uz == null ? z : uz) - z, dy = Math.max(0.1, topY - H_SERVER), h = Math.hypot(dx, dy, dz);
  B.inner.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / h, dy / h, dz / h));
  B.cone.scale.set(0.5 + 0.5 * t, h, 0.5 + 0.5 * t); B.cone.material.opacity = 0.62 * t;
  B.glow.material.opacity = 0.5 * t * (0.85 + 0.15 * Math.sin(now * 14)); B.glow.scale.setScalar(0.6 + 0.4 * t);
  B.sp.forEach((s, i) => {
    const u = (now * 0.55 + i / B.sp.length) % 1, a = i * 2.4 + now * 1.2, r = (0.12 + 0.6 * u) * (0.5 + 0.5 * t) * 0.9 * (0.6 + 0.4 * Math.sin(i * 5.1));
    s.position.set(Math.cos(a) * r, u * h, Math.sin(a) * r); s.scale.setScalar(0.07 + 0.06 * Math.sin(i * 3 + now * 6) ** 2); s.material.opacity = t * Math.sin(Math.PI * u);
  });
}
R3.ufoBeam = ufoBeam;
// perf probe (debug only): renderer counters + scene size
R3.stats = function () { let n = 0; scene.traverse((o) => { if (o.visible) n++; }); const i = renderer.info;
  return { calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, objs: n, shadows: renderer.shadowMap.enabled, hq: hq }; };
const MB_FIX = (() => { const q = /[?&]mbt=([\d.]+)/.exec(location.search); return q ? +q[1] : null; })();
const MB = { x: wx(470), z: wz(415), tx: wx(605), tz: wz(395), CYC: 30, T0: 3.0, PER: 2.5, NT: 9 };
const sm = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
function mbBills(cy, reduced) {
  const out = [];
  if (reduced) { // a few still bills: three on the floor in front, two by the tree (clear of Shiv, Adan and the logo)
    [[-2.4, 2.9, 0.4], [-1.5, 3.2, -0.7], [-0.6, 2.6, 1.1]].forEach((q) => out.push({ x: q[0], y: H_PATH + 0.02, z: q[1] - 0.6, rz: q[2], rx: -Math.PI / 2, s: 1 }));
    out.push({ x: MB.tx + 0.9, y: 0.7, z: MB.tz + 0.9, rz: 0.4, rx: 0.2, s: 1 }, { x: MB.tx - 0.6, y: 0.2, z: MB.tz + 1.1, rz: -0.8, rx: -Math.PI / 2, s: 1 }); return out; }
  for (let k = 0; k < MB.NT; k++) {
    const T = MB.T0 + k * MB.PER + 1.55, age = cy - T;
    if (age < 0 || age > 3.4) continue;
    for (let j = 0; j < 5; j++) {
      const r = (n) => { const v = Math.sin((k * 7 + j * 13 + n * 3.7) * 12.9898) * 43758.5453; return v - Math.floor(v); };
      const tx = -6.2 + r(1) * 10.6, tz = -1.6 + r(2) * 5.4, fl = 1.5 + r(3) * 0.7, pk = 1.0 + r(4) * 1.3;
      const sx = MB.x + 0.8, sy = 1.5, sz = MB.z + 0.1, u = Math.min(1, age / fl);
      const e = 1 - (1 - u) * (1 - u) * 0.9 - 0.1 * (1 - u); // quick out, slow settle
      let x = sx + (tx - sx) * u, z = sz + (tz - sz) * u, y = sy + (H_PATH + 0.02 - sy) * u + pk * 4 * u * (1 - u) * (1 - 0.3 * u);
      x += Math.sin(age * 5 + j) * 0.12 * (1 - u); z += Math.cos(age * 4 + k) * 0.1 * (1 - u);
      void e;
      const air = age < fl, lie = age >= fl;
      out.push({ k: k + '_' + j, x, y: lie ? H_PATH + 0.02 : y, z, rz: air ? (age * (3 + r(5) * 5)) * (j % 2 ? 1 : -1) : r(6) * 6, rx: air ? Math.sin(age * 9 + j) * 0.9 : -Math.PI / 2, s: age > fl + 2.5 ? Math.max(0, 1 - (age - fl - 2.5) / 0.4) : 1 });
    }
  }
  return out;
}
function mbState(cy, reduced) {
  // vis 0..1 = how "beamed in" he is; ufo {x,y,s}; beam strength; sprite name
  const S = { vis: 1, ufo: null, beam: 0, pose: 'moneybags_idle', hop: 0 };
  if (reduced) { S.pose = 'moneybags_grab'; return S; }
  const ux = MB.tx + 1.1, uy = 1.5;
  const ufoAt = (a, b, c0, c1) => { const u = sm(c0, c1, cy); return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, s: a[2] + (b[2] - a[2]) * u }; };
  const far = [ux - 6.5, 1.3, 0.4], here = [ux, uy, 1], gone = [ux + 6.5, 1.1, 0.4];
  if (cy < 3.0) { S.ufo = cy < 1.1 ? ufoAt(far, here, 0, 1.1) : cy < 2.3 ? { x: ux, y: uy + Math.sin(cy * 5) * 0.04, s: 1 } : ufoAt(here, gone, 2.3, 3.0); S.beam = sm(0.9, 1.3, cy) * (1 - sm(2.3, 2.7, cy)); S.vis = sm(1.2, 2.3, cy); }
  else if (cy >= 26.2) {
    S.ufo = cy < 27.0 ? ufoAt(far, here, 26.2, 27.0) : cy < 28.6 ? { x: ux, y: uy + Math.sin(cy * 5) * 0.04, s: 1 } : ufoAt(here, gone, 28.6, 29.5);
    S.beam = sm(26.9, 27.2, cy) * (1 - sm(28.4, 28.7, cy)); S.vis = 1 - sm(27.2, 28.3, cy);
  }
  if (S.vis >= 1 && cy >= 3.0 && cy < 26.2 || (S.vis >= 1 && cy < 3.0)) {
    if (cy >= MB.T0 && cy < 26.2) {
      const k = Math.floor((cy - MB.T0) / MB.PER), ph = (cy - MB.T0) - k * MB.PER;
      S.pose = ph < 0.8 ? 'moneybags_grab' : ph < 1.5 ? 'moneybags_throw_wind' : ph < 2.05 ? 'moneybags_throw' : (k % 3 === 2 ? 'moneybags_laugh' : 'moneybags_idle');
      if (ph >= 2.05 && k % 3 === 2) S.hop = Math.abs(Math.sin((ph - 2.05) * 18)) * 0.05;
    }
  }
  return S;
}
function drawMoneyBags(t, now) {
  const reduced = !!R.opts.reduced;
  const cy = MB_FIX != null ? MB_FIX : (t % MB.CYC);
  const S = mbState(cy, reduced);
  // the tree stands there the whole time
  card('title', 'mtree').set(spriteE('prop_moneytree'), 2.3, false, false).at(MB.tx, 0, MB.tz, 1);
  if (S.vis > 0.02) {
    const sp = card('title', 'mb').set(spriteE(S.pose), 2.05, false, false).at(MB.x, S.hop + (1 - S.vis) * 0.9, MB.z, 1);
    if (S.vis < 1) { sp.g.scale.setScalar(0.25 + 0.75 * S.vis); sp.g.rotation.y += (1 - S.vis) * Math.PI * 4; } else sp.g.scale.setScalar(1);
    card('title', 'tagMB').set(nameTagE('MONEY BAGS', '#c8102e', '#ffffff'), 0.42, false, false).at(MB.x + (wx(-50) - wx(0)), 0, MB.z + (wz(470) - wz(415)), 1); // same size as SHIV / ADAN, in FRONT of the goat (nearer than z 560) and Shiv so nothing covers it
    const tg = pools.title.m.get('tagMB'); if (tg) tg.g.scale.setScalar(0.4 + 0.6 * S.vis);
  }
  if (S.ufo) { const u = card('title', 'ufo').set(spriteE('prop_ufo'), 0.8, false, false).at(S.ufo.x, S.ufo.y, MB.z - 0.3, 1); u.g.scale.setScalar(S.ufo.s); u.g.rotation.z = Math.sin(now * 3) * 0.05; }
  ufoBeam((MB.x + MB.tx) / 2, MB.z - 0.3, reduced ? 0 : S.beam * (S.ufo ? 1 : 0), S.ufo ? S.ufo.y : 1.5, now, S.ufo ? S.ufo.x : null, MB.z - 0.3);
  // swirling bills inside the beam
  if (S.beam > 0.05) for (let i = 0; i < 6; i++) {
    const a = now * 3 + i * 1.05, rr = 0.35 * S.beam, yy = 0.2 + ((now * 0.7 + i / 6) % 1) * 2.2;
    const c = card('title', 'sw' + i).set(spriteE('prop_bill'), 0.26, false, false).at((MB.x + MB.tx) / 2 + Math.cos(a) * rr, yy, MB.z - 0.3 + Math.sin(a) * rr, 1);
    c.g.rotation.z = a * 2; c.g.rotation.x = Math.sin(a * 2) * 0.8; c.g.scale.setScalar(S.beam);
  }
  if (S.vis > 0.98) mbBills(cy, reduced).forEach((b, i) => {
    const c = card('title', 'bill' + (b.k || i)).set(spriteE('prop_bill'), 0.5, false, false).at(b.x, b.y, b.z, 1);
    c.g.rotation.z = b.rz; c.g.rotation.x = b.rx; c.g.scale.setScalar(b.s);
  });
}
R3.drawTitle = function (now, t, dt) {
  if (!A.ready) return;
  if (!built) build();
  if (holi) holi.visible = !!A.HOLIDAY;
  clock = now;
  shivFoot.visible = false; pathArrows.visible = false; pedestals.forEach((p) => { p.visible = false; });
  if (R3.mode !== 'title') { R3.mode = 'title'; hallCam = false; sweepAll(); sweepMarks(); sweepHazards(); camBase = Object.assign(camBase, { el: 56, az: -4, tx: 0, ty: 0, tz: 0.15 }); fitCamera(); camBase.d *= 0.56; Object.assign(camBase, { el: 24, az: 9, tx: 1.15, ty: 0.75, tz: 1.0 }); }
  dt = dt || 1 / 60;
  ambient(dt, now);
  drawBoard(titleState);
  lampMeshes.forEach((m) => { m.material = litMat; });
  setHall(false);
  shelfCards.forEach((sc) => { sc.card.visible = false; });
  for (const q of TITLE_TOWERS) {
    const Pd = S.PADS[q.i], pc = R.paintTower(q.t, q.i);
    card('title', 'tw' + q.i).set(paintedE(pc), pc.h * SC * CARDK, false, false).at(wx(Pd.x), H_SERVER + 0.05, wz(Pd.y + 18), 1);
    padRings[q.i].visible = false;
  }
  const intro = (d) => Math.max(0, Math.min(1, (t - d) / 0.35));
  // Shiv: hero pose, front and centre-left
  const sv = card('title', 'shiv').set(spriteE(Math.floor(now * 0.8) % 3 === 0 ? 'shiv_cheer' : 'shiv_idle'), 2.1, false, false).at(wx(330), 0, wz(620), intro(0.3) * 0.2);
  // GoatNando trots back and forth in front of him; every few seconds he stops and screams
  const cyc = (now % 9), screaming = cyc > 7.6;
  // he trots on the spot with a small sway and never flips: a mirrored card would print his name backwards
  const gx = 560 + Math.sin(now * 0.7) * 18, gdir = false;
  const gn = screaming ? 'goatnando_scream' : 'goatnando_trot_' + (Math.floor(now * 8) % 4);
  card('title', 'goat').set(spriteE(gn), 1.6, gdir, false).at(wx(gx), Math.abs(Math.sin(now * 8)) * (screaming ? 0 : 0.04), wz(560), intro(0.55) * 0.2);
  if (screaming && Math.floor(cyc * 10) === 76) ring(wx(gx), wz(560), 5, '#ffffff', 0.6, 0);
  // Adan, smug, at his CLICK laptop
  deskGroup.visible = true; deskGroup.position.set(wx(800), 0, wz(488)); deskGroup.userData.screen.material.color.setRGB(0.7, 1.0, 1.6);
  card('title', 'adan').set(spriteE(Math.floor(now * 0.9) % 3 === 0 ? 'adan_boss_laugh' : 'adan_boss_click'), 1.75, false, false).at(wx(832), 0, wz(452), intro(0.8) * 0.2);
  // a shuffle of Copy-Krises along the path
  for (let k = 0; k < 4; k++) {
    const kx = ((now * 26 + k * 95) % 420) - 40;
    card('title', 'kris' + k).set(spriteE('kris_zombie_walk_' + (Math.floor(now * 6 + k) % 4)), 1.25, false, false).at(wx(kx), 0, wz(440 + (k % 2) * 60), 1);
  }
  // Tyrus fixing a rack, EDIT sipping 10 SHOTS in the back
  card('title', 'tyrus').set(spriteE(now % 4 < 2.5 ? 'tyrus_fix' : 'tyrus_idle'), 1.15, false, false).at(wx(700), H_SERVER, wz(112), 1);
  card('title', 'edit').set(spriteE(Math.floor(now / 1.5) % 3 === 0 ? 'edit_sip' : 'edit_idle'), 1.0, false, false).at(wx(330), H_SERVER, wz(100), 1);
  // name tags so staff know who is who
  card('title', 'tagShiv').set(nameTagE('SHIV', '#1f5fbf', '#ffffff'), 0.42, false, false).at(wx(400), 0, wz(632), intro(0.5) * 0.2);
  card('title', 'tagAdan').set(nameTagE('ADAN', '#c8102e', '#ffffff'), 0.42, false, false).at(wx(800), 0, wz(548), intro(1.0) * 0.2);
  drawMoneyBags(t, now);
  void sv;
  Object.keys(pools).forEach(sweep);
  updateFx(dt, null);
  render(dt, now);
};
R3.reset = function () { confP.length = 0; antic = 0; screamQueued = null; screamHold = 0; };
