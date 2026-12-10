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
  readonly onSelectSettlement: (settlementId: string) => void;
  readonly onSelectTile?: (tile: HexTile) => void;
}

const TERRAIN_COLOR: Record<Terrain, number> = {
  ocean: 0x163f59,
  plains: 0x6f8f4e,
  forest: 0x2f5e38,
  hills: 0x857852,
  mountains: 0x767d85,
};

const CIV_COLOR: Record<string, number> = {
  "cinder-crown": 0xe07a3f,
  "river-compact": 0x4cc3d9,
};

const HEX_RADIUS = 1.05;
const SQRT3 = Math.sqrt(3);

function axialToWorld(q: number, r: number): { x: number; z: number } {
  return {
    x: HEX_RADIUS * (SQRT3 * q + (SQRT3 / 2) * r),
    z: HEX_RADIUS * (1.5 * r),
  };
}

function tileHeight(tile: HexTile): number {
  if (tile.terrain === "ocean") return 0.18;
  if (tile.terrain === "mountains") return 1.15 + tile.elevation * 0.6;
  if (tile.terrain === "hills") return 0.65 + tile.elevation * 0.35;
  return 0.34 + tile.elevation * 0.25;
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
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(11, 21, 20, 0.86)";
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(8, 10, 240, 44, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fff6df";
  ctx.font = "600 24px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 128, 33);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.3, 0.58, 1);
  return { sprite, texture, material };
}

export function World3DMap({
  tiles,
  rivers = [],
  settlements,
  armies = [],
  selectedSettlementId,
  selectedTileKey = null,
  onSelectSettlement,
  onSelectTile,
}: World3DMapProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onSelectSettlementRef = useRef(onSelectSettlement);
  onSelectSettlementRef.current = onSelectSettlement;
  const onSelectTileRef = useRef(onSelectTile);
  onSelectTileRef.current = onSelectTile;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = Math.max(host.clientWidth, 640);
    const height = 490;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1514);
    scene.fog = new THREE.FogExp2(0x0b1514, 0.02);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 120);
    camera.position.set(0, 12.2, 13.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "auto";
    renderer.domElement.style.display = "block";
    host.replaceChildren(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.2;
    controls.minDistance = 6;
    controls.maxDistance = 26;

    const ambient = new THREE.AmbientLight(0xdce8e4, 0.8);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffe9c2, 1.45);
    sun.position.set(10, 18, 8);
    sun.castShadow = true;
    scene.add(sun);

    const disposables: Array<{ dispose: () => void }> = [];
    const clickableMeshes: THREE.Object3D[] = [];
    const hexGeo = new THREE.CylinderGeometry(
      HEX_RADIUS * 0.96,
      HEX_RADIUS * 0.96,
      1,
      6,
    );
    disposables.push(hexGeo);

    const tileByCoord = new Map(tiles.map((t) => [`${t.q},${t.r}`, t]));

    for (const tile of tiles) {
      const { x, z } = axialToWorld(tile.q, tile.r);
      const h = tileHeight(tile);
      const isTileSelected = `${tile.q},${tile.r}` === selectedTileKey;
      const mat = new THREE.MeshStandardMaterial({
        color: TERRAIN_COLOR[tile.terrain],
        roughness: tile.terrain === "ocean" ? 0.25 : 0.85,
        metalness: tile.terrain === "ocean" ? 0.15 : 0.05,
        emissive: isTileSelected ? 0x3b3112 : 0x000000,
      });
      disposables.push(mat);

      const mesh = new THREE.Mesh(hexGeo, mat);
      mesh.scale.set(1, h, 1);
      mesh.position.set(x, h / 2, z);
      mesh.receiveShadow = true;
      mesh.castShadow = tile.terrain !== "ocean";
      mesh.userData = { tile };
      clickableMeshes.push(mesh);
      scene.add(mesh);

      if (tile.terrain === "forest") {
        const treeGeo = new THREE.ConeGeometry(0.2, 0.55, 5);
        const treeMat = new THREE.MeshStandardMaterial({ color: 0x1d4224 });
        disposables.push(treeGeo, treeMat);
        for (const [ox, oz] of [
          [-0.25, -0.15],
          [0.22, 0.18],
          [0.05, -0.28],
        ]) {
          const tree = new THREE.Mesh(treeGeo, treeMat);
          tree.position.set(x + ox!, h + 0.27, z + oz!);
          scene.add(tree);
        }
      }

      if (tile.terrain === "mountains") {
        const capGeo = new THREE.ConeGeometry(0.42, 0.55, 6);
        const capMat = new THREE.MeshStandardMaterial({ color: 0xdbe3e8 });
        disposables.push(capGeo, capMat);
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.set(x, h + 0.26, z);
        scene.add(cap);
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
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.09, 6, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: 0x43a6d6,
        roughness: 0.2,
      });
      disposables.push(tubeGeo, tubeMat);
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));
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
      const isSelected = settlement.id === selectedSettlementId;

      const keepGeo = new THREE.BoxGeometry(0.55, 0.65, 0.55);
      const keepMat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.45,
        emissive: isSelected ? 0x554411 : 0x000000,
      });
      disposables.push(keepGeo, keepMat);
      const keep = new THREE.Mesh(keepGeo, keepMat);
      keep.position.set(x, baseY + 0.32, z);
      keep.castShadow = true;
      keep.userData = { settlementId: settlement.id };
      clickableMeshes.push(keep);
      scene.add(keep);

      const accentHex =
        settlement.civilizationId === "cinder-crown" ? "#e07a3f" : "#4cc3d9";
      const nameplate = createNameplateSprite(settlement.name, accentHex);
      nameplate.sprite.position.set(x, baseY + 1.25, z);
      disposables.push(nameplate.texture, nameplate.material);
      scene.add(nameplate.sprite);

      if (isSelected) {
        const ringGeo = new THREE.RingGeometry(0.55, 0.72, 24);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xf5d782,
          side: THREE.DoubleSide,
        });
        disposables.push(ringGeo, ringMat);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, baseY + 0.04, z);
        scene.add(ring);
      }
    }

    for (const army of armies) {
      const { x, z } = axialToWorld(army.location.q, army.location.r);
      const tile = tileByCoord.get(`${army.location.q},${army.location.r}`);
      const baseY = tile ? tileHeight(tile) : 0.4;
      const bannerGeo = new THREE.ConeGeometry(0.18, 0.45, 4);
      const bannerMat = new THREE.MeshStandardMaterial({
        color: CIV_COLOR[army.civilizationId] ?? 0xd8b569,
      });
      disposables.push(bannerGeo, bannerMat);
      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.position.set(x + 0.42, baseY + 0.25, z - 0.35);
      scene.add(banner);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const handlePointerDown = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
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
    renderer.domElement.addEventListener("pointerdown", handlePointerDown);

    let frameId = 0;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      controls.dispose();
      for (const item of disposables) item.dispose();
      renderer.dispose();
    };
  }, [
    tiles,
    rivers,
    settlements,
    armies,
    selectedSettlementId,
    selectedTileKey,
  ]);

  return (
    <div
      ref={hostRef}
      className="hex-map"
      role="img"
      aria-label="Three.js 3D interactive world map"
    />
  );
}
