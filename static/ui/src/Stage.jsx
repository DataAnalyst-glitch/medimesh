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

const cardHeight = (h) => 64 + h.resources.length * 30 + 16;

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

// Status colours are CSS variables (see styles.css) so both themes stay AA-readable.
const FILL = { offer: 'var(--offer-fill)', need: 'var(--need-fill)', critical: 'var(--crit-fill)', excluded: 'var(--ex-fill)' };
const TEXT = { offer: 'var(--offer)', need: 'var(--need)', critical: 'var(--crit)', excluded: 'var(--ex)' };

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

  // Camera: ease toward the chain, but never zoom or pan far enough to crop ANY hospital card.
  let camera = 'translate(0px,0px) scale(1)';
  if (!reduced && view.steps.length && hospitals.length) {
    const cards = hospitals.map((h) => ({ x0: pos[h.slug].x - 190, x1: pos[h.slug].x + 190, y0: pos[h.slug].y - 95, y1: pos[h.slug].y + cardHeight(h) + 10 }));
    const [bx0, bx1] = [Math.min(...cards.map((c) => c.x0)), Math.max(...cards.map((c) => c.x1))];
    const [by0, by1] = [Math.min(...cards.map((c) => c.y0)), Math.max(...cards.map((c) => c.y1))];
    // Largest scale at which every card still fits inside the view (capped at 1.2).
    const sc = Math.max(1, Math.min(1.2, W / (bx1 - bx0), H / (by1 - by0)));
    const pts = [...pathSlugs].map((s2) => pos[s2]).filter(Boolean);
    const cx = pts.reduce((t, p) => t + p.x, 0) / pts.length, cy = pts.reduce((t, p) => t + p.y, 0) / pts.length;
    // Centre on the chain, then clamp so all cards stay inside [0,W]x[0,H].
    const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
    const tx = clamp(W / 2 - cx * sc, W - bx1 * sc, -bx0 * sc);
    const ty = clamp(H / 2 - cy * sc, H - by1 * sc, -by0 * sc);
    camera = `translate(${tx}px,${ty}px) scale(${sc})`;
  }

  // Rectangles every hop label must keep clear of: each hospital's icon, name and pills (with a margin).
  const nameW = (h) => h.name.length * 9.8;
  const pillW = (r) => `${r.type === 'offer' ? 'OFFER' : 'NEED'} ${r.item} x${r.quantity}${r.type === 'offer' && !r.eligible ? ` · ${r.ineligibleReason}` : ''}`.length * 8.2 + 26;
  const blocks = hospitals.map((h) => {
    const p = pos[h.slug];
    const w = Math.max(nameW(h), 90, ...h.resources.map(pillW)) / 2 + 14;
    return { x0: p.x - w, x1: p.x + w, y0: p.y - 78, y1: p.y + 52 + h.resources.length * 30 + 8 };
  });
  const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const placed = [];

  return (
    <svg ref={svgRef} className="stage-svg" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Hospital network graph">
      <defs>
        <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" style={{ stopOpacity: 'var(--gloss-a)' }} />
          <stop offset="55%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <marker id="arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0L10 5L0 10z" style={{ fill: 'var(--path-fill)' }} />
        </marker>
        <marker id="arrow-bad" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0L10 5L0 10z" style={{ fill: 'var(--crit-fill)' }} />
        </marker>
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
          const x1 = a.x + (dx / len) * 52, y1 = a.y + (dy / len) * 52, x2 = b.x - (dx / len) * 60, y2 = b.y - (dy / len) * 60;
          const text = `${s.order}. ${s.item} x${s.quantity}`;
          const pw = text.length * 10.5 + 56;
          const nx = -dy / len, ny = dx / len;
          // Try many positions along and beside the edge; take the first whose pill touches no hospital block or earlier label.
          const spots = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.2, 0.8].flatMap((f) => [0, 70, -70, 130, -130, 190, -190, 250, -250].map((o) => [f, o]));
          const rectAt = (f, o) => { const cx = x1 + (x2 - x1) * f + nx * o, cy = y1 + (y2 - y1) * f + ny * o; return { cx, cy, x0: cx - pw / 2 - 14, x1: cx + pw / 2 + 14, y0: cy - 34, y1: cy + 34 }; };
          const ok = (f, o) => { const r = rectAt(f, o); return r.x0 > 20 && r.x1 < W - 20 && r.y0 > 10 && r.y1 < H - 10 && !blocks.some((blk) => overlaps(r, blk)) && !placed.some((q) => overlaps(r, q)); };
          const [t, off] = spots.find(([f, o]) => ok(f, o)) || [0.5, 0];
          const chosen = rectAt(t, off);
          placed.push(chosen);
          const mx = chosen.cx, my = chosen.cy;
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
              <rect className="halo" x={p.x - 56} y={p.y - 56} width="112" height="112" rx="34" style={{ fill: FILL[st] }} />
              <g transform={`translate(${p.x} ${p.y})`}>
                <rect className="tile" x="-44" y="-44" width="88" height="88" rx="22" style={{ stroke: FILL[st] }} strokeWidth={lit.has(h.slug) ? 5 : 3} />
                <rect x="-44" y="-44" width="88" height="88" rx="22" fill="url(#gloss)" pointerEvents="none" />
                {/* Hospital building: body, windows, door and a status-coloured cross on the roof. */}
                <rect className="bldg-body" x="-18" y="-12" width="36" height="36" rx="4" />
                {[-12, -3, 6].flatMap((x) => [-4, 6].map((y) => <rect key={`${x}${y}`} className="bldg-win" x={x} y={y} width="6" height="6" rx="1.2" />))}
                <rect className="bldg-door" x="-4" y="14" width="8" height="10" rx="1.5" />
                <circle cx="0" cy="-24" r="10" style={{ fill: FILL[st] }} />
                <path d="M0 -29v10M-5 -24h10" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
                {/* Status badge: ! need, check offer, dash excluded. */}
                <circle cx="33" cy="-33" r="13" style={{ fill: FILL[st] }} stroke="#fff" strokeWidth="2.5" />
                {st === 'offer' && <path d="M27 -33l4 4 8 -9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
                {(st === 'need' || st === 'critical') && <path d="M33 -40v8M33 -26v.5" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />}
                {st === 'excluded' && <path d="M27 -33h12" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />}
              </g>
              {needHospital === h.slug && <rect className="ring-need" x={p.x - 54} y={p.y - 54} width="108" height="108" rx="30" fill="none" style={{ stroke: 'var(--crit-fill)' }} strokeWidth="3" strokeDasharray="6 8" />}
              <text x={p.x} y={p.y - 56} textAnchor="middle" className="node-name">{h.name}</text>
              {h.resources.map((r, i) => {
                const bad = r.type === 'offer' && !r.eligible;
                const kind = bad ? 'excluded' : r.type === 'offer' ? 'offer' : r.priority === 'Highest' ? 'critical' : 'need';
                const label = `${r.type === 'offer' ? 'OFFER' : 'NEED'} ${r.item} x${r.quantity}${bad ? ` · ${r.ineligibleReason}` : ''}`;
                const pw = label.length * 8.2 + 26;
                const y = p.y + 72 + i * 30;
                return (
                  <g key={r.key} opacity={bad ? 0.75 : 1}>
                    <rect x={p.x - pw / 2} y={y - 18} width={pw} height="26" rx="13" className="res-pill" style={{ stroke: FILL[kind] }} />
                    <text x={p.x} y={y} textAnchor="middle" className="res-text" style={{ fill: TEXT[kind] }} textDecoration={bad ? 'line-through' : undefined}>{label}</text>
                  </g>
                );
              })}
              {isGone && <g><rect x={p.x - 46} y={p.y - 10} width="92" height="22" rx="11" className="gone-bg" /><text x={p.x} y={p.y + 6} textAnchor="middle" className="gone-tag">WITHDRAWN</text></g>}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
