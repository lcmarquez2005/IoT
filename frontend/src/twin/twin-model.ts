/**
 * Modelo 3D Articulado de la Excavadora RC IoT (Escala 1:64, Three.js PBR).
 * Portado directamente de Práctica 5.4 usando three instalado localmente.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EXCAVATOR_SPECS, ExcavatorPose, KINEMATIC_LIMITS, NODE_NAMES } from './twin-motion';

function createTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f2328';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cleatCount = 16;
  const step = canvas.height / cleatCount;
  for (let i = 0; i < cleatCount; i++) {
    const y = i * step;
    ctx.fillStyle = '#2d333b';
    ctx.fillRect(6, y + 2, canvas.width - 12, step * 0.55);
    ctx.fillStyle = '#111417';
    ctx.fillRect(10, y + step * 0.62, canvas.width - 20, step * 0.22);
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(14, y + 4, 8, 4);
    ctx.fillRect(canvas.width - 22, y + 4, 8, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMusicNoteTexture(symbol: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 54);
  grad.addColorStop(0, `${color}55`);
  grad.addColorStop(0.6, `${color}1a`);
  grad.addColorStop(1, `${color}00`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = 'bold 76px "Segoe UI Symbol", "Apple Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0f172a';
  ctx.strokeText(symbol, 64, 68);
  ctx.fillStyle = color;
  ctx.fillText(symbol, 64, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSideBodyDecalTexture(mirrored = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = EXCAVATOR_SPECS.colors.ochre;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (mirrored) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }

  ctx.fillStyle = '#2c3036';
  ctx.beginPath();
  ctx.moveTo(235, 36);
  ctx.quadraticCurveTo(335, 22, 468, 46);
  ctx.lineTo(482, 206);
  ctx.quadraticCurveTo(340, 214, 240, 188);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#181b20';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(275 + i * 30, 68, 16, 108);
  }

  ctx.fillStyle = '#141619';
  ctx.font = '900 72px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('970', 46, 118);

  ctx.fillStyle = '#1f2328';
  ctx.fillRect(46, 134, 128, 36);
  ctx.fillStyle = '#f3f4f6';
  ctx.font = '800 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('TOP', 78, 161);

  ctx.save();
  ctx.translate(444, 198);
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(24, 18);
  ctx.lineTo(-24, 18);
  ctx.closePath();
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#111827';
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('!', 0, 11);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBoomDecalTexture(mirrored = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = EXCAVATOR_SPECS.colors.ochre;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (mirrored) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }

  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(46, 40);
  ctx.lineTo(118, 64);
  ctx.lineTo(46, 88);
  ctx.lineTo(66, 64);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#141619';
  ctx.font = '900 62px system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('TRUCK', 136, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTrackAssembly(name: string, xPos: number, trackTex: THREE.CanvasTexture): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(xPos, 0, 0);

  const len = EXCAVATOR_SPECS.track.lengthM;
  const wid = EXCAVATOR_SPECS.track.widthM;
  const hgt = EXCAVATOR_SPECS.track.heightM;
  const r = hgt / 2;
  const span = len - hgt;

  const frameMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.trackFrame,
    roughness: 0.55,
    metalness: 0.4,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: trackTex,
    roughness: 0.85,
    metalness: 0.12,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: '#2b3036',
    roughness: 0.5,
    metalness: 0.55,
  });

  const innerFrame = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.72, hgt * 0.58, span), frameMat);
  innerFrame.position.set(0, r, 0);
  innerFrame.castShadow = true;
  innerFrame.receiveShadow = true;
  group.add(innerFrame);

  const topBand = new THREE.Mesh(new THREE.BoxGeometry(wid, 0.003, span), bandMat);
  topBand.position.set(0, hgt - 0.0015, 0);
  topBand.castShadow = true;
  group.add(topBand);

  const bottomBand = new THREE.Mesh(new THREE.BoxGeometry(wid, 0.003, span), bandMat);
  bottomBand.position.set(0, 0.0015, 0);
  bottomBand.castShadow = true;
  group.add(bottomBand);

  const endWheelGeo = new THREE.CylinderGeometry(r * 0.96, r * 0.96, wid, 20);
  endWheelGeo.rotateZ(Math.PI / 2);

  for (const zEnd of [-span / 2, span / 2]) {
    const endCap = new THREE.Mesh(endWheelGeo, bandMat);
    endCap.position.set(0, r, zEnd);
    endCap.castShadow = true;
    group.add(endCap);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.52, r * 0.52, wid + 0.0012, 14),
      wheelMat,
    );
    hub.rotation.z = Math.PI / 2;
    hub.position.set(0, r, zEnd);
    group.add(hub);
  }

  const rollerGeo = new THREE.CylinderGeometry(0.0024, 0.0024, wid * 0.9, 10);
  rollerGeo.rotateZ(Math.PI / 2);
  for (let i = -2; i <= 2; i++) {
    const roller = new THREE.Mesh(rollerGeo, wheelMat);
    roller.position.set(0, 0.0036, i * 0.0095);
    group.add(roller);
  }

  return group;
}

function buildHydraulicPiston(name: string): THREE.Group {
  const root = new THREE.Group();
  root.name = name;

  const barrelMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.trackBand,
    roughness: 0.45,
    metalness: 0.45,
  });
  const rodMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.pistonRod,
    roughness: 0.2,
    metalness: 0.9,
  });

  const barrelLen = 0.022;
  const barrelGeo = new THREE.CylinderGeometry(0.0022, 0.0022, barrelLen, 12);
  barrelGeo.rotateX(Math.PI / 2);
  barrelGeo.translate(0, 0, barrelLen / 2);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  barrel.castShadow = true;
  root.add(barrel);

  const collarGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.0025, 12);
  collarGeo.rotateX(Math.PI / 2);
  collarGeo.translate(0, 0, barrelLen);
  root.add(new THREE.Mesh(collarGeo, barrelMat));

  const rodGroup = new THREE.Group();
  const rodGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 1, 10);
  rodGeo.rotateX(Math.PI / 2);
  rodGeo.translate(0, 0, 0.5);
  const rodMesh = new THREE.Mesh(rodGeo, rodMat);
  rodMesh.castShadow = true;
  rodGroup.add(rodMesh);
  root.add(rodGroup);

  root.userData = { barrelLen, rodGroup };
  return root;
}

function updatePistonBetweenAnchors(
  pistonGroup: THREE.Group,
  parentGroup: THREE.Group,
  anchorAWorld: THREE.Vector3,
  anchorBWorld: THREE.Vector3,
) {
  const localA = parentGroup.worldToLocal(anchorAWorld.clone());
  const localB = parentGroup.worldToLocal(anchorBWorld.clone());
  const delta = localB.clone().sub(localA);
  const dist = Math.max(0.006, delta.length());

  pistonGroup.position.copy(localA);
  pistonGroup.lookAt(anchorBWorld);

  const { barrelLen, rodGroup } = pistonGroup.userData as { barrelLen: number; rodGroup: THREE.Group };
  const rodStart = Math.max(0.002, dist - Math.max(barrelLen * 0.92, dist * 0.55));
  rodGroup.position.set(0, 0, rodStart);
  rodGroup.scale.set(1, 1, Math.max(0.004, dist - rodStart));
}

export function buildExcavatorModel() {
  const excavatorRoot = new THREE.Group();
  excavatorRoot.name = NODE_NAMES.ROOT;

  const trackLeftTex = createTrackTexture();
  const trackRightTex = createTrackTexture();
  const sideDecalLeft = createSideBodyDecalTexture(false);
  const sideDecalRight = createSideBodyDecalTexture(true);
  const boomDecalLeft = createBoomDecalTexture(false);
  const boomDecalRight = createBoomDecalTexture(true);

  const ochreMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.ochre,
    roughness: 0.36,
    metalness: 0.25,
  });
  const graphiteMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.graphite,
    roughness: 0.72,
    metalness: 0.2,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.chassisBridge,
    roughness: 0.65,
    metalness: 0.45,
  });
  const blackMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.trackBand,
    roughness: 0.65,
    metalness: 0.2,
  });
  const pinMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.pinSilver,
    roughness: 0.25,
    metalness: 0.85,
  });

  const chassis = new THREE.Group();
  chassis.name = NODE_NAMES.CHASSIS;
  excavatorRoot.add(chassis);

  const halfSep = EXCAVATOR_SPECS.track.separationM / 2;
  const trackLeft = buildTrackAssembly(NODE_NAMES.TRACK_LEFT, halfSep, trackLeftTex);
  const trackRight = buildTrackAssembly(NODE_NAMES.TRACK_RIGHT, -halfSep, trackRightTex);
  chassis.add(trackLeft, trackRight);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.007, 0.040), darkIronMat);
  bridge.position.set(0, 0.0095, -0.002);
  bridge.castShadow = true;
  bridge.receiveShadow = true;
  chassis.add(bridge);

  const swingRing = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.005, 24), darkIronMat);
  swingRing.position.set(0, 0.0155, EXCAVATOR_SPECS.turret.pivotZOffsetM);
  swingRing.castShadow = true;
  chassis.add(swingRing);

  const turretPivot = new THREE.Group();
  turretPivot.name = NODE_NAMES.TURRET_PIVOT;
  turretPivot.position.set(0, EXCAVATOR_SPECS.turret.pivotYOffsetM, EXCAVATOR_SPECS.turret.pivotZOffsetM);
  chassis.add(turretPivot);

  const turretDeck = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.012, 0.072), ochreMat);
  turretDeck.position.set(0, 0.007, -0.003);
  turretDeck.castShadow = true;
  turretDeck.receiveShadow = true;
  turretPivot.add(turretDeck);

  const engineBlockMats = [
    new THREE.MeshStandardMaterial({ map: sideDecalLeft, roughness: 0.42, metalness: 0.2 }),
    new THREE.MeshStandardMaterial({ map: sideDecalRight, roughness: 0.42, metalness: 0.2 }),
    ochreMat,
    ochreMat,
    ochreMat,
    ochreMat,
  ];
  const rearBody = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.016, 0.040), engineBlockMats);
  rearBody.position.set(0, 0.020, -0.019);
  rearBody.castShadow = true;
  rearBody.receiveShadow = true;
  turretPivot.add(rearBody);

  const counterweight = new THREE.Mesh(new THREE.BoxGeometry(0.041, 0.018, 0.008), ochreMat);
  counterweight.position.set(0, 0.015, -0.038);
  counterweight.castShadow = true;
  turretPivot.add(counterweight);

  const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.004, 0.032), graphiteMat);
  hoodTop.position.set(0, 0.0295, -0.019);
  hoodTop.castShadow = true;
  turretPivot.add(hoodTop);

  for (let i = 0; i < 4; i++) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.0014, 0.003), blackMat);
    vent.position.set(0, 0.0318, -0.009 - i * 0.0055);
    turretPivot.add(vent);
  }

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0018, 0.012, 10), blackMat);
  exhaust.position.set(-0.008, 0.035, -0.030);
  exhaust.rotation.x = -0.35;
  exhaust.castShadow = true;
  turretPivot.add(exhaust);

  for (const xRail of [-0.018, 0.018]) {
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.028, 8), blackMat);
    topBar.rotation.x = Math.PI / 2;
    topBar.position.set(xRail, 0.0335, -0.018);
    turretPivot.add(topBar);
    for (const zPost of [-0.030, -0.006]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 0.006, 8), blackMat);
      post.position.set(xRail, 0.0305, zPost);
      turretPivot.add(post);
    }
  }

  const archPostA = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.011, 8), blackMat);
  archPostA.position.set(-0.017, 0.018, 0.024);
  const archPostB = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.011, 8), blackMat);
  archPostB.position.set(-0.017, 0.018, 0.012);
  const archTop = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.013, 8), blackMat);
  archTop.rotation.x = Math.PI / 2;
  archTop.position.set(-0.017, 0.0235, 0.018);
  turretPivot.add(archPostA, archPostB, archTop);

  const catwalk = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0025, 0.030), darkIronMat);
  catwalk.position.set(0.0225, 0.004, 0.013);
  turretPivot.add(catwalk);

  const boomMountL = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.014, 0.014), ochreMat);
  boomMountL.position.set(-0.001, 0.012, 0.025);
  const boomMountR = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.014, 0.014), ochreMat);
  boomMountR.position.set(-0.011, 0.012, 0.025);
  turretPivot.add(boomMountL, boomMountR);

  const cab = new THREE.Group();
  cab.name = NODE_NAMES.CAB;
  cab.position.set(0.010, 0.013, 0.014);
  turretPivot.add(cab);

  const cabWhiteMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.cabWhite,
    roughness: 0.35,
    metalness: 0.15,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.windowFrame,
    roughness: 0.55,
    metalness: 0.3,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.15,
    metalness: 0.55,
    transparent: true,
    opacity: 0.82,
  });

  const cabLower = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.009, 0.032), cabWhiteMat);
  cabLower.position.set(0, 0.0045, 0);
  cabLower.castShadow = true;
  cab.add(cabLower);

  const cabUpperCore = new THREE.Mesh(new THREE.BoxGeometry(0.0185, 0.016, 0.028), glassMat);
  cabUpperCore.position.set(0, 0.017, 0);
  cab.add(cabUpperCore);

  for (const [px, pz] of [
    [-0.0092, 0.0145],
    [0.0092, 0.0145],
    [-0.0092, -0.0145],
    [0.0092, -0.0145],
    [0.0092, 0.001],
  ]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.017, 0.0024), frameMat);
    pillar.position.set(px, 0.017, pz);
    pillar.castShadow = true;
    cab.add(pillar);
  }

  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.003, 0.031), cabWhiteMat);
  cabRoof.position.set(0, 0.0265, 0);
  cabRoof.castShadow = true;
  cab.add(cabRoof);

  const cabVisor = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.0022, 0.024), graphiteMat);
  cabVisor.position.set(0, 0.0288, -0.001);
  cab.add(cabVisor);

  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.00045, 0.00045, 0.017, 6), blackMat);
    bar.position.set(-0.006 + i * 0.004, 0.017, 0.0164);
    cab.add(bar);
  }
  for (const yBar of [0.012, 0.021]) {
    const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.00045, 0.00045, 0.018, 6), blackMat);
    crossBar.rotation.z = Math.PI / 2;
    crossBar.position.set(0, yBar, 0.0164);
    cab.add(crossBar);
  }

  const ledMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.ledGreen,
    emissive: EXCAVATOR_SPECS.colors.ledGreen,
    emissiveIntensity: 0.08,
    roughness: 0.2,
    metalness: 0.1,
  });
  const ledDome = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), ledMat);
  ledDome.position.set(0, 0.030, 0.003);
  cab.add(ledDome);

  const ledLight = new THREE.PointLight(EXCAVATOR_SPECS.colors.ledGreen, 0, 0.09, 2);
  ledLight.position.set(0, 0.034, 0.003);
  cab.add(ledLight);

  const musicNotesGroup = new THREE.Group();
  musicNotesGroup.name = 'music_notes_fx';
  musicNotesGroup.visible = false;
  cab.add(musicNotesGroup);

  const noteConfigs = [
    { symbol: '♪', color: '#38bdf8', xBase: -0.007, zBase: 0.004, phase: 0.0, scale: 0.0115 },
    { symbol: '♫', color: '#34d399', xBase: 0.006, zBase: -0.004, phase: 0.2, scale: 0.0125 },
    { symbol: '♬', color: '#fbbf24', xBase: -0.003, zBase: -0.003, phase: 0.4, scale: 0.012 },
    { symbol: '♪', color: '#a78bfa', xBase: 0.008, zBase: 0.003, phase: 0.6, scale: 0.011 },
    { symbol: '♫', color: '#f472b6', xBase: 0.0, zBase: 0.005, phase: 0.8, scale: 0.013 },
  ];

  const musicNotes = noteConfigs.map((cfg) => {
    const tex = createMusicNoteTexture(cfg.symbol, cfg.color);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(cfg.scale, cfg.scale, 1);
    musicNotesGroup.add(sprite);
    return { ...cfg, mat, sprite };
  });

  const boomPivot = new THREE.Group();
  boomPivot.name = NODE_NAMES.BOOM_PIVOT;
  boomPivot.position.set(
    EXCAVATOR_SPECS.boom.pivotLocal.x,
    EXCAVATOR_SPECS.boom.pivotLocal.y,
    EXCAVATOR_SPECS.boom.pivotLocal.z,
  );
  turretPivot.add(boomPivot);

  const boomPin = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.014, 14), pinMat);
  boomPin.rotation.z = Math.PI / 2;
  boomPivot.add(boomPin);

  const boomShape = new THREE.Shape();
  boomShape.moveTo(-0.004, -0.005);
  boomShape.lineTo(0.034, 0.004);
  boomShape.lineTo(0.075, -0.0035);
  boomShape.lineTo(0.075, 0.0035);
  boomShape.lineTo(0.035, 0.0135);
  boomShape.lineTo(-0.004, 0.0055);
  boomShape.closePath();

  const boomGeo = new THREE.ExtrudeGeometry(boomShape, {
    depth: 0.0085,
    bevelEnabled: false,
    curveSegments: 4,
  });
  boomGeo.translate(0, 0, -0.00425);
  boomGeo.rotateY(-Math.PI / 2);
  const boomBody = new THREE.Mesh(boomGeo, ochreMat);
  boomBody.castShadow = true;
  boomBody.receiveShadow = true;
  boomPivot.add(boomBody);

  const boomRib = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.0024, 0.036), ochreMat);
  boomRib.position.set(0, 0.010, 0.035);
  boomRib.rotation.x = 0.22;
  boomPivot.add(boomRib);

  const boomStop = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.005, 0.007), graphiteMat);
  boomStop.position.set(0, 0.004, 0.042);
  boomPivot.add(boomStop);

  const decalPanelL = new THREE.Mesh(
    new THREE.PlaneGeometry(0.032, 0.008),
    new THREE.MeshStandardMaterial({ map: boomDecalLeft, roughness: 0.4, metalness: 0.15 }),
  );
  decalPanelL.rotation.order = 'YXZ';
  decalPanelL.rotation.y = Math.PI / 2;
  decalPanelL.rotation.z = 0.23;
  decalPanelL.position.set(0.0044, 0.0044, 0.018);

  const decalPanelR = new THREE.Mesh(
    new THREE.PlaneGeometry(0.032, 0.008),
    new THREE.MeshStandardMaterial({ map: boomDecalRight, roughness: 0.4, metalness: 0.15 }),
  );
  decalPanelR.rotation.order = 'YXZ';
  decalPanelR.rotation.y = -Math.PI / 2;
  decalPanelR.rotation.z = -0.23;
  decalPanelR.position.set(-0.0044, 0.0044, 0.018);
  boomPivot.add(decalPanelL, decalPanelR);

  const liftPistonBoomAnchor = new THREE.Object3D();
  liftPistonBoomAnchor.position.set(0, -0.001, 0.032);
  boomPivot.add(liftPistonBoomAnchor);

  const stickPistonBoomAnchor = new THREE.Object3D();
  stickPistonBoomAnchor.position.set(0, 0.0125, 0.030);
  boomPivot.add(stickPistonBoomAnchor);

  const stickPivot = new THREE.Group();
  stickPivot.name = NODE_NAMES.STICK_PIVOT;
  stickPivot.position.set(0, 0, EXCAVATOR_SPECS.boom.pinLengthM);
  boomPivot.add(stickPivot);

  const stickPin = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.012, 14), pinMat);
  stickPin.rotation.z = Math.PI / 2;
  stickPivot.add(stickPin);

  const stickShape = new THREE.Shape();
  stickShape.moveTo(-0.0095, 0.0085);
  stickShape.lineTo(-0.003, -0.0035);
  stickShape.lineTo(0.045, -0.003);
  stickShape.lineTo(0.045, 0.003);
  stickShape.lineTo(0.005, 0.006);
  stickShape.lineTo(-0.005, 0.0105);
  stickShape.closePath();

  const stickGeo = new THREE.ExtrudeGeometry(stickShape, {
    depth: 0.007,
    bevelEnabled: false,
    curveSegments: 3,
  });
  stickGeo.translate(0, 0, -0.0035);
  stickGeo.rotateY(-Math.PI / 2);
  const stickBody = new THREE.Mesh(stickGeo, ochreMat);
  stickBody.castShadow = true;
  stickBody.receiveShadow = true;
  stickPivot.add(stickBody);

  const stickPistonLugAnchor = new THREE.Object3D();
  stickPistonLugAnchor.position.set(0, 0.009, -0.008);
  stickPivot.add(stickPistonLugAnchor);

  const bucketPistonStickAnchor = new THREE.Object3D();
  bucketPistonStickAnchor.position.set(0, 0.0065, 0.011);
  stickPivot.add(bucketPistonStickAnchor);

  const bucketPivot = new THREE.Group();
  bucketPivot.name = NODE_NAMES.BUCKET_PIVOT;
  bucketPivot.position.set(0, 0, EXCAVATOR_SPECS.stick.pinLengthM);
  stickPivot.add(bucketPivot);

  const bucketPin = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.011, 12), pinMat);
  bucketPin.rotation.z = Math.PI / 2;
  bucketPivot.add(bucketPin);

  const steelMat = new THREE.MeshStandardMaterial({
    color: EXCAVATOR_SPECS.colors.bucketSteel,
    roughness: 0.35,
    metalness: 0.7,
  });

  const bucketShell = new THREE.Group();
  const bWidth = EXCAVATOR_SPECS.bucket.widthM;
  const bBack = new THREE.Mesh(new THREE.BoxGeometry(bWidth, 0.013, 0.003), steelMat);
  bBack.position.set(0, 0.004, 0.002);
  const bOuterBack = new THREE.Mesh(new THREE.BoxGeometry(bWidth, 0.003, 0.020), steelMat);
  bOuterBack.position.set(0, 0.0095, 0.011);
  const bInnerLip = new THREE.Mesh(new THREE.BoxGeometry(bWidth, 0.0028, 0.010), steelMat);
  bInnerLip.position.set(0, -0.0025, 0.0055);
  const bSideL = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.015, 0.019), steelMat);
  bSideL.position.set(bWidth / 2 - 0.0011, 0.0035, 0.010);
  const bSideR = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.015, 0.019), steelMat);
  bSideR.position.set(-bWidth / 2 + 0.0011, 0.0035, 0.010);

  const bInterior = new THREE.Mesh(new THREE.BoxGeometry(bWidth - 0.0046, 0.009, 0.014), blackMat);
  bInterior.position.set(0, 0.0040, 0.010);

  const bLinkage = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.011, 0.004), graphiteMat);
  bLinkage.position.set(0, 0.008, -0.003);

  bucketShell.add(bBack, bOuterBack, bInnerLip, bSideL, bSideR, bInterior, bLinkage);

  for (let i = 0; i < 5; i++) {
    const xTooth = -0.0085 + i * 0.00425;
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.0014, 0.006, 4), steelMat);
    tooth.rotation.x = Math.PI / 2;
    tooth.rotation.y = Math.PI / 4;
    tooth.position.set(xTooth, 0.0092, 0.0235);
    tooth.castShadow = true;
    bucketShell.add(tooth);
  }

  bucketShell.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  bucketPivot.add(bucketShell);

  const bucketPistonTargetAnchor = new THREE.Object3D();
  bucketPistonTargetAnchor.position.set(0, 0.011, -0.004);
  bucketPivot.add(bucketPistonTargetAnchor);

  const liftPistonTurretAnchor = new THREE.Object3D();
  liftPistonTurretAnchor.position.set(-0.006, 0.007, 0.032);
  turretPivot.add(liftPistonTurretAnchor);

  const pistonLift = buildHydraulicPiston(NODE_NAMES.PISTON_LIFT);
  const pistonStick = buildHydraulicPiston(NODE_NAMES.PISTON_STICK);
  const pistonBucket = buildHydraulicPiston(NODE_NAMES.PISTON_BUCKET);
  turretPivot.add(pistonLift, pistonStick, pistonBucket);

  turretPivot.rotation.y = KINEMATIC_LIMITS.turretY.initial;
  boomPivot.rotation.x = KINEMATIC_LIMITS.boomX.initial;
  stickPivot.rotation.x = KINEMATIC_LIMITS.stickX.initial;
  bucketPivot.rotation.x = KINEMATIC_LIMITS.bucketX.initial;

  const anchorA = new THREE.Vector3();
  const anchorB = new THREE.Vector3();

  function updatePistons() {
    excavatorRoot.updateMatrixWorld(true);

    liftPistonTurretAnchor.getWorldPosition(anchorA);
    liftPistonBoomAnchor.getWorldPosition(anchorB);
    updatePistonBetweenAnchors(pistonLift, turretPivot, anchorA, anchorB);

    stickPistonBoomAnchor.getWorldPosition(anchorA);
    stickPistonLugAnchor.getWorldPosition(anchorB);
    updatePistonBetweenAnchors(pistonStick, turretPivot, anchorA, anchorB);

    bucketPistonStickAnchor.getWorldPosition(anchorA);
    bucketPistonTargetAnchor.getWorldPosition(anchorB);
    updatePistonBetweenAnchors(pistonBucket, turretPivot, anchorA, anchorB);
  }

  updatePistons();

  let prevPowerOn: boolean | null = null;
  let startupStartMs = -1;

  return {
    root: excavatorRoot,
    nodes: {
      chassis,
      trackLeft,
      trackRight,
      turretPivot,
      cab,
      boomPivot,
      stickPivot,
      bucketPivot,
      pistonLift,
      pistonStick,
      pistonBucket,
    },
    applyPose(pose: ExcavatorPose, nowMs = performance.now()) {
      if (prevPowerOn !== null && !prevPowerOn && pose.powerOn) {
        startupStartMs = nowMs;
      } else if (!pose.powerOn) {
        startupStartMs = -1;
      }
      prevPowerOn = pose.powerOn;

      const startupElapsedSec = startupStartMs >= 0 ? (nowMs - startupStartMs) * 0.001 : Infinity;
      const isStarting = pose.powerOn && startupElapsedSec >= 0 && startupElapsedSec < 0.75;

      excavatorRoot.position.set(pose.x, 0, pose.z);
      excavatorRoot.rotation.y = pose.heading;
      turretPivot.rotation.y = pose.turretY;

      // Vibración de arranque e idle diésel cuando está encendida
      if (isStarting) {
        const decay = 1 - startupElapsedSec / 0.75;
        const crankVibration = Math.sin(startupElapsedSec * 58) * 0.0011 * decay;
        const crankRoll = Math.sin(startupElapsedSec * 44) * 0.032 * decay;
        turretPivot.position.y = EXCAVATOR_SPECS.turret.pivotYOffsetM + crankVibration;
        cab.rotation.z = crankRoll;
        boomPivot.rotation.x = pose.boomX + Math.sin(startupElapsedSec * 36) * 0.018 * decay;
      } else if (pose.powerOn) {
        const idlePurr = Math.sin(nowMs * 0.045) * 0.00018;
        turretPivot.position.y = EXCAVATOR_SPECS.turret.pivotYOffsetM + idlePurr;
        cab.rotation.z = 0;
        boomPivot.rotation.x = pose.boomX;
      } else {
        turretPivot.position.y = EXCAVATOR_SPECS.turret.pivotYOffsetM;
        cab.rotation.z = 0;
        boomPivot.rotation.x = pose.boomX;
      }

      stickPivot.rotation.x = pose.stickX;
      bucketPivot.rotation.x = pose.bucketX;

      trackLeftTex.offset.y = -(pose.trackLeftOffset / EXCAVATOR_SPECS.track.lengthM) * 3.2;
      trackRightTex.offset.y = -(pose.trackRightOffset / EXCAVATOR_SPECS.track.lengthM) * 3.2;

      // Destello doble de encendido en el foquito LED
      if (isStarting && pose.lightOn) {
        const flashPulse = Math.sin(startupElapsedSec * Math.PI * 6) > 0 ? 5.5 : 1.1;
        ledMat.emissiveIntensity = flashPulse;
        ledLight.intensity = flashPulse > 3 ? 0.12 : 0.025;
      } else {
        ledMat.emissiveIntensity = pose.lightOn ? 3.2 : 0.08;
        ledLight.intensity = pose.lightOn ? 0.06 : 0;
      }

      musicNotesGroup.visible = Boolean(pose.musicOn);
      if (pose.musicOn) {
        const t = nowMs * 0.001;
        const cycleSec = 2.2;
        for (let i = 0; i < musicNotes.length; i++) {
          const note = musicNotes[i];
          const u = ((t / cycleSec) + note.phase) % 1;
          const fadeIn = u < 0.2 ? u / 0.2 : 1;
          const fadeOut = u > 0.7 ? (1 - u) / 0.3 : 1;
          note.mat.opacity = Math.max(0, Math.min(1, fadeIn * fadeOut)) * 0.95;
          note.mat.rotation = Math.sin(t * 3.0 + i * 1.3) * 0.2;

          const y = 0.033 + u * 0.044;
          const x = note.xBase + Math.sin(t * 2.6 + note.phase * Math.PI * 2) * 0.0045;
          const z = note.zBase + Math.cos(t * 2.1 + note.phase * Math.PI * 2) * 0.003;
          note.sprite.position.set(x, y, z);

          const s = note.scale * (0.75 + 0.35 * Math.sin(u * Math.PI));
          note.sprite.scale.set(s, s, 1);
        }
      }

      updatePistons();
    },
  };
}

export type CameraPreset = 'iso' | 'front' | 'back' | 'left' | 'right' | 'top';

export interface TwinViewportHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  model: ReturnType<typeof buildExcavatorModel>;
  setCameraPreset: (preset: CameraPreset, followTarget?: boolean) => void;
  resize: () => void;
  render: () => void;
  dispose: () => void;
  exportGLBBlob: () => Promise<Blob>;
}

export function createTwinViewport(containerEl: HTMLElement): TwinViewportHandle {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#020617');
  scene.fog = new THREE.Fog('#020617', 0.55, 1.8);

  const width = Math.max(300, containerEl.clientWidth || 640);
  const height = Math.max(240, containerEl.clientHeight || 420);

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.005, 6);
  camera.position.set(0.18, 0.14, 0.22);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.09;
  controls.maxDistance = 0.95;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, 0.032, 0.02);
  controls.update();

  const hemiLight = new THREE.HemisphereLight('#e2e8f0', '#0f172a', 1.15);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff7ed', 2.2);
  keyLight.position.set(0.28, 0.45, 0.24);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.05;
  keyLight.shadow.camera.far = 1.2;
  const d = 0.28;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.001;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#93c5fd', 0.65);
  fillLight.position.set(-0.25, 0.2, -0.2);
  scene.add(fillLight);

  const floorGeo = new THREE.PlaneGeometry(10, 10);
  const floorMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.92,
    metalness: 0.05,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(10, 250, '#334155', '#1e293b');
  grid.position.y = 0.0002;
  scene.add(grid);

  const model = buildExcavatorModel();
  scene.add(model.root);

  function setCameraPreset(preset: CameraPreset, followTarget = true) {
    const cx = followTarget ? model.root.position.x : 0;
    const cz = followTarget ? model.root.position.z : 0;
    const target = new THREE.Vector3(cx, 0.032, cz + 0.015);
    const dist = 0.24;

    switch (preset) {
      case 'front':
        camera.position.set(cx, 0.055, cz + dist);
        break;
      case 'back':
        camera.position.set(cx, 0.065, cz - dist);
        break;
      case 'left':
        camera.position.set(cx + dist, 0.055, cz + 0.015);
        break;
      case 'right':
        camera.position.set(cx - dist, 0.055, cz + 0.015);
        break;
      case 'top':
        camera.position.set(cx, 0.28, cz + 0.02);
        break;
      case 'iso':
      default:
        camera.position.set(cx + 0.17, 0.13, cz + 0.20);
        break;
    }
    controls.target.copy(target);
    controls.update();
  }

  function resize() {
    const w = containerEl.clientWidth;
    const h = containerEl.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function render() {
    controls.update();
    renderer.render(scene, camera);
  }

  function dispose() {
    controls.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === containerEl) {
      containerEl.removeChild(renderer.domElement);
    }
  }

  return {
    scene,
    camera,
    renderer,
    controls,
    model,
    setCameraPreset,
    resize,
    render,
    dispose,
    async exportGLBBlob() {
      const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
      const exporter = new GLTFExporter();
      return new Promise<Blob>((resolve, reject) => {
        exporter.parse(
          model.root,
          (result) => {
            if (result instanceof ArrayBuffer) {
              resolve(new Blob([result], { type: 'model/gltf-binary' }));
            } else {
              resolve(new Blob([JSON.stringify(result)], { type: 'model/gltf+json' }));
            }
          },
          (err) => reject(err),
          { binary: true },
        );
      });
    },
  };
}
