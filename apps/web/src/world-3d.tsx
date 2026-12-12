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

interface World3DMapProps {
  readonly tiles: readonly HexTile[];
  readonly rivers?: readonly RiverPath[];
  readonly settlements: readonly WorldSettlement[];
  readonly armies?: readonly WorldArmy[];
  readonly selectedSettlementId: string | null;
  readonly selectedTileKey?: string | null;
  readonly resetCameraSignal?: number;
  readonly onSelectSettlement: (settlementId: string) => void;
  readonly onSelectTile?: (tile: HexTile) => void;
}

const TERRAIN_COLOR: Record<Terrain, number> = {
  ocean: 0x133c55,
  plains: 0x6f9150,
  forest: 0x2d5e37,
  hills: 0x877a54,
  mountains: 0x767f87,
};

const CIV_COLOR: Record<string, number> = {
  "cinder-crown": 0xe07a3f,
  "river-compact": 0x4cc3d9,
};

const HEX_RADIUS = 1.05;
const SQRT3 = Math.sqrt(3);
const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 12.6, 13.8);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 0);

function axialToWorld(q: number, r: number): { x: number; z: number } {
  return {
    x: HEX_RADIUS * (SQRT3 * q + (SQRT3 / 2) * r),
    z: HEX_RADIUS * (1.5 * r),
  };
}

function tileHeight(tile: HexTile): number {
  if (tile.terrain === "ocean") return 0.16;
  if (tile.terrain === "mountains") return 1.18 + tile.elevation * 0.62;
  if (tile.terrain === "hills") return 0.66 + tile.elevation * 0.35;
  return 0.36 + tile.elevation * 0.25;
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

interface SceneHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  worldGroup: THREE.Group;
  selectionGroup: THREE.Group;
  clickableMeshes: THREE.Object3D[];
  tileMaterials: Map<string, THREE.MeshStandardMaterial>;
  settlementMaterials: Map<string, THREE.MeshStandardMaterial>;
  selectionRing: THREE.Mesh | null;
}

