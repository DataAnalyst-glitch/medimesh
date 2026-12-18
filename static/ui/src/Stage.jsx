import React, { useEffect, useMemo, useRef } from 'react';

export const W = 1200;
export const H = 800;
const PADX = 190;
const PADY = 110;

// Glyph per item (system emoji, no font download).
export const iconFor = (item = '') => {
  const t = item.toLowerCase();
  if (t.includes('ventilator')) return '🫁';
  if (t.includes('oximeter')) return '💓';
  if (t.includes('ultrasound')) return '📡';
  if (t.includes('defib')) return '⚡';
  return '📦';
};

const cardHeight = (h) => 54 + h.resources.length * 30 + 16;

// lat/lng -> SVG box (north up), then nudged apart so cards never overlap.
export function layout(hospitals) {
  if (hospitals.length === 0) return {};
  const lats = hospitals.map((h) => h.lat);
  const lngs = hospitals.map((h) => h.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const span = (a, b) => (b - a === 0 ? 1 : b - a);
  const nodes = hospitals.map((h) => ({
    slug: h.slug,
    x: PADX + ((h.lng - minLng) / span(minLng, maxLng)) * (W - 2 * PADX),
    y: PADY + (1 - (h.lat - minLat) / span(minLat, maxLat)) * (H - 2 * PADY - 120),
    below: cardHeight(h)
  }));
  for (let iter = 0; iter < 400; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const ox = 340 - Math.abs(a.x - b.x);
        const upper = a.y <= b.y ? a : b, lower = upper === a ? b : a;
        const oy = upper.y + upper.below + 12 - (lower.y - 80);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (oy < ox) { upper.y -= oy / 2; lower.y += oy / 2; }
          else { const dir = a.x <= b.x ? 1 : -1; a.x -= (dir * ox) / 2; b.x += (dir * ox) / 2; }
        }
      }
    }
    for (const n of nodes) { n.x = Math.min(W - 180, Math.max(180, n.x)); n.y = Math.min(H - n.below - 10, Math.max(100, n.y)); }
    if (!moved) break;
  }
  return Object.fromEntries(nodes.map((n) => [n.slug, { x: n.x, y: n.y }]));
}

const COLORS = { offer: '#34e6a0', need: '#ffb648', critical: '#ff5d73', excluded: '#8190a5', path: '#5cc8ff' };

function statusOf(h) {
  const needs = h.resources.filter((r) => r.type === 'need');
  const offers = h.resources.filter((r) => r.type === 'offer');
  const critical = needs.some((n) => n.priority === 'Highest');
  if (critical) return 'critical';
  if (needs.length) return 'need';
  if (offers.some((o) => o.eligible)) return 'offer';
  return 'excluded';
}

