/* Line-art spa scene for the sign-in page: leaves, a stone stack, candles,
   a lotus bowl with rising steam, rolled towels and a eucalyptus sprig.
   Colours come from CSS variables (--il-*) so it follows light and dark mode. */

const LINE = 'var(--il-line)';

function leafPath(len, w) {
  const veins = [];
  for (let k = 1; k <= 5; k++) {
    const y = -len * (k / 6.2);
    const reach = w * 0.78 * (1 - k / 7.5);
    veins.push(`M0,${y} Q${reach * 0.55},${y - len * 0.05} ${reach},${y - len * 0.13}`);
    veins.push(`M0,${y} Q${-reach * 0.55},${y - len * 0.05} ${-reach},${y - len * 0.13}`);
  }
  return {
    outline: `M0,0 C${w},${-len * 0.28} ${w * 0.82},${-len * 0.78} 0,${-len} C${-w * 0.82},${-len * 0.78} ${-w},${-len * 0.28} 0,0 Z`,
    rib: `M0,${len * 0.06} L0,${-len * 0.96}`,
    veins: veins.join(' '),
  };
}

function Leaf({ x, y, len, w, rot, tone = 1 }) {
  const p = leafPath(len, w);
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <path d={p.outline} fill={tone === 1 ? 'var(--il-leaf)' : 'var(--il-leaf-2)'} stroke={LINE} strokeWidth="1.6" />
      <path d={p.rib} stroke={LINE} strokeWidth="1.4" fill="none" />
      <path d={p.veins} stroke={LINE} strokeWidth="1" fill="none" opacity=".7" />
    </g>
  );
}

function Stone({ cx, cy, rx, ry, fill }) {
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} stroke={LINE} strokeWidth="1.6" />
      <path d={`M${cx - rx * 0.62},${cy - ry * 0.18} Q${cx - rx * 0.2},${cy - ry * 0.62} ${cx + rx * 0.35},${cy - ry * 0.5}`} stroke={LINE} strokeWidth="1" fill="none" opacity=".55" />
    </g>
  );
}

function Candle({ x, base, h, w }) {
  const top = base - h;
  return (
    <g>
      <circle cx={x} cy={top - 18} r="22" fill="var(--il-glow)" className="il-glow" />
      <path d={`M${x - w / 2},${top} L${x - w / 2},${base} A${w / 2},${w * 0.16} 0 0 0 ${x + w / 2},${base} L${x + w / 2},${top}`} fill="var(--il-wax)" stroke={LINE} strokeWidth="1.6" />
      <ellipse cx={x} cy={top} rx={w / 2} ry={w * 0.16} fill="var(--il-wax)" stroke={LINE} strokeWidth="1.6" />
      <path d={`M${x - w / 2 + 5},${top + 10} Q${x - w / 2 + 3},${top + h * 0.45} ${x - w / 2 + 6},${base - 8}`} stroke={LINE} strokeWidth="1" fill="none" opacity=".45" />
      <line x1={x} y1={top} x2={x} y2={top - 7} stroke={LINE} strokeWidth="1.4" />
      <path className="il-flame" d={`M${x},${top - 30} C${x + 8},${top - 19} ${x + 7},${top - 9} ${x},${top - 7} C${x - 7},${top - 9} ${x - 8},${top - 19} ${x},${top - 30} Z`} fill="var(--il-flame)" stroke={LINE} strokeWidth="1.3" />
    </g>
  );
}

function Towel({ x, y, r, len }) {
  return (
    <g>
      <path d={`M${x},${y - r} L${x + len},${y - r} A${r * 0.42},${r} 0 0 1 ${x + len},${y + r} L${x},${y + r}`} fill="var(--il-towel)" stroke={LINE} strokeWidth="1.6" />
      <ellipse cx={x} cy={y} rx={r * 0.42} ry={r} fill="var(--il-towel)" stroke={LINE} strokeWidth="1.6" />
      <path d={`M${x},${y - r * 0.62} A${r * 0.26},${r * 0.62} 0 1 0 ${x},${y + r * 0.62} A${r * 0.16},${r * 0.38} 0 1 0 ${x},${y - r * 0.14}`} stroke={LINE} strokeWidth="1.1" fill="none" />
      <line x1={x + len * 0.28} y1={y - r} x2={x + len * 0.28} y2={y + r} stroke={LINE} strokeWidth="1" opacity=".5" />
      <line x1={x + len * 0.34} y1={y - r} x2={x + len * 0.34} y2={y + r} stroke={LINE} strokeWidth="1" opacity=".5" />
    </g>
  );
}

function Lotus({ cx, cy }) {
  const petals = [
    `M${cx},${cy} C${cx - 10},${cy - 22} ${cx - 6},${cy - 40} ${cx},${cy - 48} C${cx + 6},${cy - 40} ${cx + 10},${cy - 22} ${cx},${cy} Z`,
    `M${cx},${cy} C${cx - 22},${cy - 12} ${cx - 30},${cy - 30} ${cx - 26},${cy - 42} C${cx - 14},${cy - 36} ${cx - 6},${cy - 20} ${cx},${cy} Z`,
    `M${cx},${cy} C${cx + 22},${cy - 12} ${cx + 30},${cy - 30} ${cx + 26},${cy - 42} C${cx + 14},${cy - 36} ${cx + 6},${cy - 20} ${cx},${cy} Z`,
    `M${cx},${cy} C${cx - 30},${cy - 2} ${cx - 44},${cy - 12} ${cx - 46},${cy - 22} C${cx - 30},${cy - 22} ${cx - 12},${cy - 12} ${cx},${cy} Z`,
    `M${cx},${cy} C${cx + 30},${cy - 2} ${cx + 44},${cy - 12} ${cx + 46},${cy - 22} C${cx + 30},${cy - 22} ${cx + 12},${cy - 12} ${cx},${cy} Z`,
  ];
  return (
    <g>
      {petals.slice(3).map((d) => <path key={d} d={d} fill="var(--il-petal-2)" stroke={LINE} strokeWidth="1.4" />)}
      {petals.slice(1, 3).map((d) => <path key={d} d={d} fill="var(--il-petal)" stroke={LINE} strokeWidth="1.4" />)}
      <path d={petals[0]} fill="var(--il-petal)" stroke={LINE} strokeWidth="1.4" />
    </g>
  );
}

