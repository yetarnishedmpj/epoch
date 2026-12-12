import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  HexTile,
  RiverPath,
  Terrain,
  WorldArmy,
  WorldSettlement,
} from "./api.js";

interface TradeRouteLike {
  readonly id: string;
  readonly fromSettlementId: string;
  readonly toSettlementId: string;
}

interface World3DMapProps {
  readonly tiles: readonly HexTile[];
  readonly rivers?: readonly RiverPath[];
  readonly settlements: readonly WorldSettlement[];
  readonly armies?: readonly WorldArmy[];
  readonly tradeRoutes?: readonly TradeRouteLike[];
  readonly month?: number;
  readonly selectedSettlementId: string | null;
  readonly selectedTileKey?: string | null;
  readonly resetCameraSignal?: number;
  readonly onSelectSettlement: (settlementId: string) => void;
  readonly onSelectTile?: (tile: HexTile) => void;
}

const TERRAIN_COLOR: Record<Terrain, THREE.Color> = {
  ocean: new THREE.Color(0x0f3247),
  plains: new THREE.Color(0x739652),
  forest: new THREE.Color(0x2e6138),
  hills: new THREE.Color(0x8c7f57),
  mountains: new THREE.Color(0x7c858e),
};

const CIV_COLOR: Record<string, number> = {
  "cinder-crown": 0xe07a3f,
  "river-compact": 0x4cc3d9,
};

const HEX_RADIUS = 1.05;
const SQRT3 = Math.sqrt(3);
const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 12.2, 13.4);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 0);

function axialToWorld(q: number, r: number): { x: number; z: number } {
  return {
    x: HEX_RADIUS * (SQRT3 * q + (SQRT3 / 2) * r),
    z: HEX_RADIUS * (1.5 * r),
  };
}

function tileHeight(tile: HexTile): number {
  if (tile.terrain === "ocean") return -0.18;
  if (tile.terrain === "mountains") return 1.35 + tile.elevation * 0.7;
  if (tile.terrain === "hills") return 0.72 + tile.elevation * 0.36;
  return 0.38 + tile.elevation * 0.24;
}

function seasonLighting(month: number): {
  sky: number;
  hemiSky: number;
  hemiGround: number;
  sunColor: number;
  sunIntensity: number;
} {
  const m = ((month - 1) % 12) + 1;
  if (m <= 3) {
    // Spring
    return {
      sky: 0x0a1924,
      hemiSky: 0xd8eef5,
      hemiGround: 0x1a2c24,
      sunColor: 0xffe8c2,
      sunIntensity: 1.55,
    };
  }
  if (m <= 6) {
    // Summer
    return {
      sky: 0x0c1f2e,
      hemiSky: 0xe6f4ff,
      hemiGround: 0x223322,
      sunColor: 0xfff0c4,
      sunIntensity: 1.75,
    };
  }
  if (m <= 9) {
    // Autumn
    return {
      sky: 0x161822,
      hemiSky: 0xf4dcc0,
      hemiGround: 0x2a2118,
      sunColor: 0xffc685,
      sunIntensity: 1.5,
    };
  }
  // Winter
  return {
    sky: 0x0c1826,
    hemiSky: 0xdbe9ff,
    hemiGround: 0x1d2633,
    sunColor: 0xe3efff,
    sunIntensity: 1.35,
  };
}

interface SampledTile {
  tile: HexTile;
  x: number;
  z: number;
  h: number;
  color: THREE.Color;
}