export default function Stage({ hospitals, view, withdrawn, activeSlug, needHospital, onPick, reduced, complete, hidden }) {
  const pos = useMemo(() => layout(hospitals), [hospitals]);
  const svgRef = useRef(null);
  const steps = view.steps.slice(0, view.shown);
  const pathSlugs = new Set(view.steps.flatMap((s) => [s.from, s.to]));
  const lit = new Set(steps.flatMap((s) => [s.from, s.to]));

  // Pause SVG (SMIL) animation while the tab is hidden.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !svg.pauseAnimations) return;
    hidden ? svg.pauseAnimations() : svg.unpauseAnimations();
  }, [hidden]);

  // Camera: ease toward the chain.
  let camera = 'translate(0px,0px) scale(1)';
  if (!reduced && view.steps.length && hospitals.length) {
    const pts = [...pathSlugs].map((s) => pos[s]).filter(Boolean);
    if (pts.length) {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const bw = Math.max(...xs) - Math.min(...xs) + 560, bh = Math.max(...ys) - Math.min(...ys) + 520;
      const sc = Math.max(1, Math.min(1.2, Math.min(W / bw, H / bh)));
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2 + 40;
      camera = `translate(${W / 2 - cx * sc}px,${H / 2 - cy * sc}px) scale(${sc})`;
    }
  }

  const hits = (cx, cy, pw) => hospitals.some((h) => {
    const p = pos[h.slug];
    return Math.abs(cx - p.x) < pw / 2 + 120 && cy + 20 > p.y - 90 && cy - 20 < p.y + Math.min(cardHeight(h), 90);
  });

  return (
    <svg ref={svgRef} className="stage-svg" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Hospital network graph">
      <defs>
        {Object.entries(COLORS).map(([k, c]) => (
          <radialGradient key={k} id={`orb-${k}`} cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity=".85" />
            <stop offset="28%" stopColor={c} stopOpacity=".75" />
            <stop offset="100%" stopColor={c} stopOpacity=".12" />
          </radialGradient>
        ))}
        <marker id="arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0L10 5L0 10z" fill={COLORS.path} />
        </marker>
        <marker id="arrow-bad" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0L10 5L0 10z" fill={COLORS.critical} />
        </marker>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>

      <g className="camera" style={{ transform: camera }}>
        {/* faint links between all hospitals give the "mesh" feel */}
        {hospitals.flatMap((a, i) => hospitals.slice(i + 1).map((b) => (
          <line key={`${a.slug}-${b.slug}`} className="mesh-line" x1={pos[a.slug].x} y1={pos[a.slug].y} x2={pos[b.slug].x} y2={pos[b.slug].y} />
        )))}

        {steps.map((s) => {
          const a = pos[s.from], b = pos[s.to];
          if (!a || !b) return null;
          const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
          const x1 = a.x + (dx / len) * 44, y1 = a.y + (dy / len) * 44, x2 = b.x - (dx / len) * 52, y2 = b.y - (dy / len) * 52;
          const text = `${s.order}. ${s.item} x${s.quantity}`;
          const pw = text.length * 10.5 + 56;
          const ts = Array.from({ length: 15 }, (_, i) => 0.5 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.05);
          const nx = -dy / len, ny = dx / len;
          const spots = ts.flatMap((f) => [0, 80, -80, 140, -140].map((o) => [f, o]));
          const ok = (f, o) => { const cx = x1 + (x2 - x1) * f + nx * o, cy = y1 + (y2 - y1) * f + ny * o; return cx > 150 && cx < W - 150 && cy > 30 && cy < H - 30 && !hits(cx, cy, pw); };
          const [t, off] = spots.find(([f, o]) => ok(f, o)) || [0.5, 0];
          const mx = x1 + (x2 - x1) * t + nx * off, my = y1 + (y2 - y1) * t + ny * off;
          const bad = view.mode === 'broken';
          const d = `M${x1} ${y1} L${x2} ${y2}`;
          return (
            <g key={`${s.offerKey}-${s.needKey}-${view.mode}`} className={bad ? 'edge-bad' : 'edge-ok'}>
              <path className="edge-glow" d={d} pathLength="1" />
              <path className="edge" d={d} pathLength="1" markerEnd={bad ? 'url(#arrow-bad)' : 'url(#arrow)'} />
              {!reduced && !bad && [0, 0.5, 1].map((o) => (
                <circle key={o} r="5" className="particle">
                  <animateMotion dur="1.8s" begin={`${0.9 + o * 0.6}s`} repeatCount="indefinite" path={d} />
                </circle>
              ))}
              {!reduced && !bad && (
                <text className="traveler" fontSize="26" textAnchor="middle" dy="9">
                  {iconFor(s.item)}
                  <animateMotion dur="2.6s" begin="0.9s" repeatCount="indefinite" path={d} />
                </text>
              )}
              <g className="hop-label" style={{ transformOrigin: `${mx}px ${my}px` }}>
                <rect x={mx - pw / 2} y={my - 20} width={pw} height="40" rx="20" className="hop-pill" />
                <text x={mx} y={my + 7} textAnchor="middle" className="hop-text">{iconFor(s.item)} {text}</text>
              </g>
            </g>
          );
        })}

        {hospitals.map((h) => {
          const p = pos[h.slug];
          const st = statusOf(h);
          const isGone = withdrawn === h.slug;
          const active = activeSlug === h.slug;
          return (
            <g key={h.slug} className={`node ${lit.has(h.slug) ? 'lit' : ''} ${complete && pathSlugs.has(h.slug) ? 'pulse' : ''} ${isGone ? 'gone' : ''} ${active ? 'active' : ''}`}
               tabIndex="0" role="button" aria-label={`${h.name}: ${h.resources.map((r) => `${r.type} ${r.item} x${r.quantity}`).join(', ')}`}
               onClick={() => onPick(h.slug)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(h.slug))}>
              <circle className="orb-halo" cx={p.x} cy={p.y} r="58" fill={COLORS[st]} />
              <circle className="orb" cx={p.x} cy={p.y} r="40" fill={`url(#orb-${st})`} stroke={COLORS[st]} strokeWidth={lit.has(h.slug) ? 5 : 3} filter="url(#glow)" />
              <ellipse cx={p.x - 12} cy={p.y - 16} rx="13" ry="7" fill="#fff" opacity=".35" />
              {needHospital === h.slug && <circle className="ring-need" cx={p.x} cy={p.y} r="52" fill="none" stroke={COLORS.critical} strokeWidth="3" strokeDasharray="6 8" />}
              <text x={p.x} y={p.y - 62} textAnchor="middle" className="node-name">{h.name}</text>
              {h.resources.map((r, i) => {
                const bad = r.type === 'offer' && !r.eligible;
                const col = bad ? COLORS.excluded : r.type === 'offer' ? COLORS.offer : r.priority === 'Highest' ? COLORS.critical : COLORS.need;
                const label = `${r.type === 'offer' ? 'OFFER' : 'NEED'} ${r.item} x${r.quantity}${bad ? ` · ${r.ineligibleReason}` : ''}`;
                const pw = label.length * 8.6 + 26;
                const y = p.y + 62 + i * 30;
                return (
                  <g key={r.key} opacity={bad ? 0.75 : 1}>
                    <rect x={p.x - pw / 2} y={y - 18} width={pw} height="26" rx="13" className="res-pill" stroke={col} />
                    <text x={p.x} y={y} textAnchor="middle" className="res-text" fill={col} textDecoration={bad ? 'line-through' : undefined}>{label}</text>
                  </g>
                );
              })}
              {isGone && <text x={p.x} y={p.y + 6} textAnchor="middle" className="gone-tag">WITHDRAWN</text>}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
