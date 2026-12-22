// The cities an appeal can be for. A fixed list, not a box to type in: it
// keeps the city filter on the public board tidy (no "Lahore", "lahore" and
// "LHR" side by side), and it leaves one less place where someone could
// type a name or a phone number onto a public page.
export const CITIES = [
  'Abbottabad', 'Bahawalpur', 'Dera Ghazi Khan', 'Dera Ismail Khan', 'Faisalabad', 'Gilgit', 'Gujranwala', 'Gujrat',
  'Gwadar', 'Hyderabad', 'Islamabad', 'Jhang', 'Jhelum', 'Karachi', 'Kasur', 'Kohat', 'Lahore', 'Larkana', 'Mardan',
  'Mingora', 'Mirpur', 'Mirpur Khas', 'Multan', 'Muzaffarabad', 'Nawabshah', 'Okara', 'Peshawar', 'Quetta',
  'Rahim Yar Khan', 'Rawalpindi', 'Sahiwal', 'Sargodha', 'Sheikhupura', 'Sialkot', 'Skardu', 'Sukkur', 'Turbat', 'Wah Cantonment',
] as const;
export type City = (typeof CITIES)[number];