export default function SpaArt({ className }) {
  return (
    <svg className={className} viewBox="0 0 640 470" preserveAspectRatio="xMidYMax meet" role="img" aria-label="Line drawing of a calm spa: candles, stacked stones, a lotus bowl and rolled towels among leaves">
      {/* halo */}
      <circle cx="330" cy="248" r="176" fill="var(--il-halo)" />
      <circle cx="330" cy="248" r="176" fill="none" stroke={LINE} strokeWidth="1" strokeDasharray="2 7" opacity=".45" />

      {/* leaves behind */}
      <Leaf x={120} y={400} len={250} w={58} rot={-28} tone={2} />
      <Leaf x={150} y={410} len={210} w={50} rot={-6} />
      <Leaf x={92} y={410} len={170} w={44} rot={-52} />
      <Leaf x={540} y={405} len={235} w={56} rot={26} tone={2} />
      <Leaf x={515} y={410} len={190} w={48} rot={6} />
      <Leaf x={570} y={412} len={150} w={40} rot={50} />

      {/* eucalyptus sprig */}
      <g>
        <path d="M455,395 C470,330 470,270 452,205" stroke={LINE} strokeWidth="1.4" fill="none" />
        {[[466, 360, -30], [470, 330, 25], [469, 300, -28], [466, 270, 22], [461, 242, -25], [455, 216, 18]].map(([x, y, r]) => (
          <ellipse key={y} cx={x + (r > 0 ? 9 : -9)} cy={y} rx="10" ry="7" transform={`rotate(${r} ${x} ${y})`} fill="var(--il-leaf)" stroke={LINE} strokeWidth="1.2" />
        ))}
      </g>

      {/* tray */}
      <path d="M110,404 L560,404 Q574,404 574,418 L574,424 Q574,432 566,432 L104,432 Q96,432 96,424 L96,418 Q96,404 110,404 Z" fill="var(--il-wood)" stroke={LINE} strokeWidth="1.6" />
      <path d="M118,418 L300,418 M330,418 L552,418" stroke={LINE} strokeWidth="1" opacity=".45" />
      <path d="M128,432 L128,446 M542,432 L542,446" stroke={LINE} strokeWidth="1.6" />
      <line x1="40" y1="447" x2="600" y2="447" stroke={LINE} strokeWidth="1.4" opacity=".6" />

      {/* towels */}
      <Towel x={150} y={385} r={19} len={96} />
      <Towel x={168} y={348} r={18} len={84} />

      {/* stone stack */}
      <Stone cx={318} cy={388} rx={56} ry={16} fill="var(--il-stone-1)" />
      <Stone cx={322} cy={360} rx={44} ry={14} fill="var(--il-stone-2)" />
      <Stone cx={316} cy={335} rx={34} ry={12} fill="var(--il-stone-1)" />
      <Stone cx={320} cy={313} rx={24} ry={10} fill="var(--il-stone-2)" />
      <Stone cx={318} cy={295} rx={14} ry={8} fill="var(--il-stone-1)" />

      {/* candles */}
      <Candle x={398} base={402} h={56} w={34} />
      <Candle x={436} base={402} h={34} w={28} />

      {/* bowl + lotus + steam */}
      <g>
        <path className="il-steam" d="M500,300 C490,286 510,276 500,262 C490,248 508,240 500,226" stroke={LINE} strokeWidth="1.3" fill="none" strokeLinecap="round" />
        <path className="il-steam two" d="M520,304 C512,292 528,284 520,272 C512,260 526,252 520,240" stroke={LINE} strokeWidth="1.3" fill="none" strokeLinecap="round" />
        <Lotus cx={510} cy={360} />
        <path d="M466,360 L554,360 C552,386 536,402 510,402 C484,402 468,386 466,360 Z" fill="var(--il-bowl)" stroke={LINE} strokeWidth="1.6" />
        <ellipse cx="510" cy="360" rx="44" ry="7" fill="var(--il-water)" stroke={LINE} strokeWidth="1.4" />
        <path d="M478,372 Q510,382 542,372" stroke={LINE} strokeWidth="1" fill="none" opacity=".5" />
      </g>

      {/* sparkles */}
      {[[250, 150], [420, 128], [214, 252], [470, 170]].map(([x, y], i) => (
        <path key={i} className="il-spark" style={{ animationDelay: `${i * 0.7}s` }} d={`M${x},${y - 7} L${x + 2},${y - 2} L${x + 7},${y} L${x + 2},${y + 2} L${x},${y + 7} L${x - 2},${y + 2} L${x - 7},${y} L${x - 2},${y - 2} Z`} fill={LINE} opacity=".55" />
      ))}
    </svg>
  );
}
