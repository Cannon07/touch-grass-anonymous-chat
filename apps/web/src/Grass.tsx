import { useMemo } from "react";

// Every username grows its own plant. It's worked out from the name alone, so both people in a
// chat see the same one and it says nothing about who is behind it.

function seeded(text: string): () => number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const greens = ["#1d6b3a", "#2f7f3c", "#4c8a2b", "#256b52"];
const petals = ["#c2286f", "#8a4fc0", "#e0a21b", "#d8542f", "#3f6fd1"];
const grains = ["#b98b2e", "#a0612f", "#8d7a3a", "#94506b"];

function Head({ x, y, lean, rand }: { x: number; y: number; lean: number; rand: () => number }) {
  const kind = Math.floor(rand() * 6);
  const petal = petals[Math.floor(rand() * petals.length)]!;
  const grain = grains[Math.floor(rand() * grains.length)]!;
  const turn = `translate(${x} ${y}) rotate(${lean * 2.2})`;
  const spokes = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + (i * 360) / n);
  switch (kind) {
    case 0: // timothy: a dense upright brush
      return (
        <g transform={turn}>
          <rect x="-3.4" y="-9" width="6.8" height="17" rx="3.4" fill={grain} />
          {[-5, -1, 3].map((dy) => <path key={dy} d={`M-5.4 ${dy - 2}L0 ${dy}L5.4 ${dy - 2}`} stroke={grain} strokeWidth="1.3" fill="none" />)}
        </g>
      );
    case 1: // oat: drooping grains
      return (
        <g transform={turn} stroke={grain} fill={grain}>
          {[[-7, 3], [7, 1], [-5, -5], [5, -7], [0, -10]].map(([dx, dy]) => (
            <g key={`${dx}${dy}`}>
              <path d={`M0 ${dy! + 4}Q${dx! / 2} ${dy! - 2} ${dx} ${dy! + 1}`} fill="none" strokeWidth="1" />
              <ellipse cx={dx} cy={dy! + 4} rx="1.9" ry="3.6" stroke="none" />
            </g>
          ))}
        </g>
      );
    case 2: // wheat: paired grains up the stem
      return (
        <g transform={turn} fill={grain}>
          {[6, 1, -4].flatMap((dy) => [-1, 1].map((s) => (
            <ellipse key={`${dy}${s}`} cx={s * 3} cy={dy} rx="2.2" ry="4" transform={`rotate(${s * 28} ${s * 3} ${dy})`} />
          )))}
          <ellipse cy="-9" rx="2.2" ry="4.2" />
        </g>
      );
    case 3: // daisy
      return (
        <g transform={turn}>
          {spokes(8).map((a) => <ellipse key={a} cy="-5.6" rx="2.3" ry="4.4" fill={petal} transform={`rotate(${a})`} />)}
          <circle r="3.2" fill="#f3d25f" />
        </g>
      );
    case 4: // clover
      return (
        <g transform={turn} fill={petal}>
          {spokes(7, -90).map((a) => <ellipse key={a} cy="-4" rx="2" ry="5" transform={`rotate(${a + 90})`} opacity="0.75" />)}
          <circle r="4.4" />
        </g>
      );
    default: // dandelion clock
      return (
        <g transform={turn} stroke="#6f8f9b" strokeWidth="0.9">
          {spokes(12).map((a) => (
            <g key={a} transform={`rotate(${a})`}>
              <path d="M0 0V-7.5" />
              <circle cy="-8.2" r="1.2" fill="#6f8f9b" stroke="none" />
            </g>
          ))}
          <circle r="1.8" fill="#5a4630" stroke="none" />
        </g>
      );
  }
}

export function Grass({ name, size = 48 }: { name: string; size?: number }) {
  const plant = useMemo(() => {
    const rand = seeded(name);
    const green = greens[Math.floor(rand() * greens.length)]!;
    const lean = (rand() - 0.5) * 10;
    const top = 15 + rand() * 6;
    const blades = Array.from({ length: 2 + Math.floor(rand() * 3) }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const reach = side * (6 + rand() * 9);
      return `M24 56Q${24 + reach * 0.2} ${42 - rand() * 4} ${24 + reach} ${27 + rand() * 12}`;
    });
    return { rand, green, lean, top, blades };
  }, [name]);
  return (
    <svg className="grass" width={size} height={(size * 56) / 48} viewBox="0 0 48 56" aria-hidden="true">
      <g fill="none" stroke={plant.green} strokeLinecap="round">
        {plant.blades.map((d) => <path key={d} d={d} strokeWidth="2.6" />)}
        <path d={`M24 56Q24 38 ${24 + plant.lean} ${plant.top}`} strokeWidth="2" />
      </g>
      <Head x={24 + plant.lean} y={plant.top - 1} lean={plant.lean} rand={seeded(`${name}!`)} />
    </svg>
  );
}

/** The meadow at the top of the nearby list: one stem for each person, up to what fits. */
export function Meadow({ names }: { names: string[] }) {
  const stems = names.slice(0, 48);
  return (
    <div className="meadow" aria-hidden="true">
      {stems.map((name, i) => {
        const rand = seeded(`${name}/field`);
        const size = 44 + rand() * 34;
        const left = ((i + 0.2 + rand() * 0.6) / stems.length) * 100;
        return (
          <span key={name} style={{ left: `${left}%`, marginLeft: -size / 2, zIndex: Math.round(80 - size), animationDelay: `${Math.round(rand() * 350)}ms` }}>
            <Grass name={name} size={size} />
          </span>
        );
      })}
    </div>
  );
}
