// Classic US Monopoly board — all 40 spaces in board order.
// Rent schedule verified against the official Hasbro C1009 rulebook title-deed panels
// and the standard US property table. See docs/RULES.md §4 and §6.

export const GROUPS = {
  brown:     { name: 'Brown',      color: '#955436', houseCost: 50,  members: [1, 3] },
  lightblue: { name: 'Light Blue', color: '#aae0fa', houseCost: 50,  members: [6, 8, 9] },
  pink:      { name: 'Pink',       color: '#d93a96', houseCost: 100, members: [11, 13, 14] },
  orange:    { name: 'Orange',     color: '#f7941d', houseCost: 100, members: [16, 18, 19] },
  red:       { name: 'Red',        color: '#ed1b24', houseCost: 150, members: [21, 23, 24] },
  yellow:    { name: 'Yellow',     color: '#fef200', houseCost: 150, members: [26, 27, 29] },
  green:     { name: 'Green',      color: '#1fb25a', houseCost: 200, members: [31, 32, 34] },
  darkblue:  { name: 'Dark Blue',  color: '#0072bb', houseCost: 200, members: [37, 39] },
};

export const RAILROADS = [5, 15, 25, 35];
export const UTILITIES = [12, 28];

export const RAILROAD_RENT = { 1: 25, 2: 50, 3: 100, 4: 200 };
export const UTILITY_MULTIPLIER = { 1: 4, 2: 10 };

export const GO = 0;
export const JAIL = 10;
export const FREE_PARKING = 20;
export const GO_TO_JAIL = 30;

