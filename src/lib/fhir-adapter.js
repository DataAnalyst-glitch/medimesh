// ============================================================
// FHIR-ready adapter (unit-tested only; NOT connected to any live FHIR server).
// Maps FHIR R4 Device resources (with Organization names from the same bundle)
// to the MediMesh offer shape. Patient data is never read: the Device.patient
// reference and every Patient resource are ignored.
//
// Mapping:
//   Device.deviceName[0].name | Device.type.text -> item name
//   Organization.name (via Device.owner)         -> hospital
//   Device.expirationDate                        -> expiry (YYYY-MM-DD)
//   Device.status "entered-in-error"            -> skipped; "inactive" -> offer flagged needsHumanReview
//   certified: only if a Device.note text says "certified" (never assumed)
//   recalled : only if a Device.note text says "recalled"
// An offer with no recognisable owner or name is skipped and reported.
// ============================================================
const slugify = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function fhirToOffers(bundle) {
  const entries = Array.isArray(bundle?.entry) ? bundle.entry.map((e) => e.resource).filter(Boolean) : [];
  const orgs = new Map(entries.filter((r) => r.resourceType === 'Organization').map((o) => [`Organization/${o.id}`, o.name]));
  const offers = [];
  const skipped = [];
  for (const d of entries.filter((r) => r.resourceType === 'Device')) {
    const name = d.deviceName?.[0]?.name || d.type?.text || null;
    const org = orgs.get(d.owner?.reference) || null;
    if (!name || !org) {
      skipped.push({ id: d.id, reason: !name ? 'no device name' : 'no owner organization name' });
      continue;
    }
    if (d.status === 'entered-in-error') {
      skipped.push({ id: d.id, reason: 'entered-in-error' });
      continue;
    }
    const notes = (d.note || []).map((n) => String(n.text || '').toLowerCase());
    const expiry = /^\d{4}-\d{2}-\d{2}/.test(d.expirationDate || '') ? d.expirationDate.slice(0, 10) : null;
    offers.push({
      type: 'offer',
      hospital: `hospital-${slugify(org)}`,
      hospitalName: org,
      item: slugify(name),
      summary: `${name} x1`,
      expiry,
      certified: notes.some((t) => t.includes('certified')),
      recalled: notes.some((t) => t.includes('recalled')),
      // "inactive" devices are listed but not marked certified-by-default, and flagged for a human to confirm.
      needsHumanReview: d.status !== 'active',
      source: `FHIR Device/${d.id}`
    });
  }
  return { offers, skipped };
}
