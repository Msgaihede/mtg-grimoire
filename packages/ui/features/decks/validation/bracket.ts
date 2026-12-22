/**
 * The Commander bracket, estimated — **a floor, an advisory, and never a verdict**.
 *
 * Brackets are the Commander Format Panel's power scale, 1 to 5, and every published word about
 * them says the same thing: they are a conversation opener between players at a table. So this
 * module returns a {@link BracketEstimate} rather than {@link ValidationIssue}s, nothing it
 * computes can make a deck illegal, and {@link bracketWarning}'s one sentence is written to be
 * read as a remark rather than as an error.
 *
 * **The brackets are numbers here, and only numbers.** The panel names them and has renamed most of
 * them once already (14 December 2026); the owner's call on issue #1800 is that this app shows the
 * number alone.
 *
 * ## The rules, as of 14 December 2026
 *
 * [The announcement](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026):
 *
 *     1, 2  no Game Changers · no two-card combos · no more than one extra turn · no mass land denial
 *     3     up to 3 Game Changers, none of them fast mana · the rest as in 1 and 2
 *     4     up to 6 Game Changers, up to 3 of them fast mana · no mass land denial
 *     5     no restrictions
 *
 * ## What it reads, and how well it can see each one
 *
 * * **Game Changers**, and which of them are **permanent fast mana**, are two *columns*
 *   (`cards.game_changer`, `cards.game_changer_category`), maintained by the panel and delivered by
 *   a sync. Nothing here hardcodes either list, which is the whole reason the counts are
 *   trustworthy.
 * * **Mass land denial** and **extra turns** are read out of oracle text, so they are
 *   heuristics with names attached. The estimate discloses the cards behind each number for
 *   exactly that reason: a reader who disagrees can see which card caused it.
 * * **Combos** are a fact about an *interaction* and cannot be read out of any card's own text.
 *   They arrive as {@link DeckCombo}s from Commander Spellbook's bulk file; {@link comboFloor} is
 *   what this app makes of one. **A database that has never fetched that file is a supported
 *   state**: `combos` defaults to empty and the estimate reads without them. That is the floor
 *   working, not an error.
 *
 * What it deliberately does **not** try to see: how many turns of setup a deck needs, and whether
 * its owner *intends* the extra turns and combos its cards allow. Both are claims about how a deck
 * plays, and no list of cards answers them.
 *
 * ## Why a floor and not a bracket
 *
 * Every bracket restriction is written as a prohibition, so what a card list can honestly answer
 * is always "not allowed below N", never "is N". {@link BracketEstimate.floor} is that number, and
 * it is why a *set* bracket can be checked against it at all: a deck told it is bracket 2 that
 * reads as a floor of 4 is a mismatch worth a sentence, and a deck told it is bracket 5 never is.
 *
 * ## Why the floor is never 1, and can be 5
 *
 * **Brackets 1 and 2 have the same card limits, word for word.** What separates them is whether the
 * deck puts a theme before power, which no card list shows. So a deck that flags nothing reads as
 * {@link BASE_FLOOR}, 2, and 1 is a number only a reader can write down.
 *
 * **5 is a reading since the December 2026 rules.** Until then brackets 4 and 5 had identical deck
 * restrictions and the floor stopped at 4; now 4 has limits of its own, and a deck past them is
 * allowed nowhere else. A deck built to win at any cost whose cards fit bracket 4 is still the
 * reader's to set to 5.
 *
 * Full record: `docs/reference/commander-brackets.md`.
 */
import type { ComboBracketTag, DeckCombo } from "@/lib/ipc";
import type { BracketCardFacts } from "./types";

/**
 * One rule that set the floor, and what it read.
 *
 * Every entry in {@link BracketEstimate.reasons} forces the floor the estimate reports — a
 * rule that fired at a *lower* bracket is not a reason, it is just a signal, and the named
 * lists on the estimate are where those live. That is what makes the number arguable rather
 * than oracular: a reader who disagrees with a 4 can see the one rule responsible for it and
 * the cards that rule read.
 */
