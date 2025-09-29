# Town Ain't Big Enough

## Quick Start (2-minute rules)
- Teams: Good vs Bad.
- Goal:
  - Good: Arrest the Most Wanted.
  - Bad: Steal enough gold to bribe the Mayor.
- Gold target X: 3 + ceil((N − 5) / 2). (5–6p: 3 gold, 7–8p: 4 gold, 9–10p: 5 gold)
- Each round (curfew): Two locations appear (e.g., Bank vs Train). Everyone secretly chooses one.
- Resolution per location:
  - Majority wins that location; ties do nothing.
  - Bad majority: steal that location’s gold.
  - Good majority AND Sheriff/Deputy present AND Sheriff’s target is there: target is arrested; no gold stolen.
- Win:
  - Good win immediately if the Most Wanted is arrested.
  - Bad win when total stolen gold ≥ X (Mayor bribed).

Jump in and play—everything else you’ll learn as you go.

---

## Detailed Rules (Playtest 1)

### 1) Teams and Objectives
- **Good**: Arrest the Most Wanted.
- **Bad**: Collect X gold bars to bribe the Mayor before the Most Wanted is arrested.
- Gold target: **X = 3 + ceil((N − 5) / 2)** for N = 5–10 players.

### 2) Roles (POC Set)
- **Sheriff (Good)**: Each round, secretly selects an arrest target by player name; may deputize 1 player for that round.
- **Deputy (Good, temporary)**: Chosen each round by the Sheriff; must be present at the arrest site for arrest to succeed (Sheriff OR Deputy must be present).
- **Most Wanted (Bad)**: If arrested at any time, Good immediately win.
- **Turncoat (Bad Converter)**: Once per game, after any round where Bad stole ≥2 gold total, secretly convert one non-jailed player to Bad. Cannot convert Sheriff. Cannot convert jailed.
- **Parson (Good Counterweight)**: Once per game, sanctify one player. That player is immune to conversion. If used in the same round a conversion would hit them, immunity prevails.

Notes:
- Additional roles (Barkeep, Tracker, Banker, etc.) can be layered on later for more depth.

### 3) Round Flow (Curfew)
1. Two heist locations are randomly selected from the list.
2. Sheriff secretly selects one arrest target by player name; may deputize 1 player.
3. Everyone privately chooses one of the two locations to go to.
4. Resolve each location independently:
   - Count Good vs Bad at the location.
   - Majority wins that location. Ties = standoff (nothing happens there).
   - If Bad majority: that location’s gold is stolen and added to Bad’s total.
   - If Good majority AND (Sheriff or Deputy) present AND the Sheriff’s target is present: target is arrested; no gold stolen there.
5. End-of-round effects:
   - Check Bad gold vs target X (Mayor bribed → Bad win).
   - If Bad stole ≥2 gold this round, Turncoat may perform a conversion (once per game, optional).
   - Parson may sanctify (once per game, optional).

### 4) Locations (example yields; tunable)
- Bank: 2 gold
- Train: 2 gold
- Gold Mine: 2 gold
- Cattle Ranch: 1 gold
- Saloon: 1 gold
- Sheriff’s Office: special (no gold; used for jailbreak attempts—see below)
- Others (to theme out later): 1–2 gold

Only one payout per location per round. If Good majority at a location, Bad steal **0** gold there.

### 5) Jail and Jailbreaks
- Arrested players are jailed (cannot affect location resolution) but are not eliminated.
- If the **Sheriff’s Office** appears as one of the two locations: if Bad achieve majority there, they may jailbreak one jailed Bad player instead of stealing gold that round (Sheriff’s Office yields no gold).

### 6) Information
- Public after each round:
  - Which two locations were in play
  - Which side won each location
  - How much gold (if any) was stolen
  - Whether an arrest occurred and who was jailed
- Hidden:
  - Individual alignments and exact headcounts per location
- Optional intel reward (tunable): If Good majority at a location but the target wasn’t there, the Sheriff learns whether the target chose A or B that round.

### 7) Team Knowledge (Baseline)
- Baseline: Bad players know each other. Good do not.
- Variant (spicier): Bad do not initially know each other; once the Bad complete their first successful heist (any gold stolen), the Bad team are revealed to each other in-app.

### 8) Edge Cases & Tie-breakers
- Ties at any location: no gold, no arrest.
- Good majority at both locations: both heists fail; arrest succeeds only at the location where Sheriff/Deputy and the target are all present.
- Bad majority at both locations (rare due to splits): benefits apply only where individual players actually went (each player picks one location).
- Conversion immunity beats conversion if they collide on the same target/round.

### 9) Balance Knobs (for tuning)
- Gold target formula (X).
- Per-location gold yields.
- Conversion gate (e.g., require ≥2 gold stolen that round; once per game; cannot target Sheriff/jailed).
- Parson timing (allow pre- or post-resolution; immunity prevails on same-round collisions).
- Sheriff “near-miss” intel.

### 10) Example Round
- Locations: Bank (2) vs Ranch (1)
- Sheriff targets “Beth” and deputizes “Luna”.
- Everyone chooses secretly.
- Resolution:
  - Bank: Good majority, Sheriff present, Beth present → Beth arrested; 0 gold here.
  - Ranch: Bad majority → +1 gold for Bad.
- End-of-round:
  - Check gold total vs X.
  - If Bad stole ≥2 gold this round (not this example), Turncoat could convert.

---

## Running Locally

1. Install dependencies:

```
npm install
```

2. Start the server:

```
node app.js
```

3. Open the app:

```
http://localhost:3000
```

## Test Mode (Fast Playtesting)

Open the test dashboard:

```
http://localhost:3000/test-mode
```

- Creates town `TEST` with 7 pre-joined players (Jake is Mayor).
- Buttons to open all player tabs, open Mayor-only, and reset the test game.
- Links to each player’s waiting view and post-start role view.

---

## Roadmap (next)
- Implement round engine with two-location prompts and secret choices.
- Add Sheriff target + Deputy flow and presence checks.
- Add gold accounting, conversion and sanctify windows.
- Add jailbreak at Sheriff’s Office.
- Add test controls to simulate rounds and visualize outcomes per player.

