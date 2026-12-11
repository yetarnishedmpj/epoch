import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { WorldArmy } from "./api.js";

interface TacticalViewProps {
  readonly armies: readonly WorldArmy[];
}

const CIV_COLOR: Record<string, number> = {
  "cinder-crown": 0xe07a3f,
  "river-compact": 0x5ec2d4,
};

export function TacticalView({ armies }: TacticalViewProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = Math.max(host.clientWidth, 420);
    const height = 240;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1615);
    scene.fog = new THREE.FogExp2(0x0b1615, 0.035);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 6.8, 9.4);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = `${height}px`;
    renderer.domElement.style.display = "block";
    host.replaceChildren(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.maxPolarAngle = Math.PI / 2.2;
    controls.minDistance = 5.5;
    controls.maxDistance = 16;
    controls.target.set(0, 0.4, 0);

    const hemi = new THREE.HemisphereLight(0xd9efe8, 0x16221c, 0.8);
    scene.add(hemi);
    const directional = new THREE.DirectionalLight(0xffe6ba, 1.4);
    directional.position.set(6, 11, 5);
    directional.castShadow = true;
    directional.shadow.mapSize.set(1024, 1024);
    scene.add(directional);

    const groundGeo = new THREE.PlaneGeometry(16, 10);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x223929,
      roughness: 0.92,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(14, 14, 0x3b5c46, 0x1a2e22);
    grid.position.y = 0.01;
    scene.add(grid);

    const unitGeo = new THREE.BoxGeometry(0.68, 1, 0.68);
    const shieldGeo = new THREE.BoxGeometry(0.76, 0.46, 0.1);
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.35, 6);
    const bannerGeo = new THREE.ConeGeometry(0.2, 0.45, 4);

    const disposables: Array<{ dispose: () => void }> = [
      groundGeo,
      groundMat,
      unitGeo,
      shieldGeo,
      poleGeo,
      bannerGeo,
    ];
    const formationGroup = new THREE.Group();
    scene.add(formationGroup);

    armies.slice(0, 2).forEach((army, armyIndex) => {
      const xSide = armyIndex === 0 ? -3.1 : 3.1;
      const facing = armyIndex === 0 ? 1 : -1;
      const factionColor = CIV_COLOR[army.civilizationId] ?? 0xd8b569;
      const mat = new THREE.MeshStandardMaterial({
        color: factionColor,
        roughness: 0.45,
      });
      const shieldMat = new THREE.MeshStandardMaterial({
        color: 0xd8c69b,
        roughness: 0.55,
        metalness: 0.2,
      });
      disposables.push(mat, shieldMat);

      army.units.forEach((unit, unitIndex) => {
        const heightScale = Math.max(0.32, Math.min(1.4, unit.count / 25));
        const zPos = (unitIndex - (army.units.length - 1) / 2) * 1.75;

        const mesh = new THREE.Mesh(unitGeo, mat);
        mesh.scale.set(1, heightScale, 1);
        mesh.position.set(xSide, heightScale / 2, zPos);
        mesh.castShadow = true;
        formationGroup.add(mesh);

        const shield = new THREE.Mesh(shieldGeo, shieldMat);
        shield.position.set(xSide + facing * 0.4, 0.36, zPos);
        shield.castShadow = true;
        formationGroup.add(shield);

        const pole = new THREE.Mesh(poleGeo, shieldMat);
        pole.position.set(xSide - facing * 0.25, 0.68, zPos);
        pole.castShadow = true;
        formationGroup.add(pole);

        const banner = new THREE.Mesh(bannerGeo, mat);
        banner.position.set(xSide - facing * 0.25, 1.42, zPos);
        banner.castShadow = true;
        formationGroup.add(banner);
      });
    });

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 320);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    });
    resizeObserver.observe(host);

    let frameId = 0;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      for (const item of disposables) item.dispose();
      renderer.dispose();
    };
  }, [armies]);

  return (
    <div className="tactical-card">
      <div
        ref={hostRef}
        className="tactical-stage"
        role="img"
        aria-label="Three.js 3D tactical battle view"
      />
      <div className="tactical-legend">
        <span>Drag to orbit • Scroll to zoom</span>
        <span>
          {armies.length > 0
            ? `${armies.length} active field ${armies.length === 1 ? "army" : "armies"}`
            : "No armies deployed"}
        </span>
      </div>
    </div>
  );
}
