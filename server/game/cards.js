// The 16 Chance and 16 Community Chest cards — classic US (2008-2021) wording.
// See docs/RULES.md §14.
//
// Each card has an `act` descriptor the engine interprets, so the deck stays declarative
// and testable.
//
// act.kind:
//   money        { amount }                        +/- from the Bank
//   moveTo       { pos, goSalary }                 absolute move; goSalary=true pays $200 if GO passed
//   moveBy       { delta }                         relative move, never pays GO salary
//   nearestRail  {}                                advance to next railroad, pay 2x rent
//   nearestUtil  {}                                advance to next utility, pay 10x a fresh dice roll
//   goToJail     {}
//   jailFree     {}                                keep the card
//   repairs      { perHouse, perHotel }
//   payEach      { amount }                        pay each other player
//   collectEach  { amount }                        collect from each other player

export const CHANCE = [
  { id: 'ch-boardwalk',  text: 'Advance to Boardwalk.',
    act: { kind: 'moveTo', pos: 39, goSalary: true } },

  { id: 'ch-go',         text: 'Advance to Go (Collect $200).',
    act: { kind: 'moveTo', pos: 0, goSalary: true } },

  { id: 'ch-illinois',   text: 'Advance to Illinois Avenue. If you pass Go, collect $200.',
    act: { kind: 'moveTo', pos: 24, goSalary: true } },

  { id: 'ch-stcharles',  text: 'Advance to St. Charles Place. If you pass Go, collect $200.',
    act: { kind: 'moveTo', pos: 11, goSalary: true } },

  { id: 'ch-rail-1',     text: 'Advance to the nearest Railroad. If unowned, you may buy it from the Bank. If owned, pay the owner twice the rental to which they are otherwise entitled.',
    act: { kind: 'nearestRail' } },

  { id: 'ch-rail-2',     text: 'Advance to the nearest Railroad. If unowned, you may buy it from the Bank. If owned, pay the owner twice the rental to which they are otherwise entitled.',
    act: { kind: 'nearestRail' } },

  { id: 'ch-util',       text: 'Advance token to nearest Utility. If unowned, you may buy it from the Bank. If owned, throw dice and pay owner a total ten times the amount thrown.',
    act: { kind: 'nearestUtil' } },

  { id: 'ch-dividend',   text: 'Bank pays you dividend of $50.',
    act: { kind: 'money', amount: 50 } },

  { id: 'ch-jailfree',   text: 'Get Out of Jail Free.',
    act: { kind: 'jailFree' } },

  { id: 'ch-back3',      text: 'Go Back 3 Spaces.',
    act: { kind: 'moveBy', delta: -3 } },

  { id: 'ch-jail',       text: 'Go to Jail. Go directly to Jail, do not pass Go, do not collect $200.',
    act: { kind: 'goToJail' } },

  { id: 'ch-repairs',    text: 'Make general repairs on all your property. For each house pay $25. For each hotel pay $100.',
    act: { kind: 'repairs', perHouse: 25, perHotel: 100 } },

  { id: 'ch-speeding',   text: 'Speeding fine $15.',
    act: { kind: 'money', amount: -15 } },

  { id: 'ch-reading',    text: 'Take a trip to Reading Railroad. If you pass Go, collect $200.',
    act: { kind: 'moveTo', pos: 5, goSalary: true } },

  { id: 'ch-chairman',   text: 'You have been elected Chairman of the Board. Pay each player $50.',
    act: { kind: 'payEach', amount: 50 } },

  { id: 'ch-loan',       text: 'Your building loan matures. Collect $150.',
    act: { kind: 'money', amount: 150 } },
];

export const CHEST = [
  { id: 'cc-go',         text: 'Advance to Go (Collect $200).',
    act: { kind: 'moveTo', pos: 0, goSalary: true } },

  { id: 'cc-bankerror',  text: 'Bank error in your favor. Collect $200.',
    act: { kind: 'money', amount: 200 } },

  { id: 'cc-doctor',     text: "Doctor's fee. Pay $50.",
    act: { kind: 'money', amount: -50 } },

  { id: 'cc-stock',      text: 'From sale of stock you get $50.',
    act: { kind: 'money', amount: 50 } },

  { id: 'cc-jailfree',   text: 'Get Out of Jail Free.',
    act: { kind: 'jailFree' } },

  { id: 'cc-jail',       text: 'Go to Jail. Go directly to jail, do not pass Go, do not collect $200.',
    act: { kind: 'goToJail' } },

  { id: 'cc-holiday',    text: 'Holiday fund matures. Receive $100.',
    act: { kind: 'money', amount: 100 } },

  { id: 'cc-taxrefund',  text: 'Income tax refund. Collect $20.',
    act: { kind: 'money', amount: 20 } },

  { id: 'cc-birthday',   text: 'It is your birthday. Collect $10 from every player.',
    act: { kind: 'collectEach', amount: 10 } },

  { id: 'cc-lifeins',    text: 'Life insurance matures. Collect $100.',
    act: { kind: 'money', amount: 100 } },

  { id: 'cc-hospital',   text: 'Pay hospital fees of $100.',
    act: { kind: 'money', amount: -100 } },

  { id: 'cc-school',     text: 'Pay school fees of $50.',
    act: { kind: 'money', amount: -50 } },

  { id: 'cc-consult',    text: 'Receive $25 consultancy fee.',
    act: { kind: 'money', amount: 25 } },

  { id: 'cc-streetrep',  text: 'You are assessed for street repair. $40 per house. $115 per hotel.',
    act: { kind: 'repairs', perHouse: 40, perHotel: 115 } },

  { id: 'cc-beauty',     text: 'You have won second prize in a beauty contest. Collect $10.',
    act: { kind: 'money', amount: 10 } },

  { id: 'cc-inherit',    text: 'You inherit $100.',
    act: { kind: 'money', amount: 100 } },
];

/** Fisher-Yates using an injected RNG so games are reproducible from a seed. */
export function shuffled(cards, rng = Math.random) {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