export interface BracketReason {
  /**
   * Stable machine handle, so a panel can group by it and a test can name one without matching
   * prose — the same contract {@link ValidationIssue.code} holds.
   */
  code: "game-changers" | "fast-mana" | "mass-land-denial" | "extra-turns" | "combo";
  /** The bracket this rule alone forces: 3, 4 or 5. */
  floor: number;
  /**
   * The card names behind it — the Game Changers, the fast mana among them, the denial, the
   * extra-turn cards, or the combo's own cards in the order Spellbook lists them.
   */
  cards: string[];
  /** The combo behind a `"combo"` reason, and absent on every other. */
  combo?: DeckCombo;
}

/** A reading of a deck's power level: the floor, and everything it was read from. */
export interface BracketEstimate {
  /**
   * **2–5, and never 1** — the lowest bracket this deck is allowed in, not the bracket it is.
   * See the module header for why; {@link BASE_FLOOR} is the bottom.
   */
  floor: number;
  gameChangers: number;
  /** The cards behind the number, for the panel's disclosure. */
  gameChangerNames: string[];
  /** The ones among {@link gameChangerNames} the panel files under permanent fast mana. */
  fastManaNames: string[];
  massLandDenial: string[];
  extraTurns: string[];
  /**
   * Combos the deck **definitely** has: every card they name is in it, and they need nothing
   * else. These are the ones that feed the floor.
   */
  combos: DeckCombo[];
  /**
   * Combos whose named cards are all present but which also need a *template* — "a creature
   * with flying", "a way to sacrifice a creature" — which this app cannot check against a
   * card list.
   *
   * They are kept out of the arithmetic and shown to the reader anyway, and both halves of
   * that matter. Counting them would raise a floor on a combo the deck may well not have;
   * dropping them silently would hide a real interaction from the one person who *can* tell
   * whether the template is there. Neither failure is visible from the outside, which is why
   * the split is a field rather than a filter.
   */
  possibleCombos: DeckCombo[];
  /**
   * Every rule that set or matched {@link floor}.
   *
   * **Empty exactly when no rule fired at all** — a floor of {@link BASE_FLOOR} reached by
   * nothing, and why {@link bracketWarning} carries a guard for an empty list instead of an
   * assertion.
   */
  reasons: BracketReason[];
}

/**
 * A card's whole printed text, every face included, lowercased once for the greps below.
 *
 * `faces` is JSON — unlike `colors`/`colorIdentity` — and a blob this module cannot read is no
 * faces at all rather than a thrown error, because a bracket estimate must not be the thing
 * that breaks a deck screen.
 */
function textOf(card: BracketCardFacts): string {
  const parts = [card.oracleText ?? ""];
  if (card.faces !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(card.faces);
    } catch {
      parsed = null;
    }
    if (Array.isArray(parsed)) {
      for (const face of parsed as Record<string, unknown>[]) {
        if (face !== null && typeof face === "object" && typeof face.oracle_text === "string") {
          parts.push(face.oracle_text);
        }
      }
    }
  }
  return parts.join("\n").toLowerCase();
}

/** Sentences, roughly — enough to keep "destroy all creatures" and a later mention of lands
 *  from being read as one clause. */
function sentencesOf(text: string): string[] {
  return text.split(/[.\n]/);
}

/**
 * The word `lands`, and **only** the word.
 *
 * A substring test reads `Islands` and `Highlands` as `lands`, which is how Pirate Ship and
 * Walk the Aeons came to be mass land denial — **twenty** cards, nearly every one of them an
 * old blue creature that cares about Islands. The boundary is the whole fix for that half.
 */
const LANDS = /\blands\b/;

/**
 * Who a sacrifice is aimed at.
 *
 * "Sacrifice" and "lands" in one sentence is a *cost* far more often than it is denial —
 * Lotus Field, Lotus Vale, Mana Seism, Devastating Summons, every `Kicker—Sacrifice two lands`
 * — and one hit here pins the whole estimate at bracket 5. Real mass land denial is written at
 * the table: `each player`, `each opponent`, or `all lands`.
 */
const TABLE_FACING = /each player|each opponent|all lands/;

