import { useCallback, useEffect, useMemo, useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import {
  ipc,
  ipcError,
  type QueryPredicate,
  type SearchHandoff,
  type SearchRequest,
  type SearchResponse,
  type SearchSortKey,
  type TagNamespace,
} from "@/lib/ipc";
import { BORDERS, type Border } from "@/lib/border";
import { pageLimit, useWantedPage } from "@/lib/pageLimit";
import type { Universe } from "@/lib/universe";
import { FINISHES, type Finish } from "@/lib/finish";
import { MANA_KEYS, type ManaKey } from "@/lib/mana";
import { searchMarksMeta } from "@/lib/searchMarks";
import { applySort, type SortDir, type SortSpec } from "@/lib/sort";
import { useMarketplace } from "@/lib/useMarketplace";
import { viewMemory } from "@/lib/viewMemory";
import {
  chipKey,
  mergeTagTerms,
  termsFor,
  type TagChip,
  type TagSelection,
} from "@/features/tags/tagFilters";
import { useCardFacets, type FacetRequest } from "./useCardFacets";
import {
  parseQuery,
  predicateKey,
  predicateLabel,
  removeTokens,
  setTokenNegated,
  setTokenValue,
  tokenKey,
  wirePredicate,
  type PredicateToken,
  type TagToken,
} from "./queryLanguage";

/**
 * No tag chips — what a caller that has never heard of the tag sidebar passes.
 *
 * One shared frozen object rather than a fresh `{}` per render: it is spread into the
 * request payload and into the facet request, and a caller that hands back a new empty
 * object each time is a caller nothing downstream may depend on the identity of. Frozen for
 * `EMPTY_SELECTION`'s reason — a cast gets past the type and this does not.
 */
const EMPTY_TAG_TERMS: Pick<SearchRequest, "artTags" | "oracleTags" | "artWeightFloor"> =
  Object.freeze({});

/** Rows per request. The backend clamps at 200; 50 is one screenful plus slack. */
export const PAGE_SIZE = 50;

/**
 * The most rows one page may ask for — `search.rs`' `MAX_LIMIT`, which clamps anything larger.
 * What a Ctrl+A walk's pages ask for (`fetchMore`'s `want`, `lib/pageLimit.ts`), so a thousand
 * cards are a 50-row first page and five of these rather than twenty of {@link PAGE_SIZE}.
 */
export const MAX_PAGE_SIZE = 200;

/** How long the search box stays quiet before a keystroke becomes a query. */
export const DEBOUNCE_MS = 300;

/**
 * A typed tag as the predicate Rust resolves **by name, in SQL** — `oracleTag`/`artTag`, the
 * exact term a tag inside an `or` group has travelled as since issue #909 (`queryLanguage.ts`'
 * `termOf`). Its span is kept so {@link searchTerms} can put it back in source order beside the
 * other predicates; {@link wirePredicate} drops it before the payload is built.
 */
function tagPredicate(token: TagToken): PredicateToken {
  return {
    field: token.namespace === "oracle" ? "oracleTag" : "artTag",
    op: "colon",
    value: token.value,
    negated: token.negated,
    start: token.start,
    end: token.end,
  };
}

/**
 * A search box with **no chip row**, read into the two fields a card query takes.
 *
 * The collection, the wishlist, the deck editor's collection column, `QuickAdd`,
 * `DeckCoverPicker`, the header's quick search, the trade picker, the price movers and the
 * scanner's printing picker all send what the reader typed through here. None of them has a
 * `tag_resolve` round trip behind it or a chip row in front of it — that machinery is
 * {@link useCardSearch}'s and the deck filter's (`useDeckCardQuery`).
 *
 * **So a top-level tag travels as an `oracleTag`/`artTag` predicate** (issue #1765), and Rust
 * answers it in `push_card_filters` exactly as it answers one inside an `or` group: matched on
 * `slug_norm` through the same `slug::normalize` `tag_resolve` uses, against the closure tables
 * the chip arms read (`filters::tag_clause`). `atag:"star trek"` on the wishlist is therefore the
 * same narrowing it is on the search page, over the wishlist's own rows.
 *
 * Until 2026-12-06 a top-level tag **folded back into the free text** here instead, on the
 * argument that a dropped term widens the search. It did not widen — but on the wishlist, whose
 * free text is a `LIKE` over the wish's own name, `atag:"star trek"` became a name search for
 * "star trek" and answered nothing at all, which is the issue this replaced. The SQL path keeps
 * that argument's whole point: a tag is never dropped, so the search never widens.
 *
 * - **A negated tag is a `NOT (…)` over the same clause**, which keeps a printing with no
 *   illustration (`-atag:dragon` does not hide a card nobody has tagged), the chip exclude's rule.
 * - **An unknown name matches nothing**, so the list empties — the narrowing failing closed, which
 *   is the direction `useCardSearch`'s `tagQueryBlocked` already takes on the search page. These
 *   surfaces have no chip row to name the unknown tag on; an empty list is their whole answer.
 * - **An orphan row fails a positive tag**, `push_card_filters`' rule for every card-row claim:
 *   there is no illustration or oracle id to ask about.
 *
 * Every term keeps its place in the box: the tags are spliced back among the predicates by their
 * spans, so `t:creature atag:dog` and `atag:dog t:creature` send their terms in the order typed.
 *
 * Absent rather than empty on both fields, which is the rule every other filter in this app
 * follows: a blank `text` and an empty `predicates` are read as unset at the far end, and
 * sending them would make the payload lie about intent — and mint a second query key for the
 * search an untouched box has always made.
 */
export function searchTerms(input: string): { text?: string; predicates?: QueryPredicate[] } {
  const parsed = parseQuery(input);
  const terms = [...parsed.predicates, ...parsed.tags.map(tagPredicate)]
    .sort((a, b) => a.start - b.start)
    .map(wirePredicate);
  return {
    ...(parsed.text ? { text: parsed.text } : {}),
    ...(terms.length > 0 ? { predicates: terms } : {}),
  };
}

/**
 * One typed predicate, as the chip row under the box draws it.
 *
 * **Not a {@link TagChip}, and the difference is the vocabulary rather than the pixels.** A tag
 * chip names a row of a taxonomy — it carries a slug, a namespace and a label Scryfall wrote —
 * and a screen reader is told "oracle tag". `cmc>=3` is none of those things, so it is drawn by
 * its own component saying "search term": a predicate announced as a tag would be exactly the
 * word swap the root `CLAUDE.md` spends a paragraph refusing.
 */
export interface PredicateChip {
  /** `field|op|value`, case-folded, and a group's terms after it (`queryLanguage.ts`'
   *  `predicateKey`) — what the row dedupes on and what the ✕ names. Two terms
   *  that ask the same question are one chip, for the tag row's reason: a chip's identity is the
   *  filter, while a token's is where it sits in the string. */
  key: string;
  /** The term as the reader typed it, minus any leading `-` — `cmc>=3`, `mv>=3`,
   *  `o:"draw a card"`, and a group without its parentheses, `t:goblin or t:elf`. Their spelling
   *  and not a canonical one, because the chip stands over their own sentence and the ✕ edits
   *  that sentence; `queryLanguage.ts`' `predicateLabel` is the rule and names the two
   *  punctuation spellings it words instead (`!fire`, `is:`/`not:`). */
  label: string;
  mode: "include" | "exclude";
}

/**
 * The `legalities` keys the format picker offers, in the order those keys rank — which is a
 * fact about the formats and **not** the order anybody sees.
 *
 * Every picker draws this through `sortOptions` (`@/lib/options`): alphabetically by `label`,
 * with the formats this search has nothing legal in sunk to the bottom. So reordering the
 * array below moves nothing on screen and only costs the keys their one written order — a
 * picker drawn wrong is a bug in that picker's `sortOptions` call, never in this list.
 */
export const FORMATS = [
  { value: "standard", label: "Standard" },
  { value: "pioneer", label: "Pioneer" },
  { value: "modern", label: "Modern" },
  { value: "legacy", label: "Legacy" },
  { value: "vintage", label: "Vintage" },
  { value: "pauper", label: "Pauper" },
  { value: "commander", label: "Commander" },
] as const;

/**
 * One row of the format filter — the `legalities` key the backend filters by, and the word the
 * picker draws it as. Named for the *filter* rather than for a format, because
 * `useFormatSpecs.ts` already exports a `FormatOption` of `{ key, name }` for the deck's own
 * picker and the two are not the same shape.
 */
export interface FormatFilterOption {
  value: string;
  label: string;
}

/**
 * The format filter's widest row: **every card, including the printings no format allows** —
 * art series, tokens, emblems, memorabilia.
 *
 * A value of the format select rather than a chip beside it, because the two controls were
 * asking one question. `Any format` already means "legal in at least one of Scryfall's
 * formats", so the old `Unplayable` chip's only reachable job was to widen *that* row: pressing
 * it with a format picked did nothing at all, because a card legal in Modern is legal
 * somewhere by definition. Three rows in one list say the whole thing once — everything,
 * everything playable, or one named format — and the state that used to mean "Modern, and also
 * the art cards" is gone rather than hidden.
 *
 * **The hyphen is what makes it safe.** This value shares a namespace with the `legalities`
 * keys the backend filters by and with the `format_specs.key`s the deck editor seeds from, and
 * neither has ever carried one: they are single lowercase words (`standardbrawl`,
 * `paupercommander`, `oldschool`). So no real format can collide with the sentinel, and
 * {@link formatParams} can tell them apart by equality rather than by a second flag travelling
 * beside the value.
 */
export const ANY_CARD = "any-card";

/**
 * The two things the format decides — the select and, since the Filter bar board (2026-11), the Include
 * cell's **Tokens & extras** toggle, which is this sentinel ({@link ANY_CARD}; it was the select's
 * `Any card` row). The two never stand on at once: the toggle puts the format back to `Any format`,
 * and a named format replaces the sentinel.
 *
 * The two things the one format select decides: which `legalities` key the backend narrows to,
 * and whether the printings no format allows are in the corpus at all.
 *
 * `playableOnly` rides with **every** row but `Tokens & extras`, the named formats included, and that
 * is not belt-and-braces — it is what makes the three rows nest. A card legal in Modern is
 * legal somewhere, so the flag cannot narrow a format row any further; sending it anyway means
 * one expression answers all three rows, and there is no fourth combination for a reader to
 * reach.
 *
 * Both fields are **absent rather than `false`** on `Tokens & extras`, which is the request every
 * other caller of `search_cards` sends: `playableOnly` is omitted-means-false (the opposite of
 * `paperOnly` beside it — see `SearchRequest.playableOnly`), so "show them" is no filter at
 * all, and spelling it out would make the payload lie about intent.
 *
 * Exported because it is the whole of the mapping and both the page's payload and the facet
 * request are built from it — two copies of this branch are how a wall of cards and the counts
 * greying its chips come to describe different corpora.
 */
export function formatParams(selection: string): { format?: string; playableOnly?: true } {
  if (selection === ANY_CARD) return {};
  return { format: selection || undefined, playableOnly: true };
}

/**
 * The orders the filter bar's sort picker offers.
 *
 * **This array's order is its declaration order and nothing else.** `FilterBar`'s sort
 * `<select>` draws it alphabetically by label through `sortOptions` (`lib/options.ts`), and
 * the only other reader — `sortSelection` below — asks nothing about position. So reordering
 * these eight lines moves nothing a reader sees; it only costs them the one grouping they
 * have, which is the five the table's headers also reach, then the three nothing on screen can.
 * Add to the end.
 *
 * **`manaValue`, `released` and `imageUpdated` have no header to press**, and they are why this
 * picker is
 * more than the table's headers restated. There is no room for two more columns — the reason
 * is at {@link SearchSortKey} — so this is the same trade the collection's select made for
 * "Recently added", from the view whose table is one column wider.
 *
 * **No `Custom…` row, and none can be needed here.** The collection's select carries one
 * because it offers 5 of its 7 keys, so a header can build a sort that select cannot name.
 * This list is *every* key the search sorts by, so `sortSelection` can only ever come back
 * `""` for an empty spec — a state the picker has a real row for.
 */
export const SEARCH_SORT_OPTIONS = [
  { value: "name", label: "Name" },
  { value: "set", label: "Set" },
  { value: "type", label: "Type" },
  { value: "rarity", label: "Rarity" },
  { value: "price", label: "Price" },
  { value: "manaValue", label: "Mana value" },
  { value: "released", label: "Released" },
  // Scryfall's `image_updated_at` (issue #1214) — when a printing's picture was last replaced,
  // which for a set still being previewed is "newest spoiler first".
  { value: "imageUpdated", label: "Image updated" },
] as const satisfies readonly { value: SearchSortKey; label: string }[];

/**
 * Which direction one press on each key asks for first.
 *
 * Descending on price, because "highest first" is what clicking a money column means, and
 * ascending on everything that reads as a list. The table's own columns carry this too, as
 * documentation; this table is the one that runs, because the state lives here with the
 * query. Keep the two in step.
 *
 * The two keys with no column follow the same split from the picker: `manaValue` ascending
 * because a curve reads as a list, and `released` **descending** because "newest first" is
 * what pressing a release date means — the argument `price` above it carries, and the one
 * behind the collection's `added: "desc"`. `imageUpdated` is descending for the same reason:
 * the question it answers is "which pictures are new".
 */
const SEARCH_FIRST_DIR: Record<SearchSortKey, SortDir> = {
  name: "asc",
  set: "asc",
  type: "asc",
  rarity: "asc",
  price: "desc",
  manaValue: "asc",
  released: "desc",
  imageUpdated: "desc",
};

/**
 * The order the Coming soon widget's set press opens on (issue #1214): newest image first, so a
 * set still being previewed reads as its latest spoilers. Handed to `showSetInSearch`.
 */
export const IMAGE_UPDATED_SORT: SortSpec<SearchSortKey> = [
  { key: "imageUpdated", dir: SEARCH_FIRST_DIR.imageUpdated },
];

/**
 * The filter's colours are the interface's mana symbols — the same six letters in the same
 * order, and `colorParam` depends on that order to make "U then W" and "W then U" the same
 * query key. This module used to declare its own copy; an alias is what is left, because
 * two lists that must stay identical will not.
 */
export type ColorKey = ManaKey;

// `MANA_VALUES` moved to `@/components/FilterChips`, with the chips that draw it. It is not
// re-exported from here: the one importer moved with it, and a pass-through nobody imports
// is a second name for one thing that only exists to be found by a search.

/** Add or remove one value. The order values were picked in is not information. */
export function toggleIn<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * Move a three-state filter on one press: off → the caller's question → its opposite → off.
 *
 * One chip and not two, because the two questions are opposites of each other rather than
 * two independent switches — "owned" and "missing" cannot both be on, and a pair of chips
 * that can be would offer a combination meaning nothing. `first` is which of them the press
 * lands on, because it is not the same question in both views that use this: a search asks
 * "what have I already got", a shopping list asks "what am I still missing".
 *
 * The chip's *label* is what says which state is on — an unpressed chip cannot mean "not
 * owned" and also be the same chip that means it when pressed.
 */
export function cycleTriState(current: boolean | undefined, first: boolean): boolean | undefined {
  if (current === undefined) return first;
  return current === first ? !first : undefined;
}

/** Everything {@link activeFilterCount} counts — every filter the search view offers. */
export interface FilterState {
  text: string;
  /**
   * The format select's whole value: `""` for `Any format`, {@link ANY_CARD} for `Tokens & extras`,
   * or a `legalities` key. Two of those three are "no format filter" and only one of them is
   * the default, which is why the count below tests for a non-empty string rather than for a
   * format.
   */
  format: string;
  /**
   * The colour chips.
   *
   * **The `Exact` toggle is deliberately not a field here**, and that is the one omission on this
   * interface worth arguing. `colorsStrict` modifies the colour filter rather than being a filter
   * of its own — it changes what a picked colour *means*, and narrows nothing at all with none
   * picked — so counting it would move the number on Reset all when nothing new had been
   * narrowed, over a row the reader had already been told was one thing that is on.
   *
   * It was *unreachable* with none picked until 2026-09-23, which is a stronger claim than the
   * one left standing: the toggle is in the tray and always drawn now, so it can be on over an
   * empty colour row. That changes nothing here, because `strictParam` is what reaches the wire
   * and an on flag with no letters reaches it as `undefined`.
   */
  colors: readonly string[];
  sets: readonly string[];
  manaValues: readonly number[];
  /** The X chip — "also the cards with `{X}` in their printed cost". The other half of the
   *  same question `manaValues` asks, which is why the two are counted as one kind below. */
  manaX: boolean;
  /** `false` is a filter too — "the cards I do *not* have" — so this is compared against
   *  `undefined` rather than tested for truthiness. */
  owned: boolean | undefined;
  /** The rarity chips. One kind however many are pressed, like {@link colors}. */
  rarities: readonly string[];
  /** The card-type chips — {@link CARD_TYPES}, ORed with each other. One kind however many are
   *  pressed, for {@link rarities}' reason: a reader who narrowed to instants and sorceries has
   *  narrowed once. */
  types: readonly string[];
  /** The border chips — `regular`/`borderless`/`fullart` (`@/lib/border`), ORed with each other.
   *  One kind however many are pressed, for {@link types}' reason. */
  borders: readonly Border[];
  /** Universes Beyond or Within, or neither — one kind, and optional so a surface that offers no
   *  Universe cell need not say so. */
  universe?: Universe | undefined;
  /**
   * The Finish cell's chips, and **one field for two questions, depending on the surface**. On
   * the card search it is the finishes a *printing* is published in (`printedFinishes` on the
   * wire); on the deck editor's Collection tab, which counts with this function too, it is the
   * finish one *copy* is in (`CollectionQuery.finishes`). Either way it is one control and one
   * narrowing, so one kind — and a surface with no Finish cell passes `[]`.
   */
  finishes: readonly Finish[];
  /**
   * The price band's two ends, either usable alone. `undefined` is "this end is open".
   *
   * **Two fields and one kind**: a reader who has moved both handles has narrowed once, the way
   * three colours are one thing that is on. Counted below as `min !== undefined || max !==
   * undefined` for exactly that reason.
   */
  priceMin: number | undefined;
  priceMax: number | undefined;
}

/**
 * How many *kinds* of filter are on.
 *
 * Kinds, not values: this number captions a Reset all button, and its job is to tell the
 * reader how much is about to change. Three colours in one chip row is one thing that is
 * on, not three.
 */
export function activeFilterCount(f: FilterState): number {
  return [
    f.text.trim().length > 0,
    // **`Tokens & extras` counts, and it is the one row here that *widens*.** This number captions
    // Reset all and answers "how much would pressing this change" — reset puts the select back
    // on `Any format`, so a reader sitting on `Tokens & extras` really does have one thing that press
    // would clear. A count that read zero there would caption a button that changes the wall.
    f.format.length > 0,
    f.colors.length > 0,
    f.sets.length > 0,
    // One term, not two: the X chip rides *inside* the mana-value group and is OR'd with the
    // numerals, so "3 and X" is one thing that is on for the same reason three colours are.
    // It has to be in here at all, though — an X-only search with no term for it would count
    // zero, hide Reset all, and leave a reader who filtered into nothing with no way out.
    f.manaValues.length > 0 || f.manaX,
    f.owned !== undefined,
    f.rarities.length > 0,
    // One kind however many chips are pressed, exactly as the colours and the rarities above it
    // are counted: `Instant` and `Sorcery` together are one narrowing of one question — *which
    // types* — and a reader told `Reset all 2` over one chip row has been given the wrong number
    // about one control.
    f.types.length > 0,
    // One kind each, for the type row's reason: `Borderless` and `Full art` together are one
    // narrowing of *which frame*, and three finishes pressed are one of *which finish*.
    f.borders.length > 0,
    f.finishes.length > 0,
    f.universe !== undefined,
    // One term for the pair, not two: a band is one narrowing however many of its ends the
    // reader has moved — the argument the mana row's `manaValues || manaX` makes.
    f.priceMin !== undefined || f.priceMax !== undefined,
  ].filter(Boolean).length;
}

/**
 * The rows a format picker offers, which is {@link FORMATS} plus — when it is not already one of
 * them — the surface's own default.
 *
 * It has to be able to carry a key `FORMATS` does not list because the deck picker offers every
 * enabled `format_specs` row against this list's seven: a Brawl or an Oathbreaker deck would
 * otherwise open on a filter whose value no option holds, and **a `<select>` given a value none
 * of its `<option>`s carry does not show it — it silently reports the first one**, so the panel
 * would say `Any format` over a filtered wall of cards.
 *
 * A plain function rather than a hook, because two hooks need it: `useCardSearch` and
 * `useCollectionSearch` both seed a format off the deck being edited and both draw the same
 * picker. Each memoises the call on the two strings; the rule is written once.
 */
export function formatsWithDefault(
  defaultValue: string,
  defaultLabel: string | undefined,
): readonly FormatFilterOption[] {
  // The **value** decides, because the value is what `format` was seeded from: a row fenced out
  // for want of a label would leave the filter set to a key the picker cannot draw, which is
  // precisely the case this exists to prevent. A row is still a value *and* a word, so a default
  // carrying no word falls back to its key rather than putting a blank line in the picker.
  // Nothing reaches that fallback today — the one caller that sets a default reads
  // `spec.displayName` — and the two lines must not be able to disagree.
  if (!defaultValue) return FORMATS;
  if (FORMATS.some((f) => f.value === defaultValue)) return FORMATS;
  return [...FORMATS, { value: defaultValue, label: defaultLabel || defaultValue }];
}

/**
 * The picked colours as the backend spells them — `"WU"`, `"C"`, or nothing.
 *
 * Always WUBRG order, so `U` then `W` and `W` then `U` produce the same string and
 * therefore the same query key: picking the same two colours in the other order must not
 * cost a second round trip.
 */
export function colorParam(picked: readonly ColorKey[]): string | undefined {
  if (picked.length === 0) return undefined;
  return MANA_KEYS.filter((c) => picked.includes(c)).join("");
}

/**
 * Add or remove one colour.
 *
 * `C` is exclusive both ways. The backend reads a `colors` of exactly `"C"` as
 * colourless-only and anything else as subset-of-these-letters — and subset semantics
 * already include colourless cards. So `"WC"` would not mean "white or colourless", it
 * would mean plain `"W"`, and a button that silently does nothing is worse than one that
 * clears the others.
 */
export function toggleColor(picked: readonly ColorKey[], key: ColorKey): ColorKey[] {
  if (picked.includes(key)) return picked.filter((c) => c !== key);
  if (key === "C") return ["C"];
  return [...picked.filter((c) => c !== "C"), key];
}

/**
 * The colour row and its `Exact` flag as **one piece of state**, in all four hooks that own a
 * colour filter.
 *
 * **The rule that first forced them together is gone, and the pairing outlived it on purpose.**
 * Until 2026-09-23 clearing the last colour cleared the flag, because the chip was only drawn
 * while a colour was picked and a flag outliving the row was state with no control: invisible to
 * the reader, still in the query key, still waiting to change the meaning of the next colour
 * they pressed. That rule could not be written across two `useState`s without losing presses to
 * batching — `const next = toggleColor(colors, key); setColors(next); if (!next.length) …` reads
 * correctly and is wrong, because `colors` is *this render's*, so three presses before a
 * re-render all compute from the same array and only the last survives. Picking W, U and B gave
 * `Colour: Black`, and four story plays caught it.
 *
 * The `Exact` toggle now lives in the filter tray and is **always drawn**, so the flag can no
 * longer be stranded and {@link toggleColorFilter} carries the colours alone. What keeps the two
 * fields in one state is the other half of the same reading: they are one control's two halves,
 * `NO_COLORS` is the single value `resetAll` puts back, and splitting them would hand every hook
 * a second `useState` whose only job is to be reset alongside the first.
 */
export interface ColorFilter {
  picked: readonly ColorKey[];
  /** "Exactly these colours" rather than "at least these" — a modifier on {@link picked} and
   *  not a filter of its own, which is why it is absent from {@link FilterState} and from every
   *  `activeFilterCount`. Its own field and **not a sentinel character inside the `colors`
   *  string**: that string is read by an uppercase-and-`contains` pass in two languages, and a
   *  marker in it would have to be stripped in both. */
  strict: boolean;
}

/** The cleared colour filter — what every hook opens on and what `resetAll` puts back. */
export const NO_COLORS: ColorFilter = { picked: [], strict: false };

/**
 * A caller's default colours — a {@link colorParam} string, `""` for none — as the filter the row
 * opens on: those letters, **loose** (issue #1725). Loose is the backend's subset reading, which
 * is what a commander's identity means: every card that fits inside it, colourless included.
 */
export function colorFilterFor(defaultColors: string): ColorFilter {
  if (!defaultColors) return NO_COLORS;
  return { picked: MANA_KEYS.filter((c) => defaultColors.includes(c)), strict: false };
}

/**
 * Add or remove one colour, **leaving the flag alone**. See {@link ColorFilter}.
 *
 * It used to drop the flag with the last colour. That rule was the disappearing chip's — with
 * the `Exact` toggle always on screen in the tray, clearing the colours would now flip a control
 * the reader is looking straight at, which is the one thing a visible toggle must never do. The
 * flag stops reaching the wire instead of stopping being true: see each hook's `strictParam`.
 */
export function toggleColorFilter(state: ColorFilter, key: ColorKey): ColorFilter {
  return { ...state, picked: toggleColor(state.picked, key) };
}

/**
 * The card types the chip row offers, **in the order it draws them**.
 *
 * Creature first and Land last, because that is how every decklist reads — `deckBuckets.ts`'s
 * `TYPE_BUCKETS` order, and deliberately not the alphabetical bit order `cardtypes.rs` freezes.
 * A matching order and a display order are two constants here for the reason `autoCategory.ts`
 * gives about its own pair: one constant cannot be both, and folding them together breaks
 * whichever job loses.
 *
 * **This is a third list beside those two rather than a reuse of either**, and the question is
 * what makes it one: `autoCategory.ts` and `deckBuckets.ts` file a card into exactly *one*
 * bucket and disagree with each other about Land on purpose, where a filter asks *does this card
 * have this type* — so a reader who presses `Creature` and cannot find an artifact creature has
 * been told a falsehood.
 *
 * The words must match `cardtypes.rs`'s `TYPE_KEYS` letter for letter — the backend matches
 * exactly and drops anything it does not recognise, so a typo here is a chip that silently
 * filters nothing rather than one that errors.
 */
export const CARD_TYPES: readonly string[] = [
  "Creature",
  "Planeswalker",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
  "Battle",
  "Land",
];

/**
 * The picked types as the backend takes them, or nothing.
 *
 * Sorted, for `setsParam`'s reason: picking Creature then Land is the same search as Land then
 * Creature and must not cost a second round trip.
 */
export function typesParam(picked: readonly string[]): string[] | undefined {
  return picked.length > 0 ? [...picked].sort() : undefined;
}

/**
 * The picked borders as the backend takes them, or nothing — in {@link BORDERS}' order rather
 * than sorted, the way `useCollection` orders its finishes by `FINISHES`: the request then reads
 * the way the chips do, and the order is still a pure function of the set, so picking
 * `Full art` then `Borderless` costs no second round trip. Shared by all four hooks for
 * {@link typesParam}'s reason.
 */
export function bordersParam(picked: readonly Border[]): Border[] | undefined {
  return picked.length > 0 ? BORDERS.filter((b) => picked.includes(b)) : undefined;
}

// `sortCurrency` is gone, and so is the `currency` parameter it fed. It existed to send the
// selected currency **only** when a money column was deciding the order, because everything
// else about a price was decided on this side off the twin fields every row carried. Rust now
// answers one price per row for the marketplace it was asked about, so the marketplace decides
// the source *and* the money *and* the order together, and it travels on every price-bearing
// query rather than on the ones that happen to be sorted by money. Two things could not
// disagree any more, so there is nothing left to keep in step.

/**
 * The offset for the page after these, or `undefined` when there is nothing left.
 *
 * Counts the rows actually delivered rather than multiplying a page number by `PAGE_SIZE`.
 * The two agree only while every page comes back full, and one need not: a sync swapping
 * the `cards` table between two requests changes what the offsets address, so a page can
 * arrive short of what was asked for. A computed offset would then point past rows that
 * were never delivered, and the reader would never see them.
 *
 * `total` is only an end when the backend counted to it. A capped total means "5 000 or
 * more", and stopping there would cut a 116 k-card browse off at the five-thousandth row
 * — so when it is capped, the short page is the only signal that the data ran out.
 */
export function nextOffset(pages: readonly SearchResponse[]): number | undefined {
  const last = pages[pages.length - 1];
  if (!last) return undefined;
  const seen = pages.reduce((n, p) => n + p.items.length, 0);
  // A short page is the end of the data whatever `total` says. The two can disagree — a
  // sync swapping the table between two requests is enough — and believing `total` alone
  // would refetch the same empty page forever.
  if (last.items.length === 0) return undefined;
  if (!last.totalIsCapped && seen >= last.total) return undefined;
  return seen;
}

/**
 * Whether the reader is deep enough into the loaded rows to want the next page.
 *
 * `lastRenderedIndex` is the bottom of the virtualiser's window, so the next page starts
 * downloading while roughly a fifth of the current one is still ahead of the scrollbar.
 */
export function needsNextPage(lastRenderedIndex: number, loadedCount: number): boolean {
  if (loadedCount === 0) return false;
  return lastRenderedIndex >= loadedCount * 0.8 - 1;
}

/**
 * Filter state, the debounce, and the paged query behind the search view.
 *
 * The query is never disabled: an empty box with no filters is a browse of the whole
 * database sorted by name, which is what a card app should open on, and it is also the
 * one request whose empty answer proves the database itself is empty (see `unfiltered`).
 *
 * Two of the three options are **defaults** — the format filter's and the printings mode's —
 * and default is the whole of what they are: the reader can always move either, including to a
 * format the deck they are building is not legal in, and `Any format` never leaves the list.
 * The third, {@link CardSearchOptions.tagTerms}, is not a default but a **narrowing the caller
 * owns**: the search page's picked tags (its tag sidebar, issue #937) are a filter this row has
 * no control for, so they ride in from outside and no control here can clear them. The deck
 * builder's panels pass nothing and get exactly the hook they always had.
 */
export interface CardSearchOptions {
  /**
   * The format the filter opens on, or `null`/absent for "Any format" — the caller's own
   * answer, which the deck editor derives from the open deck.
   *
   * The **caller's**, because only the caller knows whether the key it is holding is one the
   * database can answer: a key with no `legalities` behind it comes back as no rows at all,
   * which is indistinguishable on screen from a search that genuinely matched nothing, and
   * telling those keys apart takes the `format_specs` row the caller already has in hand. A
   * hook cannot make that judgement about a key it was handed, so it does not try; it seeds
   * what it is given, and the caller is the fence. `DeckEditor`'s `searchFormatDefault` is
   * where that fence is written down.
   */
  defaultFormat?: FormatFilterOption | null;
  /**
   * The colours the colour row opens on, or `null`/absent for none — the deck editor's answer for
   * a deck with a commander: the command zone's colour identity (issue #1725, `searchColorDefault`
   * in `features/decks/`). `["C"]` is a colourless commander's.
   *
   * {@link defaultFormat}'s contract exactly: **a default, never a constraint**. It seeds the row
   * **loose** (`strict: false`), which is the backend's subset reading — every card whose identity
   * fits inside these colours, colourless included — and so precisely the cards that may go in
   * the deck. The reader can clear it or pick other colours, and Reset all clears it and it stays
   * cleared until the default itself changes (a commander added, swapped or removed), the same
   * render-phase guard the format uses. Read as its {@link colorParam} string, so a caller
   * building the array inline costs nothing.
   */
  defaultColors?: readonly ColorKey[] | null;
  /**
   * Which printings mode the view **opens** on — `false` (one row per card) unless a caller
   * says otherwise, which is what this hook has always answered.
   *
   * `true` was the retired Tags page's, and the reason is worth keeping: an art tag is a
   * fact about **this illustration**, so collapsing folds five printings into one row drawn by
   * the newest — whose art may have nothing to do with the motif the reader searched for. Art
   * results are printings.
   *
   * A **seed** and not a lock, because `FilterBar` still draws the All printings toggle and a
   * control the reader can see must be one they can move: a reader narrowed to an oracle tag is
   * asking "which cards do this", where one row per card is the right answer. The seed is what
   * makes the page's *opening* answer honest.
   */
  defaultAllPrintings?: boolean;
  /**
   * Tag chips to AND into every request — the search page's tag sidebar, and the one narrowing
   * on this hook that no control in `FilterBar` can reach.
   *
   * The fields are `SearchRequest`'s own, so a caller hands over what `termsFor` built and
   * nothing here re-derives it. **The query key is derived from this object rather than passed
   * beside it** (`JSON.stringify` below), which is what makes "same payload, same key" true by
   * construction: a key and a payload passed as two parameters are two things that can disagree,
   * and the disagreement is invisible — one search answered out of another's cached pages.
   * `tagFilters.ts`'s `termsFor` writes its fields in a fixed order and sorts every list, so the
   * string is stable across two selections that mean the same thing.
   */
  tagTerms?: Pick<SearchRequest, "artTags" | "oracleTags" | "artWeightFloor">;
  /**
   * The deck this search is being run **for** — the deck builder's panel passes the open deck's
   * id, `SearchPage` passes nothing.
   *
   * The fourth thing a caller owns here, and unlike the other three it is not a default the
   * reader can move: no control in `FilterBar` reaches it, because it is not a filter. It
   * changes what "owned" *means* for the whole request — the badge on every tile and the
   * Owned/Missing chip together — from *copies I have* to *copies this deck can use*. See
   * {@link SearchRequest.availableForDeck}.
   *
   * **It is a query-key segment**, which is the half that would be invisible if it were left
   * out: two decks are two answers to the same filters, and the second one opened would be
   * served the first one's cached pages — instantly, from local SQLite, with no spinner and
   * nothing to notice.
   */
  availableForDeck?: number | null;
  /**
   * A set to **open** on, alone and at `Tokens & extras` — `SearchPage` passing the card modal's
   * hand-off when that press is what mounted it (issue #503). Read once, by the `useState` seeds,
   * and ignored after.
   *
   * A seed rather than a {@link showOnlySet} call on the first render, and that is measured
   * rather than tidy: a state change made while the page is *mounting* reaches the query too
   * late, because React Query builds its observer from the first render's options and fetches
   * with those on subscribe. The unfiltered browse went out first, and the set's request second.
   * `defaultFormat`'s seed above is the same fix for the same reason.
   */
  initialSet?: string | null;
  /**
   * The order to **open** in with {@link initialSet} — `store.ts`'s `pendingSearchSort`, which
   * only the Coming soon widget writes (issue #1214). Read once, by the sort's `useState` seed,
   * for `initialSet`'s reason; absent or `null` keeps the remembered sort.
   */
  initialSort?: SortSpec<SearchSortKey> | null;
  /**
   * A search box to **open** on, alone and at `Tokens & extras` — `SearchPage` passing the header's quick
   * search hand-off when that press is what mounted it (issue #1098). {@link initialSet}'s seed
   * for the box instead of the Set chips, read once and ignored after; {@link showOnlyText} is
   * the same answer for a page already mounted.
   */
  initialText?: string | null;
  /**
   * An agent's search to **open** on — `SearchPage` passing the MCP tool `show_search`'s hand-off
   * (`store.ts`'s `pendingSearchHandoff`) when that is what mounted it. {@link initialText}'s seed
   * with the agent's filters in place of the clean slate: the box, the format (`Tokens & extras`
   * when it names none) and every filter are the hand-off's, and the sort and printings mode are
   * too where it names them. Read once and ignored after; {@link showHandoff} is the same answer
   * for a page already mounted, and {@link handoffFilters} is the one mapping both read.
   */
  initialHandoff?: SearchHandoff | null;
  /**
   * Remember this search's filters under this name, so the view opens on them again when the
   * reader comes back to it (issue #908) — `SearchPage` and the light app's phone search pass
   * `"search"`. Absent remembers nothing, which is the deck builder's docked panels: they open on
   * the deck's own format, and a narrowing left over from another deck would be the wrong answer.
   *
   * **Read once, by the `useState` seeds**, so the first request is already the remembered one —
   * {@link initialSet}'s reason. Window-lifetime memory only (`@/lib/viewMemory`): a restart
   * opens fresh.
   *
   * Everything {@link resetAll} clears is remembered, and so are the sort and the printings mode,
   * which are views rather than filters but are the reader's choice all the same. A set hand-off
   * wins over the remembered filters — the reader just asked for that set — and keeps the
   * remembered sort and printings mode, `showOnlySet`'s rule.
   */
  rememberAs?: string;
}

/** What {@link CardSearchOptions.rememberAs} keeps — every piece of state the reader can set. */
interface RememberedSearch {
  text: string;
  format: string;
  colorFilter: ColorFilter;
  types: readonly string[];
  borders: readonly Border[];
  finishes: readonly Finish[];
  universe: Universe | undefined;
  sets: readonly string[];
  manaValues: readonly number[];
  manaX: boolean;
  owned: boolean | undefined;
  rarities: readonly string[];
  priceMin: number | undefined;
  priceMax: number | undefined;
  sort: SortSpec<SearchSortKey>;
  allPrintings: boolean;
}

/**
 * An agent's search as the filter half of {@link RememberedSearch} — every control the Search page
 * draws, set from the hand-off. **One mapping for both ways in**: the seed when the hand-off is
 * what mounted the page (`initialHandoff`) and `showHandoff` on a page already mounted, so the two
 * cannot disagree about what the agent asked for.
 *
 * Every filter is the hand-off's whether it names it or not: an empty list or a `null` is that
 * control cleared, never the reader's last answer left standing, for `showOnlyText`'s reason — the
 * agent asked this question and nothing narrower. `format: null` is `Tokens & extras`, no format
 * filter at all. The sort and the printings mode are views rather than filters and are not here:
 * they change only where the hand-off names them.
 */
function handoffFilters(h: SearchHandoff): Omit<RememberedSearch, "sort" | "allPrintings"> {
  return {
    text: h.text,
    format: h.format ?? ANY_CARD,
    colorFilter: { picked: h.colors, strict: h.colorsStrict },
    types: h.types,
    borders: h.borders,
    finishes: h.finishes,
    universe: h.universe ?? undefined,
    sets: h.sets,
    manaValues: h.manaValues,
    manaX: h.manaX,
    owned: h.owned ?? undefined,
    rarities: h.rarities,
    priceMin: h.priceMin ?? undefined,
    priceMax: h.priceMax ?? undefined,
  };
}

export function useCardSearch(options: CardSearchOptions = {}) {
  const { rememberAs } = options;
  /**
   * What this view held when the reader last left it — {@link CardSearchOptions.rememberAs}.
   *
   * Read once, in a `useState` initialiser, so a later render cannot re-seed from a slot the
   * effect below has since rewritten. `recalled` is the whole memory; `seed` is its filter half,
   * dropped when a set hand-off is what mounted the page.
   */
  const [recalled] = useState(() =>
    rememberAs === undefined ? undefined : viewMemory<RememberedSearch>(rememberAs).recall(),
  );
  // An agent's search, when one mounted the page: its filters are the seed in place of the
  // remembered ones — the set and text hand-offs' clean slate with the agent's answers on it. Only
  // one hand-off is ever pending at a mount (`setActiveView` spends the others before each writes).
  const handed = options.initialHandoff ? handoffFilters(options.initialHandoff) : undefined;
  const seed = handed ?? (options.initialSet || options.initialText ? undefined : recalled);
  // A hand-off's box text, when one mounted the page — the seed for both `text` and the debounced
  // copy the request reads, so the first request is already the hand-off's.
  const seededText = options.initialText || (seed?.text ?? "");
  // Read once, and as a string rather than as the object: every caller builds that object
  // inline, so it is a new identity on every render and nothing may depend on it.
  const defaultFormatValue = options.defaultFormat?.value ?? "";
  // The same for the colour row's default — its WUBRG string, `""` for none. See
  // {@link CardSearchOptions.defaultColors}.
  const defaultColorsValue = colorParam(options.defaultColors ?? []) ?? "";
  /**
   * The caller's tag chips — the search page's tag sidebar, and half of what finally rides.
   *
   * The other half is typed into the search box, and the two are merged into `tagTerms` further
   * down, once the typed names have been resolved. This is the raw caller half, kept apart so
   * the merge has something to name.
   *
   * Nothing depends on the object's *identity*: the request payload is rebuilt inside `queryFn`
   * and the facet request is hashed by React Query with its keys sorted, so a caller building
   * this inline costs nothing.
   */
  const callerTagTerms = options.tagTerms ?? EMPTY_TAG_TERMS;
  /**
   * Which deck this search counts copies for, normalised to the one absent value.
   *
   * `null` and `undefined` both mean "no deck" — the caller may hold a `number | null` and
   * should not have to translate — and they collapse here so the query key below has one
   * spelling of absent rather than two that would mint two keys for one search.
   */
  const availableForDeck = options.availableForDeck ?? undefined;
  // Which marketplace's prices this list is quoting. It is an input to the query rather than
  // a formatting choice: the backend prices the page with it, so it is in the key below and a
  // switch re-asks.
  const { marketplace } = useMarketplace();
  const [text, setText] = useState(seededText);
  // The format select's whole value, which is three kinds of thing in one string: `""` is
  // `Any format` and the default, {@link ANY_CARD} is `Tokens & extras`, anything else is a
  // `legalities` key. {@link formatParams} is the only place that branch is written.
  //
  // Seeded from the caller's default rather than from `""`, so the first request the panel
  // makes is already the filtered one — an empty seed corrected afterwards would send the
  // unfiltered search first and answer it, which is a wall of illegal cards and a second round
  // trip to replace it.
  // `Tokens & extras` when opening on a set, for {@link showOnlySet}'s reason.
  // A remembered format wins over the caller's default: it is the reader's own last answer.
  const [format, setFormat] = useState(
    options.initialSet || options.initialText ? ANY_CARD : (seed?.format ?? defaultFormatValue),
  );
  /**
   * The default this filter is currently *sitting on*, so a changed default can be told from a
   * reader who happens to have picked the same key.
   *
   * React's adjust-state-during-render pattern, and deliberately **not** a `useEffect`. An
   * effect runs after the paint, so the panel would draw one frame of the previous deck's
   * filter and — worse — fire a whole request for it, which against a 116 k-row corpus is a
   * visible wall of the wrong cards. Setting state during render re-runs this component before
   * anything is committed, so the old filter never reaches the DOM or the query.
   *
   * It is also what applies a default that **arrives late**: `useFormatSpecs` is a query, so on
   * the first deck opened in a session this panel mounts before the seed has answered and the
   * default is `null` for a render or two. The seed above cannot catch that one; this does.
   *
   * Compared against the *applied* default rather than against `format`, which is what makes
   * `resetAll` stick: reset clears `format` and touches nothing here, so the default comes back
   * only when the **deck's** format changes, never a beat after the reader cleared it.
   */
  const [appliedDefaultFormat, setAppliedDefaultFormat] = useState(defaultFormatValue);
  if (defaultFormatValue !== appliedDefaultFormat) {
    setAppliedDefaultFormat(defaultFormatValue);
    setFormat(defaultFormatValue);
  }
  // **One state for the row and its `Exact` flag, not two** — one control's two halves, and one
  // value for `resetAll` to put back. {@link ColorFilter} carries the whole reading, including
  // the batching bug behind the rule that used to bind them and the reason that rule is gone.
  //
  // Seeded from the caller's default colours (issue #1725) for the format's reason above: the
  // first request is already the narrowed one. A remembered row wins, and a set or text hand-off
  // opens on no colours, both as the format does.
  const [colorFilter, setColorFilter] = useState<ColorFilter>(() =>
    options.initialSet || options.initialText
      ? NO_COLORS
      : (seed?.colorFilter ?? colorFilterFor(defaultColorsValue)),
  );
  // {@link appliedDefaultFormat}'s guard for the colour default: a commander added, swapped or
  // removed re-seeds the row during render, so no request ever carries the previous commander's
  // colours; a fresh array with the same letters changes nothing, and Reset all sticks.
  const [appliedDefaultColors, setAppliedDefaultColors] = useState(defaultColorsValue);
  if (defaultColorsValue !== appliedDefaultColors) {
    setAppliedDefaultColors(defaultColorsValue);
    setColorFilter(colorFilterFor(defaultColorsValue));
  }
  const colors = colorFilter.picked;
  const colorsStrict = colorFilter.strict;
  // The eight card-type chips — {@link CARD_TYPES}, ORed with each other and ANDed with
  // everything else, which is the rarity chips' shape exactly.
  const [types, setTypes] = useState<readonly string[]>(seed?.types ?? []);
  // The border chips (issue #573) — the type chips' shape one dimension along, over two columns
  // Scryfall stores (`@/lib/border` has the three words and the overlap between them).
  const [borders, setBorders] = useState<readonly Border[]>(seed?.borders ?? []);
  // The Finish cell, over **the printing's published finishes** — Scryfall's `is:foil` rather
  // than the collection's "which finish is this copy in". Named `finishes` here because that is
  // the `FilterSurface` field the tray's cell reads; it reaches the wire as `printedFinishes`,
  // never as `finishes`, which on the collection's flattened payload means the copy's finish.
  const [finishes, setFinishes] = useState<readonly Finish[]>(seed?.finishes ?? []);
  // Universes Beyond or Within (`@/lib/universe`) — one value, because the two partition the
  // printings and both at once is no filter.
  const [universe, setUniverse] = useState<Universe | undefined>(seed?.universe);
  const [sets, setSets] = useState<readonly string[]>(() =>
    options.initialSet ? [options.initialSet] : (seed?.sets ?? []),
  );
  const [manaValues, setManaValues] = useState<readonly number[]>(seed?.manaValues ?? []);
  // The other half of the mana-value question, and **additive rather than exclusive**:
  // Scryfall's `cmc` already counts `{X}` as zero, so `{X}{B}{B}{B}` answers the `3` chip and
  // this one both, and a reader who presses both finds it once. Its own state and not a
  // sentinel inside `manaValues`, because it is not a mana value.
  const [manaX, setManaX] = useState(seed?.manaX ?? false);
  const [owned, setOwned] = useState<boolean | undefined>(seed?.owned);
  const [rarities, setRarities] = useState<readonly string[]>(seed?.rarities ?? []);
  // Two independent ends rather than a `[min, max]` tuple, so moving one does not rewrite the
  // other and so "this end is open" has a value of its own. `undefined` and not `0`/`Infinity`:
  // a zero floor is a real filter (it drops every printing the marketplace does not price) and
  // must not be what an untouched control sends.
  const [priceMin, setPriceMin] = useState<number | undefined>(seed?.priceMin);
  const [priceMax, setPriceMax] = useState<number | undefined>(seed?.priceMax);
  // Not a filter, and deliberately outside `resetAll`: clearing what you are looking at
  // should not also throw away the order you chose to read it in. An agent's search that names an
  // order opens in it, `initialSort`'s rule.
  const handedSort = options.initialHandoff?.sort;
  const [sort, setSort] = useState<SortSpec<SearchSortKey>>(
    handedSort ? [handedSort] : (options.initialSort ?? recalled?.sort ?? []),
  );
  // A **view mode**, and outside `resetAll` for the same reason the sort is: clearing what
  // you are looking at should not also change *how* you are looking at it.
  //
  // Off is one row per card — 37 553 cards rather than 107 337 printings — because "which
  // cards exist" is the question a search box is asked, and "which printings exist" is the
  // question `AllPrintingsDialog` answers.
  //
  // Seeded `false` unconditionally, and nothing outside this row can seed it otherwise any
  // more: "View all printings" used to arrive here as a card to open up, and is a modal drawn
  // over wherever the reader already is now. So the toggle is a press on this row or nothing —
  // an independent view mode rather than the tail of somebody else's navigation.
  //
  // Seeded from the caller rather than pinned `false` since the Tags page landed — see
  // {@link CardSearchOptions.defaultAllPrintings} for why that page opens uncollapsed. A seed
  // and not a lock: the toggle on the filter row is still the reader's. An agent's search that
  // names a mode opens in it; `null` there keeps the reader's.
  const [allPrintings, setAllPrintings] = useState(
    options.initialHandoff?.allPrintings ??
      recalled?.allPrintings ??
      options.defaultAllPrintings ??
      false,
  );
  // The printings no format allows used to be a chip of their own here, `unplayable`, defaulting
  // to off-and-hidden. It is the format select's `Tokens & extras` row now — one control, because the
  // chip and the select were narrowing and widening the same axis and `Modern plus the art
  // cards` was a state nothing wanted. Two things changed with it, both deliberate: the row is
  // **counted by Reset all and cleared by it**, where the chip was neither (it was filed beside
  // `allPrintings` as a statement about the corpus), and it can no longer be on at the same time
  // as a named format. The reason for the default is unchanged and is what `Any format` still
  // means: a card legal in no format at all is an art card, a token, an emblem or a piece of
  // memorabilia, and a search for `lightning bolt` that answers with three of them above the
  // card is a search answering the wrong question.
  // Seeded with the remembered text rather than `""`, so a returning reader's first request is
  // their query and not the unfiltered wall followed 300 ms later by the one they left.
  const [debouncedText, setDebouncedText] = useState(seededText);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedText(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  // Keep what the reader has set, for {@link CardSearchOptions.rememberAs}. The live `text`
  // rather than the debounced one, so a word typed just before leaving is not lost.
  useEffect(() => {
    if (rememberAs === undefined) return;
    viewMemory<RememberedSearch>(rememberAs).keep({
      text,
      format,
      colorFilter,
      types,
      borders,
      finishes,
      universe,
      sets,
      manaValues,
      manaX,
      owned,
      rarities,
      priceMin,
      priceMax,
      sort,
      allPrintings,
    });
  }, [
    rememberAs,
    text,
    format,
    colorFilter,
    types,
    borders,
    finishes,
    universe,
    sets,
    manaValues,
    manaX,
    owned,
    rarities,
    priceMin,
    priceMax,
    sort,
    allPrintings,
  ]);

  /**
   * Scryfall's query syntax, read out of the box — `t:goblin`, `cmc>=3`, `otag:"spot removal"`,
   * `-atag:dragon` — and the free text left over for FTS.
   *
   * Parsed from the **debounced** string rather than the live one, so the chips, the note and
   * the wall all move together. A row that appeared a keystroke at a time while the wall waited
   * would read as three controls arguing. The two gestures that are not typing — a chip's ✕ and
   * its include/exclude toggle — flush the debounce themselves, because a press is a deliberate
   * act and should not sit for 300 ms.
   */
  const parsed = useMemo(() => parseQuery(debouncedText), [debouncedText]);

  /**
   * The typed predicates, as the wire carries them — spans dropped ({@link wirePredicate}).
   *
   * **Absent rather than empty**, so a box with no syntax in it sends exactly the payload it
   * always did: `filters::push_card_filters` reads an empty list as no filter, and React Query
   * would read it as a second search.
   *
   * Nothing keys on this and nothing has to: `debouncedText` is already a segment of both keys
   * below, and these are a pure function of it. A predicate that changed without the text
   * changing would be a parser that is not a function.
   */
  const predicates = useMemo(
    () => (parsed.predicates.length > 0 ? parsed.predicates.map(wirePredicate) : undefined),
    [parsed],
  );

  /** The tokens as asks, and the one string that identifies them. Order matters: the answer is
   *  positional, so two queries naming the same tags in a different order are two questions. */
  const asks = useMemo(
    () => parsed.tags.map((t) => ({ namespace: t.namespace, value: t.value })),
    [parsed],
  );
  const askKey = useMemo(() => asks.map(tokenKey).join(" "), [asks]);

  /**
   * The typed names, as the canonical slugs the filters match on.
   *
   * Keyed on {@link askKey} rather than on the whole query, so editing the free text beside a
   * tag does not re-ask a question already answered — and so the two searches `atag:dog bolt`
   * and `bolt atag:dog` share one answer.
   */
  const tagResolution = useQuery({
    queryKey: ["tags", "resolve", askKey],
    queryFn: () => ipc.tagResolve(asks),
    enabled: asks.length > 0,
  });

  /**
   * What the reader typed, as chips — and the tokens that could not be resolved.
   *
   * **Deduplicated by `chipKey`, first mode winning.** A chip's identity is the tag, while a
   * token's is where it sits in the string, so `atag:dog atag:dog` is two terms and one chip.
   * That is also what makes the ✕ honest: it removes *every* term that produced the chip,
   * because a chip that vanished and left the wall still narrowed would be worse than no chip
   * at all.
   */
  const typed = useMemo(() => {
    const answers = tagResolution.data;
    const chips: TagChip[] = [];
    const seen = new Set<string>();
    const unknown: TagToken[] = [];
    parsed.tags.forEach((token, i) => {
      // Undefined while the query is in flight, and for good once it has been refused — which
      // is why the search is gated below on both rather than being allowed to run against a
      // half-resolved list.
      const ref = answers?.[i];
      if (ref === undefined) return;
      if (ref === null) {
        unknown.push(token);
        return;
      }
      const key = chipKey(ref.namespace, ref.slug);
      if (seen.has(key)) return;
      seen.add(key);
      chips.push({
        slug: ref.slug,
        label: ref.label,
        namespace: ref.namespace,
        mode: token.negated ? "exclude" : "include",
      });
    });
    return { chips, unknown };
  }, [parsed, tagResolution.data]);

  /**
   * The tag filter the typed syntax adds, in the shape a chip row already produces.
   *
   * Built through `termsFor` rather than by hand, so "a taxonomy nobody picked from is absent,
   * not empty" is stated once for both gestures. The floor is `"any"`: the syntax has no
   * keyword for it, because Scryfall has none to borrow.
   */
  const typedTerms = useMemo(
    () => termsFor({ chips: typed.chips, namespace: "both", floor: "any" } satisfies TagSelection),
    [typed.chips],
  );

  /**
   * The typed predicates, as chips — what the row under the box draws for them.
   *
   * **Built from the box's own text, so a chip says what the reader wrote.** The label is the
   * source slice rather than a reconstruction from `field`/`op`/`value`: a reader who typed
   * `mv>=3` should read `mv>=3` back, not the canonical `cmc>=3`, because the ✕ edits *their*
   * sentence and a chip naming a term they cannot find in the box is a control that lies.
   * `predicateLabel` is that rule, and it is why an `or` gets **one** chip reading
   * `t:goblin or t:elf`: the group is one predicate with one span, so its ✕ takes the whole
   * group out and its press negates the whole group (`-(t:goblin or t:elf)`).
   *
   * **Deduplicated by the filter and not by the spelling**, which is the tag row's rule one
   * field over: `cmc>=3 mv>=3` asks one question twice, so it is one chip — and its ✕ then
   * removes both terms, because a chip that vanished and left the wall still narrowed would be
   * worse than no chip at all.
   *
   * Unlike the tag chips there is nothing to resolve and nothing to wait for, so these are
   * present on the first render after the debounce. See the payload above for why that is the
   * whole difference between a tag and a predicate.
   */
  const predicateChips = useMemo(() => {
    const chips: PredicateChip[] = [];
    const seen = new Set<string>();
    for (const token of parsed.predicates) {
      const key = predicateKey(token);
      if (seen.has(key)) continue;
      seen.add(key);
      chips.push({
        key,
        // The `-` is the chip's `mode` rather than part of its name, exactly as a tag chip
        // draws `not Forest` rather than carrying the dash in its label.
        label: predicateLabel(debouncedText, token),
        mode: token.negated ? "exclude" : "include",
      });
    }
    return chips;
  }, [parsed, debouncedText]);

  /** Every term that produced one predicate chip, latest first — so that rewriting a later term
   *  in place leaves the earlier ones' spans still true: every span is an offset into the string
   *  being edited. A removal does not depend on the order; `removeTokens` takes them all at once. */
  const termsBehind = (key: string): PredicateToken[] =>
    parsed.predicates.filter((p) => predicateKey(p) === key).reverse();

  /**
   * Every tag this search filters by: the caller's chips ANDed with the reader's typed ones.
   *
   * Both are narrowings the reader asked for, so they merge rather than one winning — see
   * `mergeTagTerms`, which also sorts and dedupes each list so that chipping `dog` and typing
   * `atag:dog` is one predicate and, more to the point, one query key.
   */
  const tagTerms = useMemo(
    () => mergeTagTerms(callerTagTerms, typedTerms),
    [callerTagTerms, typedTerms],
  );

  /**
   * The query-key segment for the tags, derived from the payload rather than taken beside it —
   * which is what makes "same payload, same key" hold by construction. Two parameters are two
   * things that can disagree, and a key that missed a tag would answer one search out of
   * another's cached pages with nothing on screen to notice.
   *
   * **`"null"` when nothing at all is picked**, which is what keeps a plain search on any of
   * this hook's three callers keyed exactly as it has always been: a segment that is constant
   * across every reachable state of a view costs that view no second key. `mergeTagTerms`
   * assigns a field only when there is one, so the empty case is an empty object and this is
   * the one place that is spelled `null`.
   */
  const tagKey = JSON.stringify((tagTerms.artTags ?? tagTerms.oracleTags) ? tagTerms : null);

  /**
   * Whether a **tag** was picked — the reader asking something, from either gesture.
   *
   * Read by `unfiltered` below, and it has to be the *slugs* rather than the presence of the
   * object: an empty `artTags` adds no SQL at all (`filters::picked_tags`), so a payload
   * carrying one asked nothing and its empty answer is still a statement about the database.
   * The weight floor is deliberately not counted for the same reason — it narrows nothing
   * without an include, and `termsFor` will not send one on its own.
   */
  const hasTagTerms =
    (tagTerms.artTags?.include?.length ?? 0) > 0 ||
    (tagTerms.artTags?.exclude?.length ?? 0) > 0 ||
    (tagTerms.oracleTags?.include?.length ?? 0) > 0 ||
    (tagTerms.oracleTags?.exclude?.length ?? 0) > 0;

  /**
   * Whether the typed tags are in a state the search may not be run in — and both arms of it
   * **fail closed**, which is the opposite of what this file does everywhere else.
   *
   * *Pending*: the names are still being resolved. A search run now would go out with no tag
   * filter at all and **cache the unfiltered corpus under the key that afterwards means
   * "filtered"** — the whole wall wrong, served instantly, with nothing to notice.
   *
   * *Unknown*: a name that resolved to nothing. Answering it as though the term were not there
   * shows the reader the unfiltered wall in reply to a narrowing they asked for, which is the
   * one direction a search must never fail in. Scryfall 404s here; this draws an empty wall and
   * `tagNotFound` is what the box says about it.
   *
   * *Refused*: the lookup itself failed (a SQL error, a host that would not answer) and its one
   * retry with it (issue #1165). There is no answer to skip a token for, so without this arm
   * every typed tag dropped out of the payload unseen — no chip, no "no such tag" — and the
   * search ran on the free text alone: `otag:ramp bolt` answered with every bolt. **Only while
   * nothing was ever answered**: query-core keeps the last answer through a failed refetch, and
   * an answer in hand is still the right one to filter by.
   */
  const tagsPending = asks.length > 0 && tagResolution.isPending;
  const tagsRefused = asks.length > 0 && tagResolution.isError && tagResolution.data === undefined;
  const tagQueryBlocked = tagsPending || tagsRefused || typed.unknown.length > 0;

  /**
   * Rewrite the box, and let the wall follow immediately.
   *
   * The debounce exists to keep a keystroke from becoming a query; a chip's press is already
   * the reader's final answer, so it flushes. Without this the chip the ✕ removed sits on
   * screen for another 300 ms and the press reads as dropped.
   */
  const rewrite = (next: string) => {
    setText(next);
    setDebouncedText(next);
  };

  const colorsParam = colorParam(colors);
  /**
   * **The flag only rides with the letters**, and this is the half {@link toggleColorFilter}
   * used to do by clearing it.
   *
   * Strict over an empty colour row filters nothing at either end — the backend's arm sits
   * inside its own `nonblank` guard — and since the `Exact` toggle moved into the tray and
   * became permanent, a reader can press it with no colour picked. Without this gate that press
   * would mint a second query key for a wall that cannot differ: a request, a spinner and the
   * same cards back.
   *
   * So the raw flag is what the control reads and this is what the request carries. They differ
   * on exactly one state — on, with nothing picked — which is the state that means nothing.
   */
  const strictParam = colorsStrict && colorsParam !== undefined;
  // Sorted before they reach the key: picking two sets in either order is the same search
  // and must not cost a second round trip.
  const setsParam = sets.length > 0 ? [...sets].sort() : undefined;
  const manaParam = manaValues.length > 0 ? [...manaValues].sort((a, b) => a - b) : undefined;
  // Sorted for `setsParam`'s reason: picking rare then mythic is the same search as mythic then
  // rare, and must not cost a second round trip.
  const raritiesParam = rarities.length > 0 ? [...rarities].sort() : undefined;
  // Sorted by {@link typesParam} for the same reason, and through the shared function rather
  // than inline: the collection, the wishlist and the deck panel all canonicalise this list, and
  // four copies of one sort is four places for the normal form to drift.
  const typesParamValue = typesParam(types);
  const bordersParamValue = bordersParam(borders);
  // In the app's own finish order rather than press order, for the same one-key-per-set reason.
  const printedFinishesParam =
    finishes.length > 0 ? FINISHES.filter((f) => finishes.includes(f)) : undefined;

  // Every input the request is built from, so a changed filter can never be answered by
  // another filter's cached pages.
  const queryKey = [
    "cards",
    "search",
    // **Which deck this search is for, and it is the one key segment that is not a filter.**
    // It changes the `ownedQuantity` on every row and which rows the Owned chip returns, so two
    // decks are two answers to identical filters — and the cheapest bug available here is the
    // second deck opened being served the first one's pages out of cache, with no request, no
    // spinner and nothing on screen to notice. Spelled rather than stringified, like every other
    // optional segment: `String(undefined)` is the truthy `"undefined"`.
    availableForDeck === undefined ? "" : String(availableForDeck),
    debouncedText,
    // **Two request fields in one segment, and it is exact rather than lossy.** The select
    // decides `format` *and* `playableOnly`, and its three values map to three distinct strings
    // — `""`, `"any-card"`, a key — so this segment alone tells every reachable request apart.
    // There used to be a second `unplayable ? "unplayable" : "playable"` segment beside it; it
    // went with the chip, because a key carrying the same fact twice is one that can carry it
    // twice differently.
    format,
    colorsParam ?? "",
    // **A segment of its own beside the letters, and it is the half most easily forgotten.**
    // `WU` loose and `WU` strict are two different sets of cards over the same local SQLite, so
    // a key built from the letters alone would answer the strict press out of the loose search's
    // cached pages — instantly, with no request, no spinner and nothing on screen to notice,
    // which reads to a reader as "the chip does nothing". Spelled rather than stringified, like
    // every other optional segment here — and built from {@link strictParam} rather than the raw
    // flag, so the toggle pressed over an empty colour row does not mint a key for a wall that
    // cannot differ.
    strictParam ? "strict" : "",
    setsParam?.join(",") ?? "",
    typesParamValue?.join(",") ?? "",
    // Two segments that cannot be read as each other: each is a join over its own closed
    // vocabulary, and the two vocabularies share no word.
    bordersParamValue?.join(",") ?? "",
    printedFinishesParam?.join(",") ?? "",
    // One word of a closed vocabulary or nothing, so it cannot be read as either neighbour.
    universe ?? "",
    manaParam?.join(",") ?? "",
    // **A segment of its own, and the whole feature turns on it being here.** X is a second
    // axis over the same chips, so a key that carried only the numerals would answer "3, and
    // also X" out of the cached pages of plain "3" — instantly, from local SQLite, with no
    // spinner and nothing to notice. Spelled rather than stringified, like its neighbours.
    manaX ? "x" : "",
    // Three states in one segment, spelled rather than stringified: `String(undefined)` and
    // `String(false)` are both truthy strings, and a key that cannot tell "off" from "the
    // ones I do not own" answers one with the other's cached pages.
    owned === undefined ? "" : owned ? "owned" : "missing",
    raritiesParam?.join(",") ?? "",
    // Spelled rather than stringified, like every other optional segment here: `String(undefined)`
    // is the truthy `"undefined"`, and a key that cannot tell an open end from a bound one answers
    // a narrowed search out of the unbounded one's cached pages.
    priceMin === undefined ? "" : String(priceMin),
    priceMax === undefined ? "" : String(priceMax),
    // The whole sort in one segment: a differently-ordered page is a different answer, and
    // must not be served from the cached pages of the order before it.
    sort.map((t) => `${t.key}:${t.dir}`).join(","),
    // Spelled rather than stringified, for the reason `owned` is: these are different
    // *rows*, not a different order over the same rows, so the two modes must never answer
    // each other from cache.
    allPrintings ? "all" : "collapsed",
    // **On every search, not only a price-ordered one.** The marketplace decides what the
    // Price column *contains* now, not merely how it is ordered — Card Kingdom's numbers come
    // out of a different table from TCGplayer's — so two marketplaces are two answers to the
    // same filters, and neither may be served from the other's cached pages.
    marketplace.id,
    // The caller's tag chips, as the one string they serialise to. `"null"` on every view but
    // the Tags page, which is what keeps a search made from this hook's other two callers keyed
    // exactly as it has always been — a segment that is constant across every reachable state
    // of a view costs that view no second key.
    tagKey,
  ];

  /**
   * The rows a Ctrl+A walk's {@link fetchMore} said the next page is owed, pinned to that page's
   * offset so a retry or a resumed fetch asks for the same size (`lib/pageLimit.ts`'s
   * `useWantedPage`); every other fetch asks for what `pageLimit` says it always did.
   */
  const { pin: pinWant, at: wantAt } = useWantedPage(queryKey, nextOffset);
  const queryClient = useQueryClient();

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, queryKey: key }) =>
      ipc.searchCards({
        // **The free text, not the box** — the tag terms have been lifted out of it, so
        // `bolt atag:dragon` searches FTS for `bolt` alone. Sending the raw string would have FTS
        // hunting for a card whose text contains `atag:dragon`, which is no card.
        //
        // Blank strings are dropped rather than sent: the backend treats them as unset
        // anyway, and sending them would make the request payload lie about intent.
        text: parsed.text || undefined,
        // **The typed terms, and they are not gated the way the tags above are.** A tag name can
        // be *unknown* — a string that names no row of a taxonomy — which is why an unresolved
        // one holds the whole query closed. A predicate has no such state: `t:goblin` either
        // matches rows or does not, and an empty answer to it is the honest one. Gating on these
        // would blank the wall at every keystroke of `t:goblin` waiting for a resolve that is
        // never asked for.
        predicates,
        // `format` and `playableOnly` together, from the one select that decides both. See
        // {@link formatParams} — including why a named format sends `playableOnly` too.
        ...formatParams(format),
        colors: colorsParam,
        // Absent rather than `false` when the toggle is off, which is the rule every optional
        // filter on this payload follows: `false` on the wire reads as "the reader chose loose"
        // where they chose nothing at all, and it would mint a second React Query hash for the
        // search an untouched row has always had. Absent when it is *on* over an empty colour
        // row too — see {@link strictParam}, which is the half that used to be a clearing rule
        // inside `toggleColorFilter`.
        colorsStrict: strictParam || undefined,
        sets: setsParam,
        types: typesParamValue,
        borders: bordersParamValue,
        // **`printedFinishes`, never `finishes`.** The Finish cell asks "is this printing
        // published in foil" here, and `finishes` is the collection's word for the finish one
        // copy is in — see `SearchRequest.printedFinishes`.
        printedFinishes: printedFinishesParam,
        universe,
        manaValues: manaParam,
        rarities: raritiesParam,
        // The band, at the marketplace this page is quoting. Absent ends are absent fields, so
        // an untouched control produces exactly the payload it always did — and note that a
        // *bound* one narrows away every printing the marketplace does not price, which is the
        // filter meaning what it says rather than a gap (`SearchRequest.priceMin`).
        priceMin,
        priceMax,
        // Absent rather than `false`, which is the backend's own default: an off chip is not
        // a filter, and sending one would make the payload lie about intent the way an empty
        // `text` would. `true` *widens* — it adds the `{X}` cards to whatever the numerals
        // matched — so it is only ever a statement, never a narrowing nobody asked for.
        manaX: manaX || undefined,
        // Sent only when it is set, so an untouched filter row produces exactly the payload
        // it always did. `false` is meaningful here and `undefined` is not sent at all.
        owned,
        // Not a filter: it decides what `owned` above and every row's `ownedQuantity` are
        // counted over. Absent on every caller but the deck builder's panel, which is the
        // backend's own default — see {@link CardSearchOptions.availableForDeck}. Deliberately
        // **not** on `facetReq` below; `useCardFacets` says why.
        availableForDeck,
        // Absent rather than `[]` when nothing is sorted, so an untouched table produces
        // exactly the payload it always did.
        sort: sort.length > 0 ? sort : undefined,
        // Always sent, unlike the filters above: it is not a refinement that can be left off,
        // it is which prices the page is quoting. The backend's default is `tcgplayer` and
        // this is often exactly that — sending it anyway keeps the payload and the query key
        // saying the same thing.
        marketplace: marketplace.id,
        // Absent rather than `false` when all printings are asked for: uncollapsed is the
        // backend's own default, and sending it would make the payload lie about intent —
        // the same rule `paperOnly` follows below.
        collapse: allPrintings ? undefined : true,
        // The caller's tag chips, spread rather than named field by field: `termsFor` already
        // leaves out a taxonomy nobody picked from and a floor with nothing to narrow, so what
        // arrives here is exactly what should ride, and restating the three names would be a
        // second place for one of them to be forgotten.
        ...tagTerms,
        // `paperOnly` is deliberately absent — omitted means true, which is the default
        // this view wants. Sending `true` explicitly would be the same request with more
        // ways to get it wrong. `playableOnly` is the neighbour with the opposite default and
        // rides up with `format` above, for the reason written at {@link formatParams}.
        //
        // **`PAGE_SIZE`, unless a wall said it is owed more** — `lib/pageLimit.ts`, which also
        // keeps a refetch to the page sizes the cache already holds, so a list fetched in big pages
        // for a Ctrl+A is refetched as the same rows rather than a quarter of them.
        limit: pageLimit(
          pageParam,
          queryClient.getQueryData<InfiniteData<SearchResponse>>(queryKey)?.pages,
          PAGE_SIZE,
          MAX_PAGE_SIZE,
          wantAt(key, pageParam),
        ),
        offset: pageParam,
      }),
    initialPageParam: 0,
    getNextPageParam: (_last, pages) => nextOffset(pages),
    // See `tagQueryBlocked`: a search that runs before its tag names have resolved caches the
    // unfiltered corpus under the key that afterwards means "filtered", and one that runs with
    // an unknown name answers a narrowing with the whole wall.
    enabled: !tagQueryBlocked,
    // Filter changes keep the old rows on screen until the new ones land, so a search
    // that has to wait out an ingest's database lock does not blank the list first.
    placeholderData: keepPreviousData,
    // What a collection or wishlist write needs to patch this search's badges in place rather
    // than refetch every page it holds — `@/lib/searchMarks` (issue #552). The two request
    // fields a badge is counted at, and whether an `owned` filter makes the rows themselves
    // depend on the write, in which case it is refetched as before.
    meta: searchMarksMeta({
      collapse: !allPrintings,
      availableForDeck,
      ownedFilter: owned !== undefined,
    }),
  });

  /**
   * The page, or **nothing at all while the tag terms are not answerable**.
   *
   * The emptying is here rather than at each consumer for two reasons. `placeholderData:
   * keepPreviousData` is doing its job — it hands back the *previous* search's rows while the
   * query is disabled — so a wall left to itself would go on showing the cards from before the
   * unknown tag was typed, which reads as "these are your results" and is the one lie this
   * feature could tell. And it is one rule for three callers: a consumer that forgot it would
   * fail exactly the same silent way.
   */
  const rows = useMemo(
    () => (tagQueryBlocked ? [] : (query.data?.pages.flatMap((p) => p.items) ?? [])),
    [query.data, tagQueryBlocked],
  );

  /**
   * The next page, **as many rows as `want` says the wall is owed** (up to {@link MAX_PAGE_SIZE}) —
   * what `CardGrid`'s `onNeedNextPage` hands over during a Ctrl+A walk. No `want` is the ordinary
   * page. The caller keeps its own guard (a next page exists, none is in flight), as it does
   * around `query.fetchNextPage`, which this calls.
   */
  const { fetchNextPage } = query;
  const fetchMore = useCallback(
    (want?: number) => {
      pinWant(want);
      void fetchNextPage();
    },
    [fetchNextPage, pinWant],
  );

  /**
   * The same filters the page above is built from, and nothing else.
   *
   * Written out rather than derived from the query's own payload, because the two differ in
   * exactly the way that matters: the page carries a sort, an offset and a collapse, and a
   * facet answer depends on none of the three. {@link FacetRequest} is the fence around those
   * three — it cannot hold them — and this object is what has to stay in step with the payload
   * above it.
   */
  const facetReq: FacetRequest = {
    // The free text, exactly as the page's payload spells it — the counts greying a chip and the
    // wall that chip filters have to describe one corpus, and a facet request carrying the whole
    // box would be counting over an FTS query the search never ran.
    text: parsed.text || undefined,
    // **The typed terms, and only two of the thirteen fields actually narrow a count.**
    // `typeLine` and `oracleText` ride the FTS bitset `run_facets` already folds, so they narrow
    // the counts for free — when positive: `run_facets` discards every negated text term, and a
    // `name` term is never anything else, so `-bolt` leaves the counts where they were. The
    // index carries no power, toughness, artist or card-colour
    // dimension, so the other ten leave the counts **wider than the wall**. That is spec §7's
    // fail-open decision rather than a gap to close here: `facets.ts` greys only what would
    // change nothing, so a count that is too high offers an option that turns out empty, where
    // one that was too low would hide cards nobody would think to report missing. They ride
    // anyway, because the two that do narrow are in the same list.
    predicates,
    // Spelled through the same {@link formatParams} the page's payload is, so the counts
    // greying this row's chips and the wall those chips filter can never describe different
    // corpora. `playableOnly` is a filter the facets must carry (unlike `collapse`): it decides
    // which printings exist for this search, so a count taken without it would offer a set or a
    // mana value that only art cards satisfy.
    ...formatParams(format),
    colors: colorsParam,
    // Rides for the reason every other filter here does: the counts that grey a chip and the
    // wall that chip filters have to describe one corpus, and a colour count taken loosely over
    // a wall matched strictly would offer options the strict search has none of. Spelled
    // `|| undefined` exactly as the page's payload spells it, because React Query hashes this
    // object with its `undefined` values dropped — a bare `false` would mint a second facet key
    // for the search an untouched row has always had.
    colorsStrict: strictParam || undefined,
    sets: setsParam,
    types: typesParamValue,
    // Both ride for every other filter's reason — the counts greying a chip and the wall that chip
    // filters describe one corpus — and both are dimensions `FacetResponse` now counts.
    borders: bordersParamValue,
    printedFinishes: printedFinishesParam,
    manaValues: manaParam,
    // Spelled exactly as the page's payload spells it — `|| undefined` and not `manaX` —
    // because React Query hashes this object with its `undefined` values dropped: a bare
    // `false` would mint a second key for the search an untouched row has always had.
    manaX: manaX || undefined,
    // **Missing does not ride in the deck builder** (#1129). The index's one `owned` bitset means
    // "a copy anywhere", while this search's Missing means "no copy *this deck* can use" — so it
    // also returns cards whose only copies sit in another deck's group or a locked folder, and a
    // facet base that dropped every owned card would count those chips 0 and grey them. Left off,
    // the other dimensions count over a superset of the wall and read high, the direction this
    // row fails in. Owned (`true`) still rides: its base is a superset already. The Owned/Missing
    // counts themselves skip their own dimension, so they are the same either way.
    owned: owned === false && availableForDeck !== undefined ? undefined : owned,
    rarities: raritiesParam,
    // **The price band deliberately does not ride.** `CardIndex` has no price dimension — two of
    // the four marketplaces price out of `marketplace_prices`, a table the corpus scan does not
    // read and that refreshes on its own — so sending the bounds would mint a second facet key
    // per handle move for an answer that cannot differ. The counts are therefore taken over the
    // *unbounded* corpus and read high, which is the direction this row is built to fail in:
    // `facets.ts` greys only what would change nothing, so an over-read count offers an option
    // that turns out empty, where an under-read one would hide cards nobody would report missing.
    // `index/facets.rs`'s `base` carries the same note from the other side.
    // **Nor does the universe**, for the same reason: no dimension reads it, so it would mint a
    // second facet key for counts that cannot differ, and they read high in the same direction.
    // The tag chips travel with the facets for the reason every other filter here does: the
    // counts that grey a chip and the wall that chip filters have to describe one corpus, or a
    // colour the picked motif has none of is still offered. Spread from the same object the
    // page's payload is built from, so the two cannot disagree about which tags are picked.
    //
    // **The index narrows by them** since 2026-08-20 — `index/facets.rs`'s `run_facets` resolves
    // each picked slug through its closure into a bitset, intersects those with the FTS one and
    // hands `compute` the single narrowing set it takes, so these counts describe the tag-filtered
    // wall rather than the corpus above it. Until then they rode, keyed the answer and were
    // ignored, which left the counts **wider** than the wall — the direction this row is built to
    // fail in, and still the direction any future gap here must fail in: `facets.ts` greys only
    // what would change nothing, so a count that is too high offers an option that turns out
    // empty, where one that was too low would hide cards nobody would think to report missing.
    ...tagTerms,
  };
  const facets = useCardFacets(facetReq);

  const defaultFormatLabel = options.defaultFormat?.label;
  /**
   * The rows the format picker offers — see {@link formatsWithDefault}, which is the rule.
   *
   * **Depends on the two string fields and never on the object.** Every caller builds
   * `defaultFormat` inline, so the object is a fresh identity each render and a dependency on
   * it would rebuild this array — and therefore the picker's own memo below it — on every
   * keystroke in the search box. The option is rebuilt from the two strings for the same
   * reason, rather than closed over.
   */
  const formats = useMemo<readonly FormatFilterOption[]>(
    () => formatsWithDefault(defaultFormatValue, defaultFormatLabel),
    [defaultFormatValue, defaultFormatLabel],
  );

  // **"Not the default", which is very nearly but not quite "the reader set it".** The name
  // says the intent and the comparison is what the state can answer: a format equal to the
  // default reads as unset however it got there. So a reader who presses Reset all on a
  // Commander deck's panel and then picks Commander back off the select counts as having asked
  // nothing, and an empty answer would be captioned "waiting for the sync" rather than "your
  // search missed". Telling those two apart would take remembering the press, which buys a
  // caption in a case that also needs the database to be empty.
  //
  // **`Tokens & extras` is not reader-set either, and that arm is about arithmetic rather than about
  // intent.** It is the one row of this select that *widens*: its result set is a superset of
  // `Any format`'s, so an empty answer to it with nothing else on still proves the database is
  // empty rather than that the search missed — which is exactly the distinction this flag is
  // read for. Counting it would caption a cold database's empty wall "try another word", and
  // there is no other word.
  const formatIsReaderSet = format !== "" && format !== ANY_CARD && format !== defaultFormatValue;
  // The colour row's half of the same question (issue #1725): a commander's identity the caller
  // seeded is not the reader asking, so an unsynced database under a Commander deck's panel is
  // still captioned as empty rather than as a search that missed.
  const colorsIsReaderSet = colorsParam !== undefined && colorsParam !== defaultColorsValue;

  return {
    text,
    setText,
    /**
     * The box's plain words — the debounced text with its keyword terms and tag names lifted out,
     * which is the free text the request's `text` carries. `""` when the box holds syntax alone.
     */
    plainWords: parsed.text,
    fetchMore,
    /**
     * The tags the reader typed into the box, resolved — what the chip row under it draws.
     *
     * Empty on a box with no tag syntax in it, and empty *while a name is resolving*, which
     * is the state the row must not draw a half-answer in. Deduplicated by tag, so `atag:dog
     * atag:dog` is one chip; see the note on `typed` for why the ✕ then removes both terms.
     */
    tagChips: typed.chips,
    /**
     * The typed names that name no tag — Scryfall's 404, as something the box can say.
     *
     * Non-empty means the wall is deliberately empty: see `tagQueryBlocked`. The tokens are
     * carried whole rather than as strings, so the note can offer the near misses for one and
     * the chip row can go on identifying the rest by position.
     */
    tagNotFound: typed.unknown,
    /** Whether the typed names are still being looked up. The wall is empty and *not* a result
     *  while this is true, which is what tells a spinner from an answer. */
    tagsResolving: tagsPending,
    /**
     * Why the typed names could not be looked up — the refusal's sentence, or `null` when there
     * is none to tell. Non-null means the wall is deliberately empty (see `tagQueryBlocked`): a
     * search that cannot read its tags is held, never run without them.
     */
    tagLookupFailure: tagsRefused ? ipcError(tagResolution.error) : null,
    /** Ask the tag lookup again — the "Try again" under {@link tagLookupFailure}. */
    retryTagLookup: () => void tagResolution.refetch(),
    /**
     * Take one typed tag out of the query — a chip's ✕.
     *
     * Removes **every** term that produced the chip, because a chip that vanished and left the
     * wall still narrowed would be worse than no chip at all. Spliced out of the box's own text
     * rather than tracked beside it, so the string the reader can see stays the one source of
     * truth for the query.
     */
    removeTagChip: (slug: string, namespace: TagNamespace) => {
      const key = chipKey(namespace, slug);
      // All at once: every span is an offset into the box as typed, and `removeTokens` splices
      // them all before it collapses a single space (issue #1565).
      const doomed = parsed.tags
        .map((token, i) => ({ token, ref: tagResolution.data?.[i] }))
        .filter(({ ref }) => ref && chipKey(ref.namespace, ref.slug) === key)
        .map(({ token }) => token);
      rewrite(removeTokens(debouncedText, doomed));
    },
    /**
     * Put a real tag in place of one the box could not find — pressing a suggestion under the
     * "no such tag" note.
     *
     * Named by **token** rather than by tag, unlike the two above: an unresolved term has no
     * tag to be identified by, and its position in the string is the only thing it has.
     */
    replaceTagToken: (token: TagToken, value: string) =>
      rewrite(setTokenValue(debouncedText, token, value)),
    /**
     * The typed predicates, as chips — `cmc>=3`, `t:goblin`, `not a:rebecca`.
     *
     * Drawn beside the tag chips and **not as tag chips**: see {@link PredicateChip}. Always
     * present once the debounce has settled, because a predicate has nothing to resolve.
     */
    predicateChips,
    /** Take one typed predicate out of the query — a chip's ✕. Removes every term that produced
     *  the chip, for {@link removeTagChip}'s reason. */
    removePredicateChip: (key: string) => rewrite(removeTokens(debouncedText, termsBehind(key))),
    /** Flip one typed predicate between include and exclude — a chip's press. Rewrites each term
     *  where it stands rather than re-appending it, so the reader's own sentence keeps its
     *  order. A `-bolt` chip does not survive its own include press: `bolt` is free text, which
     *  draws no chip — `queryLanguage.ts`' `excludedName` says why. */
    togglePredicateChipMode: (key: string) => {
      const picked = predicateChips.find((c) => c.key === key);
      if (!picked) return;
      const negated = picked.mode === "include";
      rewrite(
        termsBehind(key).reduce(
          (query, token) => setTokenNegated(query, token, negated),
          debouncedText,
        ),
      );
    },
    /** Flip one typed tag between include and exclude — a chip's press. Rewrites every term
     *  that produced the chip, for {@link removeTagChip}'s reason. */
    toggleTagChipMode: (slug: string, namespace: TagNamespace) => {
      const key = chipKey(namespace, slug);
      const picked = typed.chips.find((c) => chipKey(c.namespace, c.slug) === key);
      if (!picked) return;
      const negated = picked.mode === "include";
      const doomed = parsed.tags
        .map((token, i) => ({ token, ref: tagResolution.data?.[i] }))
        .filter(({ ref }) => ref && chipKey(ref.namespace, ref.slug) === key)
        .map(({ token }) => token)
        .reverse();
      rewrite(
        doomed.reduce((query, token) => setTokenNegated(query, token, negated), debouncedText),
      );
    },
    /**
     * The format select's whole value — `""` (`Any format`, the default), {@link ANY_CARD}
     * (`Tokens & extras`), or a `legalities` key.
     *
     * One string for what used to be a select and a chip: it decides both `format` and
     * `playableOnly`, through {@link formatParams}. The two rows that are not formats are the
     * two pinned above the sorted list in `FilterBar`, and the widest of them is first.
     */
    format,
    setFormat,
    /**
     * The rows the format picker draws, in the order the *keys* rank — which is a fact about
     * the formats and not the order anybody sees. Every picker sorts this through `sortOptions`
     * exactly as it sorted {@link FORMATS}, which is what it is when no default was passed.
     */
    formats,
    /**
     * **This is the surface `Tokens & extras` exists for**, and one of the two of the four hooks that
     * offer it — the other is the deck search's Collection tab (`useCollectionSearch`), which
     * since token stacks (2026-09-26) spells its format through this file's {@link formatParams}
     * and so narrows its corpus the same way.
     *
     * Every other row of this picker rides `playableOnly` ({@link formatParams}), so the corpus
     * this search draws from *is* narrowed by default and `Tokens & extras` is the way back to the
     * printings no format allows. The collection page and the wishlist filter by nothing of the
     * kind — see `FilterSurface.anyCard`, where the empty wall it caused is written down.
     */
    anyCard: true,
    colors,
    // A functional updater, so a batch of presses composes: three chips pressed before a
    // re-render each see the row the one before them left. It leaves `Exact` alone — see
    // {@link toggleColorFilter}, one rule in one place for all four hooks, and the clearing rule
    // it used to carry.
    toggleColor: (key: ColorKey) => setColorFilter((s) => toggleColorFilter(s, key)),
    /**
     * Read the colour row as "exactly these colours" rather than "at least these" — the tray's
     * `Exact` toggle.
     *
     * A modifier on the row rather than a filter beside it, which is the whole of why it is
     * absent from {@link activeFilterCount} and from `unfiltered`: it narrows nothing on its own,
     * so a Reset all badge that counted it would move for a press that filtered nothing new. That
     * is truer since the toggle became permanent, not less — on with no colour picked is exactly
     * a press that changed nothing.
     */
    colorsStrict,
    toggleColorsStrict: () => setColorFilter((s) => ({ ...s, strict: !s.strict })),
    sets,
    toggleSet: (code: string) => setSets((picked) => toggleIn(picked, code)),
    /**
     * The card-type chips — {@link CARD_TYPES}, ORed with each other and ANDed with everything
     * else, which is the rarity chips' shape exactly.
     *
     * A card matches a chip if that type word is on its type line as a **whole word**, so an
     * artifact land answers `Land` and `Artifact` both. Deliberately not the one-bucket rule
     * `deckBuckets.ts` and `autoCategory.ts` file a card by — see {@link CARD_TYPES}.
     */
    types,
    toggleType: (type: string) => setTypes((picked) => toggleIn(picked, type)),
    /**
     * The border chips — `regular`, `borderless`, `fullart` — ORed with each other and ANDed with
     * everything else, the type chips' shape. **Not a partition**: a borderless full-art printing
     * answers both of the last two, and `regular` is the printing that is neither.
     */
    borders,
    toggleBorder: (border: Border) => setBorders((picked) => toggleIn(picked, border)),
    /**
     * The Finish cell over **the printing's published finishes** — "comes in foil", not "a foil
     * copy". A printing published in nonfoil and foil answers both chips. Sent as
     * `printedFinishes`; the collection's surfaces fill the same cell with the copy's finish.
     */
    finishes,
    toggleFinish: (finish: Finish) => setFinishes((picked) => toggleIn(picked, finish)),
    /**
     * Universes Beyond or Within. Passing the value already set clears it — {@link setOwned}'s
     * rule, so a second press on `Beyond` is the way back out.
     */
    universe,
    setUniverse: (next: Universe | undefined) =>
      setUniverse((current) => (current === next ? undefined : next)),
    manaValues,
    toggleManaValue: (value: number) => setManaValues((picked) => toggleIn(picked, value)),
    /**
     * Also match the cards whose printed cost contains `{X}`.
     *
     * **Additive, never exclusive.** It is OR'd with the numeral chips exactly as they are
     * OR'd with each other, so pressing `3` and `X` asks for "costs 3, or has an X" and finds
     * `{X}{B}{B}{B}` once rather than twice. A filter for the purposes of `activeFilterCount`
     * and `resetAll`, and counted with `manaValues` as the one question the group asks.
     */
    manaX,
    toggleManaX: () => setManaX((on) => !on),
    /**
     * `true` narrows to printings the collection has an entry for, `false` to those it does
     * not, `undefined` asks nothing. **An entry, not a copy**: a row emptied to zero passes
     * `true` while its badge reads `×0` (see `SearchRequest.owned`).
     */
    owned,
    /** Off → owned → missing → off. The search asks "what have I already got" first. */
    toggleOwned: () => setOwned((current) => cycleTriState(current, true)),
    /**
     * The same state, set outright rather than cycled — what the tray's **two** buttons press.
     *
     * Both shapes are exported and both are real. A single chip in a filter *row* has no room
     * for two words, so it cycles and the word on it says which question is being asked; the
     * tray has room for both, and two buttons show the state the reader is not in as well as
     * the one they are. The deck editor's docked panel draws the tray too, so the cycle has no
     * caller left today — it stays because it is the honest control for a one-line row and
     * losing it would cost that argument as well as the code.
     *
     * Passing the value that is already set clears the filter, so a second press on `Owned` is
     * the way back out — the cycle's third step, reachable without walking through `Missing`.
     */
    setOwned: (next: boolean | undefined) =>
      setOwned((current) => (current === next ? undefined : next)),
    /**
     * The rarity chips — `common`, `uncommon`, `rare`, `mythic`, ORed with each other.
     *
     * Scryfall's own lower-case words, because that is what `cards.rarity` stores and what the
     * backend's `IN` compares against — SQLite's `=` on text is case-sensitive, so a capitalised
     * value would match nothing and read as an empty corpus rather than as a bug.
     */
    rarities,
    toggleRarity: (rarity: string) => setRarities((picked) => toggleIn(picked, rarity)),
    /**
     * The price band's ends, at the marketplace this view quotes from. `undefined` is open.
     *
     * **A bound end drops every printing the marketplace does not price**, which is the filter
     * meaning what it says: a shop silent about a card has not offered it at zero. On Card
     * Kingdom and Mana Pool that is most of the corpus until the feed has been fetched, which is
     * why the control captions itself with the marketplace's own currency rather than with a
     * bare `$`.
     */
    priceMin,
    priceMax,
    setPriceRange: (min: number | undefined, max: number | undefined) => {
      setPriceMin(min);
      setPriceMax(max);
    },
    /**
     * Show every printing rather than one row per card.
     *
     * `false` — one row per card — is the default. A view mode and not a filter, so it is
     * absent from {@link activeFilterCount} and survives `resetAll`.
     */
    allPrintings,
    toggleAllPrintings: () => setAllPrintings((on) => !on),
    /**
     * How many kinds of filter are on — the number on the Reset all badge.
     *
     * **Counts a default format, and the asymmetry with `unfiltered` below is deliberate.**
     * The two answer different questions about the same state. `unfiltered` asks *did the
     * reader ask anything of the database*, and a default nobody chose is not the reader
     * asking. This number captions **Reset all** and asks *how much would pressing this
     * change* — and a format filter that is on really is one thing it would clear. So a
     * Commander deck's panel opens reading `Reset all 1`, and pressing it goes to `Any
     * format`, which is the honest escape hatch rather than a badge lying about what the
     * button does.
     */
    // `colorsStrict` is deliberately not passed: it is not a field of {@link FilterState}, for
    // the reason written there.
    activeCount: activeFilterCount({
      text,
      format,
      colors,
      sets,
      manaValues,
      manaX,
      owned,
      rarities,
      types,
      borders,
      finishes,
      universe,
      priceMin,
      priceMax,
    }),
    /**
     * The keys this list is ordered by, first one deciding. Keys rather than columns since
     * the picker landed: two of the seven have no header. Empty is the view's own default —
     * relevance when there is a query, name order when there is not.
     */
    sort,
    /** One press on a column header. `additive` is Shift being held. */
    toggleSort: (key: string, additive: boolean) =>
      setSort((spec) =>
        applySort(spec, key as SearchSortKey, {
          additive,
          firstDir: SEARCH_FIRST_DIR[key as SearchSortKey] ?? "asc",
        }),
      ),
    /**
     * The filter bar's select: one term, replacing whatever was there.
     *
     * `""` is a row of that select rather than an absence — the empty spec, which is this
     * view's own order and the only way back to relevance once a key has been picked. The
     * collection's twin takes a key and nothing else, because its list is never empty.
     */
    setSortKey: (key: SearchSortKey | "") =>
      setSort(key === "" ? [] : [{ key, dir: SEARCH_FIRST_DIR[key] }]),
    /**
     * What the select shows: the sort's first term, or `""` — the `Best match` row — for the
     * view's own order.
     *
     * The *first* term rather than a requirement that there be only one, because "sorted
     * primarily by Name" is true of a Shift-built two-key sort and is what a reader glancing
     * at the control wants to know.
     *
     * **It falls back to `""` where the collection's falls back to `"name"`, and that is the
     * one place the two views differ.** An empty spec here is relevance when there is a query
     * and name when there is not, so pinning `name` would have the control state a name order
     * over a ranked search — a lie the collection cannot tell, because name order is exactly
     * what its empty spec means.
     *
     * It cannot come back `""` from a *non-empty* spec, which is why there is no `Custom…`
     * row to draw: see {@link SEARCH_SORT_OPTIONS}.
     */
    // Annotated rather than inferred: in a mutable object literal a bare `""` widens to `string`,
    // which is wide enough to stop satisfying `FilterSurface<SearchSortKey | "">` — and the
    // symptom is an error on the *call site*, three files away, about a select this file owns.
    sortSelection: (sort.length === 0 ? "" : sort[0].key) as SearchSortKey | "",
    /**
     * Which way the list runs, or `undefined` at `Best match` — which is a ranking rather than a
     * direction, and is where the bar's arrow greys.
     *
     * The **first** term's direction, because the first term is the one the select owns:
     * {@link flipSortDir} rewrites it in place and leaves a Shift-built secondary key exactly
     * where the table's headers put it. Read through the same `sort.length === 0` test
     * `sortSelection` above uses, so the select and the arrow can never disagree about whether
     * there is a sort at all.
     *
     * **Answered here rather than derived in `FilterBar`** (2026-08-25). It was `sortSelection
     * === "" ? undefined : …` up there, which is a rule about *this* view's empty spec written
     * into a component two views now draw: the collection's empty spec is name order, which has
     * a direction, so the shared derivation would have greyed an arrow that works.
     */
    sortDir: sort.length === 0 ? undefined : (sort[0].dir ?? "asc"),
    /**
     * The direction button beside the select: rewrites the first term's direction in place,
     * leaving any Shift-built secondary keys where they are.
     *
     * In place for `applySort`'s reason — a first key that jumped to the end of the sort when
     * its direction changed would silently hand the order to whatever was second.
     *
     * **A no-op on an empty spec**, rather than seeding a term to flip: the view's own order
     * is relevance under a query, which has no other direction to offer, and a button that
     * invented a name sort would be answering a question nobody asked.
     */
    flipSortDir: () =>
      setSort((spec) =>
        spec.length === 0
          ? spec
          : spec.map((term, at) =>
              at === 0 ? { key: term.key, dir: term.dir === "asc" ? "desc" : "asc" } : term,
            ),
      ),
    /**
     * Clear every filter at once, including the search box.
     *
     * `format` goes to `""` and **not back to the deck's**: Reset all means "no filters", and a
     * button that put a filter back would be the one control on this row that cannot clear what
     * it captions. The clear also sticks — the re-seed guard above compares against
     * `appliedDefaultFormat`, which this does not touch, so the default returns when the deck's
     * format changes and never a render later on its own.
     *
     * **That one line now also puts `Tokens & extras` back to `Any format`**, which the old `Unplayable`
     * chip deliberately survived. The chip was outside this because it was a statement about the
     * corpus rather than a filter; as a row of the format select it is neither outside nor
     * special, and a reset that left the select where it was would be the one control this
     * button cannot clear.
     */
    resetAll: () => {
      // Flushed past the debounce, as a chip's press is: a `setText` alone left the old word
      // driving the wall for 300 ms after the box had emptied (issue #1562).
      rewrite("");
      setFormat("");
      setColorFilter(NO_COLORS);
      // Cleared although it is not counted above, and the asymmetry is the point: Reset all
      // means "no filters", and a strict flag left standing over an empty colour row is exactly
      // the leftover that would turn the reader's next colour press into an exact match they
      // never asked for. `NO_COLORS` clears the row and the flag together.
      setSets([]);
      setTypes([]);
      setBorders([]);
      setFinishes([]);
      setUniverse(undefined);
      setManaValues([]);
      setManaX(false);
      setOwned(undefined);
      setRarities([]);
      setPriceMin(undefined);
      setPriceMax(undefined);
    },
    /**
     * Show every card in one set and nothing else — the card modal's set name (issue #503),
     * arriving through `store.ts`'s `pendingSearchSet`.
     *
     * Every filter {@link resetAll} clears is cleared here too, because "the cards in this set" is
     * the whole question: a colour row or a typed word left standing from the reader's last search
     * would answer a narrower one while the Set chip claimed the set.
     *
     * **`Tokens & extras` rather than `resetAll`'s `Any format`**, and that is the one place the two
     * differ. The reader asked for a *set*, which is a fact about the cardboard rather than about
     * any format: every other row of the select narrows to printings some format allows
     * ({@link formatParams}), which would drop an Un-set's acorn cards or a set's art cards from a
     * wall that is supposed to be that set. The select says so, and one press puts it back.
     *
     * The layout, the sort and `allPrintings` are views rather than filters and stay where the
     * reader left them — `resetAll`'s own rule — **unless the press names an `order`**, which is
     * the Coming soon widget's `imageUpdated` (issue #1214): that press asked for the order too.
     */
    /**
     * Show what one box of text finds and nothing else — the header's quick search (issue #1098),
     * arriving through `store.ts`'s `pendingSearchText`. {@link showOnlySet}'s clean slate with
     * the box holding `next` in place of the Set chip, flushed past the debounce like a chip's
     * press: the reader picked this search already, so it is the final answer.
     */
    showOnlyText: (next: string) => {
      rewrite(next);
      setFormat(ANY_CARD);
      setColorFilter(NO_COLORS);
      setSets([]);
      setTypes([]);
      setBorders([]);
      setFinishes([]);
      setUniverse(undefined);
      setManaValues([]);
      setManaX(false);
      setOwned(undefined);
      setRarities([]);
      setPriceMin(undefined);
      setPriceMax(undefined);
    },
    showOnlySet: (code: string, order?: SortSpec<SearchSortKey> | null) => {
      // The one view this touches, and only when the press named an order — the Coming soon
      // widget's `imageUpdated` (issue #1214). Every other caller keeps the reader's sort.
      if (order) setSort(order);
      // Flushed, `resetAll`'s reason: the typed word must not ask for itself within this set
      // before the debounce catches up (issue #1562).
      rewrite("");
      setFormat(ANY_CARD);
      setColorFilter(NO_COLORS);
      setSets([code]);
      setTypes([]);
      setBorders([]);
      setFinishes([]);
      setUniverse(undefined);
      setManaValues([]);
      setManaX(false);
      setOwned(undefined);
      setRarities([]);
      setPriceMin(undefined);
      setPriceMax(undefined);
    },
    /**
     * Show an agent's search and nothing else — the MCP tool `show_search`, arriving through
     * `store.ts`'s `pendingSearchHandoff` on a page already mounted ({@link
     * CardSearchOptions.initialHandoff} is the mount's seed). {@link showOnlyText}'s clean slate
     * with the agent's answers on it: the box flushed past the debounce, then every filter set
     * from {@link handoffFilters} — one the hand-off leaves empty is cleared, not left standing.
     * The sort and the printings mode change only where the hand-off names them, `showOnlySet`'s
     * `order` rule.
     */
    showHandoff: (h: SearchHandoff) => {
      const next = handoffFilters(h);
      rewrite(next.text);
      setFormat(next.format);
      setColorFilter(next.colorFilter);
      setSets(next.sets);
      setTypes(next.types);
      setBorders(next.borders);
      setFinishes(next.finishes);
      setUniverse(next.universe);
      setManaValues(next.manaValues);
      setManaX(next.manaX);
      setOwned(next.owned);
      setRarities(next.rarities);
      setPriceMin(next.priceMin);
      setPriceMax(next.priceMax);
      if (h.sort) setSort([h.sort]);
      if (h.allPrintings !== null) setAllPrintings(h.allPrintings);
    },
    /**
     * The marketplace every price on this view is quoted from — its label for the as-of
     * sentence and its currency for the formatter. The *numbers* were decided by the query
     * this is part of the key of.
     *
     * Handed on rather than read again in the view: one source means a header that names
     * TCGplayer over cells the backend priced at Card Kingdom cannot happen.
     */
    marketplace,
    query,
    rows,
    /**
     * How many printings each filter option would leave, for the row that draws them —
     * `undefined` whenever that is not known, which is what every control reads as "leave
     * this live". See `useCardFacets`, which owns that collapse, and `facets.ts`, which owns
     * the rule the controls apply to it.
     *
     * **`facets.total` is not {@link total}.** This one counts printings and is exact; that
     * one counts the rows the list will draw (collapsed to one per card) and stops at 5 000.
     * Only the former is what a colour count is read against.
     */
    facets,
    /**
     * Identity of the current search, for anything that has to react to "this is a
     * different search now" — resetting the scroll position, above all. Derived from the
     * query key itself rather than rebuilt from the same fields, so the two cannot drift.
     * Serialised rather than joined: the text half is whatever the user typed, and a
     * separator a user can type is a separator that can collide.
     */
    searchKey: JSON.stringify(queryKey),
    /** Size of the whole match set, not of `rows`. `0` until the first page answers. */
    // Zero rather than the previous search's figure while the tag terms are unanswerable —
    // `rows` is empty for the reason written at its definition, and a caption reading `5,000+`
    // over an empty wall would be the same lie in one line.
    total: tagQueryBlocked ? 0 : (query.data?.pages[0]?.total ?? 0),
    /** `total` is a floor, not a figure: render it as `5,000+`. */
    totalIsCapped: !tagQueryBlocked && (query.data?.pages[0]?.totalIsCapped ?? false),
    /**
     * Nothing was asked of the database at all. An empty answer to *this* is an empty
     * database, not a search that missed — the difference between "wait for the sync"
     * and "try another word".
     *
     * A format the *caller* defaulted is not the reader asking, which is why this reads
     * `formatIsReaderSet` rather than `format`: a deck editor's panel over a database that has
     * not synced yet would otherwise caption its empty wall "try another word", and there is no
     * other word — there are no cards. That test is "the format differs from the default", with
     * the one consequence written at its definition above. With no default the two expressions
     * are identical, which is why `SearchPage` cannot notice the difference.
     */
    // `colorsStrict` is absent from this list for {@link activeFilterCount}'s reason: a search
    // narrowed by nothing but a modifier is not a search at all. It *used* to be absent for a
    // second reason as well — the flag could not be on without `colorsParam` being set — and that
    // premise died with the disappearing chip on 2026-09-23. The first reason is the load-bearing
    // one and it is unchanged: strict over an empty colour row filters nothing, so a wall it was
    // the only term for would be captioned "try another word" over every card there is.
    unfiltered:
      !debouncedText &&
      !formatIsReaderSet &&
      !colorsIsReaderSet &&
      !setsParam &&
      !typesParamValue &&
      !bordersParamValue &&
      !printedFinishesParam &&
      universe === undefined &&
      !manaParam &&
      !manaX &&
      owned === undefined &&
      !raritiesParam &&
      priceMin === undefined &&
      priceMax === undefined &&
      !hasTagTerms,
  };
}

/** The whole of what `FilterBar` consumes — named so the component and its test agree. */
export type CardSearch = ReturnType<typeof useCardSearch>;