// type: go | street | railroad | utility | chance | chest | tax | jail | parking | gotojail
// rent array for streets: [base, 1 house, 2, 3, 4, hotel]  (set-doubled rent = base * 2)
export const BOARD = [
  { pos: 0,  type: 'go',       name: 'GO' },
  { pos: 1,  type: 'street',   name: 'Mediterranean Avenue', short: 'Mediterranean', group: 'brown',     price: 60,  rent: [2, 10, 30, 90, 160, 250] },
  { pos: 2,  type: 'chest',    name: 'Community Chest' },
  { pos: 3,  type: 'street',   name: 'Baltic Avenue',        short: 'Baltic',        group: 'brown',     price: 60,  rent: [4, 20, 60, 180, 320, 450] },
  { pos: 4,  type: 'tax',      name: 'Income Tax',  amount: 200, taxKind: 'income' },
  { pos: 5,  type: 'railroad', name: 'Reading Railroad',     short: 'Reading RR',    price: 200 },
  { pos: 6,  type: 'street',   name: 'Oriental Avenue',      short: 'Oriental',      group: 'lightblue', price: 100, rent: [6, 30, 90, 270, 400, 550] },
  { pos: 7,  type: 'chance',   name: 'Chance' },
  { pos: 8,  type: 'street',   name: 'Vermont Avenue',       short: 'Vermont',       group: 'lightblue', price: 100, rent: [6, 30, 90, 270, 400, 550] },
  { pos: 9,  type: 'street',   name: 'Connecticut Avenue',   short: 'Connecticut',   group: 'lightblue', price: 120, rent: [8, 40, 100, 300, 450, 600] },
  { pos: 10, type: 'jail',     name: 'Jail / Just Visiting' },
  { pos: 11, type: 'street',   name: 'St. Charles Place',    short: 'St. Charles',   group: 'pink',      price: 140, rent: [10, 50, 150, 450, 625, 750] },
  { pos: 12, type: 'utility',  name: 'Electric Company',     short: 'Electric Co.',  price: 150 },
  { pos: 13, type: 'street',   name: 'States Avenue',        short: 'States',        group: 'pink',      price: 140, rent: [10, 50, 150, 450, 625, 750] },
  { pos: 14, type: 'street',   name: 'Virginia Avenue',      short: 'Virginia',      group: 'pink',      price: 160, rent: [12, 60, 180, 500, 700, 900] },
  { pos: 15, type: 'railroad', name: 'Pennsylvania Railroad', short: 'Penn. RR',     price: 200 },
  { pos: 16, type: 'street',   name: 'St. James Place',      short: 'St. James',     group: 'orange',    price: 180, rent: [14, 70, 200, 550, 750, 950] },
  { pos: 17, type: 'chest',    name: 'Community Chest' },
  { pos: 18, type: 'street',   name: 'Tennessee Avenue',     short: 'Tennessee',     group: 'orange',    price: 180, rent: [14, 70, 200, 550, 750, 950] },
  { pos: 19, type: 'street',   name: 'New York Avenue',      short: 'New York',      group: 'orange',    price: 200, rent: [16, 80, 220, 600, 800, 1000] },
  { pos: 20, type: 'parking',  name: 'Free Parking' },
  { pos: 21, type: 'street',   name: 'Kentucky Avenue',      short: 'Kentucky',      group: 'red',       price: 220, rent: [18, 90, 250, 700, 875, 1050] },
  { pos: 22, type: 'chance',   name: 'Chance' },
  { pos: 23, type: 'street',   name: 'Indiana Avenue',       short: 'Indiana',       group: 'red',       price: 220, rent: [18, 90, 250, 700, 875, 1050] },
  { pos: 24, type: 'street',   name: 'Illinois Avenue',      short: 'Illinois',      group: 'red',       price: 240, rent: [20, 100, 300, 750, 925, 1100] },
  { pos: 25, type: 'railroad', name: 'B. & O. Railroad',     short: 'B&O RR',        price: 200 },
  { pos: 26, type: 'street',   name: 'Atlantic Avenue',      short: 'Atlantic',      group: 'yellow',    price: 260, rent: [22, 110, 330, 800, 975, 1150] },
  { pos: 27, type: 'street',   name: 'Ventnor Avenue',       short: 'Ventnor',       group: 'yellow',    price: 260, rent: [22, 110, 330, 800, 975, 1150] },
  { pos: 28, type: 'utility',  name: 'Water Works',          short: 'Water Works',   price: 150 },
  { pos: 29, type: 'street',   name: 'Marvin Gardens',       short: 'Marvin Gdns',   group: 'yellow',    price: 280, rent: [24, 120, 360, 850, 1025, 1200] },
  { pos: 30, type: 'gotojail', name: 'Go To Jail' },
  { pos: 31, type: 'street',   name: 'Pacific Avenue',       short: 'Pacific',       group: 'green',     price: 300, rent: [26, 130, 390, 900, 1100, 1275] },
  { pos: 32, type: 'street',   name: 'North Carolina Avenue', short: 'N. Carolina',  group: 'green',     price: 300, rent: [26, 130, 390, 900, 1100, 1275] },
  { pos: 33, type: 'chest',    name: 'Community Chest' },
  { pos: 34, type: 'street',   name: 'Pennsylvania Avenue',  short: 'Pennsylvania',  group: 'green',     price: 320, rent: [28, 150, 450, 1000, 1200, 1400] },
  { pos: 35, type: 'railroad', name: 'Short Line Railroad',  short: 'Short Line',    price: 200 },
  { pos: 36, type: 'chance',   name: 'Chance' },
  { pos: 37, type: 'street',   name: 'Park Place',           short: 'Park Place',    group: 'darkblue',  price: 350, rent: [35, 175, 500, 1100, 1300, 1500] },
  { pos: 38, type: 'tax',      name: 'Luxury Tax', amount: 100, taxKind: 'luxury' },
  { pos: 39, type: 'street',   name: 'Boardwalk',            short: 'Boardwalk',     group: 'darkblue',  price: 400, rent: [50, 200, 600, 1400, 1700, 2000] },
];

// Derived: every space that can be owned.
export const DEEDS = BOARD.filter(s => s.price != null).map(s => s.pos);

export function space(pos) {
  return BOARD[((pos % 40) + 40) % 40];
}

/** Mortgage value is always half the purchase price (official). */
export function mortgageValue(pos) {
  const s = space(pos);
  return s.price != null ? s.price / 2 : 0;
}

/** Cost of one house (or hotel) on this street. */
export function houseCost(pos) {
  const s = space(pos);
  return s.group ? GROUPS[s.group].houseCost : 0;
}

export function isOwnable(pos) {
  return space(pos).price != null;
}

/** Next railroad strictly forward of `from`, wrapping. */
export function nextRailroad(from) {
  for (let i = 1; i <= 40; i++) {
    const p = (from + i) % 40;
    if (space(p).type === 'railroad') return p;
  }
  return RAILROADS[0];
}

/** Next utility strictly forward of `from`, wrapping. */
export function nextUtility(from) {
  for (let i = 1; i <= 40; i++) {
    const p = (from + i) % 40;
    if (space(p).type === 'utility') return p;
  }
  return UTILITIES[0];
}

export const TOTAL_HOUSES = 32;
export const TOTAL_HOTELS = 12;