/**
 * Mass land denial, read a sentence at a time.
 *
 * The printed shapes, all four of them live: `"Destroy all lands."` (Armageddon),
 * `"Destroy all nonbasic lands."` (Ruination), `"Destroy all artifacts, creatures, and
 * lands."` (Jokulhaups) and `"Each player sacrifices four lands of their choice."` (Wildfire).
 * One phrase cannot cover them, so the test is a sentence about **`lands`** plus either
 * `destroy all` or a {@link TABLE_FACING} sacrifice.
 *
 * The last clause is the one that keeps a board wipe out: `"Destroy all permanents except for
 * artifacts and lands"` (Scourglass) names lands only as the things it *spares*. Where every
 * mention of them falls after an `except`, the sentence is about what survives — and where one
 * falls before it, as in Keldon Firebombers' `"sacrifices all lands they control except for
 * three"`, it is denial with a remainder.
 *
 * Measured on the live corpus (2026-08-05) as **this function reads it** — every face's text,
 * not just the row's — the three clauses come off one at a time:
 *
 *     105  the naive test          →  85  word boundary  →  42  table-facing  →  39  except
 *
 * and every one of the well-known pieces survives the cut: Armageddon, Ravages of War,
 * Ruination, Jokulhaups, Obliterate, Decree of Annihilation, Wildfire, Death Cloud, Pox,
 * Catastrophe, Devastation, Global Ruin, Tectonic Break, Fall of the Thran, From the Ashes.
 *
 * **Unchanged by the rules' rewrites, and deliberately so.** What an update moves is what the
 * *mapping* does with a hit — bracket 5 since December 2026 — and not one word of what counts as a
 * hit.
 */
function isMassLandDenial(text: string): boolean {
  return sentencesOf(text).some((sentence) => {
    if (!LANDS.test(sentence) || sparesTheLands(sentence)) return false;
    if (sentence.includes("destroy all")) return true;
    return sentence.includes("sacrific") && TABLE_FACING.test(sentence);
  });
}

/** Every mention of lands sits after an `except`, so the sentence lists what it leaves alone. */
function sparesTheLands(sentence: string): boolean {
  const except = sentence.indexOf("except");
  return except >= 0 && sentence.slice(0, except).search(LANDS) < 0;
}

/**
 * Shutting extra turns off is not taking one.
 *
 * Stranglehold, Trouble in Pairs and Gerrard's Hourglass Pendant say `"If a player would begin
 * an extra turn, that player skips that turn instead."` and nothing else about turns — three of
 * the 68 cards in the corpus that mention an extra turn, and the only three that take none.
 */
const TURN_DENIAL = /extra turn[^.\n]*?skips that turn|skips that turn[^.\n]*?instead/;

/**
 * `"Take an extra turn after this one."` and every variant of it, plurals included.
 *
 * **Read a sentence at a time, and that is the rule rather than this file's habit.** Ugin's
 * Nexus does both things: it denies the table's extra turns in its first sentence and hands its
 * controller one in its second (`"instead exile it and take an extra turn after this one"`). It
 * is a Commander-legal extra-turn engine, and a card that says one denial sentence anywhere
 * must not be able to hide every turn it grants — the whole text tested at once loses exactly
 * this card, and it is the only card in the corpus the two readings disagree about (65 against
 * 64).
 *
 * **It counts cards, not turns**, which is the panel's own rule of thumb ("no more than one
 * extra-turn card per deck"): Time Stretch, which hands out two on its own, is one card here.
 */
function isExtraTurn(text: string): boolean {
  return sentencesOf(text).some(
    (sentence) => sentence.includes("extra turn") && !TURN_DENIAL.test(sentence),
  );
}

/** The feature Commander Spellbook's editors file a combo under when it takes the table's lands. */
const MASS_LAND_DENIAL_FEATURE = "Mass Land Denial";

/** The letters of a two-card combo that *does* something: every one but `E` and `B`. */
const RELEVANT_TAGS: ReadonlySet<string> = new Set<ComboBracketTag>(["R", "S", "P", "O", "C"]);