function sampleTerrainAt(
  x: number,
  z: number,
  sampledTiles: readonly SampledTile[],
): { height: number; color: THREE.Color; nearest: HexTile | null } {
  let weightSum = 0;
  let heightSum = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let nearest: HexTile | null = null;
  let nearestDistSq = Infinity;

  const sigmaSq = 1.45;
  for (const s of sampledTiles) {
    const dx = x - s.x;
    const dz = z - s.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < nearestDistSq) {
      nearestDistSq = dSq;
      nearest = s.tile;
    }
    if (dSq > 12) continue;
    const w = Math.exp(-dSq / sigmaSq);
    weightSum += w;
    heightSum += s.h * w;
    rSum += s.color.r * w;
    gSum += s.color.g * w;
    bSum += s.color.b * w;
  }

  if (weightSum < 0.01) {
    return {
      height: -0.25,
      color: TERRAIN_COLOR.ocean.clone(),
      nearest,
    };
  }

  const avgH = heightSum / weightSum;
  // Blend smoothly into seabed at edges of sampled region
  const edgeFade = Math.min(1, weightSum / 0.35);
  const finalH = -0.25 + (avgH + 0.25) * edgeFade;
  const color = new THREE.Color(
    rSum / weightSum,
    gSum / weightSum,
    bSum / weightSum,
  );
  if (finalH > 0.02 && finalH < 0.22) {
    // Warm sandy shoreline tint
    color.lerp(new THREE.Color(0xcab88a), 0.38);
  }
  return { height: finalH, color, nearest };
}

function createNameplateSprite(
  label: string,
  accentColor: string,
): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
} {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(10, 18, 17, 0.9)";
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(10, 12, 300, 48, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#faf2dc";
  ctx.font = "600 24px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 160, 36);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.55, 0.58, 1);
  return { sprite, texture, material };
}

interface CaravanTrack {
  mesh: THREE.Mesh;
  curve: THREE.CatmullRomCurve3;
  speed: number;
  offset: number;
}

interface SceneHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  waterUniforms: {
    uTime: { value: number };
    uDeepColor: { value: THREE.Color };
    uShallowColor: { value: THREE.Color };
  };
  worldGroup: THREE.Group;
  selectionGroup: THREE.Group;
  cloudGroup: THREE.Group;
  terrainMesh: THREE.Mesh | null;
  sampledTiles: SampledTile[];
  clickableSettlements: THREE.Object3D[];
  settlementMaterials: Map<string, THREE.MeshStandardMaterial>;
  selectionRing: THREE.Mesh | null;
  caravans: CaravanTrack[];
}

