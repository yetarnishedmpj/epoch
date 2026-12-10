import type { HexTile, RiverPath, Terrain, WorldSettlement } from "./api.js";

interface HexMapProps {
  readonly tiles: readonly HexTile[];
  readonly rivers?: readonly RiverPath[];
  readonly settlements: readonly WorldSettlement[];
  readonly selectedSettlementId: string | null;
  readonly onSelectSettlement: (settlementId: string) => void;
}

const TERRAIN_COLOR: Record<Terrain, string> = {
  ocean: "#163547",
  plains: "#6c8751",
  forest: "#355e3b",
  hills: "#7d7453",
  mountains: "#7a7f84",
};

const CIV_COLOR: Record<string, string> = {
  "cinder-crown": "#e07a3f",
  "river-compact": "#5ec2d4",
};

const HEX_SIZE = 28;
const SQRT3 = Math.sqrt(3);

function axialToPixel(q: number, r: number): { x: number; y: number } {
  return {
    x: HEX_SIZE * (SQRT3 * q + (SQRT3 / 2) * r),
    y: HEX_SIZE * (1.5 * r),
  };
}

function hexPoints(cx: number, cy: number, radius: number): string {
  const points: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    points.push(
      `${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`,
    );
  }
  return points.join(" ");
}

export function HexMap({
  tiles,
  rivers = [],
  settlements,
  selectedSettlementId,
  onSelectSettlement,
}: HexMapProps): React.JSX.Element {
  const settlementByCoord = new Map(
    settlements.map((s) => [`${s.location.q},${s.location.r}`, s]),
  );

  return (
    <svg
      className="hex-map"
      viewBox="-270 -240 540 480"
      role="img"
      aria-label="Strategic world hex map"
    >
      {tiles.map((tile) => {
        const { x, y } = axialToPixel(tile.q, tile.r);
        const settlement = settlementByCoord.get(`${tile.q},${tile.r}`);
        const isSelected =
          settlement !== undefined && settlement.id === selectedSettlementId;
        return (
          <g
            key={`${tile.q},${tile.r}`}
            onClick={() => {
              if (settlement) onSelectSettlement(settlement.id);
            }}
            style={{ cursor: settlement ? "pointer" : "default" }}
          >
            <polygon
              points={hexPoints(x, y, HEX_SIZE - 1.5)}
              fill={TERRAIN_COLOR[tile.terrain]}
              stroke={isSelected ? "#f5d782" : "#0e1917"}
              strokeWidth={isSelected ? 2.8 : 1.2}
            />
            {settlement ? (
              <>
                <circle
                  cx={x}
                  cy={y}
                  r={8.5}
                  fill={CIV_COLOR[settlement.civilizationId] ?? "#d8b569"}
                  stroke="#0e1917"
                  strokeWidth={2}
                />
                <text
                  x={x}
                  y={y + 19}
                  textAnchor="middle"
                  className="map-label"
                >
                  {settlement.name}
                </text>
              </>
            ) : null}
          </g>
        );
      })}
      {rivers.map((river) => {
        const points = river.tiles
          .map((coord) => {
            const { x, y } = axialToPixel(coord.q, coord.r);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ");
        return (
          <polyline
            key={river.id}
            points={points}
            fill="none"
            stroke="#3a8fb7"
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.85}
            pointerEvents="none"
          />
        );
      })}
    </svg>
  );
}
