import { useEffect, useRef } from "react";
import * as THREE from "three";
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

    const width = 560;
    const height = 240;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1a18);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 7.5, 10);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "auto";
    renderer.domElement.style.display = "block";
    host.replaceChildren(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambient);
    const directional = new THREE.DirectionalLight(0xfff1d6, 1.1);
    directional.position.set(6, 10, 5);
    scene.add(directional);

    const groundGeo = new THREE.PlaneGeometry(14, 8);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x2c4734,
      roughness: 0.9,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const unitGeo = new THREE.BoxGeometry(0.65, 1, 0.65);
    const disposables: Array<{ dispose: () => void }> = [
      groundGeo,
      groundMat,
      unitGeo,
    ];
    const formationGroup = new THREE.Group();
    scene.add(formationGroup);

    armies.slice(0, 2).forEach((army, armyIndex) => {
      const xSide = armyIndex === 0 ? -3.2 : 3.2;
      const mat = new THREE.MeshStandardMaterial({
        color: CIV_COLOR[army.civilizationId] ?? 0xd8b569,
        roughness: 0.5,
      });
      disposables.push(mat);

      army.units.forEach((unit, unitIndex) => {
        const heightScale = Math.max(0.25, unit.count / 25);
        const mesh = new THREE.Mesh(unitGeo, mat);
        mesh.scale.set(1, heightScale, 1);
        mesh.position.set(
          xSide,
          heightScale / 2,
          (unitIndex - (army.units.length - 1) / 2) * 1.6,
        );
        formationGroup.add(mesh);
      });
    });

    let frameId = 0;
    let angle = 0;
    const animate = () => {
      angle += 0.004;
      camera.position.x = Math.sin(angle) * 2.2;
      camera.lookAt(0, 0.4, 0);
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      for (const item of disposables) item.dispose();
      renderer.dispose();
    };
  }, [armies]);

  return (
    <div
      ref={hostRef}
      style={{ marginTop: "0.75rem", border: "1px solid #354b3f" }}
      role="img"
      aria-label="Three.js 3D tactical battle view"
    />
  );
}
