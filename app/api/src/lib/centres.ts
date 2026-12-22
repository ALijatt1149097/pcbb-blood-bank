// The places where PCBB takes blood donations: one centre in each city the
// demo covers. A ride for a donor always starts or ends at one of these.
//
// They are a list in the code, not a table, because they change about as
// often as the building does. The addresses are made up.
export interface Centre {
  id: string;
  name: string;
  city: string;
  address: string;
}

export const CENTRES: readonly Centre[] = [
  { id: 'KHI', name: 'PCBB Karachi Centre', city: 'Karachi', address: 'Plot 14, Block 6, Saddar, Karachi' },
  { id: 'LHE', name: 'PCBB Lahore Centre', city: 'Lahore', address: '22 Canal Road, Gulberg, Lahore' },
  { id: 'ISB', name: 'PCBB Islamabad Centre', city: 'Islamabad', address: 'Street 9, Sector G-8, Islamabad' },
  { id: 'RWP', name: 'PCBB Rawalpindi Centre', city: 'Rawalpindi', address: '5 Hospital Road, Cantt, Rawalpindi' },
  { id: 'LYP', name: 'PCBB Faisalabad Centre', city: 'Faisalabad', address: '31 College Road, Civil Lines, Faisalabad' },
  { id: 'MUX', name: 'PCBB Multan Centre', city: 'Multan', address: '8 Clinic Road, Cantt, Multan' },
  { id: 'PEW', name: 'PCBB Peshawar Centre', city: 'Peshawar', address: '17 University Road, Peshawar' },
  { id: 'UET', name: 'PCBB Quetta Centre', city: 'Quetta', address: '3 Hospital Road, Cantt, Quetta' },
];

export const centreById = (id: string): Centre | undefined => CENTRES.find((centre) => centre.id === id);

/** Rides stay inside one city, so a donor is offered the centres of their own city. */
export const centresIn = (city: string): Centre[] => CENTRES.filter((centre) => centre.city.toLowerCase() === city.trim().toLowerCase());
