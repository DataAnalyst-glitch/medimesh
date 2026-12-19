// Static table of FICTIONAL sample hospitals around Hyderabad.
// Coordinates are approximate area centres, used only as a distance PLACEHOLDER
// for ranking ties and for drawing the graph (not real hospital locations, not routing distances).
export const HOSPITALS = {
  'sample-kukatpally': { name: 'Kukatpally Sample Hospital', lat: 17.4948, lng: 78.3996 },
  'sample-gachibowli': { name: 'Gachibowli Sample Medical Centre', lat: 17.4401, lng: 78.3489 },
  'sample-secunderabad': { name: 'Secunderabad Sample Hospital', lat: 17.4399, lng: 78.4983 },
  'sample-banjara-hills': { name: 'Banjara Hills Sample Hospital', lat: 17.4126, lng: 78.4482 },
  'sample-lb-nagar': { name: 'LB Nagar Sample Hospital', lat: 17.3457, lng: 78.5522 },
  'sample-madhapur': { name: 'Madhapur Sample Hospital', lat: 17.3850, lng: 78.3700 }
};

// Fallback display name for slugs that are not in the table: "foo-bar" -> "Foo Bar".
const titleCase = (slug) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

export const hospitalName = (slug) => HOSPITALS[slug]?.name || titleCase(slug);

// Great-circle distance in km, rounded to 0.1. Returns null if either hospital is unknown.
export function distanceKm(slugA, slugB) {
  const a = HOSPITALS[slugA];
  const b = HOSPITALS[slugB];
  if (!a || !b) return null;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

// Reverse of hospitalName: "Gachibowli Sample Medical Centre" -> "sample-gachibowli"; "Foo Bar" -> "foo-bar".
// Used where only the display name is known (the summary MediMesh wrote on an exchange task).
export function slugForName(name) {
  const text = String(name ?? '').trim();
  const hit = Object.entries(HOSPITALS).find(([, h]) => h.name.toLowerCase() === text.toLowerCase());
  return hit ? hit[0] : text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
