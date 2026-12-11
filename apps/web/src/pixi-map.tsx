import { useEffect, useRef } from "react";
import { Application, Container, Graphics, Text } from "pixi.js";
import type {
  HexTile,
  RiverPath,
  Terrain,
  WorldArmy,
  WorldSettlement,
} from "./api.js";

interface PixiHexMapProps {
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
  ocean: 0x163547,
  plains: 0x6c8751,
  forest: 0x355e3b,
  hills: 0x7d7453,
  mountains: 0x7a7f84,
};

const CIV_COLOR: Record<string, number> = {
  "cinder-crown": 0xe07a3f,
  "river-compact": 0x5ec2d4,
};

const HEX_SIZE = 28;
const SQRT3 = Math.sqrt(3);
const WIDTH = 620;
const HEIGHT = 500;

function axialToPixel(q: number, r: number): { x: number; y: number } {
  return {
    x: WIDTH / 2 + HEX_SIZE * (SQRT3 * q + (SQRT3 / 2) * r),
    y: HEIGHT / 2 + HEX_SIZE * (1.5 * r),
  };
}

function hexVertices(cx: number, cy: number, radius: number): number[] {
  const points: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    points.push(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }
  return points;
}

export function PixiHexMap({
  tiles,
  rivers = [],
  settlements,
  armies = [],
  selectedSettlementId,
  selectedTileKey = null,
  onSelectSettlement,
  onSelectTile,
}: PixiHexMapProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectSettlement);
  onSelectRef.current = onSelectSettlement;
  const onSelectTileRef = useRef(onSelectTile);
  onSelectTileRef.current = onSelectTile;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    const app = new Application();

    void (async () => {
      await app.init({
        width: WIDTH,
        height: HEIGHT,
        background: 0x09161f,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      });
      if (disposed) {
        app.destroy(true);
        return;
      }
      host.replaceChildren(app.canvas);
      app.canvas.style.width = "100%";
      app.canvas.style.height = "auto";
      app.canvas.style.display = "block";

      const layer = new Container();
      app.stage.addChild(layer);

      const settlementByCoord = new Map(
        settlements.map((s) => [`${s.location.q},${s.location.r}`, s]),
      );

      for (const tile of tiles) {
        const { x, y } = axialToPixel(tile.q, tile.r);
        const settlement = settlementByCoord.get(`${tile.q},${tile.r}`);
        const isSelected =
          (settlement !== undefined &&
            settlement.id === selectedSettlementId) ||
          `${tile.q},${tile.r}` === selectedTileKey;
        const hex = new Graphics();
        hex
          .poly(hexVertices(x, y, HEX_SIZE - 1.5))
          .fill(TERRAIN_COLOR[tile.terrain])
          .stroke({
            width: isSelected ? 2.8 : 1.2,
            color: isSelected ? 0xf5d782 : 0x0e1917,
          });
        hex.eventMode = "static";
        hex.cursor = "pointer";
        if (settlement) {
          hex.on("pointerdown", () => onSelectRef.current(settlement.id));
        } else {
          hex.on("pointerdown", () => onSelectTileRef.current?.(tile));
        }
        layer.addChild(hex);
      }

      for (const river of rivers) {
        if (river.tiles.length < 2) continue;
        const riverLine = new Graphics();
        const first = axialToPixel(river.tiles[0]!.q, river.tiles[0]!.r);
        riverLine.moveTo(first.x, first.y);
        for (let i = 1; i < river.tiles.length; i += 1) {
          const pt = axialToPixel(river.tiles[i]!.q, river.tiles[i]!.r);
          riverLine.lineTo(pt.x, pt.y);
        }
        riverLine.stroke({ width: 3.2, color: 0x3a8fb7, alpha: 0.85 });
        layer.addChild(riverLine);
      }

      for (const settlement of settlements) {
        const { x, y } = axialToPixel(
          settlement.location.q,
          settlement.location.r,
        );
        const marker = new Graphics();
        marker
          .circle(x, y, 8.5)
          .fill(CIV_COLOR[settlement.civilizationId] ?? 0xd8b569)
          .stroke({ width: 2, color: 0x0e1917 });
        marker.eventMode = "static";
        marker.cursor = "pointer";
        marker.on("pointerdown", () => onSelectRef.current(settlement.id));
        layer.addChild(marker);

        const label = new Text({
          text: settlement.name,
          style: {
            fill: 0xfff6df,
            fontSize: 11,
            fontWeight: "600",
            fontFamily: "system-ui",
          },
        });
        label.anchor.set(0.5, 0);
        label.position.set(x, y + 11);
        layer.addChild(label);
      }

      for (const army of armies) {
        const { x, y } = axialToPixel(army.location.q, army.location.r);
        const pennant = new Graphics();
        pennant
          .poly([x + 12, y - 14, x + 22, y - 9, x + 12, y - 4])
          .fill(CIV_COLOR[army.civilizationId] ?? 0xd8b569)
          .stroke({ width: 1.5, color: 0x0e1917 });
        layer.addChild(pennant);
      }
    })();

    return () => {
      disposed = true;
      app.destroy(true);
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
      aria-label="PixiJS strategic world hex map"
    />
  );
}