export function World3DMap({
  tiles,
  rivers = [],
  settlements,
  armies = [],
  tradeRoutes = [],
  month = 1,
  selectedSettlementId,
  selectedTileKey = null,
  resetCameraSignal = 0,
  onSelectSettlement,
  onSelectTile,
}: World3DMapProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const onSelectSettlementRef = useRef(onSelectSettlement);
  onSelectSettlementRef.current = onSelectSettlement;
  const onSelectTileRef = useRef(onSelectTile);
  onSelectTileRef.current = onSelectTile;

  // Mount Three.js scene, renderer, water shader, clouds, OrbitControls, and ResizeObserver once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = Math.max(host.clientWidth, 680);
    const height = Math.max(host.clientHeight, 540);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1924);
    scene.fog = new THREE.FogExp2(0x0a1924, 0.013);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
    camera.position.copy(DEFAULT_CAMERA_POS);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    host.replaceChildren(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.minDistance = 6.5;
    controls.maxDistance = 28;
    controls.target.copy(DEFAULT_TARGET);

    const hemi = new THREE.HemisphereLight(0xd8eef5, 0x1a2c24, 0.9);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe8c2, 1.55);
    sun.position.set(12, 20, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    const waterUniforms = {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x092233) },
      uShallowColor: { value: new THREE.Color(0x1b5c73) },
    };

    const seaGeo = new THREE.CircleGeometry(54, 64);
    const seaMat = new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float wave = sin(pos.x * 0.7 + uTime * 1.1) * 0.025 + cos(pos.y * 0.8 + uTime * 0.9) * 0.025;
          pos.z += wave;
          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        void main() {
          float dist = length(vWorldPos.xz);
          float coastal = exp(-dist * 0.09);
          float ripple = sin(vWorldPos.x * 2.2 + uTime * 1.4) * cos(vWorldPos.z * 2.1 - uTime * 1.1);
          vec3 color = mix(uDeepColor, uShallowColor, clamp(coastal + ripple * 0.06, 0.0, 1.0));
          float glint = pow(max(0.0, ripple), 5.0) * 0.14;
          gl_FragColor = vec4(color + glint, 1.0);
        }
      `,
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = 0.05;
    scene.add(sea);

    // Drifting atmospheric clouds
    const cloudGroup = new THREE.Group();
    const cloudGeo = new THREE.SphereGeometry(0.95, 14, 10);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8fb,
      transparent: true,
      opacity: 0.22,
      roughness: 1,
      depthWrite: false,
    });
    const cloudSeeds = [
      [-6, 4.8, -5],
      [4, 5.1, -7],
      [-8, 4.6, 3],
      [7, 5.0, 4],
      [0, 5.4, 7],
    ];
    const cloudOffsets: readonly (readonly [number, number, number])[] = [
      [0, 0, 1.0],
      [0.85, 0.15, 0.72],
      [-0.78, -0.1, 0.68],
    ];
    for (const [cx, cy, cz] of cloudSeeds) {
      const puff = new THREE.Group();
      for (const [ox, oz, s] of cloudOffsets) {
        const m = new THREE.Mesh(cloudGeo, cloudMat);
        m.scale.set(s * 1.4, s * 0.45, s);
        m.position.set(ox, 0, oz);
        puff.add(m);
      }
      puff.position.set(cx!, cy!, cz!);
      cloudGroup.add(puff);
    }
    scene.add(cloudGroup);

    const worldGroup = new THREE.Group();
    const selectionGroup = new THREE.Group();
    scene.add(worldGroup);
    scene.add(selectionGroup);

    const handle: SceneHandle = {
      scene,
      camera,
      controls,
      hemi,
      sun,
      waterUniforms,
      worldGroup,
      selectionGroup,
      cloudGroup,
      terrainMesh: null,
      sampledTiles: [],
      clickableSettlements: [],
      settlementMaterials: new Map(),
      selectionRing: null,
      caravans: [],
    };
    sceneRef.current = handle;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const handlePointerMove = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const settlementHits = raycaster.intersectObjects(
        handle.clickableSettlements,
        false,
      );
      if (settlementHits.length > 0) {
        renderer.domElement.style.cursor = "pointer";
        return;
      }
      if (handle.terrainMesh) {
        const terrainHits = raycaster.intersectObject(
          handle.terrainMesh,
          false,
        );
        renderer.domElement.style.cursor =
          terrainHits.length > 0 ? "pointer" : "grab";
        return;
      }
      renderer.domElement.style.cursor = "grab";
    };

    const handlePointerDown = (event: PointerEvent) => {
      downX = event.clientX;
      downY = event.clientY;
    };

    const handlePointerUp = (event: PointerEvent) => {
      const dist = Math.hypot(event.clientX - downX, event.clientY - downY);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const settlementHits = raycaster.intersectObjects(
        handle.clickableSettlements,
        false,
      );
      const firstSettlement = settlementHits[0]?.object;
      if (firstSettlement) {
        const settlementId = firstSettlement.userData.settlementId as
          | string
          | undefined;
        if (settlementId) {
          onSelectSettlementRef.current(settlementId);
          return;
        }
      }

      if (handle.terrainMesh && onSelectTileRef.current) {
        const terrainHits = raycaster.intersectObject(
          handle.terrainMesh,
          false,
        );
        const hitPoint = terrainHits[0]?.point;
        if (hitPoint) {
          const { nearest } = sampleTerrainAt(
            hitPoint.x,
            hitPoint.z,
            handle.sampledTiles,
          );
          if (nearest) onSelectTileRef.current(nearest);
        }
      }
    };

    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 320);
      const h = Math.max(Math.floor(entry.contentRect.height), 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    let frameId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      const elapsed = clock.getElapsedTime();
      waterUniforms.uTime.value = elapsed;

      if (handle.selectionRing) {
        const pulse = 1 + Math.sin(elapsed * 3.2) * 0.06;
        handle.selectionRing.scale.set(pulse, pulse, 1);
      }

      for (const caravan of handle.caravans) {
        const t = (elapsed * caravan.speed + caravan.offset) % 1;
        const pos = caravan.curve.getPointAt(t);
        caravan.mesh.position.copy(pos);
      }

      handle.cloudGroup.children.forEach((cloud, idx) => {
        cloud.position.x += 0.003 * (idx % 2 === 0 ? 1 : -0.7);
        if (cloud.position.x > 12) cloud.position.x = -12;
        if (cloud.position.x < -12) cloud.position.x = 12;
      });

      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      controls.dispose();
      seaGeo.dispose();
      seaMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Update seasonal lighting & fog when month changes
  useEffect(() => {
    const handle = sceneRef.current;
    if (!handle) return;
    const mood = seasonLighting(month);
    handle.scene.background = new THREE.Color(mood.sky);
    handle.scene.fog = new THREE.FogExp2(mood.sky, 0.013);
    handle.hemi.color.setHex(mood.hemiSky);
    handle.hemi.groundColor.setHex(mood.hemiGround);
    handle.sun.color.setHex(mood.sunColor);
    handle.sun.intensity = mood.sunIntensity;
  }, [month]);

  // Reset camera when requested
  useEffect(() => {
    if (resetCameraSignal === 0) return;
    const handle = sceneRef.current;
    if (!handle) return;
    handle.camera.position.copy(DEFAULT_CAMERA_POS);
    handle.controls.target.copy(DEFAULT_TARGET);
    handle.controls.update();
  }, [resetCameraSignal]);

  // Rebuild continuous sculpted terrain & world features when world data changes
  useEffect(() => {
    const handle = sceneRef.current;
    if (!handle) return;

    const disposables: Array<{ dispose: () => void }> = [];
    handle.worldGroup.clear();
    handle.clickableSettlements = [];
    handle.settlementMaterials.clear();
    handle.caravans = [];
    handle.terrainMesh = null;

    const sampledTiles: SampledTile[] = tiles.map((tile) => {
      const { x, z } = axialToWorld(tile.q, tile.r);
      return {
        tile,
        x,
        z,
        h: tileHeight(tile),
        color: TERRAIN_COLOR[tile.terrain],
      };
    });
    handle.sampledTiles = sampledTiles;

    // Continuous 96x96 vertex-colored sculpted continent mesh
    const terrainGeo = new THREE.PlaneGeometry(24, 24, 96, 96);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);

    for (let i = 0; i < posAttr.count; i += 1) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const sample = sampleTerrainAt(vx, vz, sampledTiles);
      posAttr.setY(i, sample.height);
      colors[i * 3] = sample.color.r;
      colors[i * 3 + 1] = sample.color.g;
      colors[i * 3 + 2] = sample.color.b;
    }
    terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.04,
    });
    disposables.push(terrainGeo, terrainMat);
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = true;
    handle.terrainMesh = terrainMesh;
    handle.worldGroup.add(terrainMesh);

    // Forest canopies and snow peaks placed smoothly on the sculpted surface
    const treeGeo = new THREE.SphereGeometry(0.22, 16, 12);
    const treeMat = new THREE.MeshStandardMaterial({
      color: 0x1e4c27,
      roughness: 0.82,
    });
    const capGeo = new THREE.SphereGeometry(0.42, 20, 14);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xe6eef3,
      roughness: 0.65,
    });
    disposables.push(treeGeo, treeMat, capGeo, capMat);

    for (const s of sampledTiles) {
      if (s.tile.terrain === "forest") {
        for (const [ox, oz] of [
          [-0.26, -0.15],
          [0.24, 0.18],
          [0.04, -0.28],
        ]) {
          const sx = s.x + ox!;
          const sz = s.z + oz!;
          const groundY = sampleTerrainAt(sx, sz, sampledTiles).height;
          const tree = new THREE.Mesh(treeGeo, treeMat);
          tree.scale.set(1, 1.25, 1);
          tree.position.set(sx, groundY + 0.14, sz);
          tree.castShadow = true;
          handle.worldGroup.add(tree);
        }
      }
      if (s.tile.terrain === "mountains") {
        const groundY = sampleTerrainAt(s.x, s.z, sampledTiles).height;
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.scale.set(1.05, 0.85, 1.05);
        cap.position.set(s.x, groundY - 0.04, s.z);
        cap.castShadow = true;
        handle.worldGroup.add(cap);
      }
    }

    // Rivers flowing smoothly across terrain
    for (const river of rivers) {
      if (river.tiles.length < 2) continue;
      const pts = river.tiles.map((coord) => {
        const { x, z } = axialToWorld(coord.q, coord.r);
        const y = sampleTerrainAt(x, z, sampledTiles).height + 0.04;
        return new THREE.Vector3(x, y, z);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.08, 10, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: 0x4bb4e6,
        roughness: 0.16,
        metalness: 0.12,
      });
      disposables.push(tubeGeo, tubeMat);
      handle.worldGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    }

    // Settlements
    const settlementCoords = new Map<string, THREE.Vector3>();
    for (const settlement of settlements) {
      const { x, z } = axialToWorld(
        settlement.location.q,
        settlement.location.r,
      );
      const baseY = sampleTerrainAt(x, z, sampledTiles).height;
      settlementCoords.set(settlement.id, new THREE.Vector3(x, baseY, z));
      const color = CIV_COLOR[settlement.civilizationId] ?? 0xd8b569;

      const baseGeo = new THREE.CylinderGeometry(0.36, 0.42, 0.36, 24);
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0xbfb49b,
        roughness: 0.68,
      });
      const towerGeo = new THREE.CylinderGeometry(0.19, 0.23, 0.48, 24);
      const roofGeo = new THREE.SphereGeometry(0.24, 24, 16);
      const factionMat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.4,
      });
      disposables.push(baseGeo, baseMat, towerGeo, roofGeo, factionMat);
      handle.settlementMaterials.set(settlement.id, factionMat);

      const base = new THREE.Mesh(baseGeo, baseMat);
      base.position.set(x, baseY + 0.12, z);
      base.castShadow = true;
      base.userData = { settlementId: settlement.id };
      handle.clickableSettlements.push(base);
      handle.worldGroup.add(base);

      const tower = new THREE.Mesh(towerGeo, baseMat);
      tower.position.set(x, baseY + 0.44, z);
      tower.castShadow = true;
      tower.userData = { settlementId: settlement.id };
      handle.clickableSettlements.push(tower);
      handle.worldGroup.add(tower);

      const roof = new THREE.Mesh(roofGeo, factionMat);
      roof.scale.set(1, 1.15, 1);
      roof.position.set(x, baseY + 0.72, z);
      roof.castShadow = true;
      roof.userData = { settlementId: settlement.id };
      handle.clickableSettlements.push(roof);
      handle.worldGroup.add(roof);

      const accentHex =
        settlement.civilizationId === "cinder-crown" ? "#e07a3f" : "#4cc3d9";
      const nameplate = createNameplateSprite(settlement.name, accentHex);
      nameplate.sprite.position.set(x, baseY + 1.44, z);
      disposables.push(nameplate.texture, nameplate.material);
      handle.worldGroup.add(nameplate.sprite);
    }

    // Animated trade route arcs & caravans
    const caravanGeo = new THREE.SphereGeometry(0.1, 12, 10);
    const caravanMat = new THREE.MeshStandardMaterial({
      color: 0xf7db88,
      emissive: 0x6b4d12,
      roughness: 0.3,
    });
    const routeMat = new THREE.MeshBasicMaterial({
      color: 0xf3cf7a,
      transparent: true,
      opacity: 0.35,
    });
    disposables.push(caravanGeo, caravanMat, routeMat);

    tradeRoutes.forEach((route, idx) => {
      const from = settlementCoords.get(route.fromSettlementId);
      const to = settlementCoords.get(route.toSettlementId);
      if (!from || !to) return;
      const mid = from
        .clone()
        .add(to)
        .multiplyScalar(0.5)
        .add(new THREE.Vector3(0, 0.85, 0));
      const curve = new THREE.CatmullRomCurve3([
        from.clone().add(new THREE.Vector3(0, 0.25, 0)),
        mid,
        to.clone().add(new THREE.Vector3(0, 0.25, 0)),
      ]);
      const arcGeo = new THREE.TubeGeometry(curve, 24, 0.025, 6, false);
      disposables.push(arcGeo);
      handle.worldGroup.add(new THREE.Mesh(arcGeo, routeMat));

      const caravan = new THREE.Mesh(caravanGeo, caravanMat);
      caravan.castShadow = true;
      handle.worldGroup.add(caravan);
      handle.caravans.push({
        mesh: caravan,
        curve,
        speed: 0.14,
        offset: (idx * 0.37) % 1,
      });
    });

    // Armies
    for (const army of armies) {
      const { x, z } = axialToWorld(army.location.q, army.location.r);
      const baseY = sampleTerrainAt(x, z, sampledTiles).height;
      const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.65, 12);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0xe6d6b5 });
      const bannerGeo = new THREE.SphereGeometry(0.16, 16, 12);
      const bannerMat = new THREE.MeshStandardMaterial({
        color: CIV_COLOR[army.civilizationId] ?? 0xd8b569,
        roughness: 0.4,
      });
      disposables.push(poleGeo, poleMat, bannerGeo, bannerMat);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(x + 0.46, baseY + 0.32, z - 0.38);
      pole.castShadow = true;
      handle.worldGroup.add(pole);

      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.scale.set(1, 1.35, 1);
      banner.position.set(x + 0.46, baseY + 0.68, z - 0.38);
      banner.castShadow = true;
      handle.worldGroup.add(banner);
    }

    return () => {
      handle.worldGroup.clear();
      handle.caravans = [];
      handle.terrainMesh = null;
      for (const item of disposables) item.dispose();
    };
  }, [tiles, rivers, settlements, armies, tradeRoutes]);

  // Update selection ring & highlight without rebuilding terrain or moving camera
  useEffect(() => {
    const handle = sceneRef.current;
    if (!handle) return;

    const disposables: Array<{ dispose: () => void }> = [];
    handle.selectionGroup.clear();
    handle.selectionRing = null;

    for (const [id, mat] of handle.settlementMaterials.entries()) {
      mat.emissive.setHex(id === selectedSettlementId ? 0x443311 : 0x000000);
    }

    const selected = settlements.find((s) => s.id === selectedSettlementId);
    if (selected) {
      const { x, z } = axialToWorld(selected.location.q, selected.location.r);
      const baseY = sampleTerrainAt(x, z, handle.sampledTiles).height;
      const ringGeo = new THREE.RingGeometry(0.58, 0.74, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf7db88,
        side: THREE.DoubleSide,
      });
      disposables.push(ringGeo, ringMat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, baseY + 0.06, z);
      handle.selectionRing = ring;
      handle.selectionGroup.add(ring);
    } else if (selectedTileKey) {
      const [qStr, rStr] = selectedTileKey.split(",");
      const q = Number(qStr);
      const r = Number(rStr);
      if (Number.isFinite(q) && Number.isFinite(r)) {
        const { x, z } = axialToWorld(q, r);
        const baseY = sampleTerrainAt(x, z, handle.sampledTiles).height;
        const ringGeo = new THREE.RingGeometry(0.5, 0.64, 32);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x4cc3d9,
          side: THREE.DoubleSide,
        });
        disposables.push(ringGeo, ringMat);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, baseY + 0.06, z);
        handle.selectionRing = ring;
        handle.selectionGroup.add(ring);
      }
    }

    return () => {
      handle.selectionGroup.clear();
      handle.selectionRing = null;
      for (const item of disposables) item.dispose();
    };
  }, [selectedSettlementId, selectedTileKey, settlements]);

  return (
    <div
      ref={hostRef}
      className="hex-map"
      role="img"
      aria-label="Three.js 3D interactive world map"
    />
  );
}