export function World3DMap({
  tiles,
  rivers = [],
  settlements,
  armies = [],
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

  // Mount Three.js scene, renderer, OrbitControls, and ResizeObserver once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = Math.max(host.clientWidth, 680);
    const height = Math.max(host.clientHeight, 540);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09161f);
    scene.fog = new THREE.FogExp2(0x09161f, 0.014);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 140);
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

    const hemi = new THREE.HemisphereLight(0xd8eef5, 0x16241f, 0.9);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe6ba, 1.6);
    sun.position.set(12, 20, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    const seaGeo = new THREE.CircleGeometry(48, 48);
    const seaMat = new THREE.MeshStandardMaterial({
      color: 0x0c283a,
      roughness: 0.2,
      metalness: 0.28,
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = 0.05;
    sea.receiveShadow = true;
    scene.add(sea);

    const worldGroup = new THREE.Group();
    const selectionGroup = new THREE.Group();
    scene.add(worldGroup);
    scene.add(selectionGroup);

    const handle: SceneHandle = {
      scene,
      camera,
      controls,
      worldGroup,
      selectionGroup,
      clickableMeshes: [],
      tileMaterials: new Map(),
      settlementMaterials: new Map(),
      selectionRing: null,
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
      const hits = raycaster.intersectObjects(handle.clickableMeshes, false);
      renderer.domElement.style.cursor = hits.length > 0 ? "pointer" : "grab";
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
      const hits = raycaster.intersectObjects(handle.clickableMeshes, false);
      const firstHit = hits[0]?.object;
      if (!firstHit) return;
      const settlementId = firstHit.userData.settlementId as string | undefined;
      if (settlementId) {
        onSelectSettlementRef.current(settlementId);
        return;
      }
      const tile = firstHit.userData.tile as HexTile | undefined;
      if (tile && onSelectTileRef.current) {
        onSelectTileRef.current(tile);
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
      if (handle.selectionRing) {
        const pulse = 1 + Math.sin(elapsed * 3.2) * 0.06;
        handle.selectionRing.scale.set(pulse, pulse, 1);
      }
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
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Reset camera when requested
  useEffect(() => {
    if (resetCameraSignal === 0) return;
    const handle = sceneRef.current;
    if (!handle) return;
    handle.camera.position.copy(DEFAULT_CAMERA_POS);
    handle.controls.target.copy(DEFAULT_TARGET);
    handle.controls.update();
  }, [resetCameraSignal]);

  // Rebuild world geometry when world data changes (without resetting camera)
  useEffect(() => {
    const handle = sceneRef.current;
    if (!handle) return;

    const disposables: Array<{ dispose: () => void }> = [];
    handle.worldGroup.clear();
    handle.clickableMeshes = [];
    handle.tileMaterials.clear();
    handle.settlementMaterials.clear();

    // Smooth organic mound profile (y: 0 -> 1) with no sharp edges
    const moundProfile = [
      new THREE.Vector2(HEX_RADIUS * 1.06, 0),
      new THREE.Vector2(HEX_RADIUS * 1.04, 0.42),
      new THREE.Vector2(HEX_RADIUS * 0.94, 0.72),
      new THREE.Vector2(HEX_RADIUS * 0.72, 0.92),
      new THREE.Vector2(HEX_RADIUS * 0.38, 0.99),
      new THREE.Vector2(0, 1),
    ];
    const terrainGeo = new THREE.LatheGeometry(moundProfile, 32);
    disposables.push(terrainGeo);

    const tileByCoord = new Map(tiles.map((t) => [`${t.q},${t.r}`, t]));

    for (const tile of tiles) {
      const { x, z } = axialToWorld(tile.q, tile.r);
      const h = tileHeight(tile);
      const mat = new THREE.MeshStandardMaterial({
        color: TERRAIN_COLOR[tile.terrain],
        roughness: tile.terrain === "ocean" ? 0.2 : 0.86,
        metalness: tile.terrain === "ocean" ? 0.18 : 0.03,
      });
      disposables.push(mat);
      handle.tileMaterials.set(`${tile.q},${tile.r}`, mat);

      const mesh = new THREE.Mesh(terrainGeo, mat);
      mesh.scale.set(1, h, 1);
      mesh.position.set(x, 0, z);
      mesh.receiveShadow = true;
      mesh.castShadow = tile.terrain !== "ocean";
      mesh.userData = { tile };
      handle.clickableMeshes.push(mesh);
      handle.worldGroup.add(mesh);

      if (tile.terrain === "forest") {
        const treeGeo = new THREE.SphereGeometry(0.22, 16, 12);
        const treeMat = new THREE.MeshStandardMaterial({
          color: 0x1b4523,
          roughness: 0.82,
        });
        disposables.push(treeGeo, treeMat);
        for (const [ox, oz] of [
          [-0.26, -0.15],
          [0.24, 0.18],
          [0.04, -0.28],
        ]) {
          const tree = new THREE.Mesh(treeGeo, treeMat);
          tree.scale.set(1, 1.25, 1);
          tree.position.set(x + ox!, h + 0.14, z + oz!);
          tree.castShadow = true;
          handle.worldGroup.add(tree);
        }
      }

      if (tile.terrain === "mountains") {
        const capGeo = new THREE.SphereGeometry(0.42, 20, 14);
        const capMat = new THREE.MeshStandardMaterial({
          color: 0xe3ebf0,
          roughness: 0.65,
        });
        disposables.push(capGeo, capMat);
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.scale.set(1.05, 0.85, 1.05);
        cap.position.set(x, h + 0.06, z);
        cap.castShadow = true;
        handle.worldGroup.add(cap);
      }
    }

    for (const river of rivers) {
      if (river.tiles.length < 2) continue;
      const pts = river.tiles.map((coord) => {
        const { x, z } = axialToWorld(coord.q, coord.r);
        const tile = tileByCoord.get(`${coord.q},${coord.r}`);
        const y = (tile ? tileHeight(tile) : 0.35) + 0.06;
        return new THREE.Vector3(x, y, z);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.09, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: 0x4bb4e6,
        roughness: 0.18,
        metalness: 0.1,
      });
      disposables.push(tubeGeo, tubeMat);
      handle.worldGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    }

    for (const settlement of settlements) {
      const { x, z } = axialToWorld(
        settlement.location.q,
        settlement.location.r,
      );
      const tile = tileByCoord.get(
        `${settlement.location.q},${settlement.location.r}`,
      );
      const baseY = tile ? tileHeight(tile) : 0.4;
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
      base.position.set(x, baseY + 0.14, z);
      base.castShadow = true;
      base.userData = { settlementId: settlement.id };
      handle.clickableMeshes.push(base);
      handle.worldGroup.add(base);

      const tower = new THREE.Mesh(towerGeo, baseMat);
      tower.position.set(x, baseY + 0.46, z);
      tower.castShadow = true;
      tower.userData = { settlementId: settlement.id };
      handle.clickableMeshes.push(tower);
      handle.worldGroup.add(tower);

      const roof = new THREE.Mesh(roofGeo, factionMat);
      roof.scale.set(1, 1.15, 1);
      roof.position.set(x, baseY + 0.74, z);
      roof.castShadow = true;
      roof.userData = { settlementId: settlement.id };
      handle.clickableMeshes.push(roof);
      handle.worldGroup.add(roof);

      const accentHex =
        settlement.civilizationId === "cinder-crown" ? "#e07a3f" : "#4cc3d9";
      const nameplate = createNameplateSprite(settlement.name, accentHex);
      nameplate.sprite.position.set(x, baseY + 1.48, z);
      disposables.push(nameplate.texture, nameplate.material);
      handle.worldGroup.add(nameplate.sprite);
    }

    for (const army of armies) {
      const { x, z } = axialToWorld(army.location.q, army.location.r);
      const tile = tileByCoord.get(`${army.location.q},${army.location.r}`);
      const baseY = tile ? tileHeight(tile) : 0.4;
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
      for (const item of disposables) item.dispose();
    };
  }, [tiles, rivers, settlements, armies]);

  // Update selection highlight & pulsing ring without rebuilding scene or moving camera
  useEffect(() => {
    const handle = sceneRef.current;
    if (!handle) return;

    const disposables: Array<{ dispose: () => void }> = [];
    handle.selectionGroup.clear();
    handle.selectionRing = null;

    for (const [key, mat] of handle.tileMaterials.entries()) {
      mat.emissive.setHex(key === selectedTileKey ? 0x453714 : 0x000000);
    }
    for (const [id, mat] of handle.settlementMaterials.entries()) {
      mat.emissive.setHex(id === selectedSettlementId ? 0x443311 : 0x000000);
    }

    const selected = settlements.find((s) => s.id === selectedSettlementId);
    if (selected) {
      const tile = tiles.find(
        (t) => t.q === selected.location.q && t.r === selected.location.r,
      );
      const { x, z } = axialToWorld(selected.location.q, selected.location.r);
      const baseY = tile ? tileHeight(tile) : 0.4;
      const ringGeo = new THREE.RingGeometry(0.58, 0.74, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf7db88,
        side: THREE.DoubleSide,
      });
      disposables.push(ringGeo, ringMat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, baseY + 0.04, z);
      handle.selectionRing = ring;
      handle.selectionGroup.add(ring);
    }

    return () => {
      handle.selectionGroup.clear();
      handle.selectionRing = null;
      for (const item of disposables) item.dispose();
    };
  }, [selectedSettlementId, selectedTileKey, settlements, tiles]);

  return (
    <div
      ref={hostRef}
      className="hex-map"
      role="img"
      aria-label="Three.js 3D interactive world map"
    />
  );
}