/**
 * The bracket a combo forces, or `null` where it forces none. **This is the whole of what this app
 * decides about combos.**
 *
 *     5  it produces mass land denial, which every bracket below 5 bars
 *     4  it is tagged `R` — infinite turns, control of every opponent's turns, a fast two-card win
 *     4  it is two cards, tagged `S`, `P`, `O` or `C`
 *     -  anything else
 *
 * **The number of pieces is what decides since December 2026**, and Spellbook's letter only says
 * whether the combo matters. The rules used to bar an *early* two-card combo, and the letters
 * encode how early; they now bar a two-card combo outright below bracket 4, "at any point in the
 * game", and say nothing about a combo of three cards or more. So an `S` or a `C` is a 4 with two
 * pieces and nothing with three.
 *
 * * **`E` raises nothing at any size**: Spellbook files a loop there when it wins nothing by
 *   itself, such as a creature entering forever with nothing watching.
 * * **`B` raises nothing**: it is a legality finding and not a power one. The cards in it are
 *   banned, and `engine.ts` already says so.
 * * **`P` at three cards raises nothing here** because the letter then means "holds a Game
 *   Changer", and the Game Changer rule counts that card itself.
 * * **A letter this build does not know raises nothing**: it comes out of a file this app does not
 *   control.
 *
 * `pieces` is the cards the combo names plus the unnamed ones it also needs (`templateCount`), so a
 * two-card combo that wants "a sacrifice outlet" too is three.
 */
export function comboFloor(tag: ComboBracketTag, pieces: number, produces: string): number | null {
  if (tag === "B") return null;
  if (produces.split("\n").includes(MASS_LAND_DENIAL_FEATURE)) return 5;
  if (tag === "R") return 4;
  return pieces <= 2 && RELEVANT_TAGS.has(tag) ? 4 : null;
}

/**
 * The brackets a combo is allowed in, as the numbers a reader is shown.
 *
 * **Derived from {@link comboFloor} and never tabulated a second time.** A floor of N means N
 * through 5 — the same statement the deck advisory makes as a lower bound, said as a set because
 * the card side is not estimating a deck's bracket and has no bound to raise.
 *
 * `B` is the exception and it is not a floor at all: *Banned* is a legality finding, so the
 * answer is the empty list and the caller says "not legal in Commander" rather than drawing
 * five empty pips. Every other `null` answers all five: nothing bars the combo from anywhere.
 */
export function comboBrackets(
  tag: ComboBracketTag,
  pieces: number,
  produces: string,
): readonly number[] {
  if (tag === "B") return [];
  const floor = comboFloor(tag, pieces, produces) ?? 1;
  return [1, 2, 3, 4, 5].filter((n) => n >= floor);
}

/**
 * Where the estimate starts: **2**, what a deck that flags nothing reads as.
 *
 * Not 1, because brackets 1 and 2 have the same card limits and differ only in what the builder is
 * trying to do. See the module header.
 */
const BASE_FLOOR = 2;

/** `cards.game_changer_category` for the panel's *Permanent Fast Mana* — Scryfall's own slug. */
const FAST_MANA = "fastmana";

/**
 * A reading of this deck's bracket floor.
 *
 * An inactive category is dropped for the same reason every rule in `engine.ts` drops one — a
 * pile the user switched off is not the deck, and the seeded Maybeboard is only the commonest
 * of those. Everything else counts, the companion included: it is a card the deck plays.
 *
 * Cards are counted **by name**, once each. In Commander that is also the number of copies,
 * and in a format where it is not, "this deck runs Rhystic Study" is still one fact about it.
 *
 * **`combos` is optional and empty is a real answer, not a missing one.** A database that has
 * never fetched Commander Spellbook's bulk file has no combo rows to hand over, and the
 * estimate it gets back reads without them. The caller — and only the caller
 * — knows which of those two an empty list is: `combosStatus()` reports whether anything was
 * ever ingested, and the panel says so in words rather than implying the deck has no combos.
 *
 * **The combos handed in are not re-checked here.** They were matched by oracle id against a
 * set of card ids the caller chose, so a caller that queried with rows from a switched-off
 * pile gets back a combo this deck does not really play — and this module cannot tell. The
 * card ids passed to `combosForCards` must come from the same active-category filter applied
 * to `cards` below.
 *
 * **`cards` is {@link BracketCardFacts} rather than the whole `CardFacts` row**, which is a
 * narrowing of the *parameter* and not a change to anything this function does — it already
 * read exactly these six fields and no other. What it buys is a second caller: the deck
 * gallery estimates a floor for every tile on the wall, and `deck_bracket_reads` sends it six
 * fields per card instead of forty, which is a read it can afford to make for every deck at
 * once. `types.ts` carries the whole argument, including why `CardFacts` itself stays wide.
 * A `DeckCard[]` still satisfies this, so the deck editor's call site is untouched.
 *
 * `readonly`, because the array reaching this is React Query's cached one on the gallery side
 * and the editor's own `deck.cards` on the other. Nothing here needs to be told twice — the
 * one thing this function does to the array is `filter`, which builds a new one.
 */
