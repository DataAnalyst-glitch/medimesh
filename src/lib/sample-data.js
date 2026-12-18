// FICTIONAL sample network. SAMPLE DATA: invented hospitals, no patient data.
// Every issue carries the label `mesh-sample` and a unique `sample-<id>` label,
// which is how load-sample-network stays idempotent.
//
// Scenarios built in:
//   RELAY   : Kukatpally needs a ventilator; Gachibowli offers one but needs
//             pulse oximeters; Secunderabad offers pulse oximeters.
//   DIRECT  : LB Nagar needs an ultrasound; Banjara Hills offers one.
//   DECOY   : Madhapur's ventilator offer is RECALLED, so it must never be proposed
//             (it would otherwise be the nearest match for Kukatpally).
//   NO MATCH: Banjara Hills needs a defibrillator; nobody offers one.
export const SAMPLE_DESCRIPTION =
  'SAMPLE DATA: fictional hospital and item, created by MediMesh for demonstration. No patient data.';

export const SAMPLE_ISSUES = [
  { id: 'a-need-vent', type: 'need', hospital: 'sample-kukatpally', item: 'ventilator', summary: 'Portable ventilator x1', priority: 'Highest' },
  { id: 'b-offer-vent', type: 'offer', hospital: 'sample-gachibowli', item: 'ventilator', summary: 'Portable ventilator x1', priority: 'Medium', expiry: '2027-06-30', certified: true },
  { id: 'b-need-oxi', type: 'need', hospital: 'sample-gachibowli', item: 'pulse-oximeter', summary: 'Pulse oximeter x10', priority: 'High' },
  { id: 'c-offer-oxi', type: 'offer', hospital: 'sample-secunderabad', item: 'pulse-oximeter', summary: 'Pulse oximeter x10', priority: 'Medium', expiry: '2027-03-31', certified: true },
  { id: 'd-offer-us', type: 'offer', hospital: 'sample-banjara-hills', item: 'portable-ultrasound', summary: 'Portable ultrasound x1', priority: 'Medium', expiry: '2028-01-31', certified: true },
  { id: 'e-need-us', type: 'need', hospital: 'sample-lb-nagar', item: 'portable-ultrasound', summary: 'Portable ultrasound x1', priority: 'Medium' },
  { id: 'f-offer-vent-recalled', type: 'offer', hospital: 'sample-madhapur', item: 'ventilator', summary: 'Portable ventilator x1', priority: 'Medium', expiry: '2027-09-30', certified: true, recalled: true },
  { id: 'g-need-defib', type: 'need', hospital: 'sample-banjara-hills', item: 'defibrillator', summary: 'Defibrillator x1', priority: 'Medium' }
];

// Labels for one sample issue (spec: type, hospital, item, expiry, certified, recalled).
export function labelsFor(s) {
  return [
    s.type === 'offer' ? 'mesh-offer' : 'mesh-need',
    `hospital-${s.hospital}`,
    `item-${s.item}`,
    ...(s.expiry ? [`expiry-${s.expiry}`] : []),
    ...(s.certified ? ['certified'] : []),
    ...(s.recalled ? ['recalled'] : []),
    'mesh-sample',
    `sample-${s.id}`
  ];
}
