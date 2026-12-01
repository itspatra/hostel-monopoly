# Monopoly — Complete Rules Reference

> Research basis for this implementation. Primary source: **Hasbro official rulebook, product
> C1009** (`instructions.hasbro.com/.../C1009_en-ca_monopoly-game.pdf`, © 1935, 2016 Hasbro),
> extracted and quoted directly. Rent tables cross-checked against the standard US board data.
> Where the official rulebook is silent (e.g. exact tax amounts, which are printed on the board
> rather than in the book), the standard US board values are used and flagged.

Everything in this document is implemented server-side in `server/game/engine.js`.
Deviations and configurable house rules are listed in [§15](#15-house-rules-toggles).

---

## 1. Equipment (official contents list)

From the C1009 rulebook `CONTENTS` panel:

| Item | Count |
|---|---|
| Gameboard | 1 (40 spaces) |
| Tokens | 8 |
| Title Deed cards | 28 |
| Chance cards | 16 |
| Community Chest cards | 16 |
| **Houses** | **32** |
| **Hotels** | **12** |
| Dice | 2 (six-sided) |

Ages 8+. The box states **2–6 players**; older editions state 2–8. This implementation supports
**2–10** (see [§15](#15-house-rules-toggles) — the house/hotel supply is the real constraint, not
the token count).

### Starting money — $1,500 each

Standard bill breakdown (total $1,500):

| Denom | ×  | Value |
|---|---|---|
| $500 | 2 | $1,000 |
| $100 | 2 | $200 |
| $50  | 2 | $100 |
| $20  | 6 | $120 |
| $10  | 5 | $50 |
| $5   | 5 | $25 |
| $1   | 5 | $5 |
| | | **$1,500** |

The Bank's money is effectively **unlimited** for a digital game. The rulebook notes the Banker
*"can play too, but must keep their money separate from the Bank."* In this implementation there
is no human Banker — the server is the Bank, which removes the most common source of real-table
arguments.

---

## 2. Setup and turn order

1. Each player gets **$1,500**.
2. Chance and Community Chest decks are shuffled and placed face down.
3. **Who goes first:** *"Each player rolls both dice. The highest roller starts, and play moves
   to the left."*
4. All tokens start on **GO**.

---

## 3. A turn

> *"1 Roll both dice. 2 Move forward that number of spaces. 3 Where did you land? 4 Your turn is
> over. The player on your left goes next."*

### Doubles

- *"Did you roll a double? Then roll the dice again and take another turn."*
- *"Watch out! If you roll a double 3 times in a row, you must **Go To Jail**!"*
  - The third double sends you to Jail **immediately** — you do **not** move the third roll's
    amount, and you do not take the extra turn.
- Rolling doubles **to get out of Jail** does **not** grant an extra turn (see [§7](#7-jail)).

### Passing GO

> `COLLECT GO SALARY A200 AS YOU PASS` — *"If your move took you onto or past the GO space,
> collect $200 from the Bank."*

- Landing exactly on GO pays **$200**, not $400. There is no official double-salary rule.
- You collect $200 each time you pass, including when a card moves you past GO.
- **Go To Jail** (space or card) never pays GO salary, even though it moves you backwards past it.

---

## 4. The 40 spaces

Board order, position `0`–`39`. `GO` is position 0.

| # | Space | Type | Group |
|---|---|---|---|
| 0 | GO | corner | — |
| 1 | Mediterranean Avenue | street | brown |
| 2 | Community Chest | card | — |
| 3 | Baltic Avenue | street | brown |
| 4 | Income Tax | tax | — |
| 5 | Reading Railroad | railroad | — |
| 6 | Oriental Avenue | street | light blue |
| 7 | Chance | card | — |
| 8 | Vermont Avenue | street | light blue |
| 9 | Connecticut Avenue | street | light blue |
| 10 | Jail / Just Visiting | corner | — |
| 11 | St. Charles Place | street | pink |
| 12 | Electric Company | utility | — |
| 13 | States Avenue | street | pink |
| 14 | Virginia Avenue | street | pink |
| 15 | Pennsylvania Railroad | railroad | — |
| 16 | St. James Place | street | orange |
| 17 | Community Chest | card | — |
| 18 | Tennessee Avenue | street | orange |
| 19 | New York Avenue | street | orange |
| 20 | Free Parking | corner | — |
| 21 | Kentucky Avenue | street | red |
| 22 | Chance | card | — |
| 23 | Indiana Avenue | street | red |
| 24 | Illinois Avenue | street | red |
| 25 | B. & O. Railroad | railroad | — |
| 26 | Atlantic Avenue | street | yellow |
| 27 | Ventnor Avenue | street | yellow |
| 28 | Water Works | utility | — |
| 29 | Marvin Gardens | street | yellow |
| 30 | Go To Jail | corner | — |
| 31 | Pacific Avenue | street | green |
| 32 | North Carolina Avenue | street | green |
| 33 | Community Chest | card | — |
| 34 | Pennsylvania Avenue | street | green |
| 35 | Short Line Railroad | railroad | — |
| 36 | Chance | card | — |
| 37 | Park Place | street | dark blue |
| 38 | Luxury Tax | tax | — |
| 39 | Boardwalk | street | dark blue |

### Corner and action spaces

- **GO** — collect $200 as you pass or land.
- **Jail / Just Visiting** — *"Don't worry. If you land here, just put your token in the Just
  Visiting section."* Nothing happens.
- **Free Parking** — *"Relax! Nothing happens."* **There is no official pot of money here.** The
  rulebook's own TOP TIPS panel says: *"Never put cash in the center of the board; you don't get a
  bonus for landing on Free Parking!"* (available as a house-rule toggle).
- **Go To Jail** — *"Move your token to the In Jail space immediately! Do not collect $200 for
  passing GO. Your turn is then over."*
- **Income Tax** (4) — $200. *Rulebook says "pay the amount shown on the space"; $200 is the
  modern US board value. Pre-2008 boards offered "$200 or 10% of total worth" — available as a
  toggle.*
- **Luxury Tax** (38) — $100. *Same caveat; older boards printed $75.*
- **Chance / Community Chest** — *"Take the top card from the matching pile and immediately do
  what it says. Return it to the bottom of the pile when done."*

---

## 5. Buying property

> *"When you land on a Street that no one owns, either buy it or auction it."*

**Want it?** Pay the printed price, take the Title Deed.

**Don't want it?** *"Then the Banker must auction it. Bids start at A10. All players can bid."*

### Auction rules (official — not optional)

1. *"The Banker starts the auction by offering the space to everyone for $10."*
2. *"Anyone can increase the bid by as little as $1 (even the Banker and the player who originally
   landed on the space)."*
3. *"The highest bidder wins the auction, pays the Bank, and takes the Title Deed card."*
4. **What if no one wants it?** *"That's fine. No one pays anything."* The property stays unowned.

A player may not bid more cash than they have. Mandatory auctions are the single biggest
difference between the official game and most house games, and they keep the game short.

---

## 6. Rent

> **Watch out!** *"The owner must ask you for rent before the next player rolls the dice. If they
> don't ask, you don't have to pay!"*

This implementation collects rent **automatically** by default, with an optional "must claim rent"
mode that enforces the official rule (see [§15](#15-house-rules-toggles)).

**No rent is collected on a mortgaged property.** Rent is also not owed to a player who is In Jail
— actually it *is*: *"You can still collect rent... while you are In Jail."*

### 6.1 Streets

- Base rent as printed.
- **Complete colour set, unimproved → rent is doubled.** *"Rent goes up on each Street as soon as
  you complete the set."*
- With houses/hotel → the printed value for that building level (the colour-set doubling no longer
  applies; the building rent replaces it).

Full official rent schedule:

| Street | Group | Price | House | Rent | Set | 1H | 2H | 3H | 4H | Hotel | Mtg |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Mediterranean Avenue | brown | 60 | 50 | 2 | 4 | 10 | 30 | 90 | 160 | 250 | 30 |
| Baltic Avenue | brown | 60 | 50 | 4 | 8 | 20 | 60 | 180 | 320 | 450 | 30 |
| Oriental Avenue | lightblue | 100 | 50 | 6 | 12 | 30 | 90 | 270 | 400 | 550 | 50 |
| Vermont Avenue | lightblue | 100 | 50 | 6 | 12 | 30 | 90 | 270 | 400 | 550 | 50 |
| Connecticut Avenue | lightblue | 120 | 50 | 8 | 16 | 40 | 100 | 300 | 450 | 600 | 60 |
| St. Charles Place | pink | 140 | 100 | 10 | 20 | 50 | 150 | 450 | 625 | 750 | 70 |
| States Avenue | pink | 140 | 100 | 10 | 20 | 50 | 150 | 450 | 625 | 750 | 70 |
| Virginia Avenue | pink | 160 | 100 | 12 | 24 | 60 | 180 | 500 | 700 | 900 | 80 |
| St. James Place | orange | 180 | 100 | 14 | 28 | 70 | 200 | 550 | 750 | 950 | 90 |
| Tennessee Avenue | orange | 180 | 100 | 14 | 28 | 70 | 200 | 550 | 750 | 950 | 90 |
| New York Avenue | orange | 200 | 100 | 16 | 32 | 80 | 220 | 600 | 800 | 1000 | 100 |
| Kentucky Avenue | red | 220 | 150 | 18 | 36 | 90 | 250 | 700 | 875 | 1050 | 110 |
| Indiana Avenue | red | 220 | 150 | 18 | 36 | 90 | 250 | 700 | 875 | 1050 | 110 |
| Illinois Avenue | red | 240 | 150 | 20 | 40 | 100 | 300 | 750 | 925 | 1100 | 120 |
| Atlantic Avenue | yellow | 260 | 150 | 22 | 44 | 110 | 330 | 800 | 975 | 1150 | 130 |
| Ventnor Avenue | yellow | 260 | 150 | 22 | 44 | 110 | 330 | 800 | 975 | 1150 | 130 |
| Marvin Gardens | yellow | 280 | 150 | 24 | 48 | 120 | 360 | 850 | 1025 | 1200 | 140 |
| Pacific Avenue | green | 300 | 200 | 26 | 52 | 130 | 390 | 900 | 1100 | 1275 | 150 |
| North Carolina Avenue | green | 300 | 200 | 26 | 52 | 130 | 390 | 900 | 1100 | 1275 | 150 |
| Pennsylvania Avenue | green | 320 | 200 | 28 | 56 | 150 | 450 | 1000 | 1200 | 1400 | 160 |
| Park Place | darkblue | 350 | 200 | 35 | 70 | 175 | 500 | 1100 | 1300 | 1500 | 175 |
| Boardwalk | darkblue | 400 | 200 | 50 | 100 | 200 | 600 | 1400 | 1700 | 2000 | 200 |

`Set` = unimproved rent when the owner holds the whole colour group (= 2 × base).
Mortgage value is always ½ the purchase price. Hotel cost = house cost (**plus** returning the 4 houses).

### 6.2 Railroads — price $200, mortgage $100

Rent depends only on how many of the four the owner holds:

| Railroads owned | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Rent | $25 | $50 | $100 | $200 |

### 6.3 Utilities — price $150, mortgage $75

> *"Roll the dice again to decide rent. If the owner has 1 Utility, rent is 4x the dice roll. If
> the owner has 2 Utilities, rent is 10x the dice roll."*

- Landing normally: **the dice you just rolled** are used (the rulebook's "roll again" applies when
  a card sent you there).
- Arriving via the *"Advance to nearest Utility"* Chance card: **roll the dice and pay 10× the
  amount thrown**, regardless of how many utilities the owner holds.

---

## 7. Jail

### Getting in

1. Landing on **Go To Jail** (space 30).
2. Drawing the **Go to Jail** card (one in each deck).
3. **Rolling doubles three times in a row.**

You do **not** pass GO and do **not** collect $200.

### "Just Visiting"

Landing on space 10 any other way is harmless.

### Getting out — three options

> *"1 Pay $50 at the start of your next turn, then roll and move as normal.
> 2 Use a Get Out of Jail Free card at the start of your next turn if you have one (or buy one
> from another player). Put the card at the bottom of the pile, then roll and move.
> 3 Roll a double on your next turn. If you do, you're free! Use the roll to move, and that's the
> end of your turn. You can use up to 3 turns to try for a double. If you don't throw a double by
> your third turn In Jail, pay $50 and use your last roll to move."*

Key details:
- Escaping by doubles does **not** grant another turn.
- On the **third** failed attempt you must pay $50 (or use a card) and you still move that roll.
- If you can't pay the $50 you must raise it by selling/mortgaging, or go bankrupt.

### What you can still do while In Jail

> *"You can still collect rent, auction, buy Houses and Hotels, mortgage, and trade while you are
> In Jail."*

---

## 8. Buildings

### Houses

> *"As soon as you get a colour set, you can start buying Houses (**you don't have to wait for your
> turn**)."*

- Requires the **complete, unmortgaged** colour group.
- Pay the Title Deed's house cost per house.
- **Build evenly:** *"You cannot build a second House on a Street until you've built one on each
  Street in the set."* Max difference between any two streets in a group is 1.
- Max **4 houses** per street.
- *"You cannot build on a Street if any Street in its colour set is mortgaged."*
- Can be bought at any time, including on another player's turn.

### Hotels

- Requires **4 houses on every street** in the colour set.
- Pay the hotel cost (same as house cost) **and return the 4 houses to the Bank**.
- **1 hotel per street**, and no further houses on it.

### Selling buildings back

- Hotels sell to the Bank for **half the cost price**, *"and exchange them immediately for 4
  Houses"* — so selling a hotel requires 4 houses to be available in the Bank.
- Houses sell for **half cost price**, and *"must be sold evenly across the colour set."*
- *"You cannot sell (or trade) buildings to another player."*

### Building shortage — the 32 / 12 limit matters

> *"**Not enough buildings?** If multiple players want the last House or Hotel, the Banker must
> auction it. Bids start at $10."*
> *"**No buildings left?** You can't buy any until someone sells theirs back."*

This is a real, strategically important rule: with 32 houses and 12 hotels, players can deliberately
hoard houses to block opponents from developing ("the housing shortage squeeze"). It is fully
enforced here.

---

## 9. Mortgaging

> *"To mortgage a property, you must first sell all buildings in its colour set to the Bank at half
> their cost price. To mortgage, turn the Title Deed card face down and collect the mortgage value
> on the back from the Bank."*

- You receive the **mortgage value** (= ½ purchase price).
- **To unmortgage:** pay *"mortgage value +10%"*.
- **No rent** can be collected on a mortgaged property.
- *"However, the increased rent level can be collected on the unmortgaged Streets in a colour set.
  The increased rent on unmortgaged Railroads and Utilities may be collected in the same way."*
  → A mortgaged property **still counts** towards the owner's colour-set / railroad / utility
  count for rent purposes on their other properties.
- You cannot build on any street in a colour set containing a mortgaged property.

---

## 10. Trading

> *"You can buy, sell, or swap property with other players **at any time**."*
> *"Property can be traded for cash, other property, and/or Get Out of Jail Free cards. The amount
> is decided by the players making the deal."*

- *"You must sell all buildings on a colour set to the Bank before you can sell or trade a
  Street."* → **No property with buildings on it (anywhere in its colour group) can be traded.**
- *"Mortgaged property can be traded at any agreed price."* The new owner must **immediately**
  either repay the mortgage (mortgage value + 10%) **or** keep it and pay the Bank **10% of the
  mortgage value now**.
- Buildings themselves can never be traded.

---

## 11. Can't pay? (Raising money)

> *"1 Try to raise money. 2 If you're still in debt, you are bankrupt and out of the game!"*
> *"If you owe money and can't pay, try to raise money by selling buildings and/or mortgaging
> properties."*

The engine puts the player into a **DEBT** state: they may sell buildings, mortgage properties and
accept trades, but cannot roll or end their turn until the debt is cleared or they declare
bankruptcy.

---

## 12. Bankruptcy

### Owing another player

Hand over **everything**:
- all cash
- all Get Out of Jail Free cards
- all properties, **including mortgaged ones**

The new owner must immediately either repay each mortgage (value + 10%) or keep it and pay the
Bank 10% of the mortgage value.

### Owing the Bank

> *"Return all your properties to the Bank. Any mortgages are canceled. All your properties must
> immediately be put up for auction."*
> *"Return any Get Out of Jail Free cards to the bottom of the pile."*

Each returned property is auctioned to the remaining players, one at a time, starting at $10.
Buildings are returned to the Bank's supply (no payment).

---

## 13. Winning

> *"If you're the last player when all other players have gone bankrupt, you win!"*
> *"The remaining players keep playing until there is only one person left in the game, the winner!"*

An optional **time/round limit** ending (richest total net worth wins) is provided as a house rule,
since the official game can run very long with many players.

---

## 14. The card decks

16 Chance + 16 Community Chest, classic US (2008–2021) wording. Each is drawn from the top and
returned to the **bottom** of its pile, except Get Out of Jail Free which is held by the player.

### Chance (16)

| # | Card text | Effect |
|---|---|---|
| 1 | Advance to Boardwalk. | Move to 39. No GO salary (Boardwalk is ahead of every Chance space except 36 → from 36 you don't pass GO either). |
| 2 | Advance to Go (Collect $200). | Move to 0, +$200. |
| 3 | Advance to Illinois Avenue. If you pass Go, collect $200. | Move to 24, +$200 only if GO passed (true from Chance 36). |
| 4 | Advance to St. Charles Place. If you pass Go, collect $200. | Move to 11, +$200 if GO passed (true from 22 and 36). |
| 5 | Advance to the nearest Railroad. If unowned, you may buy it from the Bank. If owned, pay the owner **twice** the rental to which they are otherwise entitled. | Nearest forward railroad; 2× railroad rent. |
| 6 | *(identical to 5)* | — |
| 7 | Advance token to nearest Utility. If unowned, you may buy it from the Bank. If owned, throw dice and pay owner a total **ten times** the amount thrown. | Nearest forward utility; always 10×. |
| 8 | Bank pays you dividend of $50. | +$50. |
| 9 | Get Out of Jail Free. | Keep until used or traded. |
| 10 | Go Back 3 Spaces. | Move −3. No GO salary. |
| 11 | Go to Jail. Go directly to Jail, do not pass Go, do not collect $200. | → Jail. |
| 12 | Make general repairs on all your property. For each house pay $25. For each hotel pay $100. | Pay 25/house + 100/hotel. |
| 13 | Speeding fine $15. | −$15. |
| 14 | Take a trip to Reading Railroad. If you pass Go, collect $200. | Move to 5, +$200 if GO passed. |
| 15 | You have been elected Chairman of the Board. Pay each player $50. | −$50 × (players) to each. |
| 16 | Your building loan matures. Collect $150. | +$150. |

**"Nearest Railroad/Utility"** means the next one **forward** around the board (wrapping past GO
and collecting $200 if you do — Chance 36 → Reading Railroad at 5 passes GO).

Chance spaces are at 7, 22, 36. Nearest railroads from those: 7→15, 22→25, 36→5 (passes GO).
Nearest utilities: 7→12, 22→28, 36→12 (passes GO).

### Community Chest (16)

| # | Card text | Effect |
|---|---|---|
| 1 | Advance to Go (Collect $200). | Move to 0, +$200. |
| 2 | Bank error in your favor. Collect $200. | +$200. |
| 3 | Doctor's fee. Pay $50. | −$50. |
| 4 | From sale of stock you get $50. | +$50. |
| 5 | Get Out of Jail Free. | Keep. |
| 6 | Go to Jail. Go directly to jail, do not pass Go, do not collect $200. | → Jail. |
| 7 | Holiday fund matures. Receive $100. | +$100. |
| 8 | Income tax refund. Collect $20. | +$20. |
| 9 | It is your birthday. Collect $10 from every player. | +$10 from each other player. |
| 10 | Life insurance matures. Collect $100. | +$100. |
| 11 | Pay hospital fees of $100. | −$100. |
| 12 | Pay school fees of $50. | −$50. |
| 13 | Receive $25 consultancy fee. | +$25. |
| 14 | You are assessed for street repair. $40 per house. $115 per hotel. | Pay 40/house + 115/hotel. |
| 15 | You have won second prize in a beauty contest. Collect $10. | +$10. |
| 16 | You inherit $100. | +$100. |

> Note: Hasbro rewrote the entire Community Chest deck in 2021 (community-good-deed themed cards).
> This implementation ships the **classic** deck, which is what a ₹4,000 retail box in India
> almost certainly contains.

---

## 15. House-rules toggles

All default to **official**. The host can change them in the lobby.

| Toggle | Default | Effect when on |
|---|---|---|
| `auctionOnDecline` | **on (official)** | Declining an unowned property triggers a mandatory auction. Off = property just stays unowned. |
| `freeParkingPot` | off | Taxes and fines accumulate in a pot, paid to whoever lands on Free Parking. *Explicitly discouraged by Hasbro's own TOP TIPS.* |
| `doubleGoSalary` | off | Landing exactly on GO pays $400. |
| `incomeTaxPercent` | off | Income Tax lets you choose $200 or 10% of total worth (pre-2008 rule). |
| `mustClaimRent` | off | Enforces the official "ask before the next roll or forfeit" rule. |
| `evenBuild` | **on (official)** | Enforce the even-build / even-sell rule. |
| `buildingShortage` | **on (official)** | Enforce the 32-house / 12-hotel supply limit. |
| `jailRentCollect` | **on (official)** | You collect rent while In Jail. |
| `startingCash` | 1500 | — |
| `goSalary` | 200 | — |
| `roundLimit` | 0 (off) | End after N rounds; highest net worth wins. |

## 16. Multi-player scaling (2–10 players)

The official box supports 2–6 (older: 2–8). Beyond that, nothing in the rules breaks, but two
things are worth knowing:

- **Building supply gets tight fast.** With 8–10 players the 32-house limit becomes the dominant
  strategic feature. This is authentic, just more intense.
- **Games get long.** With 7+ players, consider enabling `roundLimit`, or play the official
  **short game** variant.

Token assignment is automatic; 10 distinct 3D tokens are provided (the 8 classic ones plus two
extras).

---

## Sources

- [Hasbro official Monopoly rulebook, product C1009 (PDF)](https://instructions.hasbro.com/api/download/C1009_en-ca_monopoly-game.pdf) — primary source, quoted throughout
- [Monopoly rules (Winning Moves, English PDF)](https://winningmoves.de/media/e3/17/19/1625744399/Monopoly_Rules_English.pdf) — cross-check
- [Monopoly rents and property table](https://www.falstad.com/monopoly.html) — full 22-street rent schedule, railroad and utility rules
- [List of all Monopoly Chance & Community Chest cards (zpag.net)](https://www.zpag.net/Jeux/list_of_all_monopoly_Chance_Community_Chest.html) — card text
- [List of all Monopoly Chance & Community Chest Cards (Monopoly Land)](https://www.monopolyland.com/list-monopoly-chance-community-chest-cards/) — card text, 2021 deck change
- [Monopoly auction rules](https://monopolyclub.com/rules/classic/auctions)
- [Monopoly board layout: all 40 spaces](https://monopolyclub.com/rules/classic/board-layout)
- [Monopoly house and hotel shortage rules](https://quickgamerules.com/monopoly-house-shortage-rule-when-hotels-run-out/)
- [Monopoly Rules (Fandom)](https://monopoly.fandom.com/wiki/Monopoly_Rules)
- [Monopoly brand guidelines / palette reference](https://madegooddesigns.com/monopoly-brand-guidelines/) — visual design research (unofficial)