export function estimateBracket(
  cards: readonly BracketCardFacts[],
  combos: readonly DeckCombo[] = [],
): BracketEstimate {
  const deck = cards.filter((card) => card.categoryActive);

  const gameChangerNames: string[] = [];
  const fastManaNames: string[] = [];
  const massLandDenial: string[] = [];
  const extraTurns: string[] = [];

  const seen = new Set<string>();
  for (const card of deck) {
    if (seen.has(card.name)) continue;
    seen.add(card.name);
    // `gameChanger` is `boolean | null`: an orphaned row knows nothing about itself, and a
    // `null` must not be counted in either direction.
    if (card.gameChanger === true) {
      gameChangerNames.push(card.name);
      // A Game Changer whose category this database has not synced yet is counted as a Game
      // Changer and not as fast mana: the floor is then low rather than wrong.
      if (card.gameChangerCategory === FAST_MANA) fastManaNames.push(card.name);
    }
    const text = textOf(card);
    if (isMassLandDenial(text)) massLandDenial.push(card.name);
    if (isExtraTurn(text)) extraTurns.push(card.name);
  }

  // `=== 0` for the definite half and everything else for the possible one, rather than
  // `> 0` on both sides: the split has to be total, and a `templateCount` this app cannot
  // make sense of must land on the side that raises nothing.
  const definite = combos.filter((combo) => combo.templateCount === 0);
  const possibleCombos = combos.filter((combo) => combo.templateCount !== 0);

  const fired = rulesThatFired(
    gameChangerNames,
    fastManaNames,
    massLandDenial,
    extraTurns,
    definite,
  );
  const floor = fired.reduce((high, reason) => Math.max(high, reason.floor), BASE_FLOOR);

  return {
    floor,
    gameChangers: gameChangerNames.length,
    gameChangerNames,
    fastManaNames,
    massLandDenial,
    extraTurns,
    combos: definite,
    possibleCombos,
    reasons: fired.filter((reason) => reason.floor === floor),
  };
}

/**
 * Every rule that fired, each carrying the floor it alone forces. The caller keeps the highest
 * and reports the rules that reached it; a rule that fired lower is a signal the panel still
 * lists by name, and is not a *reason* for the number.
 *
 * The mapping, in one table:
 *
 *     5  ≥ 7 Game Changers · ≥ 4 of them fast mana · any mass land denial
 *     4  4–6 Game Changers · 1–3 of them fast mana · ≥ 2 extra-turn cards
 *     3  1–3 Game Changers
 *     2  none of the above — {@link BASE_FLOOR}, and not a rule, so it fires no reason
 *
 * plus whatever {@link comboFloor} answers for each combo, which is 4 or 5.
 *
 * Every cell is the announcement's own number, read as "past what the bracket below allows".
 * **≥ 2 extra-turn cards → 4** is its rule of thumb rather than its rule: the question it asks is
 * "Do you intend to take more than one additional turn?", and it says that no more than one
 * extra-turn card "will generally get you there". One card therefore fires nothing at all, in
 * bracket 1 as in bracket 3.
 *
 * Order matters only for {@link bracketWarning}, which prints the first reason it is given:
 * the signals read from data this app always has come before the combos, which a database may not
 * have at all.
 */
function rulesThatFired(
  gameChangerNames: string[],
  fastManaNames: string[],
  massLandDenial: string[],
  extraTurns: string[],
  combos: readonly DeckCombo[],
): BracketReason[] {
  const fired: BracketReason[] = [];

  if (gameChangerNames.length >= 1) {
    const n = gameChangerNames.length;
    const floor = n >= 7 ? 5 : n >= 4 ? 4 : 3;
    fired.push({ code: "game-changers", floor, cards: [...gameChangerNames] });
  }

  if (fastManaNames.length >= 1) {
    const floor = fastManaNames.length >= 4 ? 5 : 4;
    fired.push({ code: "fast-mana", floor, cards: [...fastManaNames] });
  }

  if (massLandDenial.length >= 1) {
    fired.push({ code: "mass-land-denial", floor: 5, cards: [...massLandDenial] });
  }

  if (extraTurns.length >= 2) {
    fired.push({ code: "extra-turns", floor: 4, cards: [...extraTurns] });
  }

  for (const combo of combos) {
    const pieces = combo.cards.length + combo.templateCount;
    const floor = comboFloor(combo.bracketTag, pieces, combo.produces);
    if (floor !== null) fired.push({ code: "combo", floor, cards: [...combo.cards], combo });
  }

  return fired;
}

