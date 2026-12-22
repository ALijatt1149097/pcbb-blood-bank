// The universities a donor can give blood for, on the university
// leaderboard. A plain list in a file of its own (it imports nothing), so
// the demo data script can use it too.
//
// The names are real universities in the eight cities of the demo data, so
// the list reads like a real one. Which of them "take part", and every
// number on the leaderboard, is made up like the rest of the demo. A donor
// picks their own university; PCBB does not check that they study there.
//
// To add a university, add a line. Keep the ids: donors' choices are stored
// by id.
export interface Campus {
  id: string;
  name: string;
  city: string;
}

export const CAMPUSES: readonly Campus[] = [
  { id: 'pu', name: 'University of the Punjab', city: 'Lahore' },
  { id: 'lums', name: 'Lahore University of Management Sciences', city: 'Lahore' },
  { id: 'uet-lhr', name: 'University of Engineering and Technology, Lahore', city: 'Lahore' },
  { id: 'gcu-lhr', name: 'Government College University, Lahore', city: 'Lahore' },
  { id: 'kemu', name: 'King Edward Medical University', city: 'Lahore' },
  { id: 'ku', name: 'University of Karachi', city: 'Karachi' },
  { id: 'ned', name: 'NED University of Engineering and Technology', city: 'Karachi' },
  { id: 'iba', name: 'Institute of Business Administration, Karachi', city: 'Karachi' },
  { id: 'duhs', name: 'Dow University of Health Sciences', city: 'Karachi' },
  { id: 'nust', name: 'National University of Sciences and Technology', city: 'Islamabad' },
  { id: 'qau', name: 'Quaid-i-Azam University', city: 'Islamabad' },
  { id: 'comsats', name: 'COMSATS University Islamabad', city: 'Islamabad' },
  { id: 'fast', name: 'FAST National University', city: 'Islamabad' },
  { id: 'iiui', name: 'International Islamic University, Islamabad', city: 'Islamabad' },
  { id: 'air', name: 'Air University', city: 'Islamabad' },
  { id: 'rmu', name: 'Rawalpindi Medical University', city: 'Rawalpindi' },
  { id: 'arid', name: 'PMAS Arid Agriculture University', city: 'Rawalpindi' },
  { id: 'fjwu', name: 'Fatima Jinnah Women University', city: 'Rawalpindi' },
  { id: 'uaf', name: 'University of Agriculture, Faisalabad', city: 'Faisalabad' },
  { id: 'gcuf', name: 'Government College University, Faisalabad', city: 'Faisalabad' },
  { id: 'bzu', name: 'Bahauddin Zakariya University', city: 'Multan' },
  { id: 'nmu', name: 'Nishtar Medical University', city: 'Multan' },
  { id: 'uop', name: 'University of Peshawar', city: 'Peshawar' },
  { id: 'uet-psh', name: 'University of Engineering and Technology, Peshawar', city: 'Peshawar' },
  { id: 'kmu', name: 'Khyber Medical University', city: 'Peshawar' },
  { id: 'uob', name: 'University of Balochistan', city: 'Quetta' },
  { id: 'buitems', name: 'BUITEMS', city: 'Quetta' },
];

const byId = new Map(CAMPUSES.map((campus) => [campus.id, campus]));

export const campusById = (id: string | null | undefined): Campus | null => (id ? (byId.get(id) ?? null) : null);
export const campusesIn = (city: string): Campus[] => CAMPUSES.filter((campus) => campus.city === city);