/**
 * How many names a sentence is allowed to carry before it starts counting instead.
 *
 * The advisory panel lists every name it read and should; a *sentence* that did the same would
 * run to nine card names on the kind of deck that trips this warning, and a sentence nobody
 * finishes reading says nothing. Three is enough to recognise the deck.
 */
const NAMES_IN_A_SENTENCE = 3;

function nameList(names: string[]): string {
  if (names.length <= NAMES_IN_A_SENTENCE) return names.join(", ");
  const shown = names.slice(0, NAMES_IN_A_SENTENCE).join(", ");
  return `${shown} and ${names.length - NAMES_IN_A_SENTENCE} more`;
}

/**
 * One reason as a noun phrase, ready to be dropped into a sentence.
 *
 * Exported because the advisory panel and {@link bracketWarning} must not word the same fact
 * two different ways — a reader who sees "2 extra-turn cards" on the button and "extra turns"
 * in the panel is being told about two things.
 *
 * A combo names **all** its cards rather than the first three, because a combo is the set: the
 * ingest can never produce one with no cards in it (the match query joins on
 * `have = card_count`, so a zero-card combo could never match a deck).
 */
export function describeReason(reason: BracketReason): string {
  const n = reason.cards.length;
  switch (reason.code) {
    case "game-changers":
      return `${n} Game Changer${n === 1 ? "" : "s"}: ${nameList(reason.cards)}`;
    case "fast-mana":
      return `${n} fast-mana Game Changer${n === 1 ? "" : "s"}: ${nameList(reason.cards)}`;
    case "mass-land-denial":
      return `mass land denial: ${nameList(reason.cards)}`;
    case "extra-turns":
      return `${n} extra-turn card${n === 1 ? "" : "s"}: ${nameList(reason.cards)}`;
    case "combo":
      return `the combo ${reason.cards.join(" + ")}`;
  }
}

/**
 * The deck's *set* bracket against its estimated floor, in one sentence — or `null`, which is
 * the answer most of the time.
 *
 * `set` is `decks.bracket`, where **`0` means Auto** (`AUTO_BRACKET` in `@/lib/ipc`, mirroring
 * `AUTO_CATEGORY`). The sentinel is compared here rather than imported so that this module
 * stays a pure function of its two arguments, and anything below 1 is read as Auto: a deck
 * that has not been told what it is cannot be told it is wrong.
 *
 * Three things it will not do, each of them on purpose:
 *
 * * **It never fires upward.** A deck set to bracket 4 whose floor reads 2 is a perfectly
 *   ordinary thing — a bracket is a ceiling the table agreed on, and playing under it is not a
 *   mistake. Only a set bracket *below* the floor is a mismatch.
 * * **It never says "illegal", "invalid" or "must".** The floor is built out of two oracle-text
 *   greps and a third party's classification of a combo, and the reader is the one who knows
 *   whether their playgroup cares. The sentence hands them the fact and the reason for it and
 *   stops there.
 * * **It names one reason, not all of them.** Every entry in `estimate.reasons` forces the same
 *   floor, so there is no strongest one to find; the first is the one this app read most
 *   directly, and the panel behind the button lists the rest.
 */
export function bracketWarning(set: number, estimate: BracketEstimate): string | null {
  if (set < 1) return null;
  if (estimate.floor <= set) return null;
  // Exactly one deck gets here with no reason: one the reader has set to **bracket 1** that fires no
  // rule. Its floor is `BASE_FLOOR`, above the 1 they set, and there is nothing to tell them — 1 and
  // 2 have the same card limits, so not one card in the deck contradicts them.
  if (estimate.reasons.length === 0) return null;

  return (
    `Set to bracket ${set}, but the cards suggest bracket ${estimate.floor}+ (${describeReason(estimate.reasons[0])}). Mention it to your playgroup.`
  );
}
