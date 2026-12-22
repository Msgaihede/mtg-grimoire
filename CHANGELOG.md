# Changelog

<!-- Hand-written, because release-please builds its sections from commit subjects and this one
     needs the paragraph rather than the subject line. release-please inserts a new release
     section beneath this block (its splitter looks for `## [`, which `## Unreleased` does not
     match), so fold this into that release's notes when it lands and delete the heading. -->

## Unreleased

### ⚠ BREAKING CHANGES

* **decks: custom deck cover pictures are gone, and a picture you uploaded is not recoverable.**
  A deck cover is now one thing — the art crop of a card you pick from the cover grid — on every
  platform. The file picker, the `Upload an image…` button, the re-encoder and the
  `mtgimg://…/cover/<deckId>` URL behind it have all been deleted, and schema **v32** flips every
  deck still marked `cover_kind = 'custom'` to `card_art` on the first launch of this build.

  **What each deck looks like afterwards.** Setting a custom cover never cleared the deck's cover
  card, so a deck that had picked art before uploading a picture goes back to drawing that art —
  which is already what every *other* device in a sync group had been showing it as, because the
  uploaded file lived beside one database and only the absolute path to it ever travelled. A deck
  that had **only** a custom cover and no cover card shows the **no-cover placeholder**, and
  picking any card from the deck restores a cover in two clicks.

  **`data/covers/` is left where it is, and nothing reads it.** The `<deckId>.webp` files an
  existing install already wrote stay on disk after the upgrade; they are safe to delete by hand
  at any time, and the app never opens the folder again. Cleaning it up was considered and
  deliberately not done: the only way to remove a directory of unknown contents is a recursive
  delete, and taking the last recursive delete out of the deck path is one of the things this
  change is *for* — `reset::clear_decks` no longer sweeps a directory at all. `cache_clear` keeps
  its two (`data/images/`, `data/tmp/`) and is unchanged.

## [0.77.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.76.0...v0.77.0) (2026-12-22)


### Features

* **collection:** move one copy of a stack to another folder ([#1796](https://github.com/Msgaihede/mtg-grimoire/issues/1796)) ([#1811](https://github.com/Msgaihede/mtg-grimoire/issues/1811)) ([c5980b6](https://github.com/Msgaihede/mtg-grimoire/commit/c5980b6a2456f8ade919bd763e8104d0b85c6a40))
* **combos:** read combos that carry no bracketTag ([#1815](https://github.com/Msgaihede/mtg-grimoire/issues/1815)) ([1b482b7](https://github.com/Msgaihede/mtg-grimoire/commit/1b482b73ed2bdf6e86f540a0f9eef41732da4300))
* **decks:** estimate brackets by the December 2026 rules ([#1814](https://github.com/Msgaihede/mtg-grimoire/issues/1814)) ([50f10a9](https://github.com/Msgaihede/mtg-grimoire/commit/50f10a9401cc32a98e22d1bd07423f6b7223316d))
* **life:** partner commanders in the life tracker ([#1778](https://github.com/Msgaihede/mtg-grimoire/issues/1778)) ([#1809](https://github.com/Msgaihede/mtg-grimoire/issues/1809)) ([2c139a9](https://github.com/Msgaihede/mtg-grimoire/commit/2c139a920552725e0944dc0c15338b4ace51a2e0))
* **light:** filter a deck's cards on the phone's deck page ([#1808](https://github.com/Msgaihede/mtg-grimoire/issues/1808)) ([6d051ca](https://github.com/Msgaihede/mtg-grimoire/commit/6d051cab5cd6a9191cbd8111238749ac774d17ad)), closes [#1780](https://github.com/Msgaihede/mtg-grimoire/issues/1780)
* **scanner:** retrain the Neural models (2026-12) ([#1772](https://github.com/Msgaihede/mtg-grimoire/issues/1772)) ([b6b7324](https://github.com/Msgaihede/mtg-grimoire/commit/b6b7324bdf88071980cb98c1d350dc7b4727ceaa))
* **ui:** name a Game Changer's category in the crown's tooltip ([#1813](https://github.com/Msgaihede/mtg-grimoire/issues/1813)) ([65fa019](https://github.com/Msgaihede/mtg-grimoire/commit/65fa019436893e562d45439047c9fd88451f5de0)), closes [#1801](https://github.com/Msgaihede/mtg-grimoire/issues/1801)


### Bug Fixes

* **playtest:** draw a transformed permanent by its back face ([#1810](https://github.com/Msgaihede/mtg-grimoire/issues/1810)) ([bd25761](https://github.com/Msgaihede/mtg-grimoire/commit/bd257613a0d1e4052b27734fdb8864a9df4550a4)), closes [#1804](https://github.com/Msgaihede/mtg-grimoire/issues/1804)
* **playtest:** prepare a creature whose spell shares a card's name ([#1798](https://github.com/Msgaihede/mtg-grimoire/issues/1798)) ([#1812](https://github.com/Msgaihede/mtg-grimoire/issues/1812)) ([071ad67](https://github.com/Msgaihede/mtg-grimoire/commit/071ad672af0bb2de9fa8ae497d5dd0fe7a537a11))

## [0.76.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.75.0...v0.76.0) (2026-12-06)


### Features

* **draft:** add a Chaos Draft mode with a random set per pack ([#1787](https://github.com/Msgaihede/mtg-grimoire/issues/1787)) ([94d0324](https://github.com/Msgaihede/mtg-grimoire/commit/94d03240c9f025f775682b69d3b2e34a019bb0d4)), closes [#1771](https://github.com/Msgaihede/mtg-grimoire/issues/1771)
* **light:** draw a deck as a wall of cards, with pinch-to-zoom ([#1779](https://github.com/Msgaihede/mtg-grimoire/issues/1779)) ([317a450](https://github.com/Msgaihede/mtg-grimoire/commit/317a45088da35a46af09deec953f9a58e83d72a4))
* **light:** draw a deck as a wall of cards, with pinch-to-zoom ([#1788](https://github.com/Msgaihede/mtg-grimoire/issues/1788)) ([317a450](https://github.com/Msgaihede/mtg-grimoire/commit/317a45088da35a46af09deec953f9a58e83d72a4))
* mark cards already in the open deck on the card modal and the phone's Add cards ([#1786](https://github.com/Msgaihede/mtg-grimoire/issues/1786)) ([e94c10f](https://github.com/Msgaihede/mtg-grimoire/commit/e94c10f0172e1fd4244fd15a5b878f936422ea40)), closes [#1776](https://github.com/Msgaihede/mtg-grimoire/issues/1776)
* **playtest:** give and take a player's counters by hand ([#1775](https://github.com/Msgaihede/mtg-grimoire/issues/1775)) ([eff01ed](https://github.com/Msgaihede/mtg-grimoire/commit/eff01ed1d7200f68c9cbdfc16dbd097893d510fb))
* **playtest:** give and take a player's counters by hand ([#1775](https://github.com/Msgaihede/mtg-grimoire/issues/1775)) ([5d54fdf](https://github.com/Msgaihede/mtg-grimoire/commit/5d54fdf90996e14a4b4ad97190e46af69257ca57))
* **playtest:** put a counter on each creature in one press ([#1792](https://github.com/Msgaihede/mtg-grimoire/issues/1792)) ([112dac1](https://github.com/Msgaihede/mtg-grimoire/commit/112dac18baf9a1ec965634f0296ddc0a240f0c30)), closes [#1773](https://github.com/Msgaihede/mtg-grimoire/issues/1773)
* **playtest:** set any number of counters at once ([#1784](https://github.com/Msgaihede/mtg-grimoire/issues/1784)) ([e39b501](https://github.com/Msgaihede/mtg-grimoire/commit/e39b5013b751b4ba1ebab1b92b7497fde2750f1b)), closes [#1770](https://github.com/Msgaihede/mtg-grimoire/issues/1770)


### Bug Fixes

* **decks:** make the tile's THEORY | ACTUAL chip display only ([#1783](https://github.com/Msgaihede/mtg-grimoire/issues/1783)) ([a4ca848](https://github.com/Msgaihede/mtg-grimoire/commit/a4ca8481f2a5e732ecdb22afa095318863e61b52)), closes [#1769](https://github.com/Msgaihede/mtg-grimoire/issues/1769)
* **decks:** switching a deck to Virtual and back restores its card assignments ([#1791](https://github.com/Msgaihede/mtg-grimoire/issues/1791)) ([9ee2a7c](https://github.com/Msgaihede/mtg-grimoire/commit/9ee2a7c3915680b4c2ca774e283e44abaff34013))
* drop a deck row's finish when swapped onto a printing not sold in it ([#1781](https://github.com/Msgaihede/mtg-grimoire/issues/1781)) ([8e33884](https://github.com/Msgaihede/mtg-grimoire/commit/8e338842d658909a71cd42261bfd40a1000db266)), closes [#1766](https://github.com/Msgaihede/mtg-grimoire/issues/1766)
* **playtest:** stop an attacked reader before blocks so a Vehicle can be crewed ([3bb34fd](https://github.com/Msgaihede/mtg-grimoire/commit/3bb34fd9aec26b751628959104a7742958707fd0)), closes [#1774](https://github.com/Msgaihede/mtg-grimoire/issues/1774)
* **playtest:** stop the reader after attackers are declared, before blocks ([#1789](https://github.com/Msgaihede/mtg-grimoire/issues/1789)) ([50937e0](https://github.com/Msgaihede/mtg-grimoire/commit/50937e03f16532c32f7de9753a5f11a4e7e24d0e)), closes [#1767](https://github.com/Msgaihede/mtg-grimoire/issues/1767)
* **scanner:** order a waiting row's printings by set and collector number ([#1785](https://github.com/Msgaihede/mtg-grimoire/issues/1785)) ([a3a2341](https://github.com/Msgaihede/mtg-grimoire/commit/a3a2341296927ed969153ebf40197029b50b1296)), closes [#1764](https://github.com/Msgaihede/mtg-grimoire/issues/1764)
* Scryfall syntax in every card filter box — atag:/otag: on the wishlist and collection, deck notes, printings ([#1790](https://github.com/Msgaihede/mtg-grimoire/issues/1790)) ([029cf4e](https://github.com/Msgaihede/mtg-grimoire/commit/029cf4edd6593431ae7177e6c60fd987ca494a29))


### Performance Improvements

* **scanner:** lighten the phone's scan loop — finish mark out, 3 networks on Android ([#1795](https://github.com/Msgaihede/mtg-grimoire/issues/1795)) ([8b8fded](https://github.com/Msgaihede/mtg-grimoire/commit/8b8fded2fc2e90b6ee5e3c1bbbd7e78372c10407))

## [0.75.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.74.0...v0.75.0) (2026-11-26)


### Features

* **decks:** THEORY | ACTUAL chip switches a theory deck's tile between its lists ([#1754](https://github.com/Msgaihede/mtg-grimoire/issues/1754)) ([6e4895d](https://github.com/Msgaihede/mtg-grimoire/commit/6e4895dc114ece0accc0313000f0d0fbce755585))
* **playtest:** ask the free choices phase lists only a few answers for ([961387e](https://github.com/Msgaihede/mtg-grimoire/commit/961387e5e66c6fa14555ddcc9e53dee1e99ebc3d))
* **playtest:** ask the free choices phase lists only a few answers for ([7f582e8](https://github.com/Msgaihede/mtg-grimoire/commit/7f582e802e09014c2990a61535451edf36da24a9)), closes [#1745](https://github.com/Msgaihede/mtg-grimoire/issues/1745)
* **playtest:** concede, and the rules' actions that belong to no card ([8905996](https://github.com/Msgaihede/mtg-grimoire/commit/89059962be8034214b855b20ed12be17b08e53e2))
* **playtest:** concede, and the rules' actions that belong to no card ([09192e6](https://github.com/Msgaihede/mtg-grimoire/commit/09192e63f12c146661b08c87883423d1d8424052)), closes [#1746](https://github.com/Msgaihede/mtg-grimoire/issues/1746)
* **playtest:** hold priority over your own spell, pick who plays first, split a search's finds ([#1757](https://github.com/Msgaihede/mtg-grimoire/issues/1757)) ([49a3c24](https://github.com/Msgaihede/mtg-grimoire/commit/49a3c249c5f2e32352ba1338520e0a2b7d902f55)), closes [#1751](https://github.com/Msgaihede/mtg-grimoire/issues/1751)
* **playtest:** stack details, exiled-with links, storm count, turn order and player conditions ([c1e67ca](https://github.com/Msgaihede/mtg-grimoire/commit/c1e67ca4fad1924cdc6d6504ff0c7e61bb50a92b))
* **playtest:** stack details, exiled-with links, storm count, turn order and player conditions ([b4ed189](https://github.com/Msgaihede/mtg-grimoire/commit/b4ed1895827cf67913ca244f025526349f307eb9)), closes [#1747](https://github.com/Msgaihede/mtg-grimoire/issues/1747)
* **playtest:** tap sources inside a payment window, ask before sacrificial mana ([eb594b0](https://github.com/Msgaihede/mtg-grimoire/commit/eb594b0f534a1e92644f98d623b044f3c26762e9))
* **playtest:** tap sources inside a payment window, ask before sacrificial mana ([cc410ce](https://github.com/Msgaihede/mtg-grimoire/commit/cc410ce8024c8c2395d0638a8d6eab975948243d)), closes [#1743](https://github.com/Msgaihede/mtg-grimoire/issues/1743)
* **playtest:** tell the rules events the log still dropped ([ac98e40](https://github.com/Msgaihede/mtg-grimoire/commit/ac98e4026d73f78d49cb3e96397550c1e6eb86d0))
* **playtest:** tell the rules events the log still dropped ([#1748](https://github.com/Msgaihede/mtg-grimoire/issues/1748)) ([e7f1b01](https://github.com/Msgaihede/mtg-grimoire/commit/e7f1b0101c27fe0a4bae728123ad070672cdf5c6))
* **playtest:** the companion and the sideboard outside the game ([a15db30](https://github.com/Msgaihede/mtg-grimoire/commit/a15db30ebec7f48c77976712240991e53c2d4d6d))
* **playtest:** the companion and the sideboard outside the game ([#1744](https://github.com/Msgaihede/mtg-grimoire/issues/1744)) ([af1b0c6](https://github.com/Msgaihede/mtg-grimoire/commit/af1b0c66b2173d47b6357527cced146cf147e625))


### Bug Fixes

* **playtest:** send the reader's library in order only while the sandbox is on ([49e1bd4](https://github.com/Msgaihede/mtg-grimoire/commit/49e1bd4766bd927881942e9e35febbded18a0e87))
* **playtest:** send the reader's library in order only while the sandbox is on ([c3cd41f](https://github.com/Msgaihede/mtg-grimoire/commit/c3cd41f2c60467658d96b5c45bc9a8deb6c6673e)), closes [#1749](https://github.com/Msgaihede/mtg-grimoire/issues/1749)

## [0.74.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.73.0...v0.74.0) (2026-11-25)


### Features

* **core:** port deck validation, the bracket estimate and deck stats (MCP project E, part 1) ([#1738](https://github.com/Msgaihede/mtg-grimoire/issues/1738)) ([02e1f8d](https://github.com/Msgaihede/mtg-grimoire/commit/02e1f8d83a1117d867cf13eeded7bcd0388d3356))
* **decks:** open the deck search on the commander's colour identity ([479102e](https://github.com/Msgaihede/mtg-grimoire/commit/479102e3b46f41b44ebbaac3d8f8623da84306af))
* **decks:** open the deck search on the commander's colour identity ([178b24d](https://github.com/Msgaihede/mtg-grimoire/commit/178b24df30b866e3bf6bd00ad80b351434b9d8b0)), closes [#1725](https://github.com/Msgaihede/mtg-grimoire/issues/1725)
* **life:** the board moves and answers the finger like the rest of the app ([385883d](https://github.com/Msgaihede/mtg-grimoire/commit/385883d583d423e815afae6f501e8ecae1b3a2b6))
* **light:** pages, sheets and tabs that move like a phone's ([0acf30d](https://github.com/Msgaihede/mtg-grimoire/commit/0acf30d32e3be38f9dd7a95e5073e44f5b2650db))
* **light:** pages, sheets and tabs that move like a phone's ([452297a](https://github.com/Msgaihede/mtg-grimoire/commit/452297a7e8c174bc22dccd8e2208104a880dd55e))
* **mcp:** card knowledge for agents — combos, raw Scryfall records, related cards, tags, similar cards ([#1728](https://github.com/Msgaihede/mtg-grimoire/issues/1728)) ([a48e0b5](https://github.com/Msgaihede/mtg-grimoire/commit/a48e0b5b9d4f9419f21c5e07b2d7d58ce6527e7c))
* **mcp:** deck tools and the review_deck / build_from_collection prompts (MCP project E, part 2) ([#1741](https://github.com/Msgaihede/mtg-grimoire/issues/1741)) ([d65092b](https://github.com/Msgaihede/mtg-grimoire/commit/d65092b2852054e1c60e51d01ddfbfdf0ad840f3))
* **mcp:** rulings for agents — Scryfall's rulings file as a desktop feed, card_rulings (project D) ([#1739](https://github.com/Msgaihede/mtg-grimoire/issues/1739)) ([6a413aa](https://github.com/Msgaihede/mtg-grimoire/commit/6a413aa128d6a2ca86fa7efabec201aff4e43df1))
* **mcp:** Scryfall syntax for agents — the query parser ported to Rust, golden-held (project C) ([#1740](https://github.com/Msgaihede/mtg-grimoire/issues/1740)) ([415e8d4](https://github.com/Msgaihede/mtg-grimoire/commit/415e8d415f707ee825da69327ec9479898a7cb15))
* **mcp:** show_search — an agent's search on the app's Search page ([#1737](https://github.com/Msgaihede/mtg-grimoire/issues/1737)) ([161f6af](https://github.com/Msgaihede/mtg-grimoire/commit/161f6af6783fdcf410d5b2aa55855f6fea95092e))
* **playtest:** add and take mana from the pool by hand in the sandbox ([5075c13](https://github.com/Msgaihede/mtg-grimoire/commit/5075c134ecc6dcf97495967069932800572c3c34))
* **playtest:** add and take mana from the pool by hand in the sandbox ([414ff80](https://github.com/Msgaihede/mtg-grimoire/commit/414ff8009a0252732bc4e3a324217b329e03689e)), closes [#1723](https://github.com/Msgaihede/mtg-grimoire/issues/1723)
* **playtest:** close the gaps with phase.rs's own board ([23e0e11](https://github.com/Msgaihede/mtg-grimoire/commit/23e0e1154344d7d7066be4d81f4b912ee9bac9c5))
* **playtest:** phase.rs 0.132.0, and close the gaps with phase's own board ([e7a0766](https://github.com/Msgaihede/mtg-grimoire/commit/e7a076615da9a669aac253b63e2a34f3f2095201))
* **playtest:** show the library's top card while a static lets the reader see it ([164c3d8](https://github.com/Msgaihede/mtg-grimoire/commit/164c3d85cf64c4dfa3c466900d0dde987e792653))
* **playtest:** show the library's top card while a static lets the reader see it ([5a313bd](https://github.com/Msgaihede/mtg-grimoire/commit/5a313bdcf53b71c6d0930f01838c49a1c688de18)), closes [#1722](https://github.com/Msgaihede/mtg-grimoire/issues/1722)
* **transfer:** right-aligned Presets dropdown with site export presets ([40f162b](https://github.com/Msgaihede/mtg-grimoire/commit/40f162bfb65a28b2f22d403745e90ad68a744d76))
* **transfer:** right-aligned Presets dropdown with site export presets ([a31474f](https://github.com/Msgaihede/mtg-grimoire/commit/a31474f4e0f952db59559aef7c41851e246adb88)), closes [#1726](https://github.com/Msgaihede/mtg-grimoire/issues/1726)


### Bug Fixes

* **scanner:** pack opener stays responsive while confetti flies ([6078e7e](https://github.com/Msgaihede/mtg-grimoire/commit/6078e7e12b015e6638295f5bca9cecf575a68bd8))
* **scanner:** pack opener stays responsive while confetti flies ([#1724](https://github.com/Msgaihede/mtg-grimoire/issues/1724)) ([8b121ed](https://github.com/Msgaihede/mtg-grimoire/commit/8b121eddafa68b9c27c489244b4ab9a15366b746))
* **search:** take a two-sided printing's illustration from its front face ([1d24aef](https://github.com/Msgaihede/mtg-grimoire/commit/1d24aefdfe9178c22d2db9b7376d1b6ae99b5534))
* **search:** take a two-sided printing's illustration from its front face ([e11f2c1](https://github.com/Msgaihede/mtg-grimoire/commit/e11f2c15969f159dde33e9ec1a8f16ff15f9830c)), closes [#1727](https://github.com/Msgaihede/mtg-grimoire/issues/1727)

## [0.73.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.72.0...v0.73.0) (2026-11-20)


### Features

* **life:** hold the rotation and keep the screen on while the board is up ([8af277b](https://github.com/Msgaihede/mtg-grimoire/commit/8af277b9dc7b0f5be4b620512728e34a5069945f))
* **life:** hold the rotation and keep the screen on while the board is up ([b8ab125](https://github.com/Msgaihede/mtg-grimoire/commit/b8ab1259e7392a2071c0d9030abd0215cb403669)), closes [#1716](https://github.com/Msgaihede/mtg-grimoire/issues/1716)
* **playtesting:** put a card under any player's control by hand in the sandbox ([030d707](https://github.com/Msgaihede/mtg-grimoire/commit/030d70715dfb65e6e321baa29e08996eedc31125)), closes [#1713](https://github.com/Msgaihede/mtg-grimoire/issues/1713)
* **playtesting:** take control of an opponent's cards in the sandbox, and cast their cards the rules allow ([5debaec](https://github.com/Msgaihede/mtg-grimoire/commit/5debaec319281b7249381247db4da63c0800f92e))


### Bug Fixes

* **life:** turn commander damage panels to face the player counting ([2536c88](https://github.com/Msgaihede/mtg-grimoire/commit/2536c886fa7eb2f8b87408f35c7d3c15c3129783))
* **life:** turn commander damage panels to face the player counting ([8c5ccb4](https://github.com/Msgaihede/mtg-grimoire/commit/8c5ccb4549708e36dbaaf4299ff8bc5fe539f623)), closes [#1715](https://github.com/Msgaihede/mtg-grimoire/issues/1715)
* **playtesting:** cast an opponent's card the rules let the reader cast ([f73d22d](https://github.com/Msgaihede/mtg-grimoire/commit/f73d22d5383fa5dcc525956c4f9485aa1103baa6)), closes [#1713](https://github.com/Msgaihede/mtg-grimoire/issues/1713)
* **playtest:** offer a graveyard card's Unearth on the board ([4907a42](https://github.com/Msgaihede/mtg-grimoire/commit/4907a42fd554f043e752a7266373621cd3b1d6de))
* **playtest:** offer a graveyard card's Unearth on the board ([d749619](https://github.com/Msgaihede/mtg-grimoire/commit/d749619890a46358569fa23cb50006146983dacd)), closes [#1714](https://github.com/Msgaihede/mtg-grimoire/issues/1714)

## [0.72.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.71.1...v0.72.0) (2026-11-20)


### Features

* **decks:** count the cards a filter leaves on the desk ([0695cc2](https://github.com/Msgaihede/mtg-grimoire/commit/0695cc2a86a615ed7382dfe7c3cf6a6bac932538))
* **decks:** count the cards a filter leaves on the desk ([b8dc914](https://github.com/Msgaihede/mtg-grimoire/commit/b8dc914b34fc2f3b3018647de514b44572899077)), closes [#1706](https://github.com/Msgaihede/mtg-grimoire/issues/1706)
* **home:** a Deck colors widget — every color combination and your decks in it ([#1710](https://github.com/Msgaihede/mtg-grimoire/issues/1710)) ([d83e1a1](https://github.com/Msgaihede/mtg-grimoire/commit/d83e1a14edd368b69cc27850d41f6b11c70e3066))
* **life:** a life tracker in the light app, on Android and the web ([f3042b4](https://github.com/Msgaihede/mtg-grimoire/commit/f3042b4d57ae45b3a229f2efc40253d614ad273d))
* **life:** play the roulette at the app's volume ([54cc19f](https://github.com/Msgaihede/mtg-grimoire/commit/54cc19f99649d65830036c53b9100bff9dd1cd50))
* **life:** the life tracker in the light app, on the phone and the desktop face ([e5d70a7](https://github.com/Msgaihede/mtg-grimoire/commit/e5d70a7535443a8b114f8892268a949e2e3368c9))
* **life:** the life tracker's board ([757da7d](https://github.com/Msgaihede/mtg-grimoire/commit/757da7d29b49f7ba6c0b741a34ce60587fc8ac34))
* **life:** the life tracker's shared setup vocabulary ([28a39f3](https://github.com/Msgaihede/mtg-grimoire/commit/28a39f3dac87bcb4414b62d1122455cb816c4c06))
* **settings:** an app volume slider over every sound the app makes ([72876db](https://github.com/Msgaihede/mtg-grimoire/commit/72876db89740bd77ab7601f819b9e92e754711bc)), closes [#1703](https://github.com/Msgaihede/mtg-grimoire/issues/1703)
* **settings:** app volume slider, and the app's name in the Windows volume mixer ([a691217](https://github.com/Msgaihede/mtg-grimoire/commit/a691217ca45e9e6829eca1e3810ca6ba2b668ba1))
* **transfer:** move MTGO, Moxfield and TCGplayer behind a More formats dropdown ([#1704](https://github.com/Msgaihede/mtg-grimoire/issues/1704)) ([da01bfc](https://github.com/Msgaihede/mtg-grimoire/commit/da01bfc89507f0a91dea11f0ccc89a9dfe3b1c36)), closes [#1702](https://github.com/Msgaihede/mtg-grimoire/issues/1702)
* **transfer:** show example lines of the chosen format in the export dialog ([#1705](https://github.com/Msgaihede/mtg-grimoire/issues/1705)) ([e8d1dc0](https://github.com/Msgaihede/mtg-grimoire/commit/e8d1dc0dec707fb2e62535b64ae295c68fdaec4f)), closes [#1701](https://github.com/Msgaihede/mtg-grimoire/issues/1701)


### Bug Fixes

* **design-sync:** ship the Cinzel face the app loads, and unsqueeze Dialog's stage ([8edbc78](https://github.com/Msgaihede/mtg-grimoire/commit/8edbc78d90e8354af515de032153eb171253b849))
* **design-sync:** TooltipProvider's owned preview waits for the webfont ([8f7a2c2](https://github.com/Msgaihede/mtg-grimoire/commit/8f7a2c236cc7de308134b64cc5960957c51fbc2f))
* **design-sync:** unblock the declaration build the next sync starts with ([8207ea1](https://github.com/Msgaihede/mtg-grimoire/commit/8207ea1ee715009702d4a5304d3c88ae6601d19f))
* **desktop:** name the app's audio in the Windows volume mixer ([acc4a8a](https://github.com/Msgaihede/mtg-grimoire/commit/acc4a8a1c24c3576a37179667aa0c6658dca6ca2)), closes [#1703](https://github.com/Msgaihede/mtg-grimoire/issues/1703)
* **ui:** forwardRef where the design system's bundle needs a ref on React 18 ([27f6445](https://github.com/Msgaihede/mtg-grimoire/commit/27f6445e1ebcae1aae5fa13009e364213302fc9a))
* **ui:** make Dropdown open on the design system's React 18, and re-sync the design system ([6142252](https://github.com/Msgaihede/mtg-grimoire/commit/6142252a55144e51c7e279cdc05222ca0d1797e7))

## [0.71.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.71.0...v0.71.1) (2026-11-18)


### Bug Fixes

* **cards:** keep etched off the rules text and light only the hovered foil ([#1698](https://github.com/Msgaihede/mtg-grimoire/issues/1698)) ([a162439](https://github.com/Msgaihede/mtg-grimoire/commit/a1624399301e56a98f11984c0241b7d60eaf4f03))


### Performance Improvements

* one write per multi-card action, a faster collection write, and a busy indicator ([#1699](https://github.com/Msgaihede/mtg-grimoire/issues/1699)) ([a03c446](https://github.com/Msgaihede/mtg-grimoire/commit/a03c4467453d40c97f123ef42623b811332cf7d0))

## [0.71.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.70.0...v0.71.0) (2026-11-16)


### Features

* **cards:** redraw the foils for [#1689](https://github.com/Msgaihede/mtg-grimoire/issues/1689) and keep a deck of 100+ foils smooth ([#1693](https://github.com/Msgaihede/mtg-grimoire/issues/1693)) ([ec30227](https://github.com/Msgaihede/mtg-grimoire/commit/ec30227fb023454ba4eb8a4fad686ce35b7fadcf))
* **cards:** redraw the foils for issue [#1689](https://github.com/Msgaihede/mtg-grimoire/issues/1689) and keep a deck of 100+ foils smooth ([ec30227](https://github.com/Msgaihede/mtg-grimoire/commit/ec30227fb023454ba4eb8a4fad686ce35b7fadcf))
* **scanner:** Match finish leaves out printings not made in your finish ([#1697](https://github.com/Msgaihede/mtg-grimoire/issues/1697)) ([4f5c4b8](https://github.com/Msgaihede/mtg-grimoire/commit/4f5c4b837b6edf12db3cd5a0c397ae8da223335e)), closes [#1688](https://github.com/Msgaihede/mtg-grimoire/issues/1688)


### Bug Fixes

* **cards:** name the kind of foil on "Set as" / "View as" ([#1690](https://github.com/Msgaihede/mtg-grimoire/issues/1690)) ([#1695](https://github.com/Msgaihede/mtg-grimoire/issues/1695)) ([2b4e42f](https://github.com/Msgaihede/mtg-grimoire/commit/2b4e42f5abc4182048d774283e79ddeef62e3b3a))
* **home:** measure every set in Set completion and bring its settings up to the other widgets ([#1696](https://github.com/Msgaihede/mtg-grimoire/issues/1696)) ([aa2d1b0](https://github.com/Msgaihede/mtg-grimoire/commit/aa2d1b09a53e42ce04cf7c84d75e6607650dabb0)), closes [#1692](https://github.com/Msgaihede/mtg-grimoire/issues/1692)

## [0.70.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.69.0...v0.70.0) (2026-11-15)


### Features

* **cards:** draw every wall's special foils as themselves ([#1685](https://github.com/Msgaihede/mtg-grimoire/issues/1685)) ([f13933a](https://github.com/Msgaihede/mtg-grimoire/commit/f13933a52cce030171f6b7d26e2bbf4ae122201c))
* **cards:** light every foil from the pointer anywhere in the window ([#1687](https://github.com/Msgaihede/mtg-grimoire/issues/1687)) ([300e2ce](https://github.com/Msgaihede/mtg-grimoire/commit/300e2ce644e772f2edccd0e3e546866760b0188e))

## [0.69.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.68.0...v0.69.0) (2026-11-15)


### Features

* **card:** a View as / Set as button for every finish a card has ([f25fae7](https://github.com/Msgaihede/mtg-grimoire/commit/f25fae7fd416cd83fcb43714fbb3e80827a11a04))
* **card:** a View as / Set as button for every finish a card has ([5aa9a1f](https://github.com/Msgaihede/mtg-grimoire/commit/5aa9a1f3f4aac9a93c34f27b8bd32bf20d732ba3)), closes [#1679](https://github.com/Msgaihede/mtg-grimoire/issues/1679)
* **card:** finish rows in the card popup's right-click menu ([1d59d17](https://github.com/Msgaihede/mtg-grimoire/commit/1d59d173b4cbe040ff1513cf354aa4c4080f56be))
* **card:** finish rows in the card popup's right-click menu ([5be5279](https://github.com/Msgaihede/mtg-grimoire/commit/5be5279a78a511583e9073a07019ff96b5c8f354)), closes [#1679](https://github.com/Msgaihede/mtg-grimoire/issues/1679)
* **cards:** draw each kind of foil as itself ([efda75f](https://github.com/Msgaihede/mtg-grimoire/commit/efda75f7a483697b1691de833704eae1ddc9f3ee))
* **cards:** draw each kind of foil as itself ([1f10af4](https://github.com/Msgaihede/mtg-grimoire/commit/1f10af478bb2ad25c1353763de6e4f37cb54c9c3))
* **decks:** arrow-key walk and deck-membership marks in the deck search column ([7061962](https://github.com/Msgaihede/mtg-grimoire/commit/706196279c3a244bdf4fb8c92725c8bb02290408))
* **decks:** show a THEORY ONLY deck's plan on its gallery tile ([24415d8](https://github.com/Msgaihede/mtg-grimoire/commit/24415d8fb1662b2796fd923dd7e0b7cf85d7dd1e))
* **decks:** show a THEORY ONLY deck's plan on its gallery tile ([7950188](https://github.com/Msgaihede/mtg-grimoire/commit/79501887b3b7c9d33052651e355e3b18f1d92581)), closes [#1673](https://github.com/Msgaihede/mtg-grimoire/issues/1673)
* **decks:** walk the deck search column with the arrow keys and mark cards already in the deck ([32d2c32](https://github.com/Msgaihede/mtg-grimoire/commit/32d2c32538b5405ff3fa7d140640e86a244e2e02)), closes [#1672](https://github.com/Msgaihede/mtg-grimoire/issues/1672)
* **search:** the Filter bar redesign — bands, a Filters popup, Stack printings, Tokens & extras ([c2fbe7b](https://github.com/Msgaihede/mtg-grimoire/commit/c2fbe7ba695cf1659e83592e65ac679ba6c6d1a9))
* **search:** the Filter bar redesign — one line per band, a Filters popup, Stack printings and Tokens & extras ([fe20126](https://github.com/Msgaihede/mtg-grimoire/commit/fe2012627089527c8e9bcbc7d30f8c92afe2c5ab))


### Bug Fixes

* **ci:** install the emulator and its system image with retries ([d5c2f49](https://github.com/Msgaihede/mtg-grimoire/commit/d5c2f4941d3863453e793cfe716a9d1cb8b3f25c))
* **ci:** make the Android emulator first-run measurement survive two emulator flakes ([959667b](https://github.com/Msgaihede/mtg-grimoire/commit/959667b9ffff459ee4303b19c8c6edbd1d182d13))
* **ci:** stop the emulator's cellular link from holding the first-run measurement ([bf71a60](https://github.com/Msgaihede/mtg-grimoire/commit/bf71a60a7c0365cf3abf974f4a2d090bf43ff97e))
* **home:** let a Price movers card be followed as foil ([b7503c2](https://github.com/Msgaihede/mtg-grimoire/commit/b7503c23481fde754b4635f78c56547dfdf98375))
* **home:** let a Price movers card be followed as foil ([13402c3](https://github.com/Msgaihede/mtg-grimoire/commit/13402c3d0eac22f7e690e113660c7baeb3169347)), closes [#1675](https://github.com/Msgaihede/mtg-grimoire/issues/1675)
* **ui:** shorter, plainer wording across the app ([908d1b3](https://github.com/Msgaihede/mtg-grimoire/commit/908d1b39f7602d812223d49fdbf97041be6abd79))
* **ui:** shorter, plainer wording across the app ([f51df19](https://github.com/Msgaihede/mtg-grimoire/commit/f51df1969d7cdb5e8188610b5a3d687916667525))

## [0.68.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.67.0...v0.68.0) (2026-11-10)


### Features

* **decks:** mark a gallery card count that breaks the format's size ([3786240](https://github.com/Msgaihede/mtg-grimoire/commit/3786240aff71f0f20de9c8fb45521b9393b216dd))
* **decks:** mark a gallery card count that breaks the format's size ([bdefaeb](https://github.com/Msgaihede/mtg-grimoire/commit/bdefaebd5cdae2ce44426fd6aef474e6e4d1e11a)), closes [#1524](https://github.com/Msgaihede/mtg-grimoire/issues/1524)


### Bug Fixes

* card modal acts only in finishes the open printing has ([f35c612](https://github.com/Msgaihede/mtg-grimoire/commit/f35c612ab32ff2cb35258a2bd97557e2cd55c649))
* card modal acts only in finishes the open printing has ([937b1c0](https://github.com/Msgaihede/mtg-grimoire/commit/937b1c0a2b0bcb6219437ecfb7c9b569b7f70c58)), closes [#1561](https://github.com/Msgaihede/mtg-grimoire/issues/1561)
* **card:** keep the arrow-key walk alive after the card on screen changes ([6bda677](https://github.com/Msgaihede/mtg-grimoire/commit/6bda677046910ffdf509f57173987490e55a9634))
* **card:** keep the arrow-key walk alive after the card on screen changes ([568698c](https://github.com/Msgaihede/mtg-grimoire/commit/568698c30a571656545dfbc6c6f1ae9dbe8352ab)), closes [#1559](https://github.com/Msgaihede/mtg-grimoire/issues/1559)
* **card:** step an any-printing wish from the wishlist modal ([380eefe](https://github.com/Msgaihede/mtg-grimoire/commit/380eefe09922dbdafbe92910a3ec8a55196b1fb3))
* **card:** step an any-printing wish from the wishlist modal ([f85eec1](https://github.com/Msgaihede/mtg-grimoire/commit/f85eec1328674cccdf343d716659aa664ac0cbf4)), closes [#1560](https://github.com/Msgaihede/mtg-grimoire/issues/1560)
* **collection:** file the docked search's + at the root inside a deck group or Recently removed ([033adf8](https://github.com/Msgaihede/mtg-grimoire/commit/033adf8a931aed24cb5c31cd851d5c2b9b220226))
* **collection:** file the docked search's + at the root inside a deck group or Recently removed ([13e5bdc](https://github.com/Msgaihede/mtg-grimoire/commit/13e5bdc6b5ceee98d3d486362fcc05bc6e8d051a)), closes [#1576](https://github.com/Msgaihede/mtg-grimoire/issues/1576)
* **collection:** name every card in a multi-card "Which copies?" ([b298fc1](https://github.com/Msgaihede/mtg-grimoire/commit/b298fc15bb26fde8130836ac6bffc5a6d69a6072))
* **collection:** name every card in a multi-card "Which copies?" ([#1575](https://github.com/Msgaihede/mtg-grimoire/issues/1575)) ([0d51d86](https://github.com/Msgaihede/mtg-grimoire/commit/0d51d86819b1ad9c0a638bab78f4bc0796c22dda))
* **collection:** refresh the figures a collection write moves ([aaaa023](https://github.com/Msgaihede/mtg-grimoire/commit/aaaa023831fbc9bc077b34a39740240318eb1c22))
* **collection:** refresh the figures a collection write moves ([#1570](https://github.com/Msgaihede/mtg-grimoire/issues/1570)) ([f7aa9ed](https://github.com/Msgaihede/mtg-grimoire/commit/f7aa9edb0559346010f8540303c9f043f09ad9e3))
* **decks:** a cut never gives back a copy the list still claims ([e106bfe](https://github.com/Msgaihede/mtg-grimoire/commit/e106bfe0fedc49eb87e1f859c92433bcaadefd12))
* **decks:** a cut never gives back a copy the list still claims ([52f7c56](https://github.com/Msgaihede/mtg-grimoire/commit/52f7c56cfa6f8df9783f1f00fb9a5daf49c26005)), closes [#1536](https://github.com/Msgaihede/mtg-grimoire/issues/1536)
* **decks:** accept Grist, the Hunger Tide as a commander ([d50f800](https://github.com/Msgaihede/mtg-grimoire/commit/d50f800cfa7096414a97aa091327554f71c5c663))
* **decks:** accept Grist, the Hunger Tide as a commander ([069296c](https://github.com/Msgaihede/mtg-grimoire/commit/069296cbe02d43c8d4d80bc690df525fb7de035e)), closes [#1547](https://github.com/Msgaihede/mtg-grimoire/issues/1547)
* **decks:** carry the whole picked set in a drag from the search panel ([71d2f9e](https://github.com/Msgaihede/mtg-grimoire/commit/71d2f9e1b85a6e9ffdf3e1fc8f6b0d3a5dfb4e87))
* **decks:** carry the whole picked set in a drag from the search panel ([ca9a037](https://github.com/Msgaihede/mtg-grimoire/commit/ca9a03709eeb7c3892e48e47b3a85bd68f090630)), closes [#1517](https://github.com/Msgaihede/mtg-grimoire/issues/1517)
* **decks:** deck tile rename — reseed on open, skip unchanged names, close on blur without refocus ([a363428](https://github.com/Msgaihede/mtg-grimoire/commit/a36342806579dbb998446e9c126af9012a7fa209))
* **decks:** draw the heading's folder rename in the wall while the tree is railed ([23843ad](https://github.com/Msgaihede/mtg-grimoire/commit/23843ad2f860404445d722911e9b525aff8ae113))
* **decks:** draw the heading's folder rename in the wall while the tree is railed ([77857aa](https://github.com/Msgaihede/mtg-grimoire/commit/77857aa73c941386d6ae6605030b92a6ed5e12be)), closes [#1544](https://github.com/Msgaihede/mtg-grimoire/issues/1544)
* **decks:** drop a pressed filter chip's filter when the chip is no longer drawn ([426de95](https://github.com/Msgaihede/mtg-grimoire/commit/426de95f8d017c138d781af478e4d3d98750f5cc))
* **decks:** drop a pressed filter chip's filter when the chip is no longer drawn ([af8da61](https://github.com/Msgaihede/mtg-grimoire/commit/af8da61d960624a8d779cef7c1ddfec8b9b6b342)), closes [#1532](https://github.com/Msgaihede/mtg-grimoire/issues/1532)
* **decks:** file a whole picked set into a New category quick-zone drop ([734811e](https://github.com/Msgaihede/mtg-grimoire/commit/734811e79fa29afe2e79fcf5a23c4272d055b610))
* **decks:** file a whole picked set into a New category quick-zone drop ([#1534](https://github.com/Msgaihede/mtg-grimoire/issues/1534)) ([c1a384c](https://github.com/Msgaihede/mtg-grimoire/commit/c1a384c2eb09b421ab5dd91a31f5d8134da057e7))
* **decks:** five focus and confirmation bugs in the gallery, Categories and Notes ([95a9f52](https://github.com/Msgaihede/mtg-grimoire/commit/95a9f52b25e7dbb817d14356e014bd2a0985c06d))
* **decks:** five focus and confirmation bugs in the gallery, Categories and Notes ([6c40fa9](https://github.com/Msgaihede/mtg-grimoire/commit/6c40fa937626cdf9bacf4f4964062aa6c24e3d39)), closes [#1546](https://github.com/Msgaihede/mtg-grimoire/issues/1546)
* **decks:** keep hidden stacks out of a Shift-click range ([ad715ea](https://github.com/Msgaihede/mtg-grimoire/commit/ad715ea4ba066143e2ddb719070f2317824480be))
* **decks:** keep hidden stacks out of a Shift-click range ([6f72c7f](https://github.com/Msgaihede/mtg-grimoire/commit/6f72c7fc4850f17461c8851a75283531829514c2)), closes [#1533](https://github.com/Msgaihede/mtg-grimoire/issues/1533)
* **decks:** let the Collection tab file an owned token as a token entry ([87ee99e](https://github.com/Msgaihede/mtg-grimoire/commit/87ee99e8887d820af7ea433508fc838afa430944))
* **decks:** let the Collection tab file an owned token as a token entry ([a0a031f](https://github.com/Msgaihede/mtg-grimoire/commit/a0a031f1ef54a4695354d767424770b11ba5b93d)), closes [#1540](https://github.com/Msgaihede/mtg-grimoire/issues/1540)
* **decks:** never discard a deck note's unsaved text without asking ([8128ff2](https://github.com/Msgaihede/mtg-grimoire/commit/8128ff2014ab0998a5775b9efaf82bbf83466db0))
* **decks:** never discard a deck note's unsaved text without asking ([9862909](https://github.com/Msgaihede/mtg-grimoire/commit/9862909f55cbdd8ba7526416322b3fb5d8eee41d)), closes [#1549](https://github.com/Msgaihede/mtg-grimoire/issues/1549)
* **decks:** reseed the tile rename on open, skip unchanged names, close on blur without refocus ([0fd87e5](https://github.com/Msgaihede/mtg-grimoire/commit/0fd87e511fccdb59e199ddcc49b55171c27215d8)), closes [#1545](https://github.com/Msgaihede/mtg-grimoire/issues/1545)
* **decks:** stop Compare's footer re-sending rows a row press already wishlisted ([82150cd](https://github.com/Msgaihede/mtg-grimoire/commit/82150cda7d11427bae3e9baaca2fd2e22aea21b9))
* **decks:** stop Compare's footer re-sending rows a row press already wishlisted ([471297c](https://github.com/Msgaihede/mtg-grimoire/commit/471297c67fc8bb19698ee376d9fe30b150ca9af1)), closes [#1539](https://github.com/Msgaihede/mtg-grimoire/issues/1539)
* **decks:** undoing a rename renames the deck's collection group too ([a7d79c7](https://github.com/Msgaihede/mtg-grimoire/commit/a7d79c7f73b727a5d7aed7a40bcc12f75103337d))
* **decks:** undoing a rename renames the deck's collection group too ([a74ca2f](https://github.com/Msgaihede/mtg-grimoire/commit/a74ca2faf651059e2ccd45cbbd7592cb9773be2a)), closes [#1538](https://github.com/Msgaihede/mtg-grimoire/issues/1538)
* derive a refused lobby deal while rendering, not in an effect ([723231a](https://github.com/Msgaihede/mtg-grimoire/commit/723231a650e6ee732b1f43cf55f1a793c518002b))
* **draft:** compare pack values in whole cents for the percentile ([0a2a596](https://github.com/Msgaihede/mtg-grimoire/commit/0a2a59668806a2382f6b3d3341aa26a1ce7d7279))
* **draft:** compare pack values in whole cents for the percentile ([1ffbf7f](https://github.com/Msgaihede/mtg-grimoire/commit/1ffbf7fc1019b4d6daa8f855b2fe41ab5df619bd)), closes [#1587](https://github.com/Msgaihede/mtg-grimoire/issues/1587)
* **draft:** give a pod guest its pack back when the host re-sends the seat ([ba85e84](https://github.com/Msgaihede/mtg-grimoire/commit/ba85e841c6f3fc783b1323abef88ca0faf23ad01))
* **draft:** give a pod guest its pack back when the host re-sends the seat ([7d5f587](https://github.com/Msgaihede/mtg-grimoire/commit/7d5f587fca63129ea068b8748d18e584e54b2e3e)), closes [#1585](https://github.com/Msgaihede/mtg-grimoire/issues/1585)
* **draft:** never put the draft at the table away unasked ([f48e7ac](https://github.com/Msgaihede/mtg-grimoire/commit/f48e7ac085ca04d0f79ee275d4f12985e89f528e))
* **draft:** never put the draft at the table away unasked ([5751b22](https://github.com/Msgaihede/mtg-grimoire/commit/5751b222c76e11b741cdfb68fb393a6a150a3ae6)), closes [#1586](https://github.com/Msgaihede/mtg-grimoire/issues/1586)
* **draft:** reopen on the screen left, keep the pack on a failed Refresh, reset the sideboard per deal ([8643f20](https://github.com/Msgaihede/mtg-grimoire/commit/8643f20a82ef905d9a7b000b10633d5e83fb7306))
* **draft:** reopen on the screen left, keep the pack on a failed Refresh, reset the sideboard per deal ([93e4e7c](https://github.com/Msgaihede/mtg-grimoire/commit/93e4e7c2c9a370aadb44cf0eb06f7e3bbf60575d)), closes [#1588](https://github.com/Msgaihede/mtg-grimoire/issues/1588)
* fence a deck's copies against the collection's own writes ([5c7f402](https://github.com/Msgaihede/mtg-grimoire/commit/5c7f40205e4186c51006a8449a2e640b392ef259))
* fence a deck's copies against the collection's own writes ([021ce2a](https://github.com/Msgaihede/mtg-grimoire/commit/021ce2a0e9d3a979f15d0d2b03de63c6c8fb51b4)), closes [#1537](https://github.com/Msgaihede/mtg-grimoire/issues/1537)
* **home:** a Folders pin whose folder was deleted is no pin at all ([0ca7204](https://github.com/Msgaihede/mtg-grimoire/commit/0ca7204fdb792a753d791e4f04784760248df7c3))
* **home:** a Folders pin whose folder was deleted is no pin at all ([fd82765](https://github.com/Msgaihede/mtg-grimoire/commit/fd827656952289d630ebac801ce720ce1e1ee7b2)), closes [#1580](https://github.com/Msgaihede/mtg-grimoire/issues/1580)
* **home:** a press that picks a widget up closes its open popover ([7e70a91](https://github.com/Msgaihede/mtg-grimoire/commit/7e70a919a35ce37759e0759a4925e12785f8a315))
* **home:** a press that picks a widget up closes its open popover ([c322a5d](https://github.com/Msgaihede/mtg-grimoire/commit/c322a5d0d399331de28fb8548fa4895ff52085bc)), closes [#1582](https://github.com/Msgaihede/mtg-grimoire/issues/1582)
* **home:** an open sticky note no longer writes stale text over a newer row ([09331e8](https://github.com/Msgaihede/mtg-grimoire/commit/09331e824583347d25d37bcefeac3ba4740d4d8f))
* **home:** an open sticky note no longer writes stale text over a newer row ([e879b11](https://github.com/Msgaihede/mtg-grimoire/commit/e879b11da445aec2bec408b277b28352df5fe437)), closes [#1579](https://github.com/Msgaihede/mtg-grimoire/issues/1579)
* **home:** page the Notes widget past its cut, and add a pin toggle to the note dialog ([fb570f1](https://github.com/Msgaihede/mtg-grimoire/commit/fb570f1843a87f1751a9977e3ddf8d8ee02e9ed9))
* **home:** page the Notes widget past its cut, and add a pin toggle to the note dialog ([04598e1](https://github.com/Msgaihede/mtg-grimoire/commit/04598e16b8630e38b80fcaa2fd78768afdccce70)), closes [#1583](https://github.com/Msgaihede/mtg-grimoire/issues/1583)
* **home:** write custom widgets' day fields in UTC ([e730c3b](https://github.com/Msgaihede/mtg-grimoire/commit/e730c3b0f2123ab4a009a2b429a25f7f423eb022))
* **home:** write custom widgets' day fields in UTC ([899eff6](https://github.com/Msgaihede/mtg-grimoire/commit/899eff609ccc01495b4e161e659aba30c48d3e86)), closes [#1584](https://github.com/Msgaihede/mtg-grimoire/issues/1584)
* **home:** write non-move changes onto the stored widget arrangement ([9dd80d7](https://github.com/Msgaihede/mtg-grimoire/commit/9dd80d77790fb71b0e37831c786414430cef668a))
* **home:** write non-move changes onto the stored widget arrangement ([055988a](https://github.com/Msgaihede/mtg-grimoire/commit/055988ad64f2d12b6b623045f42165e966ca2dd2)), closes [#1581](https://github.com/Msgaihede/mtg-grimoire/issues/1581)
* **import:** keep the commander step to what the reader chose ([86477fe](https://github.com/Msgaihede/mtg-grimoire/commit/86477fe6e5c6b52173aa8a544082320e05ebb01b))
* **import:** keep the commander step to what the reader chose ([50b2f11](https://github.com/Msgaihede/mtg-grimoire/commit/50b2f11024b99863dbb9fe38ce6db180738b52e9)), closes [#1551](https://github.com/Msgaihede/mtg-grimoire/issues/1551)
* **import:** say why a refused file has nothing to preview ([ffcebae](https://github.com/Msgaihede/mtg-grimoire/commit/ffcebae6a9919047d985b1edbd7ba72c5486b904))
* **import:** say why a refused file has nothing to preview ([045f56f](https://github.com/Msgaihede/mtg-grimoire/commit/045f56f9cf6ae16a3c2eca79b60c032826eed083)), closes [#1552](https://github.com/Msgaihede/mtg-grimoire/issues/1552)
* keep a CSV's explicit regular finish over the import's default finish ([7ceda36](https://github.com/Msgaihede/mtg-grimoire/commit/7ceda36685ecbeb668e7a192d95d1bbc9ea60c38))
* keep a CSV's explicit regular finish over the import's default finish ([7162b46](https://github.com/Msgaihede/mtg-grimoire/commit/7162b466a27fdbc889ba31b94986cd267a399b23)), closes [#1550](https://github.com/Msgaihede/mtg-grimoire/issues/1550)
* keep a playtest library look open while a move from it is with the engine ([f9a2133](https://github.com/Msgaihede/mtg-grimoire/commit/f9a21339946891838f21c060e83eb9ac29c97bb3))
* keep a playtest library look open while a move from it is with the engine ([75ba88b](https://github.com/Msgaihede/mtg-grimoire/commit/75ba88b616c2f6f27cd934789f6262cbff1720de)), closes [#1590](https://github.com/Msgaihede/mtg-grimoire/issues/1590)
* keep locked folders out of Pull from collection ([d10d8f3](https://github.com/Msgaihede/mtg-grimoire/commit/d10d8f39d9ae47d2c1625a14fb54d7c6baba3bbd))
* keep locked folders out of Pull from collection ([7bd4f61](https://github.com/Msgaihede/mtg-grimoire/commit/7bd4f61e186523a68d2882179f85ceba270eea08)), closes [#1541](https://github.com/Msgaihede/mtg-grimoire/issues/1541)
* **light:** header back arrows go up instead of pushing a new entry ([07faa92](https://github.com/Msgaihede/mtg-grimoire/commit/07faa92a812c1a8f54c09de966a96aba371112f0))
* **light:** header back arrows go up instead of pushing a new entry ([c8d37e3](https://github.com/Msgaihede/mtg-grimoire/commit/c8d37e330632fea5630cb8beb58aaa71222715b1)), closes [#1597](https://github.com/Msgaihede/mtg-grimoire/issues/1597)
* **light:** offer Import/Export on the phone's empty collection states ([c6f06b3](https://github.com/Msgaihede/mtg-grimoire/commit/c6f06b335a30186bf82a51235265511129b41486))
* **light:** offer Import/Export on the phone's empty collection states ([9b40fdc](https://github.com/Msgaihede/mtg-grimoire/commit/9b40fdc2682676130bd16d070cdf064a20e28461)), closes [#1598](https://github.com/Msgaihede/mtg-grimoire/issues/1598)
* **light:** three phone sheet bugs — prompt Back step, refused swipe, folded group count ([e6ee29f](https://github.com/Msgaihede/mtg-grimoire/commit/e6ee29f374e1cac04415114c4680bf364ae5c900))
* **light:** three phone sheet bugs — prompt Back step, refused swipe, folded group count ([7bedc8f](https://github.com/Msgaihede/mtg-grimoire/commit/7bedc8f3bb70e594452f3dac6467dd76129e7961)), closes [#1599](https://github.com/Msgaihede/mtg-grimoire/issues/1599)
* **menu:** bound and scroll tall menu panels, and keep an open submenu open on click ([cfc76d1](https://github.com/Msgaihede/mtg-grimoire/commit/cfc76d19f62b11cb894f59fb5fba1094b5b9815f)), closes [#1572](https://github.com/Msgaihede/mtg-grimoire/issues/1572)
* **menu:** bound and scroll tall menu panels, keep an open submenu open on click ([f25db8b](https://github.com/Msgaihede/mtg-grimoire/commit/f25db8b1d8a2492cafb76d0acea718889d50e8c5))
* narrow the modal's deck-custody check to owned rows ([c198edd](https://github.com/Msgaihede/mtg-grimoire/commit/c198edd6ec5d56cae421138d2512ca08fb06bb3d))
* **notes:** draw no blank-line marker or empty list item on a note ([35f5fd4](https://github.com/Msgaihede/mtg-grimoire/commit/35f5fd406020279086bfe885c8a15b08b5775c3e))
* **notes:** draw no blank-line marker or empty list item on a note ([9461b1e](https://github.com/Msgaihede/mtg-grimoire/commit/9461b1e05bc8fa45ff466bc7b0276ec5682bc546)), closes [#1548](https://github.com/Msgaihede/mtg-grimoire/issues/1548)
* **play:** move phase.rs to 935f404a so Syphon Flesh makes its Zombies ([6688dd5](https://github.com/Msgaihede/mtg-grimoire/commit/6688dd560800ea9103c145dae4b10e0ed6728e17))
* **play:** move phase.rs to 935f404a so Syphon Flesh makes its Zombies ([dcdbeb2](https://github.com/Msgaihede/mtg-grimoire/commit/dcdbeb2e58b6fc563e969b4a5079963f975a7950)), closes [#1523](https://github.com/Msgaihede/mtg-grimoire/issues/1523)
* playtest no longer replaces a game or closes a lobby without asking ([e84de39](https://github.com/Msgaihede/mtg-grimoire/commit/e84de397fc8174111a3bc6324f206f90978fb5fa))
* playtest no longer replaces a game or closes a lobby without asking ([df80561](https://github.com/Msgaihede/mtg-grimoire/commit/df80561088100e1a1489b26e338dfdb2530dc0d0)), closes [#1592](https://github.com/Msgaihede/mtg-grimoire/issues/1592)
* **playtest:** give opponents' graveyards and exile the sandbox's moves ([16d26ab](https://github.com/Msgaihede/mtg-grimoire/commit/16d26ab73c473bef67d38825233d2333f0909f6a))
* **playtest:** give opponents' graveyards and exile the sandbox's moves ([9f4c549](https://github.com/Msgaihede/mtg-grimoire/commit/9f4c5493457eaa444f7fca9f0886636306359036)), closes [#1521](https://github.com/Msgaihede/mtg-grimoire/issues/1521)
* **playtest:** hold the opening hand while busy, and keep life changes from being lost ([90a4887](https://github.com/Msgaihede/mtg-grimoire/commit/90a4887f6ff177209b1350389215eeacc20ebfb4))
* **playtest:** hold the opening hand while busy, and keep life changes from being lost ([4e8ffc7](https://github.com/Msgaihede/mtg-grimoire/commit/4e8ffc73e1f9711c35c93dec2aff45ebbc9d571c)), closes [#1593](https://github.com/Msgaihede/mtg-grimoire/issues/1593)
* **playtest:** keep combat picks across a new view of the same declaration ([7a492b4](https://github.com/Msgaihede/mtg-grimoire/commit/7a492b4b995e4980c534e268342346041d77e0aa))
* **playtest:** keep combat picks across a new view of the same declaration ([73a0129](https://github.com/Msgaihede/mtg-grimoire/commit/73a012929058119273dc9939abaa18006bd3d7e3)), closes [#1591](https://github.com/Msgaihede/mtg-grimoire/issues/1591)
* **playtest:** name each new target of a retarget prompt ([2f2eded](https://github.com/Msgaihede/mtg-grimoire/commit/2f2ededeea95b2ec2bd1c6b48c0194bf5fd94d99))
* **playtest:** name each new target of a retarget prompt ([#1520](https://github.com/Msgaihede/mtg-grimoire/issues/1520)) ([8a47000](https://github.com/Msgaihede/mtg-grimoire/commit/8a4700000e0087bc2120fb9ddf0c6f208b5ee57b))
* **playtest:** take sandbox edits whenever the reader plays or declares ([ce644a5](https://github.com/Msgaihede/mtg-grimoire/commit/ce644a5ebfac654d6ea7203a7ff70f4a61f8321b))
* **playtest:** take sandbox edits whenever the reader plays or declares ([12c59a9](https://github.com/Msgaihede/mtg-grimoire/commit/12c59a9909cde591d10bef12c195efb087b61926)), closes [#1522](https://github.com/Msgaihede/mtg-grimoire/issues/1522)
* **quick-search:** name-first collection read, keep panel open on presses, forget stale Ctrl+K origin ([fb336fe](https://github.com/Msgaihede/mtg-grimoire/commit/fb336fe23bb0801e279e9c68668b84cf0c801f38))
* **quick-search:** name-first collection read, keep panel open on presses, forget stale Ctrl+K origin ([d77f715](https://github.com/Msgaihede/mtg-grimoire/commit/d77f715d1c2eeabc877c83fb22f27e9abd26aa46))
* **scanner:** a hand-added tray row offers only its printing's finishes ([2aa409e](https://github.com/Msgaihede/mtg-grimoire/commit/2aa409eb79fea176f0b4fd5db162c232eb995d58))
* **scanner:** a hand-added tray row offers only its printing's finishes ([174c9d5](https://github.com/Msgaihede/mtg-grimoire/commit/174c9d50c16ae2f90c3a681e46506c6679ff3fcc)), closes [#1557](https://github.com/Msgaihede/mtg-grimoire/issues/1557)
* **scanner:** Camera menu compares a press against the open camera ([791c492](https://github.com/Msgaihede/mtg-grimoire/commit/791c49285715dbaa36ba9e69889beebba14a8dd6))
* **scanner:** Camera menu compares a press against the open camera ([3aabe1b](https://github.com/Msgaihede/mtg-grimoire/commit/3aabe1bbd5a49b5049ab247e40987c39e2436cb0)), closes [#1554](https://github.com/Msgaihede/mtg-grimoire/issues/1554)
* **scanner:** ctrl+wheel zooms the tray's cards, on the page and in the pack opener ([d3b304b](https://github.com/Msgaihede/mtg-grimoire/commit/d3b304bca67060ca8385189f6561e5008a47f872))
* **scanner:** ctrl+wheel zooms the tray's cards, on the page and in the pack opener ([6877c79](https://github.com/Msgaihede/mtg-grimoire/commit/6877c794c70a1d94f4dcbc4828852635f6de015f)), closes [#1525](https://github.com/Msgaihede/mtg-grimoire/issues/1525)
* **scanner:** find the card, not the box it lies in ([#1667](https://github.com/Msgaihede/mtg-grimoire/issues/1667)) ([fcc172e](https://github.com/Msgaihede/mtg-grimoire/commit/fcc172ec0f085c5ced9a756ba29c2a7c74fcff34)), closes [#1526](https://github.com/Msgaihede/mtg-grimoire/issues/1526)
* **scanner:** keep the standing card across a missed detection ([f9b0078](https://github.com/Msgaihede/mtg-grimoire/commit/f9b00785142950c16a6c9af95af5d6bb8547a298))
* **scanner:** keep the standing card across a missed detection ([7dac3a9](https://github.com/Msgaihede/mtg-grimoire/commit/7dac3a9573384c84caee69efd3672bb02cc9ee7f)), closes [#1558](https://github.com/Msgaihede/mtg-grimoire/issues/1558)
* **scanner:** no "Added to scanned cards" popup or confetti on Start for an old card ([4598473](https://github.com/Msgaihede/mtg-grimoire/commit/459847356c9c15d41640bd3494970ce63a1cb6f1))
* **scanner:** no "Added to scanned cards" popup or confetti on Start for an old card ([ce490c1](https://github.com/Msgaihede/mtg-grimoire/commit/ce490c163c525f53b7adf610a1e9e41bc17b9090)), closes [#1555](https://github.com/Msgaihede/mtg-grimoire/issues/1555)
* **scanner:** send a Released date once it is whole, not per keystroke ([f728cd7](https://github.com/Msgaihede/mtg-grimoire/commit/f728cd7400ccfd600cf6ab274183579a916a6aa5))
* **scanner:** send a Released date once it is whole, not per keystroke ([b361cb0](https://github.com/Msgaihede/mtg-grimoire/commit/b361cb06afe2dd69d66f6c5591966dbcb3afbe37)), closes [#1556](https://github.com/Msgaihede/mtg-grimoire/issues/1556)
* **search:** keep the keyword when a tag suggestion fills a group, and splice a chip's terms before collapsing spaces ([a11af90](https://github.com/Msgaihede/mtg-grimoire/commit/a11af90bfc184a87d3f39c424f7140f7c3cc7a81))
* **search:** keep the keyword when a tag suggestion fills a group, and splice a chip's terms before collapsing spaces ([68f0079](https://github.com/Msgaihede/mtg-grimoire/commit/68f00790653e31b4515479f90cacfb11b5f9e61d)), closes [#1565](https://github.com/Msgaihede/mtg-grimoire/issues/1565)
* **search:** put picked tags down and flush the box on the set hand-off ([6a79b44](https://github.com/Msgaihede/mtg-grimoire/commit/6a79b447edf66290495e6ab3e505b563dbcf9230))
* **search:** put picked tags down and flush the box on the set hand-off ([66d9785](https://github.com/Msgaihede/mtg-grimoire/commit/66d9785fe7c23c14c297c51835a70f40837a0eab)), closes [#1562](https://github.com/Msgaihede/mtg-grimoire/issues/1562)
* **search:** read full colour names in c: and id: as colour terms ([8d95048](https://github.com/Msgaihede/mtg-grimoire/commit/8d95048370d4f033c71c0beaa0e19ce3794273e2))
* **search:** read full colour names in c: and id: as colour terms ([dd855dd](https://github.com/Msgaihede/mtg-grimoire/commit/dd855dd73dbb260760ddbb78589f925f030f4ade)), closes [#1564](https://github.com/Msgaihede/mtg-grimoire/issues/1564)
* **search:** step the price sliders by price on the arrow keys ([9aebee3](https://github.com/Msgaihede/mtg-grimoire/commit/9aebee395efc3793645f70c4d57f0a22f1fa4a27))
* **search:** step the price sliders by price on the arrow keys ([375b65a](https://github.com/Msgaihede/mtg-grimoire/commit/375b65a47f6ae60286fa397f044e5ee255d7ec2b)), closes [#1573](https://github.com/Msgaihede/mtg-grimoire/issues/1573)
* **settings:** stop Settings › Sync showing stale messages ([1b6b14a](https://github.com/Msgaihede/mtg-grimoire/commit/1b6b14a5c4fbf94b653bfda1f404e553df9ade5d))
* **settings:** stop Settings › Sync showing stale messages ([312245b](https://github.com/Msgaihede/mtg-grimoire/commit/312245b41e09c2161958a6f1c513f858d28484d2)), closes [#1595](https://github.com/Msgaihede/mtg-grimoire/issues/1595)
* **share:** keep a shared binder's ticks on their cards across a re-check ([7addfe7](https://github.com/Msgaihede/mtg-grimoire/commit/7addfe71b249a1b4e339736536d958f60d7bb96f))
* **share:** keep a shared binder's ticks on their cards across a re-check ([6c374b9](https://github.com/Msgaihede/mtg-grimoire/commit/6c374b92ef00d3688c9bba2cda863dadb27bfb6b)), closes [#1578](https://github.com/Msgaihede/mtg-grimoire/issues/1578)
* **shortcuts:** match letter chords on their physical key under non-Latin layouts ([5b0a329](https://github.com/Msgaihede/mtg-grimoire/commit/5b0a32981cd233dd886e7303b90d362ddeaff8b8))
* **shortcuts:** match letter chords on their physical key under non-Latin layouts ([2a61b3f](https://github.com/Msgaihede/mtg-grimoire/commit/2a61b3f506b7c5c070f327db381aa24ef80f6538)), closes [#1568](https://github.com/Msgaihede/mtg-grimoire/issues/1568)
* **sync:** resume an in-flight pairing when the Sync panel remounts ([92caa27](https://github.com/Msgaihede/mtg-grimoire/commit/92caa27b0ebb66706d27a1cc760577c814beb2af))
* **sync:** resume an in-flight pairing when the Sync panel remounts ([4f9021c](https://github.com/Msgaihede/mtg-grimoire/commit/4f9021cec4bfd5b0a066bfb43139116f6d8c18de)), closes [#1594](https://github.com/Msgaihede/mtg-grimoire/issues/1594)
* **transfer:** keep collector numbers behind their set and stop a stray CSV quote swallowing rows ([5b52fd7](https://github.com/Msgaihede/mtg-grimoire/commit/5b52fd73f07a8511f1385fb08f499089b1d64674))
* **transfer:** keep collector numbers behind their set and stop a stray CSV quote swallowing rows ([abc070d](https://github.com/Msgaihede/mtg-grimoire/commit/abc070dbe835af9d0ad1ffe779a23c71a85ea65e)), closes [#1553](https://github.com/Msgaihede/mtg-grimoire/issues/1553)
* **ui:** a still Ctrl- or Shift-click no longer throws the card selection away ([dd6019c](https://github.com/Msgaihede/mtg-grimoire/commit/dd6019ca9d95df91810bd81a3d565b84022f2802))
* **ui:** a still Ctrl- or Shift-click no longer throws the card selection away ([fdb56f6](https://github.com/Msgaihede/mtg-grimoire/commit/fdb56f60f58dc00982a674001af3438d24b4e8a9)), closes [#1566](https://github.com/Msgaihede/mtg-grimoire/issues/1566)
* **ui:** drop the unused CollectionValue import ([707bb56](https://github.com/Msgaihede/mtg-grimoire/commit/707bb56292138ef34b48a8ccd9319590f8c1c652))
* **ui:** four small bugs in tooltips, dropdowns and dialogs ([2ac4cd5](https://github.com/Msgaihede/mtg-grimoire/commit/2ac4cd57c4044883df92f13f5774c59b8484e043))
* **ui:** four small bugs in tooltips, dropdowns and dialogs ([6134c0b](https://github.com/Msgaihede/mtg-grimoire/commit/6134c0b46efb6c61062a8f7fcd5e85430c6ef3d4)), closes [#1574](https://github.com/Msgaihede/mtg-grimoire/issues/1574)
* **ui:** give Escape to the layer on top in three places ([d8271b7](https://github.com/Msgaihede/mtg-grimoire/commit/d8271b7843787519404b64cdf0da1dab5e1a257e))
* **ui:** give Escape to the layer on top in three places ([#1542](https://github.com/Msgaihede/mtg-grimoire/issues/1542)) ([18ad31c](https://github.com/Msgaihede/mtg-grimoire/commit/18ad31c32044f6e414a867b85595018f51aa2990))
* **ui:** keep popups and name fields open on Alt+Tab and on presses inside a dropdown panel ([7d72698](https://github.com/Msgaihede/mtg-grimoire/commit/7d72698cadbd05861ffddc358815c82537c41b2c))
* **ui:** keep popups and name fields open on Alt+Tab and on presses inside a dropdown panel ([ccb9228](https://github.com/Msgaihede/mtg-grimoire/commit/ccb9228d002489b27fd73c9093cb64793da7d68a)), closes [#1571](https://github.com/Msgaihede/mtg-grimoire/issues/1571)
* **ui:** open the title bar's Settings buttons at their own panel ([bd5b3e4](https://github.com/Msgaihede/mtg-grimoire/commit/bd5b3e49418b028313dc443f3939e1cfe59c6b59))
* **ui:** open the title bar's Settings buttons at their own panel ([3978537](https://github.com/Msgaihede/mtg-grimoire/commit/39785379efcfe05db4462383f50991d7af93affe)), closes [#1596](https://github.com/Msgaihede/mtg-grimoire/issues/1596)
* **ui:** re-seed price and number boxes without React key ([eefc09f](https://github.com/Msgaihede/mtg-grimoire/commit/eefc09f4c580a2019f6194fc61c68807d3ab926d))
* **ui:** re-seed price and number boxes without React key ([449c5b1](https://github.com/Msgaihede/mtg-grimoire/commit/449c5b1020311484c3d4ca45332914d6bfd6a836)), closes [#1589](https://github.com/Msgaihede/mtg-grimoire/issues/1589)
* **ui:** reset stale error and refusal lines when their subject changes ([9acbad6](https://github.com/Msgaihede/mtg-grimoire/commit/9acbad66bb4bfc425b3918a49170fd5f23f794de))
* **ui:** reset stale error and refusal lines when their subject changes ([19f4d6a](https://github.com/Msgaihede/mtg-grimoire/commit/19f4d6af72fc93418a6d391a0ec25e842b498a45)), closes [#1543](https://github.com/Msgaihede/mtg-grimoire/issues/1543)
* **ui:** stop older stepper answers and list re-reads overwriting a newer press ([1990620](https://github.com/Msgaihede/mtg-grimoire/commit/199062059ad23382154554035a38cb01d663c3f0))
* **ui:** stop older stepper answers and list re-reads overwriting a newer press ([edc034b](https://github.com/Msgaihede/mtg-grimoire/commit/edc034bcc064f4b4f9c22061165a9905a06206e6)), closes [#1535](https://github.com/Msgaihede/mtg-grimoire/issues/1535)
* **ui:** stop the wheel stepping a focused quantity box and Ctrl+Shift+wheel zooming out ([fcc856d](https://github.com/Msgaihede/mtg-grimoire/commit/fcc856d44a2a3f290e14beb329e724fd77202d94))
* **ui:** stop the wheel stepping a focused quantity box and Ctrl+Shift+wheel zooming out ([d6609e9](https://github.com/Msgaihede/mtg-grimoire/commit/d6609e959ca95de73f0fbddd786e1f4adbb07f8b)), closes [#1569](https://github.com/Msgaihede/mtg-grimoire/issues/1569)
* **wishlist:** key a wall tile by its wish, not the printing it is drawn as ([a133b33](https://github.com/Msgaihede/mtg-grimoire/commit/a133b333517b16f1ce6849cdca1fe27d28193562))
* **wishlist:** key a wall tile by its wish, not the printing it is drawn as ([84dcf01](https://github.com/Msgaihede/mtg-grimoire/commit/84dcf01d5836ef07d48031bcf87b264cf88446f7)), closes [#1577](https://github.com/Msgaihede/mtg-grimoire/issues/1577)

## [0.67.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.66.0...v0.67.0) (2026-11-03)


### Features

* **collection:** a bulk price for cards under the collection's minimum ([90909e4](https://github.com/Msgaihede/mtg-grimoire/commit/90909e40256a366eded11cdcef3db5151af7ec2d))
* **collection:** a bulk price for cards under the collection's minimum ([a733e6b](https://github.com/Msgaihede/mtg-grimoire/commit/a733e6b09385a4d92fc211e67654a767685b9b90))
* **draft:** set symbols fill the set wall's tiles ([ce1add9](https://github.com/Msgaihede/mtg-grimoire/commit/ce1add9d69a9e3ef7d2a86065db6769e5af68814))
* **draft:** set symbols fill the set wall's tiles ([0743ed1](https://github.com/Msgaihede/mtg-grimoire/commit/0743ed151166317aa3a7df3fec59d41498d3483d)), closes [#1497](https://github.com/Msgaihede/mtg-grimoire/issues/1497)
* **draft:** side-by-side pool, costs in the tray, and deck stats ([#1516](https://github.com/Msgaihede/mtg-grimoire/issues/1516)) ([938f71c](https://github.com/Msgaihede/mtg-grimoire/commit/938f71c7f832839815d26830b22093db8a624d07)), closes [#1499](https://github.com/Msgaihede/mtg-grimoire/issues/1499) [#1498](https://github.com/Msgaihede/mtg-grimoire/issues/1498)
* **nav:** re-pressing the open view's rail entry returns to its root ([600bff7](https://github.com/Msgaihede/mtg-grimoire/commit/600bff7d2b3eed4f6766e0a53976b7f485b64de5))
* **nav:** re-pressing the open view's rail entry returns to its root ([55a3336](https://github.com/Msgaihede/mtg-grimoire/commit/55a33367c3b4bfd3676cde654307ae2d42f1cd0c)), closes [#1507](https://github.com/Msgaihede/mtg-grimoire/issues/1507)
* **packs:** a bulk price for cards under the minimum in Open Packs ([e255647](https://github.com/Msgaihede/mtg-grimoire/commit/e255647f8b86fb11a4a859170416d8508dc84cb6))
* **packs:** a bulk price for cards under the minimum in Open Packs ([168e42a](https://github.com/Msgaihede/mtg-grimoire/commit/168e42abd983bc97814a9a3404a66dd0516b4882)), closes [#1477](https://github.com/Msgaihede/mtg-grimoire/issues/1477)
* **packs:** picking a product opens one at once ([6ba7f87](https://github.com/Msgaihede/mtg-grimoire/commit/6ba7f87d11a3d5c884bd9867fc14d2778cf772f8))
* **packs:** picking a product opens one at once ([44e0807](https://github.com/Msgaihede/mtg-grimoire/commit/44e0807f17c3c23072495700464f6a9e46d32061)), closes [#1496](https://github.com/Msgaihede/mtg-grimoire/issues/1496)
* **packs:** reset the session's tally in Open Packs ([256478b](https://github.com/Msgaihede/mtg-grimoire/commit/256478b41bc69e81dd46620e6e96f8a078c3a62a))
* **packs:** reset the session's tally in Open Packs ([dbbe46f](https://github.com/Msgaihede/mtg-grimoire/commit/dbbe46f5688c6007b67af6683395f0b7d0158fb6)), closes [#1503](https://github.com/Msgaihede/mtg-grimoire/issues/1503)
* **packs:** the reduced price is every figure on Open Packs ([8ee5097](https://github.com/Msgaihede/mtg-grimoire/commit/8ee5097e98d640ffc660379e379d8cf9a559a103))
* **packs:** the reduced price is every figure on Open Packs ([963cc5a](https://github.com/Msgaihede/mtg-grimoire/commit/963cc5ad34dfe55cbb68164373bac81c55787cb0)), closes [#1502](https://github.com/Msgaihede/mtg-grimoire/issues/1502)
* **scanner:** Pack opener mode — full-window camera, floating bar, tray drawer ([71c2394](https://github.com/Msgaihede/mtg-grimoire/commit/71c2394e5825c97535a31ae67ea749743bd9d93a))
* **scanner:** Pack opener mode — full-window camera, floating bar, tray drawer ([56416f2](https://github.com/Msgaihede/mtg-grimoire/commit/56416f21b09074f05d802ddfc76b1a077229b58e)), closes [#1504](https://github.com/Msgaihede/mtg-grimoire/issues/1504)


### Bug Fixes

* **collection:** drag every picked card onto a folder, not just the grabbed one ([55ddaf5](https://github.com/Msgaihede/mtg-grimoire/commit/55ddaf52998ed80bcfd9af953cb744b7c2887435))
* **collection:** drag every picked card onto a folder, not just the grabbed one ([fe806c7](https://github.com/Msgaihede/mtg-grimoire/commit/fe806c7cd76377c28fe60b25f1ae40c817411687)), closes [#1501](https://github.com/Msgaihede/mtg-grimoire/issues/1501)
* **decks:** every removal from a deck files its copies into Recently removed ([05c522f](https://github.com/Msgaihede/mtg-grimoire/commit/05c522f047892a81d670988401849b337f4d8ebe))
* **decks:** every removal from a deck files its copies into Recently removed ([a67c1a5](https://github.com/Msgaihede/mtg-grimoire/commit/a67c1a52d65b43118e8798c34c265a2fd8163492)), closes [#1494](https://github.com/Msgaihede/mtg-grimoire/issues/1494)
* **scanner:** a quantity of zero removes the tray row ([2d10cd8](https://github.com/Msgaihede/mtg-grimoire/commit/2d10cd8e926a3aa099d7ee8179909eaafcdd09fe))
* **scanner:** a quantity of zero removes the tray row ([df895dd](https://github.com/Msgaihede/mtg-grimoire/commit/df895ddbb0247c39688c484f6ad53fc24c3ad801)), closes [#1500](https://github.com/Msgaihede/mtg-grimoire/issues/1500)

## [0.66.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.65.0...v0.66.0) (2026-11-02)


### Features

* **draft:** choose deck or sideboard for each pick ([d7d5f1f](https://github.com/Msgaihede/mtg-grimoire/commit/d7d5f1f398384b264850e18fee70e4e1a8bbeb09))
* **draft:** choose deck or sideboard for each pick ([#1471](https://github.com/Msgaihede/mtg-grimoire/issues/1471)) ([e78cb85](https://github.com/Msgaihede/mtg-grimoire/commit/e78cb858a3bb14078039ab0ac21fec652b8ff737))
* **draft:** compact side-tray view for the pick screen's pool ([969c48f](https://github.com/Msgaihede/mtg-grimoire/commit/969c48f6e1f96e7153c6b58b7de7784da10226f8))
* **draft:** compact side-tray view for the pick screen's pool ([046074e](https://github.com/Msgaihede/mtg-grimoire/commit/046074e35ce1415b993f11c12f6ae643eb051c4b)), closes [#1474](https://github.com/Msgaihede/mtg-grimoire/issues/1474)
* **draft:** keep an unsaved draft deck apart from the reader's decks until Save ([91ccfa0](https://github.com/Msgaihede/mtg-grimoire/commit/91ccfa07ee5cb2577f09fb3a1a2da12c65f42eaf))
* **draft:** keep an unsaved draft deck apart from the reader's decks until Save ([63db53e](https://github.com/Msgaihede/mtg-grimoire/commit/63db53e4205e6804bb0e3c84e9eeb469272460f9)), closes [#1467](https://github.com/Msgaihede/mtg-grimoire/issues/1467)
* **draft:** pick a card with a double-click ([a4c3b5d](https://github.com/Msgaihede/mtg-grimoire/commit/a4c3b5d1068a9e6a3e7455a600fae599d9652870))
* **draft:** pick a card with a double-click ([#1469](https://github.com/Msgaihede/mtg-grimoire/issues/1469)) ([da9a6d9](https://github.com/Msgaihede/mtg-grimoire/commit/da9a6d99f1c165efea2116d72805ccdb0a282664))
* **draft:** rejoin an in-progress pod draft after leaving the page ([00646d0](https://github.com/Msgaihede/mtg-grimoire/commit/00646d008587e62c5b83ee844cf0d6881e2cc1b4))
* **draft:** rejoin an in-progress pod draft after leaving the page ([de14035](https://github.com/Msgaihede/mtg-grimoire/commit/de14035aeb80bb54b387ef289ae525164935cc62)), closes [#1468](https://github.com/Msgaihede/mtg-grimoire/issues/1468)
* **draft:** remove the Card size slider from the pick screen ([54400dc](https://github.com/Msgaihede/mtg-grimoire/commit/54400dc8ddd2857f8565b5e16d04f041012e0992))
* **draft:** remove the Card size slider from the pick screen ([6978fde](https://github.com/Msgaihede/mtg-grimoire/commit/6978fdec614a334a555dbcaa56bd0d2050665529)), closes [#1470](https://github.com/Msgaihede/mtg-grimoire/issues/1470)
* **draft:** show a large card preview on hover in the pick screen ([d6bf715](https://github.com/Msgaihede/mtg-grimoire/commit/d6bf7151b52792742df35daf6ae00d033e1b585d))
* **draft:** show a large card preview on hover in the pick screen ([3c6f79e](https://github.com/Msgaihede/mtg-grimoire/commit/3c6f79e8b77635987eaa6f543ea1a8e9093ed48d)), closes [#1472](https://github.com/Msgaihede/mtg-grimoire/issues/1472)
* **packs:** move the price controls to the right-hand column ([411c1d8](https://github.com/Msgaihede/mtg-grimoire/commit/411c1d8df098602996d76095db8197d086a5ec3e))
* **packs:** move the price controls to the right-hand column ([597787e](https://github.com/Msgaihede/mtg-grimoire/commit/597787e5822d7d3c015e3818fcf1e07cadb320f9)), closes [#1465](https://github.com/Msgaihede/mtg-grimoire/issues/1465)
* **packs:** price TCGplayer and Cardmarket together, picked in a searchable combobox ([3681d3e](https://github.com/Msgaihede/mtg-grimoire/commit/3681d3e9b17bc3f382f877749a91c7a70f4120d3))
* **packs:** price TCGplayer and Cardmarket together, picked in a searchable combobox ([c077ec0](https://github.com/Msgaihede/mtg-grimoire/commit/c077ec0db8184ed9daf1b4a5a9d144d8af2e907f)), closes [#1463](https://github.com/Msgaihede/mtg-grimoire/issues/1463)
* **packs:** search the product picker as a combobox ([af5645e](https://github.com/Msgaihede/mtg-grimoire/commit/af5645e382dc40ad161ffda8fdd88fc946167037))
* **packs:** search the product picker as a combobox ([#1464](https://github.com/Msgaihede/mtg-grimoire/issues/1464)) ([0512514](https://github.com/Msgaihede/mtg-grimoire/commit/051251432a1091933436e31346f713866916a3bd))
* **packs:** searchable set picker on the Open Packs set page ([5460adb](https://github.com/Msgaihede/mtg-grimoire/commit/5460adb1294157d950789034effd760b00bdfa97))
* **packs:** searchable set picker on the Open Packs set page ([5570ba9](https://github.com/Msgaihede/mtg-grimoire/commit/5570ba928128c26160f8e5369b9323720df72291)), closes [#1466](https://github.com/Msgaihede/mtg-grimoire/issues/1466)


### Bug Fixes

* **draft:** keep the empty pool's drop zone one card tall ([b2a771d](https://github.com/Msgaihede/mtg-grimoire/commit/b2a771d7a5395162b57eb203ca68433ce6832c5a))
* **draft:** keep the empty pool's drop zone one card tall ([2b4ca5d](https://github.com/Msgaihede/mtg-grimoire/commit/2b4ca5d61430749e15483065ba6be43cbdf34e0b)), closes [#1473](https://github.com/Msgaihede/mtg-grimoire/issues/1473)
* **draft:** name a draft deck by its id and uid so a reused id is never a draft deck ([69449c1](https://github.com/Msgaihede/mtg-grimoire/commit/69449c1e2fbbedbb158445b6c16c76bd45f59f36))
* **draft:** name a draft deck by its id and uid so a reused id is never a draft deck ([5bfd8b3](https://github.com/Msgaihede/mtg-grimoire/commit/5bfd8b36f77b4da6d648199e821a4f4141fe89c0)), closes [#1467](https://github.com/Msgaihede/mtg-grimoire/issues/1467)
* **packs:** draw opened cards with the shared CardTile and its chin ([ee4ffb0](https://github.com/Msgaihede/mtg-grimoire/commit/ee4ffb06ba14d847f585ba2915fa3095650a04b5))
* **packs:** draw opened cards with the shared CardTile and its chin ([d89cff2](https://github.com/Msgaihede/mtg-grimoire/commit/d89cff2c4950f00e30cb042f13710193e066a97a)), closes [#1462](https://github.com/Msgaihede/mtg-grimoire/issues/1462)

## [0.65.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.64.0...v0.65.0) (2026-11-02)


### Features

* **cards:** mark an unreleased printing with a red icon in the card chin ([4717da2](https://github.com/Msgaihede/mtg-grimoire/commit/4717da28b1a5e0ad952cd960d6d7aa2c3c855efc))
* **cards:** mark an unreleased printing with a red icon in the card chin ([574776e](https://github.com/Msgaihede/mtg-grimoire/commit/574776e2af04f592883fae142ebbaf882a9a6bb5)), closes [#1458](https://github.com/Msgaihede/mtg-grimoire/issues/1458)
* **collection:** add a reduced price from a sell percentage and minimum value ([#1457](https://github.com/Msgaihede/mtg-grimoire/issues/1457)) ([c3d374f](https://github.com/Msgaihede/mtg-grimoire/commit/c3d374f33543b11abe90f6d86a78d23420171e9d))
* **draft:** divide the set wall by release year ([f1e8ee1](https://github.com/Msgaihede/mtg-grimoire/commit/f1e8ee1ef0614cdcc761ba50f60e31a2509c9af2))
* **draft:** divide the set wall by release year ([049f78c](https://github.com/Msgaihede/mtg-grimoire/commit/049f78ce313c4746100e5368993f240902b35898)), closes [#1456](https://github.com/Msgaihede/mtg-grimoire/issues/1456)
* **draft:** price Open Packs at several marketplaces, lowest wins ([1b3503f](https://github.com/Msgaihede/mtg-grimoire/commit/1b3503f08f668af1aa524b901bce57b4b200408b))
* **draft:** price Open Packs at several marketplaces, lowest wins ([934501d](https://github.com/Msgaihede/mtg-grimoire/commit/934501d8836e73c13827bcb9c823aa80ff8f7ebf)), closes [#1446](https://github.com/Msgaihede/mtg-grimoire/issues/1446)
* **packs:** a sell percentage and minimum of Open Packs' own ([#1461](https://github.com/Msgaihede/mtg-grimoire/issues/1461)) ([35fc211](https://github.com/Msgaihede/mtg-grimoire/commit/35fc2115daa2523cf521550ff741499a432335c3))
* **packs:** show the simulated distribution as percentages, not counts ([a7b27a3](https://github.com/Msgaihede/mtg-grimoire/commit/a7b27a3c68133e3f3e767a09534b5e2a360a0792))
* **packs:** show the simulated distribution as percentages, not counts ([3db4972](https://github.com/Msgaihede/mtg-grimoire/commit/3db49727b5aaebab201fe5df49b6bbf53e598ada)), closes [#1451](https://github.com/Msgaihede/mtg-grimoire/issues/1451)
* **scanner:** retrain the Neural models (2026-11) ([05a8a1d](https://github.com/Msgaihede/mtg-grimoire/commit/05a8a1d3df394433c45e719dca31c3df6793ce84))
* **scanner:** retrain the Neural models (2026-11) ([53f372b](https://github.com/Msgaihede/mtg-grimoire/commit/53f372b6e45b2a4cbdb163231d14b1e87edb1a10))


### Bug Fixes

* **playtest:** the attacker divides its combat damage among its blockers ([640a387](https://github.com/Msgaihede/mtg-grimoire/commit/640a387a22848cfa89fd972628e618775d756ce1))
* **playtest:** the attacker divides its combat damage among its blockers ([7afc06a](https://github.com/Msgaihede/mtg-grimoire/commit/7afc06aab34c66f518b27e5b6bcde051281818d8)), closes [#1448](https://github.com/Msgaihede/mtg-grimoire/issues/1448)

## [0.64.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.63.0...v0.64.0) (2026-10-31)


### Features

* cards and Scryfall tags in the read graph; whole-graph checks ([5890d81](https://github.com/Msgaihede/mtg-grimoire/commit/5890d8184f4c77fc84413985b353249533a82d5f))
* collection, wishlist and entry-tag fields in the read graph (WIP) ([08a4a99](https://github.com/Msgaihede/mtg-grimoire/commit/08a4a99901a3eadfefb362c651ab5f0347675c93))
* complete the catalogue — actions, host hooks, prompt rules, contract ([1e539e4](https://github.com/Msgaihede/mtg-grimoire/commit/1e539e4bea97dfab01217789141a2850d274a23f))
* custom home widgets — stored definitions, the custom kind and the Custom widgets dialog ([32dd3cb](https://github.com/Msgaihede/mtg-grimoire/commit/32dd3cbee26828a3f0d94a0ec8439384e3159e0b))
* custom home widgets — the page side ([84ac9c3](https://github.com/Msgaihede/mtg-grimoire/commit/84ac9c3c6b324253c8a7dd109d5a3170752e6a02))
* custom home widgets — the stored table and the MCP tools ([88efee1](https://github.com/Msgaihede/mtg-grimoire/commit/88efee1a5255ce78f0afe5d65a151f8f26c80ba5))
* custom widgets' settings fill their query's variables ([d6a38e7](https://github.com/Msgaihede/mtg-grimoire/commit/d6a38e7a97add8fc8a3b2d880ce240c3732a0e6e))
* custom widgets' settings fill their query's variables ([22fd9c2](https://github.com/Msgaihede/mtg-grimoire/commit/22fd9c2196c3dc58cd3e9c0c51235d2b43a0aeac))
* custom widgets' settings in the card's settings popover ([44f3868](https://github.com/Msgaihede/mtg-grimoire/commit/44f386837e5f40ab5d72dc166406076633654e77))
* custom widgets' settings in the card's settings popover ([9560b01](https://github.com/Msgaihede/mtg-grimoire/commit/9560b01fb846b6040fa852efed2c3204c76a4d75))
* deck fields in the read graph (WIP) ([c527e08](https://github.com/Msgaihede/mtg-grimoire/commit/c527e0834ac58bbd7d57e7fa6faf248419249358))
* **draft:** pick a card by dragging it onto the pool ([e723cf3](https://github.com/Msgaihede/mtg-grimoire/commit/e723cf3867f52f7903ee262d6bbe72de58ecdcfb))
* **draft:** pick a card by dragging it onto the pool ([6bfb455](https://github.com/Msgaihede/mtg-grimoire/commit/6bfb45549d74da2ff576392080a264d1788c58db)), closes [#1434](https://github.com/Msgaihede/mtg-grimoire/issues/1434)
* **draft:** sort the pick screen's pack by rarity by default ([cef2e8a](https://github.com/Msgaihede/mtg-grimoire/commit/cef2e8af5684df745a3aafef16661b0c0a12a4e1))
* **draft:** sort the pick screen's pack by rarity by default ([691294d](https://github.com/Msgaihede/mtg-grimoire/commit/691294d2de578cb1206abf396df5bd608dc3d1bf)), closes [#1432](https://github.com/Msgaihede/mtg-grimoire/issues/1432)
* drive the Draft & Packs set walls from MTGJSON, refreshed with the card sync ([0c5c33a](https://github.com/Msgaihede/mtg-grimoire/commit/0c5c33a6101479ac3c28ae9a1891b5ecad907b4c))
* drive the Draft & Packs set walls from MTGJSON, refreshed with the card sync ([0025a8f](https://github.com/Msgaihede/mtg-grimoire/commit/0025a8f44cd58cd2750915d2c08a7e90da046d25))
* **graph:** a read-only GraphQL graph over the reader's data, in Rust, with MCP tools ([db2e83f](https://github.com/Msgaihede/mtg-grimoire/commit/db2e83ff5b39cf352c0eb0f97a1df6d71bc0e56c))
* **graph:** groundwork for the full port — filters, enums, roots in answers ([1b72b71](https://github.com/Msgaihede/mtg-grimoire/commit/1b72b7127b42565d58c8956c81ca4ac05bc43344))
* **graph:** port cards and Scryfall tags ([b306828](https://github.com/Msgaihede/mtg-grimoire/commit/b306828f2743ec70603237e135d7c4bb96d503ef))
* **graph:** port collection, wishlist and entry tags ([409fa96](https://github.com/Msgaihede/mtg-grimoire/commit/409fa9615950e0dac15ca96163c90a7c143408ac))
* **graph:** port home, app, prefs and scanner ([c15db36](https://github.com/Msgaihede/mtg-grimoire/commit/c15db368df28a0524b7858db92b9629e5a5ac3e3))
* **graph:** port the decks domain ([3a308e3](https://github.com/Msgaihede/mtg-grimoire/commit/3a308e36c8f0ce19afeeeb7f46ea45bc4f5c7232))
* **graph:** the whole graph in Rust; the page drops GraphQL; MCP graph tools ([99a2b20](https://github.com/Msgaihede/mtg-grimoire/commit/99a2b2058c05e376c8f9f225ce60657f790999dc))
* home-page fields in the read graph (WIP) ([d4ae6d1](https://github.com/Msgaihede/mtg-grimoire/commit/d4ae6d174500351fc704b7abe50c66de0c5a2695))
* **integrations:** intents — the inbox, consumer tokens, the read overlay and the device's applier ([#1422](https://github.com/Msgaihede/mtg-grimoire/issues/1422)) ([d78a20e](https://github.com/Msgaihede/mtg-grimoire/commit/d78a20eda6b07aad2a0b334f20e2d737c1d3e17c))
* **integrations:** local MCP server in the desktop ([0d28c13](https://github.com/Msgaihede/mtg-grimoire/commit/0d28c132c84664e976ffb021063aabbb401a20f0))
* **integrations:** local MCP server in the desktop ([29ac78b](https://github.com/Msgaihede/mtg-grimoire/commit/29ac78bab407e7e5e3b422b11953b6a18185ef9c))
* json-render component catalogue for generated widgets ([b2e266b](https://github.com/Msgaihede/mtg-grimoire/commit/b2e266b43027a7b76f3aedaccd67206bd979cce4))
* json-render component catalogue for generated widgets ([1336fa5](https://github.com/Msgaihede/mtg-grimoire/commit/1336fa58d96d3d7b26434975894136dd152ad39f))
* map the app's other widget-worthy components into the catalogue ([083723a](https://github.com/Msgaihede/mtg-grimoire/commit/083723abba8d4273e1b3eb8477ed4e98d38dc35d))
* map the widgets' own settings controls into the catalogue ([12a8ea7](https://github.com/Msgaihede/mtg-grimoire/commit/12a8ea7edd7a34e8281f2bf6929dec87e4b32a47))
* MCP tools for writing custom widgets ([a650925](https://github.com/Msgaihede/mtg-grimoire/commit/a65092509a2088f3bf0961181f38e5cc659a9633))
* MCP tools for writing custom widgets ([b917005](https://github.com/Msgaihede/mtg-grimoire/commit/b917005ce18518df5c965719c5fbaf74c9be8ae0))
* **mcp:** one-click Claude Desktop install as an MCP Bundle ([91c4ea8](https://github.com/Msgaihede/mtg-grimoire/commit/91c4ea8cfa5d641d002609c3bf27dcd4abbea713))
* **mcp:** set-up for more AI clients, and a one-click Claude Desktop install ([90b1ccf](https://github.com/Msgaihede/mtg-grimoire/commit/90b1ccfe681e367e1a0a1fe802802cbda97e8111))
* **mcp:** ship skills as MCP prompts and retire the collection writes ([d96ebde](https://github.com/Msgaihede/mtg-grimoire/commit/d96ebde1c0551bb77f373d0e4eab5fb92d56b375))
* **mcp:** ship skills as MCP prompts and retire the collection writes ([fda1c03](https://github.com/Msgaihede/mtg-grimoire/commit/fda1c03f8ff62aafcee68844ad19e0c8e6489dec))
* read graph in Rust — grimoire-graph spike, desktop only ([8b9413b](https://github.com/Msgaihede/mtg-grimoire/commit/8b9413b2724d21c97e379ca83fd208faa6d726a0))
* read-only GraphQL core over the ipc mirror (WIP) ([a8da83d](https://github.com/Msgaihede/mtg-grimoire/commit/a8da83dd382fb7f0738f291ef665d409ee2bda23))
* **settings:** MCP setup for Codex, Gemini, Antigravity and ChatGPT ([edf015d](https://github.com/Msgaihede/mtg-grimoire/commit/edf015daba95562680ae01aaeb586415ad8b14c2))
* show device sync's catch-up on the mana line and status line ([d99e9cd](https://github.com/Msgaihede/mtg-grimoire/commit/d99e9cddfe1edd6ce817f1670d001e978ec31b61))
* show device sync's catch-up on the mana line and status line ([3b4927a](https://github.com/Msgaihede/mtg-grimoire/commit/3b4927adeed18a069cce6261000887831c853105)), closes [#1428](https://github.com/Msgaihede/mtg-grimoire/issues/1428)
* **trade:** trade online with another reader over a lobby code ([84c0a5f](https://github.com/Msgaihede/mtg-grimoire/commit/84c0a5f0e34a549bee8d97bb0f2ff769a5a968a0))
* **trade:** trade online with another reader over a lobby code ([b2b343e](https://github.com/Msgaihede/mtg-grimoire/commit/b2b343eadaf9c800626622c71586085153291b16))


### Bug Fixes

* **draft:** ctrl+wheel zooms the draft's cards like every other wall ([d832819](https://github.com/Msgaihede/mtg-grimoire/commit/d8328199023066d7bd1f2af5234e7bb8ee07c94e))
* **draft:** ctrl+wheel zooms the draft's cards like every other wall ([4b7b7da](https://github.com/Msgaihede/mtg-grimoire/commit/4b7b7da421a025c90f4587d1ed884754e821d359)), closes [#1433](https://github.com/Msgaihede/mtg-grimoire/issues/1433)
* keep Prettier off the generated GraphQL schema ([06dd3d3](https://github.com/Msgaihede/mtg-grimoire/commit/06dd3d3f9813127fa56c344cbcf492da8297b1e4))
* offer a hand card's cycling in playtesting ([acb46aa](https://github.com/Msgaihede/mtg-grimoire/commit/acb46aa8ecfed8bbd95e8b2611b687397743c99f))
* offer a hand card's cycling in playtesting ([fb8156e](https://github.com/Msgaihede/mtg-grimoire/commit/fb8156ef0798df8807a45afc421e96371e198976)), closes [#1431](https://github.com/Msgaihede/mtg-grimoire/issues/1431)
* run zod jitless so the catalogue never probes for eval ([81a348a](https://github.com/Msgaihede/mtg-grimoire/commit/81a348ad86bf5e588c44ede826cc44d159dfbf73))
* **settings:** offer only MCP clients that can reach 127.0.0.1 ([79662e7](https://github.com/Msgaihede/mtg-grimoire/commit/79662e7087fb3f2e2947855b3c2ee69b4b32ce41))

## [0.63.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.62.0...v0.63.0) (2026-10-29)


### Features

* **desktop:** Draft & Packs host commands, MTGJSON cache, lobby client ([defbe6d](https://github.com/Msgaihede/mtg-grimoire/commit/defbe6df4979096b87404dc2da728bab3824be3b))
* **draft:** Commander and Winston drafts in the page; draft deck story ([5bd5df7](https://github.com/Msgaihede/mtg-grimoire/commit/5bd5df7938f8d3e446c7917263f03c062f7b9120))
* **draft:** Commander and Winston drafts on the Rust side ([06822e1](https://github.com/Msgaihede/mtg-grimoire/commit/06822e171eacf6bd3bb2507d8a7c8fda207db970))
* **draft:** Draft & Packs — drafting over phase.rs, pod lobbies, pack opening ([771c247](https://github.com/Msgaihede/mtg-grimoire/commit/771c2476ca3e36b4329feac28300be1919ee94d3))
* **draft:** no import into a draft deck; area docs ([bd1a49b](https://github.com/Msgaihede/mtg-grimoire/commit/bd1a49b8c29e6d7c910de98fa385557b313004a3))
* **playtesting:** multiplayer lobbies with join codes ([a35d7ab](https://github.com/Msgaihede/mtg-grimoire/commit/a35d7ab1f04f409065e07231a032408649782c99))
* **playtesting:** multiplayer lobbies with join codes ([#1419](https://github.com/Msgaihede/mtg-grimoire/issues/1419)) ([ac6a01c](https://github.com/Msgaihede/mtg-grimoire/commit/ac6a01c1ba8c1adc3f6d18b6307b8caa54e59ba5))
* **relay:** lobbies for pod drafts ([198ffcc](https://github.com/Msgaihede/mtg-grimoire/commit/198ffccddf42bbdb65af5b575274095444d30be3))


### Bug Fixes

* **draft:** expected value counts colour-balanced slots as they are opened ([c0ab134](https://github.com/Msgaihede/mtg-grimoire/commit/c0ab1347b0570f7e9ddaa9d6d31e953bca0447f2))
* **draft:** never deal a card the corpus lacks ([73332cf](https://github.com/Msgaihede/mtg-grimoire/commit/73332cf16394956c1de003f7af8931c7a387cb19))
* **playtest:** ask which permanents a multi-sacrifice takes ([74c61fc](https://github.com/Msgaihede/mtg-grimoire/commit/74c61fc5b5a8152e34eddc20a636f648f9bbb32f))
* **playtest:** ask which permanents a multi-sacrifice takes ([1518d53](https://github.com/Msgaihede/mtg-grimoire/commit/1518d535f425078575951859095d008cd2159549)), closes [#1416](https://github.com/Msgaihede/mtg-grimoire/issues/1416)
* **scanner:** thinner, square scanner corners ([#1412](https://github.com/Msgaihede/mtg-grimoire/issues/1412)) ([ba6042f](https://github.com/Msgaihede/mtg-grimoire/commit/ba6042f6991afa3972b07609719a5692f9d32f5b))

## [0.62.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.61.0...v0.62.0) (2026-10-25)


### Features

* **home:** pick exact or missing theory match in the deck completion widget ([e948b47](https://github.com/Msgaihede/mtg-grimoire/commit/e948b474be6000d18c37920f5e3b3343aefa453a))
* **home:** pick exact or missing theory match in the deck completion widget ([a35e513](https://github.com/Msgaihede/mtg-grimoire/commit/a35e5131dcba5da21b4a516a2607f534e1a9819d)), closes [#1400](https://github.com/Msgaihede/mtg-grimoire/issues/1400)
* **integrations:** Projection v1, one publisher off the sync trip, and the integrations store ([#1409](https://github.com/Msgaihede/mtg-grimoire/issues/1409)) ([1ef52e3](https://github.com/Msgaihede/mtg-grimoire/commit/1ef52e3ba6c287d078b595b467433639f01de394))
* per-stack entry tags on collection and wishlist cards ([546b76c](https://github.com/Msgaihede/mtg-grimoire/commit/546b76c2c0b20ff28a6e63c5593ee638a004339c))
* per-stack entry tags on collection and wishlist cards ([#1398](https://github.com/Msgaihede/mtg-grimoire/issues/1398)) ([477f52d](https://github.com/Msgaihede/mtg-grimoire/commit/477f52d76249e4c427efe1795653d652b15bad4c))
* **scanner:** decide on three frames of a card lying still ([#1410](https://github.com/Msgaihede/mtg-grimoire/issues/1410)) ([995106c](https://github.com/Msgaihede/mtg-grimoire/commit/995106ce1f06c5f24c2d14d76904d8789051e5b8))
* **scanner:** gold corners round a found card, not a green outline ([#1411](https://github.com/Msgaihede/mtg-grimoire/issues/1411)) ([9946772](https://github.com/Msgaihede/mtg-grimoire/commit/9946772c2b8180839f121c2eb5c32554713ccbef))


### Bug Fixes

* **home:** keep a dragged widget under the pointer while the page scrolls ([8a20f84](https://github.com/Msgaihede/mtg-grimoire/commit/8a20f844f8209a04fd1c28f33252fd7691d30b65))
* **home:** keep a dragged widget under the pointer while the page scrolls ([14a72b7](https://github.com/Msgaihede/mtg-grimoire/commit/14a72b703a37039ab7c2ad5e37385ea788c3aaf2)), closes [#1399](https://github.com/Msgaihede/mtg-grimoire/issues/1399)
* keep a stack's tag edits while a tag write is in flight ([b1205cc](https://github.com/Msgaihede/mtg-grimoire/commit/b1205ccf8330263569ee66a648b203cf9d2697ae))
* **scanner:** keep Send scan… between point and shoot shots ([0362759](https://github.com/Msgaihede/mtg-grimoire/commit/0362759a6f345532b483dc7eb7a5231b41beccda))
* **scanner:** keep Send scan… between point and shoot shots ([4f5058d](https://github.com/Msgaihede/mtg-grimoire/commit/4f5058db0ece9ffc2def64ed43613ec5738c2409))
* **ui:** make stepping a card's quantity respond at once in the deck editor and collection ([55b99e3](https://github.com/Msgaihede/mtg-grimoire/commit/55b99e37ed7fea77a6cf85b03fd2e39104f50ffb))
* **ui:** make stepping a card's quantity respond at once in the deck editor and collection ([c765150](https://github.com/Msgaihede/mtg-grimoire/commit/c765150b7a88d3be339db810e12d95e4525374ff)), closes [#1402](https://github.com/Msgaihede/mtg-grimoire/issues/1402)

## [0.61.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.60.0...v0.61.0) (2026-10-24)


### Features

* add a volume slider to the playtest board's sound controls ([ae73eb1](https://github.com/Msgaihede/mtg-grimoire/commit/ae73eb18317630f2bcc52544604187672f963f09))
* add a volume slider to the playtest board's sound controls ([355bc81](https://github.com/Msgaihede/mtg-grimoire/commit/355bc818054f13a47c564c55ead1720a356f7ccd)), closes [#1390](https://github.com/Msgaihede/mtg-grimoire/issues/1390)
* **scanner:** measure the finish mark on full-resolution frames, and an aimed-only ranking ([#1394](https://github.com/Msgaihede/mtg-grimoire/issues/1394)) ([0046d7a](https://github.com/Msgaihede/mtg-grimoire/commit/0046d7a17534228c57523b9f44bb268eeff8ef91))
* **scanner:** redesign the scanner page on desktop and phone ([#1401](https://github.com/Msgaihede/mtg-grimoire/issues/1401)) ([c15b253](https://github.com/Msgaihede/mtg-grimoire/commit/c15b253915ce710a93b154668b45c87e30fb0abd))


### Bug Fixes

* **playtesting:** draw the page bar on the setup page, with no extra top padding ([eead89a](https://github.com/Msgaihede/mtg-grimoire/commit/eead89a46ab28de475e5d8b5cf30a23cde38ec5a))
* **playtesting:** draw the page bar on the setup page, with no extra top padding ([093f8e5](https://github.com/Msgaihede/mtg-grimoire/commit/093f8e526f5f0adbc3172793fa880831630b430b))

## [0.60.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.59.0...v0.60.0) (2026-10-24)


### Features

* drop cards onto a folder's contents, not just its heading ([a696f8d](https://github.com/Msgaihede/mtg-grimoire/commit/a696f8da8db364cd6ef61b15f0f88a50c93d5af0))
* drop cards onto a folder's contents, not just its heading ([49a4857](https://github.com/Msgaihede/mtg-grimoire/commit/49a4857827280e9ddac117df5d428cf7c57df604)), closes [#1377](https://github.com/Msgaihede/mtg-grimoire/issues/1377)
* **playtesting:** preview cards in the graveyard and exile dialogs ([62c6d09](https://github.com/Msgaihede/mtg-grimoire/commit/62c6d09e855060da898fa7a80dcc216a6bd10b0e))
* **playtesting:** preview cards in the graveyard and exile dialogs ([aaa2767](https://github.com/Msgaihede/mtg-grimoire/commit/aaa2767a8499017dbb6f4415047413212cebea99)), closes [#1373](https://github.com/Msgaihede/mtg-grimoire/issues/1373)
* **playtesting:** synthesized table sounds with a mute toggle ([994c84d](https://github.com/Msgaihede/mtg-grimoire/commit/994c84d29c79b69541382bf2d87722c367ca24ce))
* **playtesting:** synthesized table sounds with a mute toggle ([10d51b4](https://github.com/Msgaihede/mtg-grimoire/commit/10d51b476357288d0a87c56d5c5e6b3d85bf4b32))
* **scanner:** play a sound as each card lands, tiered by price ([2b234e2](https://github.com/Msgaihede/mtg-grimoire/commit/2b234e2832b5ecbf67768052a2a9ffcdb63eb3a4))
* **scanner:** play a sound as each card lands, tiered by price ([f58db20](https://github.com/Msgaihede/mtg-grimoire/commit/f58db20368500cb78fd29f70f862391ab8a3d2cf))
* **scanner:** put a past scan back in the tray from the scan history ([a80db7b](https://github.com/Msgaihede/mtg-grimoire/commit/a80db7bb1ac8054fbb7efe9511d6580d02bc073c))
* **scanner:** put a past scan back in the tray from the scan history ([a8ed37b](https://github.com/Msgaihede/mtg-grimoire/commit/a8ed37bcb7feda25cd2fb33d77d8ab04b5c6463d)), closes [#1374](https://github.com/Msgaihede/mtg-grimoire/issues/1374)
* wishlist value graph widget ([ea47e67](https://github.com/Msgaihede/mtg-grimoire/commit/ea47e6749f8e68358d88f1a5a6df69c4ae4bac40))
* wishlist value graph widget ([#1378](https://github.com/Msgaihede/mtg-grimoire/issues/1378)) ([1102e04](https://github.com/Msgaihede/mtg-grimoire/commit/1102e047afe929f96e438a30441f7e35574c9d83))


### Bug Fixes

* **home:** make every widget fill its box without whitespace or scrollbars ([b1daad8](https://github.com/Msgaihede/mtg-grimoire/commit/b1daad89c5c6c50cab7da209ab499e0fdc0ec26c))
* **home:** make every widget fill its box without whitespace or scrollbars ([b0da13a](https://github.com/Msgaihede/mtg-grimoire/commit/b0da13ac18b451e94f89209affd1ee6ea6121072)), closes [#1379](https://github.com/Msgaihede/mtg-grimoire/issues/1379)
* **scanner:** add a second copy of the same printing laid on the decided card in Neural ([3fe47c2](https://github.com/Msgaihede/mtg-grimoire/commit/3fe47c212653ca4f0623a65d006bb89f83c78d27))
* **scanner:** add a second copy of the same printing laid on the decided card in Neural ([cde0835](https://github.com/Msgaihede/mtg-grimoire/commit/cde0835ef79fc689584a958c68aa62b537aa7573)), closes [#1375](https://github.com/Msgaihede/mtg-grimoire/issues/1375)
* **shelves:** light the heading row from every trailing folder control ([121eea7](https://github.com/Msgaihede/mtg-grimoire/commit/121eea7934533f2b1cfde2e6ad9dde9462980c5f))
* **shelves:** light the heading row from every trailing folder control ([879cfce](https://github.com/Msgaihede/mtg-grimoire/commit/879cfce3e3be8a54d4947424279e710dcd18154e)), closes [#1376](https://github.com/Msgaihede/mtg-grimoire/issues/1376)

## [0.59.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.58.0...v0.59.0) (2026-10-22)


### Features

* **playtest:** thumbnails for cards played in part, and mark them red ([2b86511](https://github.com/Msgaihede/mtg-grimoire/commit/2b8651190d4c860a8f5bf8253162cfc8104e66ad))
* **playtest:** thumbnails for cards played in part, and mark them red ([129e2e8](https://github.com/Msgaihede/mtg-grimoire/commit/129e2e8cd127f75ac9d04b67ad1ac241af10b2ed)), closes [#1325](https://github.com/Msgaihede/mtg-grimoire/issues/1325)
* **scanner:** "No card in the picture" scans, and scans kept at full resolution ([1050dbf](https://github.com/Msgaihede/mtg-grimoire/commit/1050dbf637b640dd255f72d5b3aa82c709b1e134))
* **scanner:** point-and-shoot mode — click to scan on desktop, hold on phone ([ef5b54b](https://github.com/Msgaihede/mtg-grimoire/commit/ef5b54b66e6bf7364c34516d43160552e63896f1))
* **scanner:** point-and-shoot mode — click to scan on desktop, hold on phone ([be38389](https://github.com/Msgaihede/mtg-grimoire/commit/be3838981967a912428e1eb4c3a03b9330d11d89))
* **scanner:** send "no card in the picture" scans, and keep scans at full resolution ([fe286f5](https://github.com/Msgaihede/mtg-grimoire/commit/fe286f51721d461b350d42f79ac7436f12ebe64c))
* **ui:** page bar and section heading on every main page ([f34b849](https://github.com/Msgaihede/mtg-grimoire/commit/f34b849649d52c83380ce57f19f9e3f8ca6517e5))


### Bug Fixes

* **playtest:** let a creature wearing an attachment be clicked to attack ([48f078c](https://github.com/Msgaihede/mtg-grimoire/commit/48f078ccce99b041af8d208a0d8db8c5aacc013d))
* **playtest:** let a creature wearing an attachment be clicked to attack ([0e8a07e](https://github.com/Msgaihede/mtg-grimoire/commit/0e8a07ee3b299124c0989f4f4b976b49a0a7fe60)), closes [#1364](https://github.com/Msgaihede/mtg-grimoire/issues/1364)
* **playtest:** say which color a mana-color answer makes ([c27bc9b](https://github.com/Msgaihede/mtg-grimoire/commit/c27bc9b5661cb6aa727b9d86d32c60506c7a7ee9))
* **playtest:** say which color a mana-color answer makes ([3775b21](https://github.com/Msgaihede/mtg-grimoire/commit/3775b21c32c47673187b3755973ea5be7a92a10a)), closes [#1363](https://github.com/Msgaihede/mtg-grimoire/issues/1363)
* **release:** build jobs hold no write token; updates are verified against a compiled-in key ([2d1dded](https://github.com/Msgaihede/mtg-grimoire/commit/2d1dded0124ef749f5de142580b5d0af3b8d3a65))
* **scanner:** a second printing laid on the decided card adds in Neural ([a82efa3](https://github.com/Msgaihede/mtg-grimoire/commit/a82efa3a59e8497039a98633f73abcc64ca46e0d))
* **scanner:** a second printing laid on the decided card adds in Neural ([0585e85](https://github.com/Msgaihede/mtg-grimoire/commit/0585e85eebff749aa336697152c2346181d24922)), closes [#1359](https://github.com/Msgaihede/mtg-grimoire/issues/1359)
* **ui:** a full-width grey rule under the page bar, not a fading gold one ([6c8fb95](https://github.com/Msgaihede/mtg-grimoire/commit/6c8fb95ea0d5090481694b55bf7d7a1140dc1c4f))
* **ui:** a tighter, evenly spaced page bar, with folder trails in it ([5679b6d](https://github.com/Msgaihede/mtg-grimoire/commit/5679b6d1e76faadaa5960219def58234aefd9195))
* **ui:** page bars span the page on Decks, Trade and Settings ([637142e](https://github.com/Msgaihede/mtg-grimoire/commit/637142eb778e731674f7fde264b8800cbca8116f))

## [0.58.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.57.1...v0.58.0) (2026-10-21)


### Features

* **card-neural:** crop evidence networks and their printing galleries ([42de2f3](https://github.com/Msgaihede/mtg-grimoire/commit/42de2f355339050df75533a38ad286ad2c38469d))
* **card-neural:** evidence thresholds and the narrowing rule ([4737ccf](https://github.com/Msgaihede/mtg-grimoire/commit/4737ccfa2720b5d1968ff863fd8f08a53d129ee1))
* **card-neural:** keep each card's fingerprint and index looks by card ([a54ffbc](https://github.com/Msgaihede/mtg-grimoire/commit/a54ffbc2f3fe5031a737d53f3dc83dbeaec60eea))
* **card-neural:** probe saves the evidence crops ([15dab69](https://github.com/Msgaihede/mtg-grimoire/commit/15dab69ad7cc80cb19830fcb1cfde11d4c42ba72))
* **card-neural:** ship the set symbol and collector band networks ([2763b7b](https://github.com/Msgaihede/mtg-grimoire/commit/2763b7b89bf2ffe66660a97a7854ba7059b567e9))
* **card-neural:** the monthly retraining remakes the evidence networks ([af2951d](https://github.com/Msgaihede/mtg-grimoire/commit/af2951d2ffaa5a81a6159650961b33286d8a0cbf))
* **playtest:** ask before an optional cast opens its card picker ([8b253e9](https://github.com/Msgaihede/mtg-grimoire/commit/8b253e99164b622fe38fb99dd23faed1d4b5211b))
* **playtest:** ask before an optional cast opens its card picker ([259ca42](https://github.com/Msgaihede/mtg-grimoire/commit/259ca42cf1ec0506be289736fe42200a09b38f99)), closes [#1329](https://github.com/Msgaihede/mtg-grimoire/issues/1329)
* **playtesting:** ask about the opponent's spell large, over their table ([1191499](https://github.com/Msgaihede/mtg-grimoire/commit/11914996194e78b2eda749eb757b532f19443e44))
* **playtesting:** ask about the opponent's spell large, over their table ([5164693](https://github.com/Msgaihede/mtg-grimoire/commit/51646930ab4e6a8932757336cf009b5b76f4cfb3)), closes [#1334](https://github.com/Msgaihede/mtg-grimoire/issues/1334)
* **playtesting:** chip each effect on a card with its source ([34379ed](https://github.com/Msgaihede/mtg-grimoire/commit/34379edeafb848b9bb536f5fc7ef255022f7025b))
* **playtesting:** chip each effect on a card with its source ([76e5e7e](https://github.com/Msgaihede/mtg-grimoire/commit/76e5e7ebecb7e9781465947686407be4f882f9d0)), closes [#1327](https://github.com/Msgaihede/mtg-grimoire/issues/1327)
* **playtesting:** drag to attack, block, play, equip and target ([06e2160](https://github.com/Msgaihede/mtg-grimoire/commit/06e2160132b2cd5d1dcd8d759f8c76853d430edd))
* **playtesting:** drag to attack, block, play, equip and target ([c377c61](https://github.com/Msgaihede/mtg-grimoire/commit/c377c61a3f2c067f7239d267c3dc2a09d91da289))
* **playtesting:** redesign the setup page as a game lobby ([#1356](https://github.com/Msgaihede/mtg-grimoire/issues/1356)) ([319a9a6](https://github.com/Msgaihede/mtg-grimoire/commit/319a9a6fa6bcc8a407c166c0c75934bdd3c188dc))
* **playtesting:** reorder your own hand at any time ([9f82de2](https://github.com/Msgaihede/mtg-grimoire/commit/9f82de2a1c3e745fa0b2bb36f48fa2936f5ccee6))
* **playtesting:** reorder your own hand at any time ([43b419a](https://github.com/Msgaihede/mtg-grimoire/commit/43b419aa76c82a3661bc971189ec8f598250d8ba)), closes [#1330](https://github.com/Msgaihede/mtg-grimoire/issues/1330)
* **playtest:** show changed power/toughness in a colour-coded chip ([42824a7](https://github.com/Msgaihede/mtg-grimoire/commit/42824a7ffe87146a72563a91c01947c3ea4f3a62))
* **playtest:** show changed power/toughness in a colour-coded chip ([6086c81](https://github.com/Msgaihede/mtg-grimoire/commit/6086c8156d6d227f05c9a9e834d07a45ef4ad39b)), closes [#1332](https://github.com/Msgaihede/mtg-grimoire/issues/1332)
* **playtest:** show the ability's words in the prompt panel ([675df06](https://github.com/Msgaihede/mtg-grimoire/commit/675df06c2390b5bee0ef0ce22d800beccad2002f))
* **playtest:** show the ability's words in the prompt panel ([2b19dd4](https://github.com/Msgaihede/mtg-grimoire/commit/2b19dd49a5956538dd977aca32771dcd8797b056)), closes [#1328](https://github.com/Msgaihede/mtg-grimoire/issues/1328)
* **playtest:** tap lands for mana by hand, sandbox or not ([82d2a67](https://github.com/Msgaihede/mtg-grimoire/commit/82d2a67c00d5e3e0a4695bfc81474ccf757ca29b))
* **playtest:** tap lands for mana by hand, sandbox or not ([17c1cb3](https://github.com/Msgaihede/mtg-grimoire/commit/17c1cb3d38f812c0e74a212ca5fb727834495bcd))
* **playtest:** track commander damage per commander and show it on the plates ([ef56ada](https://github.com/Msgaihede/mtg-grimoire/commit/ef56ada7725bec5d8b4902e79cdd1404e7970e12))
* **playtest:** track commander damage per commander and show it on the plates ([85b7cac](https://github.com/Msgaihede/mtg-grimoire/commit/85b7cac8eb4ca0d6924847e1d38e95bb06320941)), closes [#1336](https://github.com/Msgaihede/mtg-grimoire/issues/1336)
* **scanner:** create a new collection folder from the tray's folder picker ([c29ce19](https://github.com/Msgaihede/mtg-grimoire/commit/c29ce1987361f8874d016eeaa4b06993ca47681b))
* **scanner:** create a new collection folder from the tray's folder picker ([3c0f9e0](https://github.com/Msgaihede/mtg-grimoire/commit/3c0f9e0d7444899df36956b55f0e010117324b28)), closes [#1357](https://github.com/Msgaihede/mtg-grimoire/issues/1357)
* **scanner:** Neural narrows the printing on set symbol and collector band evidence ([1315482](https://github.com/Msgaihede/mtg-grimoire/commit/1315482bd3688f82f35c0e413e153a967d6fb63a))
* **scanner:** replay counts settled printings and choices per decision ([5673169](https://github.com/Msgaihede/mtg-grimoire/commit/5673169b28bcb0251108742fdc5f3cc471fcf0c0))
* **scanner:** set symbol and collector band evidence narrow Neural's printings ([f010173](https://github.com/Msgaihede/mtg-grimoire/commit/f0101736ed93061779ca60a0bc4abc9fd3afcb43))
* **scanner:** show the price or price range on the scanned-card popup ([3ea8915](https://github.com/Msgaihede/mtg-grimoire/commit/3ea89158acee49f558bb2b5b75326a6bc3a2bb23))
* **scanner:** show the price or price range on the scanned-card popup ([389b4e0](https://github.com/Msgaihede/mtg-grimoire/commit/389b4e0c8a1084377a25a20c776904346bbd3fc2)), closes [#1321](https://github.com/Msgaihede/mtg-grimoire/issues/1321)
* **scanner:** the replay records the Neural evidence per decision ([f9f3e16](https://github.com/Msgaihede/mtg-grimoire/commit/f9f3e166c397e2fe865b8d669a3faa27c3447e8a))
* **search:** add an Image updated sort and open Coming soon sets on it ([f8554ec](https://github.com/Msgaihede/mtg-grimoire/commit/f8554ece9bee474c6ab0d598b051678d0e9ed997))
* **search:** add an Image updated sort and open Coming soon sets on it ([249b577](https://github.com/Msgaihede/mtg-grimoire/commit/249b577f26e775ac3904b83b67129948d82dccb2)), closes [#1214](https://github.com/Msgaihede/mtg-grimoire/issues/1214)
* **web:** check and serve the Neural evidence files ([06fe51c](https://github.com/Msgaihede/mtg-grimoire/commit/06fe51c61b1133a818e140fc367b4cea530637d7))
* **web:** fetch the Neural evidence files after the recogniser ([df45edc](https://github.com/Msgaihede/mtg-grimoire/commit/df45edc8b61cf842819fe69e3f3c291796eb4b81))


### Bug Fixes

* **card-neural:** a non-finite evidence score is unknown ([f409830](https://github.com/Msgaihede/mtg-grimoire/commit/f409830947ba4219d739b558854fd6f7fb722c2a))
* **card-neural:** deliver the symbol and band networks together or not at all ([934d9db](https://github.com/Msgaihede/mtg-grimoire/commit/934d9db3062439f781b593cf0e9a0163cab43584))
* **card-neural:** set the watchdogs' overrun aside from the training budget ([1d5d7e1](https://github.com/Msgaihede/mtg-grimoire/commit/1d5d7e160f6634daa26b061749d69c879a132dac))
* **playtest:** give the emblem's table card canTapForMana ([4d1f7cd](https://github.com/Msgaihede/mtg-grimoire/commit/4d1f7cd6d74b60c7b9c9610a182c0e00b29cc114))
* **playtesting:** keep the active game across page switches, and confirm before ending it ([32c1262](https://github.com/Msgaihede/mtg-grimoire/commit/32c12627b0c02675134928d8884841cf712aa77d))
* **playtesting:** keep the active game across page switches, and confirm before ending it ([7d5fee3](https://github.com/Msgaihede/mtg-grimoire/commit/7d5fee3fcad84e428c0fe3aca82e9ffb2e0edb52)), closes [#1322](https://github.com/Msgaihede/mtg-grimoire/issues/1322)
* **playtesting:** lift a hovered attachment over its card and preview it on any table ([616b42c](https://github.com/Msgaihede/mtg-grimoire/commit/616b42c2808bcee96a40494284de532756c89c6c))
* **playtesting:** lift a hovered attachment over its card and preview it on any table ([4856731](https://github.com/Msgaihede/mtg-grimoire/commit/48567318ba34c1c3c653728cf646e1ffffa2c918)), closes [#1331](https://github.com/Msgaihede/mtg-grimoire/issues/1331)
* **playtest:** show emblems on the table and let a hand-put planeswalker reach its emblem ([97e1ec9](https://github.com/Msgaihede/mtg-grimoire/commit/97e1ec9346a3ec10cdaf8f8e9ea393f3f2a3f5e7))
* **playtest:** show emblems on the table and let a hand-put planeswalker reach its emblem ([1e4a583](https://github.com/Msgaihede/mtg-grimoire/commit/1e4a5832b70102ff46c615106264af2ef5759daf)), closes [#1333](https://github.com/Msgaihede/mtg-grimoire/issues/1333)
* **scanner:** detect a card already in frame when scanning starts ([49b3e42](https://github.com/Msgaihede/mtg-grimoire/commit/49b3e420eb508a9ac19f0a45b3acaa432e6b4fc9))
* **scanner:** detect a card already in frame when scanning starts ([da1e395](https://github.com/Msgaihede/mtg-grimoire/commit/da1e395639c1f51f41329056bba832fef1be1737)), closes [#1318](https://github.com/Msgaihede/mtg-grimoire/issues/1318)
* **scanner:** leave tokens out of scanner matches by default ([6580aa2](https://github.com/Msgaihede/mtg-grimoire/commit/6580aa252d253e5ec7694d9aa98feacfef76ae1e))
* **scanner:** leave tokens out of scanner matches by default ([55d3656](https://github.com/Msgaihede/mtg-grimoire/commit/55d3656fd005e3d4af39266aa4ae296b5bd32096)), closes [#1323](https://github.com/Msgaihede/mtg-grimoire/issues/1323)
* **scanner:** Neural keeps only the evidence frames the agreement counts ([d39c319](https://github.com/Msgaihede/mtg-grimoire/commit/d39c31962ef4a2932f334c9cf64242d8c26d40cc))
* **scanner:** open the scanner stopped until Start scanning is pressed ([22bdbb2](https://github.com/Msgaihede/mtg-grimoire/commit/22bdbb20686fff16be845ffba33243b7c26891f7))
* **scanner:** open the scanner stopped until Start scanning is pressed ([18af096](https://github.com/Msgaihede/mtg-grimoire/commit/18af096bcf27685296afd65d827d97a60f779555)), closes [#1317](https://github.com/Msgaihede/mtg-grimoire/issues/1317)
* **scanner:** scroll the tray to its top when a card lands ([3092e02](https://github.com/Msgaihede/mtg-grimoire/commit/3092e028f69c8ba00e4232819000329ee73e362b))
* **scanner:** scroll the tray to its top when a card lands ([6ceb201](https://github.com/Msgaihede/mtg-grimoire/commit/6ceb20189ccb3922355195db6dfd9174ed22784c)), closes [#1320](https://github.com/Msgaihede/mtg-grimoire/issues/1320)
* **web:** blame a hung evidence hand-over, not the frame queued behind it ([ab5bf9b](https://github.com/Msgaihede/mtg-grimoire/commit/ab5bf9bb2261b8a83905170ec85b37d31c687a1e))

## [0.57.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.57.0...v0.57.1) (2026-10-20)


### Bug Fixes

* **archive:** export no longer holds the write lock while writing the ZIP ([883572b](https://github.com/Msgaihede/mtg-grimoire/commit/883572bcea341494c1d441da8b8b4ef42f28de41))
* **archive:** export no longer holds the write lock while writing the ZIP ([4b5d201](https://github.com/Msgaihede/mtg-grimoire/commit/4b5d2017bb0e456fc7fb12fa7cefeae0e98e9d43)), closes [#1151](https://github.com/Msgaihede/mtg-grimoire/issues/1151)
* **card:** queue the modal's owned and wished stepper presses and draw them at once ([833dcde](https://github.com/Msgaihede/mtg-grimoire/commit/833dcde45147674f75b0891199f6e4765df02be3))
* **card:** queue the modal's owned and wished stepper presses and draw them at once ([e5ee6ba](https://github.com/Msgaihede/mtg-grimoire/commit/e5ee6ba83bc06020193f70200e8c4c5558f54a42)), closes [#1167](https://github.com/Msgaihede/mtg-grimoire/issues/1167)
* **card:** sweep the stepper's rows to the end of the oracle's list ([544feca](https://github.com/Msgaihede/mtg-grimoire/commit/544fecab7674e2e6014921db9fa2ea3cbc696770))
* **card:** sweep the stepper's rows to the end of the oracle's list ([8db8450](https://github.com/Msgaihede/mtg-grimoire/commit/8db84505533d60b7c11ff58b41da5e0fba2420ea)), closes [#1169](https://github.com/Msgaihede/mtg-grimoire/issues/1169)
* **ci:** route the Markdown tests read to `frontend`, and census globs ([f49a020](https://github.com/Msgaihede/mtg-grimoire/commit/f49a020df0bff2554f41b68c040f3a30a81f6400))
* **ci:** route the Markdown tests read to `frontend`, and census globs ([2439305](https://github.com/Msgaihede/mtg-grimoire/commit/24393058e911807699fbd3bbe242486b42199d53)), closes [#1196](https://github.com/Msgaihede/mtg-grimoire/issues/1196)
* **collection:** keep typed tags and price when an edit folds onto an existing grain ([3d39ffd](https://github.com/Msgaihede/mtg-grimoire/commit/3d39ffd6c8ce126203eddce2ea76be02890f40fc))
* **collection:** keep typed tags and price when an edit folds onto an existing grain ([f23efd8](https://github.com/Msgaihede/mtg-grimoire/commit/f23efd8c8272388bc43adec411ade6fc5ee3e0e8)), closes [#1124](https://github.com/Msgaihede/mtg-grimoire/issues/1124)
* **collection:** refresh the wishlist after folder filing, locks and moves ([e0bd740](https://github.com/Msgaihede/mtg-grimoire/commit/e0bd740149faf4424227481aa7678acfd7cc44e4))
* **collection:** refresh the wishlist after folder filing, locks and moves ([cc63922](https://github.com/Msgaihede/mtg-grimoire/commit/cc63922e1bc32ca31135a3a5b77e2aca959ab1a4)), closes [#1168](https://github.com/Msgaihede/mtg-grimoire/issues/1168)
* **core:** gate the P/T fill on the front face's type line ([2d5fdad](https://github.com/Msgaihede/mtg-grimoire/commit/2d5fdadaa2b331db26f2e8d0126ad11d05e75036))
* **core:** gate the P/T fill on the front face's type line ([b83a89f](https://github.com/Msgaihede/mtg-grimoire/commit/b83a89f5de87a2c7d927907ac5244b3d107093d0)), closes [#1127](https://github.com/Msgaihede/mtg-grimoire/issues/1127)
* **core:** keep a partial move's remainder on its own row ([80adbb4](https://github.com/Msgaihede/mtg-grimoire/commit/80adbb4d9af918cabad454b14ed95dc8ac82e2f9))
* **core:** keep a partial move's remainder on its own row ([77862a3](https://github.com/Msgaihede/mtg-grimoire/commit/77862a3c5c9ea1358544de4f64df1119d6d8e77c)), closes [#1116](https://github.com/Msgaihede/mtg-grimoire/issues/1116)
* **core:** scrape a feed's string stamp only when the value is a string ([0b33c4a](https://github.com/Msgaihede/mtg-grimoire/commit/0b33c4accb47820c174c185a635d9b02ddaadeac))
* **core:** scrape a feed's string stamp only when the value is a string ([a23552f](https://github.com/Msgaihede/mtg-grimoire/commit/a23552f8d21818d088fd8122394b90e92d21161a)), closes [#1132](https://github.com/Msgaihede/mtg-grimoire/issues/1132)
* **core:** skip a malformed price-feed row on the pull parser too ([d6377ff](https://github.com/Msgaihede/mtg-grimoire/commit/d6377ff05dc2458ea3e108b2c27503ff2d91313e))
* **core:** skip a malformed price-feed row on the pull parser too ([44f2d5c](https://github.com/Msgaihede/mtg-grimoire/commit/44f2d5c3572c0162c4fe6e30edf83cc70cc3023f)), closes [#1130](https://github.com/Msgaihede/mtg-grimoire/issues/1130)
* **deck:** let the plan's rows claim group copies in the sweep ([2d89ff8](https://github.com/Msgaihede/mtg-grimoire/commit/2d89ff82697b667903a88f8c3e5f23890a066928))
* **deck:** let the plan's rows claim group copies in the sweep ([6d7b6be](https://github.com/Msgaihede/mtg-grimoire/commit/6d7b6beb323b5454a4fa7bec503e7c35a0ebae44)), closes [#1112](https://github.com/Msgaihede/mtg-grimoire/issues/1112)
* **decks:** draw opening-hand odds from the library, not the command zone ([#1268](https://github.com/Msgaihede/mtg-grimoire/issues/1268)) ([4b2fd96](https://github.com/Msgaihede/mtg-grimoire/commit/4b2fd962169dd3685fe42e9973932995fb3a772e)), closes [#1163](https://github.com/Msgaihede/mtg-grimoire/issues/1163)
* **decks:** offer an Oathbreaker signature spell as "Set as commander" ([57299c4](https://github.com/Msgaihede/mtg-grimoire/commit/57299c41260f5954935ceefa28e3bcd801c79a9d))
* **decks:** offer an Oathbreaker signature spell as "Set as commander" ([47e8bfb](https://github.com/Msgaihede/mtg-grimoire/commit/47e8bfb953080ec220a5613f80f9604197298e46)), closes [#1161](https://github.com/Msgaihede/mtg-grimoire/issues/1161)
* **decks:** settle the deck group when undo/redo moves the Virtual kind ([9f6986c](https://github.com/Msgaihede/mtg-grimoire/commit/9f6986ce76dd30214cb57a09dbc3f27a74aa8a34))
* **decks:** settle the deck group when undo/redo moves the Virtual kind ([bddcc02](https://github.com/Msgaihede/mtg-grimoire/commit/bddcc029d4ebc1b986ea10d59e395f59f451163b)), closes [#1113](https://github.com/Msgaihede/mtg-grimoire/issues/1113)
* **decks:** step the token stepper optimistically so quick presses land ([93bbed6](https://github.com/Msgaihede/mtg-grimoire/commit/93bbed6248826bb910804af5b81d697e542fd8d2))
* **decks:** step the token stepper optimistically so quick presses land ([5e1acde](https://github.com/Msgaihede/mtg-grimoire/commit/5e1acde6ab6ac2474e13904b43c81b83058d578d)), closes [#1160](https://github.com/Msgaihede/mtg-grimoire/issues/1160)
* **decks:** toast every overlapping Add press and its refusal ([f28985a](https://github.com/Msgaihede/mtg-grimoire/commit/f28985aa95a5fa219d27208f05225d898d844240))
* **decks:** toast every overlapping Add press and its refusal ([3bb1152](https://github.com/Msgaihede/mtg-grimoire/commit/3bb1152dc6da603b82f70a77a8a4beaf149f3c27)), closes [#1162](https://github.com/Msgaihede/mtg-grimoire/issues/1162)
* delete the corpus at launch only when it is damaged ([626e539](https://github.com/Msgaihede/mtg-grimoire/commit/626e5393b93e4ba6d9882ad1a2649d0a24aed353))
* delete the corpus at launch only when it is damaged ([c0f6822](https://github.com/Msgaihede/mtg-grimoire/commit/c0f6822afa3a1728564cc57630d3cceec8a5bed2)), closes [#1125](https://github.com/Msgaihede/mtg-grimoire/issues/1125)
* **desktop:** catch render errors so a throw no longer blanks the window ([32d9387](https://github.com/Msgaihede/mtg-grimoire/commit/32d9387a78dedefdfa0c4127edea7796d891ddaf))
* **desktop:** catch render errors so a throw no longer blanks the window ([0ac9b69](https://github.com/Msgaihede/mtg-grimoire/commit/0ac9b694824209309ea1796167e706a6338c1d37)), closes [#1181](https://github.com/Msgaihede/mtg-grimoire/issues/1181)
* **desktop:** prune automatic full backups to the newest three per reason ([d40c1e1](https://github.com/Msgaihede/mtg-grimoire/commit/d40c1e1f335e585f0e6c99155e90280182bda839))
* **desktop:** prune automatic full backups to the newest three per reason ([5dfd94d](https://github.com/Msgaihede/mtg-grimoire/commit/5dfd94df4daa1fa2d8d2143f72bcbc43ca5327c9)), closes [#1148](https://github.com/Msgaihede/mtg-grimoire/issues/1148)
* **desktop:** refuse to start on an unwritable portable collection ([1cfb443](https://github.com/Msgaihede/mtg-grimoire/commit/1cfb443a93dc3645b2b58aee697fe3fc16987b78))
* **desktop:** refuse to start on an unwritable portable collection ([3e3c57f](https://github.com/Msgaihede/mtg-grimoire/commit/3e3c57fd799681fa2b89cca53924948ba04ebbb1)), closes [#1147](https://github.com/Msgaihede/mtg-grimoire/issues/1147)
* **fake:** file undo steps for card writes and check a reversal before it writes ([b6e4010](https://github.com/Msgaihede/mtg-grimoire/commit/b6e4010c0404afce3d784d71deebbe113efb59da))
* **fake:** file undo steps for card writes and check a reversal before it writes ([3f7a79d](https://github.com/Msgaihede/mtg-grimoire/commit/3f7a79df82aa5cb76e195967d93348d3815471a7)), closes [#1186](https://github.com/Msgaihede/mtg-grimoire/issues/1186)
* **fake:** price held copies by held_price_expr and snapshot on a watch change ([42175e9](https://github.com/Msgaihede/mtg-grimoire/commit/42175e942fee1f4236460dbbb3672aca13b9b8ec))
* **fake:** price held copies by held_price_expr and snapshot on a watch change ([4558054](https://github.com/Msgaihede/mtg-grimoire/commit/45580549a04f3e2f1d93d292216fb498c57c9da4)), closes [#1187](https://github.com/Msgaihede/mtg-grimoire/issues/1187)
* hold quick_add to the deck's shortfall at its exact printing and finish ([d507f6a](https://github.com/Msgaihede/mtg-grimoire/commit/d507f6ac7a3afbef56633da2dea66f80b01a4f91))
* hold quick_add to the deck's shortfall at its exact printing and finish ([a63ae46](https://github.com/Msgaihede/mtg-grimoire/commit/a63ae46c28d8569fcd5b2eba4f65eb59ab4d38d0)), closes [#1128](https://github.com/Msgaihede/mtg-grimoire/issues/1128)
* **home:** a card-data sync refreshes the New printings feed ([cd40485](https://github.com/Msgaihede/mtg-grimoire/commit/cd404855bea73596c8f8c2d7078982a2d103f466))
* **home:** a card-data sync refreshes the New printings feed ([8be8289](https://github.com/Msgaihede/mtg-grimoire/commit/8be828914eec7e4fa2fdcdfc2525a7741966b43e)), closes [#1182](https://github.com/Msgaihede/mtg-grimoire/issues/1182)
* **index:** refresh the Owned facet after an archive restore and a sync pull ([a9dae99](https://github.com/Msgaihede/mtg-grimoire/commit/a9dae993095b2765e3b08f0675ca95ceffd2a024))
* **index:** refresh the Owned facet after an archive restore and a sync pull ([df0dc54](https://github.com/Msgaihede/mtg-grimoire/commit/df0dc54d5e074bf8dbe543be4d17b4324f88524c)), closes [#1146](https://github.com/Msgaihede/mtg-grimoire/issues/1146)
* **light:** a dialog that refuses Back claims a fresh history entry ([3e775d3](https://github.com/Msgaihede/mtg-grimoire/commit/3e775d3fb1bf3f3ead3c14b39ad3a4ba91f5e98e))
* **light:** a dialog that refuses Back claims a fresh history entry ([c9b559e](https://github.com/Msgaihede/mtg-grimoire/commit/c9b559ee59f292f6ca6254a29b0c8ca3ef948e40)), closes [#1158](https://github.com/Msgaihede/mtg-grimoire/issues/1158)
* **light:** keep a way back to the mobile-data prompt after Not now ([1f5cadc](https://github.com/Msgaihede/mtg-grimoire/commit/1f5cadc12d18f87b12720f15711c6629ebd1c557))
* **light:** keep a way back to the mobile-data prompt after Not now ([d399893](https://github.com/Msgaihede/mtg-grimoire/commit/d39989353079ec787b23c575763fb973356e00c4)), closes [#1155](https://github.com/Msgaihede/mtg-grimoire/issues/1155)
* **light:** keep the list receipt up while its Undo is out ([ec302fc](https://github.com/Msgaihede/mtg-grimoire/commit/ec302fc313656902bf962f579ab50a6e0e8ea679))
* **light:** keep the list receipt up while its Undo is out ([acf799a](https://github.com/Msgaihede/mtg-grimoire/commit/acf799a0af1f19f10ced5510deade28ebea63ab9)), closes [#1157](https://github.com/Msgaihede/mtg-grimoire/issues/1157)
* **light:** keep the phone deck receipt up through Undo and say a refusal ([6d888d1](https://github.com/Msgaihede/mtg-grimoire/commit/6d888d163f861dd7dd58b7f4abdc61f2351fae4e))
* **light:** keep the phone deck receipt up through Undo and say a refusal ([f3df096](https://github.com/Msgaihede/mtg-grimoire/commit/f3df096caed22b14aee6322b4e8e62d680e00ac5)), closes [#1156](https://github.com/Msgaihede/mtg-grimoire/issues/1156)
* **mirror:** serialize Rebuild now with the mirror thread's pass ([a1ffdad](https://github.com/Msgaihede/mtg-grimoire/commit/a1ffdadbd264ed54ffb34b7f47d4ec69a49c2835))
* **mirror:** serialize Rebuild now with the mirror thread's pass ([a60b6ec](https://github.com/Msgaihede/mtg-grimoire/commit/a60b6ec3d988977d977053ee2c8ac9cd4e795568)), closes [#1149](https://github.com/Msgaihede/mtg-grimoire/issues/1149)
* **play:** a refused action restores the whole moment, not the checkpoint alone ([ba197f0](https://github.com/Msgaihede/mtg-grimoire/commit/ba197f0e5b60eddf4d20d24ebdafa85c829c5241))
* **play:** a refused action restores the whole moment, not the checkpoint alone ([118558b](https://github.com/Msgaihede/mtg-grimoire/commit/118558b5cde62cbd55ad2af929f6316c193f126d)), closes [#1143](https://github.com/Msgaihede/mtg-grimoire/issues/1143)
* **playtest:** keep a back-face card's printing and commander status ([247c71a](https://github.com/Msgaihede/mtg-grimoire/commit/247c71a9810621f60bc40faa20f3df21a3cc92c7))
* **playtest:** keep a back-face card's printing and commander status ([4a4302a](https://github.com/Msgaihede/mtg-grimoire/commit/4a4302a95fc6a3d4ee9f56cecbc1f24d303852ac)), closes [#1144](https://github.com/Msgaihede/mtg-grimoire/issues/1144)
* **playtest:** name each game so a late action or end never touches a newer one ([2b8112d](https://github.com/Msgaihede/mtg-grimoire/commit/2b8112ddd411da2f4bfc0bddf9a05960ba72e1ba))
* **playtest:** name each game so a late action or end never touches a newer one ([aea7733](https://github.com/Msgaihede/mtg-grimoire/commit/aea7733d31df4c008e0ece18d0660ce93f67b094)), closes [#1141](https://github.com/Msgaihede/mtg-grimoire/issues/1141)
* **playtest:** never name an opponent's face-down card ([4ca08b0](https://github.com/Msgaihede/mtg-grimoire/commit/4ca08b0f5edfebc54fc15af7e4c3fd4bce5ba623))
* **playtest:** never name an opponent's face-down card ([815a908](https://github.com/Msgaihede/mtg-grimoire/commit/815a9081934b34dcd8f48b5aac92202709e4ef73)), closes [#1142](https://github.com/Msgaihede/mtg-grimoire/issues/1142)
* **playtest:** tell no activation of an opponent's face-down card by its last-known name ([9d16f76](https://github.com/Msgaihede/mtg-grimoire/commit/9d16f76a59b598313ab31bdaf35bac12814dbbf8))
* price folder-rule conflicts as held copies, like the collection page ([f8fde83](https://github.com/Msgaihede/mtg-grimoire/commit/f8fde8350a1fdc5021426ec2ecd7a5d28c8f1e97))
* price folder-rule conflicts as held copies, like the collection page ([65a76a8](https://github.com/Msgaihede/mtg-grimoire/commit/65a76a876718514f14e6bb409f3e7fcf3ae0f527)), closes [#1123](https://github.com/Msgaihede/mtg-grimoire/issues/1123)
* **quick-search:** hold Enter until the typed text has answered ([605b526](https://github.com/Msgaihede/mtg-grimoire/commit/605b5269e4fb7ff5e775e183227acb3a9191d95e))
* **quick-search:** hold Enter until the typed text has answered ([4e1a3b3](https://github.com/Msgaihede/mtg-grimoire/commit/4e1a3b3f02a183a4c416d8e8e4177204e77d5b93)), closes [#1166](https://github.com/Msgaihede/mtg-grimoire/issues/1166)
* **reconcile:** clear only the reconciler's own review flags ([8014d2b](https://github.com/Msgaihede/mtg-grimoire/commit/8014d2b71055b50b04b7dbf69582c09ddbc2463f))
* **reconcile:** clear only the reconciler's own review flags ([8ac07f2](https://github.com/Msgaihede/mtg-grimoire/commit/8ac07f2c490ecadd9dd897f1e6621bbd38fdde7d)), closes [#1122](https://github.com/Msgaihede/mtg-grimoire/issues/1122)
* **relay:** keep Patreon's rotated refresh token when the identity read fails ([5048b73](https://github.com/Msgaihede/mtg-grimoire/commit/5048b733c1cc7668e472c899255c35c5e32559b0))
* **relay:** keep Patreon's rotated refresh token when the identity read fails ([5f1021f](https://github.com/Msgaihede/mtg-grimoire/commit/5f1021f887856be410a9cefac0e7233ac630b3f8)), closes [#1117](https://github.com/Msgaihede/mtg-grimoire/issues/1117)
* **relay:** let a claim take over a dead holder's sync group ([2ac03dc](https://github.com/Msgaihede/mtg-grimoire/commit/2ac03dc07780eda4b32685284c9a5bf4abbb557a))
* **relay:** let a claim take over a dead holder's sync group ([d2b03eb](https://github.com/Msgaihede/mtg-grimoire/commit/d2b03ebcbfb3620ac34bb011063c1d2a7d1f9b63)), closes [#1192](https://github.com/Msgaihede/mtg-grimoire/issues/1192)
* **scanner:** bound fit_sides' corner move against the seed, not the last round ([4744e8b](https://github.com/Msgaihede/mtg-grimoire/commit/4744e8bca9a8a567af5f0335c8240319987e021d))
* **scanner:** bound fit_sides' corner move against the seed, not the last round ([701633e](https://github.com/Msgaihede/mtg-grimoire/commit/701633ea150aebd33c3931db48edf9e9adac23c5)), closes [#1139](https://github.com/Msgaihede/mtg-grimoire/issues/1139)
* **scanner:** bound the dimensions and format of decoded frames and details ([dd599ad](https://github.com/Msgaihede/mtg-grimoire/commit/dd599ada5a1a2c33abe4ea13d1210014587bd7de))
* **scanner:** bound the dimensions and format of decoded frames and details ([35ed9c6](https://github.com/Msgaihede/mtg-grimoire/commit/35ed9c60f55419c84d01b73beab8e8a7b6fe4b15)), closes [#1137](https://github.com/Msgaihede/mtg-grimoire/issues/1137)
* **scanner:** count a card once per frame however many reprints the top-K lists ([281f5ea](https://github.com/Msgaihede/mtg-grimoire/commit/281f5ea08db5ac15550221a21423006acb987a40))
* **scanner:** count a card once per frame however many reprints the top-K lists ([2d63fd3](https://github.com/Msgaihede/mtg-grimoire/commit/2d63fd354bbcd493719c30915c97c5fbe536f845)), closes [#1133](https://github.com/Msgaihede/mtg-grimoire/issues/1133)
* **scanner:** dedup candidates by corners, not by score ([c683394](https://github.com/Msgaihede/mtg-grimoire/commit/c683394320c728dc1b48d83d0199782d4a990b01))
* **scanner:** dedup candidates by corners, not by score ([4ee268d](https://github.com/Msgaihede/mtg-grimoire/commit/4ee268dc4699d80aff208692d3e691b76b87fce1)), closes [#1140](https://github.com/Msgaihede/mtg-grimoire/issues/1140)
* **scanner:** never overwrite a capture taken in the same second ([d11a401](https://github.com/Msgaihede/mtg-grimoire/commit/d11a401366ef3d4b3c0af21eb997df33ebc323a1))
* **scanner:** never overwrite a capture taken in the same second ([09c4646](https://github.com/Msgaihede/mtg-grimoire/commit/09c464624c287ac97858c22ec49370e2d799193a)), closes [#1131](https://github.com/Msgaihede/mtg-grimoire/issues/1131)
* **scanner:** parse_uuid returns None on non-ASCII input instead of panicking ([624694e](https://github.com/Msgaihede/mtg-grimoire/commit/624694eb6b4fcff3728c318b53f8f842d116489b))
* **scanner:** parse_uuid returns None on non-ASCII input instead of panicking ([e162dd3](https://github.com/Msgaihede/mtg-grimoire/commit/e162dd3edb5874bf40ef87f3302c1193531d4d42)), closes [#1138](https://github.com/Msgaihede/mtg-grimoire/issues/1138)
* **scanner:** search a held reframe reading's inner box in the locked window ([be8f4e9](https://github.com/Msgaihede/mtg-grimoire/commit/be8f4e9042ebd722a8f2bcd47e3b1544a21c7d15))
* **scanner:** search a held reframe reading's inner box in the locked window ([64df17e](https://github.com/Msgaihede/mtg-grimoire/commit/64df17ee3fb892cab48f9b38971a7112485920ca)), closes [#1134](https://github.com/Msgaihede/mtg-grimoire/issues/1134)
* **search:** hold the search when the tag lookup is refused ([f54cc60](https://github.com/Msgaihede/mtg-grimoire/commit/f54cc60ea2562e562a3ebdccb05e193db79dfda6))
* **search:** hold the search when the tag lookup is refused ([648b8ae](https://github.com/Msgaihede/mtg-grimoire/commit/648b8aee4fbde46eaa2d710af59b1c97aec1b8af)), closes [#1165](https://github.com/Msgaihede/mtg-grimoire/issues/1165)
* **search:** keep Missing off the deck builder's facet request ([f9df696](https://github.com/Msgaihede/mtg-grimoire/commit/f9df69611f9dc98ad7d2753943fc5449bd2e97f5))
* **search:** keep Missing off the deck builder's facet request ([13022c7](https://github.com/Msgaihede/mtg-grimoire/commit/13022c7fe8fe442fd001ce2e973e270b2c3696bb)), closes [#1129](https://github.com/Msgaihede/mtg-grimoire/issues/1129)
* **share:** hold the writer only for a publish's read and commit, not across its requests ([7022ba7](https://github.com/Msgaihede/mtg-grimoire/commit/7022ba79465b66f5cedcfb5d70e7137634329dee))
* **share:** hold the writer only for a publish's read and commit, not across its requests ([e4eb40b](https://github.com/Msgaihede/mtg-grimoire/commit/e4eb40b59928ee81459f013e5abed0d68f372eb6)), closes [#1145](https://github.com/Msgaihede/mtg-grimoire/issues/1145)
* **share:** lazy-load the binder wall's and deck Grid's pictures ([12e1b5a](https://github.com/Msgaihede/mtg-grimoire/commit/12e1b5a15e962c9de853531fa58162d99c917ef4))
* **share:** lazy-load the binder wall's and deck Grid's pictures ([4b4db46](https://github.com/Msgaihede/mtg-grimoire/commit/4b4db465ae31b37e329591868a151e9dbe30abce)), closes [#1154](https://github.com/Msgaihede/mtg-grimoire/issues/1154)
* **share:** pin shared card pictures to Scryfall and send a CSP on share pages ([839e23f](https://github.com/Msgaihede/mtg-grimoire/commit/839e23f429c0a5c5e2755dd6c267ebd117645b63))
* **share:** pin shared card pictures to Scryfall and send a CSP on share pages ([356e310](https://github.com/Msgaihede/mtg-grimoire/commit/356e310be1729cb67b31f85e717f56fc60ec9052)), closes [#1153](https://github.com/Msgaihede/mtg-grimoire/issues/1153)
* **sync:** catch up to the relay's epoch before confirming a pairing ([bd446e4](https://github.com/Msgaihede/mtg-grimoire/commit/bd446e4778c299b6a2ee6759e5b5ad328700bf17))
* **sync:** catch up to the relay's epoch before confirming a pairing ([a39a704](https://github.com/Msgaihede/mtg-grimoire/commit/a39a704c1b631b0ab1060aaac928c4dec9b2a899)), closes [#1114](https://github.com/Msgaihede/mtg-grimoire/issues/1114)
* **sync:** keep a clock-ahead rebase off ops a lost push answer may have delivered ([ee34f01](https://github.com/Msgaihede/mtg-grimoire/commit/ee34f015a666622176fbc36a8ae7461b73650c18))
* **sync:** keep a clock-ahead rebase off ops a lost push answer may have delivered ([d111e3d](https://github.com/Msgaihede/mtg-grimoire/commit/d111e3d64e6850a1400e41b5040bbb0579767bfe)), closes [#1119](https://github.com/Msgaihede/mtg-grimoire/issues/1119)
* **sync:** keep the key check sentence's source line that host.test.ts reads ([0c7be3f](https://github.com/Msgaihede/mtg-grimoire/commit/0c7be3fea927e28dccef9e69264fa5261b97034a))
* **sync:** refuse a joiner already in another group at accept, not complete ([fb17db6](https://github.com/Msgaihede/mtg-grimoire/commit/fb17db604efc7deb4c0ede17e606c1454f98ddf6))
* **sync:** refuse a joiner already in another group at accept, not complete ([ed25855](https://github.com/Msgaihede/mtg-grimoire/commit/ed25855df75e3dbc7805aa8c4616394a3f83abe9)), closes [#1118](https://github.com/Msgaihede/mtg-grimoire/issues/1118)
* **sync:** refuse removals and departures that would evict unknown peers ([1c49911](https://github.com/Msgaihede/mtg-grimoire/commit/1c49911463a9084e28e0d678580a464022849905))
* **sync:** refuse removals and departures that would evict unknown peers ([526321c](https://github.com/Msgaihede/mtg-grimoire/commit/526321c185001a340b73ce2a61ded54bcd1965a6)), closes [#1115](https://github.com/Msgaihede/mtg-grimoire/issues/1115)
* **sync:** wait out a paired group with no membership instead of failing it ([708888e](https://github.com/Msgaihede/mtg-grimoire/commit/708888eabc1ff7ae62e0fd08a5d93aa1825de82f))
* **sync:** wait out a paired group with no membership instead of failing it ([8fcb7a3](https://github.com/Msgaihede/mtg-grimoire/commit/8fcb7a33cda39189f6c3c67019c75bf7b2813956)), closes [#1120](https://github.com/Msgaihede/mtg-grimoire/issues/1120)
* **tags:** re-resolve typed tags when a tag refresh finishes ([70c291c](https://github.com/Msgaihede/mtg-grimoire/commit/70c291cda5c41960794508e01f70d39d22865d6b))
* **tags:** re-resolve typed tags when a tag refresh finishes ([bfcb69f](https://github.com/Msgaihede/mtg-grimoire/commit/bfcb69fb3a63b3cc490ae4ee62cdab54ba36c617)), closes [#1183](https://github.com/Msgaihede/mtg-grimoire/issues/1183)
* **ui:** commit a typed quantity on Enter or blur, not every keystroke ([7bd6d3c](https://github.com/Msgaihede/mtg-grimoire/commit/7bd6d3ccc7cb3c932ac7c77d7b7eb6e144cbd3b3))
* **ui:** commit a typed quantity on Enter or blur, not every keystroke ([8d985b0](https://github.com/Msgaihede/mtg-grimoire/commit/8d985b0c17ae0ac60fb8a57e01f6b270973379f4)), closes [#1110](https://github.com/Msgaihede/mtg-grimoire/issues/1110)
* **ui:** key table cells and wall-tile controls by entry, not position ([ca77149](https://github.com/Msgaihede/mtg-grimoire/commit/ca77149074d28ad72b53ecd4b81f379ae6c615a7))
* **ui:** key table cells and wall-tile controls by entry, not position ([ef7482b](https://github.com/Msgaihede/mtg-grimoire/commit/ef7482b61399d76ad31d98bccb55c2fc41c35f90)), closes [#1111](https://github.com/Msgaihede/mtg-grimoire/issues/1111)
* **undo:** a label carrier names its finish, so undo relabels only that row ([2c39d54](https://github.com/Msgaihede/mtg-grimoire/commit/2c39d5410527fa8277bf59ba8dcbb9209e592be5))
* **undo:** a label carrier names its finish, so undo relabels only that row ([707f13a](https://github.com/Msgaihede/mtg-grimoire/commit/707f13aa20215d4264fa2292b16ba598216ab38f)), closes [#1126](https://github.com/Msgaihede/mtg-grimoire/issues/1126)
* **web:** give each sync smoke's wrangler a project of its own; walk up to three times ([162f3b4](https://github.com/Msgaihede/mtg-grimoire/commit/162f3b463c98111f81217fad052bca59a10762ac)), closes [#1296](https://github.com/Msgaihede/mtg-grimoire/issues/1296)
* **web:** keep a stopped walk's pending wish from ending the next walk ([21e622a](https://github.com/Msgaihede/mtg-grimoire/commit/21e622aa20cdbb399e5f7f2c8e3cbd2e27e45cb4))
* **web:** remove only the wrangler scratch a sync smoke made itself ([3baccab](https://github.com/Msgaihede/mtg-grimoire/commit/3baccab2aab4a7a9ce51143dc6f62d2c1c1cb999))
* **web:** stop and re-walk the sync smoke when Chrome kills its network service ([046ab2f](https://github.com/Msgaihede/mtg-grimoire/commit/046ab2f889be0437747b9b58335dab5522410feb))
* **web:** walk the sync smoke again when Chrome kills its network service ([4c51253](https://github.com/Msgaihede/mtg-grimoire/commit/4c51253eca128e1f20ef30da2d24745a44aba5cf)), closes [#1296](https://github.com/Msgaihede/mtg-grimoire/issues/1296)
* **web:** walk the sync smoke up to five times on Chrome's network-service fault ([1e7f370](https://github.com/Msgaihede/mtg-grimoire/commit/1e7f3702cb4e2cf5880f318a8700f8e9d064701d)), closes [#1296](https://github.com/Msgaihede/mtg-grimoire/issues/1296)


### Performance Improvements

* **desktop:** take database locks off tokio workers in update and pre-warm commands ([d7ebff2](https://github.com/Msgaihede/mtg-grimoire/commit/d7ebff2b375cc4a8d3e9a0c73fd900f583007fc7))
* **desktop:** take database locks off tokio workers in update and pre-warm commands ([d8db8f8](https://github.com/Msgaihede/mtg-grimoire/commit/d8db8f80ac73493778852ed80054eb6ce192dfdd)), closes [#1150](https://github.com/Msgaihede/mtg-grimoire/issues/1150)
* **scanner:** compute each match descriptor once ([54cecd1](https://github.com/Msgaihede/mtg-grimoire/commit/54cecd10aac715741d6989b4bacc9af6cf716fd5))
* **scanner:** compute each match descriptor once ([98b0c6d](https://github.com/Msgaihede/mtg-grimoire/commit/98b0c6d15f54981ca5dd6a71353f1deda3b76221)), closes [#1135](https://github.com/Msgaihede/mtg-grimoire/issues/1135)
* **scanner:** draw locate's trace images only on request ([d35d3ef](https://github.com/Msgaihede/mtg-grimoire/commit/d35d3efb5dded8f1adab3d1702408a829763eee0))
* **scanner:** draw locate's trace images only on request ([5bf4ce4](https://github.com/Msgaihede/mtg-grimoire/commit/5bf4ce42c915d5d91e04375906734fee4e88001b)), closes [#1136](https://github.com/Msgaihede/mtg-grimoire/issues/1136)

## [0.57.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.56.0...v0.57.0) (2026-10-20)


### Features

* **card-neural:** retrain the Neural models monthly on a Modal GPU ([df52dfd](https://github.com/Msgaihede/mtg-grimoire/commit/df52dfd60b3eba371455a02f8c1223566e3febed))
* **card-neural:** retrain the Neural models monthly on a Modal GPU ([8eb8411](https://github.com/Msgaihede/mtg-grimoire/commit/8eb84112a437fba2f1fdf4f3ad03ba51e29d21e8))
* **scanner:** add a Neural scan mode ([2e45a09](https://github.com/Msgaihede/mtg-grimoire/commit/2e45a09a6166ef7abb5f05601208590c7f466bff))
* **scanner:** add a Neural scan mode ([5dd93db](https://github.com/Msgaihede/mtg-grimoire/commit/5dd93db1689e4bb22495db94c3187a99d5a6f551))


### Bug Fixes

* carry a deck pile's inactive flag through CSV export and import ([ce44639](https://github.com/Msgaihede/mtg-grimoire/commit/ce446394e53932bdaca45cf4841dc1bc514a7f9a))
* carry a deck pile's inactive flag through CSV export and import ([16d8ce1](https://github.com/Msgaihede/mtg-grimoire/commit/16d8ce1ad3e5f04383caad6baabdd12eed8721b6)), closes [#1174](https://github.com/Msgaihede/mtg-grimoire/issues/1174)
* end Arena's About block on any line that is not a Name ([ddaf27e](https://github.com/Msgaihede/mtg-grimoire/commit/ddaf27e5b8a3ccfd14c467bfbfdeaf7054327455))
* end Arena's About block on any line that is not a Name ([8f0c6a8](https://github.com/Msgaihede/mtg-grimoire/commit/8f0c6a8f5c0e90eab88087368da9f087a79b455d)), closes [#1177](https://github.com/Msgaihede/mtg-grimoire/issues/1177)
* **fake:** drop a deleted deck's undo steps and check the step's deck on apply ([cbb9fe9](https://github.com/Msgaihede/mtg-grimoire/commit/cbb9fe92ed496f1d0e9ec2e11c7f3a5988ae41c1))
* **fake:** drop a deleted deck's undo steps and check the step's deck on apply ([3d89f80](https://github.com/Msgaihede/mtg-grimoire/commit/3d89f80a61e93fba0cf84ec5f02ccd5ac25f7afb)), closes [#1188](https://github.com/Msgaihede/mtg-grimoire/issues/1188)
* **fake:** keep a handler's events in the world that answered the call ([4c9ec96](https://github.com/Msgaihede/mtg-grimoire/commit/4c9ec96a10345a4ecfb89d2a5a58657bb719b487))
* **fake:** keep a handler's events in the world that answered the call ([82fb463](https://github.com/Msgaihede/mtg-grimoire/commit/82fb463ab561fca184e4d64a577c21e7d4972a12)), closes [#1191](https://github.com/Msgaihede/mtg-grimoire/issues/1191)
* **fake:** match collection_set_folder_many to set_entries_folder ([577146c](https://github.com/Msgaihede/mtg-grimoire/commit/577146c78475fe76e7fc0dd0113794e49ada4e82))
* **fake:** match collection_set_folder_many to set_entries_folder ([5f30bac](https://github.com/Msgaihede/mtg-grimoire/commit/5f30bac86a310e8e723d3a3db481b8c9d580edcb)), closes [#1190](https://github.com/Msgaihede/mtg-grimoire/issues/1190)
* **fake:** stamp deck history past the seeded "today" rows ([5a4952d](https://github.com/Msgaihede/mtg-grimoire/commit/5a4952df814a410fe1d76402f4e47fd7d892d324))
* **fake:** stamp deck history past the seeded "today" rows ([b7614cf](https://github.com/Msgaihede/mtg-grimoire/commit/b7614cf0d2b3311f2f8a19c131fd983281325159)), closes [#1189](https://github.com/Msgaihede/mtg-grimoire/issues/1189)
* give quick search's recent cards a query key of its own ([084255e](https://github.com/Msgaihede/mtg-grimoire/commit/084255e37346cca245561ccde3c177b3dbdfd95b))
* give quick search's recent cards a query key of its own ([b27117a](https://github.com/Msgaihede/mtg-grimoire/commit/b27117ab3d07937b7d8742e37650169adfae69b8)), closes [#1170](https://github.com/Msgaihede/mtg-grimoire/issues/1170)
* **import:** preview the list the press resolved, not the box as it is now ([a1c1193](https://github.com/Msgaihede/mtg-grimoire/commit/a1c11931d9ff9c5f63c0b96f7f3cdc5c319f3d40))
* **import:** preview the list the press resolved, not the box as it is now ([6914c6e](https://github.com/Msgaihede/mtg-grimoire/commit/6914c6e13b6ef4deffab5f3b75b1a8c7647f6ed7)), closes [#1172](https://github.com/Msgaihede/mtg-grimoire/issues/1172)
* **import:** read MTGO .dek XML by its &lt;Cards&gt; elements ([271b358](https://github.com/Msgaihede/mtg-grimoire/commit/271b358ec2ffcf007ead1cdf84700bb45ebade53))
* **import:** read MTGO .dek XML by its &lt;Cards&gt; elements ([5bbb953](https://github.com/Msgaihede/mtg-grimoire/commit/5bbb95321ba7d8edd9abd69960030598917a74c1)), closes [#1175](https://github.com/Msgaihede/mtg-grimoire/issues/1175)
* keep a folded wishlist line's notes and list the fold ([a633027](https://github.com/Msgaihede/mtg-grimoire/commit/a6330276f3664129472e75b6c1c33f9e62bb2f87))
* keep a folded wishlist line's notes and list the fold ([02e8200](https://github.com/Msgaihede/mtg-grimoire/commit/02e8200f03e56cdbad0152ba23dc546afea83dc5)), closes [#1176](https://github.com/Msgaihede/mtg-grimoire/issues/1176)
* merge-main hook matches only a real `git commit` command ([220286d](https://github.com/Msgaihede/mtg-grimoire/commit/220286df9ff9fcaae4657547455c5d183eb2436b))
* merge-main hook matches only a real `git commit` command ([b964375](https://github.com/Msgaihede/mtg-grimoire/commit/b964375c39b7d59bbee3f407c3c4df853009a09e)), closes [#1200](https://github.com/Msgaihede/mtg-grimoire/issues/1200)
* **relay:** sweep expired claim codes and dead rows' Patreon tokens ([0ef3f3f](https://github.com/Msgaihede/mtg-grimoire/commit/0ef3f3fbedea4d190d05a3add2481fffd8cbd7d3))
* **relay:** sweep expired claim codes and dead rows' Patreon tokens ([1cd7222](https://github.com/Msgaihede/mtg-grimoire/commit/1cd722271fe1cf207133225e2bce028483181261)), closes [#1195](https://github.com/Msgaihede/mtg-grimoire/issues/1195)
* **release:** build and deploy the commit release-please tagged ([e9e2b9a](https://github.com/Msgaihede/mtg-grimoire/commit/e9e2b9a2863718f0b0e036980c67c1a41be5113d))
* **release:** build and deploy the commit release-please tagged ([da8dcbc](https://github.com/Msgaihede/mtg-grimoire/commit/da8dcbc039785d43e2aa8c5aa25b6a16385da1bc)), closes [#1197](https://github.com/Msgaihede/mtg-grimoire/issues/1197)
* **release:** web-deploy refuses to go live when the infra Workers did not deploy ([601aa75](https://github.com/Msgaihede/mtg-grimoire/commit/601aa7516308c50bca176e53a4c91d0deceef733))
* **release:** web-deploy refuses to go live when the infra Workers did not deploy ([209fb81](https://github.com/Msgaihede/mtg-grimoire/commit/209fb8145e83710b7d3d09f05d09545e4e095f59)), closes [#1198](https://github.com/Msgaihede/mtg-grimoire/issues/1198)
* resume a part-failed binder import and wishlist add instead of re-writing what landed ([bd0a307](https://github.com/Msgaihede/mtg-grimoire/commit/bd0a307517a30c8e8e440dd80d95e1b6a457f69f))
* resume a part-failed binder import and wishlist add instead of re-writing what landed ([ec5a4fe](https://github.com/Msgaihede/mtg-grimoire/commit/ec5a4fec85c065618c0cfd1617738752f2c64d78)), closes [#1173](https://github.com/Msgaihede/mtg-grimoire/issues/1173)
* run the conflict-marker guard and post-commit merge hook on PowerShell too ([ef977c3](https://github.com/Msgaihede/mtg-grimoire/commit/ef977c3698bfd40627b769bd163a619d9db2ce73))
* run the conflict-marker guard and post-commit merge hook on PowerShell too ([384dcd5](https://github.com/Msgaihede/mtg-grimoire/commit/384dcd51da9715723e9fd80cf4f8bf4216fea760)), closes [#1199](https://github.com/Msgaihede/mtg-grimoire/issues/1199)
* **scanner:** give the replay's Neural session files that outlive it ([715b055](https://github.com/Msgaihede/mtg-grimoire/commit/715b055616b0cdf48743fbb03485ca4c68417e80))
* **settings:** refresh the wishlist after clearing decks or the collection ([f86119e](https://github.com/Msgaihede/mtg-grimoire/commit/f86119e422e48a4632503c1c64e9c24f8ea3025e))
* **settings:** refresh the wishlist after clearing decks or the collection ([04b447b](https://github.com/Msgaihede/mtg-grimoire/commit/04b447bde4c21b0359a227558f21bbbf0b13ed87)), closes [#1179](https://github.com/Msgaihede/mtg-grimoire/issues/1179)
* **share-worker:** delete a withdrawn share's snapshots before clearing its key ([6f895c6](https://github.com/Msgaihede/mtg-grimoire/commit/6f895c6f8ba7144c7be9b939c7ae9a293c5d456c))
* **share-worker:** delete a withdrawn share's snapshots before clearing its key ([abcd541](https://github.com/Msgaihede/mtg-grimoire/commit/abcd541ed3bc0ac689a651ff31f99a0bd1514e59)), closes [#1193](https://github.com/Msgaihede/mtg-grimoire/issues/1193)
* **share-worker:** move lapsed shares in two set-based statements ([04365c8](https://github.com/Msgaihede/mtg-grimoire/commit/04365c8945373390db27930d63514563e7de1c3a))
* **share-worker:** move lapsed shares in two set-based statements ([1766dec](https://github.com/Msgaihede/mtg-grimoire/commit/1766decf9392dd8155f5720e0083830e98421998)), closes [#1194](https://github.com/Msgaihede/mtg-grimoire/issues/1194)
* **transfer:** write the commander as an MTGO SB: line ([931f1c1](https://github.com/Msgaihede/mtg-grimoire/commit/931f1c10a164d9d9fc0cb14af401384599f1f4c4))
* **transfer:** write the commander as an MTGO SB: line ([b9ea25f](https://github.com/Msgaihede/mtg-grimoire/commit/b9ea25f7d4659dc9db08c5f4668774632792f7b5)), closes [#1180](https://github.com/Msgaihede/mtg-grimoire/issues/1180)
* **ui:** keep Tab inside a dialog past a roving radio group ([2c9f3ba](https://github.com/Msgaihede/mtg-grimoire/commit/2c9f3bae446c6422e2a668240555af43aca2bd20))
* **ui:** keep Tab inside a dialog past a roving radio group ([0404447](https://github.com/Msgaihede/mtg-grimoire/commit/04044475ff7ea9e0b6b22dad80eb230aaa037d4e)), closes [#1184](https://github.com/Msgaihede/mtg-grimoire/issues/1184)
* **ui:** rename quickSearch.ts so the Windows build resolves QuickSearch ([6e96144](https://github.com/Msgaihede/mtg-grimoire/commit/6e96144f65285d5a88bfe7210a45464af454f24a))
* write Archidekt pile headings only when Category is chosen ([81ab70d](https://github.com/Msgaihede/mtg-grimoire/commit/81ab70d566c45338613ca85bb75ea006b1b6ed54))
* write Archidekt pile headings only when Category is chosen ([b9b1cc0](https://github.com/Msgaihede/mtg-grimoire/commit/b9b1cc0f37020560d6ca51c561a381eb28c208db)), closes [#1178](https://github.com/Msgaihede/mtg-grimoire/issues/1178)

## [0.56.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.55.0...v0.56.0) (2026-10-19)


### Features

* **sync:** a signed roster document per epoch, and device capabilities ([a258a50](https://github.com/Msgaihede/mtg-grimoire/commit/a258a508952fae01a3c303e8ef8a717cbd9ed293))
* **sync:** a signed roster document per epoch, and device capabilities ([7d53097](https://github.com/Msgaihede/mtg-grimoire/commit/7d53097ad5f1b7b87b526c3bd1907800b5d541bb))
* **sync:** sign every envelope with a per-device Ed25519 key ([84ec1f7](https://github.com/Msgaihede/mtg-grimoire/commit/84ec1f79ddaf054b9f40b981c3412fa964a31705))
* **sync:** sign every envelope with a per-device Ed25519 key ([9d8bb90](https://github.com/Msgaihede/mtg-grimoire/commit/9d8bb901211aa67e541aa8239413b53222b714a2))


### Bug Fixes

* **relay:** bind push and ack to the token's device, and bound an ack's cursor ([eecc8fd](https://github.com/Msgaihede/mtg-grimoire/commit/eecc8fdb2e9ff2b28621767b379bcb6b7c743abd))
* **relay:** bind push and ack to the token's device, and bound an ack's cursor ([f0d6333](https://github.com/Msgaihede/mtg-grimoire/commit/f0d6333c5fa621238d25afcecacd3c64431770b8))
* **relay:** date /token grants from before the door's credential check ([aba3a7f](https://github.com/Msgaihede/mtg-grimoire/commit/aba3a7ff0fcee9bfbc18d94e1a9f8c9ad0f9fdcb))
* **relay:** order share-gate grants by group epoch ([72e4023](https://github.com/Msgaihede/mtg-grimoire/commit/72e40233dfbd4829c4ddf2985bcb58185763864f))
* **relay:** order share-gate grants by group epoch instead of mint time ([a668745](https://github.com/Msgaihede/mtg-grimoire/commit/a668745d2e6bf33c61450092b5a51bebb13245e7))
* **relay:** record a rotation's writes in one D1 batch ([cb2221a](https://github.com/Msgaihede/mtg-grimoire/commit/cb2221aaaaaf12a3f6e2120f9cf6b62337023efa))
* **relay:** record a rotation's writes in one D1 batch ([22cc139](https://github.com/Msgaihede/mtg-grimoire/commit/22cc139890d94f133b1f9944e12abb5021e5d970))
* **relay:** refuse a push under a token the group's newest rotation has outlived ([084f791](https://github.com/Msgaihede/mtg-grimoire/commit/084f7912069005ad861cd08a3b38c6c2fcdff045))
* **relay:** refuse a push under a token the group's newest rotation has outlived ([73ad263](https://github.com/Msgaihede/mtg-grimoire/commit/73ad26307505d0cf9e15035825dac4309e66ea8f))


### Reverts

* **sync:** back out signed envelopes and the signed roster ([4af902c](https://github.com/Msgaihede/mtg-grimoire/commit/4af902c07331ee8f4f5aa8e122c183d9c2117d15))
* **sync:** back out signed envelopes and the signed roster ([779af2a](https://github.com/Msgaihede/mtg-grimoire/commit/779af2a346b30ceaa20cd853c1086e8af3e65122))

## [0.55.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.54.0...v0.55.0) (2026-10-17)


### Features

* **ui:** add a centred header quick search across decks, cards and settings ([#1098](https://github.com/Msgaihede/mtg-grimoire/issues/1098)) ([601f630](https://github.com/Msgaihede/mtg-grimoire/commit/601f630fb956e8531c75db94be0c74153be448de))
* **ui:** centred header quick search across decks, cards and settings ([edd56d3](https://github.com/Msgaihede/mtg-grimoire/commit/edd56d36e600bd0aca320f22f87acfebcc20b8e1))

## [0.54.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.53.0...v0.54.0) (2026-10-17)


### Features

* draw targeting arrows from stack items to their targets ([e10d646](https://github.com/Msgaihede/mtg-grimoire/commit/e10d64668919dadc0e6bc6d99d622577661cb274))
* draw targeting arrows from stack items to their targets ([7dd6f86](https://github.com/Msgaihede/mtg-grimoire/commit/7dd6f865b7ec2e7ca13e831615858e388440089a)), closes [#1071](https://github.com/Msgaihede/mtg-grimoire/issues/1071)
* foretell cards and cast them from exile in a game ([2626636](https://github.com/Msgaihede/mtg-grimoire/commit/26266363df205227ef4d3450b3ff470b23ccfede))
* foretell cards and cast them from exile in a game ([1fad680](https://github.com/Msgaihede/mtg-grimoire/commit/1fad6800e9ce3a068125736751e858e9c6884758)), closes [#1077](https://github.com/Msgaihede/mtg-grimoire/issues/1077)
* **playtesting:** border the cards the rules engine plays only in part ([710c48c](https://github.com/Msgaihede/mtg-grimoire/commit/710c48ca50b159c5d978d05bf7c68970337c6ccf))
* **playtesting:** border the cards the rules engine plays only in part ([f7785ff](https://github.com/Msgaihede/mtg-grimoire/commit/f7785ff1e16d8d01409ee4dc25bf60c12f4b099c)), closes [#1093](https://github.com/Msgaihede/mtg-grimoire/issues/1093)
* **playtesting:** mark decks and cards the rules engine plays only in part ([#1084](https://github.com/Msgaihede/mtg-grimoire/issues/1084)) ([ae63c0b](https://github.com/Msgaihede/mtg-grimoire/commit/ae63c0b6d4a32bb7c3fa4144d2d0c599989ab7c0)), closes [#1078](https://github.com/Msgaihede/mtg-grimoire/issues/1078)
* **playtesting:** tuck Auras and Equipment under the card they're attached to ([79ae9ee](https://github.com/Msgaihede/mtg-grimoire/commit/79ae9eee52543f112a141afe5a3a9c50203ca37c))
* **playtesting:** tuck Auras and Equipment under the card they're attached to ([ca502ff](https://github.com/Msgaihede/mtg-grimoire/commit/ca502ff7f023e7f72f834f5fc9b467f6c38b6814)), closes [#1073](https://github.com/Msgaihede/mtg-grimoire/issues/1073)
* **search:** filter cards by Universes Beyond or Universes Within ([aabbd97](https://github.com/Msgaihede/mtg-grimoire/commit/aabbd97a4d2ac6772dcdb724c98c614b9f8775d4))
* **search:** filter cards by Universes Beyond or Universes Within ([5b4bd68](https://github.com/Msgaihede/mtg-grimoire/commit/5b4bd684437b6ecb063b2901339d1dbafc85c4eb))
* unify goldfishing and playtesting into one game with a sandbox mode ([61fbfe6](https://github.com/Msgaihede/mtg-grimoire/commit/61fbfe68341513d1e66d6815129f2779b58348e3))
* unify goldfishing and playtesting into one game with a sandbox mode ([a69713e](https://github.com/Msgaihede/mtg-grimoire/commit/a69713e36e8608bae6a74a17d754ba87b2276331))


### Bug Fixes

* cast a card played unpaid in the sandbox, so its cast and enter triggers happen ([460dcf1](https://github.com/Msgaihede/mtg-grimoire/commit/460dcf116736852e3990c02c170a2a361541cc85))
* cast a card played unpaid in the sandbox, so its cast and enter triggers happen ([c40960a](https://github.com/Msgaihede/mtg-grimoire/commit/c40960ab83664ff5ecb614ea5dd4bf123eca997f)), closes [#1075](https://github.com/Msgaihede/mtg-grimoire/issues/1075)
* **playtest:** ask a keep-within-total-power sacrifice as a pick of creatures ([e590e61](https://github.com/Msgaihede/mtg-grimoire/commit/e590e610fe08239231a8d3fbe2a0010c01f0c0b4))
* **playtest:** ask a keep-within-total-power sacrifice as a pick of creatures ([2d981a6](https://github.com/Msgaihede/mtg-grimoire/commit/2d981a66bc9e827ea9b5522498fa9c2d2c60918e)), closes [#1079](https://github.com/Msgaihede/mtg-grimoire/issues/1079)
* **playtesting:** draw the zone columns' cards at the table's card size ([#1095](https://github.com/Msgaihede/mtg-grimoire/issues/1095)) ([58f9df7](https://github.com/Msgaihede/mtg-grimoire/commit/58f9df78917eb059c565e5c4ee53031dad6093f0))
* **playtesting:** offer the overload cost as its own answer when casting ([aee9e38](https://github.com/Msgaihede/mtg-grimoire/commit/aee9e38587ad43bb110a45704a11b942b50dc047))
* **playtesting:** offer the overload cost as its own answer when casting ([f980ae5](https://github.com/Msgaihede/mtg-grimoire/commit/f980ae5fd70b013dfa7162f2b32fb86afd7b8559)), closes [#1072](https://github.com/Msgaihede/mtg-grimoire/issues/1072)
* record a watched card's price as soon as it is chosen ([ce1b9b0](https://github.com/Msgaihede/mtg-grimoire/commit/ce1b9b018a782e29406871b7807cd5f6516fd8d2))
* record a watched card's price as soon as it is chosen ([90df4ca](https://github.com/Msgaihede/mtg-grimoire/commit/90df4cad74d088e8afa61d94f71eb6a8ffca1547)), closes [#1080](https://github.com/Msgaihede/mtg-grimoire/issues/1080)
* tell stacked triggers apart by what set each off ([f9e353e](https://github.com/Msgaihede/mtg-grimoire/commit/f9e353e3f4027bf278a2f192c687709ad55e077b))
* tell stacked triggers apart by what set each off ([799706b](https://github.com/Msgaihede/mtg-grimoire/commit/799706bd31bf87d2ece8700ccf3e136e1ff1de6d)), closes [#1076](https://github.com/Msgaihede/mtg-grimoire/issues/1076)

## [0.53.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.52.0...v0.53.0) (2026-10-15)


### Features

* **folders:** combine folder rules with AND/OR groups ([6bdeba3](https://github.com/Msgaihede/mtg-grimoire/commit/6bdeba3a115fc78fe138498dbf6f46e7c5a44ea7))
* **folders:** combine folder rules with AND/OR groups ([abf7390](https://github.com/Msgaihede/mtg-grimoire/commit/abf73909b8fcfeebed4f8d98ca3495000c8bfe24)), closes [#1053](https://github.com/Msgaihede/mtg-grimoire/issues/1053)
* **scanner:** find the title in the card's top quarter when a resolve names no card ([d4b5a9f](https://github.com/Msgaihede/mtg-grimoire/commit/d4b5a9ff348fd29538f5960b95e3a0104205300e))
* **scanner:** find the title in the card's top quarter when a resolve names no card ([bf42c33](https://github.com/Msgaihede/mtg-grimoire/commit/bf42c33af9b219343f907e3ac7b6bacdd66cca95))
* **scanner:** list a set's promo after the printing it stamps when the hash ties them ([e5adde2](https://github.com/Msgaihede/mtg-grimoire/commit/e5adde293ed0d66b0e3be7b5204a47304b12f548))
* **scanner:** list a set's promo after the printing it stamps when the hash ties them ([72f5034](https://github.com/Msgaihede/mtg-grimoire/commit/72f5034cd1ccb2f73785e5836560512c1150f3de))
* **shelves:** make Add folder's parent clear and let a run of folders be added in one go ([e632e85](https://github.com/Msgaihede/mtg-grimoire/commit/e632e85818cb8d54b6f0876427172e41351f20cd))
* **shelves:** make Add folder's parent clear and let a run of folders be added in one go ([75d4d98](https://github.com/Msgaihede/mtg-grimoire/commit/75d4d984a1f8eff32859d3f18d8d08935ea6d7b8))
* show a folder's rule breakers by pressing its rules badge ([df72356](https://github.com/Msgaihede/mtg-grimoire/commit/df7235624869f1b763c459c9475924c4acf76323))
* show a folder's rule breakers by pressing its rules badge ([feb537c](https://github.com/Msgaihede/mtg-grimoire/commit/feb537cd68042f7d3abfce998fcf888fce52c979)), closes [#1057](https://github.com/Msgaihede/mtg-grimoire/issues/1057)
* show wishlist copies held by decks or locked folders as a lighter chip ([ae03f14](https://github.com/Msgaihede/mtg-grimoire/commit/ae03f1450958c1923f4b65abd0bb8af9a58dd1e0))
* show wishlist copies held by decks or locked folders as a lighter chip ([bb74b4e](https://github.com/Msgaihede/mtg-grimoire/commit/bb74b4e36f5ecde1977f6a88a03a36b3426cadf7)), closes [#1054](https://github.com/Msgaihede/mtg-grimoire/issues/1054)
* **wishlist:** say where owned copies are filed on the owned chips' hover ([bc1de24](https://github.com/Msgaihede/mtg-grimoire/commit/bc1de244b7b78ee74316424c575024c695ca679b))
* **wishlist:** say where owned copies are filed on the owned chips' hover ([ebd3a29](https://github.com/Msgaihede/mtg-grimoire/commit/ebd3a294d9d3533162cec554a4ebd7e9cdd38c61)), closes [#1055](https://github.com/Msgaihede/mtg-grimoire/issues/1055)


### Bug Fixes

* count only same-finish copies as owned in the shared view ([52ec1d3](https://github.com/Msgaihede/mtg-grimoire/commit/52ec1d34c3a53c813d9f671de375ffb3c199d328))
* count only same-finish copies as owned in the shared view ([04125a7](https://github.com/Msgaihede/mtg-grimoire/commit/04125a71421ae1d014e77207ba9c2a4d348c8230)), closes [#1056](https://github.com/Msgaihede/mtg-grimoire/issues/1056)
* **scanner:** keep an Exact decision while the hash goes on naming the card it preferred ([8d4cff7](https://github.com/Msgaihede/mtg-grimoire/commit/8d4cff749b487558fe8ad295df7833d7fca4f669))
* **scanner:** keep an Exact decision while the hash goes on naming the card it preferred ([42999ce](https://github.com/Msgaihede/mtg-grimoire/commit/42999ce9245f3fe3405b3b635077bc6b8b0e6704))

## [0.52.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.51.0...v0.52.0) (2026-10-15)


### Features

* add a mana table to the goldfish and playtest boards ([6409eff](https://github.com/Msgaihede/mtg-grimoire/commit/6409eff0bda4f18602a66780c075012a70ffe427))
* add a mana table to the goldfish and playtest boards ([5246049](https://github.com/Msgaihede/mtg-grimoire/commit/52460499cdbac797996394692ec732ced8821239)), closes [#1002](https://github.com/Msgaihede/mtg-grimoire/issues/1002)
* **collection:** remove the Open a shared collection button ([9d443d3](https://github.com/Msgaihede/mtg-grimoire/commit/9d443d3f82519c19a76195ee409c7bdadce9f3a5))
* **collection:** remove the Open a shared collection button ([c9788ca](https://github.com/Msgaihede/mtg-grimoire/commit/c9788ca2960c96bbcadef961e1422cee75ad907f)), closes [#1028](https://github.com/Msgaihede/mtg-grimoire/issues/1028)
* draw the unreleased chip in the rule-break mark's style ([8cfb4c8](https://github.com/Msgaihede/mtg-grimoire/commit/8cfb4c8c8c30bbc5bfe57bbe94bf191930d40f6f))
* draw the unreleased chip in the rule-break mark's style ([4d421ee](https://github.com/Msgaihede/mtg-grimoire/commit/4d421eea9c411f56a55a1264e5225b7be84cf5df))
* four-player Commander games in the playtesting tool ([#1043](https://github.com/Msgaihede/mtg-grimoire/issues/1043)) ([9f13795](https://github.com/Msgaihede/mtg-grimoire/commit/9f1379565e242395c09b814b3115a07394d398d8)), closes [#994](https://github.com/Msgaihede/mtg-grimoire/issues/994)
* grow the playtest board's zone cards a fifth ([ad6487c](https://github.com/Msgaihede/mtg-grimoire/commit/ad6487c9adaf109cfbb68151c4830672f3cda816))
* grow the playtest board's zone cards a fifth ([941cd0c](https://github.com/Msgaihede/mtg-grimoire/commit/941cd0c8ae0d895ba9689b1d936ca952147dfbef)), closes [#992](https://github.com/Msgaihede/mtg-grimoire/issues/992)
* name triggers and show their pictures in playtest prompts ([cae8c4c](https://github.com/Msgaihede/mtg-grimoire/commit/cae8c4c36f7138c6e21f6c95f185c16a278a8a82))
* name triggers and show their pictures in playtest prompts ([46fe563](https://github.com/Msgaihede/mtg-grimoire/commit/46fe563c81cc8b68798656fe1561eb27f0cbb4a3)), closes [#1027](https://github.com/Msgaihede/mtg-grimoire/issues/1027)
* **playtesting:** stack up to five cards in a pile and enlarge its quantity chip ([df0d32a](https://github.com/Msgaihede/mtg-grimoire/commit/df0d32a5f26103f0cf41c377cde7e64f888d6ff2))
* **playtesting:** stack up to five cards in a pile and enlarge its quantity chip ([60b47d5](https://github.com/Msgaihede/mtg-grimoire/commit/60b47d581870815d12a144c879b0aa461bc2d7bd)), closes [#1001](https://github.com/Msgaihede/mtg-grimoire/issues/1001)
* **playtesting:** undo and redo on the goldfish and playtest boards ([3f9cee0](https://github.com/Msgaihede/mtg-grimoire/commit/3f9cee0add100bc5fd96820c2285bcc02e285e77))
* **playtesting:** undo and redo on the goldfish and playtest boards ([#1022](https://github.com/Msgaihede/mtg-grimoire/issues/1022)) ([802a58c](https://github.com/Msgaihede/mtg-grimoire/commit/802a58c258a6bbbaa24e66b2215133213c7af0e4))
* **playtest:** take a question's only answer without asking ([#1040](https://github.com/Msgaihede/mtg-grimoire/issues/1040)) ([53ce767](https://github.com/Msgaihede/mtg-grimoire/commit/53ce7672588aaa31865c4a0861232d41ff93a9b9)), closes [#999](https://github.com/Msgaihede/mtg-grimoire/issues/999)
* **scanner:** lay a waiting tile across the whole tray and put removes top right ([cd1da8c](https://github.com/Msgaihede/mtg-grimoire/commit/cd1da8c56bd92853d826fc55eb93e4720d4847bb))
* **scanner:** lay a waiting tile across the whole tray and put removes top right ([4f91f49](https://github.com/Msgaihede/mtg-grimoire/commit/4f91f49664597e3c9344b99519f482f4d07c84f1)), closes [#1004](https://github.com/Msgaihede/mtg-grimoire/issues/1004)
* **scanner:** match a quad at 0.85 too, for a card deep in its pocket ([d756b96](https://github.com/Msgaihede/mtg-grimoire/commit/d756b964c9efede2258f7fc9417d552af050af82))
* **scanner:** match a quad at 0.85 too, for a card deep in its pocket ([999e446](https://github.com/Msgaihede/mtg-grimoire/commit/999e4467e2c49409bab40083bb73825a95275345))
* **scanner:** read an inner box as the card it implies, and hold back crowded hash-only answers ([#1046](https://github.com/Msgaihede/mtg-grimoire/issues/1046)) ([f4ea621](https://github.com/Msgaihede/mtg-grimoire/commit/f4ea6211cd8ce569b021fb78934c74cdef79352b))
* share a deck read-only, drawn as a deck ([0d35430](https://github.com/Msgaihede/mtg-grimoire/commit/0d35430b0cfbff3d3ed9257324c376209f58d14b))
* share a deck read-only, drawn as a deck ([#1032](https://github.com/Msgaihede/mtg-grimoire/issues/1032)) ([ab858cf](https://github.com/Msgaihede/mtg-grimoire/commit/ab858cf9ffd9192295c57b62463437343a3a8578))
* **share:** keep shared folders up to date automatically ([8027e43](https://github.com/Msgaihede/mtg-grimoire/commit/8027e436514a5cc6a323d6a08878dfeec06f2563))
* **share:** keep shared folders up to date automatically ([a1ae73e](https://github.com/Msgaihede/mtg-grimoire/commit/a1ae73ef0c3969637a8c4f2c1110942ab8196ac5))
* **share:** name collection and wishlist folders in the OpenGraph card ([82e9a23](https://github.com/Msgaihede/mtg-grimoire/commit/82e9a23a0563f231c57163d9ad9c15ccf2f62ef2))
* **share:** name collection and wishlist folders in the OpenGraph card ([95c0c5e](https://github.com/Msgaihede/mtg-grimoire/commit/95c0c5e87f51eedae0a962d260d78ca564f09409)), closes [#1019](https://github.com/Msgaihede/mtg-grimoire/issues/1019)


### Bug Fixes

* preview opening-hand cards on hover in goldfish and playtest ([983f3d6](https://github.com/Msgaihede/mtg-grimoire/commit/983f3d6df5e7cd2515b23afd35fa9c7ce644ae33))
* preview opening-hand cards on hover in goldfish and playtest ([7c4163c](https://github.com/Msgaihede/mtg-grimoire/commit/7c4163c387f58522a49a696e089a471f403cb91c)), closes [#1023](https://github.com/Msgaihede/mtg-grimoire/issues/1023)
* tell the goldfish's own turn and rules life changes in the game log ([724853c](https://github.com/Msgaihede/mtg-grimoire/commit/724853c1e0a7e77061873cc1a20625c61cf87da5))
* tell the goldfish's own turn and rules life changes in the game log ([bf4eb8f](https://github.com/Msgaihede/mtg-grimoire/commit/bf4eb8f18ce6235c5bb86067a2d3a51db1aea979)), closes [#1026](https://github.com/Msgaihede/mtg-grimoire/issues/1026)
* **update:** stop Check now staying greyed out after launch ([0d4b41f](https://github.com/Msgaihede/mtg-grimoire/commit/0d4b41f6f44c1220d0b9bca043520c828fb5d101))
* **update:** stop Check now staying greyed out after launch ([#1033](https://github.com/Msgaihede/mtg-grimoire/issues/1033)) ([edb8d5a](https://github.com/Msgaihede/mtg-grimoire/commit/edb8d5ab48320f9b7f61b714f822e12be2269b55))

## [0.51.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.50.0...v0.51.0) (2026-10-14)


### Features

* always show the source dialog for a card's Pull from collection ([c92381a](https://github.com/Msgaihede/mtg-grimoire/commit/c92381ae97b73c6fe2e542564bec101d4733c479))
* always show the source dialog for a card's Pull from collection ([3142804](https://github.com/Msgaihede/mtg-grimoire/commit/31428041af8a6dce0daa8f3538218b030a874ecf)), closes [#987](https://github.com/Msgaihede/mtg-grimoire/issues/987)
* **ci:** announce a release to several Discord webhooks ([ea2e883](https://github.com/Msgaihede/mtg-grimoire/commit/ea2e883161a48df5f5bede1c14793fbdf903489d))
* **ci:** announce a release to several Discord webhooks ([d5a54e2](https://github.com/Msgaihede/mtg-grimoire/commit/d5a54e2075ca1778fa1867a188469b15b1849e99))
* **decks:** colour the missing figure by where else the card is owned ([4a4f3ea](https://github.com/Msgaihede/mtg-grimoire/commit/4a4f3ea07d8bf161bb7365b20692c09e20315d51))
* **decks:** colour the missing figure by where else the card is owned ([5599e4c](https://github.com/Msgaihede/mtg-grimoire/commit/5599e4ce81d907980319e7d0f057380519d12fd7)), closes [#986](https://github.com/Msgaihede/mtg-grimoire/issues/986)
* **folders:** add rules to collection and wishlist folders ([d4f8fd9](https://github.com/Msgaihede/mtg-grimoire/commit/d4f8fd957eea53d54202d0e1df85640ee1573b9b))
* **folders:** add rules to collection and wishlist folders ([f0c03a4](https://github.com/Msgaihede/mtg-grimoire/commit/f0c03a4e4f4cce70fa5834a212fb7661e6e503cd)), closes [#980](https://github.com/Msgaihede/mtg-grimoire/issues/980)
* let the opening hand fill the board in goldfishing and playtesting ([4af9976](https://github.com/Msgaihede/mtg-grimoire/commit/4af9976fe3e362611193bedded218428fa53d02c))
* let the opening hand fill the board in goldfishing and playtesting ([fe530fd](https://github.com/Msgaihede/mtg-grimoire/commit/fe530fd26c3e64aa161dc15814d1a966d8191b33)), closes [#993](https://github.com/Msgaihede/mtg-grimoire/issues/993)
* **light:** Archive and Scan history on the phone's Scanner page ([#989](https://github.com/Msgaihede/mtg-grimoire/issues/989)) ([e9873b6](https://github.com/Msgaihede/mtg-grimoire/commit/e9873b6d74c36040c5fd913a1985e99e7e49ac2e))
* **light:** Archive and Scan history on the phone's Scanner page ([#989](https://github.com/Msgaihede/mtg-grimoire/issues/989)) ([5ccff96](https://github.com/Msgaihede/mtg-grimoire/commit/5ccff96e9034d26fa923c69a6bc0243a83e2a484))
* **scanner:** add a card to the tray by hand ([d1d6c0e](https://github.com/Msgaihede/mtg-grimoire/commit/d1d6c0ee982277071fec055c00b414169bdfdd7d))
* **scanner:** add a card to the tray by hand ([#978](https://github.com/Msgaihede/mtg-grimoire/issues/978)) ([99d8032](https://github.com/Msgaihede/mtg-grimoire/commit/99d8032a28b1c0252b92862d01ee00d9e4212b4c))
* **scanner:** add a Skip promos filter beside the set picker ([ccad29a](https://github.com/Msgaihede/mtg-grimoire/commit/ccad29abc3aee4c7b1e20cc528be860077206d4c))
* **scanner:** add a Skip promos filter beside the set picker ([ea26bd0](https://github.com/Msgaihede/mtg-grimoire/commit/ea26bd071fae1602d8a5594b0ad5e185ed678f2f)), closes [#981](https://github.com/Msgaihede/mtg-grimoire/issues/981)
* **scanner:** keep a scan history, with Archive and a History dialog ([#989](https://github.com/Msgaihede/mtg-grimoire/issues/989)) ([1d927d4](https://github.com/Msgaihede/mtg-grimoire/commit/1d927d4be97394325df222fb831a55720bef1bb8))
* **scanner:** keep a scan history, with Archive and a History dialog ([#989](https://github.com/Msgaihede/mtg-grimoire/issues/989)) ([ccde73e](https://github.com/Msgaihede/mtg-grimoire/commit/ccde73ee0f8249723344dd6635a819d3247dbca6))
* **scanner:** pause recognition while the Send scan dialog is open ([9066e05](https://github.com/Msgaihede/mtg-grimoire/commit/9066e05cb86782a43cc873234253ca406867abc5))
* **scanner:** pause recognition while the Send scan dialog is open ([e97e68c](https://github.com/Msgaihede/mtg-grimoire/commit/e97e68c352ef11d7ac50a421cdec3ac287992102)), closes [#977](https://github.com/Msgaihede/mtg-grimoire/issues/977)
* show collection-count chips on wishlist cards ([1e6f60f](https://github.com/Msgaihede/mtg-grimoire/commit/1e6f60fabf892ef697a299d95f5d833a50ac8eec))
* show collection-count chips on wishlist cards ([227d936](https://github.com/Msgaihede/mtg-grimoire/commit/227d93631f46bfd338299c2c00d5871ab52f464b)), closes [#988](https://github.com/Msgaihede/mtg-grimoire/issues/988)
* show label colour swatches in the deck editor's label filter chips ([fe9da14](https://github.com/Msgaihede/mtg-grimoire/commit/fe9da1401fd8b72c47e7bdbaddb13e258ce1900b))
* show label colour swatches in the deck editor's label filter chips ([3fdda09](https://github.com/Msgaihede/mtg-grimoire/commit/3fdda09eea94f3c60eb9a1c0f21d7d882428b85e)), closes [#995](https://github.com/Msgaihede/mtg-grimoire/issues/995)


### Bug Fixes

* a still sample ends a header swipe's flick even at the same timestamp ([d8e9864](https://github.com/Msgaihede/mtg-grimoire/commit/d8e986416731be511a2af45a6f351cfe60b22687))
* a still sample ends a header swipe's flick even at the same timestamp ([2c2cc39](https://github.com/Msgaihede/mtg-grimoire/commit/2c2cc398f06956fe9547bf4580cdd2d2082ea94c))
* **decks:** filter the deck to missing cards from the ledger's "N missing" ([4ca111c](https://github.com/Msgaihede/mtg-grimoire/commit/4ca111c20bba1f8724e5abe647129968677382bf))
* **decks:** filter the deck to missing cards from the ledger's "N missing" ([fc8698d](https://github.com/Msgaihede/mtg-grimoire/commit/fc8698d5446c31ed28073bd4445a5b3c4e04c619)), closes [#985](https://github.com/Msgaihede/mtg-grimoire/issues/985)
* draw tooltips above the window caption bar ([885624b](https://github.com/Msgaihede/mtg-grimoire/commit/885624b6c512ccb5d5c20d74851fb451c98124a6))
* draw tooltips above the window caption bar ([d0d0a5e](https://github.com/Msgaihede/mtg-grimoire/commit/d0d0a5e552cb936d6d81628493b8aada76b147c7)), closes [#976](https://github.com/Msgaihede/mtg-grimoire/issues/976)
* playtesting and goldfishing draw tokens in the deck's printings ([5fdeeb7](https://github.com/Msgaihede/mtg-grimoire/commit/5fdeeb7ff0f2342234bcd545cabc72aaf20b7fdf))
* playtesting and goldfishing draw tokens in the deck's printings ([dc020fb](https://github.com/Msgaihede/mtg-grimoire/commit/dc020fb6e14d30a6f797a32d17a0d620bbb5bfcb)), closes [#991](https://github.com/Msgaihede/mtg-grimoire/issues/991)
* price a nonfoil copy of a foil- or etched-only printing at its sold finish ([46bdf4d](https://github.com/Msgaihede/mtg-grimoire/commit/46bdf4d35c9a7bf98f457b61c62dd4cbb9903b09))
* price a nonfoil copy of a foil- or etched-only printing at its sold finish ([c09f7e0](https://github.com/Msgaihede/mtg-grimoire/commit/c09f7e0b56664c565aec15ceeaed471e567b216f)), closes [#983](https://github.com/Msgaihede/mtg-grimoire/issues/983)
* **scanner:** offer only the finishes a scanned card's printing exists in ([3a493ae](https://github.com/Msgaihede/mtg-grimoire/commit/3a493ae0e8a95ff060cee96cf70e7b32dcde25fa))
* **scanner:** offer only the finishes a scanned card's printing exists in ([1f1abe1](https://github.com/Msgaihede/mtg-grimoire/commit/1f1abe133a60642c0e12983c516d81d4fc6e5357)), closes [#982](https://github.com/Msgaihede/mtg-grimoire/issues/982)
* **ui:** grey out the mana line while nothing is syncing ([9c58bd3](https://github.com/Msgaihede/mtg-grimoire/commit/9c58bd373298aec95029cabc794e71a5e20c0721))
* **ui:** grey out the mana line while nothing is syncing ([914065d](https://github.com/Msgaihede/mtg-grimoire/commit/914065d645bcb7f694b422515dca8a71401c0992)), closes [#990](https://github.com/Msgaihede/mtg-grimoire/issues/990)

## [0.50.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.49.0...v0.50.0) (2026-10-13)


### Features

* **goldfish:** draw the zone cards half again as large ([93b601d](https://github.com/Msgaihede/mtg-grimoire/commit/93b601d2d726b299bb31110125cd0bd9b28cce30))
* **goldfish:** draw the zone cards half again as large ([16612bc](https://github.com/Msgaihede/mtg-grimoire/commit/16612bcde61dd2f89f85799c7ddeca4f3fd72648))
* **light:** toasts and the notifications inbox on the phone face ([14ba1db](https://github.com/Msgaihede/mtg-grimoire/commit/14ba1db77611e131d204a7ce637266ee9cd15fb7))
* **light:** toasts and the notifications inbox on the phone face ([39687c3](https://github.com/Msgaihede/mtg-grimoire/commit/39687c3f9e440f88c0da9a9ea4f8edf3dc76c27c))
* **playtesting:** play a deck against another, the opponent played by phase.rs's AI ([c64796a](https://github.com/Msgaihede/mtg-grimoire/commit/c64796a2cdd1ca4aa4e30aa62191996f088b4ca1))
* **playtesting:** play a deck against another, the opponent played by phase.rs's AI ([fdc4bfb](https://github.com/Msgaihede/mtg-grimoire/commit/fdc4bfb04c411fbfbddcff36cdcd606bbde98948))
* **playtesting:** respond to the AI, aim attacks, pick cards, and replay its turn ([a5c207a](https://github.com/Msgaihede/mtg-grimoire/commit/a5c207a0b731abc52f06f0795618111983f0d1a5))
* **playtesting:** respond to the AI, aim attacks, pick cards, and replay its turn ([3892488](https://github.com/Msgaihede/mtg-grimoire/commit/3892488041c8235778b1025d0b75a0a769f03d0b))
* replace the unreleased-card watermark with a release-date chip ([b0bd7f1](https://github.com/Msgaihede/mtg-grimoire/commit/b0bd7f15c71f3afc42fdeb4b800e9767a48c7e17))
* replace the unreleased-card watermark with a release-date chip ([4734a10](https://github.com/Msgaihede/mtg-grimoire/commit/4734a10746295411f9ef4ecf9b228487ba48a36a)), closes [#965](https://github.com/Msgaihede/mtg-grimoire/issues/965)


### Bug Fixes

* **goldfish:** ask which cards to discard at the end of the turn ([4479caf](https://github.com/Msgaihede/mtg-grimoire/commit/4479caf009790b70a3cd584ac9733b57023965ef))
* **goldfish:** ask which cards to discard at the end of the turn ([1abf8dd](https://github.com/Msgaihede/mtg-grimoire/commit/1abf8dd6013184f105033a502f818b7bdf8b76eb))
* **goldfish:** close the hover preview when the pointer leaves a card ([b3ef2e1](https://github.com/Msgaihede/mtg-grimoire/commit/b3ef2e15cfefc17a7bbf5fd9e3fa165b2506d98b))
* **goldfish:** close the hover preview when the pointer leaves a card ([4b57f73](https://github.com/Msgaihede/mtg-grimoire/commit/4b57f73166ca5f17d3add5b66dfd28adc1cc4f1e))

## [0.49.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.48.0...v0.49.0) (2026-10-13)


### Features

* goldfish board polish — straight hand row, cursor preview, bigger table cards ([ca24017](https://github.com/Msgaihede/mtg-grimoire/commit/ca24017e03a13a5c14168fdbf15df23e58e393fc))
* goldfish board polish — straight hand row, cursor preview, bigger table cards ([a9f6a82](https://github.com/Msgaihede/mtg-grimoire/commit/a9f6a8239638269a62a09bd3f1e4c285ed455781))
* **scanner:** remove scans from the inbox and the corpus ([b781fab](https://github.com/Msgaihede/mtg-grimoire/commit/b781fab027df1f275623adbd6399dc7079d31643))
* **scanner:** replay readers' scans and report what matched ([36b96a2](https://github.com/Msgaihede/mtg-grimoire/commit/36b96a2f3c178dcdb218048712d0d72d3179b7c4))
* **scanner:** replay readers' scans and report what matched ([f09fe27](https://github.com/Msgaihede/mtg-grimoire/commit/f09fe277785d025f0ca58b935051dd57dafaddcb))
* **ui:** put every user-data action on toasts and notifications ([5b893f2](https://github.com/Msgaihede/mtg-grimoire/commit/5b893f2e0a1b91b67c1fe32ce5be058a97ed7ec8))
* **ui:** put every user-data action on toasts and notifications ([2a523fa](https://github.com/Msgaihede/mtg-grimoire/commit/2a523fa44574523adb288274c7d06ce82f231151))
* **ui:** toast and notification system ([2fe7497](https://github.com/Msgaihede/mtg-grimoire/commit/2fe7497a42b39dc7bb9415d675966eb888e9eaa3))
* **ui:** toast and notification system ([225e0eb](https://github.com/Msgaihede/mtg-grimoire/commit/225e0ebcb850b1b87d539e23219e41825010112c))

## [0.48.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.47.0...v0.48.0) (2026-10-12)


### Features

* **playtesting:** goldfish a deck on phase.rs's rules engine ([53e78c9](https://github.com/Msgaihede/mtg-grimoire/commit/53e78c9da2585a47c1c81e73d6522631deff9595))
* **playtesting:** goldfish a deck on phase.rs's rules engine ([16d8df2](https://github.com/Msgaihede/mtg-grimoire/commit/16d8df250a5086dcef2688e923b47c6e50fb6ecb))


### Bug Fixes

* card menu writes act on the whole picked set ([#954](https://github.com/Msgaihede/mtg-grimoire/issues/954)) ([a4ec636](https://github.com/Msgaihede/mtg-grimoire/commit/a4ec636b82a08852c914e1038330665ce8150959))
* card menu writes act on the whole picked set ([#954](https://github.com/Msgaihede/mtg-grimoire/issues/954)) ([8a2ab0c](https://github.com/Msgaihede/mtg-grimoire/commit/8a2ab0c384b4cb1fd13537fcccf938cb3d9094c4))
* sort unpriced cards last and by name in collection and wishlist price sorts ([f14bf9e](https://github.com/Msgaihede/mtg-grimoire/commit/f14bf9e9856429cc32a0d99c7acaa77002b39b51))
* sort unpriced cards last and by name in collection and wishlist price sorts ([5361fc1](https://github.com/Msgaihede/mtg-grimoire/commit/5361fc19b76c435023e3c351a6dfebda9dfdaf77)), closes [#939](https://github.com/Msgaihede/mtg-grimoire/issues/939)

## [0.47.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.46.0...v0.47.0) (2026-10-12)


### Features

* **decks:** split a deck row onto a new printing ([#934](https://github.com/Msgaihede/mtg-grimoire/issues/934)) ([b9ea92c](https://github.com/Msgaihede/mtg-grimoire/commit/b9ea92c3eff6ae0b5b81caa98e90da4708e64171))
* **decks:** split a deck row onto a new printing ([#934](https://github.com/Msgaihede/mtg-grimoire/issues/934)) ([6bdcafe](https://github.com/Msgaihede/mtg-grimoire/commit/6bdcafe4a69918bd0c085d9db0e8b935d4897f03))
* fold the page header into the window header ([ca8b0c0](https://github.com/Msgaihede/mtg-grimoire/commit/ca8b0c02ab1b912138e699252627603f4e2b2d12))
* fold the page header into the window header ([bc79c98](https://github.com/Msgaihede/mtg-grimoire/commit/bc79c9850046c96abca6aa35c484a41f5a419aeb))
* move tag search into a collapsible sidebar on the search page ([71c2f00](https://github.com/Msgaihede/mtg-grimoire/commit/71c2f00f6e670ccfa71b13ebbddec3e83b3e785b))
* move tag search into a collapsible sidebar on the search page ([a85eb33](https://github.com/Msgaihede/mtg-grimoire/commit/a85eb3364fb9ec6c68ebf2d767fba0414c9b761c)), closes [#937](https://github.com/Msgaihede/mtg-grimoire/issues/937)
* remember the deck editor's card search width per deck ([1fa3de1](https://github.com/Msgaihede/mtg-grimoire/commit/1fa3de1cb210605975d5cbc86237d8f6afe20b05))
* remember the deck editor's card search width per deck ([67553e1](https://github.com/Msgaihede/mtg-grimoire/commit/67553e1804741cdab05e6a738cbfab2a4249d5ba)), closes [#932](https://github.com/Msgaihede/mtg-grimoire/issues/932)
* **search:** show unreleased cards and stamp them with set and release date ([70c55d9](https://github.com/Msgaihede/mtg-grimoire/commit/70c55d900bf8d5214a36579142d08ce73bc768a0))
* **search:** show unreleased cards and stamp them with set and release date ([92d643f](https://github.com/Msgaihede/mtg-grimoire/commit/92d643fc80db66cc0ba2adced723ff0a27423691)), closes [#940](https://github.com/Msgaihede/mtg-grimoire/issues/940)
* share deck groups, Recently removed, and wishlists ([d0a7256](https://github.com/Msgaihede/mtg-grimoire/commit/d0a72568c889f0ed2e14424803a9522b0f6f5e69))
* share deck groups, Recently removed, and wishlists ([#941](https://github.com/Msgaihede/mtg-grimoire/issues/941)) ([fe02cbd](https://github.com/Msgaihede/mtg-grimoire/commit/fe02cbdb4f4dd92240346a44f9a43f8f9fac32af))
* **trade:** put copies past the collection on a line of their own ([840005d](https://github.com/Msgaihede/mtg-grimoire/commit/840005d0e0523c23eeaa493ae014b075337e8b25))
* **trade:** put copies past the collection on a line of their own ([e3ddc2a](https://github.com/Msgaihede/mtg-grimoire/commit/e3ddc2a85f4cd508674ca88bd685d55b40671c50)), closes [#935](https://github.com/Msgaihede/mtg-grimoire/issues/935)
* **trade:** swap every card between sides from the divider's arrows ([#946](https://github.com/Msgaihede/mtg-grimoire/issues/946)) ([c521221](https://github.com/Msgaihede/mtg-grimoire/commit/c5212218db28e807840820f8c2a21e80152426f3)), closes [#936](https://github.com/Msgaihede/mtg-grimoire/issues/936)


### Bug Fixes

* add the filtered finish from the deck editor's search ([401549b](https://github.com/Msgaihede/mtg-grimoire/commit/401549bb83461def9a7178fb624d77c50a1e083c))
* add the filtered finish from the deck editor's search ([243228c](https://github.com/Msgaihede/mtg-grimoire/commit/243228c6f021fb1dc067abbd29e83112a3cf0e54)), closes [#933](https://github.com/Msgaihede/mtg-grimoire/issues/933)
* keep Select all to visible folders and widen it to selected deck stacks ([5168c79](https://github.com/Msgaihede/mtg-grimoire/commit/5168c79471241f0659c516994517f9bae77fdc87))
* keep Select all to visible folders and widen it to selected deck stacks ([296ec98](https://github.com/Msgaihede/mtg-grimoire/commit/296ec98f482f2ef7349f568f79b13e2fa9393413)), closes [#938](https://github.com/Msgaihede/mtg-grimoire/issues/938)

## [0.46.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.45.0...v0.46.0) (2026-10-11)


### Features

* **collection,wishlist:** View all — every card on one flat wall, its folder on the chin ([84604b6](https://github.com/Msgaihede/mtg-grimoire/commit/84604b6c718bf754b295d0f6f1a8554a26d71910))
* **collection,wishlist:** View all — every card on one flat wall, its folder on the chin ([e415c06](https://github.com/Msgaihede/mtg-grimoire/commit/e415c06bc610f02ee930bd7fb70b01a4084287ed)), closes [#907](https://github.com/Msgaihede/mtg-grimoire/issues/907)
* **decks:** add and remove deck tags from the gallery's right-click menu ([6cf5f08](https://github.com/Msgaihede/mtg-grimoire/commit/6cf5f086310c2459d2f427525d943769cab78e5d))
* **decks:** add and remove deck tags from the gallery's right-click menu ([9c355d9](https://github.com/Msgaihede/mtg-grimoire/commit/9c355d99b2e7c754a0e7c627f73a198bc81ae9f6)), closes [#914](https://github.com/Msgaihede/mtg-grimoire/issues/914)
* **decks:** reorder deck tags by drag and drop in deck settings ([d0d66f1](https://github.com/Msgaihede/mtg-grimoire/commit/d0d66f1d0230687d73c50cdcb9d79263d4f08501))
* **decks:** reorder deck tags by drag and drop in deck settings ([eca0440](https://github.com/Msgaihede/mtg-grimoire/commit/eca0440d81e6f641f876e6d04106b1d76f8afc53)), closes [#913](https://github.com/Msgaihede/mtg-grimoire/issues/913)
* **decks:** show the deck's description beside its notes and to-dos ([c68ebdd](https://github.com/Msgaihede/mtg-grimoire/commit/c68ebdd01bd4c378252438fbfb8fc0e1b85187e0))
* **decks:** show the deck's description beside its notes and to-dos ([102086a](https://github.com/Msgaihede/mtg-grimoire/commit/102086af0019eee2f33399f8e5494a3e7a7f3783)), closes [#912](https://github.com/Msgaihede/mtg-grimoire/issues/912)
* **home:** a Latest change notes widget in the dashboard catalogue ([5beee67](https://github.com/Msgaihede/mtg-grimoire/commit/5beee67204099c7ab7a85bff165e14bf86d47777))
* **home:** a Latest change notes widget in the dashboard catalogue ([#905](https://github.com/Msgaihede/mtg-grimoire/issues/905)) ([2284ab4](https://github.com/Msgaihede/mtg-grimoire/commit/2284ab4b68d8a2cf4b69a5137600c67e41008c28))
* remember Search and Tags filters when returning to the page ([9661c1f](https://github.com/Msgaihede/mtg-grimoire/commit/9661c1f54c7d5492623deb48e8f91d83ea4394f1))
* remember Search and Tags filters when returning to the page ([8c7ec41](https://github.com/Msgaihede/mtg-grimoire/commit/8c7ec4184db698a7356b5b1770d9009eade0f868)), closes [#908](https://github.com/Msgaihede/mtg-grimoire/issues/908)
* scope the Price movers widget to chosen folders and cards ([beea7ab](https://github.com/Msgaihede/mtg-grimoire/commit/beea7aba9a9386fa39656e810f437872a3ca5666))
* scope the Price movers widget to chosen folders and cards ([#906](https://github.com/Msgaihede/mtg-grimoire/issues/906)) ([7ee32d3](https://github.com/Msgaihede/mtg-grimoire/commit/7ee32d382b2e0a2787f10d844f3d0702184e3c1b))
* **search:** show all printings beside Filters on a wide bar ([1080d2a](https://github.com/Msgaihede/mtg-grimoire/commit/1080d2a4805bebccabce1058a66edd64c04047eb))
* **search:** show all printings beside Filters on a wide bar ([fde3023](https://github.com/Msgaihede/mtg-grimoire/commit/fde3023f565e6ad16b6981b1bd56cd955cb61614)), closes [#911](https://github.com/Msgaihede/mtg-grimoire/issues/911)
* **search:** support Scryfall's full search syntax ([c2c5d9a](https://github.com/Msgaihede/mtg-grimoire/commit/c2c5d9aa42b099f46a9414759a9f179b555d576e))
* **search:** support Scryfall's full search syntax ([#909](https://github.com/Msgaihede/mtg-grimoire/issues/909)) ([42b56fc](https://github.com/Msgaihede/mtg-grimoire/commit/42b56fccdbd9f0995f2d293ceeca124ad323b4b6))
* select every filtered card with Ctrl+A ([#910](https://github.com/Msgaihede/mtg-grimoire/issues/910)) ([#925](https://github.com/Msgaihede/mtg-grimoire/issues/925)) ([95e99cf](https://github.com/Msgaihede/mtg-grimoire/commit/95e99cf07045f640c45626397259d7e4aeb22c39))
* show hidden deck tags behind an … pill and a hover on the tag row ([3307e20](https://github.com/Msgaihede/mtg-grimoire/commit/3307e207ef807dcb8b9d6be10b5c50442cc38a17))
* show hidden deck tags behind an … pill and a hover on the tag row ([80cefc1](https://github.com/Msgaihede/mtg-grimoire/commit/80cefc1d8ea71494044c31e6a62ad1a85bff3a65)), closes [#901](https://github.com/Msgaihede/mtg-grimoire/issues/901)
* **trade:** import and export each side of a trade ([d6f1d56](https://github.com/Msgaihede/mtg-grimoire/commit/d6f1d566e83441ea2c295ca3a6096f90ea58c2a1))
* **trade:** import and export each side of a trade ([970dd82](https://github.com/Msgaihede/mtg-grimoire/commit/970dd827397a2942ef14b111795a6542ddc2302c)), closes [#903](https://github.com/Msgaihede/mtg-grimoire/issues/903)
* **trade:** open all printings from a trade line's art ([457724e](https://github.com/Msgaihede/mtg-grimoire/commit/457724eac4ba32eb472254d0fd0e0485dcb326b7))
* **trade:** open all printings from a trade line's art ([41c04b0](https://github.com/Msgaihede/mtg-grimoire/commit/41c04b070641cf8a272396919ab8d23a5527c303)), closes [#902](https://github.com/Msgaihede/mtg-grimoire/issues/902)


### Bug Fixes

* press "Show all printings" in the Tags page's remembered-filters test ([3dd749a](https://github.com/Msgaihede/mtg-grimoire/commit/3dd749a27991ef4cc7f111b06fb5089e31e7908b))
* press "Show all printings" in the Tags page's remembered-filters test ([140d154](https://github.com/Msgaihede/mtg-grimoire/commit/140d154afc26dc3fa8df1cbb3f38d9b02f286bce))

## [0.45.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.44.0...v0.45.0) (2026-10-11)


### Features

* **light:** mobile gestures on the phone face — Back closes sheets, Android-style tabs, pinch zoom ([e37cbe3](https://github.com/Msgaihede/mtg-grimoire/commit/e37cbe3b42837103f54cc526f4f48b383230be73))
* **light:** mobile gestures on the phone face — Back closes sheets, Android-style tabs, pinch zoom ([15a7636](https://github.com/Msgaihede/mtg-grimoire/commit/15a7636e88c7e966f817cfb0081272f54e1efd99))
* **light:** show the version and the release notes in Settings ([0a9390c](https://github.com/Msgaihede/mtg-grimoire/commit/0a9390cc6e466a6b41d6fddcc2631a931f646007))
* **light:** show the version and the release notes in Settings ([55134d7](https://github.com/Msgaihede/mtg-grimoire/commit/55134d79a8e77f3163557c46de995d0226843efc))
* send a scan — a run of frames and the exact card they show — to improve the scanner ([#890](https://github.com/Msgaihede/mtg-grimoire/issues/890)) ([a5bd6c9](https://github.com/Msgaihede/mtg-grimoire/commit/a5bd6c91e0a2dc5ccd84ede9e56f770a4bdebe63))
* set the deck image from a card's right-click menu ([f2322df](https://github.com/Msgaihede/mtg-grimoire/commit/f2322dfc3eb5e2bac8f42546bdd911537ae6fbf6))
* set the deck image from a card's right-click menu ([cc55c2a](https://github.com/Msgaihede/mtg-grimoire/commit/cc55c2ab9a498b1404ea0eec9167904291e22faa))
* the relay and the share Worker answer on mtg-grimoire.app ([#898](https://github.com/Msgaihede/mtg-grimoire/issues/898)) ([ca77ddb](https://github.com/Msgaihede/mtg-grimoire/commit/ca77ddb943bc40fc209d030163095a9467d12aeb))

## [0.44.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.43.0...v0.44.0) (2026-10-11)


### Features

* a release deploys the relay and the share Worker ([#885](https://github.com/Msgaihede/mtg-grimoire/issues/885)) ([012322a](https://github.com/Msgaihede/mtg-grimoire/commit/012322ad0b96a38b863de1136a37c9c5aaaefa74))
* a release uploads the Android bundle to Google Play ([#892](https://github.com/Msgaihede/mtg-grimoire/issues/892)) ([ddb23ab](https://github.com/Msgaihede/mtg-grimoire/commit/ddb23abdb95c303cfee230757357edb5e4a574cb))
* **app:** load the six occasional views on first open ([91c6a3f](https://github.com/Msgaihede/mtg-grimoire/commit/91c6a3fcaaece69f6182805afe08dd2ffcd0c758)), closes [#557](https://github.com/Msgaihede/mtg-grimoire/issues/557)
* **collection:** share the optimistic entry writes and split the Collection and Wishlist pages ([0361e66](https://github.com/Msgaihede/mtg-grimoire/commit/0361e6603d3bb4ffb0f2dc7d2a8a9681138793f3))
* **decks:** split DeckEditor into DeckDesk, layers, drops and keyboard hooks, and memoise its views ([89de140](https://github.com/Msgaihede/mtg-grimoire/commit/89de1407fb6503fd63f7b71be232780969bb52b1))
* **decks:** tag a deck with your own words, shown on its gallery tile ([355ba25](https://github.com/Msgaihede/mtg-grimoire/commit/355ba25098e6de413bb28974b0590e30e2196917))
* **decks:** tag a deck with your own words, shown on its gallery tile ([24cb685](https://github.com/Msgaihede/mtg-grimoire/commit/24cb685d0c861b0b47044d528ba5e3ce0aa7f09f)), closes [#834](https://github.com/Msgaihede/mtg-grimoire/issues/834)
* flip two-sided cards from their tile and the right-click menu ([ab22156](https://github.com/Msgaihede/mtg-grimoire/commit/ab22156fda9b348f69a1f1c8d3cd212d044d205a))
* flip two-sided cards from their tile and the right-click menu ([8e019b3](https://github.com/Msgaihede/mtg-grimoire/commit/8e019b3ce3a5e23b73d444917ff903943e2fc50b)), closes [#844](https://github.com/Msgaihede/mtg-grimoire/issues/844)
* import cards into a specific collection folder ([41da3a0](https://github.com/Msgaihede/mtg-grimoire/commit/41da3a0917ad549b46eddfef2451f8b45f2ad067))
* import cards into a specific collection folder ([77491cb](https://github.com/Msgaihede/mtg-grimoire/commit/77491cbb1fa5f2fc91bc628239ef15a838cd2d7c)), closes [#872](https://github.com/Msgaihede/mtg-grimoire/issues/872)
* **ipc:** split ipc.ts by domain behind the same ipc object ([72653dc](https://github.com/Msgaihede/mtg-grimoire/commit/72653dc2a89f311b31b53196850a4c574da43809)), closes [#557](https://github.com/Msgaihede/mtg-grimoire/issues/557)
* **release:** release notes written from each release's pull requests ([#888](https://github.com/Msgaihede/mtg-grimoire/issues/888)) ([bfd57c9](https://github.com/Msgaihede/mtg-grimoire/commit/bfd57c97234cac4a5f9af5d48fd397c1e4605b7a))
* show a deck's description on hover in the deck gallery ([34fb6f3](https://github.com/Msgaihede/mtg-grimoire/commit/34fb6f3fd74e6a27a9525848a0ed55e3b432c81f))
* show a deck's description on hover in the deck gallery ([e5cba56](https://github.com/Msgaihede/mtg-grimoire/commit/e5cba5659b679fa3966ec83751de626543290211)), closes [#840](https://github.com/Msgaihede/mtg-grimoire/issues/840)
* **trade:** build a trade with two sides, prices and a balance, on both faces ([#891](https://github.com/Msgaihede/mtg-grimoire/issues/891)) ([8185f82](https://github.com/Msgaihede/mtg-grimoire/commit/8185f82d064dade8046390abb33444f04fd9bd14)), closes [#363](https://github.com/Msgaihede/mtg-grimoire/issues/363)
* **transfer:** sort a ManaBox CSV into folders and decks by binder ([e271ddc](https://github.com/Msgaihede/mtg-grimoire/commit/e271ddc935cbbd5f576308dbbb2392f0b9360cd9))
* **transfer:** sort a ManaBox CSV into folders and decks by binder ([de6c598](https://github.com/Msgaihede/mtg-grimoire/commit/de6c59809d45c44070e0238c565280fcb30fe0be)), closes [#873](https://github.com/Msgaihede/mtg-grimoire/issues/873)


### Bug Fixes

* **ipc:** reject every ipc call with the backend's sentence as a string ([f16992b](https://github.com/Msgaihede/mtg-grimoire/commit/f16992b38df537809e5b514c51c3c45ff69f6eff)), closes [#557](https://github.com/Msgaihede/mtg-grimoire/issues/557)
* open the card menu on a right-click in the card detail modal ([8dcd9fa](https://github.com/Msgaihede/mtg-grimoire/commit/8dcd9fa37fd19e4807420b205afb53a69b5b5898))
* open the card menu on a right-click in the card detail modal ([cb17292](https://github.com/Msgaihede/mtg-grimoire/commit/cb17292bec1e9d0d1e5adf314868de320d28d93f)), closes [#846](https://github.com/Msgaihede/mtg-grimoire/issues/846)
* **sync:** remember what other devices wrote, so a third device's older op loses on a later pull ([c7c52e5](https://github.com/Msgaihede/mtg-grimoire/commit/c7c52e53d6dc35fdec2e5330d8c7a7ef0c30517e))
* **sync:** remember what other devices wrote, so a third device's older op loses on a later pull ([c8b16ab](https://github.com/Msgaihede/mtg-grimoire/commit/c8b16ab9803980060cf5cb39d7c0961ea9f04879)), closes [#842](https://github.com/Msgaihede/mtg-grimoire/issues/842)
* title the import dialog "Import cards" rather than "Import a decklist" ([0b6004a](https://github.com/Msgaihede/mtg-grimoire/commit/0b6004afdaee868d3cf0b5cfa10bfedc30a15773))
* title the import dialog "Import cards" rather than "Import a decklist" ([e7504a4](https://github.com/Msgaihede/mtg-grimoire/commit/e7504a422e1893f15ae8e2f27af5d3afa9584d06)), closes [#871](https://github.com/Msgaihede/mtg-grimoire/issues/871)

## [0.43.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.42.0...v0.43.0) (2026-10-07)


### Features

* **android:** a launcher icon, a privacy policy and the Play listing kit ([#862](https://github.com/Msgaihede/mtg-grimoire/issues/862)) ([5460540](https://github.com/Msgaihede/mtg-grimoire/commit/5460540558ce8ef5b69c1e2ebfd8eb9e9c0555c3)), closes [#761](https://github.com/Msgaihede/mtg-grimoire/issues/761)
* **android:** build and sign an app bundle for Google Play ([#857](https://github.com/Msgaihede/mtg-grimoire/issues/857)) ([9376a4f](https://github.com/Msgaihede/mtg-grimoire/commit/9376a4fbc96520b4ea1ac34316e45de9bc21de9a)), closes [#761](https://github.com/Msgaihede/mtg-grimoire/issues/761)
* **android:** sync on the Android app turns on by pairing only ([72a691a](https://github.com/Msgaihede/mtg-grimoire/commit/72a691a92259e847d4737cb256d4b2d55d9ae8ee))
* **android:** sync on the Android app turns on by pairing only ([3b7f43d](https://github.com/Msgaihede/mtg-grimoire/commit/3b7f43df04406a0d8cc47357b35ab00832f7c6de)), closes [#761](https://github.com/Msgaihede/mtg-grimoire/issues/761)
* **light:** the phone's Scanner page ([67963ef](https://github.com/Msgaihede/mtg-grimoire/commit/67963efe134575e7f27c59d06abd8d8c9a4d9562))
* **light:** the phone's Scanner page ([8328f4d](https://github.com/Msgaihede/mtg-grimoire/commit/8328f4de0e81c4d8e2cd2d5adf48785cc998820c))
* **light:** the scanner in the web host ([f90aa1f](https://github.com/Msgaihede/mtg-grimoire/commit/f90aa1f8041e6fa18f070966f3156febb4e8f79f))
* **light:** the scanner in the web host ([c5f4e1a](https://github.com/Msgaihede/mtg-grimoire/commit/c5f4e1a8b485faba152ca3a652beff09a08b5de4))
* **scanner:** answer the scanner's commands from the core's table ([864d7e2](https://github.com/Msgaihede/mtg-grimoire/commit/864d7e219f9d978ab6531285af3bb92ffbbeea45))
* **scanner:** answer the scanner's commands from the core's table ([dbd771b](https://github.com/Msgaihede/mtg-grimoire/commit/dbd771be29319515b86f9e6b6215d270dd5ac46f))
* **scanner:** fetch the scanner's assets on first use ([33cb7ca](https://github.com/Msgaihede/mtg-grimoire/commit/33cb7ca67cc13a4eafd897605b4ede3ac8823a4b))
* **scanner:** fetch the scanner's assets on first use ([51822a7](https://github.com/Msgaihede/mtg-grimoire/commit/51822a729a1d99ffbd4f4ab034a0bab01cd35773))
* **scanner:** run the scanner's crate where there is no thread and no clock ([0bf0672](https://github.com/Msgaihede/mtg-grimoire/commit/0bf0672dbc7bff43ef90023992a7b3f079bdefe2))
* **scanner:** run the scanner's crate where there is no thread and no clock ([c7a77e1](https://github.com/Msgaihede/mtg-grimoire/commit/c7a77e1028d5088eab6da13b98ea381ccd67b527))


### Bug Fixes

* hide the collection's Share where the light edition cannot publish ([912062b](https://github.com/Msgaihede/mtg-grimoire/commit/912062b6c4cf4d44d5f94f607794696538835ffb))
* hide the collection's Share where the light edition cannot publish ([4ae1ce1](https://github.com/Msgaihede/mtg-grimoire/commit/4ae1ce1c4626dbb889cd9f30d9e5626ba5bb45e5))
* **sync:** a copy edited onto one this device has not sent folds into it instead of being skipped ([#856](https://github.com/Msgaihede/mtg-grimoire/issues/856)) ([9b04035](https://github.com/Msgaihede/mtg-grimoire/commit/9b04035d013ff4d0017f14fd2c2bfb461df4c9d1))
* **sync:** a copy moved onto one this device has not sent folds into it instead of being skipped ([#854](https://github.com/Msgaihede/mtg-grimoire/issues/854)) ([a0cc618](https://github.com/Msgaihede/mtg-grimoire/commit/a0cc6188c42d31d4e930f2d865888bedc60e44a3))
* **sync:** an older build's baseline no longer costs a fresh install its rows ([#847](https://github.com/Msgaihede/mtg-grimoire/issues/847)) ([47733a1](https://github.com/Msgaihede/mtg-grimoire/commit/47733a16c0a2921d1bb809e063199054e639ac11)), closes [#843](https://github.com/Msgaihede/mtg-grimoire/issues/843)
* **sync:** take back a decision made without a deleted parent when the parent returns ([#855](https://github.com/Msgaihede/mtg-grimoire/issues/855)) ([81b87a3](https://github.com/Msgaihede/mtg-grimoire/commit/81b87a36a2d3efd7f022341daff9092c131e828d)), closes [#841](https://github.com/Msgaihede/mtg-grimoire/issues/841)

## [0.42.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.41.0...v0.42.0) (2026-10-05)


### Features

* **collection:** export folders from their options ([ecbc55a](https://github.com/Msgaihede/mtg-grimoire/commit/ecbc55a4c807e03c9df0900b6be1e57d6fa430c9))
* **collection:** export folders from their options ([5726f19](https://github.com/Msgaihede/mtg-grimoire/commit/5726f19b705835e639bf8fd5943842f13ecb0580))
* **scanner:** create decks from reviewed scans ([04b5706](https://github.com/Msgaihede/mtg-grimoire/commit/04b570600d90f1eb3a9feae94308585508db2c06))
* **scanner:** create decks from scanned cards ([d47fe68](https://github.com/Msgaihede/mtg-grimoire/commit/d47fe68a2c835b58c328df771f7ab3a9b79dcace))


### Bug Fixes

* **decks:** allow folder creation with hidden sidebar ([5c54b80](https://github.com/Msgaihede/mtg-grimoire/commit/5c54b80bcc3ea1f532b5ab1531d2bacb7482a5d8))
* **decks:** allow folder creation with hidden sidebar ([b69ff23](https://github.com/Msgaihede/mtg-grimoire/commit/b69ff23958b32879decba8f66d0ea15ee466c799))
* **scanner:** discard pending evidence on reset ([a5ab834](https://github.com/Msgaihede/mtg-grimoire/commit/a5ab834b188e335f510fb5d894ad5b814022d08b))
* **scanner:** fully discard evidence on reset ([e599214](https://github.com/Msgaihede/mtg-grimoire/commit/e5992148c6781aec9dfe9e305d76d885c2c00b08))
* **scanner:** preserve scans without oracle IDs ([8839345](https://github.com/Msgaihede/mtg-grimoire/commit/88393452bd4bb1799d9c65c4b268cafff39d4ce6))
* **scanner:** preserve scans without oracle IDs ([dae584a](https://github.com/Msgaihede/mtg-grimoire/commit/dae584a311ce2250bb8d452730301efc53d5f585))

## [0.41.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.40.0...v0.41.0) (2026-10-05)


### Features

* **backup:** add complete ZIP export and transactional restore ([08470e3](https://github.com/Msgaihede/mtg-grimoire/commit/08470e3a393fd08fdbbb39ae7f8c14c9e80cc239))
* **backup:** export and restore complete app data as ZIP ([2cc3958](https://github.com/Msgaihede/mtg-grimoire/commit/2cc3958d42c98b7710e8217838c8b526a3b5797a))
* **ci:** the light app's first run, measured on an emulator (phase 4, step 4.5) ([2abf2d7](https://github.com/Msgaihede/mtg-grimoire/commit/2abf2d7a8430d1791b9b4c03956c50ec27f4455f))
* **ci:** the light app's first run, measured on an emulator (phase 4, step 4.5) ([f5bccf8](https://github.com/Msgaihede/mtg-grimoire/commit/f5bccf87095a26460adadd13378753f931868a5f))
* **core:** the command table covers the light app (phase 4, step 4.2) ([f8b4693](https://github.com/Msgaihede/mtg-grimoire/commit/f8b469330456f57af4dacf846ea2c6fea7f65f34))
* **core:** the command table covers the light app (phase 4, step 4.2) ([94258b5](https://github.com/Msgaihede/mtg-grimoire/commit/94258b55cdf214ad12e7ecfd258f72bba1f1e7d9))
* **decks:** split the deck read, covers, findings, bracket and note bodies out of their welds ([c374603](https://github.com/Msgaihede/mtg-grimoire/commit/c374603324a2523b77d11f5c03729c25ffe930ca))
* **light:** collection and wishlist writes on the phone face, and the card sheet's adds ([8dd80f3](https://github.com/Msgaihede/mtg-grimoire/commit/8dd80f3a184ad0a7116f5bf6040ae750759e9694))
* **light:** create a deck on the phone face ([0f64808](https://github.com/Msgaihede/mtg-grimoire/commit/0f6480817000a2dc835cec2e748d10b3d793b803))
* **light:** create a deck on the phone face ([5f5c489](https://github.com/Msgaihede/mtg-grimoire/commit/5f5c48930d19c3b40dd63f3ad26717477bb5243d))
* **light:** deck writes on the phone face ([1775b6a](https://github.com/Msgaihede/mtg-grimoire/commit/1775b6a78fa231f1ff1c39e47b5e6d2ca53948c3))
* **light:** filter the collection's cabinet, and end its wall on Try again ([d186ebd](https://github.com/Msgaihede/mtg-grimoire/commit/d186ebd171a52744fc13561bce2f37bbbcf9d66d))
* **light:** filter the wishlist's cabinet, and end its wall on Try again ([67fee4f](https://github.com/Msgaihede/mtg-grimoire/commit/67fee4ffe6ca5cfe45e59b911df772b4959c89b4))
* **light:** import and export on the phone face ([2ac1a53](https://github.com/Msgaihede/mtg-grimoire/commit/2ac1a53235af968f074c3eb1580c0d4f12e1cde0))
* **light:** no way into a view the light edition does not draw, and Ctrl+Shift+N left alone ([c48b8b5](https://github.com/Msgaihede/mtg-grimoire/commit/c48b8b5241f2949ded221831697ce585864043ef))
* **light:** phase 3, step 3.1 — the phone search's filters sheet and the card sheet ([0f25aeb](https://github.com/Msgaihede/mtg-grimoire/commit/0f25aeb45d966b54d62ad4eea94a1efec5fb674d))
* **light:** phase 3, step 3.2 — the collection as a cabinet on the phone face ([3f154ec](https://github.com/Msgaihede/mtg-grimoire/commit/3f154ec6b7f17cf2ead599879eff11d369538171))
* **light:** phase 3, step 3.3 — the wishlist as a cabinet on the phone face ([d384fa8](https://github.com/Msgaihede/mtg-grimoire/commit/d384fa8f9bfd214bf065dd1adfd5a189144821b1))
* **light:** phase 3, step 3.4 — the deck gallery and the one-column deck page ([4fbfe3d](https://github.com/Msgaihede/mtg-grimoire/commit/4fbfe3d77ff1666d2694d4dafa202a2768beed24))
* **light:** phase 3, step 3.5a — deck writes on the phone face ([f3dbb31](https://github.com/Msgaihede/mtg-grimoire/commit/f3dbb31a8b48aae1a3e86e7b93db276e4f488bf4))
* **light:** phase 3, step 3.5b — collection and wishlist writes, and the card sheet's adds ([31759fe](https://github.com/Msgaihede/mtg-grimoire/commit/31759fe2a42619c63549799a97a3d0df3d330d63))
* **light:** phase 3, step 3.6 — import and export on the phone face ([fa03971](https://github.com/Msgaihede/mtg-grimoire/commit/fa03971a8546579b795f8500bd416b152531abef))
* **light:** phase 3, step 3.7 — light Settings, on both faces ([cee8e7e](https://github.com/Msgaihede/mtg-grimoire/commit/cee8e7e8556c9fc81a90c4802ce186442840e7cf))
* **light:** phase 3, step 3.8 — phase 1's leftovers, the shell, the fences and two measurements ([b1f416f](https://github.com/Msgaihede/mtg-grimoire/commit/b1f416f7c0aa2ffcd342feb11b3106f5244b05ec))
* **light:** Settings on the phone face — the light groups, each opening its panels ([8538cf3](https://github.com/Msgaihede/mtg-grimoire/commit/8538cf356d7d9448cc5aa45cd7ffb1ae819f5e09))
* **light:** stories for phone UI — Storybook's globs reach mobile/ ([c3b23e4](https://github.com/Msgaihede/mtg-grimoire/commit/c3b23e4eb1bd63d33edddd0c419300cec2860299))
* **light:** the Android host — core_call, the image protocol and a CI APK (phase 4, step 4.1) ([71a0f1e](https://github.com/Msgaihede/mtg-grimoire/commit/71a0f1eb50bf69533c84c34320c444a2303c8dc7))
* **light:** the Android host — core_call, the image protocol and a CI APK (phase 4, step 4.1) ([85f7e07](https://github.com/Msgaihede/mtg-grimoire/commit/85f7e07ef2a52d1ea4072108f3eddb90d622557a))
* **light:** the Android host's seams — back, insets, files and links (phase 4, step 4.3) ([c2773c3](https://github.com/Msgaihede/mtg-grimoire/commit/c2773c3959bb675dd01c9c75812786cc6c1a6db0))
* **light:** the Android host's seams — back, insets, files and links (phase 4, step 4.3) ([e84c7a1](https://github.com/Msgaihede/mtg-grimoire/commit/e84c7a1060774ffbc3927f25614ce5c98dc384ee))
* **light:** the collection as headed shelves on the phone face ([5958042](https://github.com/Msgaihede/mtg-grimoire/commit/5958042f5bca19d9d9d104a4d1a1cb04e64f0428))
* **light:** the collection's import and export, in its figures band ([2128487](https://github.com/Msgaihede/mtg-grimoire/commit/21284876ac1c6587894b07c857e97b12e273c8c7))
* **light:** the deck gallery with covers and folders, and a deck as one column ([404acde](https://github.com/Msgaihede/mtg-grimoire/commit/404acdefcd72c433122ff273ae5361ad0821d79f))
* **light:** the mobile-data prompt — launch downloads wait on a metered link (phase 4, step 4.4) ([4d0ccad](https://github.com/Msgaihede/mtg-grimoire/commit/4d0ccad94796e8ed9abe2def0d6cbb5bff66bfaa))
* **light:** the mobile-data prompt — launch downloads wait on a metered link (phase 4, step 4.4) ([3f55167](https://github.com/Msgaihede/mtg-grimoire/commit/3f55167815348ec7479e7cd3cce161cd14c4071f))
* **light:** the phone card sheet — printings, legality, oracle tags and combos ([fa752df](https://github.com/Msgaihede/mtg-grimoire/commit/fa752df3d7021bf02ca0da65b1102930e8efcb01))
* **light:** the phone search's filters sheet, stated filters and a retry line ([918d8c3](https://github.com/Msgaihede/mtg-grimoire/commit/918d8c3dab542de77c1773b6f39313ff9ec64f0c))
* **light:** the phone shell's bars bleed past a cutout, and a rail from 600px ([2b65e33](https://github.com/Msgaihede/mtg-grimoire/commit/2b65e33a7000034d8ab33a052a191ab095138036))
* **light:** the wishlist as headed shelves on the phone face ([053439b](https://github.com/Msgaihede/mtg-grimoire/commit/053439b0f1fc1a4f9d588f1ebd3ab891d9a5e69f))
* **release:** the three hosts ship from one tag — light app phase 6, step 6.6 ([#821](https://github.com/Msgaihede/mtg-grimoire/issues/821)) ([34c9c18](https://github.com/Msgaihede/mtg-grimoire/commit/34c9c188b1bdd8b55e27a1ff57130e4febc435f3))
* **settings:** the edition names its Settings panels, and the desktop page draws only those ([af732ff](https://github.com/Msgaihede/mtg-grimoire/commit/af732ffd09c1cf0324af536f85ff0515cf43f3a4))
* **sync:** pairing on the light app's phone face — light app phase 6, step 6.4 ([#820](https://github.com/Msgaihede/mtg-grimoire/issues/820)) ([64728be](https://github.com/Msgaihede/mtg-grimoire/commit/64728be8100bfa02fcf8c8cac5239d35060395f0))
* **sync:** the browser's socket — light app phase 6, step 6.3 ([#823](https://github.com/Msgaihede/mtg-grimoire/issues/823)) ([15b23d1](https://github.com/Msgaihede/mtg-grimoire/commit/15b23d185b470515b59422893431f431ef41035a))
* **sync:** the live socket runs from the core, and on Android — light app phase 6, step 6.2 ([#819](https://github.com/Msgaihede/mtg-grimoire/issues/819)) ([035f1c2](https://github.com/Msgaihede/mtg-grimoire/commit/035f1c2db547ffc2bd18f08cf331798c45271c75))
* **sync:** the pull is paged — light app phase 6, step 6.5b ([#829](https://github.com/Msgaihede/mtg-grimoire/issues/829)) ([117827d](https://github.com/Msgaihede/mtg-grimoire/commit/117827d254d411c42a783b798285e0825e31695a))
* **sync:** the relay answers a page, and a browser install asks it ([ea0aa88](https://github.com/Msgaihede/mtg-grimoire/commit/ea0aa88e049f4a425e13e5235707aef28f07d879)), closes [#761](https://github.com/Msgaihede/mtg-grimoire/issues/761)
* **sync:** the relay answers a page, and a browser install asks it — light app phase 6, step 6.1 ([#818](https://github.com/Msgaihede/mtg-grimoire/issues/818)) ([ea0aa88](https://github.com/Msgaihede/mtg-grimoire/commit/ea0aa88e049f4a425e13e5235707aef28f07d879))
* **web:** a browser install builds its corpus — the first run ([129720d](https://github.com/Msgaihede/mtg-grimoire/commit/129720daf45d18ab937a709aca42bd049dcfc4c7))
* **web:** a browser install builds its corpus — the first run (phase 5, step 5.2) ([882159a](https://github.com/Msgaihede/mtg-grimoire/commit/882159aa518b59687241c991752bc7074e5c693f))
* **web:** clipboard, links and files through the browser, and the manifest finished (phase 5, step 5.4) ([92cbc02](https://github.com/Msgaihede/mtg-grimoire/commit/92cbc02bf9a421c5f476df2e5c957103938dea0d))
* **web:** the browser's seams and the manifest ([c9435dd](https://github.com/Msgaihede/mtg-grimoire/commit/c9435dd33dd6ca1369f190467b4889b446ae8fde))
* **web:** the engine opens its database in a browser ([84ff410](https://github.com/Msgaihede/mtg-grimoire/commit/84ff41058bdb44bd159473bd86346db59409cfcb))
* **web:** the engine opens its database in a browser (phase 5, step 5.1) ([3195ab6](https://github.com/Msgaihede/mtg-grimoire/commit/3195ab65ded181eeb0480ea05d9c1e496bb5c0ea))
* **web:** the hosting Worker for mtg-grimoire.app ([3aa8630](https://github.com/Msgaihede/mtg-grimoire/commit/3aa863022fe94d43071c9c041e57d40de147763a))
* **web:** the service worker — the shell offline, card pictures, the update bar ([5d63cc4](https://github.com/Msgaihede/mtg-grimoire/commit/5d63cc456ba060f75999f84eaff722eabf8888d8))
* **web:** the service worker — the shell offline, card pictures, the update bar (phase 5, step 5.3) ([1fde9ec](https://github.com/Msgaihede/mtg-grimoire/commit/1fde9ecd94bf0ac8b98d55b62415809122cdd262))
* **web:** the Worker that serves the web app at mtg-grimoire.app — configuration, policy and runbook (phase 5, step 5.5, hosting) ([eacca74](https://github.com/Msgaihede/mtg-grimoire/commit/eacca74cbeb526f3299b5509e650740a27501757))


### Bug Fixes

* **android:** leave the app without the FORTIFY abort ([a502307](https://github.com/Msgaihede/mtg-grimoire/commit/a5023079ac1d43ffb5bd4890ed35b9bea5e03b3f))
* **android:** leave the app without the FORTIFY abort ([c26b4da](https://github.com/Msgaihede/mtg-grimoire/commit/c26b4daa528d4f27ad409a85d01facba2227c281))
* **card:** start the card modal's flanks at 1062px, not 900 ([517e438](https://github.com/Msgaihede/mtg-grimoire/commit/517e43871bb3273860db18fe082da94715bf9a2c))
* **card:** start the card modal's flanks at 1062px, not 900 ([d6d48e5](https://github.com/Msgaihede/mtg-grimoire/commit/d6d48e57ab4a16ec290720eaf7e0a343523bfef3))
* **collection:** add applicable controls to Not sorted ([9daacca](https://github.com/Msgaihede/mtg-grimoire/commit/9daacca81189365a2788c1cd429f3fedb7276680))
* **collection:** add applicable controls to Not sorted ([d997ad5](https://github.com/Msgaihede/mtg-grimoire/commit/d997ad5eca8493350ac14194bbe0d890a2674053))
* **decks:** the Collection tab files an Auto add by what the card does ([9f23316](https://github.com/Msgaihede/mtg-grimoire/commit/9f23316affd460bc9a62ed34b2294efe7615bb8d))
* **decks:** the note editor no longer asks for a stylesheet the policy refuses ([#816](https://github.com/Msgaihede/mtg-grimoire/issues/816)) ([24ef3ee](https://github.com/Msgaihede/mtg-grimoire/commit/24ef3eef0777182566deaa4d43399143ee2bf4cd))
* **decks:** the search column's Add button names the pile the card lands in ([e1e76f7](https://github.com/Msgaihede/mtg-grimoire/commit/e1e76f78f82d08ed105e3762f9b64a8470286ded))
* **decks:** the search column's Add button names the pile the card lands in ([685f613](https://github.com/Msgaihede/mtg-grimoire/commit/685f613b8562ab60f01f968eece28356044eb3c7))
* **light:** Gradle calls the Tauri CLI from mobile/, where it finds the light host ([5cf78e5](https://github.com/Msgaihede/mtg-grimoire/commit/5cf78e5313746a5cbece90281c779522b9fcafa3))
* **light:** history across the 1024px floor, and the adapter refuses a non-edition view ([fce70b1](https://github.com/Msgaihede/mtg-grimoire/commit/fce70b14202bb983a7c75c933e7f7c7daedb5f12))
* **light:** refresh the phone face after the first card sync, and show its progress ([140a625](https://github.com/Msgaihede/mtg-grimoire/commit/140a62581438fa88a7c93da7ae7599c9a0ab306f))
* **light:** refresh the phone face after the first card sync, and show its progress ([4482b0b](https://github.com/Msgaihede/mtg-grimoire/commit/4482b0bcbdcbc1b139960ede1de360cc8576bf12))
* **light:** three wording fixes from the first phone run ([8498c70](https://github.com/Msgaihede/mtg-grimoire/commit/8498c7059a9bff9303300252e1da2175e32f73cd))
* **light:** three wording fixes from the first phone run, and its record ([0c40079](https://github.com/Msgaihede/mtg-grimoire/commit/0c4007928487710c0e46e3a976314ad60a8d9891))
* **mobile:** a card is pushed over its own page, and a hold ends with its address ([fcfb578](https://github.com/Msgaihede/mtg-grimoire/commit/fcfb57891b06ef8a7c29ca0bc71b1639242ad273))
* **relay:** reject stale group auth on claims ([0eb9405](https://github.com/Msgaihede/mtg-grimoire/commit/0eb94058f0b2b91c2fa67c96cfb4f3726bd1559b))
* **relay:** reject stale group auth on claims ([f3f643e](https://github.com/Msgaihede/mtg-grimoire/commit/f3f643eded15648a394fd655dc3d38f46fb23eb0))
* **scanner:** add start and stop scanning controls ([1184236](https://github.com/Msgaihede/mtg-grimoire/commit/1184236d2b2aa1fdcaed465e7f30847f9c71327b))
* **scanner:** add start and stop scanning controls ([736eb5f](https://github.com/Msgaihede/mtg-grimoire/commit/736eb5f3aecac73e8021d8f54aa46d1e7b6be1d5))
* **sync:** a device that left, was removed or changed group lets go of its socket — light app phase 6, step 6.3b ([#825](https://github.com/Msgaihede/mtg-grimoire/issues/825)) ([c44a149](https://github.com/Msgaihede/mtg-grimoire/commit/c44a14986df811cd2e06930443e89d648ef626c5))
* **web:** a policy change reaches the engine's Worker, and the fence sees a new host ([230a2b8](https://github.com/Msgaihede/mtg-grimoire/commit/230a2b8b3157766314feb5639fe48445bf8fa7e7))
* **web:** a scheme fence on open, a picker that ends without a cancel, a download's URL kept ([dd6aa89](https://github.com/Msgaihede/mtg-grimoire/commit/dd6aa89565ec59683102ca62c95ec3367516ba35))
* **web:** the host refuses a card picture, and draws from its own origin ([46191fa](https://github.com/Msgaihede/mtg-grimoire/commit/46191fa74bfa616105502e4a3d48b56a396b28b6))
* **web:** the phase's own run — a reload that stranded the reader, sync asked from a page, and the module's size settled ([9f609ed](https://github.com/Msgaihede/mtg-grimoire/commit/9f609ed6bb231f3f482704c5678238d034fd90e1))
* **web:** the phase's own run — light app phase 5, step 5.5b ([d8c3779](https://github.com/Msgaihede/mtg-grimoire/commit/d8c3779b518911612ea3639bf755eb158eef67c3))
* **web:** the service worker's review — a picture that is not one, a cache that throws, an install that hung, a bar that could not be put away ([cd814b9](https://github.com/Msgaihede/mtg-grimoire/commit/cd814b99d24dcadb182f2dd9c7f7021937a7886d))
* **web:** what the service worker and the hosting each said about the other, now that both are here ([c6849a8](https://github.com/Msgaihede/mtg-grimoire/commit/c6849a8caed3daa1bfd61e67b787fc24d51f1437))

## [0.40.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.39.0...v0.40.0) (2026-10-03)


### Features

* **core:** AppState wraps the core's State, and the hook's riders are observers ([3e3b7e2](https://github.com/Msgaihede/mtg-grimoire/commit/3e3b7e267ac3b73bf46d9195f614b4ea2020b3bc))
* **core:** platform grows a POST, a text body, a browser's request deadline, a device's name and a shared value ([fc8e82f](https://github.com/Msgaihede/mtg-grimoire/commit/fc8e82ffabc4fbb72ead985ad5c3f97d15c7062a))
* **core:** platform grows a stored moment, a listing, a stamp and a rename - what the image cache calls ([d146a73](https://github.com/Msgaihede/mtg-grimoire/commit/d146a73de1121e6b721ef3f108bdf094eb6b6423))
* **core:** platform grows a tick moved forward and a file read whole ([1fe5a1c](https://github.com/Msgaihede/mtg-grimoire/commit/1fe5a1c939806dc86411afd38f5ebfdfdce10ac5))
* **core:** platform::files removes an empty folder, and measures a link as the entry it is ([974314b](https://github.com/Msgaihede/mtg-grimoire/commit/974314b699ab3fb6fd049896cb8446371794c804))
* **core:** platform::spawn, and the script that moves the card sync and the facet index ([c806e0a](https://github.com/Msgaihede/mtg-grimoire/commit/c806e0a6cbd026f97338b372f7dc7a9d4b6f2137)), closes [#761](https://github.com/Msgaihede/mtg-grimoire/issues/761)
* **core:** the command table — dispatch, the commands! table and its reads ([49162fd](https://github.com/Msgaihede/mtg-grimoire/commit/49162fd2a3dd72197a3ae75d03283b01faa033f5))
* **core:** the command table — dispatch, the commands! table and its reads ([c2d2dea](https://github.com/Msgaihede/mtg-grimoire/commit/c2d2dea40e9225da2527b89fdcca04eb7b237858))
* **core:** the shared core's first step - a cargo workspace, grimoire-core and its leaves ([fb29053](https://github.com/Msgaihede/mtg-grimoire/commit/fb290538886c5d5683075d3a388bb751de121cec))
* **core:** the shared core's first step - a cargo workspace, grimoire-core and its leaves ([588715a](https://github.com/Msgaihede/mtg-grimoire/commit/588715a1cccc6476ec4d7d3a0be1ed9647da8712))
* **core:** the shared core's second step - storage ([2531db8](https://github.com/Msgaihede/mtg-grimoire/commit/2531db8ab7e01586a1058cec7a0bbd07fc3a94ce))
* **core:** the shared core's second step - storage ([f41d004](https://github.com/Msgaihede/mtg-grimoire/commit/f41d004739fdc818903258dfede9ff8de711c684))
* **core:** the shared core's third step - state ([28258b2](https://github.com/Msgaihede/mtg-grimoire/commit/28258b2157736091472b634720595a4dd14bfe6c))
* **core:** the state every host holds, the one update hook and the event sink ([d2b47f8](https://github.com/Msgaihede/mtg-grimoire/commit/d2b47f880c4fdbe761cc8e6ee9349c5f5bc77b4e))
* **decks:** a View all toggle that shows every deck without the folders ([290bcc4](https://github.com/Msgaihede/mtg-grimoire/commit/290bcc4321911eab748af0c174d9692510d12b5a))
* **decks:** a View all toggle that shows every deck without the folders ([66c87ea](https://github.com/Msgaihede/mtg-grimoire/commit/66c87ea83be5f8369a4437178c2175481ffcf856)), closes [#750](https://github.com/Msgaihede/mtg-grimoire/issues/750)
* **light:** the light app's spec and a skeleton that runs - one entry, two faces ([#759](https://github.com/Msgaihede/mtg-grimoire/issues/759)) ([1126484](https://github.com/Msgaihede/mtg-grimoire/commit/1126484c7a227cb0a92ac4326238fc2b47bc59dc))
* **relay:** rate limit the five routes a caller reaches with no token ([#758](https://github.com/Msgaihede/mtg-grimoire/issues/758)) ([7f7974d](https://github.com/Msgaihede/mtg-grimoire/commit/7f7974db2cd899e95f478d6bbb42b1a6b9db00c1))
* **scanner:** a "Next card needing a decision" button in the tray ([2b84504](https://github.com/Msgaihede/mtg-grimoire/commit/2b8450484c992b6459d2f7fa0177faf90fef1c8c))
* **scanner:** a "Next card needing a decision" button in the tray ([fca0f98](https://github.com/Msgaihede/mtg-grimoire/commit/fca0f9831da5424090f7150f70237f4563f737b4)), closes [#739](https://github.com/Msgaihede/mtg-grimoire/issues/739)
* **scanner:** a confirmation-gated Clear all… on the tray ([79e5000](https://github.com/Msgaihede/mtg-grimoire/commit/79e50008f6e4ac834c6e42a57b2e67bf10ddbd3b))
* **scanner:** a confirmation-gated Clear all… on the tray ([4974e5e](https://github.com/Msgaihede/mtg-grimoire/commit/4974e5e6dda25e91b9c56cd74a11c2b2bc89db84)), closes [#738](https://github.com/Msgaihede/mtg-grimoire/issues/738)
* **scanner:** Reset evidence beside the Match progress bar ([a020e7a](https://github.com/Msgaihede/mtg-grimoire/commit/a020e7a79d1bedd21674b9eeab562854d1d21331))
* **scanner:** Reset evidence beside the Match progress bar ([#740](https://github.com/Msgaihede/mtg-grimoire/issues/740)) ([d6af06e](https://github.com/Msgaihede/mtg-grimoire/commit/d6af06e57dbe62ba4d4fad11da2567312fa64c6c))
* **scanner:** show each scanned card's price in the tray ([d1d89cf](https://github.com/Msgaihede/mtg-grimoire/commit/d1d89cf871ac9da7268965514103780e3d4ef73c))
* **scanner:** show each scanned card's price in the tray ([a0dc695](https://github.com/Msgaihede/mtg-grimoire/commit/a0dc695319ab903abfcacf70d7e8f83f22f1d4d2)), closes [#736](https://github.com/Msgaihede/mtg-grimoire/issues/736)
* **share:** point the app at the deployed share Worker ([#756](https://github.com/Msgaihede/mtg-grimoire/issues/756)) ([80b1ba0](https://github.com/Msgaihede/mtg-grimoire/commit/80b1ba0e4cba431b2410118743e8f13ebe4bc5c9))
* **sync:** a baseline op can name its emission on the wire ([550e070](https://github.com/Msgaihede/mtg-grimoire/commit/550e070961c182aef31c4a3e02fa2e12c6094118))
* **sync:** a claim that names its emission is consumed once and never judged by the watermark ([08a47b7](https://github.com/Msgaihede/mtg-grimoire/commit/08a47b7e490f79f5779020a2d11a6d3cdf4efbc9))
* **sync:** a device mints a generation when capture turns on, and forgetting a log opens the gap ([5434603](https://github.com/Msgaihede/mtg-grimoire/commit/54346038210a482469c67fcb5b23799c54e9aca2))
* **sync:** a held-back op holds the claim that contains it, and a dropped group opens the gap ([6c37ad3](https://github.com/Msgaihede/mtg-grimoire/commit/6c37ad34d5267b0452a21555f5ab3058e09ce504))
* **sync:** an active claim writes nothing on a row held here, and a covered put takes the op path there ([ffdcf6d](https://github.com/Msgaihede/mtg-grimoire/commit/ffdcf6d3dc5395ec7f1bdf1996d202b4ab47071a))
* **sync:** number a baseline's ops and name what claims carried in its horizon ([6021fa8](https://github.com/Msgaihede/mtg-grimoire/commit/6021fa8e5d5fc8b53d15723192f186010bae8ffb))
* **sync:** the client sends emissions, waits on anything pending, and passes held-back batches to apply ([541a647](https://github.com/Msgaihede/mtg-grimoire/commit/541a647c2d94707c167359b0ad6bcb23a06bed4b))
* **sync:** the emission ledger - generations, taken marks, the gap and carried ([b1d7f7d](https://github.com/Msgaihede/mtg-grimoire/commit/b1d7f7d22a05ec1994d0e68557d88659994ca5f4))


### Bug Fixes

* **core:** pin that a two-connection state hooks the connection that writes, and correct the record ([985cbcf](https://github.com/Msgaihede/mtg-grimoire/commit/985cbcfc70e3856beeb5f15fb1502da904032cb4))
* **core:** the fence's I/O rule reads the whole of what ships - and the coverage script with it ([c236140](https://github.com/Msgaihede/mtg-grimoire/commit/c236140e16c12239addea82a11f00cf4ec2dabb2)), closes [#761](https://github.com/Msgaihede/mtg-grimoire/issues/761)
* **core:** what a fresh reviewer found in step 7 ([c9ae72a](https://github.com/Msgaihede/mtg-grimoire/commit/c9ae72a7688aebd9955422a90e3381ace541ee55))
* **core:** what a fresh reviewer found in the feeds' and the image cache's move ([30d29e6](https://github.com/Msgaihede/mtg-grimoire/commit/30d29e6fe95af910dad84d8b270af7039a9e8950))
* **dev:** keep every dev server's watcher out of build output ([#760](https://github.com/Msgaihede/mtg-grimoire/issues/760)) ([591334c](https://github.com/Msgaihede/mtg-grimoire/commit/591334ca8eeb83b9180f7c34f0b7281a068a5342))
* **home, card:** Activity feed on mount, sticky-note reorder with pins, Combos read error, update poll ([afbc76a](https://github.com/Msgaihede/mtg-grimoire/commit/afbc76a3bc070d7d30299ffcd3f7dc0f457acd45))
* **home, card:** four stale-state bugs from the 2026-09-26 review ([031ff92](https://github.com/Msgaihede/mtg-grimoire/commit/031ff92d2792357ba19519b9265e3945e659961e)), closes [#556](https://github.com/Msgaihede/mtg-grimoire/issues/556)
* paste plain-text lines into a deck to-do list as sibling to-dos ([3756cd0](https://github.com/Msgaihede/mtg-grimoire/commit/3756cd045da6110871d1c730b62dfa2f4a730607))
* paste plain-text lines into a deck to-do list as sibling to-dos ([079ab7a](https://github.com/Msgaihede/mtg-grimoire/commit/079ab7a6cdf577fb5577890f363fe83cc8f42216))
* **reset:** gate the Windows-only test's module, not the test ([6209bad](https://github.com/Msgaihede/mtg-grimoire/commit/6209badf62d1ae380a23cf527ab924f7e4ed5649))
* **scanner:** a minimized Scanner window pauses, then lets go of the camera and the lease ([137db7d](https://github.com/Msgaihede/mtg-grimoire/commit/137db7d6a5af1941994d1f191ac1dd3d2cf58fed))
* **scanner:** a minimized Scanner window pauses, then lets go of the camera and the lease ([c4014f6](https://github.com/Msgaihede/mtg-grimoire/commit/c4014f6b7c7773cd7d8ac2f24a48f7b86277d6c2)), closes [#556](https://github.com/Msgaihede/mtg-grimoire/issues/556)
* **scanner:** an unread early decision goes back to the bar, and adds keep a three-frame gap ([6bca0a2](https://github.com/Msgaihede/mtg-grimoire/commit/6bca0a2429109fae30f8a81e18f372ca9936de5f))
* **scanner:** an unread early decision goes back to the bar, and adds keep a three-frame gap ([1ba183d](https://github.com/Msgaihede/mtg-grimoire/commit/1ba183da90e1dc637856c60f5cb7cc1192aeef31)), closes [#735](https://github.com/Msgaihede/mtg-grimoire/issues/735)
* **scanner:** wait before grabbing the detail frame, so the collector band is not read blurred ([7e39771](https://github.com/Msgaihede/mtg-grimoire/commit/7e397710dec2d9e7fe9bb7e9b571e1be76f6970e))
* **scanner:** wait before grabbing the detail frame, so the collector band is not read blurred ([deeb330](https://github.com/Msgaihede/mtg-grimoire/commit/deeb3307f6302a0f2884e52ba2785e021e3b5eaa)), closes [#741](https://github.com/Msgaihede/mtg-grimoire/issues/741)
* **share-worker:** fix the share Worker before its first deploy ([a398b1e](https://github.com/Msgaihede/mtg-grimoire/commit/a398b1e4f2c2b7763b65a867670e2949533a24a2))
* **share-worker:** refuse a removed device's leftover token on the share routes ([f5223fd](https://github.com/Msgaihede/mtg-grimoire/commit/f5223fdf7f208bd9963e64d2ff2e5d2365772ca2)), closes [#548](https://github.com/Msgaihede/mtg-grimoire/issues/548)
* **share-worker:** single-encode snapshots, reclaim R2 on revoke and on racing uploads, keep the publish date through a lapse ([ff98070](https://github.com/Msgaihede/mtg-grimoire/commit/ff98070e1ebf1bf64de849ad2d9276a76a1b7fa6)), closes [#548](https://github.com/Msgaihede/mtg-grimoire/issues/548)
* **sync:** a baseline claim names its emission ([b03b0b7](https://github.com/Msgaihede/mtg-grimoire/commit/b03b0b7f19fddf5baa68263886e62434b1c165f5))
* **sync:** a claim never builds a row this device merged into another ([a776926](https://github.com/Msgaihede/mtg-grimoire/commit/a776926d03f5d42d12c88cbf9c713069834ff242))
* **sync:** a claim never builds a uid merged away earlier in its own page ([9af19fe](https://github.com/Msgaihede/mtg-grimoire/commit/9af19fec7b18140bb60b836bc98d93441119144a))
* **sync:** a device that held a group before rejoins resumed, and a re-pair opens no gap ([2663259](https://github.com/Msgaihede/mtg-grimoire/commit/266325952f82093453050ee963136532ca088263))
* **sync:** a folder with no sync_uid no longer fails every pull ([cb3212f](https://github.com/Msgaihede/mtg-grimoire/commit/cb3212fbfdce9fe5de4949a0efdf8d1a289ca210))
* **sync:** a held-back op's stray reference is stripped, and rehome ships above the test modules ([7e18739](https://github.com/Msgaihede/mtg-grimoire/commit/7e187393834a5a78278eeefcbe49d2e1a58fa4c2))
* **sync:** a uid absorbed by a grain hit is retired too ([fff1088](https://github.com/Msgaihede/mtg-grimoire/commit/fff10887fe9b1f9f28a43afbb78b265a7f296e2f))
* **sync:** an apply that changes nothing leaves a row's updated_at alone ([4fb58a6](https://github.com/Msgaihede/mtg-grimoire/commit/4fb58a62550377e69c7c1681ab8e6374ef3f3969))
* **sync:** build the relay socket's upgrade request from the URL ([76f99af](https://github.com/Msgaihede/mtg-grimoire/commit/76f99af43636d867d3eee3237a9cffa65889b1aa))
* **sync:** the final review's two over-counts and the held-back stall ([b4406e6](https://github.com/Msgaihede/mtg-grimoire/commit/b4406e6bb0183cdcbb9091bfd530ecade62b8b50))
* **sync:** the relay socket never connected, and a nameless folder failed every pull ([d8291a5](https://github.com/Msgaihede/mtg-grimoire/commit/d8291a50fe6a7ec09024baffc27ebf2123795ebd))
* **sync:** what a fresh reviewer found in step 6a ([5793471](https://github.com/Msgaihede/mtg-grimoire/commit/5793471d661ec86f650cd78d5dd42535b25910bc))
* **sync:** what a fresh reviewer found in step 6b ([216d668](https://github.com/Msgaihede/mtg-grimoire/commit/216d668a49a6bc287e30f80ec81cae82bbfe8c94))

## [0.39.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.38.0...v0.39.0) (2026-10-01)


### Features

* **scanner:** detect foil from the collector line's separator, with an Unknown tray finish ([1616bf0](https://github.com/Msgaihede/mtg-grimoire/commit/1616bf090290ac2f002b7bf871a0918e99fab923))


### Bug Fixes

* **scanner:** picking a single-finish printing settles an Unknown row's finish ([4d2f7ea](https://github.com/Msgaihede/mtg-grimoire/commit/4d2f7ea4a40b936adafe5bfd652ec20ea991ecda))

## [0.38.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.37.1...v0.38.0) (2026-10-01)


### Features

* **scanner:** match strip, camera picker, card-added overlay and a wider tray ([af3e182](https://github.com/Msgaihede/mtg-grimoire/commit/af3e18210ffdafe81157dd8f91ad3e3e1ccef9d2))
* **scanner:** match strip, camera picker, card-added overlay and a wider tray ([066bd81](https://github.com/Msgaihede/mtg-grimoire/commit/066bd8119220ff200aa4bace8f815f661b12986c))

## [0.37.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.37.0...v0.37.1) (2026-09-30)


### Bug Fixes

* **scanner:** Exact reads from the sharpest views, and fits after a conflicting parse ([1495a17](https://github.com/Msgaihede/mtg-grimoire/commit/1495a17dadb1afd136e096596cca755f0ae5ae0e))
* **scanner:** Exact's collector panel says when the read fits the resolved printing ([7c826ed](https://github.com/Msgaihede/mtg-grimoire/commit/7c826ed8daedb2f5af6747bd00ec58704f48c3d6))
* **scanner:** find a collector band's lines on its left 60% ([73183e7](https://github.com/Msgaihede/mtg-grimoire/commit/73183e783a1a51ebf0641764662de5cf2a09f8e5))
* **scanner:** keep Douglas-Peucker's forced vertices on the card's corners ([a8192e3](https://github.com/Msgaihede/mtg-grimoire/commit/a8192e300e101e64b2bd069d8232c5cf722ff493))
* **scanner:** limit a decision to the title's cards and fit blurry collector reads ([0a3e632](https://github.com/Msgaihede/mtg-grimoire/commit/0a3e6320302afbbe01fa0c8f240fefc91959ea75))
* **scanner:** never relabel a held quad by a quarter-turn; fit a number with a stuck rarity letter ([2767a87](https://github.com/Msgaihede/mtg-grimoire/commit/2767a8786fa04c118be6656b770a7e245151baef))
* **scanner:** read the collector band on every Fast card, from the detail frame ([3f01635](https://github.com/Msgaihede/mtg-grimoire/commit/3f01635a87ea263b8cb4cfd2dfb27b97d46713be))
* **scanner:** read the collector band, limit decisions to the title's cards, fix two quad faults ([b2ed977](https://github.com/Msgaihede/mtg-grimoire/commit/b2ed977be5d5c833bd9381b033595f8dbb4a22be))
* **scanner:** the title readout names each front face once ([21b1c01](https://github.com/Msgaihede/mtg-grimoire/commit/21b1c01527cbfdc7a7243edde39fe324e4401245))

## [0.37.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.36.0...v0.37.0) (2026-09-30)


### Features

* **scanner:** count descriptors per match, and report them in eval ([bb3ea86](https://github.com/Msgaihede/mtg-grimoire/commit/bb3ea866ff34f2e554fac884345098ed41c7e472))
* **scanner:** detect-bench reports CPU time and the verdict's stage means ([cdeaaaa](https://github.com/Msgaihede/mtg-grimoire/commit/cdeaaaa1838d8dd60b0dcc4c488b974cf8c96b18))
* **scanner:** find the card's outer edge and exact corners ([2d0f2f8](https://github.com/Msgaihede/mtg-grimoire/commit/2d0f2f86c925a08a8e703c9cfa81ba7b4cd16afe))
* **scanner:** find the card's outer edge and exact corners ([#703](https://github.com/Msgaihede/mtg-grimoire/issues/703)) ([46bfec9](https://github.com/Msgaihede/mtg-grimoire/commit/46bfec93259b46262cbfb909b051f9226ed41a60))
* **scanner:** hold a stretch's orientation and hash three views, not six ([#704](https://github.com/Msgaihede/mtg-grimoire/issues/704)) ([f6e1a75](https://github.com/Msgaihede/mtg-grimoire/commit/f6e1a75df48c09d6a7fefca73fe09a04442e215b))
* **scanner:** hold a stretch's orientation and hash three views, not six ([#704](https://github.com/Msgaihede/mtg-grimoire/issues/704)) ([9c3db87](https://github.com/Msgaihede/mtg-grimoire/commit/9c3db878e1f86bb653985120e1c35f64ecf37542))
* **scanner:** let Fast decide in fewer frames when the match is clear ([6abc8bb](https://github.com/Msgaihede/mtg-grimoire/commit/6abc8bb6461f06fe08c1b96657add3f917b6f1c3))
* **scanner:** let Fast decide in fewer frames when the match is clear ([54b64e0](https://github.com/Msgaihede/mtg-grimoire/commit/54b64e083ca808dc0f19b1a037c9d5e0407fecdf)), closes [#705](https://github.com/Msgaihede/mtg-grimoire/issues/705)
* **scanner:** read the title and collector bands from full-resolution pixels ([9d473c7](https://github.com/Msgaihede/mtg-grimoire/commit/9d473c7faac146195364a934cc1248c4e47e7a66))
* **scanner:** read the title and collector bands from full-resolution pixels ([a370106](https://github.com/Msgaihede/mtg-grimoire/commit/a370106835a1770681c362bce277f12661ce0ca9))
* **scanner:** search a locked card's window with the mask that found it ([2b52918](https://github.com/Msgaihede/mtg-grimoire/commit/2b5291821a8327bc725bbc9a7321210ebc7fea98))
* **scanner:** track the locked card in a window instead of re-detecting the frame ([238915a](https://github.com/Msgaihede/mtg-grimoire/commit/238915a8b4288cdffcb0ff46c91425b8e91635ae))


### Bug Fixes

* **decks:** draw the token band's controls as the card stack's column ([af5691e](https://github.com/Msgaihede/mtg-grimoire/commit/af5691ec49c993da2a6ec18e346a9c7eb3c232e6))
* **decks:** draw the token band's controls as the card stack's column ([6ae7088](https://github.com/Msgaihede/mtg-grimoire/commit/6ae7088301848af7f476b333ffb03f187d4f535e)), closes [#711](https://github.com/Msgaihede/mtg-grimoire/issues/711)
* **decks:** fade a token at 0 to 40% on the Tokens & Emblems band ([36a2e90](https://github.com/Msgaihede/mtg-grimoire/commit/36a2e90f1f57729bd4c8f8d8ea14fc8ce4d7ac33))
* **decks:** fade a token at 0 to 40% on the Tokens & Emblems band ([321436f](https://github.com/Msgaihede/mtg-grimoire/commit/321436fe1fa1644b4892a115a83f3d721cd44e60)), closes [#712](https://github.com/Msgaihede/mtg-grimoire/issues/712)
* **scanner:** a card a false change forgot is a second opinion when it returns ([4e22d98](https://github.com/Msgaihede/mtg-grimoire/commit/4e22d98362afad63341d2a4230f50d375a0380a4))
* **scanner:** a quad named from its other end keeps the lock ([bac50a4](https://github.com/Msgaihede/mtg-grimoire/commit/bac50a49549cc906658a41eeb9bb26d1cc1f1900))
* **scanner:** break exact evidence ties on the lower id in the tracker ([257cebe](https://github.com/Msgaihede/mtg-grimoire/commit/257cebeb16dd56c3c683bd9517e525cdce7651fb))
* **scanner:** break exact evidence ties on the lower id in the tracker ([4c73aeb](https://github.com/Msgaihede/mtg-grimoire/commit/4c73aeb2ca024208c8677d762c03a0924b41ad6f))
* **scanner:** four OCR and name-index accuracy bugs ([0c3c1ce](https://github.com/Msgaihede/mtg-grimoire/commit/0c3c1ce0e2fb8321421fc1eb3a50e26622e65891))
* **scanner:** four OCR and name-index accuracy bugs ([3c45931](https://github.com/Msgaihede/mtg-grimoire/commit/3c4593134d3ba0ae072e1bd62ae5948cd7096e0f)), closes [#709](https://github.com/Msgaihede/mtg-grimoire/issues/709)
* **scanner:** make the window reproduce the full sweep's quad ([262934a](https://github.com/Msgaihede/mtg-grimoire/commit/262934a160a753ef24f7d8ec3dff44d0882e7eb3))
* **scanner:** reach the set past a collector line's total, and ship the measured defaults ([c0144d4](https://github.com/Msgaihede/mtg-grimoire/commit/c0144d46cf23bde56947224ddbce133aae5b2928))
* **scanner:** run Exact's resolve off the frame path ([7b98116](https://github.com/Msgaihede/mtg-grimoire/commit/7b98116f5a53c4b47c3a5d218cbd1d0af6792623))
* **scanner:** run Exact's resolve off the frame path ([489f971](https://github.com/Msgaihede/mtg-grimoire/commit/489f971e8df8744766e43cdccd709c05dc07b114)), closes [#706](https://github.com/Msgaihede/mtg-grimoire/issues/706)
* **scanner:** see a card stacked on a decided one ([#710](https://github.com/Msgaihede/mtg-grimoire/issues/710)) ([f4b3b47](https://github.com/Msgaihede/mtg-grimoire/commit/f4b3b47276d5682b3b650ea8ae5fbfcc8de26be5))
* **scanner:** see a card stacked on a decided one ([#710](https://github.com/Msgaihede/mtg-grimoire/issues/710)) ([2328148](https://github.com/Msgaihede/mtg-grimoire/commit/23281488c35f23b69d7e6e4e6f8d39a8d2386c34))
* **scanner:** tell a card back after a false change by its ring or its printing ([cadfa92](https://github.com/Msgaihede/mtg-grimoire/commit/cadfa92b88ed535051a6383a48f372f6956a6115))
* **scanner:** the window answers only with what the lock would accept ([c0f7eac](https://github.com/Msgaihede/mtg-grimoire/commit/c0f7eac5c43bdcb2c0c8832287c04c5fe78024fc))
* **scanner:** three frames at rest in Exact, and keep an unanswered memory ([0cff4cb](https://github.com/Msgaihede/mtg-grimoire/commit/0cff4cb2e7c3cd484e30d0b25c3771f2a14fb83a))


### Performance Improvements

* **scanner:** read OCR bands without running text detection ([8bb6dca](https://github.com/Msgaihede/mtg-grimoire/commit/8bb6dca821c2be4a97524d73474a6dc5df8c8932))
* **scanner:** read OCR bands without running text detection ([0395017](https://github.com/Msgaihede/mtg-grimoire/commit/0395017c868f0d369769d423b7c5b8ebb25de87a)), closes [#707](https://github.com/Msgaihede/mtg-grimoire/issues/707)
* **scanner:** rectify a frame once, and build previews only on request ([a0da30d](https://github.com/Msgaihede/mtg-grimoire/commit/a0da30da97bd802b5c1a2b8874eaf20541c506d6))
* **scanner:** rectify a frame once, and build previews only on request ([d7d78b0](https://github.com/Msgaihede/mtg-grimoire/commit/d7d78b04d4b6321541aada12ce5bc1da91fbd6e1)), closes [#701](https://github.com/Msgaihede/mtg-grimoire/issues/701)

## [0.36.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.35.0...v0.36.0) (2026-09-30)


### Features

* **decks:** match token quantity buttons to the deck's own size ([268d9f9](https://github.com/Msgaihede/mtg-grimoire/commit/268d9f9e3b3e5cd263d19be5b5ae439e66fc4bd0))
* **decks:** match token quantity buttons to the deck's own size ([8a1a20e](https://github.com/Msgaihede/mtg-grimoire/commit/8a1a20efa5f21bd8cbaa2c07caa4b81b0636701c)), closes [#687](https://github.com/Msgaihede/mtg-grimoire/issues/687)
* **decks:** notes and to-dos side by side in one row ([#685](https://github.com/Msgaihede/mtg-grimoire/issues/685)) ([f93d230](https://github.com/Msgaihede/mtg-grimoire/commit/f93d23021991f90543a7ff6e622c07ae54a533ae))
* **decks:** notes and to-dos side by side in one row ([#685](https://github.com/Msgaihede/mtg-grimoire/issues/685)) ([32f618f](https://github.com/Msgaihede/mtg-grimoire/commit/32f618f2d9677bb3b12bae608df3c48f6dcd76fa))
* **decks:** titled to-do lists with free text ([#688](https://github.com/Msgaihede/mtg-grimoire/issues/688)) ([c3c5639](https://github.com/Msgaihede/mtg-grimoire/commit/c3c56392499b33ef7af3038ae875d0d9e7f2fb83))
* **decks:** titled to-do lists with free text ([#688](https://github.com/Msgaihede/mtg-grimoire/issues/688)) ([99f4c01](https://github.com/Msgaihede/mtg-grimoire/commit/99f4c0172792a6a43b2aa289ed9953780f61a4e6))


### Bug Fixes

* **decks:** decode the entities the note editor writes ([7d11faf](https://github.com/Msgaihede/mtg-grimoire/commit/7d11fafa8a826dafebf0a1e31148f9dfc30e8f5a))
* **decks:** decode the entities the note editor writes ([2c75094](https://github.com/Msgaihede/mtg-grimoire/commit/2c7509481060db4e27db7683f3f4025a367d4bff))
* **decks:** honour a deck's add location for adds from outside the editor ([93ca3d9](https://github.com/Msgaihede/mtg-grimoire/commit/93ca3d97af6659084dfab457a1bb8b1a9333edee))
* **decks:** honour a deck's add location for adds from outside the editor ([9222494](https://github.com/Msgaihede/mtg-grimoire/commit/922249445332647390c1af367bfafad3ba6d75bc)), closes [#693](https://github.com/Msgaihede/mtg-grimoire/issues/693)
* **shell:** never paint nav labels on a collapsed rail ([26f024d](https://github.com/Msgaihede/mtg-grimoire/commit/26f024d831d2e210d079315e6446f1bb4d01d58f))
* **shell:** never paint nav labels on a collapsed rail ([8eb58ef](https://github.com/Msgaihede/mtg-grimoire/commit/8eb58eff07c955fde9b350ab0bbe57da0d199229)), closes [#694](https://github.com/Msgaihede/mtg-grimoire/issues/694)
* step onto tokens with the arrow keys in the card and printings modals ([db5fbcb](https://github.com/Msgaihede/mtg-grimoire/commit/db5fbcba6d8bb2dbe1b4790050c66a7539872a44))
* step onto tokens with the arrow keys in the card and printings modals ([2627615](https://github.com/Msgaihede/mtg-grimoire/commit/26276154e4fd073d34d2c98ee0426adfaa6a3a87)), closes [#686](https://github.com/Msgaihede/mtg-grimoire/issues/686)

## [0.35.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.34.1...v0.35.0) (2026-09-29)


### Features

* **collection:** dock the quick bar over the collection ([29d0f3c](https://github.com/Msgaihede/mtg-grimoire/commit/29d0f3cf4d1dfb1d54af9b70af3fad9b40402b1d))
* deck-linked to-do list and a To-dos home widget ([cd5cecd](https://github.com/Msgaihede/mtg-grimoire/commit/cd5cecd7475c8d29b6e4145de8a9441dcd9dc7a8))
* **decks:** a checklist mode for the note editor ([d21484a](https://github.com/Msgaihede/mtg-grimoire/commit/d21484a4f32c9c1540718801ebb061d3d6f66ddb))
* **decks:** a To-do band under the notes band ([539addd](https://github.com/Msgaihede/mtg-grimoire/commit/539addd060b6bdfae99f349d72b8c4cddfbf681f))
* **decks:** derive game markers — The Monarch, The Ring, The Initiative, dungeons ([6644ee6](https://github.com/Msgaihede/mtg-grimoire/commit/6644ee61c970a3e8245a52458c10b79c25c6e465))
* **decks:** derive game markers — The Monarch, The Ring, The Initiative, dungeons ([d97d02e](https://github.com/Msgaihede/mtg-grimoire/commit/d97d02e5ffc2c910ded71021363c9692bbefb1ec)), closes [#670](https://github.com/Msgaihede/mtg-grimoire/issues/670)
* **decks:** fade the art of zero-quantity tokens in the Tokens & Emblems band ([274bc9e](https://github.com/Msgaihede/mtg-grimoire/commit/274bc9efb23846ed5a8e2ac2ec1f5a3ec7b0a09b))
* **decks:** fade the art of zero-quantity tokens in the Tokens & Emblems band ([81ef399](https://github.com/Msgaihede/mtg-grimoire/commit/81ef399ab3deb4a74d75f8b02945265346b146a0)), closes [#673](https://github.com/Msgaihede/mtg-grimoire/issues/673)
* **decks:** keep a token with copies when the card that made it is cut ([c373924](https://github.com/Msgaihede/mtg-grimoire/commit/c373924527fe20f63dedf7d13e310b5af10de08e))
* **decks:** keep a token with copies when the card that made it is cut ([d52d805](https://github.com/Msgaihede/mtg-grimoire/commit/d52d805fa66a1521cf2c0168e5f291002d66e75d))
* **decks:** mirror the to-do commands in ipc.ts and the Storybook fake ([2422b8c](https://github.com/Msgaihede/mtg-grimoire/commit/2422b8cb6c4685b9dcf0a95e365d2736cf68d500))
* **decks:** read, count and tick the to-do checklist dialect ([f8b0af8](https://github.com/Msgaihede/mtg-grimoire/commit/f8b0af83034b26622216b443303405d1b95fd566))
* **decks:** store a to-do checklist on each deck (user schema v58) ([482ca26](https://github.com/Msgaihede/mtg-grimoire/commit/482ca2636ba15ac8b9fd19f324d5c95f6b580e1b))
* dock a filter quick bar over the card walls ([ad22d1f](https://github.com/Msgaihede/mtg-grimoire/commit/ad22d1f01dfaffb968f5df424b71b315f0189b52))
* **home:** a To-dos widget that gathers open to-dos across decks ([c1da0a4](https://github.com/Msgaihede/mtg-grimoire/commit/c1da0a40a06d8d40b8b3213bfa550b381cee218c))
* **search:** dock the quick bar on the card search ([cc6e5bf](https://github.com/Msgaihede/mtg-grimoire/commit/cc6e5bf341fa18a130f8a09c21f19e13f0173fe1))
* **search:** expose the filter row's seams for the quick bar ([d0171d4](https://github.com/Msgaihede/mtg-grimoire/commit/d0171d48a2c824499139b34e89dc312bafadcf77))
* **search:** the filter quick bar ([a412c86](https://github.com/Msgaihede/mtg-grimoire/commit/a412c86d3d7883f08782ae0073e22e37b4d0e7a0))
* **shelves:** let a docked bar stack the shelf bar under it ([31630f9](https://github.com/Msgaihede/mtg-grimoire/commit/31630f95fed522af5a47bc5c6e21461adf672538))
* **tags:** scroll the Tags page as one page and dock the quick bar ([ef221d1](https://github.com/Msgaihede/mtg-grimoire/commit/ef221d164dd1a5e3b953f54b2188e534624d65c7))
* **ui:** share the docked bar's primitives and add useFilterQuickBar ([fc5149b](https://github.com/Msgaihede/mtg-grimoire/commit/fc5149b6066068d946543bb3e3e0d823a962a124))
* **wishlist:** dock the quick bar over the wishlist ([e95a80b](https://github.com/Msgaihede/mtg-grimoire/commit/e95a80bdb44e44249d6ba81c4ec695d8b1b85734))


### Bug Fixes

* **decks:** compare managed-wishlist tokens by the deck's mode ([9a4f8b3](https://github.com/Msgaihede/mtg-grimoire/commit/9a4f8b3459a5812a2803367a88af80042b4d405e))
* **decks:** compare managed-wishlist tokens by the deck's mode ([#675](https://github.com/Msgaihede/mtg-grimoire/issues/675)) ([8a263e2](https://github.com/Msgaihede/mtg-grimoire/commit/8a263e269c28d3946d15bf47d2fb90cddf4e071d))
* **decks:** compare to-do drafts losslessly so a formatting-only edit still saves ([f475be1](https://github.com/Msgaihede/mtg-grimoire/commit/f475be10c9412d9f8b3dba68248958f37ffe5aaa))
* **decks:** keep every checklist line a to-do under Enter, Backspace and Delete ([d56e85a](https://github.com/Msgaihede/mtg-grimoire/commit/d56e85a1f110fffa4f3ae07d331ae2188aeb39fe))
* **decks:** never lose a reverted to-do edit, and skip saves that change nothing ([1b5d82b](https://github.com/Msgaihede/mtg-grimoire/commit/1b5d82b2f3814a9ffe1780fd1f3d4d33fcd630b0))
* **decks:** serialize the To-do band's autosaves and drop stale reads ([a39291c](https://github.com/Msgaihede/mtg-grimoire/commit/a39291c1f5c8b27dd0b916f5892c4c1dce8b701a))
* **dock:** keep a docked column off the scroller's bottom padding ([6705de4](https://github.com/Msgaihede/mtg-grimoire/commit/6705de45fb247b42381e7ee891fa482b50553a6a))
* **home:** honest To-dos empty states, clamped rows, and inert boxless lines ([1f43faf](https://github.com/Msgaihede/mtg-grimoire/commit/1f43faf24a46b3ede5d7c87f422076ba60ae06a0))
* **search:** cap the quick bar's folded mana-value summary ([65a600b](https://github.com/Msgaihede/mtg-grimoire/commit/65a600bb6e9408f4329f04e6675c00f52dba6ed2))
* **search:** give the quick bar's tray its filter-row container ([fa52434](https://github.com/Msgaihede/mtg-grimoire/commit/fa524344578d7db650190553972415be5884a1da))
* **shelves:** reveal rows below a docked bar as well as the shelf bar ([dd4b613](https://github.com/Msgaihede/mtg-grimoire/commit/dd4b613329dcf14401f67a3ea0f1bf2be9616655))
* **tags:** fade the quick bar's tag lead only while it overflows ([928f57a](https://github.com/Msgaihede/mtg-grimoire/commit/928f57ad3c28d23d0724bab6e27be42e1e989a7a))
* **tags:** give the Tags page story a scroller for the growing wall ([62a9823](https://github.com/Msgaihede/mtg-grimoire/commit/62a9823cc7ee8511ae6731bbd22bb1449e70ebf0))

## [0.34.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.34.0...v0.34.1) (2026-09-29)


### Bug Fixes

* **update:** remove update signing ([#674](https://github.com/Msgaihede/mtg-grimoire/issues/674)) ([c0e4578](https://github.com/Msgaihede/mtg-grimoire/commit/c0e45783de242b4a4afbb177e4afd8875fcfe313))

## [0.34.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.33.0...v0.34.0) (2026-09-28)


### Features

* **decks:** dock the undocked toolbar and word its buttons on wide windows ([f092e1e](https://github.com/Msgaihede/mtg-grimoire/commit/f092e1ef70623fd6c8dc7c421411b4e2c951de98))
* **decks:** dock the undocked toolbar and word its buttons on wide windows ([9eec133](https://github.com/Msgaihede/mtg-grimoire/commit/9eec1335b9663f3c1a7b1a0ca4bfb290a0e32974)), closes [#646](https://github.com/Msgaihede/mtg-grimoire/issues/646)
* **decks:** show ten quick-add suggestions and count the rest ([eac9cf1](https://github.com/Msgaihede/mtg-grimoire/commit/eac9cf1c04aefa9afbe5f7c1fd43ca0aab44b5f3))
* **decks:** show ten quick-add suggestions and count the rest ([436448e](https://github.com/Msgaihede/mtg-grimoire/commit/436448eedd1999fd22d615fb115c3ae3182e438b)), closes [#648](https://github.com/Msgaihede/mtg-grimoire/issues/648)
* **relay:** serve /keys?epoch=, accept a removal's two-epoch step, tell the log its roster ([50db28f](https://github.com/Msgaihede/mtg-grimoire/commit/50db28fab7b7e95a545f2c2a02f366cfb987aeb8)), closes [#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)
* **update:** compile in the production signing key ([4175c91](https://github.com/Msgaihede/mtg-grimoire/commit/4175c91aa949ec109fac005d9cc3b6894bc7d204))
* **update:** verify a minisign signature before staging an update ([ac226e5](https://github.com/Msgaihede/mtg-grimoire/commit/ac226e516609895da41639d7149588c9a32bcd21))


### Bug Fixes

* **capabilities:** open every file dialog from Rust, and narrow the opener ([2ca9bdf](https://github.com/Msgaihede/mtg-grimoire/commit/2ca9bdfdf7d7d956d59599b1befcab9addc089f0))
* close the remaining desktop security gaps ([#545](https://github.com/Msgaihede/mtg-grimoire/issues/545)) ([191c31f](https://github.com/Msgaihede/mtg-grimoire/commit/191c31f9a51d2d0a6df53bec93734e0206c2400c))
* **decks:** back the search column's Add button like the card steppers ([#645](https://github.com/Msgaihede/mtg-grimoire/issues/645)) ([aea7156](https://github.com/Msgaihede/mtg-grimoire/commit/aea7156596ff41af675e056c8d9e9bc25a0f3afb))
* **decks:** back the search column's Add button like the card steppers ([#645](https://github.com/Msgaihede/mtg-grimoire/issues/645)) ([a0fd781](https://github.com/Msgaihede/mtg-grimoire/commit/a0fd7811b62e4c79d9c476da6540f173ce16ce24))
* **decks:** keep a card's label when its printing changes ([efeb420](https://github.com/Msgaihede/mtg-grimoire/commit/efeb4201bbadbedbf26c0866a72106a621bd1835))
* **decks:** keep a card's label when its printing changes ([d136b6b](https://github.com/Msgaihede/mtg-grimoire/commit/d136b6b0546bcfcac5c09b11737b26d7eed38d3b)), closes [#643](https://github.com/Msgaihede/mtg-grimoire/issues/643)
* **decks:** keep a label when a moved card folds onto its printing ([ca4077e](https://github.com/Msgaihede/mtg-grimoire/commit/ca4077e0598c5f71fcc2c698e952cdc06b231d62))
* **decks:** keep a label when a moved card folds onto its printing ([918824c](https://github.com/Msgaihede/mtg-grimoire/commit/918824c74eb0d628f4d6c52d858d1f45058fe5e0))
* **decks:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([c7be1e1](https://github.com/Msgaihede/mtg-grimoire/commit/c7be1e1ad16ae7a578d1e75b90d738568e090abb))
* **decks:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([82db793](https://github.com/Msgaihede/mtg-grimoire/commit/82db793389666c79a25cb84ba11e5182f1722ea5))
* **decks:** update App.test deck-gone assertions to the new copy ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([7323ddb](https://github.com/Msgaihede/mtg-grimoire/commit/7323ddb22eb1a0f6236c19097654e8ac3ac1511f))
* forget the relay cursor and ack when a device changes group ([#665](https://github.com/Msgaihede/mtg-grimoire/issues/665)) ([563032a](https://github.com/Msgaihede/mtg-grimoire/commit/563032a3bf1265d8accd69e8a2048153233c8820))
* **home:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([0e4d945](https://github.com/Msgaihede/mtg-grimoire/commit/0e4d94535161e351a773ef829afab3686878fee3))
* **home:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([e36a8d0](https://github.com/Msgaihede/mtg-grimoire/commit/e36a8d06e2b0850b2a757be40dbd6a44cd61ab77))
* **home:** shorten the missing-printing sentence in price history ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([4dbee25](https://github.com/Msgaihede/mtg-grimoire/commit/4dbee25f510f8f69a54a7de5295262e3fd9a9f6a))
* **images:** bound the image cache and let the old grid files age out ([040bd92](https://github.com/Msgaihede/mtg-grimoire/commit/040bd92019d2f66f4e196a075f8ce58f94b55126))
* network, feed and ingest edge cases ([#551](https://github.com/Msgaihede/mtg-grimoire/issues/551)) ([98d38af](https://github.com/Msgaihede/mtg-grimoire/commit/98d38afb6519af4a1a340bc84442a69c5513d00a))
* network, feed and ingest edge cases ([#551](https://github.com/Msgaihede/mtg-grimoire/issues/551)) ([d37ff5b](https://github.com/Msgaihede/mtg-grimoire/commit/d37ff5b91aa11f3aff78a327f0c85369660f80cb))
* **reconcile:** fold a merged deck card into the row of its own finish ([#662](https://github.com/Msgaihede/mtg-grimoire/issues/662)) ([93e151f](https://github.com/Msgaihede/mtg-grimoire/commit/93e151f5f47dc6c8b6e6f9209b0b5591320d9c33))
* **relay:** compact before a quota refusal; admit pushes against the key rows ([5c271a6](https://github.com/Msgaihede/mtg-grimoire/commit/5c271a69d17437262e1eff6cec6d7abdb1eed583)), closes [#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)
* **relay:** let departed devices go, cap pushes, reconcile on a budget ([1933ad7](https://github.com/Msgaihede/mtg-grimoire/commit/1933ad78f908916bce6cc06846f412f2ae8ec7d5)), closes [#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)
* **search:** back the walls' quick-add like the card steppers ([9120453](https://github.com/Msgaihede/mtg-grimoire/commit/912045335a845906342569d72f41bcad6019b972))
* **search:** back the walls' quick-add like the card steppers ([3680729](https://github.com/Msgaihede/mtg-grimoire/commit/3680729701a4808b838195eaa94b5c69424ffb8b))
* **search:** match the sort-direction names to the Decks page ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([f38449b](https://github.com/Msgaihede/mtg-grimoire/commit/f38449b883c3e599b5871cbdcc39cd79b6ab7007))
* **settings:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([9a03583](https://github.com/Msgaihede/mtg-grimoire/commit/9a03583736cc76b4c2f470c27eef64a15385bf67))
* **settings:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([a49bd51](https://github.com/Msgaihede/mtg-grimoire/commit/a49bd518dc9ee394800d33a42418eb885c438c8b))
* **share:** bound share_open and take it off the write connection ([37adcf4](https://github.com/Msgaihede/mtg-grimoire/commit/37adcf422c5f0970648e25a37a186338c629a1c2))
* **share:** the fake's share_open answers through a sync, and a share link is https alone ([69bbdb4](https://github.com/Msgaihede/mtg-grimoire/commit/69bbdb41aef05ad6decaf00167303c0fd750acb4))
* **sync:** close the sync and relay robustness gaps ([#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)) ([cbfa69f](https://github.com/Msgaihede/mtg-grimoire/commit/cbfa69f6dcfc5e382ff495b1b312cad879a6e5fe))
* **sync:** defer a refused push, rebase a corrected clock, keep the walk's roster ([937a614](https://github.com/Msgaihede/mtg-grimoire/commit/937a61451b5cb51196a59975c0d55b9f5a74085a)), closes [#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)
* **sync:** hold only what can resolve, push by bytes, catch up epoch by epoch ([924524f](https://github.com/Msgaihede/mtg-grimoire/commit/924524f1c6a62c75a7e94cc6b73e958d2912eddf)), closes [#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)
* **sync:** refresh every synced table's queries after a pull ([eda81a1](https://github.com/Msgaihede/mtg-grimoire/commit/eda81a182a3ce7738de670a56109b2ec84f7b760)), closes [#546](https://github.com/Msgaihede/mtg-grimoire/issues/546)
* **transfer:** rewrite import/export UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([4e2e093](https://github.com/Msgaihede/mtg-grimoire/commit/4e2e093ba90822ab04704888aad0d691dc488166))
* **transfer:** rewrite import/export UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([989c6ec](https://github.com/Msgaihede/mtg-grimoire/commit/989c6ec7c209ce5ea57fa3f690ea365297d3a139))
* **ui:** rewrite UI copy per the audit — remaining areas ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([d078e1e](https://github.com/Msgaihede/mtg-grimoire/commit/d078e1e8478e46afbcec442e4f4efde6fea81bb7))
* **ui:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([505229e](https://github.com/Msgaihede/mtg-grimoire/commit/505229eed412ffab5b914f22fed76d0b50afc834))
* **wishlist:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([aef14a4](https://github.com/Msgaihede/mtg-grimoire/commit/aef14a428afece2cc4d2dd3161fbc70c21d1bc72))
* **wishlist:** rewrite UI copy per the audit ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([549624b](https://github.com/Msgaihede/mtg-grimoire/commit/549624ba10284597ae3fdd4b7a1cf609d7f472a5))
* **wishlist:** say theory list, not plan, in managed-folder empty text ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([83b4cb1](https://github.com/Msgaihede/mtg-grimoire/commit/83b4cb1ba3a27b73081e0abfe0abdac977803dc9))
* **wishlist:** update App test to the new wishlist empty text ([#657](https://github.com/Msgaihede/mtg-grimoire/issues/657)) ([bd3e5ad](https://github.com/Msgaihede/mtg-grimoire/commit/bd3e5ade509d8008f327fa6cd9f1317b14d04c83))

## [0.33.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.32.1...v0.33.0) (2026-09-28)


### Features

* **decks:** add a card to the deck's other list from its menu ([6506c48](https://github.com/Msgaihede/mtg-grimoire/commit/6506c48db01c938459c595af3ab3731e5312d183))
* **decks:** add a card to the deck's other list, into that list's counterpart pile ([611d48d](https://github.com/Msgaihede/mtg-grimoire/commit/611d48d7d84992beeaf82ff7d3b6aa8713819291))
* **decks:** Add to actual / Add to theory on a deck card's right-click ([d448a49](https://github.com/Msgaihede/mtg-grimoire/commit/d448a491ab44d7b087803a721553932c3095f32c))
* **decks:** full-width token controls under the card, colour and stats below them ([584fe70](https://github.com/Msgaihede/mtg-grimoire/commit/584fe70f91bc302309ae1979f8c0f492b9b74eab))
* **decks:** full-width token controls under the card, colour and stats below them ([98b13a2](https://github.com/Msgaihede/mtg-grimoire/commit/98b13a2abd5eca6332fb21aeed699c80169da744)), closes [#615](https://github.com/Msgaihede/mtg-grimoire/issues/615)
* **decks:** make the managed wishlist's tokens a toggle of their own ([41a58c6](https://github.com/Msgaihede/mtg-grimoire/commit/41a58c60976af8ba74a3ea58e9d55137782e394d))
* **decks:** make the managed wishlist's tokens a toggle of their own ([a15f430](https://github.com/Msgaihede/mtg-grimoire/commit/a15f4304a2ded6dab40d8e6d6d35b9e5a42dcb75))
* **decks:** read search syntax in the deck editor's filter box ([34f9932](https://github.com/Msgaihede/mtg-grimoire/commit/34f993201bc77fc44e8aebf7790a8ceaa3584450))
* **decks:** read search syntax in the deck editor's filter box ([f222416](https://github.com/Msgaihede/mtg-grimoire/commit/f2224165b44af43dec9923de552c03901937c076))
* **decks:** three-column stats band, circled mana curves, creature split and type breakdown ([e95bd19](https://github.com/Msgaihede/mtg-grimoire/commit/e95bd1971ce3b29a1833de7bfbfd8a78b2597abb))
* **decks:** three-column stats band, circled mana curves, creature split and type breakdown ([6623a0a](https://github.com/Msgaihede/mtg-grimoire/commit/6623a0a9726321af47ca840aa0e8055941f2574a))
* **decks:** wire the other-list add through ipc, useDeck and the fake ([4c3f2ab](https://github.com/Msgaihede/mtg-grimoire/commit/4c3f2abc66f14f572cd012abd48cf32b81d7f24e))
* hide stacks in the Stacks view, and move the count pill beside the name ([cb40060](https://github.com/Msgaihede/mtg-grimoire/commit/cb40060af57bb413108df7f6138655d46e5d6f83))
* hide stacks in the Stacks view, and move the count pill beside the name ([1395cb5](https://github.com/Msgaihede/mtg-grimoire/commit/1395cb51d955a037a5c743c686160a62187a7ab2))
* **home:** count deck-managed wishlists in the Wishlist savings widget ([518a5f4](https://github.com/Msgaihede/mtg-grimoire/commit/518a5f4a33d605c027685937f26a1c81f052b2f9))
* **home:** count deck-managed wishlists in the Wishlist savings widget ([12aca95](https://github.com/Msgaihede/mtg-grimoire/commit/12aca959f67c4d723422176d5bd09626569f67a6))
* **home:** deck completion compares against the collection or the theory list ([2bfb0cb](https://github.com/Msgaihede/mtg-grimoire/commit/2bfb0cbdea848f241af134141b4bc38c49e22a19))
* **home:** deck completion compares against the collection or the theory list ([a7bc955](https://github.com/Msgaihede/mtg-grimoire/commit/a7bc9551803a5db042a96bcb4361f499eba2b171))
* **search:** move the colour Exact toggle beside the colour chips ([8e61457](https://github.com/Msgaihede/mtg-grimoire/commit/8e6145708a8b55679a1213d2c9c662b318fd8038))
* **search:** move the colour Exact toggle beside the colour chips ([9b326dc](https://github.com/Msgaihede/mtg-grimoire/commit/9b326dced18ab9aeb358babeb0700ccf9872d11f))
* **shelves:** fold a folder from its name, open it from a → button ([2362b2a](https://github.com/Msgaihede/mtg-grimoire/commit/2362b2a948632feed6c12720e631b7c55f85fb13))
* **shelves:** fold a folder from its name, open it from a → button ([fd617ff](https://github.com/Msgaihede/mtg-grimoire/commit/fd617ffdfba880bfbc381324cd6c57b7af8af364))


### Bug Fixes

* **a11y:** AZERTY view chords, aria-disabled typed submits, arrow-key radiogroups ([0725d2c](https://github.com/Msgaihede/mtg-grimoire/commit/0725d2c6166ffbab60ab4556782421437994f853))
* **a11y:** keyboard and accessibility gaps ([#558](https://github.com/Msgaihede/mtg-grimoire/issues/558)) ([3ecc3ed](https://github.com/Msgaihede/mtg-grimoire/commit/3ecc3ed0593a5e777967fe68407377714584bd68))
* **a11y:** roving tab stop for table rows and card walls ([6ab90ca](https://github.com/Msgaihede/mtg-grimoire/commit/6ab90caf691c517cd45116e71d9c8bc9942b6ed6))
* **card:** redesign the all-printings header as one centred toolbar ([#622](https://github.com/Msgaihede/mtg-grimoire/issues/622)) ([48b1fae](https://github.com/Msgaihede/mtg-grimoire/commit/48b1faef5f9cc27b0588660c211eb5563763d981))
* **cards:** a nonfoil copy never wears a foil sheen, on any wall ([f16816e](https://github.com/Msgaihede/mtg-grimoire/commit/f16816ef7e7060806c628654657d020e233d8e1b))
* **cards:** a nonfoil copy never wears a foil sheen, on any wall ([161e05e](https://github.com/Msgaihede/mtg-grimoire/commit/161e05ee3d9421805760b13d7434feda6aeabdcd)), closes [#616](https://github.com/Msgaihede/mtg-grimoire/issues/616)
* **collection:** close the import, export and bulk-write gaps ([#555](https://github.com/Msgaihede/mtg-grimoire/issues/555)) ([aa27e9b](https://github.com/Msgaihede/mtg-grimoire/commit/aa27e9b5e4fbc09de826ad2adc0cc46c3552427f))
* **collection:** close the import, export and bulk-write gaps ([#555](https://github.com/Msgaihede/mtg-grimoire/issues/555)) ([729d56a](https://github.com/Msgaihede/mtg-grimoire/commit/729d56a1a82687bd5a10037038289ea82d01d4a2))
* **decks:** open token card details from the deck editor's token pile ([d6bfb45](https://github.com/Msgaihede/mtg-grimoire/commit/d6bfb4556b35bf660d6e1d08146ac40510fca0d0))
* **decks:** open token card details from the deck editor's token pile ([f966208](https://github.com/Msgaihede/mtg-grimoire/commit/f96620881edf1349a4b00533fcf620941e02f98c)), closes [#619](https://github.com/Msgaihede/mtg-grimoire/issues/619)
* **decks:** wrap the land legend under the pie when the panel is narrow ([3f71bcd](https://github.com/Msgaihede/mtg-grimoire/commit/3f71bcd02ad1fe12dfee5e5a8e337531b03fdf57))
* **home:** the Folders widget treats managed folders like any other ([c64b78d](https://github.com/Msgaihede/mtg-grimoire/commit/c64b78d016585b4fec234eb9ab11aeb7ed2451c6))
* **home:** the Folders widget treats managed folders like any other ([631da67](https://github.com/Msgaihede/mtg-grimoire/commit/631da67c72ae039b2726d23e663fb511eb67e788)), closes [#601](https://github.com/Msgaihede/mtg-grimoire/issues/601)
* **import:** read an Archidekt pile heading ending in a parenthesis ([d98b76e](https://github.com/Msgaihede/mtg-grimoire/commit/d98b76e8d44a7b97be355d2acea54ea1312dbb7c))
* **import:** read an Archidekt pile heading ending in a parenthesis ([a521960](https://github.com/Msgaihede/mtg-grimoire/commit/a521960a5474b181553966a0dd3a210d386a3ab3))
* **shelves:** always draw Not sorted, empty included, as a drop target ([95895a3](https://github.com/Msgaihede/mtg-grimoire/commit/95895a3dd1797243d39c378316e8da174ecb9874))
* **shelves:** always draw Not sorted, empty included, as a drop target ([7d7e222](https://github.com/Msgaihede/mtg-grimoire/commit/7d7e2222c8961e937ec6346663da6ab27b25b947)), closes [#597](https://github.com/Msgaihede/mtg-grimoire/issues/597)
* **transfer:** name an import mode radio by its label alone ([829874b](https://github.com/Msgaihede/mtg-grimoire/commit/829874bd6db1a0e3a66931eaffb1f5df0bc61e80))
* **transfer:** name an import mode radio by its label alone ([5ad4482](https://github.com/Msgaihede/mtg-grimoire/commit/5ad4482955449fc9c9cab89644bdceae10b994a7))

## [0.32.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.32.0...v0.32.1) (2026-09-28)


### Bug Fixes

* **decks:** align TokenArtPicker empty text with test expectations ([66ee750](https://github.com/Msgaihede/mtg-grimoire/commit/66ee750877001fd666207fa09207f8cbeaf9adc6))

## [0.32.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.31.0...v0.32.0) (2026-09-28)


### Features

* **card:** sort all printings by release date by default ([761ea78](https://github.com/Msgaihede/mtg-grimoire/commit/761ea78b09c3b4b80f92339acaef659e825c53d2))
* **card:** sort all printings by release date by default ([8d7e792](https://github.com/Msgaihede/mtg-grimoire/commit/8d7e792c538c04ab4783e554314a740e9ac686d2)), closes [#568](https://github.com/Msgaihede/mtg-grimoire/issues/568)
* **collection:** edit a copy's printing and finish from the card modal ([c9ff6c3](https://github.com/Msgaihede/mtg-grimoire/commit/c9ff6c3231ccea7b105774e3b0bcf2ba8ca7bfde))
* **collection:** edit a copy's printing and finish from the card modal ([0301e64](https://github.com/Msgaihede/mtg-grimoire/commit/0301e644fab308290cb1443c44143234039931d9)), closes [#564](https://github.com/Msgaihede/mtg-grimoire/issues/564)
* compact the collection and wishlist headers ([21cfff7](https://github.com/Msgaihede/mtg-grimoire/commit/21cfff7e6e843d5258cb0a6bb326a4996cf8914c))
* compact the collection and wishlist headers (design A) ([ab38fdf](https://github.com/Msgaihede/mtg-grimoire/commit/ab38fdf6518d60ee08b95d4b29d6d980d1fa5b22))
* **decks:** managed tokens start at 0, All tokens, hand-added marks, Tokens in Compare and the managed wishlist ([459f982](https://github.com/Msgaihede/mtg-grimoire/commit/459f982cc2c6a102d5ba90cf0919b45d6b126038))
* **search:** a leading - on plain words excludes a card by name ([cd54f1a](https://github.com/Msgaihede/mtg-grimoire/commit/cd54f1a6ea5409a9f286e0782e2a6916934484b0))
* **search:** a leading - on plain words excludes a card by name ([0185ac2](https://github.com/Msgaihede/mtg-grimoire/commit/0185ac2306811e0679001c9e7f8a7b8e5a86c10b)), closes [#571](https://github.com/Msgaihede/mtg-grimoire/issues/571)
* **search:** border and finish filters in the filter tray ([3ac1953](https://github.com/Msgaihede/mtg-grimoire/commit/3ac1953c994e5c768dd4ae884b18dd70084eab9b))
* **search:** border and finish filters in the filter tray ([2ad67fd](https://github.com/Msgaihede/mtg-grimoire/commit/2ad67fd18fb7cc143e456294cccdaa5e5994c2e0)), closes [#573](https://github.com/Msgaihede/mtg-grimoire/issues/573)
* **search:** find cards by the names their printings were printed under ([b5eb2d2](https://github.com/Msgaihede/mtg-grimoire/commit/b5eb2d20b2a5987bf6e6c9aebe66399298d1974d))
* **search:** find cards by the names their printings were printed under ([1a3c0a1](https://github.com/Msgaihede/mtg-grimoire/commit/1a3c0a155f9e1787c80514da90d0d0ded3dbcbaf)), closes [#580](https://github.com/Msgaihede/mtg-grimoire/issues/580)
* state collection and wishlist filters in the path row ([a8be822](https://github.com/Msgaihede/mtg-grimoire/commit/a8be822544786bfa0749c33dd0df559e6bdf3d28))
* **sync:** tombstones - every delete of a parent row is remembered in sync_gone (user schema v53) ([346727d](https://github.com/Msgaihede/mtg-grimoire/commit/346727d0412ef66c48503a912a34d798d6e0d9bc))
* **tokens:** Compare counts tokens, and the managed wishlist files them in a Tokens subfolder ([ba2a197](https://github.com/Msgaihede/mtg-grimoire/commit/ba2a197295cce9154aab3cfd6342285b6052c92e))
* **tokens:** Compare's Tokens view, the managed wishlist's Tokens mode, Any printing, and Match ([024a07d](https://github.com/Msgaihede/mtg-grimoire/commit/024a07d97eba31af4e0d359305a2db1e1eb0ceca))
* **tokens:** counted tokens only in the stacks, no dismiss or reset, Remove printing, the hand-added mark, and every token in Add printing ([64ea923](https://github.com/Msgaihede/mtg-grimoire/commit/64ea923881e5ec954d8b7d3ec2c0c9b9c759ed53))
* **tokens:** quantity 0 by default, Remove printing, every token for the picker, and the Tokens subfolder's column (user schema v54) ([b3a1161](https://github.com/Msgaihede/mtg-grimoire/commit/b3a1161383e05fd900ec28b1c3c383f95f6c7331))
* undocked deck bar that follows the page once the header scrolls away ([#577](https://github.com/Msgaihede/mtg-grimoire/issues/577)) ([8e163c4](https://github.com/Msgaihede/mtg-grimoire/commit/8e163c4c63ac2e6f19cfb171f1ace81a0619a5ab))
* undocked deck bar that follows the page once the header scrolls away ([#577](https://github.com/Msgaihede/mtg-grimoire/issues/577)) ([586f020](https://github.com/Msgaihede/mtg-grimoire/commit/586f02043cc34ac441932cc3c64ba988bb986caf))


### Bug Fixes

* a refused owned-facet amendment re-reads over the live index ([dd07435](https://github.com/Msgaihede/mtg-grimoire/commit/dd07435d5a84a29c807f28555ac283cd764b34bd))
* **activity:** a write and its activity row commit together ([968643d](https://github.com/Msgaihede/mtg-grimoire/commit/968643d13235b492dbfff93b6dadc390e962afea)), closes [#550](https://github.com/Msgaihede/mtg-grimoire/issues/550)
* an apostrophe inside a word no longer opens a quote in the search box ([0dd46cd](https://github.com/Msgaihede/mtg-grimoire/commit/0dd46cd63f58fb5bb09063bc048c21c4ce4311e2))
* an owned write patches search badges instead of refetching every page ([8246391](https://github.com/Msgaihede/mtg-grimoire/commit/8246391ec9fc1f1cd5ad77f7052f325dc4a3fedc))
* cap each deck's undo journal at its newest 200 steps ([#553](https://github.com/Msgaihede/mtg-grimoire/issues/553)) ([159ad4e](https://github.com/Msgaihede/mtg-grimoire/commit/159ad4e12f59ac297b3efb2cfe54e442bcee4507))
* carry finish when deleting a category moves its cards ([a377047](https://github.com/Msgaihede/mtg-grimoire/commit/a377047f9dc3ddd45e65b2989218a5cdbc4e1036))
* carry finish when deleting a category moves its cards ([4856023](https://github.com/Msgaihede/mtg-grimoire/commit/48560231aedb016ac97a987b075b48ead9f68f95))
* deck editor batch writes, Delete behind a modal, reorder undo, wishlist feedback ([#553](https://github.com/Msgaihede/mtg-grimoire/issues/553)) ([c704de3](https://github.com/Msgaihede/mtg-grimoire/commit/c704de34c9b6cb142189eb5fb7e8db5c60aa732a))
* deck editor write and undo edge cases ([#553](https://github.com/Msgaihede/mtg-grimoire/issues/553)) ([3ea72f8](https://github.com/Msgaihede/mtg-grimoire/commit/3ea72f8837109e2e8609301f8cddbbaddcf1019e))
* **decks:** count a foil-only printing's foil copies against a row that named no finish ([5790ef0](https://github.com/Msgaihede/mtg-grimoire/commit/5790ef04fb2406740a910438ac3f1b9dcaa27e80))
* **decks:** count a foil-only printing's foil copies against a row that named no finish ([902e0d2](https://github.com/Msgaihede/mtg-grimoire/commit/902e0d2e32f7424c3fc41dbde07a7a63ab1f54df))
* **decks:** give Theory and Actual their own categories ([091250b](https://github.com/Msgaihede/mtg-grimoire/commit/091250be082f7cb6bffbd6e4a1432b28064af3dd))
* **decks:** give Theory and Actual their own categories ([21d2794](https://github.com/Msgaihede/mtg-grimoire/commit/21d27944987f54c187448fc77ec0120e937e659b)), closes [#561](https://github.com/Msgaihede/mtg-grimoire/issues/561)
* **decks:** grid cards scale like stacked cards, and the two views zoom and scroll apart ([0c39bec](https://github.com/Msgaihede/mtg-grimoire/commit/0c39becaf452dfd9f6b0e81286fe692172df8426))
* **decks:** grid cards scale like stacked cards, and the two views zoom and scroll apart ([13b4e99](https://github.com/Msgaihede/mtg-grimoire/commit/13b4e99b3ba7df41e8c623535cf368ab5b475cbf)), closes [#567](https://github.com/Msgaihede/mtg-grimoire/issues/567)
* **decks:** keep a stack's card open while its context menu is open ([9a854c2](https://github.com/Msgaihede/mtg-grimoire/commit/9a854c2d79e9236d5e7fd243659e4fbd466ecc45))
* **decks:** keep a stack's card open while its context menu is open ([44c7a17](https://github.com/Msgaihede/mtg-grimoire/commit/44c7a1714cf5b6cc7683dad96cfea85ee411a186)), closes [#569](https://github.com/Msgaihede/mtg-grimoire/issues/569)
* **decks:** match a deck card to the pull and missing plans on its played finish ([a75f9f0](https://github.com/Msgaihede/mtg-grimoire/commit/a75f9f083b26e8e723242bc6db60c16c2ef3608b))
* **decks:** three validation edge cases ([0d7c107](https://github.com/Msgaihede/mtg-grimoire/commit/0d7c1073499f5e44e0570d3788b051898efb5e49))
* **decks:** three validation edge cases ([#554](https://github.com/Msgaihede/mtg-grimoire/issues/554)) ([75c8a8e](https://github.com/Msgaihede/mtg-grimoire/commit/75c8a8e2475fc83d6150658e6fd44e40548ed259))
* facet counts subtract negated text terms ([aaf7d58](https://github.com/Msgaihede/mtg-grimoire/commit/aaf7d588ade370c90121f9928a75743bdf9c8941))
* **images:** arm the stall watchdog only while the frame is on screen ([b43239a](https://github.com/Msgaihede/mtg-grimoire/commit/b43239a1d159b9162313d82d160a10196ae5b041))
* match a foil-only printing across theory and actual lists ([9158a92](https://github.com/Msgaihede/mtg-grimoire/commit/9158a928648939ee45474bebdfc000fd70215b70)), closes [#563](https://github.com/Msgaihede/mtg-grimoire/issues/563)
* match a foil-only printing across theory and actual lists ([#563](https://github.com/Msgaihede/mtg-grimoire/issues/563)) ([fdd70b7](https://github.com/Msgaihede/mtg-grimoire/commit/fdd70b70ef874435a663e28a03024da9482b09c3))
* one Escape in Quick add closes the list and keeps the text ([771caa0](https://github.com/Msgaihede/mtg-grimoire/commit/771caa0b9cb0ebb447fede93cb941692f613d401))
* one Escape in Quick add closes the list and keeps the text ([00fe08e](https://github.com/Msgaihede/mtg-grimoire/commit/00fe08e61710116aee6214d45d36a4b00de896ac))
* **price-history:** a snapshot that changes nothing writes nothing ([495da58](https://github.com/Msgaihede/mtg-grimoire/commit/495da5835a7a64455a10f692786b4edd9fb10b2d)), closes [#550](https://github.com/Msgaihede/mtg-grimoire/issues/550)
* QuickAdd adds a typed name once and keeps text typed during the lookup ([#553](https://github.com/Msgaihede/mtg-grimoire/issues/553)) ([192c273](https://github.com/Msgaihede/mtg-grimoire/commit/192c273fa8ad2cd524673cbaa7f41f6b73313236))
* **reset:** the cache clear holds the write lock only for its DELETE, and waits out downloads ([9c19780](https://github.com/Msgaihede/mtg-grimoire/commit/9c197801e653029c4fdfa85413ae0ed7ab4da06f)), closes [#550](https://github.com/Msgaihede/mtg-grimoire/issues/550)
* **schema:** keep the web target compiling — prepare_data_dir's delete helper is not desktop-only ([94fe21a](https://github.com/Msgaihede/mtg-grimoire/commit/94fe21a00e7adce8ecdbbe6a2df82f895e0e4c2b)), closes [#550](https://github.com/Msgaihede/mtg-grimoire/issues/550)
* search parsing and facet edge cases ([#552](https://github.com/Msgaihede/mtg-grimoire/issues/552)) ([2d6da6d](https://github.com/Msgaihede/mtg-grimoire/commit/2d6da6db66a53fc1dd841b0ea7432231eb83d1ff))
* **storage:** make migrations and writes crash-safe ([0ebd1e9](https://github.com/Msgaihede/mtg-grimoire/commit/0ebd1e96625310427abd9aaf141a4bb56492f02b))
* **storage:** make the corpus ladder transactional and a failed corpus migration a rebuild ([cc6bd1e](https://github.com/Msgaihede/mtg-grimoire/commit/cc6bd1e0eca4a4d5253a9a5d3552af5a15be7a42)), closes [#550](https://github.com/Msgaihede/mtg-grimoire/issues/550)
* **storybook:** the fake's Compare token rows pay nothing out of an orphaned entry ([4fd13d6](https://github.com/Msgaihede/mtg-grimoire/commit/4fd13d6061d58352d74f26bfecd591c82cb6ee66))
* **sync:** a clearing delete waits on every pass but the decide pass ([06b7aa7](https://github.com/Msgaihede/mtg-grimoire/commit/06b7aa7013f713dba9653450299ce70b721a80a6))
* **sync:** a decision on a gone parent waits for a pass on which nothing else landed ([fc4bccd](https://github.com/Msgaihede/mtg-grimoire/commit/fc4bccd406da1210e4a6be3502cddbf350cbcd0c))
* **sync:** a folder or deck delete that would drop two copies onto one grain waits for the retry, then merges ([d7a1b57](https://github.com/Msgaihede/mtg-grimoire/commit/d7a1b579e4e1d1d0e5d204d526b175ad7f57ec5c))
* **sync:** a grain match onto a row the page deletes keeps the incoming uid, and every clearing delete waits for the retry ([fa5e051](https://github.com/Msgaihede/mtg-grimoire/commit/fa5e051c57aa078e807be803ac0abb7bab4cfc37))
* **sync:** a group whose own ops end in a delete finds its row by uid alone ([effa126](https://github.com/Msgaihede/mtg-grimoire/commit/effa12602a7831873b2ff22dfc8f666a2bb72e2d))
* **sync:** a moot delete leaves parent rows alone, so a moved folder's children survive ([5c40d92](https://github.com/Msgaihede/mtg-grimoire/commit/5c40d9224fc653dad65848a5c8b8073ad991bf40))
* **sync:** clear a folder's rows only on a pass where nothing else landed ([e20ec13](https://github.com/Msgaihede/mtg-grimoire/commit/e20ec13755385c81d7e4be9373e1a020a7a9af5e))
* **sync:** every decision resting on a gone parent is made on the retry, and the moot tombstone for an unheld row waits for it too ([e4b11cc](https://github.com/Msgaihede/mtg-grimoire/commit/e4b11cceae00abba27d0aeacea55607a0630d3df))
* **sync:** folder deletes across devices - local tombstones, then retry and merge ([826ed4c](https://github.com/Msgaihede/mtg-grimoire/commit/826ed4c393a550b318d39ea1548013de89616fb0))
* **sync:** gone reads the tombstones, and a moot delete reaches folders again ([8775988](https://github.com/Msgaihede/mtg-grimoire/commit/8775988cecbc9e3c0b4b804f56f0d6ee6f8de6e5))
* **sync:** per-block waiting bound, and the holds review's fixes ([d17b5ba](https://github.com/Msgaihede/mtg-grimoire/commit/d17b5ba9034d34ebd0ed6d03f45c1db7484c0578))
* **sync:** refile a v52 peer's theory cards into the plan's own piles ([156fd66](https://github.com/Msgaihede/mtg-grimoire/commit/156fd66ffcabd148cc1e97f6371e942d38439100)), closes [#561](https://github.com/Msgaihede/mtg-grimoire/issues/561)
* **sync:** the retry repeats while it makes progress, so a child met before its parent's decision is decided too ([f0154a4](https://github.com/Msgaihede/mtg-grimoire/commit/f0154a4202bbb32f44d8730ffcaba6b12832ed0d))
* **sync:** the waiting bound counts per held block, and the review's fixes ([345ba9f](https://github.com/Msgaihede/mtg-grimoire/commit/345ba9f121230df6004a76e10125abf905260cbd))
* **tokens:** a refused first Add printing on a deck that makes nothing is said ([7c3fb2b](https://github.com/Msgaihede/mtg-grimoire/commit/7c3fb2b7146e505552ee014c9850ae1f7516f254))
* **tokens:** a retired dismissal comes back at zero, legacy count and pending pick included; stale hidden settles on every write ([616a036](https://github.com/Msgaihede/mtg-grimoire/commit/616a03656b4baf1d3e0a24660811dee0ee1da368))
* **tokens:** Add printing on a deck that makes nothing opens on every token, the fake's hidden tail and settle, a gone printing's Compare row, and the scale story left to the browser ([65086d6](https://github.com/Msgaihede/mtg-grimoire/commit/65086d6623f36b910d2ee414f42a687c112294b1))
* **tokens:** ask each helper's own set with NOT EXISTS, not NOT IN ([1b6d093](https://github.com/Msgaihede/mtg-grimoire/commit/1b6d093824d19aa65e37deed73ee754af6487398))
* **tokens:** card-scoped empty sentences, token rows named by printing, tokens counted as tokens, one word-mark recipe, and the whole mark at every view ([fd48db6](https://github.com/Msgaihede/mtg-grimoire/commit/fd48db62d88f41928d6be9529c2974402fca42be))
* **tokens:** hand the caret on after Remove printing and a printing pick ([433b14a](https://github.com/Msgaihede/mtg-grimoire/commit/433b14a434f2d35878c6b25c0067a6654f0a6c8b))
* **tokens:** keep the All tokens search box answering while the wall catches up ([dbddaa9](https://github.com/Msgaihede/mtg-grimoire/commit/dbddaa97c4e4dc3ca9edea86bcc2ebd1027bec84))
* **tokens:** keep the game helpers on All tokens, leave out other games' cards ([f82ec04](https://github.com/Msgaihede/mtg-grimoire/commit/f82ec04abbd247046b3f792f78b3a3128b02d3cf))
* **tokens:** list real tokens and emblems on All tokens, not the helper cards ([8d92fc4](https://github.com/Msgaihede/mtg-grimoire/commit/8d92fc47fea882325cce2ecc3b119b9ca5124b59))
* **tokens:** Remove printing on the Table and Text piles too ([b8dad75](https://github.com/Msgaihede/mtg-grimoire/commit/b8dad753c0f3ff5f31e97a9d0d51b18c104b15e4))
* **tokens:** the reconcile spares a dismissal, a settled dismissal comes back at zero, and the launch settles after the retire pass ([461bb02](https://github.com/Msgaihede/mtg-grimoire/commit/461bb02f7219f69cd836c0f5f4824fc730fe2738))
* **tokens:** token marks settle the managed wishlist without running the reconcile, and a folder says it is a Tokens subfolder ([0be75ad](https://github.com/Msgaihede/mtg-grimoire/commit/0be75adb07fc54b177d56d869420755631619a5f))
* **wishlist:** inside a deck's Tokens subfolder the managed note names the deck, not "Tokens" ([7867e25](https://github.com/Msgaihede/mtg-grimoire/commit/7867e251b9233a027a71318e9a971f152b28cbbb))

## [0.31.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.30.1...v0.31.0) (2026-09-27)


### Features

* answer every deck's completion the way its editor counts it ([1af657e](https://github.com/Msgaihede/mtg-grimoire/commit/1af657e7b627728d22a85985236c37c8b4b415de))
* CardGrid sections — heading rows, per-shelf tiles, rails, sticky bar, shelf arrow keys ([62d22fa](https://github.com/Msgaihede/mtg-grimoire/commit/62d22fabc6f5a3c8ecbacfa2a56955990fa73a4f))
* collection value graph widget ([9f82c0d](https://github.com/Msgaihede/mtg-grimoire/commit/9f82c0dcb8c68d99b21a45a1a778b9f4f03f67e9))
* Coming soon widget — the sets not out yet, soonest first ([64e5d53](https://github.com/Msgaihede/mtg-grimoire/commit/64e5d53e1a1220ec23236bb58d528019ac80fb78))
* count the deck rows a card-data update flagged for review ([6ed6665](https://github.com/Msgaihede/mtg-grimoire/commit/6ed66651630f7df783a59d17256c121692744628))
* Deck completion widget — each deck's owned against wanted, and what the rest costs ([b4d9743](https://github.com/Msgaihede/mtg-grimoire/commit/b4d9743fbf825e5fbae1c3be847bed1a0cf4364a))
* draw the four new widgets on the home page, and refresh the tray count across windows ([c3c683c](https://github.com/Msgaihede/mtg-grimoire/commit/c3c683c06e7f7b9ba15ae254d53898a5642574fd))
* four new home widgets — deck completion, to review, wishlist savings, coming soon ([0289851](https://github.com/Msgaihede/mtg-grimoire/commit/028985147d362c1651336c8df9ba5ee6929e432c))
* hand a press from home into a filtered binder, a Settings group or the whole-list price sweep ([6e9cfd0](https://github.com/Msgaihede/mtg-grimoire/commit/6e9cfd0692ea4a9c95981cfba87371cf114687ce))
* list the sets nobody can buy yet, and how much of each is previewed ([cf4ea95](https://github.com/Msgaihede/mtg-grimoire/commit/cf4ea953ad46124d3f34b2fcc197c542fe253b01))
* mirror collection_value_history and fake it in Storybook ([9e6cfed](https://github.com/Msgaihede/mtg-grimoire/commit/9e6cfed5fac756cb5c7f17bc3050275c975e8431))
* mirror the three new reads, key them under their roots, and answer them in the workbench's fake ([93b8f05](https://github.com/Msgaihede/mtg-grimoire/commit/93b8f057264e8795af576f9d8e0cabb6b76abeac))
* mirror the token chin facts, price and rail index in TypeScript ([586d981](https://github.com/Msgaihede/mtg-grimoire/commit/586d981bb1753d8582eb76b2fb992cae6b08f818))
* mirror token entries, modes and history in TypeScript and the fake ([969b3e9](https://github.com/Msgaihede/mtg-grimoire/commit/969b3e90ccbaa9bf1e9824aea9b6b3e2aa6c1785))
* one-row pile headings with a count pill, and icon markers ([6e93795](https://github.com/Msgaihede/mtg-grimoire/commit/6e93795581efb81ef948134f57482e6b724eb1c8))
* pure shelf logic — shelf list, layout rows, shelf arrow walk, folder-aware tile key ([a180e61](https://github.com/Msgaihede/mtg-grimoire/commit/a180e61b6bf07624cde1ddf8fc779bfd1a841b87))
* record copies beside each daily price (user schema v50) and read the collection's value history ([bc8bd97](https://github.com/Msgaihede/mtg-grimoire/commit/bc8bd978fe84dc4f6a0c6ed8b23b047933e69244))
* register the four new home widget kinds and refresh the lists Needs review clears ([79e6763](https://github.com/Msgaihede/mtg-grimoire/commit/79e6763811bd382490c7acd54a4ab7f5d385cb9a))
* register the valueHistory widget kind and its query key ([2ccccb5](https://github.com/Msgaihede/mtg-grimoire/commit/2ccccb5e158b3069b9e87db545b978fde1478dcd))
* shelf components — heading, sticky bar, empty shelf, label, toolbar, fold memory and drag hooks ([b752c65](https://github.com/Msgaihede/mtg-grimoire/commit/b752c657e37796bf33209e424d5b4888242073ed))
* shelves — every card in one wall, grouped under nested folder headings, on the collection and the wishlist ([ba2acab](https://github.com/Msgaihede/mtg-grimoire/commit/ba2acabba73ead388435c81affbe0fb6958ad201))
* shelves list field, per-shelf counts and shelf fold memory ([4872ae5](https://github.com/Msgaihede/mtg-grimoire/commit/4872ae5e1f210031854d58c9a6a81c55c35059fe))
* **sync:** apply says why it deferred, and only what can still apply blocks ([d8fde42](https://github.com/Msgaihede/mtg-grimoire/commit/d8fde4234837f8be293519d176fbe446959ee52c))
* **sync:** the client holds its pull cursor for a reason, and for no longer ([36cfe09](https://github.com/Msgaihede/mtg-grimoire/commit/36cfe09597d2ed8115ceafdfd273d9dfe45c8b11))
* **sync:** the Sync panel says when a newer device's changes wait for an update ([231744f](https://github.com/Msgaihede/mtg-grimoire/commit/231744fb50d6803b9d389228a0b2e87c3248c622))
* the Collection as shelves, and Flatten deleted ([6fb98da](https://github.com/Msgaihede/mtg-grimoire/commit/6fb98daa3fd106bda7926f7c367f89bdc3b508e5))
* the collection value graph widget, its chart and its readout ([bd8cb1e](https://github.com/Msgaihede/mtg-grimoire/commit/bd8cb1e292dd701a210afbadf1f6e71b04148f88))
* the editor and token pile work per entry, with real finishes in theory marks ([55d09b7](https://github.com/Msgaihede/mtg-grimoire/commit/55d09b7c4bbffb6ca84fb40b82dd9728a170221b))
* the token band per printing, the printing x finish picker, the mode control ([803d47a](https://github.com/Msgaihede/mtg-grimoire/commit/803d47adf8c96113ea0559506c1a70b6afa426d9))
* the token stack looks and moves like the deck's own piles ([43f7746](https://github.com/Msgaihede/mtg-grimoire/commit/43f77465076f1fd58daec0c45e545a4847586c9c))
* the value graph's model — fold, range, measure, scale, readout, layout ([07021d6](https://github.com/Msgaihede/mtg-grimoire/commit/07021d699015178ad58762c255011b6fb6e2c062))
* the Wishlist as shelves — every wish below the level, grouped under a heading per folder ([5dad8d5](https://github.com/Msgaihede/mtg-grimoire/commit/5dad8d51f060b9a722bfab49a2c3d83279ba592f))
* To review widget — what is waiting, each row opening the list it counts ([b5749cb](https://github.com/Msgaihede/mtg-grimoire/commit/b5749cb6895479bfeef9175638a25c9a4ef73f07))
* token entries - per-printing rows, five journalled commands, the reconcile ([bd5bd44](https://github.com/Msgaihede/mtg-grimoire/commit/bd5bd44575b6e4bb2f5f92434776a5140fa330cd))
* token rows carry chin facts and a price; decks.token_rail_index (v50) ([a985620](https://github.com/Msgaihede/mtg-grimoire/commit/a985620e9b73a3d00e4b456b4cab61e1c2f82097))
* token stacks look and move like the deck's own piles ([390b0c5](https://github.com/Msgaihede/mtg-grimoire/commit/390b0c5e93a424968819bae2b1b134080bc02b4d))
* token stacks PR 2 - several printings of one token, per list, and a mode control ([cbfd3a6](https://github.com/Msgaihede/mtg-grimoire/commit/cbfd3a6b2b0efc9fcb1df10d6cdabef088c71554))
* user schema v52 - deck_token_printings, decks.token_mode, the add_card reroute ([2b138c1](https://github.com/Msgaihede/mtg-grimoire/commit/2b138c12616f24b59cf7536bc5a58b5658b15077))
* VirtualTable heading bands and sticky band ([f50a19e](https://github.com/Msgaihede/mtg-grimoire/commit/f50a19ec023d81461bbbc8d99d717cd22f08d937))
* Wishlist savings widget — pinned wishes with a cheaper printing, biggest saving first ([9cd8e8b](https://github.com/Msgaihede/mtg-grimoire/commit/9cd8e8bd0074fe9d7f1b826f167f2d74f422932b))


### Bug Fixes

* a converted token pick files its printing's own finish ([8479624](https://github.com/Msgaihede/mtg-grimoire/commit/84796245ed8ca02e3db7230d3df9302f9291dd00))
* a paired device converts its v51 token picks only behind a pull ([5fb6214](https://github.com/Msgaihede/mtg-grimoire/commit/5fb6214cc882b0d0da29f9efc15d93eaf0781d10))
* a refused pile token write reaches the banner while the band is shut ([a2aa0ae](https://github.com/Msgaihede/mtg-grimoire/commit/a2aa0aea56404db7913c007a3476e2944a26f543))
* a shelf takes a drop only while the pointer is inside it, and the name field fits its heading ([30e1d17](https://github.com/Msgaihede/mtg-grimoire/commit/30e1d1709a154a33cc608f2b321621fefd623181))
* a token's zero entry goes when a printing is added, and sync docs tell the truth ([c6da63b](https://github.com/Msgaihede/mtg-grimoire/commit/c6da63b39ed8961f83d18c9728cda48ba4ffcec1))
* check a deck undo or redo against the deck before writing ([c5e6f0b](https://github.com/Msgaihede/mtg-grimoire/commit/c5e6f0b89bcdb93eac47238fb5b1665dd56bcfa4))
* check a deck undo or redo against the deck before writing ([e4da2a5](https://github.com/Msgaihede/mtg-grimoire/commit/e4da2a57aa80bd27e137dbb0976679d5a15e9b24))
* **ci:** route cross-boundary test inputs to both frontend and rust ([036b81f](https://github.com/Msgaihede/mtg-grimoire/commit/036b81fe6302f0532bd7802924864ec0207679c9))
* **ci:** route cross-boundary test inputs to both frontend and rust ([8667620](https://github.com/Msgaihede/mtg-grimoire/commit/866762055278f514e2904fd55cda1961987b7ed3))
* Coming soon reserves the second figure line a two-cell tile wraps to ([83c7443](https://github.com/Msgaihede/mtg-grimoire/commit/83c744325c96934c6f030bb914c707d2a3b2a761))
* Deck completion says Plan at every density, coalesces a burst of binder writes, and names unmeasurable pins ([d054f57](https://github.com/Msgaihede/mtg-grimoire/commit/d054f57ee9e4240d6363875697b154858f32f43c))
* **decks:** a plain copy on the Collection tab no longer wears a foil sheen ([f0e0c92](https://github.com/Msgaihede/mtg-grimoire/commit/f0e0c9263bfad3aef55206646a5fc96a16d36b20))
* **decks:** a token's Add button names Tokens & Emblems, where it lands ([f9db435](https://github.com/Msgaihede/mtg-grimoire/commit/f9db4357c3cd567ea06cf64e97277dbc2b3218dd))
* **decks:** make the Collection tab's tiles draggable into the deck ([7f777b8](https://github.com/Msgaihede/mtg-grimoire/commit/7f777b8f5213de91d6281ce3fe3fd086dd01bfc3))
* **decks:** make the Collection tab's tiles draggable into the deck ([992606e](https://github.com/Msgaihede/mtg-grimoire/commit/992606e022da71cfd28d345b6076dd864095bb4a))
* final-review fixes for token stacks PR 1 ([2ebaf0c](https://github.com/Msgaihede/mtg-grimoire/commit/2ebaf0cb21f483078bec12a140897d96224a4ee6))
* give the Deck completion test's deck row the tokenRailIndex main added ([fbbba7c](https://github.com/Msgaihede/mtg-grimoire/commit/fbbba7cecfb303e3ebb3fef12b2f9afe43787a23))
* grow the deck cover art grid to the height of the settings beside it ([ac5fb34](https://github.com/Msgaihede/mtg-grimoire/commit/ac5fb341230d4392ed03b9bae81faf9569a94f34))
* grow the deck cover art grid to the height of the settings beside it ([15a771e](https://github.com/Msgaihede/mtg-grimoire/commit/15a771ea3fa0712845d5d94c73921d41422ac24a))
* hold the dragged heading under the pointer on a short folded wall ([2ece040](https://github.com/Msgaihede/mtg-grimoire/commit/2ece040d78877e7151886a694a93a1bc3cca777f))
* hold the dragged heading under the pointer through the fold, and keep the caret across a zoom ([94f9d4e](https://github.com/Msgaihede/mtg-grimoire/commit/94f9d4e45425410d4cb89c1ed7297b69268dd2a5))
* hold the wishlist wall still across renders and restore the breadcrumb's tests ([8b1fbd8](https://github.com/Msgaihede/mtg-grimoire/commit/8b1fbd824443badb6c79c882643c39c000681cf1))
* keep a dragged heading's row drawn in the table, and the caret after Top ([efe7203](https://github.com/Msgaihede/mtg-grimoire/commit/efe72031bd405528a6569c8a2b3b22eb4bd3c51a))
* keep mirror files through a case-only rename, guard locked subfolders, read prices with one parser ([486a5bd](https://github.com/Msgaihede/mtg-grimoire/commit/486a5bda04fd14f5db1f11044d47d9ac84c764f4))
* keep mirror files through a case-only rename, guard locked subfolders, read prices with one parser ([705b54f](https://github.com/Msgaihede/mtg-grimoire/commit/705b54fe05c183cf8cd5b765d7231f72fbb6d17a))
* keep Needs review in view while Settings loads above it, and never draw a wish row a small card cannot hold ([4623f75](https://github.com/Msgaihede/mtg-grimoire/commit/4623f75c8d101769ef2ee41220ba65cd9522a206))
* keep the caret on a deep tile through a zoom, and on the wall after Top ([27b7cda](https://github.com/Msgaihede/mtg-grimoire/commit/27b7cda489d592635cbc2421127775a5f334f8eb))
* keep the sticky band's controls out of the table and pad the scroll under it ([61cf90e](https://github.com/Msgaihede/mtg-grimoire/commit/61cf90eebcac5906cf28d80b1c487c8a38eb00e2))
* keep the value graph's readout on a press, PageUp raises, reset hover on a settings change, and fake unpriced holdings ([ced4077](https://github.com/Msgaihede/mtg-grimoire/commit/ced4077b11fcd02a5a31feb5a0cbfe1be421e7dd))
* legacy token picks convert in a captured launch pass, not in the rung ([8a1d0e4](https://github.com/Msgaihede/mtg-grimoire/commit/8a1d0e4efe963c544e188a0e32343d9ff74fcd5d))
* let a peek inside a folder use the folder index, and stop the route census counting a comment ([2ca4038](https://github.com/Msgaihede/mtg-grimoire/commit/2ca4038dd11c86db4562a69250de6d7be808db41))
* no stray drop from the sidebar or after autoscroll, and fold controls that say why they pause ([077f171](https://github.com/Msgaihede/mtg-grimoire/commit/077f171a6fac91f7733d2bad770025279b7de180))
* offer Any card on the deck search's Collection tab ([9ba0c4b](https://github.com/Msgaihede/mtg-grimoire/commit/9ba0c4b29b555f7d44134325203d9dc802c95010))
* one empty state in both wishlist views, one frame per level walk, and the caret back to the heading ([7201901](https://github.com/Msgaihede/mtg-grimoire/commit/7201901ea8a90ce712ea1036f8f0909982df67ae))
* one-line footers sized from the real line, no row without room, names that match the tile, and counts that agree with the pages they open ([e2b1775](https://github.com/Msgaihede/mtg-grimoire/commit/e2b1775e8730241f3f897b7fc0e04cd21fda73f5))
* page the shelved collection table on its rows, not its headings ([c085a41](https://github.com/Msgaihede/mtg-grimoire/commit/c085a41a5e51f3a762804941b2bc2f7573d59d8c))
* price snapshots record every held printing, so a price appearing is a price move ([0277fa5](https://github.com/Msgaihede/mtg-grimoire/commit/0277fa55eac232a2dd36e79fd760b21def4f39c2))
* **relay:** retire refresh secrets with their device, close /rotate to them, pin /rotate and /claim to the group's epoch ([57a65ec](https://github.com/Msgaihede/mtg-grimoire/commit/57a65ec87f0106aa6b1431ba6f48273bf4a0a462))
* **relay:** retire refresh secrets with their device, close /rotate to them, pin /rotate and /claim to the group's epoch ([fe28417](https://github.com/Msgaihede/mtg-grimoire/commit/fe28417acc24e3f025b80f2a87d696d1bf9f49df))
* show the shelved table's keyboard focus, keep Tab from scrolling it, and let it reveal a row ([b012116](https://github.com/Msgaihede/mtg-grimoire/commit/b012116c1d45316ae1e64ea418a15aecdc305acf))
* **sync:** hold what can still apply, skip what never will ([8eb71a8](https://github.com/Msgaihede/mtg-grimoire/commit/8eb71a8e74ee500aa1b31ff46b2adc2255d12b57))
* **sync:** open the backlog behind a join, adopt departures and lost self-rotations, clear a stale apply guard at launch ([bbfd37d](https://github.com/Msgaihede/mtg-grimoire/commit/bbfd37d00a35425f3e568f01f2155dc09fafc96c))
* **sync:** open the backlog behind a join, adopt departures and lost self-rotations, clear a stale apply guard at launch ([2c781e4](https://github.com/Msgaihede/mtg-grimoire/commit/2c781e4ca61fa0447bccd2c944d8ce28421d0074))
* the fake's theory switch keeps the reader's token printings, and one entry name ([8037be6](https://github.com/Msgaihede/mtg-grimoire/commit/8037be64514a33ae58e19bf1de24cee91b95d2f5))
* the pages page to a draft past the loaded edge, pause folding while filtering, and hold still ([acccf98](https://github.com/Msgaihede/mtg-grimoire/commit/acccf9868ea7352ca5286635b08fe9e548ed0b7f))
* the v52 rung is total, and the theory switch reconciles before its before-image ([472b756](https://github.com/Msgaihede/mtg-grimoire/commit/472b75657c38c18d3d13072486c978d6e7774e75))
* token entries keep their sync_uid through the finish repair and undo ([1c019fe](https://github.com/Msgaihede/mtg-grimoire/commit/1c019feb5906b533c26bd791b159da5d316d9f60))
* walk the collection between levels in one frame, and hand the caret back to the heading ([c590b53](https://github.com/Msgaihede/mtg-grimoire/commit/c590b53a405c63ae1558cbd172a33d2078c559cd))
* Wishlist savings never calls a wish cheapest when its marketplace cannot price it ([9ec78e7](https://github.com/Msgaihede/mtg-grimoire/commit/9ec78e702a453cd5d1ad8fa368a3e6af04b312f0))


### Performance Improvements

* let a shelves list use the folder index ([0604eff](https://github.com/Msgaihede/mtg-grimoire/commit/0604eff034c7e330f6d8acb8b312122921dad65b))

## [0.30.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.30.0...v0.30.1) (2026-09-24)


### Bug Fixes

* choose which Compare view a managed wishlist follows, off by default ([010aaf1](https://github.com/Msgaihede/mtg-grimoire/commit/010aaf124ccc7ac36d646842a12cd6990e2972da))
* choose which Compare view a managed wishlist follows, off by default ([f4e81f7](https://github.com/Msgaihede/mtg-grimoire/commit/f4e81f77c178589974953d1cb07e7b559fe26255)), closes [#512](https://github.com/Msgaihede/mtg-grimoire/issues/512)

## [0.30.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.29.0...v0.30.0) (2026-09-24)


### Features

* **card:** the set name in the card modal opens Search on that set ([a41b4c5](https://github.com/Msgaihede/mtg-grimoire/commit/a41b4c56086a3e9975a902b87ebc09699c76c1f4))
* **card:** the set name in the card modal opens Search on that set ([0d7c81f](https://github.com/Msgaihede/mtg-grimoire/commit/0d7c81f064e571fecfef27ac55915a61b9f43675)), closes [#503](https://github.com/Msgaihede/mtg-grimoire/issues/503)
* **collection:** manage Recently removed — steppers, Remove, Clear ([#506](https://github.com/Msgaihede/mtg-grimoire/issues/506)) ([9fdb0bb](https://github.com/Msgaihede/mtg-grimoire/commit/9fdb0bb5723f039c28b3c000c3847ea885721f70))
* **collection:** manage Recently removed — steppers, Remove, Clear ([#506](https://github.com/Msgaihede/mtg-grimoire/issues/506)) ([5b02dd3](https://github.com/Msgaihede/mtg-grimoire/commit/5b02dd3d218f582837d16f7ffb13b9bd6d49722c))
* **decks:** drag to reorder deck notes ([df285a1](https://github.com/Msgaihede/mtg-grimoire/commit/df285a1be65c51b1d4b111a29dcd32e196f48c22))
* **decks:** drag to reorder deck notes ([ea7622f](https://github.com/Msgaihede/mtg-grimoire/commit/ea7622f2c8c01d1f09ad65b3c68c8dca2672eae6)), closes [#509](https://github.com/Msgaihede/mtg-grimoire/issues/509)
* **decks:** group the Actual list by Matches theory ([812e197](https://github.com/Msgaihede/mtg-grimoire/commit/812e19791df3f143227c7a0249b3afa5925ac913))
* **decks:** group the Actual list by Matches theory ([be99635](https://github.com/Msgaihede/mtg-grimoire/commit/be9963550cd6f573e8656d872c0c6147dfb7a0f1)), closes [#502](https://github.com/Msgaihede/mtg-grimoire/issues/502)
* **decks:** regroup the deck card menu and rename two rows ([8743064](https://github.com/Msgaihede/mtg-grimoire/commit/874306436483c83eb7fc3678d6795243e0dfa00d))
* **decks:** regroup the deck card menu and rename two rows ([9d7d19a](https://github.com/Msgaihede/mtg-grimoire/commit/9d7d19aa9cf0a66283c771d96d247b5b2931265e)), closes [#505](https://github.com/Msgaihede/mtg-grimoire/issues/505)
* **decks:** reorder the piles in the right-hand rail ([2d4150c](https://github.com/Msgaihede/mtg-grimoire/commit/2d4150cc75d32319601cbe06a7cc519407fe99ba))
* **decks:** reorder the piles in the right-hand rail ([48466a6](https://github.com/Msgaihede/mtg-grimoire/commit/48466a6df7f3b6ac206207514579d06b7dcdd5b5)), closes [#508](https://github.com/Msgaihede/mtg-grimoire/issues/508)
* **decks:** show Tokens & Emblems as a pile in the deck views ([dd998ff](https://github.com/Msgaihede/mtg-grimoire/commit/dd998ff505be5c1a5f2e156c892050c49c07ec15))
* **decks:** show Tokens & Emblems as a pile in the deck views ([10febe3](https://github.com/Msgaihede/mtg-grimoire/commit/10febe3d693e5537614e3e82f9384a62f1961107))
* hide colorless from the mana pips bars ([#513](https://github.com/Msgaihede/mtg-grimoire/issues/513)) ([0288567](https://github.com/Msgaihede/mtg-grimoire/commit/0288567f7a23049bfcdc0f55a62f5eb966bed403))
* hide colorless from the mana pips bars ([#513](https://github.com/Msgaihede/mtg-grimoire/issues/513)) ([40c24a2](https://github.com/Msgaihede/mtg-grimoire/commit/40c24a21fa5391383d7639d71159b764db6a9f85))
* **home:** carry a new printing's picture URLs on the wire ([65e71bb](https://github.com/Msgaihede/mtg-grimoire/commit/65e71bb4f8b1f33c9d60ffbc6f66fa27261b67a9))
* **home:** give the new-printing dialog the card modal's footer and app scale ([f4ac41a](https://github.com/Msgaihede/mtg-grimoire/commit/f4ac41a654ba5a0c11cae749b927b27fbe3c6e9f))
* **home:** open a new printing as a card-modal preview beside its decks ([a3de4a0](https://github.com/Msgaihede/mtg-grimoire/commit/a3de4a0e2f49de858c4ed4b8897465a7c4406ed4))
* **home:** open a new printing as a card-modal preview beside its decks ([8490408](https://github.com/Msgaihede/mtg-grimoire/commit/849040816a94b2b4995fab3a9bced35e3bd20ff3)), closes [#514](https://github.com/Msgaihede/mtg-grimoire/issues/514)
* managed wishlists for Theory + Actual decks ([954b4af](https://github.com/Msgaihede/mtg-grimoire/commit/954b4af2b042c315dbb4e7d536377d3ea86564c0))
* managed wishlists for Theory + Actual decks ([a379aa4](https://github.com/Msgaihede/mtg-grimoire/commit/a379aa4bbbd1799d33c6976cc73ee7a90d318977)), closes [#512](https://github.com/Msgaihede/mtg-grimoire/issues/512)
* price history popup for the Price movers widget ([#515](https://github.com/Msgaihede/mtg-grimoire/issues/515)) ([30fb3d4](https://github.com/Msgaihede/mtg-grimoire/commit/30fb3d4c1b179abe70b1487394c2c12e13debebe))
* price history popup for the Price movers widget ([#515](https://github.com/Msgaihede/mtg-grimoire/issues/515)) ([f3d68ec](https://github.com/Msgaihede/mtg-grimoire/commit/f3d68ec1c976404f5a279cd634ff7dcb8f9804f5))
* **search:** move Exactly into the filter tray as a permanent Exact toggle ([df9359e](https://github.com/Msgaihede/mtg-grimoire/commit/df9359eb7e14b1bf8193d2ca6217d01ae929531b))
* **search:** move Exactly into the filter tray as a permanent Exact toggle ([7d337fc](https://github.com/Msgaihede/mtg-grimoire/commit/7d337fc3b0e4bdd79512e6b10c96b708650450cf))


### Bug Fixes

* collection link acts on the whole multi-selection ([0789adf](https://github.com/Msgaihede/mtg-grimoire/commit/0789adf23d0678f787c828d04aa0c821cf1edb79))
* collection link acts on the whole multi-selection ([02ca4f2](https://github.com/Msgaihede/mtg-grimoire/commit/02ca4f224a26e7e4767074198630ed52d2bd6b7d)), closes [#510](https://github.com/Msgaihede/mtg-grimoire/issues/510)
* **home:** every reprint of a card carries its decks; the dialog survives a refetch ([e45c10a](https://github.com/Msgaihede/mtg-grimoire/commit/e45c10aabccd8747ac154e8a2bb346fba28f0f1a))
* match the price popup's picture to the card modal's, chart above the fold ([ffa19a4](https://github.com/Msgaihede/mtg-grimoire/commit/ffa19a4b009ec2158fee181c13bccfc78c648657))
* **menu:** add the viewed finish from Add to → Collection without asking ([acfad5e](https://github.com/Msgaihede/mtg-grimoire/commit/acfad5ed9d60e07f449b3f9afbabc3e48c936602))
* **menu:** add the viewed finish from Add to → Collection without asking ([dd8a1ac](https://github.com/Msgaihede/mtg-grimoire/commit/dd8a1ac66dbea430a597d757ddd9aa55364015ce)), closes [#504](https://github.com/Msgaihede/mtg-grimoire/issues/504)
* pick which wishlist copy a quick add removes, across printings ([1a02f5d](https://github.com/Msgaihede/mtg-grimoire/commit/1a02f5d482f2892e55dfb33bd6ef725116ae56c2))
* pick which wishlist copy a quick add removes, across printings ([5e1da10](https://github.com/Msgaihede/mtg-grimoire/commit/5e1da10c970e44002db820f2c821dc7611dafe1f)), closes [#511](https://github.com/Msgaihede/mtg-grimoire/issues/511)

## [0.29.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.28.0...v0.29.0) (2026-09-22)


### Features

* **corpus:** schema 5 gives cards their keywords column ([f09df44](https://github.com/Msgaihede/mtg-grimoire/commit/f09df447fdcd437c3844c11c0e428b5a0f6f15f4))
* **search:** carry query predicates to all three card searches ([2c7bcf8](https://github.com/Msgaihede/mtg-grimoire/commit/2c7bcf8be5a6bf8c554196c7b5142c0ca2f2ddb3))
* **search:** read the query language in every card search box ([7af908a](https://github.com/Msgaihede/mtg-grimoire/commit/7af908ad2100d90b63f623b08ef1185b30978d0a))
* **search:** strict colour matching and a card-type filter ([b5be775](https://github.com/Msgaihede/mtg-grimoire/commit/b5be775816b0c23db93bfbed51a09523fa652bf7))
* **search:** strict colour matching and a card-type filter ([033d20f](https://github.com/Msgaihede/mtg-grimoire/commit/033d20f89d46c3a4b3c7eb97451252c36e2dfdb8))
* **search:** typed query predicates in the shared card filter ([c7a8477](https://github.com/Msgaihede/mtg-grimoire/commit/c7a84775b89757762ecabd5d5cb5a6291c836d34))
* **search:** widen the tagger grammar into a query language ([5b45b23](https://github.com/Msgaihede/mtg-grimoire/commit/5b45b23bcfd4b3f05b7cb12aad08ab058c5fb5a1))
* **shortcuts:** a Search syntax tab in the F1 panel ([bf7ae27](https://github.com/Msgaihede/mtg-grimoire/commit/bf7ae27898fb6b453f638bd0ca43f24bbc3504ba))


### Bug Fixes

* **cardtypes:** fold ASCII case, so `capital offense` keeps its Instant bit ([18264ab](https://github.com/Msgaihede/mtg-grimoire/commit/18264abfd0c7e8bd8511a978614334f2388c8aa7))
* **cardtypes:** fold ASCII case, so `capital offense` keeps its Instant bit ([a8f1268](https://github.com/Msgaihede/mtg-grimoire/commit/a8f1268c154bba184bb133d882bafa0f8a25aba7))
* **decks:** one spelling for the editor's tallies, and a bottom margin it never had ([3994d6d](https://github.com/Msgaihede/mtg-grimoire/commit/3994d6d446f2292bb03d878f9b3dffa273336261))
* **decks:** one spelling for the editor's tallies, and a bottom margin it never had ([aa591c7](https://github.com/Msgaihede/mtg-grimoire/commit/aa591c764a880a9fa6639399644a82e9db3fdff4))
* **search:** a bare keyword is free text, not a term on its way ([3f1b2a2](https://github.com/Msgaihede/mtg-grimoire/commit/3f1b2a2c155523d621b38487805410f03f8f0ab6))
* **search:** AND the FTS terms, and stop NULL keywords meaning two things ([448b2d1](https://github.com/Msgaihede/mtg-grimoire/commit/448b2d1324ff66023a5310be5687616e9ba3387a))

## [0.28.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.27.0...v0.28.0) (2026-09-21)


### Features

* **card:** a rail and a pane for the combos dialog ([f063ff3](https://github.com/Msgaihede/mtg-grimoire/commit/f063ff3eadb2d67a46eb9f20338a68d1d83b0c8c))
* **card:** a rail and a pane for the combos dialog ([ac4c562](https://github.com/Msgaihede/mtg-grimoire/commit/ac4c5628886b94fa4dcec78b39d46553a1f941b6))
* **decks:** count MDFC lands beside the deck header's Lands figure ([82331c7](https://github.com/Msgaihede/mtg-grimoire/commit/82331c75f98b7820cb0c7f3d5011cde736e9ab5f))
* **decks:** count MDFC lands beside the deck header's Lands figure ([851354e](https://github.com/Msgaihede/mtg-grimoire/commit/851354ea6c4269fc3568980899a4854df7a1b547)), closes [#475](https://github.com/Msgaihede/mtg-grimoire/issues/475)
* **home:** a New printings widget, the tenth kind ([e45dedb](https://github.com/Msgaihede/mtg-grimoire/commit/e45dedb6e2fcee4c13dfc32a060d5f17d4eed07d))
* **home:** add a sticky notes widget ([08793e9](https://github.com/Msgaihede/mtg-grimoire/commit/08793e95841b1e4005ddde6037da3b8d3d011a43))
* **home:** open the editor on New note, and reorder the board ([632ed37](https://github.com/Msgaihede/mtg-grimoire/commit/632ed37e147b67800c61741cf6d0700578f671ac))
* **home:** zoom the dashboard with ctrl+scroll ([c52a5de](https://github.com/Msgaihede/mtg-grimoire/commit/c52a5def0def7f2c01b2509dcec8ee0e2f9205d0))
* **home:** zoom the dashboard with ctrl+scroll ([0883ff9](https://github.com/Msgaihede/mtg-grimoire/commit/0883ff9848a4a956b778f7cd4fa6ec9d5784598a))
* **notes:** carry a printing on DeckNoteCard, and widen what the picker offers ([3055ecd](https://github.com/Msgaihede/mtg-grimoire/commit/3055ecd4f56e264254c35479961a264ec54ab17f))
* **notes:** create a card note on Save rather than on the press ([4c3bfc1](https://github.com/Msgaihede/mtg-grimoire/commit/4c3bfc1f672848cd525c01fb79ab228b19abc0fc))
* **notes:** draw a note as a card with the art it names ([9375fa0](https://github.com/Msgaihede/mtg-grimoire/commit/9375fa0ea12b50de4c99609aa22e62e798caf382))
* **notes:** draw the band as a masonry of cards over three dialogs ([903ed38](https://github.com/Msgaihede/mtg-grimoire/commit/903ed3836641636e0e36b7d454d97b10cc65a8af))
* **notes:** name a representative printing for each card a note names ([c6d1de7](https://github.com/Msgaihede/mtg-grimoire/commit/c6d1de76b3328b6200cf77b81a938c7590b59dc0))
* **notes:** pick a note cards in a dialog ([be97c5a](https://github.com/Msgaihede/mtg-grimoire/commit/be97c5a2f00b9053c2dc7f85130276a3ee57600e))
* **notes:** write a note in a dialog, with no title field ([9a42967](https://github.com/Msgaihede/mtg-grimoire/commit/9a429679622de3ba6a1d97894c7fea76277d66f0))


### Bug Fixes

* **card:** keep the walk alive when the open card is removed ([e897fd2](https://github.com/Msgaihede/mtg-grimoire/commit/e897fd27fc5574e1eb69a1c939efeee42c4d3cf1))
* **card:** keep the walk alive when the open card is removed ([1ccf4c9](https://github.com/Msgaihede/mtg-grimoire/commit/1ccf4c91281ea8e20a6f1fe02b2e4b9879adab91)), closes [#474](https://github.com/Msgaihede/mtg-grimoire/issues/474)
* **dialog:** bound the panel's width, and what the live pass found ([b9c9b49](https://github.com/Msgaihede/mtg-grimoire/commit/b9c9b49685d05f256b899d1d94ce14d822fd05fd))
* **notes:** fence the picker footer, its search and its vanishing chip ([2287e69](https://github.com/Msgaihede/mtg-grimoire/commit/2287e69deb2eabea9acfd4e6fe0fa3a604cb7224))
* **notes:** give the caret back, and fence the masonry the band draws ([13eabd7](https://github.com/Msgaihede/mtg-grimoire/commit/13eabd77c588e02f0a0b7196f432bd9f21e2b671))
* **notes:** give the thumbnail strip back its announcement ([0073d8c](https://github.com/Msgaihede/mtg-grimoire/commit/0073d8cf40c5782fc600a2ba9d055ac0d7705909))
* **notes:** make the picker draw the same printing the note card will ([407fc6b](https://github.com/Msgaihede/mtg-grimoire/commit/407fc6b13940d19399d5c1e1c247e327bd5a6586))
* **notes:** stop the thumbnail strip putting dead tab stops on every card ([9b67f69](https://github.com/Msgaihede/mtg-grimoire/commit/9b67f690ec0cb1fcfc65c6d9463bfda8ecb40442))

## [0.27.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.26.0...v0.27.0) (2026-09-20)


### Features

* **changes:** tell every window which user tables a commit wrote ([928c330](https://github.com/Msgaihede/mtg-grimoire/commit/928c330604ae04d1eefe03cb41972dc5ab5529de))
* **scanner:** a second window's Scanner says it is open elsewhere and opens no camera ([400f6e6](https://github.com/Msgaihede/mtg-grimoire/commit/400f6e654d0006fb080d893b9bf6ad43cab8bd49))
* **scanner:** one window scans at a time, as a two-second lease the frames renew ([02f1441](https://github.com/Msgaihede/mtg-grimoire/commit/02f1441b95fbc679dfde46558a4b15464f919002))
* **scanner:** ship the hashes, Fast and Exact modes, set filters, and a review tray into the collection ([13dba8c](https://github.com/Msgaihede/mtg-grimoire/commit/13dba8c21f0008f561f13f5aaca7e9946e11a39e))
* **windows:** a relaunch or window_new opens another window onto the same app ([e9c3a62](https://github.com/Msgaihede/mtg-grimoire/commit/e9c3a623bcc87fb63fd6478ef3af79b3d84a82ad))
* **windows:** Ctrl+Shift+N, a snap hover per window, and a restart that says it closes them all ([6d19c9f](https://github.com/Msgaihede/mtg-grimoire/commit/6d19c9f97bbc01d19465980d5addd9fd6b34c1d6))
* **windows:** more than one window onto one collection ([cbde155](https://github.com/Msgaihede/mtg-grimoire/commit/cbde1551e7e9ebcd060749d2c5ab13b7996dd224))
* **windows:** refresh this window when another one writes ([f849f58](https://github.com/Msgaihede/mtg-grimoire/commit/f849f584a59a1060aa59cb8539c9bd7336790a3d))
* **wishlist:** clear a folder, or delete it with its wishes ([#471](https://github.com/Msgaihede/mtg-grimoire/issues/471)) ([6b9636f](https://github.com/Msgaihede/mtg-grimoire/commit/6b9636f0aef0c7a94461c5960e958e978fe2d1db))
* **wishlist:** clear a folder, or delete it with its wishes ([#471](https://github.com/Msgaihede/mtg-grimoire/issues/471)) ([26fbfac](https://github.com/Msgaihede/mtg-grimoire/commit/26fbfacbc78633ce38b0767871faad0be7090149))


### Bug Fixes

* **changes:** a bare DELETE is a second blind spot, and the emitter never loses a ring ([33efffe](https://github.com/Msgaihede/mtg-grimoire/commit/33efffe1395cb63232c81e7270c900e3822cd11a))
* **decks:** a text selection can no longer be dragged out of the page and take the window with it ([3a89911](https://github.com/Msgaihede/mtg-grimoire/commit/3a899115251ff2127bc0cf98407e36e4cbd34d31))
* **decks:** a text selection can no longer be dragged out of the page and take the window with it ([f059add](https://github.com/Msgaihede/mtg-grimoire/commit/f059add56d9e09926e31e3b31017f558b557c8dc)), closes [#473](https://github.com/Msgaihede/mtg-grimoire/issues/473)
* **scanner:** a corrected title read or a misread collector number can no longer name the wrong card in Exact ([64c5810](https://github.com/Msgaihede/mtg-grimoire/commit/64c5810ef5ff04aa7a5b7e3ac5f21bd1dbca57f0))
* **scanner:** a vote freeze after NotFound does not hold back the next Exact stretch ([68917fa](https://github.com/Msgaihede/mtg-grimoire/commit/68917fa154e84096e5e8cef1607a770a771ba1ba))
* **scanner:** an admitted command holds the lease until it settles ([569f725](https://github.com/Msgaihede/mtg-grimoire/commit/569f72508f6e507d4b9654d259118daa3873b77e))
* **scanner:** one physical card is one tray row across settings changes, and a commit and its tray write are one write ([fb6a773](https://github.com/Msgaihede/mtg-grimoire/commit/fb6a77377c76b60cd60f0c9011b40d1164d4bb85))
* **scanner:** the lease means the Scanner is in use, and unsaved cards survive another window ([ec3cccc](https://github.com/Msgaihede/mtg-grimoire/commit/ec3cccc50eca55fb3dcad1cefe4d845dd41ca434))
* **scanner:** the synthetic evaluation reports without gating the bundle publish ([d56e3e1](https://github.com/Msgaihede/mtg-grimoire/commit/d56e3e1e88b9dc491ea3b842760b4dfdbf39a366))
* **scanner:** tray and prefs writes retry until they land, holding the scanner meanwhile ([4972cad](https://github.com/Msgaihede/mtg-grimoire/commit/4972cadf2398bd1f23928e57d4a93fb73b5eff91))

## [0.26.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.25.0...v0.26.0) (2026-09-15)


### Features

* **home:** redesign the home page onto a square-cell widget grid ([0859bfa](https://github.com/Msgaihede/mtg-grimoire/commit/0859bfa295e3a939edf61f2babd952703ed80fa4))
* **home:** redesign the home page onto a square-cell widget grid ([1d5baf0](https://github.com/Msgaihede/mtg-grimoire/commit/1d5baf045bd08b089c90fae376a7abe295832593))


### Bug Fixes

* **home:** four faults the live pass found in the grid redesign ([99dca52](https://github.com/Msgaihede/mtg-grimoire/commit/99dca5223c09fca6ad9c56e7f7d3854fa713dfbe))
* open the databases off the UI thread so the taskbar icon loads ([642d00c](https://github.com/Msgaihede/mtg-grimoire/commit/642d00c9b3c243407a0dc92d4d7c154b8d00541e))
* open the databases off the UI thread so the taskbar icon loads ([291e656](https://github.com/Msgaihede/mtg-grimoire/commit/291e656805e4e827e7479c6e5d38046a05b5110d))

## [0.25.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.24.0...v0.25.0) (2026-09-14)


### Features

* **decks:** group the deck by label, or as one full-deck pile ([8013c82](https://github.com/Msgaihede/mtg-grimoire/commit/8013c82d30ea79fce872cc43dcbe5230459deeb6))
* **decks:** group the deck by label, or as one full-deck pile ([4f4357b](https://github.com/Msgaihede/mtg-grimoire/commit/4f4357bc5b418eeb5f2ea7ba163389bc27948f23)), closes [#461](https://github.com/Msgaihede/mtg-grimoire/issues/461)


### Bug Fixes

* **decks:** count mana sources only for colours the deck's costs ask for ([76dad2f](https://github.com/Msgaihede/mtg-grimoire/commit/76dad2ff0a8a22eccb4c9518d966d57c01d32092))
* **decks:** count mana sources only for colours the deck's costs ask for ([7858300](https://github.com/Msgaihede/mtg-grimoire/commit/7858300f4561b293caaff167cbcb9f6b7883f674))

## [0.24.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.23.1...v0.24.0) (2026-09-10)


### Features

* **decks:** many notes to a deck, each naming any number of cards ([3c10664](https://github.com/Msgaihede/mtg-grimoire/commit/3c106645ec38462a0df4dcfdb6b66019c9153533))
* **decks:** many notes to a deck, each naming any number of cards ([a0a0710](https://github.com/Msgaihede/mtg-grimoire/commit/a0a0710b12d6e0303ca1a67a738683bbce027d3c))
* **decks:** merge the Game Changers filter back into the ledger's count ([25c0b02](https://github.com/Msgaihede/mtg-grimoire/commit/25c0b022ca59560bbfd0a75a0b227518d6b72f27))
* **decks:** merge the Game Changers filter back into the ledger's count ([3432995](https://github.com/Msgaihede/mtg-grimoire/commit/3432995e7b2477b8321accca71398316bc73af17))
* **decks:** redesign the deck stats band into a collapsible section ([3544c7b](https://github.com/Msgaihede/mtg-grimoire/commit/3544c7bb1aba4b23dcee68cf9ca0730fcc62c027))
* **decks:** redesign the deck stats band into a collapsible section ([28d92a1](https://github.com/Msgaihede/mtg-grimoire/commit/28d92a1af7f3a40d2f4507331db33ed1196051cd))
* **home:** a customizable home page with widgets, shortcuts and a recent-actions feed ([94c2280](https://github.com/Msgaihede/mtg-grimoire/commit/94c2280fa4723eb446c7bdabc97cbcc15c472e30))
* **home:** add the layout and start-view hooks ([21ae61d](https://github.com/Msgaihede/mtg-grimoire/commit/21ae61dbe0cb4ac6094ac62dd615e5e2a98a22ff))
* **home:** add the layout, start-view, activity log and read commands ([bbe6af4](https://github.com/Msgaihede/mtg-grimoire/commit/bbe6af4904253d204c6a425ea9e52b0dfda2265a))
* **home:** draw the six widgets and the customizable page ([564d90e](https://github.com/Msgaihede/mtg-grimoire/commit/564d90ec864025dbe3c85f70774979f7eee10272))
* **home:** fix the prop shape every widget takes ([636d301](https://github.com/Msgaihede/mtg-grimoire/commit/636d3013b8181206b64eacd921ac5355f784a3b6))
* **home:** land Home in the rail and make it the launch view ([b0d6f22](https://github.com/Msgaihede/mtg-grimoire/commit/b0d6f2250f545dd997975075bf8a6c9468041b01))


### Bug Fixes

* **decks:** drop the mana-font pill from the deck stats pip bands ([002de5b](https://github.com/Msgaihede/mtg-grimoire/commit/002de5bed0cb65ef2c1b83bda0d6615339384d05))
* **decks:** drop the mana-font pill from the deck stats pip bands ([81c5205](https://github.com/Msgaihede/mtg-grimoire/commit/81c5205c0f3e748d08a5e4ed4a4133977cd11bf0))
* **decks:** raise the Mana pips tile type off the app's smallest ([ef6d244](https://github.com/Msgaihede/mtg-grimoire/commit/ef6d244e82ccec93824dd36588afad1062ec3560))
* **decks:** raise the Mana pips tile type off the app's smallest ([3170ed6](https://github.com/Msgaihede/mtg-grimoire/commit/3170ed66100d10b3216ff9bf29a37c3fced7c882))
* **decks:** stop a deck card's face painting over its own border corners ([8551fd4](https://github.com/Msgaihede/mtg-grimoire/commit/8551fd4a13e513be567e38f377001db9b35094c5))
* **decks:** stop a deck card's face painting over its own border corners ([39bed3d](https://github.com/Msgaihede/mtg-grimoire/commit/39bed3d64e3b8247eb54a4f352a3336d98875889))
* **decks:** wire the card menu's note rows, which shipped unreachable ([da1abbd](https://github.com/Msgaihede/mtg-grimoire/commit/da1abbd28bed5b375de5f1f94558eefe45519f17))
* **decks:** wire the card menu's note rows, which shipped unreachable ([ddb3f50](https://github.com/Msgaihede/mtg-grimoire/commit/ddb3f508474b2a116816d3c1420ea6bddd9bd37e))
* **dropdown:** draw the picked row's glyph on the closed trigger ([7cefc7c](https://github.com/Msgaihede/mtg-grimoire/commit/7cefc7c62940adca182097e5d3d51f6aaef95bf3))
* **dropdown:** draw the picked row's glyph on the closed trigger ([23424a5](https://github.com/Msgaihede/mtg-grimoire/commit/23424a5117e72bd0e1f9262f9bb65c5785b284d5))

## [0.23.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.23.0...v0.23.1) (2026-09-09)


### Bug Fixes

* **card:** open the marketplace at the finish the reader is viewing ([dc976e7](https://github.com/Msgaihede/mtg-grimoire/commit/dc976e7155be2c420fc85090de8d89656f503034))
* **card:** open the marketplace at the finish the reader is viewing ([dad9a38](https://github.com/Msgaihede/mtg-grimoire/commit/dad9a38b75160630e65cf683ad6a0fde5658681f))

## [0.23.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.22.0...v0.23.0) (2026-09-09)


### Features

* build a want list from a shared collection ([5fe4bb3](https://github.com/Msgaihede/mtg-grimoire/commit/5fe4bb347413294b1cbe0e46b270a838e53616eb))
* darken a lapsed membership's share links, and light them again ([bde07b5](https://github.com/Msgaihede/mtg-grimoire/commit/bde07b5487ab57c0d1ebfea8bb82a48cac1cfa06))
* **decks:** rename folders and decks inline, on the gallery wall ([51e3347](https://github.com/Msgaihede/mtg-grimoire/commit/51e3347cf4afbd086c7cf7f2a0e9e3e84d3a97fc))
* **decks:** rename folders and decks inline, on the gallery wall ([a676210](https://github.com/Msgaihede/mtg-grimoire/commit/a67621003a2bcdb40a6d5fedcce1e72ccaac2ba1))
* mirror the five share commands in ipc.ts ([b9b08cf](https://github.com/Msgaihede/mtg-grimoire/commit/b9b08cf782c017c0d6a277ba4cc1365fc0b9cb3b))
* **nav:** use the Camera glyph for Scanner ([1b8f9db](https://github.com/Msgaihede/mtg-grimoire/commit/1b8f9dbd3da99e6e5548d985d833d8704d0afa71))
* **nav:** use the Camera glyph for Scanner ([985b872](https://github.com/Msgaihede/mtg-grimoire/commit/985b872e11ce80681e1112b5b9791b320a370db9))
* open a shared collection inside the app ([fbea4e1](https://github.com/Msgaihede/mtg-grimoire/commit/fbea4e1a22703977e9d0b6ae63c22c7054253f28))
* open the exact TCGplayer product page, at the right printing ([8c15e0d](https://github.com/Msgaihede/mtg-grimoire/commit/8c15e0dd236bc241ae96b4c3a3d1779b3e232fa9))
* open the exact TCGplayer product page, at the right printing ([164af24](https://github.com/Msgaihede/mtg-grimoire/commit/164af2498b842e67c4712e781d0a278c7452bed4))
* publish, refresh and revoke a shared collection ([a1f50bb](https://github.com/Msgaihede/mtg-grimoire/commit/a1f50bb740bb08c168dd77999ed3b4c0e53ac80c))
* put a collection folder's sync_uid on the wire ([0f05fec](https://github.com/Msgaihede/mtg-grimoire/commit/0f05fec32de6f10bd5e8a08b1ed796696cbbe1ac))
* replace the game-changer spotlight with a Game Changers filter chip ([5cb15aa](https://github.com/Msgaihede/mtg-grimoire/commit/5cb15aac8b724d13c2e9754e2c4b545139717c9f))
* replace the game-changer spotlight with a Game Changers filter chip ([9155d0a](https://github.com/Msgaihede/mtg-grimoire/commit/9155d0adb791254908a45dad108e062d0781364b))
* send a deck's missing cards to a wishlist folder ([98ccded](https://github.com/Msgaihede/mtg-grimoire/commit/98ccded12d35abad0995508196866db770407d82))
* send a deck's missing cards to a wishlist folder ([61f88fd](https://github.com/Msgaihede/mtg-grimoire/commit/61f88fd18b64076b90819802749c0d3c3672dba5))
* share a collection folder as a read-only link ([13f2f75](https://github.com/Msgaihede/mtg-grimoire/commit/13f2f75c8ccd429bbec6e92b9859d677e17bde78))
* share a collection folder from the cabinet ([5c02c79](https://github.com/Msgaihede/mtg-grimoire/commit/5c02c7907fcc628f7450ec30c9f7f8928a8a2724))
* **shell:** Trade and Playtesting in the rail, and Settings on Ctrl+9 ([07c702a](https://github.com/Msgaihede/mtg-grimoire/commit/07c702a333e3910568757653287f810f9ba9c07c))
* **shell:** Trade and Playtesting in the rail, and Settings on Ctrl+9 ([1b0f0a0](https://github.com/Msgaihede/mtg-grimoire/commit/1b0f0a0dbf81dcaa04ca4eed7a9f73efaa2088f8))
* **storybook:** fake the five share commands, and story the shared view ([b965037](https://github.com/Msgaihede/mtg-grimoire/commit/b965037f3d2daed19618ef47af45b978986afed0))
* the share Worker's blob store, public routes and shell ([f19ee41](https://github.com/Msgaihede/mtg-grimoire/commit/f19ee41728c5eb68bc0fcbf29e1acc1d32ae0dbf))
* the shared collection web viewer ([0c7d627](https://github.com/Msgaihede/mtg-grimoire/commit/0c7d6270cc838c94a6de007e1d1343bc444b759f))
* user schema v41, the collection_shares cache ([5083c98](https://github.com/Msgaihede/mtg-grimoire/commit/5083c9834fc104562ed94cec2392f7c6fe985f17))
* **wishlist:** redesign the wish tile, and stop comparing the list to the collection ([d49492c](https://github.com/Msgaihede/mtg-grimoire/commit/d49492c3c4cd94352109ba441c463111f6e554b3))


### Bug Fixes

* a share of a once-revoked folder could never be refreshed again ([b7a13a7](https://github.com/Msgaihede/mtg-grimoire/commit/b7a13a7b9072e6a1b7b62081d1064477ea29bdc5))
* always name the printing on a TCGplayer product link ([59b80c4](https://github.com/Msgaihede/mtg-grimoire/commit/59b80c4bf5dbb851a6cec9e27bf73fea9ae0c880))
* always name the printing on a TCGplayer product link ([6d1dbeb](https://github.com/Msgaihede/mtg-grimoire/commit/6d1dbebf429df5f4fdb407f33e3f84371ede0ca4))
* **collection,wishlist:** let the walls grow and the page scroll them ([8c5069f](https://github.com/Msgaihede/mtg-grimoire/commit/8c5069f9d8c0ace1fca126828b2bb230c05da605))
* **collection,wishlist:** let the walls grow and the page scroll them ([de2839b](https://github.com/Msgaihede/mtg-grimoire/commit/de2839bc4cd85fc7d2a2e3601ced491f43805132))
* count a locked drawer's copies in the collection, and mark them ([88c220d](https://github.com/Msgaihede/mtg-grimoire/commit/88c220d806f79c782be9e7d7980a33f6247dfb8c))
* count a locked drawer's copies in the collection, and mark them ([af4b6d5](https://github.com/Msgaihede/mtg-grimoire/commit/af4b6d52f12238e160d028dfc1dad399e0208f31))
* count a theory deck's own cards toward its owned figure ([27956fc](https://github.com/Msgaihede/mtg-grimoire/commit/27956fc05e437ecfd6485a0b76a88b84d062934b))
* count a theory deck's own cards toward its owned figure ([fb170c4](https://github.com/Msgaihede/mtg-grimoire/commit/fb170c4a2113cfe4bdf59da9bb1d0d55b7c5ebcc)), closes [#435](https://github.com/Msgaihede/mtg-grimoire/issues/435)
* draw no figure until the cross-reference has one ([e7c58d7](https://github.com/Msgaihede/mtg-grimoire/commit/e7c58d7e3e3ce4c5c6c45ad977f4c407e1acb902))
* keep the collection's action row inside the phone's window ([887264b](https://github.com/Msgaihede/mtg-grimoire/commit/887264b00635a6ba04bd91d5a648da4296c238a5))
* keep the compare dialog's footer one row tall ([385a522](https://github.com/Msgaihede/mtg-grimoire/commit/385a5220c40e18df1e41b736229da7be46028fea))
* refuse a share with no host, and pin the order it refuses in ([48af4ff](https://github.com/Msgaihede/mtg-grimoire/commit/48af4ff82ba261307fef456fa687cd1a4cd4a023))
* **share:** cover Update now, and give the membership key one home ([936d781](https://github.com/Msgaihede/mtg-grimoire/commit/936d78149c7e5225fe0cf486f4ec1d9672edfd51))
* **share:** key the binder, and promise the fold the wishlist really makes ([1170c1f](https://github.com/Msgaihede/mtg-grimoire/commit/1170c1f68469d7cd7174c70f8b258502dd1c2245))
* **share:** name the heading as one phrase, and keep a drawer inside a cycle ([f1d3d41](https://github.com/Msgaihede/mtg-grimoire/commit/f1d3d418c433979f8988157f161a5810edbb5289))
* **share:** pin the two live-pass bugs, and cover the branch a stranger meets ([09a1613](https://github.com/Msgaihede/mtg-grimoire/commit/09a161328e803057614c2e975a684597a081b963))
* **storybook:** drop the fake's zero-quantity collection row ([9cab590](https://github.com/Msgaihede/mtg-grimoire/commit/9cab5902863e5ac574b687a36e3db6fa962be78f))
* **storybook:** drop the fake's zero-quantity collection row ([4dd7db4](https://github.com/Msgaihede/mtg-grimoire/commit/4dd7db4196f7451599d64ac9ef58667c1f6dd365)), closes [#425](https://github.com/Msgaihede/mtg-grimoire/issues/425)
* the Game Changers chip stacked its crown above its caption ([bbb79c5](https://github.com/Msgaihede/mtg-grimoire/commit/bbb79c509d97fc6bd61d727523c790f6561ea09d))
* the Game Changers chip stacked its crown above its caption ([dd18e82](https://github.com/Msgaihede/mtg-grimoire/commit/dd18e82f02708f5dd8d2ab0cf754d978d34fdfbd))
* the share Worker's edge cache answered a withdrawn snapshot ([6015686](https://github.com/Msgaihede/mtg-grimoire/commit/6015686c735a5851be7139a3f7d16bb3da9a6021))
* the whole-branch review's eight findings on collection sharing ([530a2c8](https://github.com/Msgaihede/mtg-grimoire/commit/530a2c8127a64609642fd005fc4c15263dee5a49))
* **wishlist:** draw no stack price on a wish for a single copy ([41d1240](https://github.com/Msgaihede/mtg-grimoire/commit/41d1240f7665372d99c54044af1949adf4c9930d))
* **wishlist:** draw no stack price on a wish for a single copy ([a341cec](https://github.com/Msgaihede/mtg-grimoire/commit/a341cec320f1672c47a866bffe90fd721516b291)), closes [#334](https://github.com/Msgaihede/mtg-grimoire/issues/334)

## [0.22.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.21.0...v0.22.0) (2026-09-08)


### Features

* **card:** EDHREC in the context menu's Open on submenu ([ac134e5](https://github.com/Msgaihede/mtg-grimoire/commit/ac134e5fbc3f8d9887364eff2d3d73e00e389ab3))
* **card:** EDHREC in the context menu's Open on submenu ([b2466df](https://github.com/Msgaihede/mtg-grimoire/commit/b2466dfa18bb608382542d2b8aea45c5ce09dfc8))
* **card:** Open on EDHREC and the selected marketplace in the card modal's rail ([0cbb542](https://github.com/Msgaihede/mtg-grimoire/commit/0cbb5429048c34d40b53555fd140be5fabe1e1e6))
* **card:** Open on EDHREC and the selected marketplace in the card modal's rail ([9b4b419](https://github.com/Msgaihede/mtg-grimoire/commit/9b4b419b28e1a72890788ea66510eb526ab9d9a5)), closes [#402](https://github.com/Msgaihede/mtg-grimoire/issues/402)
* **combos:** download the combo feed at launch instead of on a button ([23058e4](https://github.com/Msgaihede/mtg-grimoire/commit/23058e46f16f8b0d6726cfa9e30b462001072642))
* **combos:** download the combo feed at launch instead of on a button ([c581776](https://github.com/Msgaihede/mtg-grimoire/commit/c58177681f9e566c896c2bf23de0b227c1215347))
* **combos:** list every Spellbook combo a card is in, from the card modal ([24c2d93](https://github.com/Msgaihede/mtg-grimoire/commit/24c2d93a68252e038191a0f6d6ae303b28d876e2))
* **combos:** list every Spellbook combo a card is in, from the card modal ([5f060a4](https://github.com/Msgaihede/mtg-grimoire/commit/5f060a4fad8a720f015aa69d689b2100892e5406))
* **combos:** search the combo list, and collapse every row to a header ([7e0ab7a](https://github.com/Msgaihede/mtg-grimoire/commit/7e0ab7a2718c17db28f94e07a98dba3ffab88762))
* **core:** let a call carry bytes and headers, and refuse them on the web ([92f9e5d](https://github.com/Msgaihede/mtg-grimoire/commit/92f9e5d9ab7313b1966deef0ae2d614f141d0a59))
* **decks:** a third deck kind for decks with no cardboard behind them ([3387dbe](https://github.com/Msgaihede/mtg-grimoire/commit/3387dbe52d63d29e60de44f6b390342ef1c43166))
* **decks:** a third deck kind for decks with no cardboard behind them ([3a7c140](https://github.com/Msgaihede/mtg-grimoire/commit/3a7c1405ae47ffbc828f7a16196fd72f8d99cce7))
* **decks:** a third theory mark for the cards the plan does not ask for ([021aea5](https://github.com/Msgaihede/mtg-grimoire/commit/021aea5b6f4e8b0f7730a327f9bcf8716ff0dec2))
* **decks:** a third theory mark for the cards the plan does not ask for ([e3d310b](https://github.com/Msgaihede/mtg-grimoire/commit/e3d310b0815e8a0f0eaffbec4bc80b1f86953df3))
* **decks:** add missing copies to the collection from the deck editor ([369f3c6](https://github.com/Msgaihede/mtg-grimoire/commit/369f3c6b44aa1f424d5d4e345edc3edb8f6ed338))
* **decks:** bring the deck's alternate views up to the stacks' style ([a99fa63](https://github.com/Msgaihede/mtg-grimoire/commit/a99fa6350e130a117fff99a6cbea89ebd8e157da))
* **decks:** bring the deck's three alternate views up to the stacks' style ([c6bbee0](https://github.com/Msgaihede/mtg-grimoire/commit/c6bbee0e59467c861dce5d05395425d99f6aaa8c))
* **decks:** drag-resize and collapse the folder tree ([df24291](https://github.com/Msgaihede/mtg-grimoire/commit/df242915c33242755daf0893002ac2d50fca9008))
* **decks:** draw the token wall at the stacked card's size and zoom ([5908761](https://github.com/Msgaihede/mtg-grimoire/commit/59087617f46b58518b0c8493555543aa93b2582c))
* **decks:** draw the token wall at the stacked card's size and zoom ([e8d021f](https://github.com/Msgaihede/mtg-grimoire/commit/e8d021f012ed64f6fecb98a190b47e07a7f2d4d5))
* **decks:** fold the game changer into the quantity tag, and spotlight it from the ledger ([b58d4c5](https://github.com/Msgaihede/mtg-grimoire/commit/b58d4c5942c89e5433b91282ea05d47052659bd9))
* **decks:** fold the game changer into the quantity tag, and spotlight it from the ledger ([33cdf95](https://github.com/Msgaihede/mtg-grimoire/commit/33cdf95ba27430dd216ac3dd7d65c19e3b30a732))
* **decks:** read the Table's bands in the order the deck is laid out ([37ffe7e](https://github.com/Msgaihede/mtg-grimoire/commit/37ffe7ea3bab50ec3832c25a6716982dfa4f0675))
* **decks:** read the Table's bands in the order the deck is laid out ([cfe1c7a](https://github.com/Msgaihede/mtg-grimoire/commit/cfe1c7a8cf432fff32a67efcc0942187cd5f86dd))
* **decks:** redesign the gallery — fused mana bands, tile-format folders, a drawn tree ([669de89](https://github.com/Msgaihede/mtg-grimoire/commit/669de8941664271f4fe1d31d945360febe5bd162))
* **decks:** the theory mark's sign is the action to take ([5165040](https://github.com/Msgaihede/mtg-grimoire/commit/51650405e018462ff656aa79650b25d8b1005c47))
* **decks:** the theory mark's sign is the action to take ([59cd00e](https://github.com/Msgaihede/mtg-grimoire/commit/59cd00e973861cc477629a9d6e7dfcb5fcd77fbf)), closes [#400](https://github.com/Msgaihede/mtg-grimoire/issues/400)
* **ipc:** the four scanner wrappers, and snake-case mirror rows for the verdict ([c5ecfe0](https://github.com/Msgaihede/mtg-grimoire/commit/c5ecfe0c983e2d186632ae1ab3dfc099addd6bf6))
* **scanner:** decide a card by votes toward a bar, and freeze the tally ([143d515](https://github.com/Msgaihede/mtg-grimoire/commit/143d5155a7b15903bad3a06b06b8abd5752a7acb))
* **scanner:** sixteen dev-profile overrides, the four measurements, and the crate's scripts under lint ([0e571fa](https://github.com/Msgaihede/mtg-grimoire/commit/0e571fa464e99e98fcf504c403b525f143d5117d))
* **scanner:** the camera stream, the single-in-flight pump and the overlay ([4f9eb0f](https://github.com/Msgaihede/mtg-grimoire/commit/4f9eb0f9841bf8edb96626206de69b2d777c3c77))
* **scanner:** the card scanner as a crate, a decision by votes, and a Scanner view in the app ([b0b78c5](https://github.com/Msgaihede/mtg-grimoire/commit/b0b78c520271ad03d44104b6a1d9ab30c78fc63a))
* **scanner:** the crate's session behind four app commands ([43fa475](https://github.com/Msgaihede/mtg-grimoire/commit/43fa47578013c95c2dab63277144d7a9a37a3f76))
* **scanner:** the panel column, folded in the store, with its stories ([afa049d](https://github.com/Msgaihede/mtg-grimoire/commit/afa049d37a6bf3636a5b465867c5d779d1097a78))
* **scanner:** the Scanner view — camera beside the verdict, a sentence on the web ([9f81abe](https://github.com/Msgaihede/mtg-grimoire/commit/9f81abed909e63395030e5b53bbf2612179618bc))
* **scanner:** the view's options, sentences and fixtures ([f9e07ee](https://github.com/Msgaihede/mtg-grimoire/commit/f9e07eeebba8865d302d22afc075cf1b5bc84120))
* **shell:** a Scanner view in the rail, Ctrl+6, and Settings on Ctrl+7 ([c80cbc8](https://github.com/Msgaihede/mtg-grimoire/commit/c80cbc83aa3fd10fb60b747ba7730a64d6a1f5bd))


### Bug Fixes

* **decks:** give the Grid tile the crown, where the ribbon clipped the plan's tick ([407b597](https://github.com/Msgaihede/mtg-grimoire/commit/407b597995675d150e0b0553fdf07b6c68ff8155))
* **decks:** raise the folder tree floor to 176, measured not counted ([81fc479](https://github.com/Msgaihede/mtg-grimoire/commit/81fc479c419a11940c5e065cec01700ef344a403))
* **decks:** three tiles that were not the height of the tiles beside them ([38822f7](https://github.com/Msgaihede/mtg-grimoire/commit/38822f7180720955fe447dd682bef7f77ea49ef8))
* **decks:** three tiles that were not the height of the tiles beside them ([8cd145b](https://github.com/Msgaihede/mtg-grimoire/commit/8cd145b3e88f228e34f4525811048305fe47f0cc))
* **dialog:** cap every modal at 90vh, and let the phone's fill the screen ([6c0b247](https://github.com/Msgaihede/mtg-grimoire/commit/6c0b247da4ef2b84693a5537933b9345d707c083))
* **dialog:** cap every modal at 90vh, and let the phone's fill the screen ([e5491fd](https://github.com/Msgaihede/mtg-grimoire/commit/e5491fd2791e171976e0e606877a469106f9ff6d))
* **images:** decode a card picture before its frame is shown, not after ([037f7b8](https://github.com/Msgaihede/mtg-grimoire/commit/037f7b8c83beac846bb9ed5f8f40ebf6f56b8813))
* **images:** decode a card picture before its frame is shown, not after ([bc04228](https://github.com/Msgaihede/mtg-grimoire/commit/bc04228e9b149078e4623ed82689b2c5ee138603))
* **ipc:** escape non-ASCII in the scanner's header JSON so a card name survives the hop ([c937359](https://github.com/Msgaihede/mtg-grimoire/commit/c9373599200ec3bfd26509382b63c2d81190e899))
* **printings:** cap the All printings panel at 90vh ([4d65021](https://github.com/Msgaihede/mtg-grimoire/commit/4d650217fbb59d46d873fea38a6b7c3a27a07017))
* **printings:** cap the All printings panel at 90vh ([6cd8c52](https://github.com/Msgaihede/mtg-grimoire/commit/6cd8c52d0d8e5da34620d43d4a969ad5272d5050))
* **scanner:** give the narrow arm's camera box the stream's own aspect so a panel cannot crush it ([2339817](https://github.com/Msgaihede/mtg-grimoire/commit/23398173e59665fa5b2c2b9d10cdf2a487e7df85))
* **scanner:** letterbox the overlay, latch the readouts, name the three asset states, and run the crate's suite in CI ([a7004c8](https://github.com/Msgaihede/mtg-grimoire/commit/a7004c8f14d725000c9170a630f6f3d1f9770536))
* **scanner:** pin the OCR key in the page census, and state the collector tier's weight truthfully ([9fe83e1](https://github.com/Msgaihede/mtg-grimoire/commit/9fe83e14bb91b69aeba782fe0597b0a999e6542b))
* **scanner:** point aria-controls at the panel body only while it is in the tree ([8398890](https://github.com/Msgaihede/mtg-grimoire/commit/83988908e61e7b87c3b5145664c86121a2d29989))
* **scanner:** scale the overlay's strokes with the canvas, as the debug page does ([2a69728](https://github.com/Msgaihede/mtg-grimoire/commit/2a6972815a14727c7e22e312b0a9c8994f2b994c))
* **scanner:** test the capture payload, and refuse an unreadable sidecar header ([5b816d8](https://github.com/Msgaihede/mtg-grimoire/commit/5b816d88ad193bc3d19db8dc4753fa076082b448))
* **shell:** finish the seven-view count sweep, and pin the scanner scope empty ([1bd6241](https://github.com/Msgaihede/mtg-grimoire/commit/1bd6241511cc688cfcb075d8de80d5dfd2632a11))

## [0.21.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.20.0...v0.21.0) (2026-09-07)


### Features

* **appearance:** carry a chosen mark colour to :root ([9102d03](https://github.com/Msgaihede/mtg-grimoire/commit/9102d03d9436fb3dc2c9131add52cef66cca8025))
* **collection,wishlist:** add a card-search sidebar to both pages ([0899bcc](https://github.com/Msgaihede/mtg-grimoire/commit/0899bcc027d063483888f07912e16f38c18f5797))
* **collection,wishlist:** add a card-search sidebar to both pages ([953fe91](https://github.com/Msgaihede/mtg-grimoire/commit/953fe91b6ff3618399bbc4e8b89ee11ebfa148bd))
* **collection:** track what a copy cost, and let a condition say nothing ([5a46568](https://github.com/Msgaihede/mtg-grimoire/commit/5a46568a123e487275de719920337eb97866ad3b))
* **collection:** track what a copy cost, and let a condition say nothing ([3755a2b](https://github.com/Msgaihede/mtg-grimoire/commit/3755a2b5bdbc43cfec5c5b147fd04e791daa5e0a))
* **decks:** both theory marks sync, undo and read back in words ([bd0f652](https://github.com/Msgaihede/mtg-grimoire/commit/bd0f6524ae613583a7e5781ada849b2e911e0fff))
* **decks:** both theory marks take a required tier ([f02cfff](https://github.com/Msgaihede/mtg-grimoire/commit/f02cfffd9bb54b475894163813ae540f6567b9d7))
* **decks:** carry the card name on a theory slot ([f533a36](https://github.com/Msgaihede/mtg-grimoire/commit/f533a362f9d9517646cb3e74a2dd254971255b12))
* **decks:** colour bar, bracket and a filter row on the deck gallery ([e51cb44](https://github.com/Msgaihede/mtg-grimoire/commit/e51cb445d10d233821c67a79af01f8edb7792e10))
* **decks:** colour bar, bracket and a filter row on the deck gallery ([518f053](https://github.com/Msgaihede/mtg-grimoire/commit/518f053460f29818a66562b8bd7ccf391f0e0fb1)), closes [#387](https://github.com/Msgaihede/mtg-grimoire/issues/387)
* **decks:** count owned copies at the printing and finish ([cd20ff2](https://github.com/Msgaihede/mtg-grimoire/commit/cd20ff268fa0cb195ed6765797a4971437a2ceb9))
* **decks:** import missing cards from the collection in deck settings ([741c11b](https://github.com/Msgaihede/mtg-grimoire/commit/741c11b215fd9e022dba1b6566eea9f9f8910ee6))
* **decks:** import missing cards from the collection, at the printing-and-finish grain ([1efccaf](https://github.com/Msgaihede/mtg-grimoire/commit/1efccafe5e309a76517fe6c317f088cac26d2296))
* **decks:** let the three label commands run with no deck ([b4663ce](https://github.com/Msgaihede/mtg-grimoire/commit/b4663ce23bc25f8c6579894f8b638ad5192f4224))
* **decks:** read and write both theory marks on a deck ([6077ab2](https://github.com/Msgaihede/mtg-grimoire/commit/6077ab247dc5468875a72019c1b1f84a15df53c0))
* **decks:** resolve a deck's tokens and emblems, and let the reader pick art ([801e8a3](https://github.com/Msgaihede/mtg-grimoire/commit/801e8a3d897204b617f762851cce5ae6decbc1d1))
* **decks:** resolve a deck's tokens and emblems, and let the reader pick art ([d678224](https://github.com/Msgaihede/mtg-grimoire/commit/d67822406162da771faabd21574b288a367d9e2a))
* **decks:** resolve a live row to one of two theory tiers ([b709765](https://github.com/Msgaihede/mtg-grimoire/commit/b709765a5666febe8840698da50810e32161ee71))
* **decks:** switch each theory mark on or off per deck ([ecce5ea](https://github.com/Msgaihede/mtg-grimoire/commit/ecce5eac9471183d0f532feedaf4366e0dab3bcd))
* **decks:** thread the two-tier theory mark through the four views ([3da631b](https://github.com/Msgaihede/mtg-grimoire/commit/3da631b69ed8d90b3e75bfa882aafb3f6341b568))
* **export:** offer Include inactive categories on every format ([ee8bda7](https://github.com/Msgaihede/mtg-grimoire/commit/ee8bda726610771eaa8265c52868603301e775b9))
* **export:** offer Include inactive categories on every format ([2ac2d63](https://github.com/Msgaihede/mtg-grimoire/commit/2ac2d630c923ee59736306915b2ae2598cc3cf45)), closes [#390](https://github.com/Msgaihede/mtg-grimoire/issues/390)
* **ipc:** mirror the theory name grain, the mark colours and the deckless label writes ([fd66492](https://github.com/Msgaihede/mtg-grimoire/commit/fd66492c95d4fea2a4443e4f4ee8edd4dc387087))
* **schema:** user rung 35 gives every deck both theory marks ([a25c60f](https://github.com/Msgaihede/mtg-grimoire/commit/a25c60f23e8636b93a869b88d0ea25e21abf0707))
* **schema:** v35 sweeps a deck's group down to what its list claims ([f504bcd](https://github.com/Msgaihede/mtg-grimoire/commit/f504bcd1693b803bbe2a20319e4dd887eb0c1523))
* **search:** extract the shared card-search panel and its app_meta row ([c6f2366](https://github.com/Msgaihede/mtg-grimoire/commit/c6f2366fb2570b30b80e4f58cd010e647aa38fbe))
* **settings:** an Appearance group, and the theory marks' colours ([18a2181](https://github.com/Msgaihede/mtg-grimoire/commit/18a218106672de7912715aa3f8a23f67bd422106))
* **settings:** manage labels from the Appearance group ([e9bb931](https://github.com/Msgaihede/mtg-grimoire/commit/e9bb931a7f5ab4eeb29892f42f25707a88dedd16))
* **settings:** remember a per-mark colour in one app_meta row ([67eea72](https://github.com/Msgaihede/mtg-grimoire/commit/67eea72c79ada11e92a6f26fc72d30ef16e8299f))


### Bug Fixes

* **collection,wishlist:** floor the sidebar on the view, and open railed ([c6d296b](https://github.com/Msgaihede/mtg-grimoire/commit/c6d296baa73229e4821dc3e9c39a988393d2d73d))
* **decks:** draw no theory-mark switches where the answer cannot be written ([6d9b917](https://github.com/Msgaihede/mtg-grimoire/commit/6d9b917c8b8e3f119d0080684d184249815958f1))
* **decks:** give the command zone the deck's plan ([88e140f](https://github.com/Msgaihede/mtg-grimoire/commit/88e140fe1cb373abb70e2099c6df3099b27b7759))
* **decks:** let the colour picker be told what it is colouring ([734d687](https://github.com/Msgaihede/mtg-grimoire/commit/734d6870299769795633b76a4ac92d37d42a6b5f))
* **decks:** put both theory marks on the DeckRow wire mirror ([ae6575f](https://github.com/Msgaihede/mtg-grimoire/commit/ae6575f7915792b14225710c2cd56a755ff5cc23))
* **schema:** renumber the theory-mark rung to v36 after the merge ([e0233ac](https://github.com/Msgaihede/mtg-grimoire/commit/e0233ac28a8616ddedebf4a333de2ef302d38906))
* **schema:** renumber the theory-mark rung to v37, ahead of the merge ([637b60c](https://github.com/Msgaihede/mtg-grimoire/commit/637b60ce486daa28d4e5f7b3787ebf6eb4a1df0b))
* **schema:** renumber the theory-mark rung to v38, ahead of the merge ([2afc2db](https://github.com/Msgaihede/mtg-grimoire/commit/2afc2dbac96b7165c6c16cb28603ce4f4c56e2ad))
* **schema:** the token rung is v36, and main's condition rung keeps v35 ([0e8f730](https://github.com/Msgaihede/mtg-grimoire/commit/0e8f7303e2bc92107611f6f54dabb00159be810f))
* **schema:** the token rung is v37 — renumbered a second time ([e173ab9](https://github.com/Msgaihede/mtg-grimoire/commit/e173ab9222576b337a1af3f9982b0a8f57d702c0))
* **schema:** the v36 fixture rewinds v37, and two docs that argued from head ([62cc30a](https://github.com/Msgaihede/mtg-grimoire/commit/62cc30a88c6e79f61670f060a4a6a52fcd1509b6))

## [0.20.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.19.0...v0.20.0) (2026-09-05)


### Features

* **card:** add the three stacked overlays and extract StepChevron ([28b9db1](https://github.com/Msgaihede/mtg-grimoire/commit/28b9db1c18b8a5c927b25043960040001eecbab1))
* **card:** assemble the card detail modal ([462f5d1](https://github.com/Msgaihede/mtg-grimoire/commit/462f5d1d65880b8c88e64630fae69cced63b489d))
* **card:** build the card modal's three columns ([00110ce](https://github.com/Msgaihede/mtg-grimoire/commit/00110ceb50373fe19ee72697fd6f0c0daaea515c))
* **card:** mount the card modal and delete the docked pane ([f1a9e82](https://github.com/Msgaihede/mtg-grimoire/commit/f1a9e82824ff6c15bc671a930ceade5eb10e95e5))
* **card:** replace the docked card pane with a stackable modal ([38ae066](https://github.com/Msgaihede/mtg-grimoire/commit/38ae066000daac6c1896fe76845a8d02d3b4280b))
* **card:** restore the printings list's hover preview ([39827d5](https://github.com/Msgaihede/mtg-grimoire/commit/39827d5a9bea8717ab7dc3e1f5613c1c62bb94ce))
* **card:** restore what the pane took with it, and one command for the counts ([72b707d](https://github.com/Msgaihede/mtg-grimoire/commit/72b707d8161ff346a9c4352c35c62487adfb1bc3))
* **card:** the printings list back in the modal's main area ([fff8a8b](https://github.com/Msgaihede/mtg-grimoire/commit/fff8a8b802708865973918b9c69b532cf48a4876))
* **card:** walk the list with the arrow keys, one card per press ([48fa583](https://github.com/Msgaihede/mtg-grimoire/commit/48fa58346bc875f2c7c2747c50346ace93d74ffe))
* **chrome:** a key map in the caption row, next to the window controls ([ffc9c33](https://github.com/Msgaihede/mtg-grimoire/commit/ffc9c33e5ba468c114b3532b4a68329e7dc200f0))
* **collection:** lock a folder to set its cards aside ([2237edb](https://github.com/Msgaihede/mtg-grimoire/commit/2237edbdad861224101dafaca6dc330cbec0fec8))
* **collection:** lock a folder to set its cards aside ([ae09088](https://github.com/Msgaihede/mtg-grimoire/commit/ae09088e60b9675d87c9762a5965f9165acd0c1f))
* **decks:** count only the copies a deck can use in its card search ([63f5002](https://github.com/Msgaihede/mtg-grimoire/commit/63f500272c2d8c723fee2f4809ddd6d48441f47f))
* **decks:** count only the copies a deck can use in its card search ([89b580d](https://github.com/Msgaihede/mtg-grimoire/commit/89b580d40f3be677c8ad5edb7e038e56c84c01fd)), closes [#349](https://github.com/Msgaihede/mtg-grimoire/issues/349)
* **decks:** only file copies into a deck folder for a card the deck plays ([ebec817](https://github.com/Msgaihede/mtg-grimoire/commit/ebec817aa47dc1f3bb0009e805a9e73f44f1e641))
* **decks:** only file copies into a deck folder for a card the deck plays ([0c56d41](https://github.com/Msgaihede/mtg-grimoire/commit/0c56d41b19bb85ea9c88a6f4ddae67b41917c7aa))
* **decks:** pull missing deck cards from the collection ([43f6ea5](https://github.com/Msgaihede/mtg-grimoire/commit/43f6ea5250a0819fe093ed1bd9f3d60ba58e3281))
* **decks:** pull missing deck cards from the collection ([18239fa](https://github.com/Msgaihede/mtg-grimoire/commit/18239faa0c57c87153365e4cced9dbc5afcbc831)), closes [#351](https://github.com/Msgaihede/mtg-grimoire/issues/351)
* **decks:** quick collection actions for cards with missing quantities ([5f5c09d](https://github.com/Msgaihede/mtg-grimoire/commit/5f5c09d1de666112328424d28a18600e7a8581f8))
* **decks:** quick collection actions on a deck card ([#350](https://github.com/Msgaihede/mtg-grimoire/issues/350)) ([2a125f4](https://github.com/Msgaihede/mtg-grimoire/commit/2a125f444ab0b3e610ade4b4485c0093ff91ce69))
* **decks:** rename deck card tags to labels ([fdd431f](https://github.com/Msgaihede/mtg-grimoire/commit/fdd431f623cf076f2f441b04a874f16a7520e383))
* **decks:** rename deck card tags to labels ([2e728e3](https://github.com/Msgaihede/mtg-grimoire/commit/2e728e31dc5f2d40b0236cd9ab7d134d5c8d6fc4)), closes [#355](https://github.com/Msgaihede/mtg-grimoire/issues/355)
* **folders:** the tile becomes the field on the collection and wishlist walls ([5d0a754](https://github.com/Msgaihede/mtg-grimoire/commit/5d0a754570fe4be50ab76e25b7d4002c57bf8f08))
* **folders:** the tile becomes the field on the collection and wishlist walls ([913ef92](https://github.com/Msgaihede/mtg-grimoire/commit/913ef92884a32010a50ab72119a4b402dc7411f8))
* **settings:** a nav rail and a filtered pane, in place of one long scroll ([4e11d6f](https://github.com/Msgaihede/mtg-grimoire/commit/4e11d6f260e89c20c3366f7dccfc7c473e07a314))
* **settings:** a nav rail and a filtered pane, in place of one long scroll ([0c86dda](https://github.com/Msgaihede/mtg-grimoire/commit/0c86ddae17bea21f51725a3dffce936ad837b0b7))
* **shell:** Ctrl+1..6 jumps between sections, F1 shows the key map ([6779c95](https://github.com/Msgaihede/mtg-grimoire/commit/6779c953f7006fc8867d600b0d20a5d60fc68160))
* **shortcuts:** a keyboard map in the caption row ([53db05c](https://github.com/Msgaihede/mtg-grimoire/commit/53db05c254f9779370a6718553fda1e1a5aa1ae5))
* **shortcuts:** one catalogue for every chord the app binds ([0176c55](https://github.com/Msgaihede/mtg-grimoire/commit/0176c5507c521a8120e2071083550a8e2b2d6874))
* **ui:** give Dialog a size, a container seam and two overlay rungs ([d4dd98e](https://github.com/Msgaihede/mtg-grimoire/commit/d4dd98ede4ce0ae0b9f2d0e3f8c7fae8c6391d6c))
* **wishlist:** optimise a folder for the cheapest printings ([896cf5f](https://github.com/Msgaihede/mtg-grimoire/commit/896cf5f2e92feab56e27422b78b1b8f2531c3a26))
* **wishlist:** optimise a folder for the cheapest printings ([a589e12](https://github.com/Msgaihede/mtg-grimoire/commit/a589e12f715af95d2d0864d2c6ba4067ffddc04e)), closes [#352](https://github.com/Msgaihede/mtg-grimoire/issues/352)


### Bug Fixes

* **card:** keep the modal's place in the list, and offer every label ([189a236](https://github.com/Msgaihede/mtg-grimoire/commit/189a236f7f02e23eac1538131d6e21ef198291bb))
* **cards:** one foil icon, everywhere ([4262e14](https://github.com/Msgaihede/mtg-grimoire/commit/4262e146f56908ae8dcf46185dc0e5ebee7101a1))
* **cards:** one foil icon, everywhere ([a8e567d](https://github.com/Msgaihede/mtg-grimoire/commit/a8e567d830d68d060b2fd398c7ec9fbcb2073adc)), closes [#353](https://github.com/Msgaihede/mtg-grimoire/issues/353)
* **card:** the card shrinks to fit its column instead of scrolling it ([5d2001e](https://github.com/Msgaihede/mtg-grimoire/commit/5d2001eae960c92d043915c861773a08d7f67bcf))
* **card:** three breakpoints were dead, and a printing with no foil said nothing ([08a2d68](https://github.com/Msgaihede/mtg-grimoire/commit/08a2d686e39b2397f8eafbe7cadad8a9968c09d9))
* **collection,wishlist:** match the deck builder's quantity control ([779ae5b](https://github.com/Msgaihede/mtg-grimoire/commit/779ae5bcf15998cd11383dfe1746b37a97a0f21c))
* **collection,wishlist:** match the deck builder's quantity control ([dba2596](https://github.com/Msgaihede/mtg-grimoire/commit/dba25961675faeca0fff612cb5efad1f24d73c3a)), closes [#348](https://github.com/Msgaihede/mtg-grimoire/issues/348)
* **decks:** estimate a bracket floor of 2, never 1 ([3b50a0d](https://github.com/Msgaihede/mtg-grimoire/commit/3b50a0d6fe930436cb668ae5417fa55102269f6b))
* **decks:** estimate a bracket floor of 2, never 1 ([3251f3e](https://github.com/Msgaihede/mtg-grimoire/commit/3251f3eea2fbaf27a35b4a5a19f55235fa00b62e)), closes [#342](https://github.com/Msgaihede/mtg-grimoire/issues/342)
* **decks:** grey the quick collection rows in a switched-off pile ([0618814](https://github.com/Msgaihede/mtg-grimoire/commit/0618814381afcfc1a9577f34044d570aa90fcadf))
* **decks:** label a foil deck row — the command dropped the finish ([8b4f1eb](https://github.com/Msgaihede/mtg-grimoire/commit/8b4f1eb7652421b7066d7e8dc3c91260390949c1))
* **decks:** QuickUnwishDialog takes Dialog's size prop ([05f5f71](https://github.com/Msgaihede/mtg-grimoire/commit/05f5f71a59b03e7592997798fc4f3ab450821429))
* **decks:** re-anchor the card modal on every write that moves a row ([470c737](https://github.com/Msgaihede/mtg-grimoire/commit/470c7379a8551d8142d7feb71149d1d8b73dd80d))
* **decks:** release owned copies when a replace import clears a live list ([85593d0](https://github.com/Msgaihede/mtg-grimoire/commit/85593d03b79eaa77ad256ce79b7742ad5119ef3e))
* **decks:** release owned copies when a replace import clears a live list ([1cbfce8](https://github.com/Msgaihede/mtg-grimoire/commit/1cbfce839bba0c7ff55cad5468792b73515166a5)), closes [#336](https://github.com/Msgaihede/mtg-grimoire/issues/336)
* **decks:** say Theory + Actual, and drop the one-list deck badge ([3d237b8](https://github.com/Msgaihede/mtg-grimoire/commit/3d237b8829aedf9d7a6faec30b826e7a5720f60a))
* **decks:** say Theory + Actual, and drop the one-list deck badge ([5262968](https://github.com/Msgaihede/mtg-grimoire/commit/5262968a44ab38c85c7002ebb90bec11cf983808)), closes [#357](https://github.com/Msgaihede/mtg-grimoire/issues/357)
* **decks:** stop calling every theory card short of copies ([260067f](https://github.com/Msgaihede/mtg-grimoire/commit/260067f1354990a13d307ead3ed95844e38861a0))
* **decks:** stop calling every theory card short of copies ([25ebef2](https://github.com/Msgaihede/mtg-grimoire/commit/25ebef2f3690738036181e812d6e46ea4fb2c8a1)), closes [#354](https://github.com/Msgaihede/mtg-grimoire/issues/354)
* **dnd:** keep a folder's drop mark while its name is being edited ([2834b41](https://github.com/Msgaihede/mtg-grimoire/commit/2834b4120c73ab5a29e67eeb3b3158e01ce00187))
* **dnd:** make the drop marks quiet, aligned and see-through ([78ba560](https://github.com/Msgaihede/mtg-grimoire/commit/78ba560b666968481e85ccbd025e9af97da31e58))
* **dnd:** make the drop marks quiet, aligned and see-through ([6866719](https://github.com/Msgaihede/mtg-grimoire/commit/686671996b5031906ced53f2b222862877b008ee))
* **images:** ask again for a card picture that never answers ([287f477](https://github.com/Msgaihede/mtg-grimoire/commit/287f47733b74d5bfdd80adbb8c6cc7939becfb70))
* **images:** ask again for a card picture that never answers ([2b0049a](https://github.com/Msgaihede/mtg-grimoire/commit/2b0049a239d919d0c6eca5d8c5938a9d255cbb81))
* **search:** let the results wall grow and the page scroll it ([2c74f89](https://github.com/Msgaihede/mtg-grimoire/commit/2c74f89cfc50ede6f409c35cf2edb9e3813922f9))
* **shortcuts:** a range is declared, not inferred from a chord count ([3116e47](https://github.com/Msgaihede/mtg-grimoire/commit/3116e47b72924e21317551d352755f9b0ceae6f4))
* **shortcuts:** the final review's six, and a caret that had nowhere to go ([59a14ae](https://github.com/Msgaihede/mtg-grimoire/commit/59a14ae9e7824730c376efc950425a3eed85637e))
* **ui:** let a dropdown's own list scroll without closing the panel ([253d7ef](https://github.com/Msgaihede/mtg-grimoire/commit/253d7efb059f89467a77a73d22a0ae94ca1107cc))
* **ui:** let a dropdown's own list scroll without closing the panel ([ae3e355](https://github.com/Msgaihede/mtg-grimoire/commit/ae3e35596ca4a18bc1031368e01c75ec9ae2ce2d)), closes [#335](https://github.com/Msgaihede/mtg-grimoire/issues/335)
* **ui:** only draw a focus outline when the keyboard moved the caret ([908df30](https://github.com/Msgaihede/mtg-grimoire/commit/908df3084f5b6671440365198764735e12262a02))
* **ui:** only draw a focus outline when the keyboard moved the caret ([18ebb17](https://github.com/Msgaihede/mtg-grimoire/commit/18ebb172d0a73390912b94634d5db69f8a5740db))
* **web:** count both merges' new commands in the route drift test ([e7c94c1](https://github.com/Msgaihede/mtg-grimoire/commit/e7c94c1d0feb5275d164ee2792b1423176084033))
* **wishlist:** OptimizeWishlistDialog takes Dialog's size prop ([d15e083](https://github.com/Msgaihede/mtg-grimoire/commit/d15e083f0ecc15d4147b158e9a210507ef80c651))

## [0.19.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.18.0...v0.19.0) (2026-09-01)


### Features

* add an "up one level" tile to all three folder walls ([9553fe1](https://github.com/Msgaihede/mtg-grimoire/commit/9553fe1625e41a289e9e6af62329555e0e8188db))
* add an "up one level" tile to all three folder walls ([86f4805](https://github.com/Msgaihede/mtg-grimoire/commit/86f4805db7c508bb31661b2b80d6dec62d57f5b4)), closes [#283](https://github.com/Msgaihede/mtg-grimoire/issues/283)
* add quantity steppers to the collection and wishlist card views ([fce592e](https://github.com/Msgaihede/mtg-grimoire/commit/fce592e5939054a6c496b07cb1ef1aa31e58cfa1))
* add quantity steppers to the collection and wishlist card views ([a137ced](https://github.com/Msgaihede/mtg-grimoire/commit/a137cedc716dcce15423328d5c8a0aee2790ad22)), closes [#284](https://github.com/Msgaihede/mtg-grimoire/issues/284)
* **decks:** clear a whole live or theory list from Deck settings ([20b744d](https://github.com/Msgaihede/mtg-grimoire/commit/20b744d1b36f60e1a881ecf1e887a18839ad8088))
* **decks:** clear a whole live or theory list from Deck settings ([55520cd](https://github.com/Msgaihede/mtg-grimoire/commit/55520cd9854b4a1518024b51cf1159cdf9f0d844)), closes [#281](https://github.com/Msgaihede/mtg-grimoire/issues/281)
* **decks:** new decks default to the folder the reader is standing in ([e245df9](https://github.com/Msgaihede/mtg-grimoire/commit/e245df93ae227a9a0626ae4f8867b8a2090179af))
* **decks:** new decks default to the folder the reader is standing in ([aa40942](https://github.com/Msgaihede/mtg-grimoire/commit/aa40942b9e47f30e46261a9e9a78ee8817bd69b8)), closes [#332](https://github.com/Msgaihede/mtg-grimoire/issues/332)


### Bug Fixes

* **collection:** name the printing in a wall stepper, not just the card ([4aefbc1](https://github.com/Msgaihede/mtg-grimoire/commit/4aefbc13182909cbb1f1c040ca12e831334f9bd8))
* **decks:** switching the theory list off no longer blanks the window ([d14af80](https://github.com/Msgaihede/mtg-grimoire/commit/d14af80b1805188ff8722e2d3bb16a8bb231b199))
* **decks:** withdraw the theory clear question when the plan goes ([5c5d800](https://github.com/Msgaihede/mtg-grimoire/commit/5c5d800ae9d4c96d732f5205cafbd71a8c3b99cd))
* **dnd:** a source with its own sensors no longer erases the manager's ([0ed74b4](https://github.com/Msgaihede/mtg-grimoire/commit/0ed74b47c5643f43f0c20c530cc550717ee91550))
* **dnd:** a source with its own sensors no longer erases the manager's ([78b1ded](https://github.com/Msgaihede/mtg-grimoire/commit/78b1ded3ca3ac4ec9ad0c1f6f47d1c1880bab991)), closes [#331](https://github.com/Msgaihede/mtg-grimoire/issues/331)

## [0.18.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.17.0...v0.18.0) (2026-09-01)


### ⚠ BREAKING CHANGES

* **decks:** a cover is a card's art, and custom covers are removed

### Features

* **android:** a fourth InstallKind, because the store owns the update ([276a86b](https://github.com/Msgaihede/mtg-grimoire/commit/276a86ba6cb894ab8621e582db506fa28b6bffd2))
* **android:** a picked file is a content:// URI, and Rust opens it ([3595559](https://github.com/Msgaihede/mtg-grimoire/commit/3595559f48a5d67a6d62548d6308a3c0d9ab88ff))
* **android:** capabilities split by platform, and the mobile one is narrower ([b118754](https://github.com/Msgaihede/mtg-grimoire/commit/b118754c24356691e605db32a4af4b1bc4568dff))
* **android:** the crate compiles for aarch64-linux-android ([af48bac](https://github.com/Msgaihede/mtg-grimoire/commit/af48bac6c292e766f34dd6d4fb82190b324608bb))
* **android:** the Gradle project, the bundle config and the ignore rules ([7d42c7e](https://github.com/Msgaihede/mtg-grimoire/commit/7d42c7e977e558009103c6af5bc9ff7c0048d5e8))
* **android:** the page knows it is on a phone, and hides two desktop surfaces ([672bff0](https://github.com/Msgaihede/mtg-grimoire/commit/672bff0e57bc635f393ecaea917f06319b8ac4ab))
* **core:** a browser Core backed by the database Worker ([3598528](https://github.com/Msgaihede/mtg-grimoire/commit/3598528ad2190a8874291b30663fb78825ad81d9))
* **core:** one interface between the frontend and whatever answers its commands ([fef1b2e](https://github.com/Msgaihede/mtg-grimoire/commit/fef1b2e1d0e8a7bf38abcdef776635c7ec7d1dea))
* **core:** the crate learns wasm32-unknown-unknown ([1fedb4a](https://github.com/Msgaihede/mtg-grimoire/commit/1fedb4a504f2f449f223be370352b5963a6a5e3e))
* **db:** catch a transaction that writes to both databases ([406ae8e](https://github.com/Msgaihede/mtg-grimoire/commit/406ae8e4240362e956025bb082b8ed0adc2703ae))
* **db:** open the PAIR on OPFS, and report the journal instead of assuming it ([1542061](https://github.com/Msgaihede/mtg-grimoire/commit/15420617a1bd88100eb38547d564225325882a1e))
* **db:** open the user file and attach the corpus, with the same pragmas on both ([6d81580](https://github.com/Msgaihede/mtg-grimoire/commit/6d81580d6190e0ea2908ce17555aab94ecc55fcb))
* **db:** the app opens user.db and corpus.db, and every corpus statement says so ([b0a1d50](https://github.com/Msgaihede/mtg-grimoire/commit/b0a1d50ef11bf25b49e60b19e09c4b727fd60411))
* **decks:** a cover is a card's art, and custom covers are removed ([b038819](https://github.com/Msgaihede/mtg-grimoire/commit/b0388193b25d654394aaa0aefcc1c6d12f94c320))
* **decks:** a trip to the Collection no longer shuts the open deck ([874aa51](https://github.com/Msgaihede/mtg-grimoire/commit/874aa5105fe703e3630d31d584e3aef920080e64))
* **decks:** a trip to the Collection no longer shuts the open deck ([dc6b708](https://github.com/Msgaihede/mtg-grimoire/commit/dc6b708ada56f1dacd22283ee011dd40c85787a9)), closes [#162](https://github.com/Msgaihede/mtg-grimoire/issues/162)
* **decks:** Commander brackets — a manual override, current rules, and combo data ([4350447](https://github.com/Msgaihede/mtg-grimoire/commit/43504477628d8c2bf0f6aeaa85339789fb00c7ad))
* **decks:** Commander brackets — a manual override, current rules, and combo data ([21c1be7](https://github.com/Msgaihede/mtg-grimoire/commit/21c1be73386995b77e65743822b25016a1694afa))
* **dnd:** the count chip is the app's, drawn off the manager ([7652db5](https://github.com/Msgaihede/mtg-grimoire/commit/7652db58a63acf84fd588ea5bf5c588171ba3499))
* **dnd:** the drop-target effect, written once ([1bf0fbe](https://github.com/Msgaihede/mtg-grimoire/commit/1bf0fbe7246fe08c14ce533295b91c0da865871a))
* **feed:** a chunk decoder that sniffs gzip from the bytes ([c1e07ff](https://github.com/Msgaihede/mtg-grimoire/commit/c1e07ffd3e650f365efaf97db052fb4f09c42c5b))
* **feed:** frame JSON array elements by brace depth, with the buffer asserted ([3ba8a88](https://github.com/Msgaihede/mtg-grimoire/commit/3ba8a88ac07d877aafcaf8693d93163efd610ff0))
* **feed:** JSONL line framing that survives chunk boundaries ([f5602b9](https://github.com/Msgaihede/mtg-grimoire/commit/f5602b96e41361d652d9fb9be4812586de0b326f))
* **feed:** the framers refuse a stream that never completes a record ([51d2145](https://github.com/Msgaihede/mtg-grimoire/commit/51d21456f731250dd3a89b65e6f1c4f0bdcd28dc))
* **marketplace:** the price feeds read from a pushed stream too ([dd42b0d](https://github.com/Msgaihede/mtg-grimoire/commit/dd42b0d05377aab33a4dacc98c7b8fd51f99dcef))
* **mirror:** the renderer moves off the filesystem so web and Android can zip it ([410c544](https://github.com/Msgaihede/mtg-grimoire/commit/410c544b6eede5a99c84be96826de13d31910d8b))
* **mobile:** 9b wave one — the nav module, Settings' two facts, and a 44px touch floor ([51601b2](https://github.com/Msgaihede/mtg-grimoire/commit/51601b29ad6f7dfbb011b5eb14a16520c83a6ad4))
* **mobile:** 9b wave two — the bottom tab bar, and the deck search opens over the deck ([39c065e](https://github.com/Msgaihede/mtg-grimoire/commit/39c065e49735ef8c9bcc21ad226fb4b677bc4510))
* **mobile:** four design rounds, twelve options on the real components at 390x844 ([f419987](https://github.com/Msgaihede/mtg-grimoire/commit/f419987d5824e4f02386a8ce581084d0b75b6249))
* **mobile:** state the width each target promises, and pin desktop's against Rust ([fc72b95](https://github.com/Msgaihede/mtg-grimoire/commit/fc72b959641794dfdc1a86cb5e61d94da26d6d2e))
* **mobile:** the filter tray becomes a sheet on a phone ([544cf9c](https://github.com/Msgaihede/mtg-grimoire/commit/544cf9cbf97472f8bf9914395fa657f0268607ec))
* **mobile:** the filter tray becomes a sheet on a phone ([4c6b851](https://github.com/Msgaihede/mtg-grimoire/commit/4c6b85190ab39151befb3342effcafe205dfab08))
* **mobile:** the phone states which filters are on, and lets each be undone ([150d094](https://github.com/Msgaihede/mtg-grimoire/commit/150d094adbebace15ee41b2c750347698110276a))
* **mobile:** the phone states which filters are on, and lets each be undone ([c3061aa](https://github.com/Msgaihede/mtg-grimoire/commit/c3061aaaf2d47a5d6b41ee0a6c10423b06cc3a0d))
* **mobile:** the phone's filter bar is a 44px strip, and the wall gets 337px back ([9ba29c0](https://github.com/Msgaihede/mtg-grimoire/commit/9ba29c02475c340cd5605cc8ef158213692b0984))
* **mobile:** the phone's filter bar is a 44px strip, and the wall gets 337px back ([fce971c](https://github.com/Msgaihede/mtg-grimoire/commit/fce971cfc4e2483d3af7c964e3e02ef20ca989f6))
* **mobile:** the ribbon sheds its title, and the phone's wall draws two columns ([3c42cc2](https://github.com/Msgaihede/mtg-grimoire/commit/3c42cc2864f5a92fb2647d9c68b7db457f7f02ca))
* **mobile:** the shell draws a tab bar instead of a rail below the phone width ([9033f26](https://github.com/Msgaihede/mtg-grimoire/commit/9033f26096037b7af90328b14388b740d91e322f))
* **pwa:** a feed over 5 MB says what it costs before it starts ([09d0b6a](https://github.com/Msgaihede/mtg-grimoire/commit/09d0b6ad2a2744c5f836aa9d65507cda22276dea))
* **pwa:** a waiting build says so, and takes over only when asked ([931126c](https://github.com/Msgaihede/mtg-grimoire/commit/931126c1e4e355cab03125155657487076ba84fb))
* **pwa:** an empty database says whether it was ever full ([ca00b41](https://github.com/Msgaihede/mtg-grimoire/commit/ca00b4101fd4b492fa4ea90b86744a5f933473e1))
* **pwa:** install, and persistence asked once and written down ([775f3ff](https://github.com/Msgaihede/mtg-grimoire/commit/775f3ff3152811f5d158533e5bb2c74a1c03fea2))
* **pwa:** the image cache is 256 MB LRU, and the reader can raise it to 1 GB ([f9fabec](https://github.com/Msgaihede/mtg-grimoire/commit/f9fabeceeba47f4564459f34dd09b49771e15029))
* **pwa:** the service worker, its decisions under test and its plumbing named ([7a3f640](https://github.com/Msgaihede/mtg-grimoire/commit/7a3f6403fc3b5867edde959cd663c4d5af9c835b))
* **pwa:** the web build target, its manifest and its icons ([26fff7e](https://github.com/Msgaihede/mtg-grimoire/commit/26fff7e337b787daf35573760cfc6607d443937b))
* **relay:** a pairing rendezvous, and a /pair page that reads the fragment ([71f877f](https://github.com/Msgaihede/mtg-grimoire/commit/71f877f610dbb67f8676a4a0dd99da9be6e2b1ee))
* **relay:** both doors count devices, /claim rebinds, and a 403 is not always the cap ([9f4d97a](https://github.com/Msgaihede/mtg-grimoire/commit/9f4d97aafa664cb695233cc8d07481ac84a94e71))
* **relay:** hibernatable websocket upgrade and push fan-out ([80bc14f](https://github.com/Msgaihede/mtg-grimoire/commit/80bc14f5f27e6966e4e33cb514e7a7f980ffcf97))
* **relay:** the device roll, and the five-device cap it answers ([7d03e66](https://github.com/Msgaihede/mtg-grimoire/commit/7d03e663ad46eb3ef4411cdeffc47e69687f5b1e))
* **relay:** the fan-out decision as pure functions ([8b57177](https://github.com/Msgaihede/mtg-grimoire/commit/8b57177c666476313056477674a54b46d3b94c3a))
* **schema:** split a single mtg.db into user.db and corpus.db ([5e70a42](https://github.com/Msgaihede/mtg-grimoire/commit/5e70a425c0df145c8ae70ce232808c407e4ccfae))
* **settings:** the pairing panel, and the sentence a removal owes ([a31e602](https://github.com/Msgaihede/mtg-grimoire/commit/a31e602ca5eef53e9f8b56a01a0cdc9e848d4f95))
* **sync:** 7.3's rules as a pure, order-independent fold ([6511721](https://github.com/Msgaihede/mtg-grimoire/commit/651172168351a0c050ecd0342b35597a7a697fce))
* **sync:** a device name reaches the group it belongs to ([76cd969](https://github.com/Msgaihede/mtg-grimoire/commit/76cd969a230b75b5dd8e863718b3f8ba61e4877e))
* **sync:** a device names itself after the machine it is ([dc4fbc4](https://github.com/Msgaihede/mtg-grimoire/commit/dc4fbc47f21b196ccb35b01c006259ee9a483bf7))
* **sync:** a join publishes the roster, so a paired device is not evicted later ([3a66ccf](https://github.com/Msgaihede/mtg-grimoire/commit/3a66ccf36546dd777f275f09584f9bacb0934297))
* **sync:** a joining device is handed the whole collection ([9426544](https://github.com/Msgaihede/mtg-grimoire/commit/94265442bc6d18a0f01c45c30f30feee97f7a732))
* **sync:** a QR scanner, camera to code ([055d4f7](https://github.com/Msgaihede/mtg-grimoire/commit/055d4f7d9a154006d117b2d8f62da60678606730))
* **sync:** a removal that commits only after the relay accepts it ([f87e590](https://github.com/Msgaihede/mtg-grimoire/commit/f87e590013da32949ce964aff023905ead130980))
* **sync:** a rendezvous address, and a code that survives being a URL ([dfbd54e](https://github.com/Msgaihede/mtg-grimoire/commit/dfbd54ee5b91ba931b1247b9ad0114973b2487e5))
* **sync:** apply a merged result, resolving identity by grain then uid ([46a5fdf](https://github.com/Msgaihede/mtg-grimoire/commit/46a5fdf896411aca0fdfe3b7f95900ff85f3ad52))
* **sync:** capture every local write as an op, from SQLite triggers ([73d62a6](https://github.com/Msgaihede/mtg-grimoire/commit/73d62a6b73d68524087e896f793ca0178c1ee05b))
* **sync:** emit sync:applied from the manual press, gate the socket on Android, and add a live-state read ([7ee8587](https://github.com/Msgaihede/mtg-grimoire/commit/7ee8587ef46feb48c133cda32f1b3680b57c938a))
* **sync:** five commands - the relay address, one round trip, and the review queue ([d0901a2](https://github.com/Msgaihede/mtg-grimoire/commit/d0901a2dfe9f2675d5780e2c22640197edbe38bd))
* **sync:** grant the camera, and let a scanned link open the app ([4334f73](https://github.com/Msgaihede/mtg-grimoire/commit/4334f7365a31c5ee8e9d4d76e339dd6c6dbdd8e5))
* **sync:** group-wide membership, and a removal that reaches every device ([7af3a1a](https://github.com/Msgaihede/mtg-grimoire/commit/7af3a1a9ba3b64c50189cec2bddc2966dea16380))
* **sync:** leave a group, and five devices to an account ([3625ad2](https://github.com/Msgaihede/mtg-grimoire/commit/3625ad2a824055f236cb17d6c0ac7d6cabd50a07))
* **sync:** leave a group, and refuse a sixth device ([25a942b](https://github.com/Msgaihede/mtg-grimoire/commit/25a942b5586040079344b0029e687325f9057764))
* **sync:** leave the group, and say what a re-claim costs before it is pressed ([bdf7839](https://github.com/Msgaihede/mtg-grimoire/commit/bdf78390fe4b498a43980d61dd6b347dff723259))
* **sync:** one code, one screen to compare, and a Scan button ([24ebf3f](https://github.com/Msgaihede/mtg-grimoire/commit/24ebf3f6a88a9775960cadd654e163f4ca608c94))
* **sync:** pair from one side, and a QR that opens something ([cf3d798](https://github.com/Msgaihede/mtg-grimoire/commit/cf3d7985b860310dbafebe562a941b7fa43a0773))
* **sync:** pair from one side, with the relay carrying both answers ([f7b3c7e](https://github.com/Msgaihede/mtg-grimoire/commit/f7b3c7eeb839ec7701f890e2eaf3cb5d56837d0b))
* **sync:** pairing stops carrying the refresh secret ([3f7bbeb](https://github.com/Msgaihede/mtg-grimoire/commit/3f7bbeb89094feee85bd3ec9eb8813c5eee4ac82))
* **sync:** plan a rotation, commit it, adopt one, or leave the group ([9f004aa](https://github.com/Msgaihede/mtg-grimoire/commit/9f004aa13de2cd4566524be754d11e68a2189911))
* **sync:** push, pull and ack over HTTP, and why not a WebSocket ([f81bfdc](https://github.com/Msgaihede/mtg-grimoire/commit/f81bfdc07f388ba7d07f7a3b0a77a58371f019f0))
* **sync:** sync_pair's three protocol layers compile for wasm ([11e937e](https://github.com/Msgaihede/mtg-grimoire/commit/11e937e3e9df84a6e33ff30bcdb0a4c00e87ecd3))
* **sync:** the device identity, the group, and revocation that actually rotates ([b26ec49](https://github.com/Msgaihede/mtg-grimoire/commit/b26ec49e102c5b9fbd5476829aa5081f4bf9a731))
* **sync:** the envelope, and what the relay is allowed to see ([67f9b5d](https://github.com/Msgaihede/mtg-grimoire/commit/67f9b5da9d791b2ee071d3fce4ff6b83366a9eea))
* **sync:** the group's relay key, and the crypto that derives and rewraps it ([86583a5](https://github.com/Msgaihede/mtg-grimoire/commit/86583a5c3720592a0170bc8e0dce881a9e50bd89))
* **sync:** the hybrid logical clock, and why the device id comes last ([4ec8009](https://github.com/Msgaihede/mtg-grimoire/commit/4ec8009073403e0ecf68a3e926f4260b37e67a3b))
* **sync:** the live-sync scheduler as a pure state machine ([bf6dd87](https://github.com/Msgaihede/mtg-grimoire/commit/bf6dd87cf5ba4b051aaaa6d73794913e9c0529ae))
* **sync:** the pairing cryptography - X25519, HKDF, and the six digits ([4ecf956](https://github.com/Msgaihede/mtg-grimoire/commit/4ecf956c6586143ad8fc62b2b25482d48db2f6a4))
* **sync:** the pairing invite as a typed code and as a matrix ([b5a2128](https://github.com/Msgaihede/mtg-grimoire/commit/b5a212822ede4e88bcbb2db6bdc63cb4b8f45580))
* **sync:** the pairing IPC surface loses two commands and gains a poll ([ff510ed](https://github.com/Msgaihede/mtg-grimoire/commit/ff510edf5ac38245cd0bba66e7ee4189e25c417c))
* **sync:** the pairing state machine and its nine commands ([f3578b7](https://github.com/Msgaihede/mtg-grimoire/commit/f3578b7bc331b2a2234a752f2d6ce9dcab7be3e5))
* **sync:** the panel reads entitled, and a paired device can reach its first sync ([ecd716d](https://github.com/Msgaihede/mtg-grimoire/commit/ecd716d2b416876246e7516d09f0630381c3fc97))
* **sync:** the real Patreon OAuth client id ([a0eb0c6](https://github.com/Msgaihede/mtg-grimoire/commit/a0eb0c6fb7720d6b98b900838be796b88c3af0cd))
* **sync:** the relay address, one press, and the queue of sentences ([d657b0a](https://github.com/Msgaihede/mtg-grimoire/commit/d657b0a0973271c2d0d7155c28f016bfc6ff7767))
* **sync:** the relay socket and its connection manager ([30346fe](https://github.com/Msgaihede/mtg-grimoire/commit/30346feb1eb290ef768976d828d78e7955706e9c))
* **sync:** the relay, with its compaction and ordering as testable functions ([cb8b057](https://github.com/Msgaihede/mtg-grimoire/commit/cb8b05744efbeca092a92194c3ed01b71f955a6c))
* **sync:** the relay's entitlement layer, pure halves first ([e5ff435](https://github.com/Msgaihede/mtg-grimoire/commit/e5ff43550cfa94eb7623db10a6bfa1e89fded341))
* **sync:** the relay's group door, /rotate and /keys ([9bfa35f](https://github.com/Msgaihede/mtg-grimoire/commit/9bfa35f4cc4929f383a4d38b2af0e5de870feebc))
* **sync:** the rendezvous client, and a join that is published or owed ([5e53b47](https://github.com/Msgaihede/mtg-grimoire/commit/5e53b47c6bb0151987a5a8494d7511bfcaf78ca3))
* **sync:** user schema v28 - the three tables a paired device remembers ([e26f60b](https://github.com/Msgaihede/mtg-grimoire/commit/e26f60b72939ff023673af1e6616b09f2eeb17b6))
* **sync:** user schema v29 - a name every device agrees on, and the op log ([ef07fd7](https://github.com/Msgaihede/mtg-grimoire/commit/ef07fd7c972729315cedf657292b75b3776fe420))
* **sync:** wake on commit, and a bounded push on exit ([725286c](https://github.com/Msgaihede/mtg-grimoire/commit/725286ca5de052f34c94e9a8b842a8d267d1cdc7))
* **sync:** wire the hosted relay, and gate Settings on a membership ([86a9b8e](https://github.com/Msgaihede/mtg-grimoire/commit/86a9b8ec1d8e5ba692c09ad28cb6b89ea53af43f))
* **ui:** a device-sync indicator in the ribbon ([37cef64](https://github.com/Msgaihede/mtg-grimoire/commit/37cef64a61ba14f79c61d5710e7e54b49eedcab7))
* **ui:** say so in Settings when the relay socket is down ([ec74489](https://github.com/Msgaihede/mtg-grimoire/commit/ec7448982ef792073da837af5a7a7bfb31a3290b))
* **ui:** subscribe to sync:applied and sync:live ([0a03d19](https://github.com/Msgaihede/mtg-grimoire/commit/0a03d19d1204592674843bb4a0547ff0987b4fae))
* **web:** close the last two gaps — 114 of 154, and the other 40 are decisions ([185cdd1](https://github.com/Msgaihede/mtg-grimoire/commit/185cdd14f2b7ee47e453c6a6e9b99405925f9b8c))
* **web:** close the last two gaps — 114 of 154, and the other 40 are decisions ([1070ba1](https://github.com/Msgaihede/mtg-grimoire/commit/1070ba1f9c55c49b6bd4d5a5409fa7fc5d5be81f))
* **web:** import and export through the browser's own file dialogs ([985dcfc](https://github.com/Msgaihede/mtg-grimoire/commit/985dcfc3520f034242402273f81162517d695305))
* **web:** route the Collection destination — COMMANDS reaches 67 ([9f6e710](https://github.com/Msgaihede/mtg-grimoire/commit/9f6e7103aa43163dbe58f7ad83d4bc862c544daf))
* **web:** route the Collection destination — COMMANDS reaches 67 ([f5bbe26](https://github.com/Msgaihede/mtg-grimoire/commit/f5bbe265a2e46a76e9c5f46a24282ee2b8f38b2d))
* **web:** route the Decks read path — COMMANDS goes from 4 to 17 ([845f872](https://github.com/Msgaihede/mtg-grimoire/commit/845f8729d01264b294350fe4df1c6b61575a4807))
* **web:** route the Decks read path — COMMANDS goes from 4 to 17 ([ec830e4](https://github.com/Msgaihede/mtg-grimoire/commit/ec830e459e957310a4f6cc5ea6ed6dc8b60cd2f5))
* **web:** route the Decks write path — COMMANDS reaches 50, the deck cluster is done ([1b8b468](https://github.com/Msgaihede/mtg-grimoire/commit/1b8b4687af016949295459c420e81ff3c5d207a3))
* **web:** route the Decks write path — COMMANDS reaches 50, the deck cluster is done ([a6da791](https://github.com/Msgaihede/mtg-grimoire/commit/a6da791ec3161c304ed9f2564072c8d189d0cb41))
* **web:** route the Wishlist destination — COMMANDS reaches 81 ([9614ff2](https://github.com/Msgaihede/mtg-grimoire/commit/9614ff23c2da19cc032198f478e84f3f26af596f))
* **web:** Settings — COMMANDS reaches 111, and every destination is routed ([ae2e102](https://github.com/Msgaihede/mtg-grimoire/commit/ae2e10261f1dc9ba59627ee5d0caf54044a8d968))
* **web:** Settings — COMMANDS reaches 111, and every destination is routed ([1289082](https://github.com/Msgaihede/mtg-grimoire/commit/1289082616decca0da6c35169d22ea36795cebf8))
* **web:** the backup reaches web and Android as a zip ([8cb2e40](https://github.com/Msgaihede/mtg-grimoire/commit/8cb2e40920e1eb8c04b2d8da4c106d63cdd1f4bb))
* **web:** the backup reaches web and Android as a zip ([705dd96](https://github.com/Msgaihede/mtg-grimoire/commit/705dd960e25dfc207d241d9cd537bcc56275aeae))
* **web:** the cache clear works in a browser ([a933812](https://github.com/Msgaihede/mtg-grimoire/commit/a9338124783d730cb3b1ac2f1d8a22942d5a15e8))
* **web:** the cache clear works in a browser ([c4464dc](https://github.com/Msgaihede/mtg-grimoire/commit/c4464dc7d77cc136f6edad7905930c9b75119af9))
* **web:** the card pane — the reported bug is fixed, COMMANDS reaches 87 ([53ca997](https://github.com/Msgaihede/mtg-grimoire/commit/53ca997df937a16ef9753aab3144fea86e80e223))
* **web:** the card pane — the reported bug is fixed, COMMANDS reaches 87 ([96cad78](https://github.com/Msgaihede/mtg-grimoire/commit/96cad7862e83dd124d93b0235dabba658b40ef45))
* **web:** the first tab wins, and the second one says so ([ca5ee94](https://github.com/Msgaihede/mtg-grimoire/commit/ca5ee940e97d90152cd6b076632b164211ba498a))
* **web:** the page's four refresh commands reach the wasm exports ([01e8b7c](https://github.com/Msgaihede/mtg-grimoire/commit/01e8b7c64e471ba1450a50beaa9482ebf76bd029))
* **web:** the Tagger — ten of twelve, and the two left out are the two that download ([13fb74a](https://github.com/Msgaihede/mtg-grimoire/commit/13fb74a914887d0d045cbad5bb3957d807c53d86))
* **web:** the Tagger — ten of twelve, and the two left out are the two that download ([a7474a7](https://github.com/Msgaihede/mtg-grimoire/commit/a7474a7d9e7e6a99d6b419a917f8be4ab24cfcb5))
* **web:** the three optional feeds download in a browser ([653c48c](https://github.com/Msgaihede/mtg-grimoire/commit/653c48c12c16722fd8065b53640efab5cb88030f))
* **web:** the update check reaches a browser and a phone ([941ab0c](https://github.com/Msgaihede/mtg-grimoire/commit/941ab0cab05b36d65764203203fe5e58e07c727f))
* **web:** the update check runs in a browser and on a phone — check and notes, no download ([14a7499](https://github.com/Msgaihede/mtg-grimoire/commit/14a74992d0c65b86fa64886ef0de64fe5f6e72a8))
* **web:** the wasm entry points - OPFS, fetch, and a streaming ingest ([7329122](https://github.com/Msgaihede/mtg-grimoire/commit/732912210ee10b0496ea4a789b07bdfa9dd4e14e))
* **web:** three data clears, and the updater's reporting half ([a14a59f](https://github.com/Msgaihede/mtg-grimoire/commit/a14a59f71a93c6c4d1eabd34eb5885af93d083c0))
* **web:** three data clears, and the updater's reporting half ([58f3c85](https://github.com/Msgaihede/mtg-grimoire/commit/58f3c85a3dd181b30600819c85e3089afc1b83c4))


### Bug Fixes

* **android:** Auto Backup must not copy the collection to Google Drive ([04730c0](https://github.com/Msgaihede/mtg-grimoire/commit/04730c08c8686da0a549388e5817e38335851190))
* **android:** desktop.rs compiles for Android too, and imported a desktop-only module ([3bd1df9](https://github.com/Msgaihede/mtg-grimoire/commit/3bd1df937125310b7118890a9e38995b1d19179f))
* **android:** the MCP bridge must not open a socket on the phone ([a2a0c8c](https://github.com/Msgaihede/mtg-grimoire/commit/a2a0c8cb121077b7ee1d676f1d6a1986f8d4eb3d))
* **ci:** the wasm job needs clang 18, and `apt-get install clang` gave it 14 ([82174b2](https://github.com/Msgaihede/mtg-grimoire/commit/82174b29e934bb637e202d84178c7547d4dd8c57))
* **deps:** declare @dnd-kit/dom, which the code actually imports ([f2b3dc8](https://github.com/Msgaihede/mtg-grimoire/commit/f2b3dc8e3edae7eb3d25aa5ecfc902b839ca9166))
* **dnd:** an overlay wins the pointer, not the pointer's neighbourhood ([d4c6ef7](https://github.com/Msgaihede/mtg-grimoire/commit/d4c6ef7af897ee0f29bc964654057e0b054f4035))
* **dnd:** register a folder's entities now, not on dnd-kit's microtask ([0afbe30](https://github.com/Msgaihede/mtg-grimoire/commit/0afbe3003385ea7e8b88797d81aa4bbb17bff315))
* **dnd:** the drag fence is a mark on the document, not a :has() ([86299ad](https://github.com/Msgaihede/mtg-grimoire/commit/86299ad95344db12a2f488abb22ecbecc18a37de))
* **dnd:** the drag preview draws under the shipped CSP again ([5e8c356](https://github.com/Msgaihede/mtg-grimoire/commit/5e8c35676faa6b5e786f06cb5289859ccb2f11ee))
* **marketplace:** the feed budget was an unfailable check ([e90b4de](https://github.com/Msgaihede/mtg-grimoire/commit/e90b4debedf23fb4cc87d1c4ed77aeefc17ac9a0))
* **mobile:** the phone tile is 141, because the phone is 360 and not 390 ([15535fa](https://github.com/Msgaihede/mtg-grimoire/commit/15535fa59f4f740d3ec0ca60cc018de821d63374))
* **mobile:** the phone tile is 141, because the phone is 360 and not 390 ([8f158ec](https://github.com/Msgaihede/mtg-grimoire/commit/8f158ecbc6b1197565dbda68b1e9a3ded95e71a1))
* **mobile:** the visible viewport, the safe area, and one spelling of the coarse question ([13920b0](https://github.com/Msgaihede/mtg-grimoire/commit/13920b0cd5d1dc3935cc3d10a7b839ab8eb65b2f))
* **pwa:** serialise the image ledger, which was losing ~9 of every 10 writes ([3cd635f](https://github.com/Msgaihede/mtg-grimoire/commit/3cd635fb554d8c244a18f04991bf6d5278d52b1d))
* **pwa:** serialise the image ledger, which was losing ~9 of every 10 writes ([56261bb](https://github.com/Msgaihede/mtg-grimoire/commit/56261bb425cfb453bdc7c4cd589a764f2fea405e))
* **pwa:** the eviction screen is the one a web reader actually lands on ([ff2fd54](https://github.com/Msgaihede/mtg-grimoire/commit/ff2fd545a282f09868c86693da1d04fe22826ef1))
* **pwa:** the shell registers before the corpus, and one missing ignoreVary ([9a04089](https://github.com/Msgaihede/mtg-grimoire/commit/9a040890ddd08b00c6f906e56ad8a6ed2ee25e31))
* **relay:** a claim from a device that is behind must not re-register the group ([6b7068a](https://github.com/Msgaihede/mtg-grimoire/commit/6b7068a6a3d66816e69830a25b8633290bdaee8e))
* **relay:** a re-run of schema.sql reverts the table it just created ([1885c64](https://github.com/Msgaihede/mtg-grimoire/commit/1885c647f3487c64ab10248e6fb3d876d6e6b52f))
* **storybook:** a poll past completion must not regress the joiner to idle ([eac5d82](https://github.com/Msgaihede/mtg-grimoire/commit/eac5d8226fb9720956473f35a2a9a4b375ed5183))
* **sync:** a converted database recorded no ops at all, silently ([9685f15](https://github.com/Msgaihede/mtg-grimoire/commit/9685f156a6db6331085b6ab7aa6887fc4319b01e))
* **sync:** a converted database recorded no ops at all, silently ([8d1d3b4](https://github.com/Msgaihede/mtg-grimoire/commit/8d1d3b4c77191492ac13c231c8ba77b0a531fb5a))
* **sync:** a new pairing must not read the last one's cached answer ([db5698a](https://github.com/Msgaihede/mtg-grimoire/commit/db5698a9060912c9fbca463925167eb554ee6f8a))
* **sync:** a pairing must never evict a device it never met ([9b998dc](https://github.com/Msgaihede/mtg-grimoire/commit/9b998dc68f91d47997091a416187b2bd6ac496dd))
* **sync:** a parent is a parent, and an edit that is not a move must not restate one ([d252a19](https://github.com/Msgaihede/mtg-grimoire/commit/d252a19f37961f185f0e3574ae8a4d3feecfebb8))
* **sync:** a resurrected row goes back where it was filed ([b1dfd43](https://github.com/Msgaihede/mtg-grimoire/commit/b1dfd43cbd8064bd2b3829fceb4dceba2d690824))
* **sync:** a resurrection is an event, or Looks fine never sticks ([9307bdd](https://github.com/Msgaihede/mtg-grimoire/commit/9307bdd08325d6deb21d415b649f49d6568b86e8))
* **sync:** a stalled stream stops at the block, and the whole page waits with it ([56ecf9f](https://github.com/Msgaihede/mtg-grimoire/commit/56ecf9fa218169b2b5e83d6a8c37bfdad4d071c8))
* **sync:** a table can have more than one grain, and three of them are partial ([97943a3](https://github.com/Msgaihede/mtg-grimoire/commit/97943a34c0b81cf30a356ee6a84dd7721d35ab43))
* **sync:** a write every device derives for itself must not be captured ([1762c90](https://github.com/Msgaihede/mtg-grimoire/commit/1762c90cd93b9aa33874f98260f366983c16bce7))
* **sync:** cap the exit checkpoint when the last push is stuck, not gone ([a16cdc4](https://github.com/Msgaihede/mtg-grimoire/commit/a16cdc41c0230be3e739598dc40769e123e51d94))
* **sync:** close the whole-branch review, and stop the docs lying ([612a01e](https://github.com/Msgaihede/mtg-grimoire/commit/612a01e24cf4763f84dc4592a47b3d12873ed020))
* **sync:** dedupe live-state events, back off after 4001, park on pause ([8acd196](https://github.com/Msgaihede/mtg-grimoire/commit/8acd196c70738a715a030d2c30ec71cd59455965))
* **sync:** drop removed devices from the roster and the duplicate relay-failure line ([baf52e6](https://github.com/Msgaihede/mtg-grimoire/commit/baf52e6ba83b36a2f8ffb8a55218868e01976ed1))
* **sync:** move the reconnect policy into schedule.rs, log what fails, unify tungstenite ([f539dd6](https://github.com/Msgaihede/mtg-grimoire/commit/f539dd654bd53e5a31cf200249a5c813f257008c))
* **sync:** name the reconnect in the key-check refusal, and document the migration ([b7e3911](https://github.com/Msgaihede/mtg-grimoire/commit/b7e39116eca20e11035478206c64f6e65741503e))
* **sync:** run a due round trip outside the socket, not only inside it ([e228238](https://github.com/Msgaihede/mtg-grimoire/commit/e2282381df7eab090cb7699bbd8d5297b2e980fb))
* **sync:** say why the camera handler could not be installed ([8e50513](https://github.com/Msgaihede/mtg-grimoire/commit/8e5051351181118a23daa6d6132eaa2c71221107))
* **sync:** show a poll failure, so an expired code is not silence ([1b2989f](https://github.com/Msgaihede/mtg-grimoire/commit/1b2989fff189095e33fb15d35878c036d0d21415))
* **sync:** sync once a pairing completes, and clear the code at the compare step ([cd7a79d](https://github.com/Msgaihede/mtg-grimoire/commit/cd7a79d5f2354cdd274e4beaec2698ef0936c13a))
* **sync:** the client tests flake because one reqwest::Client outlives what it connects to ([9e2f36f](https://github.com/Msgaihede/mtg-grimoire/commit/9e2f36f40814ba9a866fdd755df3b2417e7482f1))
* **sync:** the client tests flake because one reqwest::Client outlives what it connects to ([cf4b4e1](https://github.com/Msgaihede/mtg-grimoire/commit/cf4b4e10a2a695c37cbd32e4bfd7e18c36a06ab1))
* **sync:** the manifest fence pins the camera, and a flag nothing read goes ([4c33764](https://github.com/Msgaihede/mtg-grimoire/commit/4c3376485a94df7c1eb55773a58d39447bfca1e6))
* **sync:** the outbox decides, so a round trip stops re-arming itself ([2625197](https://github.com/Msgaihede/mtg-grimoire/commit/2625197abadb4ad9b42e58b4d4f5432f71668ee2))
* **sync:** the placeholder name is upgraded on installs that already exist ([99700c8](https://github.com/Msgaihede/mtg-grimoire/commit/99700c81ba73c9b3893fd527e639a060d40d5ac4))
* **sync:** the placeholder name is upgraded on installs that already exist ([827777f](https://github.com/Msgaihede/mtg-grimoire/commit/827777f4b77824f284102a1b63b7c3341292e754))
* **sync:** the rename test was racing, and the fixture was inventing the race ([385c85f](https://github.com/Msgaihede/mtg-grimoire/commit/385c85fddc8b0e8a6a5311e6b699296b9d637fb8))
* **sync:** the review wave minors - a11y, an http dev base, an event fence, five docs ([d0eb7f5](https://github.com/Msgaihede/mtg-grimoire/commit/d0eb7f54fd34f05a79dc13097c869c7a111540d8))
* **ui:** cover the off state, live-announce offline, floor the touch target ([ae54062](https://github.com/Msgaihede/mtg-grimoire/commit/ae54062e6a04a9da6623978242fddc14aa021533))
* **ui:** drop the unfailable unsubscribe smoke test ([c873749](https://github.com/Msgaihede/mtg-grimoire/commit/c873749cc842b641eaf8e1cd5ff1b3cd470347d7))
* **ui:** let a real sync:live transition always win over its seed ([e64eec5](https://github.com/Msgaihede/mtg-grimoire/commit/e64eec54b36c8fa0da1bad212afdbe8886a62bca))
* **ui:** refresh user data when a device sync applies ([16dc8ca](https://github.com/Msgaihede/mtg-grimoire/commit/16dc8ca4cf26c66fd03e7997f2fc624bc26d5f8e))
* **ui:** stub onSyncLive/syncLiveState in SettingsPage.test.tsx ([68b854f](https://github.com/Msgaihede/mtg-grimoire/commit/68b854fd060bd2ac4a7398f6d667708e3fa21359))
* **ui:** stub the four new sync commands in App.test.tsx and TagsPage.test.tsx ([40409c5](https://github.com/Msgaihede/mtg-grimoire/commit/40409c51b28e14267a06fd6b6aa40ec837470daf))
* **web:** deck covers and four other surfaces draw in a browser ([0414e30](https://github.com/Msgaihede/mtg-grimoire/commit/0414e30d33c33a71318d20e4c59a5b7a8ff5969e))
* **web:** deck covers and four other surfaces draw in a browser ([7689737](https://github.com/Msgaihede/mtg-grimoire/commit/7689737ef200e99174a75e972a5a3db4487cddb7))
* **web:** hide the Updates panel, and the poll behind it — driven on the phone ([f6dd055](https://github.com/Msgaihede/mtg-grimoire/commit/f6dd055e5e8eebc3b673431aacb3c03049a95ca2))
* **web:** hide the Updates panel, and the poll behind it — driven on the phone ([77becce](https://github.com/Msgaihede/mtg-grimoire/commit/77becce016543fa52c5399ae14f86cf7978ca621))
* **web:** make the browser build actually boot, and write down what it costs ([0a3a47c](https://github.com/Msgaihede/mtg-grimoire/commit/0a3a47cd2ce31241e237c47d7cd4bae318f60286))
* **web:** the browser owns the window frame, so draw no caption there ([d8f01e3](https://github.com/Msgaihede/mtg-grimoire/commit/d8f01e35c7f892894a5f18fd30d9edbea58f857e))
* **web:** the browser owns the window frame, so draw no caption there ([031876c](https://github.com/Msgaihede/mtg-grimoire/commit/031876c618ddc81d184b275fd8784c7adf212952))
* **web:** the card pane draws its picture in a browser ([6ae73ea](https://github.com/Msgaihede/mtg-grimoire/commit/6ae73ea88f88d724c6505cfe2fa30bc329fc98bc))
* **web:** the card pane draws its picture in a browser ([c023806](https://github.com/Msgaihede/mtg-grimoire/commit/c023806b90fc786b700a23cc6787567ae5b6d18d))
* **web:** the first run's dlmalloc panic was two wasm instances, not an out-of-memory ([2ace173](https://github.com/Msgaihede/mtg-grimoire/commit/2ace17354b8b6f967766615fd0cc4e3e700a817a))
* **web:** the one-tab guard fires, and the pool's refusal was real all along ([3266081](https://github.com/Msgaihede/mtg-grimoire/commit/326608118215908cf684cfd0fca132e02b3ff92b))
* **web:** the other four card walls draw art in a browser ([23bc2cc](https://github.com/Msgaihede/mtg-grimoire/commit/23bc2cc69ce82016506729985406c6f99445d0c9))
* **web:** the other four card walls draw art in a browser ([c07b498](https://github.com/Msgaihede/mtg-grimoire/commit/c07b49838abe99041a68b04462f9a31071369d8d))


### Performance Improvements

* **relay:** bound the pull read and compact only on an advancing ack ([5ae8a23](https://github.com/Msgaihede/mtg-grimoire/commit/5ae8a232b17fe7ca0adafaf0e881c31d6c155891))
* **sync:** ack only when this device's cursor actually advanced ([6c02bfa](https://github.com/Msgaihede/mtg-grimoire/commit/6c02bfaf38e452cb55b50ef38674ddd1e3e97c11))

## [0.17.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.16.0...v0.17.0) (2026-08-26)


### Features

* **card:** carry the finish a tile was opened as into the pane ([d43e6a4](https://github.com/Msgaihede/mtg-grimoire/commit/d43e6a44625fcb2c32df03afa76b5cce8652ddda))
* **cards:** give the art an edge for the chin to continue ([235535f](https://github.com/Msgaihede/mtg-grimoire/commit/235535ff9f06f069b8fda297907aee9ae08e3beb))
* **cards:** one card chin, for every surface that draws a card foot ([0c118d1](https://github.com/Msgaihede/mtg-grimoire/commit/0c118d1358b40402da56c6179ac8627ec8782ecf))
* **cards:** promote the chin's height into cardZoom ([1ec76fa](https://github.com/Msgaihede/mtg-grimoire/commit/1ec76fa199b541265c0bd104460af157319a160d))
* **collection,wishlist:** give the collection a Flatten, and move the folder controls where they belong ([30eb416](https://github.com/Msgaihede/mtg-grimoire/commit/30eb41671b6271979b00f612cb95210389c7a497))
* **collection,wishlist:** give the collection a Flatten, and move the folder controls where they belong ([156cfc3](https://github.com/Msgaihede/mtg-grimoire/commit/156cfc3792224ea868aa75bed45c7935837224bf))
* **collection,wishlist:** one filter row for every list of cards ([f4a7579](https://github.com/Msgaihede/mtg-grimoire/commit/f4a7579485de29a852a23cdd909fa45f6f0e2231))
* **collection,wishlist:** one filter row for every list of cards ([2e04f3f](https://github.com/Msgaihede/mtg-grimoire/commit/2e04f3f8166476ec6e78c76d1780b80df854654e))
* **collection,wishlist:** remember each page's Flatten switch across restarts ([44058d5](https://github.com/Msgaihede/mtg-grimoire/commit/44058d596d9b7c4861295da2aa7356dee3415586))
* **collection:** drag a wall tile into a folder, and stop art stealing the drag ([6d550a4](https://github.com/Msgaihede/mtg-grimoire/commit/6d550a4067b7085d730a193401c98668bf820c7d))
* **collection:** drag a wall tile into a folder, and stop art stealing the drag ([35fa06e](https://github.com/Msgaihede/mtg-grimoire/commit/35fa06e8e4a857820fb768b62044c59d94571baa))
* **collection:** the wall splits by finish, and quotes each one's price ([0cc1827](https://github.com/Msgaihede/mtg-grimoire/commit/0cc18270bffefb25240cb1968b6cd08c22bd0c07))
* **decks:** both deck views draw the shared chin ([9c2f340](https://github.com/Msgaihede/mtg-grimoire/commit/9c2f340e98bb65dbc68a076475a666a83de420b1))
* **decks:** Compare beside the switch, and Theory | Actual ([bef4b18](https://github.com/Msgaihede/mtg-grimoire/commit/bef4b185a4cbd6cddecf9cc75b7573aebed66809))
* **decks:** Compare beside the switch, and Theory | Actual ([2334685](https://github.com/Msgaihede/mtg-grimoire/commit/23346859b2b33550e3dabcebaddce67f6c829f83))
* **decks:** one filter row for both search tabs, and a title bar for the panel ([8401377](https://github.com/Msgaihede/mtg-grimoire/commit/8401377dac987ed064c022eab9a3beb69546838b))
* **decks:** one filter row for both search tabs, and a title bar for the panel ([c6d7b4a](https://github.com/Msgaihede/mtg-grimoire/commit/c6d7b4aea50b36691ec6c02ec5be1d386cdbfcd6))
* **decks:** the docked collection tab splits by finish, and rings the tile ([bba3aa3](https://github.com/Msgaihede/mtg-grimoire/commit/bba3aa3f0ec9f6c51fe3ad05237a04abc57c99ae))
* **decks:** the theory mark says how far the count is off ([5caf238](https://github.com/Msgaihede/mtg-grimoire/commit/5caf238ee34d1fddb822b4af7c61f7741ecda835))
* **decks:** the theory mark says how far the count is off ([6299629](https://github.com/Msgaihede/mtg-grimoire/commit/629962942e6714dbd2871fd8e2b45ef2a21f62ad)), closes [#212](https://github.com/Msgaihede/mtg-grimoire/issues/212)
* **decks:** zoom the gallery's tiles and folder cards ([bb9582a](https://github.com/Msgaihede/mtg-grimoire/commit/bb9582a0f8ecc7ce88554b88c1fc405eb20bf85c))
* **dropdown:** an optional search box, controlled or not ([e1aa659](https://github.com/Msgaihede/mtg-grimoire/commit/e1aa6595160d8bfd27bce3118dbb0e0c2c3bacd7))
* **dropdown:** measure a panel through a zero-size fixed frame ([24170eb](https://github.com/Msgaihede/mtg-grimoire/commit/24170eb3e217427b64727f8d367ae27a1838422f))
* **dropdown:** multi-select, and the workbench ([b342417](https://github.com/Msgaihede/mtg-grimoire/commit/b342417d789b0de2304d9e07cfe7a22c560763cf))
* **dropdown:** place a panel against the viewport ([5dba2a2](https://github.com/Msgaihede/mtg-grimoire/commit/5dba2a2b99b7c27813fa59b3a1520b4f624673f9))
* **dropdown:** the shell, and a single-select over it ([0b47bdb](https://github.com/Msgaihede/mtg-grimoire/commit/0b47bdba5aa9324bec0428c811e515057a2e5d70))
* **folders:** drag folders to reorder and nest them, in all three cabinets ([700874c](https://github.com/Msgaihede/mtg-grimoire/commit/700874c81076b9f46609bbc8fcee3a3e4f506db1))
* **folders:** drag folders to reorder and nest them, in all three cabinets ([7be1cc6](https://github.com/Msgaihede/mtg-grimoire/commit/7be1cc6d7a4b515208a86cc4c630805775457418))
* **search,tags,decks,card:** the catalogue walls quote a price ([95c8eb8](https://github.com/Msgaihede/mtg-grimoire/commit/95c8eb8658f70d21612f21832e8e352557844a72))
* **search:** CardGrid draws the shared chin, and gains three seams ([b7c1200](https://github.com/Msgaihede/mtg-grimoire/commit/b7c120017488e420e3c678875e9b54ef48714c08))
* **wishlist:** the chin quotes one copy, and the corner clears the card's name ([fa3608a](https://github.com/Msgaihede/mtg-grimoire/commit/fa3608ade63749a8d6034b8ae69ba8cbd635c964))


### Bug Fixes

* **build:** keep src/ out of the node project, which took main's CI red ([3d22402](https://github.com/Msgaihede/mtg-grimoire/commit/3d2240228d7939aa2a3034e2ad83c20f602dc510))
* **card:** hand the cabinet picker the whole folder list, not the reader's half ([c654910](https://github.com/Msgaihede/mtg-grimoire/commit/c65491043b83c912f46e5576e4066977dcc194c3))
* **cards:** make the chin ask the questions a caller can get silently wrong ([183676e](https://github.com/Msgaihede/mtg-grimoire/commit/183676e894d59bb6c800d4a1058977f5c38fefd8))
* **collection:** keep the breadcrumb through Flatten, as the wishlist does ([539c0d4](https://github.com/Msgaihede/mtg-grimoire/commit/539c0d4b37893464cb82e0c79e6bf8b18a7d400c))
* **collection:** stop the empty chip, and give the two folds one key function ([60f4685](https://github.com/Msgaihede/mtg-grimoire/commit/60f46853e674956bc6ad9cb567755182b2601ca3))
* **decks,collection,wishlist:** one outline per card, and two missing dates ([fda7da7](https://github.com/Msgaihede/mtg-grimoire/commit/fda7da7f7955fdbeeacfe9c91e4d060fb664ae03))
* **decks:** centre the collapsed rail's title with self-center, not text-center ([b441dda](https://github.com/Msgaihede/mtg-grimoire/commit/b441dda81dccb848d4fd6e5c21e5bb8eec8dfb7f))
* **decks:** centre the collapsed rail's title with self-center, not text-center ([533a652](https://github.com/Msgaihede/mtg-grimoire/commit/533a6527575bda3bad8bb8d6690dc8fed766b639))
* **decks:** draw the collapsed search rail as a column, not a boxed button ([f3c7188](https://github.com/Msgaihede/mtg-grimoire/commit/f3c718816d331ece8e81e2293c081c505af0ce58))
* **decks:** draw the collapsed search rail as a column, not a boxed button ([50eca5e](https://github.com/Msgaihede/mtg-grimoire/commit/50eca5e04253bc29f3d7e3d60c58bc58aea110a0))
* **decks:** the docked Collection tab says how old its prices are ([5f043aa](https://github.com/Msgaihede/mtg-grimoire/commit/5f043aa7cc197de956ad640383fa1a096eb7a12f))
* **decks:** the docked Collection tab says how old its prices are ([7080e32](https://github.com/Msgaihede/mtg-grimoire/commit/7080e32acd5f6b0f68a22b6e5763c1af339b1b47))
* **dropdown:** a new query lands the cursor on a row that can be pressed ([56cd267](https://github.com/Msgaihede/mtg-grimoire/commit/56cd2670e3b76a4077be1f2ce4ad429d26cc7d25))
* **dropdown:** add mutation tests for clamping logic ([02ce7cf](https://github.com/Msgaihede/mtg-grimoire/commit/02ce7cf85129843d81368caf5fffe079ab8bd2c3))
* **dropdown:** derive the cursor at render, so a reopen opens on the right row ([eeed0f9](https://github.com/Msgaihede/mtg-grimoire/commit/eeed0f93de4c59fb59d1c49e5974313e463291be))
* **dropdown:** fill centering, a stale index, ARIA wiring, and the scroll ([99030ad](https://github.com/Msgaihede/mtg-grimoire/commit/99030ad030e4ab9c9d7fc5bd1c3d92b808068f5a))
* **dropdown:** opening index against the list about to be drawn, and a disabled fallback row ([9c1e176](https://github.com/Msgaihede/mtg-grimoire/commit/9c1e1769585e042eea086eb3f42aa827e48e6979))
* **dropdown:** search box name, a real narrowed-list test, and type-ahead coverage ([0e07c95](https://github.com/Msgaihede/mtg-grimoire/commit/0e07c9505f28ec9d2cb817327679c3b34ae871b7))
* **search:** correct three prop docs, and let a wall place its own corner ([264cd5d](https://github.com/Msgaihede/mtg-grimoire/commit/264cd5d1e76be26e7ddefca44904af5352419aa3))
* **search:** put the row's own hairline back on the Filters button ([f64dd12](https://github.com/Msgaihede/mtg-grimoire/commit/f64dd1211312fe4dbec99ff30a4f474fdd3a2668))
* **search:** put the row's own hairline back on the Filters button ([92a7f48](https://github.com/Msgaihede/mtg-grimoire/commit/92a7f48a9050d2614b5dc33e6e4c624d8d00fcb3))
* **search:** quiet the Filters button until it has something to say ([dc96695](https://github.com/Msgaihede/mtg-grimoire/commit/dc966951f14ec57affa65d1656dedec32acc90ff))
* **wishlist:** price a wish at its own finish, and at the cheapest printing ([18b57a3](https://github.com/Msgaihede/mtg-grimoire/commit/18b57a377f6473a99cd843d63b06d43d80094bca))

## [0.16.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.15.0...v0.16.0) (2026-08-25)


### Features

* **mirror:** change detection, the debounced thread, and the wiring ([ca6622b](https://github.com/Msgaihede/mtg-grimoire/commit/ca6622b1ff91ef93d2b33bb9fd83c9bef170a208))
* **mirror:** the field registry, the layout, the reads, and the Settings panel ([106b807](https://github.com/Msgaihede/mtg-grimoire/commit/106b807622c9e4c03f2b388cccffd97d7584e5cf))
* **transfer:** the golden fence, the Rust card, and the mirror's naming rules ([caa681a](https://github.com/Msgaihede/mtg-grimoire/commit/caa681ab6d43cf66cb4d026dae0614eac34955cb))
* **transfer:** the Rust writer, the fold, and the mirror pass ([9ecf0e5](https://github.com/Msgaihede/mtg-grimoire/commit/9ecf0e559c1e3c5ee8488fd7b9e86a1629c0e5ae))


### Bug Fixes

* **mirror:** assert the file survived, not how many files there are ([6ffdb69](https://github.com/Msgaihede/mtg-grimoire/commit/6ffdb690976fa363bd1f11ba5d74a3e4e0b973da))
* **mirror:** guard the write path, and fence the field tables ([46a28d0](https://github.com/Msgaihede/mtg-grimoire/commit/46a28d0cba3a3b6cb7321f4d4f3190f0a33a1a96))
* **mirror:** the pass no longer blocks a search, and the cache no longer lies ([8f9b2fe](https://github.com/Msgaihede/mtg-grimoire/commit/8f9b2fe1d7502ec69b3f8f67d1420a51333c9f9b))
* **mirror:** three bugs the live pass found ([35230a0](https://github.com/Msgaihede/mtg-grimoire/commit/35230a0cbdf4403f48eac02182862ff3c428b9a3))

## [0.15.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.14.0...v0.15.0) (2026-08-24)


### Features

* **card:** nested folder targets on Add to Collection, and Move to folder ([6f1a04f](https://github.com/Msgaihede/mtg-grimoire/commit/6f1a04f44a0a0a95077103796602eb316d10f8d7)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **cards:** multi-select with Ctrl and Shift, carried by drag and drop ([9a0ca02](https://github.com/Msgaihede/mtg-grimoire/commit/9a0ca02682ec7baf7362baa9bbc8ff14e7f478e5))
* **cards:** multi-select with Ctrl and Shift, carried by drag and drop ([6130a49](https://github.com/Msgaihede/mtg-grimoire/commit/6130a496915685da14107816808a4854283a571c)), closes [#214](https://github.com/Msgaihede/mtg-grimoire/issues/214)
* **collection:** folder writes, the merge rule and the reconcile fix ([dc304ab](https://github.com/Msgaihede/mtg-grimoire/commit/dc304abac476ecadb0288d6d02e9ea5fcf09fcb3)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **collection:** nested folders for the collection (PR 2 of 4) ([4f9c6e6](https://github.com/Msgaihede/mtg-grimoire/commit/4f9c6e65161497110bc482586ccbc121a46b7ebc))
* **collection:** schema v24 adds the collection's folders ([159de2b](https://github.com/Msgaihede/mtg-grimoire/commit/159de2bb841851c5ff0c182f46eb7fbbf1d7174d)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **collection:** the folder tree on the collection page ([4e4c8cf](https://github.com/Msgaihede/mtg-grimoire/commit/4e4c8cfb6cbe2332f6d01c1834e4a6d84c394d05)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **collection:** the pinned Decks section and Recently removed ([f124510](https://github.com/Msgaihede/mtg-grimoire/commit/f124510fe1f62f8e4cd283bced5c821d64d8b880)), closes [#209](https://github.com/Msgaihede/mtg-grimoire/issues/209)
* **collection:** the seven folder commands ([5c0f339](https://github.com/Msgaihede/mtg-grimoire/commit/5c0f339e7f1b1e7d71a2ec8b928a4a4eca05b55b)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **collection:** the wire for filing a card into a deck ([79fec27](https://github.com/Msgaihede/mtg-grimoire/commit/79fec277ea13b3b7531aedc350268dde7cda354c)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **collection:** wire the two writes, and retire the Built flag from the client ([d37f0fe](https://github.com/Msgaihede/mtg-grimoire/commit/d37f0feb52ae51204e730fb39f37e77492b0ab28)), closes [#209](https://github.com/Msgaihede/mtg-grimoire/issues/209)
* **decks:** collection search in the deck builder (PR 4 of 4) ([019fd92](https://github.com/Msgaihede/mtg-grimoire/commit/019fd921e0e23d7a9756331716568b74b923b4f0))
* **decks:** collection_to_deck records its add and can name its pile ([75d8e74](https://github.com/Msgaihede/mtg-grimoire/commit/75d8e749a72582c215039611879b8a32f7c2a99d))
* **decks:** cutting a card returns its copies to Recently removed ([9beb19f](https://github.com/Msgaihede/mtg-grimoire/commit/9beb19f925fd526b14ba9994103f7f85cc302a21)), closes [#209](https://github.com/Msgaihede/mtg-grimoire/issues/209)
* **decks:** deck groups, Recently removed, and the end of the allocator (PR 3 of 4) ([4829520](https://github.com/Msgaihede/mtg-grimoire/commit/48295202154d6d4b214b6f10f7eeb54f20bfd6a2))
* **decks:** rebuild the deck editor header as three lines ([3e24a5b](https://github.com/Msgaihede/mtg-grimoire/commit/3e24a5bb20819b3bba419bf6060797c55418dc41))
* **decks:** rebuild the deck editor header as three lines ([a6a3e66](https://github.com/Msgaihede/mtg-grimoire/commit/a6a3e6673c95179874a87a7ec3dd88082796b7b8))
* **decks:** the collection search is the card search, over your binder ([ebe6e0e](https://github.com/Msgaihede/mtg-grimoire/commit/ebe6e0e9ccd876030ea3e5e79b3a612d65ab5437))
* **decks:** the collection search is the card search, over your binder ([8b6eff9](https://github.com/Msgaihede/mtg-grimoire/commit/8b6eff910b180c0216ece3298fc1ecafb87b5156))
* **decks:** the collection's folders become the physical ledger ([62a04b5](https://github.com/Msgaihede/mtg-grimoire/commit/62a04b575ea164f399d658e1112ca90e81185975)), closes [#209](https://github.com/Msgaihede/mtg-grimoire/issues/209)
* **decks:** two search tabs, and a mode for the cards you already own ([3b50181](https://github.com/Msgaihede/mtg-grimoire/commit/3b50181d475cbe5bca283709eced992b6fc233f3))
* **search:** redo the filter row as a bar, a tray and the search in words ([be6c0d8](https://github.com/Msgaihede/mtg-grimoire/commit/be6c0d80180e1ce4b0a8447a297f86876f197482))
* **search:** redo the filter row as a bar, a tray and the search in words ([a8e3b01](https://github.com/Msgaihede/mtg-grimoire/commit/a8e3b012414b4f8143034fe9fd22883293b637ea))
* **shell:** Escape closes the open deck, and climbs one folder ([9fe86fc](https://github.com/Msgaihede/mtg-grimoire/commit/9fe86fc096bedbed8365f742e007ae867b70c4a5))
* **shell:** Escape closes the open deck, and climbs one folder ([984cec9](https://github.com/Msgaihede/mtg-grimoire/commit/984cec92213254fe5caab7d91f48120417aca701))
* **shell:** reorder the sidebar, and give Decks and Collection their own icons ([39bb966](https://github.com/Msgaihede/mtg-grimoire/commit/39bb966980556f928eed7592c7d7ecb158b38609))
* **shell:** reorder the sidebar, and give Decks and Collection their own icons ([42548b4](https://github.com/Msgaihede/mtg-grimoire/commit/42548b435db39145533af5d24225c70088e5cae9))
* **storybook:** teach the fake the deck groups ([95f018d](https://github.com/Msgaihede/mtg-grimoire/commit/95f018d4ac81f63e898e1f4cb04f03c168344766)), closes [#209](https://github.com/Msgaihede/mtg-grimoire/issues/209)
* **storybook:** teach the fake the folder commands ([b2e5e6f](https://github.com/Msgaihede/mtg-grimoire/commit/b2e5e6f36280c2ed80473629c28b2a1f6a38c548)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **transfer:** export deck tags, so Archidekt round-trips ([cb22d81](https://github.com/Msgaihede/mtg-grimoire/commit/cb22d816e1ae03a8b566430616941441ba458992))
* **transfer:** export deck tags, so Archidekt round-trips ([83a590f](https://github.com/Msgaihede/mtg-grimoire/commit/83a590fb44938242ec2b582a30ae65607fac20e8))
* **transfer:** import a decklist into the deck and the collection at once ([5b1cbc2](https://github.com/Msgaihede/mtg-grimoire/commit/5b1cbc2548d3ecf4cffc793d6766106cc5b92a36)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **transfer:** import Archidekt tags, and let the reader pick which ([3974f95](https://github.com/Msgaihede/mtg-grimoire/commit/3974f95ee9158450354eabfafa8619b9171ccb2e))
* **transfer:** import Archidekt tags, and let the reader pick which ([aadfe9f](https://github.com/Msgaihede/mtg-grimoire/commit/aadfe9fe861b14f69cb1f53ef8c23853bdec04a7))


### Bug Fixes

* **collection:** drop the row the stepper empties, and close the review's findings ([3036e18](https://github.com/Msgaihede/mtg-grimoire/commit/3036e18f3942fb84814377c56eda3c76468eb2f3)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)
* **decks:** draw the variant switch as Live | Compare | Theory ([d3e4908](https://github.com/Msgaihede/mtg-grimoire/commit/d3e4908e669efe1c43a538ff5ebee599cd9de1cf))
* **decks:** draw the variant switch as Live | Compare | Theory ([f428bdc](https://github.com/Msgaihede/mtg-grimoire/commit/f428bdc8284caa071deddb418b32e77bf08cdf3f))
* **decks:** follow the scroll fix into the test and the docs ([f42d0e1](https://github.com/Msgaihede/mtg-grimoire/commit/f42d0e1903dcf6b9dc7e3a91db0ea8664dbbacdb))
* **decks:** follow the scroll fix into the test and the docs ([4317fe0](https://github.com/Msgaihede/mtg-grimoire/commit/4317fe085a3c2a11e0cbbf5acff9c21c242fc5cd))
* **decks:** glow the card an owned add landed, and widen what it invalidates ([3b1c8f7](https://github.com/Msgaihede/mtg-grimoire/commit/3b1c8f7b1738362c742779ea8138168e2cf44d89))
* **decks:** stop the split doubling a tradelist, and cut a swapped card correctly ([5316f5d](https://github.com/Msgaihede/mtg-grimoire/commit/5316f5da65d44a749e5004c954d6962bd1f7007f)), closes [#209](https://github.com/Msgaihede/mtg-grimoire/issues/209)
* **search:** name the pinned sort row Best match, not Default order ([f7247d0](https://github.com/Msgaihede/mtg-grimoire/commit/f7247d0cf6b9085e672df72e36e19781fe08543d))
* **search:** name the pinned sort row Best match, not Default order ([c66e221](https://github.com/Msgaihede/mtg-grimoire/commit/c66e221dfcb3f2520964c76e5605afaad6b6710c)), closes [#213](https://github.com/Msgaihede/mtg-grimoire/issues/213)
* **search:** the price track is gold only once the band is a filter ([30fe39a](https://github.com/Msgaihede/mtg-grimoire/commit/30fe39aea1a6ea9b0df09f026141c7c16d57943c))
* **search:** the price track is gold only once the band is a filter ([1e4f2ee](https://github.com/Msgaihede/mtg-grimoire/commit/1e4f2ee34b95a1fdba3c743764aafe78c9c61e80))
* **transfer:** widen the collection importer's fold to the full grain ([2c96043](https://github.com/Msgaihede/mtg-grimoire/commit/2c960435ae8b826f95f8e456bc3ea822b78c68d5)), closes [#215](https://github.com/Msgaihede/mtg-grimoire/issues/215)

## [0.14.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.13.0...v0.14.0) (2026-08-22)


### Features

* **brand:** give the app its own logo ([02451ca](https://github.com/Msgaihede/mtg-grimoire/commit/02451ca8be7d4ab662c572ee64a7709728d8b6a5))
* **cards:** answer a printing's meld relations ([df7eee6](https://github.com/Msgaihede/mtg-grimoire/commit/df7eee6010f45bd0cfed1489bd25a98ceb6b5708))
* **cards:** name the kind of foil a printing is ([f52fd73](https://github.com/Msgaihede/mtg-grimoire/commit/f52fd73c2d214e1a25ae61f7a4b0db52ca6ee9e9))
* **cards:** name the kind of foil a printing is ([dba930b](https://github.com/Msgaihede/mtg-grimoire/commit/dba930bf0865cd3fe1e7d7e6a07b5195ac61d1b8)), closes [#160](https://github.com/Msgaihede/mtg-grimoire/issues/160)
* **cards:** turn a sideways card, and reach a meld's other half ([b4cabda](https://github.com/Msgaihede/mtg-grimoire/commit/b4cabda733333a4904e0f7f9e7517dac3ccb3097))
* **cards:** turn a sideways card, and reach a meld's other half ([8e6a18a](https://github.com/Msgaihede/mtg-grimoire/commit/8e6a18ad9b2fdb41b8d81ca99da4a79d2cc997d6))
* **collection:** add the deck driven collection setting ([dfb1d77](https://github.com/Msgaihede/mtg-grimoire/commit/dfb1d77cdaf7d987ab8e04a652aade9621ad47fc)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** answer which decks a derived row's copies sit in ([4320213](https://github.com/Msgaihede/mtg-grimoire/commit/432021393a29b04af364cc472d412366c811d8f9)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** deck driven collection ([24b5570](https://github.com/Msgaihede/mtg-grimoire/commit/24b5570683acfc86bde5af51dd6e05adebed2742))
* **collection:** make the collection writes inert and say why ([74428c2](https://github.com/Msgaihede/mtg-grimoire/commit/74428c203f8fbccdf0866b6093fb86410b2f3c65)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** mirror the deck driven setting in TypeScript ([de90c9c](https://github.com/Msgaihede/mtg-grimoire/commit/de90c9c013dfd6fc7ad050a011b0aa0b91c56fcf)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** own the deck driven rule in one module ([08889bc](https://github.com/Msgaihede/mtg-grimoire/commit/08889bc73271c8644d8c93c125b2c6e245ef7d27)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** read the decks on the page, and fence the writes ([de021f7](https://github.com/Msgaihede/mtg-grimoire/commit/de021f7759af43be340312ef48394a5b5f0295bf)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** reshape the collection page for the derived mode ([ac6d069](https://github.com/Msgaihede/mtg-grimoire/commit/ac6d0694473939acb51f545bcbaf168b2db42e75)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **decks:** exclude rows from Compare, split the art difference out, and pin the wish ([26cbffb](https://github.com/Msgaihede/mtg-grimoire/commit/26cbffb3db88d581b2f8b8e5c96ee3aeeacf4224))
* **decks:** halve the gutter between stacks ([ad49939](https://github.com/Msgaihede/mtg-grimoire/commit/ad499397544acd08dc87cd963b510cb43c2ac9d3))
* **decks:** halve the gutter between stacks ([fecdad7](https://github.com/Msgaihede/mtg-grimoire/commit/fecdad707a45a3a58e2e34fd80be7c95883d2703))
* **decks:** let Compare exclude rows, split the art difference out, and pin the wish ([0405cba](https://github.com/Msgaihede/mtg-grimoire/commit/0405cba6616c950e649abbdd166331190420e9b0))
* **decks:** make tags global, unique and per-variant in a deck ([4afe663](https://github.com/Msgaihede/mtg-grimoire/commit/4afe66399a0d1c243a70f98168544ecca116278d))
* **decks:** make tags global, unique and per-variant in a deck ([9adfe56](https://github.com/Msgaihede/mtg-grimoire/commit/9adfe568d2cbfa43fe64e5e89d75ce9e0f98cef0))
* **decks:** overlay the card details pane and remember the search column ([7660896](https://github.com/Msgaihede/mtg-grimoire/commit/7660896280a9ad53b2308e47f819185a0559d4c5))
* **decks:** overlay the card pane and remember the search column ([fbff08c](https://github.com/Msgaihede/mtg-grimoire/commit/fbff08cde418399d593883f8ec30e888647aa1fa))
* **decks:** stand the allocator down when the collection is deck driven ([b51e52e](https://github.com/Msgaihede/mtg-grimoire/commit/b51e52e8041f505e70dfa681220b14e01ebc6f14)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **decks:** walk the deck one card at a time with the arrow keys ([275ce70](https://github.com/Msgaihede/mtg-grimoire/commit/275ce70f5285ac625a7be633b15b625dfe827bc3))
* **decks:** walk the deck one card at a time with the arrow keys ([6fef169](https://github.com/Msgaihede/mtg-grimoire/commit/6fef16999f0cd92e582f47fea64a718f10ff7385)), closes [#178](https://github.com/Msgaihede/mtg-grimoire/issues/178)
* **export:** filter cards MTG Arena does not have out of an Arena export ([3c48a8a](https://github.com/Msgaihede/mtg-grimoire/commit/3c48a8a93e5a16a1af0a6e419f812bd5a052e3e0))
* **export:** filter cards MTG Arena does not have out of an Arena export ([42b6c80](https://github.com/Msgaihede/mtg-grimoire/commit/42b6c809bc4c3bbed5921240c8f40e741055d28a))
* **import:** rank owned printings by the live decks when deck driven ([33467ba](https://github.com/Msgaihede/mtg-grimoire/commit/33467ba3cf0a8cdead481430f0c7b16cb21216f3)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **ipc:** type the wishlist's folders and the two new wish writes ([b9efc6f](https://github.com/Msgaihede/mtg-grimoire/commit/b9efc6f03acc2c3489119c4982f029f793b6a419)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **menu:** Add to &gt; Wishlist reaches the folders ([032082a](https://github.com/Msgaihede/mtg-grimoire/commit/032082a4f2dad1844896030ef169c521546e3f88)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **menu:** menuClick, for the first menu opened by a plain click ([8cb31c0](https://github.com/Msgaihede/mtg-grimoire/commit/8cb31c0d39b84506ace0bd89421e6acf7c2fb7bf)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **printings:** let the modal repoint a wish, the way it swaps a deck row ([3afdfa1](https://github.com/Msgaihede/mtg-grimoire/commit/3afdfa148fc3cdb892274a6c85aa53079c7ecd4e)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **schema:** v23 gives the wishlist a filing cabinet ([44670d6](https://github.com/Msgaihede/mtg-grimoire/commit/44670d66939410437564513bff70673dd6b0dd56)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **search:** read Scryfall tagger syntax in the card search box ([81251d3](https://github.com/Msgaihede/mtg-grimoire/commit/81251d3b46e172b3ed2c44fec0b8f08500366036))
* **search:** read the live decks for every owned figure ([d85ead9](https://github.com/Msgaihede/mtg-grimoire/commit/d85ead9b4b1369358721e314ca96ea8d6cf9b869)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **settings:** explain and control the deck driven collection ([02829ca](https://github.com/Msgaihede/mtg-grimoire/commit/02829ca54e326a51fd86dd1b0ab0c2f25fff5f00)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **shell:** collapse the global navigation rail to icons ([eccdefb](https://github.com/Msgaihede/mtg-grimoire/commit/eccdefb427e8c7cec53372befe73177c92a3e7b7))
* **shell:** collapse the global navigation rail to icons ([a6d1c78](https://github.com/Msgaihede/mtg-grimoire/commit/a6d1c78dc1cf51236078224b52923442b6944a1a))
* **wishlist:** a drag that carries two marks, so a pinned wish is both things ([319abcc](https://github.com/Msgaihede/mtg-grimoire/commit/319abccc24fc7ee956ed5f164dda1e4067536493)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** every wish is draggable into a folder ([9e7ed46](https://github.com/Msgaihede/mtg-grimoire/commit/9e7ed461200bb473b605cbafeebdb053a0c69393)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** folders on a wish, and the printing it is for ([64453bd](https://github.com/Msgaihede/mtg-grimoire/commit/64453bde296d1f08e0bf8c6dae10b4772b93b15f)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** register the folder commands, and teach the fake about them ([720aa41](https://github.com/Msgaihede/mtg-grimoire/commit/720aa415a745bb40ba27c6c14e6b53c079def6a5)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** the dashed folder tile, and the breadcrumb out of it ([08b6617](https://github.com/Msgaihede/mtg-grimoire/commit/08b6617e200032678b15ba749b95651d8bef0190)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** the folder commands, ported from the deck gallery ([3269a41](https://github.com/Msgaihede/mtg-grimoire/commit/3269a411ca9174667f5e8859c96bded2a5f5973d)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** the folder list, its four writes, and the per-folder summary ([61b81a8](https://github.com/Msgaihede/mtg-grimoire/commit/61b81a86d43b61f1622ead7c7a1e4cae82136217)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** the page, wired ([7f49b13](https://github.com/Msgaihede/mtg-grimoire/commit/7f49b139c428937a333182dde46183eaaabe6166)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** the wish panel becomes where a wish is edited ([b8d04de](https://github.com/Msgaihede/mtg-grimoire/commit/b8d04de5d18a38897ebeeac8856df47ff17f9abf)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** where you are standing, and the switch that ignores it ([d307a18](https://github.com/Msgaihede/mtg-grimoire/commit/d307a18004031e5e80474676b3f4858014d8c3d9)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **zoom:** remember each wall's card zoom across restarts ([5c6aba2](https://github.com/Msgaihede/mtg-grimoire/commit/5c6aba2839d4e421440fb9ae8c301d14e9ae05cb))
* **zoom:** remember each wall's card zoom, and step it in even 10% stops ([e34553b](https://github.com/Msgaihede/mtg-grimoire/commit/e34553bb4cf2e73a48534fc66e77f8cb079a75c8))
* **zoom:** step the card zoom in even 10% stops ([36b9335](https://github.com/Msgaihede/mtg-grimoire/commit/36b933587fff4d49506c2bc7e342a27c1946bfac))


### Bug Fixes

* **collection:** branch the write guards on the row, not the mode flag ([801313f](https://github.com/Msgaihede/mtg-grimoire/commit/801313fb9c934fe9e87f6e5664b75ad0ad055a19))
* **collection:** close the review findings from the deck driven wave ([ad7a552](https://github.com/Msgaihede/mtg-grimoire/commit/ad7a552bc1555d46d3ebe6aec88162dcd87b8568)), closes [#168](https://github.com/Msgaihede/mtg-grimoire/issues/168)
* **collection:** close the review findings on the deck driven collection ([769c919](https://github.com/Msgaihede/mtg-grimoire/commit/769c919bb3e6fd6a12470d99e36870164167f05d))
* **decks:** mirror the theory tick's banner and narrow it off the mana cost ([a4a69a8](https://github.com/Msgaihede/mtg-grimoire/commit/a4a69a8d20924bc154a17dab756dbff2a1beca03))
* **decks:** mirror the theory tick's banner and narrow it off the mana cost ([734f7ec](https://github.com/Msgaihede/mtg-grimoire/commit/734f7ec97648f35174c54eebd5da147f0b3ba79e))
* **decks:** name the Compare view rungs, which the browser would not ([5443c7e](https://github.com/Msgaihede/mtg-grimoire/commit/5443c7ef615346f0bf97da0910f2245e9d74e7ca))
* **decks:** read the search column's state at launch, not behind the deck ([9475fe5](https://github.com/Msgaihede/mtg-grimoire/commit/9475fe568a4982859b9e4e9fc2b0332b7aaf9571))
* **decks:** rebuild the allocations when the deck driven setting goes off ([36b6aad](https://github.com/Msgaihede/mtg-grimoire/commit/36b6aad5d28b1a0adb3dc5982eb77496c3b85343))
* **decks:** tell the collection when a deck write moves it ([0a1ed59](https://github.com/Msgaihede/mtg-grimoire/commit/0a1ed59b8ed6502f5eb819cec6836d9f55d7c741))
* **export:** "everything" on the wishlist has to mean every folder ([d6b7f0e](https://github.com/Msgaihede/mtg-grimoire/commit/d6b7f0e7f82d742d774eeba3a956660e012c6d5a)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **folders:** an inline destination list is not a dialog ([77eac0d](https://github.com/Msgaihede/mtg-grimoire/commit/77eac0d722b28c31af77e3982e549a8511db0ae9)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **folders:** MoveToFolder was written for one feature and says so ([4ea7028](https://github.com/Msgaihede/mtg-grimoire/commit/4ea702841f738d84d4d7cdf44fca201f873202cd)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **icons:** ship the transparent mark as the desktop and taskbar icon ([b7dd85a](https://github.com/Msgaihede/mtg-grimoire/commit/b7dd85a6650f290474a0f5a08e9b734f6ada343d))
* **icons:** ship the transparent mark as the desktop and taskbar icon ([e580967](https://github.com/Msgaihede/mtg-grimoire/commit/e580967b779a5a7b015866d72a2846d42545bf62))
* **shell:** keep the window's caption above everything the app draws ([d97fc0a](https://github.com/Msgaihede/mtg-grimoire/commit/d97fc0a70378ca98943df001790f2f75a76fe622))
* **shell:** keep the window's caption above everything the app draws ([ca518e4](https://github.com/Msgaihede/mtg-grimoire/commit/ca518e48fb941d775d5d46c2b9f9df48c00432e6))
* **shell:** pin the sidebar's icons and hold its labels for the rail ([077fbf0](https://github.com/Msgaihede/mtg-grimoire/commit/077fbf081156f971dcb93cf1fd13adf0b13c2985))
* **shell:** pin the sidebar's icons and hold its labels for the rail ([c7079a8](https://github.com/Msgaihede/mtg-grimoire/commit/c7079a8a30334a0267c9190c9a3748722b0e7a44))
* **storybook:** re-measure the locked-write count after the merge ([a3c6322](https://github.com/Msgaihede/mtg-grimoire/commit/a3c6322f14b93979dc70cb5a66fcc2f6f999e5e6))
* **tags:** give a migrated database back its oracle tag search ([d698e35](https://github.com/Msgaihede/mtg-grimoire/commit/d698e35383d1a0b2cbe0ccc27bc69e2d7c603e44))
* **tags:** give a migrated database back its oracle tag search ([6e25de6](https://github.com/Msgaihede/mtg-grimoire/commit/6e25de6b61bfa7fd85b76da6f4bb2f806262ce1d))
* **tags:** make a rail row a toggle, so a picked tag can be un-picked ([1ab0a1b](https://github.com/Msgaihede/mtg-grimoire/commit/1ab0a1bb4f6f6134a07eafd48bf5cf8164018f48))
* **tags:** make a rail row a toggle, so a picked tag can be un-picked ([a1a7a8e](https://github.com/Msgaihede/mtg-grimoire/commit/a1a7a8eb75e18d0937952c3be0781f0a7054b357))
* **ui:** stop the press dip from stealing a search box's clear button ([0729025](https://github.com/Msgaihede/mtg-grimoire/commit/072902546db14a92d94ca53ef0a85a5a792abb60))
* **ui:** stop the press dip from stealing a search box's clear button ([b258cab](https://github.com/Msgaihede/mtg-grimoire/commit/b258cabe4ea9c343da8312c94b2612f84f659240)), closes [#179](https://github.com/Msgaihede/mtg-grimoire/issues/179)
* **wishlist:** a wish filed into a folder no longer vanishes until reload ([6ac8cf6](https://github.com/Msgaihede/mtg-grimoire/commit/6ac8cf611d8b49089f42020d9df45fc059187bec)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** deleting a folder no longer refuses on the duplicate it permits ([a534bf7](https://github.com/Msgaihede/mtg-grimoire/commit/a534bf7bef91e0feb24488cc21ddda1ce57624e5)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)
* **wishlist:** the table gets the wall's pencil, not a second editor ([80515ec](https://github.com/Msgaihede/mtg-grimoire/commit/80515ece0deb14d0c3710ce0e68a590eb39fe019)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)


### Performance Improvements

* **menu:** the card menu wants the folder list, not the price subtotal ([b972a83](https://github.com/Msgaihede/mtg-grimoire/commit/b972a836c4811590fdd70dbdb8ef18b9d70fdd07)), closes [#165](https://github.com/Msgaihede/mtg-grimoire/issues/165)

## [0.13.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.12.0...v0.13.0) (2026-08-21)


### Features

* **card:** name a printing's language on hover ([f7f87f8](https://github.com/Msgaihede/mtg-grimoire/commit/f7f87f80425d533ebfd8759e02a16875d3c45faa))
* **card:** name a printing's language on hover ([7f07b7d](https://github.com/Msgaihede/mtg-grimoire/commit/7f07b7d267e6dfaf5c2bdb200fed1581c4f3d2a9))
* narrow facet counts by tag terms ([f55f6b3](https://github.com/Msgaihede/mtg-grimoire/commit/f55f6b32d5b2765d65b1b7b723c451e6ceaf11c1))
* the Tags page ([f3df897](https://github.com/Msgaihede/mtg-grimoire/commit/f3df897454acbd8a5ddedbd9e106fd2f86404a0a))


### Bug Fixes

* address the Task 13 review ([6f14c3d](https://github.com/Msgaihede/mtg-grimoire/commit/6f14c3d81bbb12aa30cf14917760a3ec8b18de65))
* **decks:** centre the theory tick and take it to the card's edge ([1612ef1](https://github.com/Msgaihede/mtg-grimoire/commit/1612ef12e4149a30a5140c186ab00866fa2a651a))
* **decks:** take the theory tick off every row of the plan ([c2de5de](https://github.com/Msgaihede/mtg-grimoire/commit/c2de5de59d16f523a9caac17397a1ef715d588a3))
* **decks:** take the theory tick off every row of the plan ([60a90ef](https://github.com/Msgaihede/mtg-grimoire/commit/60a90ef4d356734cdc4033215a634b29f4925008)), closes [#159](https://github.com/Msgaihede/mtg-grimoire/issues/159)
* **images:** draw card walls and deck views at display size ([562e25e](https://github.com/Msgaihede/mtg-grimoire/commit/562e25e4b5b4a57bc241c3aa46cdc9796997683d))
* **printings:** three quarters of the window, not all of it ([27ae956](https://github.com/Msgaihede/mtg-grimoire/commit/27ae956d4ae53c3347d7c1f6ad3d92b7534ba3fc))
* **printings:** three quarters of the window, not all of it ([a1a5449](https://github.com/Msgaihede/mtg-grimoire/commit/a1a5449ce79ae26160f566d199bd22a538532a7e))
* **tags:** warm the Tags wall at the size its tiles draw ([64067ad](https://github.com/Msgaihede/mtg-grimoire/commit/64067ad32c66d8320f177e23113fc752b9a19d98))
* the art taxonomy notice heals itself, and one key derivation instead of two ([0c90373](https://github.com/Msgaihede/mtg-grimoire/commit/0c903738c24b5a4549b0a79fea1557c5e89d7810))
* the Tags page does pair a card-text box with the tag chips ([b1d9a22](https://github.com/Msgaihede/mtg-grimoire/commit/b1d9a224e039c6fe2476092b91b59a30fa96ad5b))
* what driving the Tags page in the real window found ([affa30e](https://github.com/Msgaihede/mtg-grimoire/commit/affa30e19ea6399e652268b91b78337397987be5))

## [0.12.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.11.0...v0.12.0) (2026-08-20)


### Features

* **app:** open at 1920x1080, or the largest size the desk actually holds ([919e9f6](https://github.com/Msgaihede/mtg-grimoire/commit/919e9f619b132e593cd2d9a50f842619cb5b83d8))
* **app:** open at 1920x1080, or the largest size the desk actually holds ([2f04e94](https://github.com/Msgaihede/mtg-grimoire/commit/2f04e942ea4c5f79fa00bd42fd3a6aac75efb200))
* **card:** head the legality chips with a Formats section ([e252bbd](https://github.com/Msgaihede/mtg-grimoire/commit/e252bbd164d52061ebae8a777cd59d4452e98119))
* **card:** head the legality chips with a Formats section ([2c1141e](https://github.com/Msgaihede/mtg-grimoire/commit/2c1141ea605001382c35dff3675a3a734dc22ca3))
* **card:** walk the list behind the printings modal, not only the deck ([61b6ad0](https://github.com/Msgaihede/mtg-grimoire/commit/61b6ad09e31b758efd6fbc3fd66797f688994414))
* **card:** walk the list behind the printings modal, not only the deck ([c44eb50](https://github.com/Msgaihede/mtg-grimoire/commit/c44eb5043bf5fbb6a5ad911e0e4d3f17ede406e1))
* **card:** widen the printings modal and give it the search's set picker ([f382d8a](https://github.com/Msgaihede/mtg-grimoire/commit/f382d8a48c6588d3229b5e9d0d9dad8753286977))
* **card:** widen the printings modal and give it the search's set picker ([31cdadb](https://github.com/Msgaihede/mtg-grimoire/commit/31cdadbe60a5e71aad555e521f785f795f10c85c))
* **decks:** answer the plan's slots from Rust for the theory tick ([ee42ab3](https://github.com/Msgaihede/mtg-grimoire/commit/ee42ab308bff2c07b79f402fe143c94ba05403bb))
* **decks:** keep the command zones out of the derived groupings ([f72a8e3](https://github.com/Msgaihede/mtg-grimoire/commit/f72a8e3ac6b3768fbcfe9836e7e6485e6f284b95))
* **decks:** mark live cards the theory list also asks for ([d4e94fa](https://github.com/Msgaihede/mtg-grimoire/commit/d4e94fa1fff10fdd5afd4e034b779967a8017859))
* **decks:** mark live cards the theory list also asks for ([afc105a](https://github.com/Msgaihede/mtg-grimoire/commit/afc105a81422a8201fc50c991b774ddf77dc5a28))
* **decks:** redesign the Tags dialog, and give a tag's colour to the reader ([827ea83](https://github.com/Msgaihede/mtg-grimoire/commit/827ea83028c390a48ea912cd1fa37a23a9b61165))
* **decks:** redesign the Tags dialog, and give a tag's colour to the reader ([502a744](https://github.com/Msgaihede/mtg-grimoire/commit/502a744d38666292edecb7b45bcb8c404f4ba2e4))
* draw the window's own title bar instead of Windows' ([9044435](https://github.com/Msgaihede/mtg-grimoire/commit/90444356996d45b6eb757e0b8c0ddc1f7de50802))
* offer the search's sort keys to a control that is not a header ([1a3f8c6](https://github.com/Msgaihede/mtg-grimoire/commit/1a3f8c6ae53fb7f6a34eee7586423944679f0349))
* **settings:** clear the collection, wishlist, decks and local cache ([312333e](https://github.com/Msgaihede/mtg-grimoire/commit/312333e0b2cb388b4c1c4799e7e3d1af41e31868))
* **settings:** clear the collection, wishlist, decks and local cache ([c2ba0c0](https://github.com/Msgaihede/mtg-grimoire/commit/c2ba0c0afd6ce646ac47223dccb720c55cfc03a9))
* sort a search by mana value or release date ([4cd9685](https://github.com/Msgaihede/mtg-grimoire/commit/4cd96851edd4fd9e31577c106a2e04b512e76276)), closes [#145](https://github.com/Msgaihede/mtg-grimoire/issues/145)
* sort the search grid from the filter bar ([c46fa6f](https://github.com/Msgaihede/mtg-grimoire/commit/c46fa6f6bb66feb61f3d7f498e8deaf3e5494ff2)), closes [#145](https://github.com/Msgaihede/mtg-grimoire/issues/145)
* sort the search grid, by mana value and release date too ([2b1ba82](https://github.com/Msgaihede/mtg-grimoire/commit/2b1ba8222ad4a118cf56934de67ffbb8becbd08b))
* **tooltip:** hold the one open tooltip in a store the provider owns ([8fcd921](https://github.com/Msgaihede/mtg-grimoire/commit/8fcd92122865bafeb6b0ae53a49da5b0f8434253))
* **tooltip:** mount the provider in the app and in the workbench ([9cd9798](https://github.com/Msgaihede/mtg-grimoire/commit/9cd9798b2d002ed184ad9386a3bb82351af656a8))
* **tooltip:** move collection, wishlist and settings off native title ([c5941bf](https://github.com/Msgaihede/mtg-grimoire/commit/c5941bf3c3cd9b0d651989855d1572f914ace135))
* **tooltip:** move components/ off native title, and delete both SVG titles ([cc6aee8](https://github.com/Msgaihede/mtg-grimoire/commit/cc6aee8ddd2c77c1ad884de5f88c5e3fd7b8f5f6))
* **tooltip:** move five hints off title, one of each shape ([f5e27a9](https://github.com/Msgaihede/mtg-grimoire/commit/f5e27a9f950ec1742344c21cef05739215c495eb))
* **tooltip:** move the card pane and search off native title ([c2ae4cf](https://github.com/Msgaihede/mtg-grimoire/commit/c2ae4cfa00b5114d54f2114abb91d84a15e1bf9c))
* **tooltip:** move the deck dialogs and views off native title ([94b7b09](https://github.com/Msgaihede/mtg-grimoire/commit/94b7b091d463d717532a4254be5f1f2f23260a7f))
* **tooltip:** move the deck editor core surfaces off native title ([bf0accd](https://github.com/Msgaihede/mtg-grimoire/commit/bf0accd54cb37f137c99522af4201e26ea0390a0))
* **tooltip:** one provider, one panel, and the spread that binds a control ([c68b813](https://github.com/Msgaihede/mtg-grimoire/commit/c68b8137a1888645834e8655dfb65bfc3b50a060))
* **tooltip:** place a tooltip against its anchor, flipping and clamping ([2c18d59](https://github.com/Msgaihede/mtg-grimoire/commit/2c18d590b093c4f7b6b9b84a0fd9f9fbe0593a06))
* **transfer:** a field registry whose format and surface declarations intersect ([4a9ac09](https://github.com/Msgaihede/mtg-grimoire/commit/4a9ac0946577807701720fb8a2b9a74c959f7088))
* **transfer:** bulk import commits for the collection and the wishlist ([3d867b7](https://github.com/Msgaihede/mtg-grimoire/commit/3d867b72fd948ef529daf8ddea9ea76887efa550))
* **transfer:** compose every writer from a chosen field set ([5fcb7c4](https://github.com/Msgaihede/mtg-grimoire/commit/5fcb7c4147126297aa86790a3e8c63dd7f6171bb))
* **transfer:** export the whole filtered collection and wishlist ([8b56a04](https://github.com/Msgaihede/mtg-grimoire/commit/8b56a04cc73ce607afa6c28618d5858185403670))
* **transfer:** fold rows a field set cannot tell apart ([4252fdb](https://github.com/Msgaihede/mtg-grimoire/commit/4252fdbb3fad1128fbf0eba2c3d46a840a13386d))
* **transfer:** import and export any list of cards ([5a71d63](https://github.com/Msgaihede/mtg-grimoire/commit/5a71d637158d0c3ff9fd4f89a347f8a09863f4b1))
* **transfer:** import into the collection and the wishlist ([3c71c31](https://github.com/Msgaihede/mtg-grimoire/commit/3c71c3172b5e28aea92c910dfa9e3eae097e262b))
* **transfer:** one card shape for every surface ([f85f4a7](https://github.com/Msgaihede/mtg-grimoire/commit/f85f4a7678f5e6585685f01043348f9178366a41))
* **transfer:** read a CSV by its header row ([98bf84e](https://github.com/Msgaihede/mtg-grimoire/commit/98bf84ee877701c97955870e4235acd332c445f8))
* **transfer:** RFC 4180 CSV, readable as well as writable ([2b4e176](https://github.com/Msgaihede/mtg-grimoire/commit/2b4e17602aff25e9eda655e81934c604dd98ab3f))
* **transfer:** the export dialog offers its fields and remembers them per surface ([7e6515c](https://github.com/Msgaihede/mtg-grimoire/commit/7e6515cf19174b38dbd5195f5a938a2ef2aaa79e))
* **wishlist:** draw the list as a wall of art, and open on it ([b3e50cc](https://github.com/Msgaihede/mtg-grimoire/commit/b3e50cc2111217ffcce196ea57e8cac6fb2a0b3e))
* **wishlist:** draw the list as a wall of art, and open on it ([96e851c](https://github.com/Msgaihede/mtg-grimoire/commit/96e851c60aebd5c82044c4ef2edae2597cf7bd2b))


### Bug Fixes

* **a11y:** treat a radio-button group as one Tab stop in the focus trap ([99173fb](https://github.com/Msgaihede/mtg-grimoire/commit/99173fb4b4795114c224fccb9b8d9bf9433720d5))
* **card:** rename a stray DeckDialog reference the main merge reintroduced ([7a4a2ed](https://github.com/Msgaihede/mtg-grimoire/commit/7a4a2ed7c3c4e3148323ab275bf971760dbd5158))
* **decks:** compare Theory to Live by printing, and drop the double-counting readout ([c0e4c74](https://github.com/Msgaihede/mtg-grimoire/commit/c0e4c7400bd04b0b95c6eec819dc7edb22e58b53))
* **decks:** compare Theory to Live by printing, and drop the double-counting readout ([98238ac](https://github.com/Msgaihede/mtg-grimoire/commit/98238acf4572e8e6a23787518f69b71bd8103e71))
* **decks:** cut the stack card's quantity stepper by a quarter ([30acfa8](https://github.com/Msgaihede/mtg-grimoire/commit/30acfa8a3bf66a373da72400bc843d5e8c5fc52d))
* **decks:** cut the stack card's quantity stepper by a quarter ([fd9b216](https://github.com/Msgaihede/mtg-grimoire/commit/fd9b216a641d03b584e56256aa662400d8b545a7))
* **decks:** diff the exact card — printing and finish, not printing alone ([8e36717](https://github.com/Msgaihede/mtg-grimoire/commit/8e36717b577895ed9f14bc4f2c3ed15e2beac138))
* **decks:** diff the exact card — printing and finish, not printing alone ([ff238e0](https://github.com/Msgaihede/mtg-grimoire/commit/ff238e0b8fb70a157867d766365629af8bc33ec3))
* **decks:** keep the stack view from growing a scrollbar of its own ([06572dc](https://github.com/Msgaihede/mtg-grimoire/commit/06572dc3be14a8302a1baddb4ed225ff8593a558))
* **decks:** keep the stack view from growing a scrollbar of its own ([615034f](https://github.com/Msgaihede/mtg-grimoire/commit/615034f1ea42d9a84d28ab13b003b76cc3f11881))
* **decks:** mark rule breaks on cards in switched-off piles ([3635f70](https://github.com/Msgaihede/mtg-grimoire/commit/3635f7025303d0488cd947aee50474c056e199b4))
* **decks:** mark rule breaks on cards in switched-off piles ([af01e2b](https://github.com/Msgaihede/mtg-grimoire/commit/af01e2b6833a356f2af9f66fb10b21d405700d21))
* order a collapsed search by the sort it was asked for ([59cad3e](https://github.com/Msgaihede/mtg-grimoire/commit/59cad3e5ebd613aeff274702ea39ec70b0714ea8))
* **settings:** follow DeckDialog's rename to components/Dialog ([8b911e2](https://github.com/Msgaihede/mtg-grimoire/commit/8b911e204f381755ac2f0f391e5b44c77cbd8017))
* stop two test fixtures with the same content racing for one file ([1c11fb3](https://github.com/Msgaihede/mtg-grimoire/commit/1c11fb3be1e798ed89966b0d47437cf49bad3322))
* **tests:** close the three races that have been taking CI red ([43a5f2d](https://github.com/Msgaihede/mtg-grimoire/commit/43a5f2d7817daa753aadc3d0d34c2c3153430999))
* **tests:** close the three races that have been taking CI red ([efba9c5](https://github.com/Msgaihede/mtg-grimoire/commit/efba9c584668d2da47e0e402d0c990cd5312652b))
* **tooltip:** close a tooltip whose anchor leaves the DOM while it is open ([6ac4bb6](https://github.com/Msgaihede/mtg-grimoire/commit/6ac4bb687fbab17905754a8166a55c2d6ee81ac3))
* **tooltip:** drop whenClipped where the tip's words are not the anchor's own ([3d1a60d](https://github.com/Msgaihede/mtg-grimoire/commit/3d1a60d8e82ff80bf09c52ad27a79594a7f21701))
* **tooltip:** move openId counter outside open field for monotonic increments ([1e660e1](https://github.com/Msgaihede/mtg-grimoire/commit/1e660e17fce87b4504985d4688ba6d07b057358b))
* **tooltip:** re-arm the interactive close when a pointer crosses to a different control ([36d8bd8](https://github.com/Msgaihede/mtg-grimoire/commit/36d8bd83da32a02878ba0122f3e9126e9cf788b9))
* **tooltip:** review fix wave — detached-anchor guards, dead API, capture test, 0 footgun ([0c6f504](https://github.com/Msgaihede/mtg-grimoire/commit/0c6f5049fe026dd1cccbd1e178e67abaf3be916f))
* **tooltip:** the disabled-wrapper span swallowed Tab, and one wrapper had nothing to protect ([12e0fd3](https://github.com/Msgaihede/mtg-grimoire/commit/12e0fd34c3785a80e3e4336ed500f0b848668e41))
* **transfer:** a CSV header must agree in shape with its own data row ([2423389](https://github.com/Msgaihede/mtg-grimoire/commit/2423389596e0a4e9b3380bbe5fd19f521335ae1b))
* **transfer:** fold may not cross a section the writer branches on ([ab1fd3d](https://github.com/Msgaihede/mtg-grimoire/commit/ab1fd3d7bded27e159a71e5d01a89a27aee66102))
* **transfer:** keep the reader's marketplace on an "export everything" sweep ([060cbf8](https://github.com/Msgaihede/mtg-grimoire/commit/060cbf857ec5952ef503a2c94c9884c676a44b40))
* **transfer:** key an "export everything" sweep by marketplace too ([190cfde](https://github.com/Msgaihede/mtg-grimoire/commit/190cfde8a62e48f7b0943362a46b4ffc3defb8ad))
* **transfer:** make the export discriminator total, fix stale write-only comments ([27a2200](https://github.com/Msgaihede/mtg-grimoire/commit/27a2200c9993f872571c3d189f7a6b405e6e6cbf))
* **transfer:** recover a later tradelist quantity after a null row ([ffa8797](https://github.com/Msgaihede/mtg-grimoire/commit/ffa8797fe53229f07151e458deff5ff626a8ef9c))
* **transfer:** surface unknown conditions, pin null-oracle wishes, widen import invalidation ([1910779](https://github.com/Msgaihede/mtg-grimoire/commit/19107792a3a2442d47504a5101fc5ac165639313))

## [0.11.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.10.0...v0.11.0) (2026-08-18)


### Features

* **card:** open every printing in a filterable modal ([eedec49](https://github.com/Msgaihede/mtg-grimoire/commit/eedec4974f83a40e3f70127aae975660bf8384ac))
* **decks:** a TCGplayer export, and a decklist preview that opens shut ([4af5592](https://github.com/Msgaihede/mtg-grimoire/commit/4af559230f112c118dd6d06d0a91af7c7b2a5773))
* **decks:** draw the format check as an icon button with a count bubble ([4082d56](https://github.com/Msgaihede/mtg-grimoire/commit/4082d56b661d6afa465a0a52cca4fc24ee0f9e7d))
* **decks:** draw the format check as an icon button with a count bubble ([90d8e24](https://github.com/Msgaihede/mtg-grimoire/commit/90d8e24be8c5430f9548aefd71b503bc11cc5e96))
* **nav:** walk the card walls, the deck's stacks and the printings modal with the arrow keys ([80146fc](https://github.com/Msgaihede/mtg-grimoire/commit/80146fce0da93487b0547d9ec89883ef00563932))


### Bug Fixes

* **decks:** clamp a dialog panel to the window so its body can scroll ([4ea77d6](https://github.com/Msgaihede/mtg-grimoire/commit/4ea77d664e48d5ad7e776e4310af6f39506c1093))
* **decks:** keep the card picked when its finish is set ([f7c2c7e](https://github.com/Msgaihede/mtg-grimoire/commit/f7c2c7efcdbd97282afaa23a2fc0e09d0ddb4846))
* **decks:** keep the card picked when its finish is set ([db33877](https://github.com/Msgaihede/mtg-grimoire/commit/db33877edc708242fb1d08c7a0f3865cf2dd9e4b))
* **decks:** pin the sideboard rail to the right of the deck view ([0befa3d](https://github.com/Msgaihede/mtg-grimoire/commit/0befa3dd1bd98a67d6ce3d27a872f85e0832e02c))
* **decks:** pin the sideboard rail to the right of the deck view ([e18b00f](https://github.com/Msgaihede/mtg-grimoire/commit/e18b00fa397858f2488861916230861024d0736e))
* **decks:** size the drag drop zones to the ribbon they replace ([715a17a](https://github.com/Msgaihede/mtg-grimoire/commit/715a17a21e0247a044b9dcfad30c94ef30fe0764))
* **decks:** size the drag drop zones to the ribbon they replace ([fafa86e](https://github.com/Msgaihede/mtg-grimoire/commit/fafa86eb6a378a239b603adae42c9f2426f755b6))
* **nav:** keep the caret on a card that was pressed, not only one arrowed to ([a2f7c08](https://github.com/Msgaihede/mtg-grimoire/commit/a2f7c08d9f00ab102fdf633ccdc66c1b8f9a7c4c))
* **nav:** keep the caret on a card that was pressed, not only one arrowed to ([22072f5](https://github.com/Msgaihede/mtg-grimoire/commit/22072f54bb732d436e0667b687fff24ec3aa4ae8))
* **nav:** keep the caret on the thing being walked, and clear the focus ring's edge ([8f3d201](https://github.com/Msgaihede/mtg-grimoire/commit/8f3d20173dc5148fa5a5cc59e44238b32530dd1c))

## [0.10.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.9.1...v0.10.0) (2026-08-17)


### Features

* **card,decks:** the foil button writes, and the deck draws what it plays ([5f468e0](https://github.com/Msgaihede/mtg-grimoire/commit/5f468e083094378e451b7bf45e96bf54f58698d0))
* **deck:** address a deck card by finish, and set_card_finish ([cb5a2f9](https://github.com/Msgaihede/mtg-grimoire/commit/cb5a2f94b3e7389f1aabdee285f6d187330d1475))
* **deck:** price a deck row at the finish it names ([2bd7d6c](https://github.com/Msgaihede/mtg-grimoire/commit/2bd7d6cd7cff5c31348568cbf5f20704d459cc34))
* **decks:** a deck card names a finish, end to end ([5172202](https://github.com/Msgaihede/mtg-grimoire/commit/51722026d34f06e9d73542636851324990bf5fc3))
* **decks:** add a deck game type that filters the format picker ([11a739b](https://github.com/Msgaihede/mtg-grimoire/commit/11a739bd2f173937d286c87893cf305866bc7229))
* **decks:** drag a category past its neighbours on the desk ([065bfd7](https://github.com/Msgaihede/mtg-grimoire/commit/065bfd739d4b4f996ff495d8677dddd5c1b32de5))
* **decks:** rail every switched-off pile under the sideboard ([9302480](https://github.com/Msgaihede/mtg-grimoire/commit/9302480dff13966733a95b45b74bb14318a8b986))
* **rust:** bind the finish vocabulary to schema::FINISHES ([26395d0](https://github.com/Msgaihede/mtg-grimoire/commit/26395d0f2545204e35629a26def61b61030c0862))
* **schema:** v18 - deck_cards.finish, and the grain widens with it ([b9f6a01](https://github.com/Msgaihede/mtg-grimoire/commit/b9f6a0175b44cef47c30b54c9da944eb359b88ee))
* **settings:** draw the release notes, and every version before this one ([6544c88](https://github.com/Msgaihede/mtg-grimoire/commit/6544c88997152b2aa3222d6ec3764f690b0a5cd9))
* **settings:** draw the release notes, and every version before this one ([33dd54b](https://github.com/Msgaihede/mtg-grimoire/commit/33dd54b25c2e84b7828a878d50c8cc438831a831))


### Bug Fixes

* **decks:** attach the rail to the deck instead of the desk's right edge ([9a9e325](https://github.com/Msgaihede/mtg-grimoire/commit/9a9e3257255e382db5dd94c97d9a6180dbe80ca2))
* **decks:** close the confirm-focus duplicate and reattach an orphaned doc ([cd956e8](https://github.com/Msgaihede/mtg-grimoire/commit/cd956e820993181e01ac60bb01eda10b5d133ba2))
* **decks:** draw the quick zones to be found during a drag ([b2055b7](https://github.com/Msgaihede/mtg-grimoire/commit/b2055b7c8f1d307f999f5ed42f273c2a9ee9089f))
* **decks:** draw the quick zones to be found during a drag ([50b7411](https://github.com/Msgaihede/mtg-grimoire/commit/50b741128b34236d6ea1ab86caacf1a2af15ec99))
* **decks:** give the deck's views room for the drop ring they were clipping ([23dc537](https://github.com/Msgaihede/mtg-grimoire/commit/23dc537e271328fad372e6187cdaa9b7cd7be5be))
* **decks:** give the deck's views room for the drop ring they were clipping ([429733c](https://github.com/Msgaihede/mtg-grimoire/commit/429733c514563e487c8ce8bcccaaf9ce848ccb5a))
* **decks:** grey the two zone rows without a sentence beside them ([1ec6fa2](https://github.com/Msgaihede/mtg-grimoire/commit/1ec6fa28bb2b1f3d867cc751a87da9fde0aca6ee))
* **decks:** grey the two zone rows without a sentence beside them ([5d9f7c4](https://github.com/Msgaihede/mtg-grimoire/commit/5d9f7c47c1f4c125a472fd7a0fcd8d36e968ff86))
* **decks:** group update_deck's resolved fields into a struct ([b46d866](https://github.com/Msgaihede/mtg-grimoire/commit/b46d866a2f8de14aa546120562c0ff00dc0e89f3))
* **decks:** pick a pile up by its heading, not by the grip button ([e1a6bbf](https://github.com/Msgaihede/mtg-grimoire/commit/e1a6bbfb52d788f4b81dc2a69706f67ded989a86))
* **decks:** pick one deck row, not every pile holding that printing ([6cf7005](https://github.com/Msgaihede/mtg-grimoire/commit/6cf7005e7119f2a0054cf63c2cd49d341fab0200))
* **decks:** pick one deck row, not every pile holding that printing ([6dd1beb](https://github.com/Msgaihede/mtg-grimoire/commit/6dd1beb1dd1c1765ee63450917abbbd73821a06c))
* **decks:** re-key the gallery cover when a custom cover is replaced ([2d8e024](https://github.com/Msgaihede/mtg-grimoire/commit/2d8e024711d37e0c026250f0ed8af7eab937bf9f))
* **decks:** the deckCardSlot call main added while its arity changed ([f8306b2](https://github.com/Msgaihede/mtg-grimoire/commit/f8306b2de88cdd788a22e72ec5554eaf059b2be3))
* **decks:** two defects the live pass found on the deck-card finish ([c756975](https://github.com/Msgaihede/mtg-grimoire/commit/c756975d5d4e879d10d9d0fb729c8b460b927fa5))
* **decks:** two defects the live pass found, and the findings ([3465ead](https://github.com/Msgaihede/mtg-grimoire/commit/3465ead81f7feb55b42153473346572a906fa2fd))
* **settings:** assert presence, not visibility, inside a just-opened row ([25d635d](https://github.com/Msgaihede/mtg-grimoire/commit/25d635d2b75321fedf7dd76dee2c5c1c15fc66ed))
* **zoom:** scale a card's marks, caption and controls with the card ([c445803](https://github.com/Msgaihede/mtg-grimoire/commit/c445803ae3727d770796589b56fe0422fcc40717))

## [0.9.1](https://github.com/Msgaihede/mtg-grimoire/compare/v0.9.0...v0.9.1) (2026-08-16)


### Bug Fixes

* **decks:** draw the deck grid's tiles with the search wall's CardArt ([23d15d5](https://github.com/Msgaihede/mtg-grimoire/commit/23d15d5d88eeca3ff733c01d255e76c62b4c5734))
* **decks:** draw the deck grid's tiles with the search wall's CardArt ([2f2af37](https://github.com/Msgaihede/mtg-grimoire/commit/2f2af3787c1e4913ac8267edb43826f79b461603))
* **decks:** key the view restore on the deck, not on what it restores ([b707a73](https://github.com/Msgaihede/mtg-grimoire/commit/b707a735cc1c98e60cd7a0d49093b8625c8c0040))
* **decks:** key the view restore on the deck, not on what it restores ([c3038b7](https://github.com/Msgaihede/mtg-grimoire/commit/c3038b7939fdca9be8289ffffc0b8d9169a37c97))

## [0.9.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.8.0...v0.9.0) (2026-08-15)


### Features

* **decks:** add Clear stack and Remove card to the deckbuilder menus ([3ed6aaf](https://github.com/Msgaihede/mtg-grimoire/commit/3ed6aafd32c19518521db41802302342be33e737))
* **decks:** add Clear stack and Remove card to the deckbuilder menus ([55c7c86](https://github.com/Msgaihede/mtg-grimoire/commit/55c7c868708b1c686fe73e975aab0dd60e72ef90))
* **decks:** an unplaceable card is filed under "Uncategorized", not left put ([4f9c6fd](https://github.com/Msgaihede/mtg-grimoire/commit/4f9c6fddaeb23da6743f4b8d77ee80f6b3e06c44))
* **decks:** an unplaceable card is filed under "Uncategorized", not left put ([5e9ce34](https://github.com/Msgaihede/mtg-grimoire/commit/5e9ce34ea2452564a79427e3bdc9ae68d101b2a9))
* **decks:** deck_undo_state, deck_undo_apply and deck_redo_apply ([5800cde](https://github.com/Msgaihede/mtg-grimoire/commit/5800cdec784b8c0a06e88db6a0be8f971d8b9c95))
* **decks:** double the quantity stepper on a deck card ([5ac1659](https://github.com/Msgaihede/mtg-grimoire/commit/5ac1659d26f61cd76861faa02cff38ba6ec3240a))
* **decks:** double the quantity stepper on a deck card ([0073ada](https://github.com/Msgaihede/mtg-grimoire/commit/0073adaecedbfa8c47219231e87145fbb4c903b7))
* **decks:** draw the deck editor's View switch as a select ([49d50fa](https://github.com/Msgaihede/mtg-grimoire/commit/49d50fa60b069c6bbfac1905f73f876c106b62d4))
* **decks:** draw the deck editor's View switch as a select ([98ae271](https://github.com/Msgaihede/mtg-grimoire/commit/98ae2711ba49808884aef35f4d66d4d117d366a0))
* **decks:** export a whole deck from the editor header ([a7dacb0](https://github.com/Msgaihede/mtg-grimoire/commit/a7dacb0e44185a1de491d92c494aa052483a2c49))
* **decks:** file an imported line by the pile its file named ([eda1a8a](https://github.com/Msgaihede/mtg-grimoire/commit/eda1a8a880d9f94a6a7362e02dd624ac3777a61c))
* **decks:** let an import switch off a pile it creates ([711328e](https://github.com/Msgaihede/mtg-grimoire/commit/711328e9a429d112a6787fe2476b9c2a0aee80ea))
* **decks:** make the landed mark gold, glowing, and half as long ([9d18aef](https://github.com/Msgaihede/mtg-grimoire/commit/9d18aefda21147232d4f5f5079b27c452bed4d93))
* **decks:** make the landed mark gold, glowing, and half as long ([f684001](https://github.com/Msgaihede/mtg-grimoire/commit/f684001d62c90f318368a9c3152e65fe3a280672))
* **decks:** move the default add category into deck settings ([5480dbb](https://github.com/Msgaihede/mtg-grimoire/commit/5480dbb5a845b1954abfdbe17938ea1711777a79))
* **decks:** move the default add category into deck settings ([40544fa](https://github.com/Msgaihede/mtg-grimoire/commit/40544fa3e8ea27d7c5354dff234647aa12005afd))
* **decks:** offer six export formats and say what one leaves out ([8ea1d22](https://github.com/Msgaihede/mtg-grimoire/commit/8ea1d2292db371ef6992cfba3dc7a8c62baa9344))
* **decks:** quick zones — four drop targets across the top of the deck ([8c66d8e](https://github.com/Msgaihede/mtg-grimoire/commit/8c66d8e442e200832da5b5ea554f0e99ffaf0306))
* **decks:** quick zones — four drop targets across the top of the deck ([519b52c](https://github.com/Msgaihede/mtg-grimoire/commit/519b52cc8cfddd6711e515611dda768cadb7564e))
* **decks:** read a decklist's own category headings ([cf413cd](https://github.com/Msgaihede/mtg-grimoire/commit/cf413cd204723f122d5f87ea133b2b7a15730249))
* **decks:** read an empty set hint, an Archidekt tag and a category bracket ([8207385](https://github.com/Msgaihede/mtg-grimoire/commit/8207385c8789c295278ca5a78409389ea38e8e7b))
* **decks:** record an undo step at every card write ([d9ca00b](https://github.com/Msgaihede/mtg-grimoire/commit/d9ca00b57b7d376bccb652f416e5ec0642922def))
* **decks:** record an undo step at every category and tag write ([ce7351d](https://github.com/Msgaihede/mtg-grimoire/commit/ce7351df49143648699ec789ba22ebeebe204dbf))
* **decks:** record an undo step at every deck-row, import and theory write ([87ad269](https://github.com/Msgaihede/mtg-grimoire/commit/87ad269d200b202fa7d58d4f672f6a49be90380e))
* **decks:** schema v17 adds the deck_undo journal ([5fcfd56](https://github.com/Msgaihede/mtg-grimoire/commit/5fcfd5637f4e75ce1e02e775a07eefc9c8ae870f))
* **decks:** the Auto quick zone re-files a card the deck already holds ([d59c9ca](https://github.com/Msgaihede/mtg-grimoire/commit/d59c9ca44abe9225a007ffc5db54800a41df2ce4))
* **decks:** the Auto quick zone re-files a card the deck already holds ([8c58ca6](https://github.com/Msgaihede/mtg-grimoire/commit/8c58ca683346c5a70b20a597c9704ea0d9e12348))
* **decks:** the undo hook, its session redo queue and its sentences ([83a6928](https://github.com/Msgaihede/mtg-grimoire/commit/83a69288b192cc1833e6d82e1b96056fbcba95bb))
* **decks:** the undo step and its four restore primitives ([c88588e](https://github.com/Msgaihede/mtg-grimoire/commit/c88588e3aa5ac80a1141f0c299335a62300f4de9))
* **decks:** undo and redo in the editor, on Ctrl+Z and Ctrl+Y ([9fdf0a7](https://github.com/Msgaihede/mtg-grimoire/commit/9fdf0a784ab5f0b4d574433307122a93ecaff4a4))
* **decks:** write Arena, Archidekt and a sectioned Moxfield export ([8fe595a](https://github.com/Msgaihede/mtg-grimoire/commit/8fe595a3156678ace1f981ebc7cbba4b059df994))
* **search:** say "12 printings" on a collapsed tile, in the wall's own chip ([f2f8dff](https://github.com/Msgaihede/mtg-grimoire/commit/f2f8dff9dabf73025efc383a51b35e3a54cdbfca))
* **search:** say "12 printings" on a collapsed tile, in the wall's own chip ([50dfafd](https://github.com/Msgaihede/mtg-grimoire/commit/50dfafd76d174758a2e259b43a467f6aaa2a2c83))


### Bug Fixes

* **decks:** align a wrapped stack to the pile above it, not to a virtual row ([1f9c8f3](https://github.com/Msgaihede/mtg-grimoire/commit/1f9c8f34c4fb91a26aafe23523083cb79d72db19))
* **decks:** align a wrapped stack to the pile above it, not to a virtual row ([6864178](https://github.com/Msgaihede/mtg-grimoire/commit/68641789d2b7c0cc47d8fa5aae13cd7ce590f390))
* **decks:** carry ImportItem.inactive into the undo journal test ([b1b9528](https://github.com/Msgaihede/mtg-grimoire/commit/b1b9528a586f64ca9cc99b161bc0136752a16d6a))
* **decks:** carry main move_card name arm into the undo step ([6b4fb90](https://github.com/Msgaihede/mtg-grimoire/commit/6b4fb903d73cf307a704995ac682771281a71e02))
* **decks:** price a deck card in the finish its printing is sold in ([89ae5a8](https://github.com/Msgaihede/mtg-grimoire/commit/89ae5a8c708bbf431dba87cb0daeefb0198e89fe))
* **decks:** price a deck card in the finish its printing is sold in ([3050d8a](https://github.com/Msgaihede/mtg-grimoire/commit/3050d8aee3a5264d05ef5448c7f903a71dcc57a8))
* **decks:** stop the editor's sr-only labels opening a window scrollbar ([d5fed47](https://github.com/Msgaihede/mtg-grimoire/commit/d5fed47a24257d8e29e4ab689a0d109935f455f5))
* **decks:** stop the editor's sr-only labels opening a window scrollbar ([892b255](https://github.com/Msgaihede/mtg-grimoire/commit/892b255b52a633fb767051f907dc9379a41011ec))

## [0.8.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.7.0...v0.8.0) (2026-08-15)


### Features

* **card:** right-click the open card and every printing under it ([295ddc7](https://github.com/Msgaihede/mtg-grimoire/commit/295ddc7ab1dc643ed078c97e46bfdcd182fc530c))
* **cards:** card_image_uri, the Scryfall CDN URL on request ([9cf2144](https://github.com/Msgaihede/mtg-grimoire/commit/9cf21441ee9a1bf3e7f5e6b40c0fbe5044c528c0))
* **card:** the card context menu ([a889476](https://github.com/Msgaihede/mtg-grimoire/commit/a88947661a7723efcde01a9dd8e4339bc5b53187))
* **card:** the deck picker is real nested submenus, and the write is the surface's ([47b40e7](https://github.com/Msgaihede/mtg-grimoire/commit/47b40e7b6b99c52c7008f0da3c95203c01b9e528))
* **card:** the deck picker wears the panel's row and reports a refusal ([1cf6074](https://github.com/Msgaihede/mtg-grimoire/commit/1cf60743ca93e1a95e162a8d927b7c8c463f5db7))
* **collection:** right-click a card, in the table and in the wall ([04a2a3d](https://github.com/Msgaihede/mtg-grimoire/commit/04a2a3d77f3780a36dbf16d0219f003fb1701ac0))
* **decks:** decklist export formatting ([92f3f2e](https://github.com/Msgaihede/mtg-grimoire/commit/92f3f2e49eb9bf7c602fd6145b46a947cd0dbaf4))
* **decks:** draw an auto-made pile only while it holds a card ([3aaf873](https://github.com/Msgaihede/mtg-grimoire/commit/3aaf8730557ca467ae474817745784c9a2bc5983))
* **decks:** draw an auto-made pile only while it holds a card ([f228b85](https://github.com/Msgaihede/mtg-grimoire/commit/f228b85d4971b7781d0c9b81be8ec892a22debdf))
* **decks:** draw category headings by format, and rail the maybeboard ([d1ab4fe](https://github.com/Msgaihede/mtg-grimoire/commit/d1ab4fe7f2b8525dc9e283bc5aba33de7d340cd2))
* **decks:** draw category headings by format, and rail the maybeboard ([44dcb7b](https://github.com/Msgaihede/mtg-grimoire/commit/44dcb7bf98264d01722c18d6b99d7141f3f2fcff))
* **decks:** every view hangs the card menu on the card ([cd3122d](https://github.com/Msgaihede/mtg-grimoire/commit/cd3122dda4f06e4954c6d7dfe39b84b2e778b065))
* **decks:** mark the picked card and the one that just landed ([28ae588](https://github.com/Msgaihede/mtg-grimoire/commit/28ae588954b122b3ade819bf63df282501f93a96))
* **decks:** mark the picked card and the one that just landed ([c102a44](https://github.com/Msgaihede/mtg-grimoire/commit/c102a4455d97301e766fc611f446ed45ba4245c5))
* **decks:** remove the per-card "Move to category" dropdown ([8f9b2a0](https://github.com/Msgaihede/mtg-grimoire/commit/8f9b2a0c29eebc1c39191b881f1b6602997eafab))
* **decks:** remove the per-card "Move to category" dropdown ([7f3053f](https://github.com/Msgaihede/mtg-grimoire/commit/7f3053f841dc967e22e803d8f5e4430804b8adaf))
* **decks:** rename a deck on its tile, and its settings over the gallery ([52cfd56](https://github.com/Msgaihede/mtg-grimoire/commit/52cfd56300b3618e4de26b6dadcf4363330c942d))
* **decks:** resize the card search column, and zoom that moves every step ([b00895a](https://github.com/Msgaihede/mtg-grimoire/commit/b00895ac3dea0b25b45c3be60655333754ad6703))
* **decks:** resize the card search column, and zoom that moves every step ([f4c4326](https://github.com/Msgaihede/mtg-grimoire/commit/f4c4326320e82a9f99b233f7c074f332b6a7b86e))
* **decks:** right-click a card in the deck editor ([73f46e6](https://github.com/Msgaihede/mtg-grimoire/commit/73f46e651fdef5e5c4540371992303501700638a))
* **decks:** right-click a category heading in the deck editor ([a883227](https://github.com/Msgaihede/mtg-grimoire/commit/a883227748de634761460543af6baf25cc69511a))
* **decks:** right-click a folder row, and reach both gallery menus by keyboard ([425a52d](https://github.com/Msgaihede/mtg-grimoire/commit/425a52d15e20a19c4792c21efb80b7a4fff2f76c))
* **decks:** start a new deck on the format you last created one in ([24cbe5b](https://github.com/Msgaihede/mtg-grimoire/commit/24cbe5bcabb6c35f99dbfccc7b2bf1c6fdb2d8b3))
* **decks:** start a new deck on the format you last created one in ([3540fd9](https://github.com/Msgaihede/mtg-grimoire/commit/3540fd9119794dbee49ce1e86fb666987895581f))
* **decks:** the category context menu, and an import aimed at one pile ([692e2e4](https://github.com/Msgaihede/mtg-grimoire/commit/692e2e418fdaa4175957838f92a25c3032956d10))
* **decks:** the deck and folder context menus ([b937be6](https://github.com/Msgaihede/mtg-grimoire/commit/b937be6b0d0eabc8405444a1401166779c936230))
* **decks:** the deck card's menu — Move to, the two zones, and its tag ([2a418ae](https://github.com/Msgaihede/mtg-grimoire/commit/2a418ae3af22fd51ac06041f516b27fb1d98503b))
* **decks:** the deckbuilder's sidebars become popup modals ([d1b7a8d](https://github.com/Msgaihede/mtg-grimoire/commit/d1b7a8d7cda742aba654b92d7da433ab9230c67f))
* **decks:** the export dialog ([ec978b1](https://github.com/Msgaihede/mtg-grimoire/commit/ec978b14d768612e4ddd2e67c872332cf7210198))
* **decks:** the keyboard opens the card menu too ([d1bbb27](https://github.com/Msgaihede/mtg-grimoire/commit/d1bbb27cf3f0d0158ec83f67cd162e1ed3a75110))
* **decks:** wire the editor to six dialogs from five toolbar buttons ([eaf0673](https://github.com/Msgaihede/mtg-grimoire/commit/eaf06734d336c7882e4ef187fe12b82c60df1878))
* **decks:** wire the export dialog and the aimed import into the editor ([2a74491](https://github.com/Msgaihede/mtg-grimoire/commit/2a74491c0d1d9ce64100678e00764c2d2bcce1ff))
* **export:** export_write_file, and two narrow permissions ([7b147f9](https://github.com/Msgaihede/mtg-grimoire/commit/7b147f926270fbe91996a2071a32880f7eb11288))
* give the first run the app's own mana line ([382b4a3](https://github.com/Msgaihede/mtg-grimoire/commit/382b4a3b76f3908a6b8c1b82d2374ff01c13d2b7))
* give the first run the app's own mana line ([a665f65](https://github.com/Msgaihede/mtg-grimoire/commit/a665f650000d33a3c01dfe6037cc6700f68df1a4))
* **ipc:** wrappers for card_image_uri and export_write_file ([096686c](https://github.com/Msgaihede/mtg-grimoire/commit/096686ca19d2552da3a8be229a28ccda089f7a6c))
* **links:** Scryfall and marketplace URLs, and the clipboard ([2eb333c](https://github.com/Msgaihede/mtg-grimoire/commit/2eb333cfcd387c629e05f6031fb87778ef84985e))
* **menu:** let a lazy body render real MenuItems into the cascade ([9954f71](https://github.com/Msgaihede/mtg-grimoire/commit/9954f71ce17970d95e4fe6cec9707914247f825c))
* **menu:** the context menu panel, its cascade and its provider ([200c710](https://github.com/Msgaihede/mtg-grimoire/commit/200c710f3cd69e9a3f3046efb6414ad47bbe4c3a))
* **menu:** the MenuItem model, and a depth in useDismissOnEscape ([2335964](https://github.com/Msgaihede/mtg-grimoire/commit/2335964ab292180f17e855c9d3ad00d9a1649f78))
* open the deck editor's card search on the deck's own format ([0732ea3](https://github.com/Msgaihede/mtg-grimoire/commit/0732ea3fe462503460bc1e42346ff440a6d41f76))
* open the deck editor's card search on the deck's own format ([c93ba5e](https://github.com/Msgaihede/mtg-grimoire/commit/c93ba5ed8209ee28e2b70b4f5d1df16cf36aaf83))
* **search:** filter by oracle id ([f51890e](https://github.com/Msgaihede/mtg-grimoire/commit/f51890e615728a7b2a8a1238279037b5db12707f))
* **search:** merge the Unplayable chip into the format select ([6c3a537](https://github.com/Msgaihede/mtg-grimoire/commit/6c3a537134e92376d87582ff168c6eb8a07181fb))
* **search:** merge the Unplayable chip into the format select ([5f71834](https://github.com/Msgaihede/mtg-grimoire/commit/5f718346a398ef12947015367309f8bb8ef6fc1a))
* **search:** right-click a card, in the wall and in the table ([c996b82](https://github.com/Msgaihede/mtg-grimoire/commit/c996b828c14b6562daaf9a3590eff9b7bd18df4d))
* **search:** view all printings of one card ([816f473](https://github.com/Msgaihede/mtg-grimoire/commit/816f47308786c5505e390c013d8f9a40a1d09587))
* **shell:** mount the app's one card-menu deck write, and give a refused add its own line ([e8f6f7e](https://github.com/Msgaihede/mtg-grimoire/commit/e8f6f7e8f81776876bbe8af417d7dfe54df916f0))
* **storybook:** answer the three plugin commands the page reaches ([18042f3](https://github.com/Msgaihede/mtg-grimoire/commit/18042f3045cd9831bdea7bd2289c00d45c90464b))
* **storybook:** the fake answers the branch's three new commands ([9e2788d](https://github.com/Msgaihede/mtg-grimoire/commit/9e2788df8044d2507ae0ac7ecf992f0975ac5a74))
* **ui:** enlarge the app shell one step ([07483fd](https://github.com/Msgaihede/mtg-grimoire/commit/07483fd7aab0ce149894a8c6a1164ede4bfe6a41))
* **ui:** enlarge the app shell one step ([bf98c3d](https://github.com/Msgaihede/mtg-grimoire/commit/bf98c3d09bfbdad69f64c32fcd5ab2fdeef8d163))
* **ui:** the card menu opens by keyboard, and three fixes it needed ([5d89fc7](https://github.com/Msgaihede/mtg-grimoire/commit/5d89fc7184ac9b06d9094a42bac9e12b8ecefa96))
* **wishlist:** right-click a wish, where there is a printing to ask about ([cf66d09](https://github.com/Msgaihede/mtg-grimoire/commit/cf66d09a6b9bcc5442b29777472f292736b5da5b))
* **zoom:** give every card section its own zoom, badge in its corner ([ea9b22c](https://github.com/Msgaihede/mtg-grimoire/commit/ea9b22ccf86b89d1470388aad834f2e09e6b653f))
* **zoom:** zoom the card section under the pointer, not the page ([e200cba](https://github.com/Msgaihede/mtg-grimoire/commit/e200cbac52f15f124dfdb479c656b4abfc16e437))


### Bug Fixes

* **auto-pr:** stop a local $pr shadowing the $Pr parameter ([c09da1f](https://github.com/Msgaihede/mtg-grimoire/commit/c09da1fc25b0e122fc5cbd00aa01ad0ebb15ffdc))
* **card:** disarm the deck read, and give the picker one write instead of ten ([63d33a5](https://github.com/Msgaihede/mtg-grimoire/commit/63d33a5d5f9e1609c62523a7fec91cc2cd2edc84))
* **card:** mount the deck write above the menu, not inside the shell ([664563f](https://github.com/Msgaihede/mtg-grimoire/commit/664563f36f1f0accdd8a21b381fcba1e3bac369c))
* **card:** the image URL command was blind to every double-faced printing ([305e2fe](https://github.com/Msgaihede/mtg-grimoire/commit/305e2fe4e5c4706818b32e1db8c9001ad1b4dc97))
* **card:** the printings row can take the caret back, and both View-all-printings arms are pinned ([0086a5a](https://github.com/Msgaihede/mtg-grimoire/commit/0086a5a7f89a203c011a13a0b5cfc7cbce973dea))
* **card:** View all printings says why it cannot, on the card the pane is on ([4fcf8b4](https://github.com/Msgaihede/mtg-grimoire/commit/4fcf8b4d6ad9e64764e7ba54039610377fbfea3e))
* **collection:** CollectionRow answers oracleId, end to end ([ebd63af](https://github.com/Msgaihede/mtg-grimoire/commit/ebd63af6a0a5a03c1a758660c938b0a287084657))
* correct what an unmatched \&lt;select&gt;\ value does, and two test gaps ([5e826f8](https://github.com/Msgaihede/mtg-grimoire/commit/5e826f821f519f4ba63363cdf05e8859ee6c21e2))
* correct what an unmatched `<select>` value does, and two test gaps ([e79a201](https://github.com/Msgaihede/mtg-grimoire/commit/e79a2012982fac247adacb639a1436fc162e7872))
* **decks:** a collapsed search panel runs no search, and the dialog plays wait for their first frame ([6593c3f](https://github.com/Msgaihede/mtg-grimoire/commit/6593c3f2e640cd95116e75a4bfd806ba28e1467c))
* **decks:** a layer the menu raised hands the caret back to the tile ([336ad1f](https://github.com/Msgaihede/mtg-grimoire/commit/336ad1fb5c9a1c061866878b3030fcf2ad949d18))
* **decks:** a zone row on the card that already fills it is greyed ([b01886a](https://github.com/Msgaihede/mtg-grimoire/commit/b01886a187c3b48c438a0dd582c0d6cdf0aa01bd))
* **decks:** carry the rule break's edge through the stacked card's data line ([9a57fba](https://github.com/Msgaihede/mtg-grimoire/commit/9a57fba21dee6eb23e966ff7683a186e1a6db5e9))
* **decks:** carry the rule break's edge through the stacked card's data line ([66572aa](https://github.com/Msgaihede/mtg-grimoire/commit/66572aaaebee08a7d6b9f36eea2c1ae7dda2fae6))
* **decks:** clear a refused category delete before the next Delete… opens ([c4a6b8a](https://github.com/Msgaihede/mtg-grimoire/commit/c4a6b8ac8b356617a191ef2516f19ea4bc5e57c0))
* **decks:** clear stale Copied status and report clipboard refusals ([7bf3f22](https://github.com/Msgaihede/mtg-grimoire/commit/7bf3f222546e5f573535b3a11abc521ccf9fda62))
* **decks:** draw every stack as a flex item so the desk fills its width ([e98143d](https://github.com/Msgaihede/mtg-grimoire/commit/e98143d9f782deaa3b0f42c87c64ef9c5cd36ef7))
* **decks:** draw the Tag card list through the app's collator ([8df1c02](https://github.com/Msgaihede/mtg-grimoire/commit/8df1c02a99bf4b65959d17545b7d5e1bb7b6f4e2))
* **decks:** fold the panel menu pair into one case, and say what the family holds ([76ff36d](https://github.com/Msgaihede/mtg-grimoire/commit/76ff36da362dbbdd7e3911bdf50ed39e853d9154))
* **decks:** give a "Move to" destination the caret hand-back every other row has ([84c3839](https://github.com/Msgaihede/mtg-grimoire/commit/84c38391c59052ff933b4b916d70843fc108b7e4))
* **decks:** grow the deck builder instead of scrolling it ([f28d8e1](https://github.com/Msgaihede/mtg-grimoire/commit/f28d8e1e3c3cbf8c3cd10273180a2be402d413f1))
* **decks:** grow the deck builder instead of scrolling it ([e2517b4](https://github.com/Msgaihede/mtg-grimoire/commit/e2517b4e43a60f6d2b77c363972b2bdc42c7a539))
* **decks:** mount the search panel on the reader's press, hide it on the rail ([443f13f](https://github.com/Msgaihede/mtg-grimoire/commit/443f13f6f07b14db4f9d34119ee61bd2c6765af5))
* **decks:** one answer about where a deck is filed, and the menu on the tile ([f61d3a0](https://github.com/Msgaihede/mtg-grimoire/commit/f61d3a05aa48ecac6ca818c7a800655e1aa10e69))
* **decks:** pad the deck editor's ribbon so the name field's focus ring is not clipped ([61be755](https://github.com/Msgaihede/mtg-grimoire/commit/61be755a41f284f30b848c79c64a0d926f21e51b))
* **decks:** pad the deck editor's ribbon so the name field's focus ring is not clipped ([029ee14](https://github.com/Msgaihede/mtg-grimoire/commit/029ee140ebfc348b7599fea2626a0b9cbb449146))
* **decks:** point the reachability claims at the surviving "Add to" select ([61b261f](https://github.com/Msgaihede/mtg-grimoire/commit/61b261fd07aa7bb7eeae448aeeea5579a6fa66c9))
* **decks:** stacks fill the desk's width, and the deck builder stops scrolling sideways ([3105282](https://github.com/Msgaihede/mtg-grimoire/commit/3105282984d3ad60e3a79a1d43e5b5e751fa55ca))
* **decks:** the caret comes back from a menu-opened dialog, and a refused delete is visible ([c35e5c1](https://github.com/Msgaihede/mtg-grimoire/commit/c35e5c174d80ca44d7a1860ebbf7f1ecf4116007))
* **decks:** the caret comes back to the card, and the tag create outlives the menu ([364c6d8](https://github.com/Msgaihede/mtg-grimoire/commit/364c6d83e08d3c23dd6966cdeab25cd6e65034b9))
* **decks:** the export layer gets tests, a title, and the doc that governs it ([574a5aa](https://github.com/Msgaihede/mtg-grimoire/commit/574a5aa2fcb423ffddda621d3f7fafe94f878b1b))
* **decks:** the move menu greys its inert rows properly, and says a refused read ([4925141](https://github.com/Msgaihede/mtg-grimoire/commit/4925141aad1ae86075b60c5278dff8cad741e845))
* **decks:** the table band declares the height its rename field needs ([0825e54](https://github.com/Msgaihede/mtg-grimoire/commit/0825e5459b7b0ac3203174fe797315fd25686cb0))
* keep the filter row still by always drawing Reset all ([e1af939](https://github.com/Msgaihede/mtg-grimoire/commit/e1af939f39977c8da83f9bdd876d1269a2323470))
* keep the filter row still by always drawing Reset all ([6ba4381](https://github.com/Msgaihede/mtg-grimoire/commit/6ba43811338cff320fc78c5840e9a09f36c3cdd5))
* **links:** name the unverified marketplaces instead of leaving them silent ([016cf21](https://github.com/Msgaihede/mtg-grimoire/commit/016cf2156bb55a5446c264e9e6bb4d1f79f787b8))
* **mcp:** install the bridge plugin so the Tauri MCP can connect ([f79a417](https://github.com/Msgaihede/mtg-grimoire/commit/f79a417ef7bda93ec9ee4cf52b9a265a84425ab1))
* **mcp:** install the bridge plugin so the Tauri MCP can connect ([fd7fd66](https://github.com/Msgaihede/mtg-grimoire/commit/fd7fd669642750a6d6fe4d32ce23a7b454ca5841))
* **menu:** a pointer sweep must not collapse a panel being typed in ([545a5b7](https://github.com/Msgaihede/mtg-grimoire/commit/545a5b75192a6f73bf3eb9bf4fac5acb7c0f22ad))
* **menu:** ctx.close hands the caret back, and types.ts stops promising type-ahead ([2cdb0ff](https://github.com/Msgaihede/mtg-grimoire/commit/2cdb0ff6315a99cdc0a96060e77c1833660f5b53))
* **menu:** disarm a pending hover when the cascade moves under it ([f0ce2ab](https://github.com/Msgaihede/mtg-grimoire/commit/f0ce2ab8f5c200d6894f6d22f8bbdc319f67a45a))
* **menu:** disarm a pending hover when the panel is handed a new menu ([aba4514](https://github.com/Msgaihede/mtg-grimoire/commit/aba4514c522b70fedf88ad09f28538ac3d07dcc9))
* **menu:** flip a submenu against its own width, not against the 224px floor ([4a8b324](https://github.com/Msgaihede/mtg-grimoire/commit/4a8b32443d65c76857a5e41d002d76ce76536de9))
* **menu:** give the caret keys back to a text field inside a panel ([815fcbb](https://github.com/Msgaihede/mtg-grimoire/commit/815fcbb0f470248561244f9e29c84e4a6af0606e))
* **menu:** hand the caret back when a hover collapses the panel it is in ([3f712be](https://github.com/Msgaihede/mtg-grimoire/commit/3f712bed088a57a1b4f2a765d1a136d947baced1))
* **menu:** hand the caret back when a scroll or a resize closes the menu ([964852e](https://github.com/Msgaihede/mtg-grimoire/commit/964852ef557bd17e2996c7299bad092de4db1138))
* **menu:** keep the native menu in text fields, and make hover close ([32d3572](https://github.com/Msgaihede/mtg-grimoire/commit/32d35724dff5372cb4f125b4545f0f6e9a2f646c))
* **menu:** latch onDismiss in a ref so only mount order moves the stack ([cebe0fc](https://github.com/Msgaihede/mtg-grimoire/commit/cebe0fcbd2cc7ee55a794ce2310f63b7f73661b5))
* **menu:** let a card tile take the caret the menu hands back ([a5d8310](https://github.com/Msgaihede/mtg-grimoire/commit/a5d83108f251fbc5946ef980968ea23f9e9c72fa))
* **menu:** mount the menu providers in the workbench, and stop a comment emitting a z-index ([9d2e32f](https://github.com/Msgaihede/mtg-grimoire/commit/9d2e32f0c53ec1b69748d270b706e6c46bca8699))
* **menu:** put a panel field on the caret walk, and narrow the guard ([5f9a2d6](https://github.com/Msgaihede/mtg-grimoire/commit/5f9a2d68fcf31a96954dce4f5f9c0185e387ff76))
* **menu:** re-measure a submenu when its lazy body changes size ([0ed05ad](https://github.com/Msgaihede/mtg-grimoire/commit/0ed05ad498515b29fdedf8cedd64db0a7bfd5fb6))
* **menu:** Tab closes the menu instead of leaving it open behind you ([bb670ac](https://github.com/Msgaihede/mtg-grimoire/commit/bb670ac3e5b30513a1a44817ff98511ce6d8f535))
* **running-the-app:** the un-adopted grace window was dead outside a US culture ([464d03f](https://github.com/Msgaihede/mtg-grimoire/commit/464d03f51e920a3c35515a14da944c2f3e220960))
* **search:** draw a grouped tile's printing count as the deck's quantity badge ([261a07e](https://github.com/Msgaihede/mtg-grimoire/commit/261a07eb9c458ea8ce4730814ea3c410da03149c))
* **search:** draw a grouped tile's printing count as the deck's quantity badge ([4835036](https://github.com/Msgaihede/mtg-grimoire/commit/4835036f77f463bdfed9718d42b64dc9b8f7a945))
* **search:** oracle_id filter fails open on blank, not closed ([14e7976](https://github.com/Msgaihede/mtg-grimoire/commit/14e79761a61663520739a5b17b27f2f91cd494e1))
* **search:** pin the card chip's guard, and bound its width ([731cc7c](https://github.com/Msgaihede/mtg-grimoire/commit/731cc7c28b15cc3556150ef707c6bdb9d9c1a051))
* **search:** the oracle-id plan test could not fail ([3e42d70](https://github.com/Msgaihede/mtg-grimoire/commit/3e42d702d88db9227eb46cf663eaa55333df8fb6))
* **search:** wrap the mana-value chips so the deck builder stops scrolling sideways ([08fc5d9](https://github.com/Msgaihede/mtg-grimoire/commit/08fc5d9beb93cd89569437f768dcf1d7544a4033))
* **storybook:** `lea 288` is Island, not Sol Ring ([691e17c](https://github.com/Msgaihede/mtg-grimoire/commit/691e17c6354c73974a80a09fbf63a413bdf7ebfb))
* **storybook:** the core mock does not reach inside node_modules ([c9e7109](https://github.com/Msgaihede/mtg-grimoire/commit/c9e7109c0cf77a4befbedcfcf73cb4be32266c8c))
* **zoom:** anchor the badge to the initial containing block, not the window ([73d1d78](https://github.com/Msgaihede/mtg-grimoire/commit/73d1d78e561e7e00e7baa34f0c37ce58c8e4f2d5))

## [0.7.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.6.0...v0.7.0) (2026-08-14)


### Features

* add a card zoom ladder and the ctrl+wheel gesture behind it ([bd60bb7](https://github.com/Msgaihede/mtg-grimoire/commit/bd60bb7958ffc76f5b4a471c4e8c25bf6100c429))
* auto-merge main into worktrees and resolve conflicts in place ([0498ac5](https://github.com/Msgaihede/mtg-grimoire/commit/0498ac536f7b2b6cb7383be4a387efefd6e6381e))
* create a whole deck from the New deck dialog ([4496811](https://github.com/Msgaihede/mtg-grimoire/commit/4496811ffb36525f6f79aca70d87a74061ca3322))
* create a whole deck from the New deck dialog ([22ae798](https://github.com/Msgaihede/mtg-grimoire/commit/22ae7986d47208eba657a750eef33e0ceccdd1b0))
* crown game changers on the card search cards ([37f9fc1](https://github.com/Msgaihede/mtg-grimoire/commit/37f9fc18bc0cd6a72d1194700e893c5abf84a839))
* crown game changers on the card search cards ([1be287c](https://github.com/Msgaihede/mtg-grimoire/commit/1be287c8a74a3fb940170e24d11c7b8df2677976))
* ctrl+scroll zoom for the card sections ([51efffa](https://github.com/Msgaihede/mtg-grimoire/commit/51efffa38fc884a9687c2e5b9345c374c3f22ddb))
* **decks,search:** an X mana category ([02566be](https://github.com/Msgaihede/mtg-grimoire/commit/02566be8b3e2758d7cf0e83efb98d944c11e702d))
* **decks,search:** an X mana category ([09ea7db](https://github.com/Msgaihede/mtg-grimoire/commit/09ea7dbb9d8d717728774224e4a0119829fd498b))
* **decks:** carry the set's name on a deck card ([2531667](https://github.com/Msgaihede/mtg-grimoire/commit/2531667a2363226c88130f8a2e203f0cdb0c225c))
* **decks:** draw no heading for an empty category ([ce4c3e7](https://github.com/Msgaihede/mtg-grimoire/commit/ce4c3e75ed264f5889f240423eb02dec687e0ef5))
* **decks:** draw the stack's card from the CardStack.dc.html canvas ([374ebcc](https://github.com/Msgaihede/mtg-grimoire/commit/374ebccad1052a15703601db0f5ec3e3cfac56eb))
* **decks:** draw the stack's card from the CardStack.dc.html canvas ([5cf6ea1](https://github.com/Msgaihede/mtg-grimoire/commit/5cf6ea1b22f4b6fe3ee7a70bfd4a413eec647b2d))
* **decks:** drop the card stacks' resting border, pin the sideboard right ([a3f2c8d](https://github.com/Msgaihede/mtg-grimoire/commit/a3f2c8dc6bd3acc92e5bffdf5b013826bcb7e7d3))
* **decks:** drop the card stacks' resting border, pin the sideboard right ([cf13568](https://github.com/Msgaihede/mtg-grimoire/commit/cf135684f54c2d2b84e258b72f019e810ab9e59e))
* **decks:** file cards by what they do, not by what they are ([c98e8fc](https://github.com/Msgaihede/mtg-grimoire/commit/c98e8fc060e942cdd3e6fe72d5cbc10093750996))
* **decks:** file cards by what they do, not by what they are ([7c07595](https://github.com/Msgaihede/mtg-grimoire/commit/7c075956f3157e38c105b7c1cffc087cc8d2d85a))
* **decks:** wrap the deck views' columns and pin the Sideboard right ([16b76de](https://github.com/Msgaihede/mtg-grimoire/commit/16b76de46449721858862460ba606ce6a47ca943))
* **decks:** wrap the deck views' columns and pin the Sideboard right ([2b6e5d5](https://github.com/Msgaihede/mtg-grimoire/commit/2b6e5d51c1c394506b1a6552064a2f571883f8c4))
* group card printings four ways, view the foil, swap by clicking ([e121561](https://github.com/Msgaihede/mtg-grimoire/commit/e1215611990a2be107cc246d6ceaf70f97c53743))
* group card printings four ways, view the foil, swap by clicking ([5eeebea](https://github.com/Msgaihede/mtg-grimoire/commit/5eeebea1ee420a3bde8626cb49bd19afaa60d5e0))
* move the deck stats under the deck as a static band ([e60097e](https://github.com/Msgaihede/mtg-grimoire/commit/e60097e953f2adfa7526caf57490c6bb337c1ea8))
* move the deck stats under the deck as a static band ([7635fa6](https://github.com/Msgaihede/mtg-grimoire/commit/7635fa605063b4fac1b6eede7414119d54d98282))
* order every option list alphabetically, dead facets last ([554780e](https://github.com/Msgaihede/mtg-grimoire/commit/554780e2c1a2e0a3bde24d633724eef217ca926e))
* order every option list alphabetically, dead facets last ([0423af0](https://github.com/Msgaihede/mtg-grimoire/commit/0423af0c18ab4b7028f8e43c7658d1e552881974))
* remember each deck's tab, grouping and sort; theory takes the deck ([f80e519](https://github.com/Msgaihede/mtg-grimoire/commit/f80e5197d9c0867c973321597101b5a95a391892))
* remember each deck's tab, grouping and sort; theory takes the deck ([a01aab7](https://github.com/Msgaihede/mtg-grimoire/commit/a01aab7938419fbc26c769082befea4cdddd2fa5))
* represent a collapsed search row with the cheapest printing of its latest release ([a7d3fda](https://github.com/Msgaihede/mtg-grimoire/commit/a7d3fdaaa653cda622c089d28a942a35d18fff42))
* represent a collapsed search row with the cheapest printing of its latest release ([59afed5](https://github.com/Msgaihede/mtg-grimoire/commit/59afed55df137319fb1ad2eb351309111a717934))
* **search:** hide the printings no format allows, behind a chip that brings them back ([e9a6f19](https://github.com/Msgaihede/mtg-grimoire/commit/e9a6f19e6d388dd6752440babb17acf252b2730e))
* **search:** hide the printings no format allows, behind a chip that brings them back ([79d52bc](https://github.com/Msgaihede/mtg-grimoire/commit/79d52bc63cff8e77fedc37eae8735d32fa822ba0))
* show the zoom level while zooming, and fade it when it stops ([68b2e3e](https://github.com/Msgaihede/mtg-grimoire/commit/68b2e3e57c38223a73cac98d40421f3b8a48839c))
* suggest up to five cards in the deck editor's quick add ([f21df30](https://github.com/Msgaihede/mtg-grimoire/commit/f21df30876919c0961d90bd99981950b342a5522))
* suggest up to five cards in the deck editor's quick add ([b1d9b35](https://github.com/Msgaihede/mtg-grimoire/commit/b1d9b3584ef685e2b150f31c5b68fc685c404d8a))
* zoom the card sections, and only the card sections ([28be1fc](https://github.com/Msgaihede/mtg-grimoire/commit/28be1fc7ba606ce6bc22435cccc6fc3dc1adc514))


### Bug Fixes

* carry the zoom through the data line main added to the stack card ([e28afa3](https://github.com/Msgaihede/mtg-grimoire/commit/e28afa3ab8bbe63afa979c1d7c6c50a303060cb6))
* **decks:** clear the tag-refresh line, and stop the picker saying "by card type" ([0d1a943](https://github.com/Msgaihede/mtg-grimoire/commit/0d1a943dd4cdd56eda00a60e2f413ebc195341f1))
* slow the deck stack's flip-through so the eye can follow a card ([d822243](https://github.com/Msgaihede/mtg-grimoire/commit/d8222435e5928593a5bbf43efefc7cc1570f66af))
* slow the deck stack's flip-through so the eye can follow a card ([9e944c3](https://github.com/Msgaihede/mtg-grimoire/commit/9e944c379a129c6d0560c4245287af084b758fa8))

## [0.6.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.5.0...v0.6.0) (2026-08-12)


### Features

* add the marketplace model and currency-aware price formatting ([6afcfd0](https://github.com/Msgaihede/mtg-grimoire/commit/6afcfd0eaf873cac3fabe8ea09d285936374576d))
* choose the card marketplace prices are quoted from ([cf5802f](https://github.com/Msgaihede/mtg-grimoire/commit/cf5802fb3f80912ef66e0a21182906432fe186dd))
* commit a whole decklist in one transaction and one allocation ([caac69a](https://github.com/Msgaihede/mtg-grimoire/commit/caac69adfba305ed0e97f524c6f340123f55f523))
* create a deck in a modal ([47be282](https://github.com/Msgaihede/mtg-grimoire/commit/47be282a89814a01e4203112bf2679c141814cb7))
* draw a deck card as the whole card, not the art crop ([c4e3647](https://github.com/Msgaihede/mtg-grimoire/commit/c4e36476fccab170158e096786abc34d6e91d2e6))
* draw every price in the selected marketplace currency ([0b58514](https://github.com/Msgaihede/mtg-grimoire/commit/0b5851474f8e3dee668150de50b631b811b5fd19))
* file an uncategorised deck add by its card type ([5a1dbe3](https://github.com/Msgaihede/mtg-grimoire/commit/5a1dbe3cf28a60eb9653bbdf19215097069df381))
* give every overlay, popup and the card pane an enter and an exit ([c66e74a](https://github.com/Msgaihede/mtg-grimoire/commit/c66e74a9c16b9be36f2e2a611fd0a5ca2f5f2a59))
* give the app a motion vocabulary ([600fc77](https://github.com/Msgaihede/mtg-grimoire/commit/600fc77bc43372c393328a4c7151f68fec30b700))
* import a deck from the gallery or from the open deck ([d4d4b68](https://github.com/Msgaihede/mtg-grimoire/commit/d4d4b6892f753941ba6fbacb06b828fd327aa010))
* import decklists into new and existing decks ([9d6a408](https://github.com/Msgaihede/mtg-grimoire/commit/9d6a4085d8c8636cd7f635ba3e4e06affda5af32))
* mirror the three deck-import commands in ipc.ts ([6bdd220](https://github.com/Msgaihede/mtg-grimoire/commit/6bdd220637cb193d5cb9f36c414ff7a29249e665))
* one price per row, and the two feeds in the UI ([a5108ab](https://github.com/Msgaihede/mtg-grimoire/commit/a5108ab1993fb277bb3e0bfda0aa808c58932f2a))
* parse decklists into lines, sections and issues ([901b9fd](https://github.com/Msgaihede/mtg-grimoire/commit/901b9fdf918d38cfc3bd36c2f87f1bd320eed701))
* paste or load a decklist, preview it, and import it ([adf77ae](https://github.com/Msgaihede/mtg-grimoire/commit/adf77ae6f14f7a59d149558a6fee76d15f4158db))
* plan a decklist into categories and a commander choice ([d6a75f7](https://github.com/Msgaihede/mtg-grimoire/commit/d6a75f72d20d57b6c0908ae937fcf50a60535f8a))
* press feedback, a rotating sort arrow and status lines that grow ([68e7433](https://github.com/Msgaihede/mtg-grimoire/commit/68e7433d5ad2d05450b8a3e43a9feac3c292a0c7))
* price from the Card Kingdom and Mana Pool bulk feeds ([9cff624](https://github.com/Msgaihede/mtg-grimoire/commit/9cff6249201caaa47af7c30576bf70e7972b4796))
* price from the Card Kingdom and Mana Pool bulk feeds ([85d6f65](https://github.com/Msgaihede/mtg-grimoire/commit/85d6f653739c5367e1dc2d190bd7aa2c5c5ac9d6))
* price the card pane per finish at the selected marketplace ([6ed6ad2](https://github.com/Msgaihede/mtg-grimoire/commit/6ed6ad298e63a19cceff95ce01b6d2790edbf1dc))
* quote prices in the selected marketplace currency ([b5c836b](https://github.com/Msgaihede/mtg-grimoire/commit/b5c836b9994ac95ae95db4251f1808f98b132103))
* read a decklist file by path, capped and lossy ([c9328e8](https://github.com/Msgaihede/mtg-grimoire/commit/c9328e81f7431c9ee607cd015f3adada9bef9d6f))
* resolve decklist names to printings, preferring ones you own ([39542ae](https://github.com/Msgaihede/mtg-grimoire/commit/39542ae3fd05344f27c6df1f378270d0f8ea245c))
* **skills:** exclusive app and storybook locks for parallel worktrees ([aa9763b](https://github.com/Msgaihede/mtg-grimoire/commit/aa9763b08355d5c2c27903655457ec4f972d061f))
* word an import in the deck's history ([0586b42](https://github.com/Msgaihede/mtg-grimoire/commit/0586b42cce975e70772b383bcbf3713bee86d360))


### Bug Fixes

* a resolved printing hint must still name the card the line named ([270725c](https://github.com/Msgaihede/mtg-grimoire/commit/270725c733d036d58904270470b0ef2da69de9f7))
* bound the run-loop deadlines in running-the-app skill ([37d5558](https://github.com/Msgaihede/mtg-grimoire/commit/37d55589d46fa34dac18ef4aa0ddee8ef447beb5))
* count the import preview's piles over what will actually be written ([93fb575](https://github.com/Msgaihede/mtg-grimoire/commit/93fb5759ab9c2ae32f5603f6d45884cbf7ef87a6))
* **decks:** hover intent for the card stack, and motion across the app ([7927eb8](https://github.com/Msgaihede/mtg-grimoire/commit/7927eb80b6cd278b663cb33571737d600f67ab76))
* drop unit_price_usd from ImportMatch rather than pair it ([a0134ad](https://github.com/Msgaihede/mtg-grimoire/commit/a0134ad2375123b6b1359a6f86c01c32df327186))
* give MOXFIELD_LIST real printing hints ([c697b56](https://github.com/Msgaihede/mtg-grimoire/commit/c697b56cb70ed28a5c0b5aaa0c9329c25de3b138))
* give the deck stack hover intent, so a sweep lands on the card it aimed at ([9eda78d](https://github.com/Msgaihede/mtg-grimoire/commit/9eda78dc8c84054f360ed6beb532265e8ad4d948))
* hide console windows from spawned dev-server processes ([0997798](https://github.com/Msgaihede/mtg-grimoire/commit/0997798134ea35ddf285ef6201980be3b86548a2))
* keep the deck stack stacked while a card opens ([67a4175](https://github.com/Msgaihede/mtg-grimoire/commit/67a417517b41946b4aaed73d7aefb5302b1b0748))
* keep the deck stack stacked while a card opens ([a7ea6a4](https://github.com/Msgaihede/mtg-grimoire/commit/a7ea6a4e86022459df64442628b800a1fe3ecba9))
* make every decklist-resolution arm an indexed lookup ([6aa0a97](https://github.com/Msgaihede/mtg-grimoire/commit/6aa0a97783d2583d19b30cc62896cf70f14266b2))
* make the FTS escaping test discriminate, and correct two counts ([255a0c7](https://github.com/Msgaihede/mtg-grimoire/commit/255a0c7bc90c5f1eaa66ef1923d252ef1512d346))
* prefer an English printing when a decklist line names no set ([91daef1](https://github.com/Msgaihede/mtg-grimoire/commit/91daef1b5eb88f74c40b4751d55ebc8afdc5232c))
* say only what the flip-through story can see ([6828396](https://github.com/Msgaihede/mtg-grimoire/commit/6828396f27ae11990f018f9664705df9e80f85d0))
* **skills:** close eight review findings on the worktree lock ([1569df3](https://github.com/Msgaihede/mtg-grimoire/commit/1569df3d7cd1d581ccb3838d941fe335344dfcd9))
* **skills:** close the "I'll offer to release it" loophole ([c8b19b3](https://github.com/Msgaihede/mtg-grimoire/commit/c8b19b333dded9eeb52dcb536ebc3779ef84dfd8))
* **skills:** make the lock race test deterministic instead of scheduler luck ([88e7f21](https://github.com/Msgaihede/mtg-grimoire/commit/88e7f217fb8ab45fbd7b43075f6752b23d757949))
* **skills:** make the Storybook recipe actually run on this machine ([1c42863](https://github.com/Msgaihede/mtg-grimoire/commit/1c4286376b729b0bd0fa824253ade20f265305be))
* split a decklist on a lone carriage return, and pin the marker loop ([8d9fc55](https://github.com/Msgaihede/mtg-grimoire/commit/8d9fc558762617e20c9538a8b7d5072b224ba43d))
* stop the quantity field drawing its own spinner steps ([bed2ca5](https://github.com/Msgaihede/mtg-grimoire/commit/bed2ca53b889c43c8146cc5710d49d9cf0c12efb))
* tween the press feedback, which Tailwind v4 was snapping ([9b3359f](https://github.com/Msgaihede/mtg-grimoire/commit/9b3359f459f851f31fadbdca3043c35904670f35))

## [0.5.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.4.0...v0.5.0) (2026-08-11)


### ⚠ BREAKING CHANGES

* **decks:** hand the frontend categories where it had zones
* **decks:** address deck cards by category instead of zone

### Features

* **activity:** a provider, a registration hook, and the appearance delay ([46c7deb](https://github.com/Msgaihede/mtg-grimoire/commit/46c7deb50a4e13fd388436aacdbfe43cc4a3faac))
* **activity:** register what the app is doing, and rank it ([f77a049](https://github.com/Msgaihede/mtg-grimoire/commit/f77a0495aaae86ed9362894334efc107a8140eff))
* **cards:** mark foil printings on the art, and price them with a glyph ([c551fe0](https://github.com/Msgaihede/mtg-grimoire/commit/c551fe00aaaf77fa759fed4c92a00623b9085403))
* **decks:** address deck cards by category instead of zone ([360f693](https://github.com/Msgaihede/mtg-grimoire/commit/360f693bc172f0a8f8682c05e672967e44b773b6))
* **decks:** categories, tags and folders ([ae011b6](https://github.com/Msgaihede/mtg-grimoire/commit/ae011b6625e1575f11baa8f4cae299c3f15e5e55))
* **decks:** custom deck cover images ([c2fb6aa](https://github.com/Msgaihede/mtg-grimoire/commit/c2fb6aad4cd379b0ecbc39607d3a5e99209c9724))
* **decks:** deck settings, notes and cover picking ([46ca220](https://github.com/Msgaihede/mtg-grimoire/commit/46ca2209de46e92452ef3ac7840840649da06fc1))
* **decks:** give the cards their editing controls back ([c529d46](https://github.com/Msgaihede/mtg-grimoire/commit/c529d4680cc3569d07f5a65eddc23582ff9b668e))
* **decks:** grouping, sorting, auto-category and audit-text rules ([d0fcdaa](https://github.com/Msgaihede/mtg-grimoire/commit/d0fcdaa741dcbe47272cc6a779ae91b2b1e653ba))
* **decks:** hand the frontend categories where it had zones ([0afd326](https://github.com/Msgaihede/mtg-grimoire/commit/0afd3266524c9c3ecee2207a386c5f90cc007234))
* **decks:** hooks for categories, tags, folders and history ([f0a6c4d](https://github.com/Msgaihede/mtg-grimoire/commit/f0a6c4d7ace82c5b7d151d08397ff660749df912))
* **decks:** live and theory deck variants with a difference list ([fc61e17](https://github.com/Msgaihede/mtg-grimoire/commit/fc61e170122f8f058ccb585b8827246e38c8265c))
* **decks:** manage categories and tags ([2a2d9a0](https://github.com/Msgaihede/mtg-grimoire/commit/2a2d9a026b0a225d9f2fe07f14022eed3ce2a088))
* **decks:** one drop-target vocabulary across the four views ([1787aa8](https://github.com/Msgaihede/mtg-grimoire/commit/1787aa8a06e02046639a799f0a56df35740b1282))
* **decks:** organise decks into folders ([e4d988b](https://github.com/Msgaihede/mtg-grimoire/commit/e4d988bb39389047015542e5468a45b8b9070ac5))
* **decks:** record every deck change in an audit log ([d259372](https://github.com/Msgaihede/mtg-grimoire/commit/d25937234b938213846b77dc304ccec83b501178))
* **decks:** rename a folder, and move the folder write beside its siblings ([322c2ea](https://github.com/Msgaihede/mtg-grimoire/commit/322c2ea686ddb348cea643cfa630da2b3c98caac))
* **decks:** stack, table, text and grid views ([45abe98](https://github.com/Msgaihede/mtg-grimoire/commit/45abe987d45da3d26fb39fba3819487c82ab2118))
* **decks:** the card stack ([b92d5f5](https://github.com/Msgaihede/mtg-grimoire/commit/b92d5f5f3e79a250e1e790356e93c2ce8a6eb9f7))
* **decks:** the deck history drawer ([767895f](https://github.com/Msgaihede/mtg-grimoire/commit/767895f2b6e49d9efd103b902ff528bbfd474655))
* **decks:** the rebuilt deck editor ([ea70573](https://github.com/Msgaihede/mtg-grimoire/commit/ea70573e66f701ba4b74dc7238433f5813b2a5eb))
* **decks:** the theory-to-live difference list ([147944a](https://github.com/Msgaihede/mtg-grimoire/commit/147944a2451a0de750cf5de3fe58d6bc8f9bb09d))
* **errors:** record what fails, where anyone can see it (schema v9) ([1ddc24b](https://github.com/Msgaihede/mtg-grimoire/commit/1ddc24b50ad4657f455757fd378d65c39b650bf6))
* **ipc:** mirror the category, tag, folder, audit and theory contract ([c6b505d](https://github.com/Msgaihede/mtg-grimoire/commit/c6b505d9dd3d0f9b321f2953c1009b2be49f3ce5))
* **ribbon:** drive the activity line from the registry ([35e4385](https://github.com/Msgaihede/mtg-grimoire/commit/35e4385b149a099bd921a66bc8478aad60383950))
* **ribbon:** say what the app is doing while the mana line fills ([0e7626d](https://github.com/Msgaihede/mtg-grimoire/commit/0e7626d9a0d25e9ed46efc07c0e80a7d5e5b4289))
* **schema:** index cards for the collapsed search ([f4378d8](https://github.com/Msgaihede/mtg-grimoire/commit/f4378d824902db577999bd9834557b2d6f1e2fd8))
* **schema:** v7 replaces the deck zone with user-owned categories ([25d0f5b](https://github.com/Msgaihede/mtg-grimoire/commit/25d0f5b74b3c804a881c6a511a1402e036b94e71))
* **scryfall:** pace, back off and retry against the published API limits ([3ca03bf](https://github.com/Msgaihede/mtg-grimoire/commit/3ca03bfd82079c2e551c14cda31ed3bd51d2e307))
* **search:** add legal_mask and widen the collapse index to cover filters ([4074c29](https://github.com/Msgaihede/mtg-grimoire/commit/4074c2922a33fce9183063af5bca0c2e7e20428f))
* **search:** add the bitset the card index counts with ([a5a205e](https://github.com/Msgaihede/mtg-grimoire/commit/a5a205ef0e31b245eadc990750558d9ad5155a89))
* **search:** add the facet_cards command and its mirror ([1486a4c](https://github.com/Msgaihede/mtg-grimoire/commit/1486a4c3243896de0d0a7e04d178fb4563852999))
* **search:** build the card index at launch and after every sync ([ac78361](https://github.com/Msgaihede/mtg-grimoire/commit/ac78361129edfc2c4ef253b35716a06ce8acbe3c))
* **search:** build the in-memory card index ([4db72a9](https://github.com/Msgaihede/mtg-grimoire/commit/4db72a921b20c332f40035573b47c375be1be92f))
* **search:** carry a printing count and a price range on every row ([faab019](https://github.com/Msgaihede/mtg-grimoire/commit/faab01965c917c4fe9980a778fb3fa39aca2a03f))
* **search:** collapse printings into one row per card ([bd4a8d4](https://github.com/Msgaihede/mtg-grimoire/commit/bd4a8d47c649d4fb13ea152224760a8f21104517))
* **search:** count facets over the card index ([b3f1f2f](https://github.com/Msgaihede/mtg-grimoire/commit/b3f1f2f114e2383634a89be6bf894f3f4b085515))
* **search:** grey the filter options this search cannot reach ([0bc4338](https://github.com/Msgaihede/mtg-grimoire/commit/0bc4338082f6127653945abc7d5da129ac5f0bca))
* **search:** grey the filter options this search cannot reach ([79f2ab3](https://github.com/Msgaihede/mtg-grimoire/commit/79f2ab33e21cd550223c0a4a23b115d74499c3d2))
* **search:** map Scryfall legalities onto one frozen bitmask ([09ef726](https://github.com/Msgaihede/mtg-grimoire/commit/09ef72685fc541fe56b1902c06489791c15af6a0))
* **search:** show one row per card, with a way back to the printings ([f6792bf](https://github.com/Msgaihede/mtg-grimoire/commit/f6792bfb28878dd4507a37fd7d866c004f086965))
* **search:** show what a collapsed row stands for ([62ba194](https://github.com/Msgaihede/mtg-grimoire/commit/62ba194421119d759a10bd0f00ef2f564e66a422))
* **search:** sort and rank a collapsed search ([8c339cf](https://github.com/Msgaihede/mtg-grimoire/commit/8c339cf5ad5f1a8413ff105b7772fa848148a354))
* **settings:** show the error log, with repeats folded ([da3090d](https://github.com/Msgaihede/mtg-grimoire/commit/da3090dc1d8615cfa8335d7c0395854ec077f832))


### Bug Fixes

* **cards:** make the foil sheen visible, and keep it out of the a11y tree ([eea3849](https://github.com/Msgaihede/mtg-grimoire/commit/eea3849e744e1409f93619e6c272474b42065f19))
* **decks:** a theory list reserves nothing, even beside a live deck that reserves everything ([dfcadb7](https://github.com/Msgaihede/mtg-grimoire/commit/dfcadb761f353e3703009f2145feeaf8a1e8c21a))
* **decks:** do not draw a cover we cannot credit ([aff05aa](https://github.com/Msgaihede/mtg-grimoire/commit/aff05aa94783fb0273d9243d2bf2f3d1b441d0e6))
* **decks:** draw a deck's custom cover in the gallery ([9446020](https://github.com/Msgaihede/mtg-grimoire/commit/9446020e41ccaa39b27c771e56054b6b060e32f9))
* **decks:** draw lands last, and say what RULE means ([a74183a](https://github.com/Msgaihede/mtg-grimoire/commit/a74183a4b074c8e48983add27a3d6288ea394022))
* **decks:** draw the focus ring, and stop three tests overclaiming ([c555064](https://github.com/Msgaihede/mtg-grimoire/commit/c5550641a88a00a8bcca9ba64d7b058bcd354f1c))
* **decks:** keep the deck name readable, and the table's names with it ([9ea06b1](https://github.com/Msgaihede/mtg-grimoire/commit/9ea06b1a09abae976eb8972c4e26ede5ec5a44ec))
* **decks:** make every overlay say the same thing to a keyboard as to a pointer ([23af1cd](https://github.com/Msgaihede/mtg-grimoire/commit/23af1cd29555c41de544c7a4f06b38b7936d0d5e))
* **decks:** put the caret in the rename field ([10761c1](https://github.com/Msgaihede/mtg-grimoire/commit/10761c188fb2971659e75347527341d289fab43a))
* **decks:** read category list off db_read, cover folder/category/tag CRUD success paths ([ccad56d](https://github.com/Msgaihede/mtg-grimoire/commit/ccad56d66a8ebb6cb780b7745e745f292b68dab7))
* **decks:** record the decks a folder delete un-files, and bound the cycle walk ([d47eaae](https://github.com/Msgaihede/mtg-grimoire/commit/d47eaae67e56beb5235acb0f8dece3542960767e))
* **decks:** review round 1 — seven doc and guard fixes across the mirror ([f49d0a4](https://github.com/Msgaihede/mtg-grimoire/commit/f49d0a4abc7589740f0b531a8e9112ff07e0141f))
* **decks:** review round 1 — six fixes across the audit, theory and cover work ([59547fd](https://github.com/Msgaihede/mtg-grimoire/commit/59547fd957386356628a7d3114eecc54a87c9f0e))
* **decks:** say how many cards a category delete really takes ([6850448](https://github.com/Msgaihede/mtg-grimoire/commit/685044806b928ff40debcd7466471ebd68ad0024))
* **decks:** say what a tag delete really takes, and put the caret in the question ([1b8b143](https://github.com/Msgaihede/mtg-grimoire/commit/1b8b14369c5d4897ab5f334d96d2729c84d3216f))
* **decks:** scope a tag's count to the variant asked for, and size a switched-on Maybeboard ([51b43bb](https://github.com/Msgaihede/mtg-grimoire/commit/51b43bbf72a2152d2feb5e303101fa30995988bc))
* **decks:** take the cover encode out of the write lock, and bound it by pixels ([cfa2cc7](https://github.com/Msgaihede/mtg-grimoire/commit/cfa2cc719477b59aeb5f1d6172042a4101139d5a))
* **images:** bound a card image fetch so a silent host cannot hang a frame ([3aa666c](https://github.com/Msgaihede/mtg-grimoire/commit/3aa666cfc2b199b9854aa63ecd732f43e83d816c))
* **images:** bound a card image fetch so a silent host cannot hang a frame ([a5e575f](https://github.com/Msgaihede/mtg-grimoire/commit/a5e575f93e3f3c979db47610642f21439b539828))
* **images:** store every fetched image once and warm the variant each screen draws ([290d6f2](https://github.com/Msgaihede/mtg-grimoire/commit/290d6f2428a12325b30a35b1019ac4d38b7453cf))
* **schema:** correct the stale FK-count doc and prove the v7 rebuild under foreign_keys=ON ([ecb48f0](https://github.com/Msgaihede/mtg-grimoire/commit/ecb48f04a9dff101f965b7e6634adea4234957a3))
* **schema:** freeze every migration index as a literal ([d62e51f](https://github.com/Msgaihede/mtg-grimoire/commit/d62e51f033bb6acf3fb0b8e97a7a9b82a7bf75ec))
* **schema:** make the v6-&gt;v7 test prove FK integrity over the rebuild, not a disconnected chain ([2aa01a7](https://github.com/Msgaihede/mtg-grimoire/commit/2aa01a7b23c1c1a820e6288d35661ea785e2797b))
* **search:** let a not-ready facet answer correct itself ([a201a1f](https://github.com/Msgaihede/mtg-grimoire/commit/a201a1f4efff06e84141f97dddd545387d83713c))
* **search:** pin the index's collection read and its fractional costs ([a2dcffd](https://github.com/Msgaihede/mtg-grimoire/commit/a2dcffd9e998fdc3b7404683d6e9f04d0e0016e9))
* **search:** rank art cards below the card they depict ([9e9cc1f](https://github.com/Msgaihede/mtg-grimoire/commit/9e9cc1fc02fe741e26a0b9bf9df526161ff7802c))
* **search:** refuse an index publish that a clear has superseded ([b6aed74](https://github.com/Msgaihede/mtg-grimoire/commit/b6aed747e155bb66ddb4d00f90ebf7feb847f129))
* **search:** treat an empty corpus as not-ready, and correct a false measurement ([407888d](https://github.com/Msgaihede/mtg-grimoire/commit/407888dcfbc7390ac213ebae87060cf384e7ac57))
* **sync:** clear the facet index before unlinking the bulk file ([85591b8](https://github.com/Msgaihede/mtg-grimoire/commit/85591b8044e18dae16c006b8b190fc704487147c))


### Performance Improvements

* **search:** filter format through the mask so it can use the index ([2dcf0d0](https://github.com/Msgaihede/mtg-grimoire/commit/2dcf0d0d987aace2a17160af333123751f4783df))

## [0.4.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.3.0...v0.4.0) (2026-08-10)


### Features

* **storybook:** add the card fixture corpus ([b88cf2d](https://github.com/Msgaihede/mtg-grimoire/commit/b88cf2d5887e9897e94c2f23dcf8c60f9b1cb8e5))
* **storybook:** fake backend reads, deriving DTOs from rows ([32b4540](https://github.com/Msgaihede/mtg-grimoire/commit/32b4540dfc47bb1259fdd202952220b312744da3))
* **storybook:** fake backend writes, honouring the grain and the zero rules ([711daee](https://github.com/Msgaihede/mtg-grimoire/commit/711daee0649436ff8a0470fda466d5030b3b2808))
* **storybook:** fake the invoke and listen seams ([ba5cd75](https://github.com/Msgaihede/mtg-grimoire/commit/ba5cd75fb53d6afededa675b3beda2882d669e3b))
* **storybook:** install Storybook 10 and wire it into the existing configs ([3ecb5b4](https://github.com/Msgaihede/mtg-grimoire/commit/3ecb5b4be760528b479ed64471d02b4577d071ca))
* **storybook:** seeds, faults and per-story isolation ([cc67fa4](https://github.com/Msgaihede/mtg-grimoire/commit/cc67fa47986a3c8f272f0ef7b854cbbd06186185))
* **storybook:** stories for CardImage, Figure, FilterChips and the summary header ([c18b319](https://github.com/Msgaihede/mtg-grimoire/commit/c18b319e7864f034456a29cc931c1b3c70f69262))
* **storybook:** stories for DeckStats and every validation finding ([146c8bb](https://github.com/Msgaihede/mtg-grimoire/commit/146c8bb0713093603102d5b2d07e5667e5096019))
* **storybook:** stories for the app chrome and sync surfaces ([55182f7](https://github.com/Msgaihede/mtg-grimoire/commit/55182f74f9713c7e388aa5dccb06da292ae23919))
* **storybook:** stories for the card pane and the quick-add popup ([8ac776e](https://github.com/Msgaihede/mtg-grimoire/commit/8ac776ef07243422f115191980d0450ad77b383c))
* **storybook:** stories for the deck gallery, editor and search panel ([3383e68](https://github.com/Msgaihede/mtg-grimoire/commit/3383e680f62208c39366d5269ff0c029af0db612))
* **storybook:** stories for the five smallest primitives ([69a8679](https://github.com/Msgaihede/mtg-grimoire/commit/69a8679c8a291f8a31695b29f5cebe8f9b4a0e7c))
* **storybook:** stories for the six card and table surfaces ([62a7b9e](https://github.com/Msgaihede/mtg-grimoire/commit/62a7b9e99ba4ad15ea57e39a9f1ad54d7385bf7c))
* **storybook:** stories for the three list pages ([e3648c2](https://github.com/Msgaihede/mtg-grimoire/commit/e3648c220d1a3f512ca8f858d17012f2935aec2b))
* **storybook:** synthetic card art with a live-art toolbar switch ([97aa606](https://github.com/Msgaihede/mtg-grimoire/commit/97aa606111985f0fa4791223363e14a6852c180f))


### Bug Fixes

* **css:** keep Storybook's Tailwind source out of the shipped bundle ([b8b59fe](https://github.com/Msgaihede/mtg-grimoire/commit/b8b59fe18a3df11a29fa38ed8c6bc2b0c1496fe8))
* **storybook:** annotate the two DTO handlers nothing else binds ([47e370a](https://github.com/Msgaihede/mtg-grimoire/commit/47e370a090bb4fae353f72d65c27906c9802e4d8))
* **storybook:** bring the fake backend up to the multi-sort contract ([c87fd77](https://github.com/Msgaihede/mtg-grimoire/commit/c87fd77df31fe8a028ce5772a240ea11d9b6a2e9))
* **storybook:** correct four claims and glob the story-play runner ([975dd0e](https://github.com/Msgaihede/mtg-grimoire/commit/975dd0e213d915e8cec16aab1125fe7040a07e40))
* **storybook:** correct three claims and carry the two columns the filters key on ([e828b7f](https://github.com/Msgaihede/mtg-grimoire/commit/e828b7fec2e658c53e3c28d727cec6f23ccb8c1f))
* **storybook:** correct two comment claims flagged in review ([680a4c6](https://github.com/Msgaihede/mtg-grimoire/commit/680a4c66b74c96be038401b6f6aeb8e342615ed3))
* **storybook:** give every story its own world, and its own card corpus ([8e8ad1f](https://github.com/Msgaihede/mtg-grimoire/commit/8e8ad1f51219c085f727a140104b9cffaf1b5a64))
* **storybook:** keep Node types out of the app program, and disable telemetry ([842ebc9](https://github.com/Msgaihede/mtg-grimoire/commit/842ebc9cbd33fbc627af92f5ca886a55a45513d2))
* **storybook:** make the story runner work for a story with a backend ([615f7dc](https://github.com/Msgaihede/mtg-grimoire/commit/615f7dc30888a4214d6eb60bafca4938ddd613a2))
* **storybook:** story the orphaned deck cover, which is reachable ([fb377f5](https://github.com/Msgaihede/mtg-grimoire/commit/fb377f520f1bee9ae01d681a070bdec5a5e3f658))
* **storybook:** teach the fake the updater, and the shell its new prop ([744931d](https://github.com/Msgaihede/mtg-grimoire/commit/744931d9ebff3638ef3db9e204796dede285d6d0))
* **storybook:** the fake allocator gave a shared copy to nobody ([418e0f4](https://github.com/Msgaihede/mtg-grimoire/commit/418e0f4230d29fa30edd1469a0683803515f2b9c))

## [0.3.0](https://github.com/Msgaihede/mtg-grimoire/compare/v0.2.0...v0.3.0) (2026-08-09)


### ⚠ BREAKING CHANGES

* the Tauri bundle identifier changes from `com.mtgcollection.tracker` to `com.mtggrimoire.app`. A machine that installed v0.2.0 with the NSIS or MSI installer will see this as a separate application rather than an upgrade, and its per-user database under `%APPDATA%/com.mtgcollection.tracker/data` is not migrated -- copy the folder across to keep it. Portable installs are unaffected: their `data/` sits beside the exe and is found exactly as before.

### Features

* **collection:** sortable headers over the shared table ([b8c075a](https://github.com/Msgaihede/mtg-grimoire/commit/b8c075adb543cd450d41cb9a1b9634b2646d7c8d))
* rename the app to MTG Grimoire ([3284268](https://github.com/Msgaihede/mtg-grimoire/commit/3284268ab3b19085c3ab75c2772f349a56683aa6))
* **search:** order results by a list of columns, not one key ([8e34525](https://github.com/Msgaihede/mtg-grimoire/commit/8e345252040bbb137cbe23ab1561c301d7ab470f))
* **search:** sort the results table by clicking its headers ([836f74d](https://github.com/Msgaihede/mtg-grimoire/commit/836f74da17c864db556d47773806dec736d1aef0))
* **sort:** one ORDER BY builder for all three lists ([061141d](https://github.com/Msgaihede/mtg-grimoire/commit/061141ddccd4f0f717ea36bbeded06c3512d3799))
* **sort:** the sort spec every table header will drive ([f45d1db](https://github.com/Msgaihede/mtg-grimoire/commit/f45d1db982137d080798d599bbd6b60014e3ffec))
* **table:** one virtualised table for the three that were copies ([7d7e458](https://github.com/Msgaihede/mtg-grimoire/commit/7d7e458877fc1c7bb0c23d963d5f5ddf179dc68a))
* **update:** a ribbon affordance and a Settings panel for updates ([c15d105](https://github.com/Msgaihede/mtg-grimoire/commit/c15d10583ffc210f3e7bae4b21b5714ec59eb931))
* **update:** check GitHub Releases and install from inside the app ([4f983d9](https://github.com/Msgaihede/mtg-grimoire/commit/4f983d9709c0b60cf14df715d80ebbfb2c67a022))
* **wishlist:** sortable headers over the shared table ([e89c8f1](https://github.com/Msgaihede/mtg-grimoire/commit/e89c8f12e631fbed0a7ad7e054a5a427878deba6))


### Bug Fixes

* **images:** never paint one card's art under another card's name ([e5c31d4](https://github.com/Msgaihede/mtg-grimoire/commit/e5c31d42e91099a04285e967e9fc74213b50c9fb))
* **search:** keep the set picker inside the window, and drive it live ([81396cb](https://github.com/Msgaihede/mtg-grimoire/commit/81396cbe5e2e54abb71da569e8df6f43f89310a9))
* **ui:** stop a table header painting over an open dropdown ([bcbbe23](https://github.com/Msgaihede/mtg-grimoire/commit/bcbbe23c9b21447ec21159d67906be1f92266bee))
* **update:** gate the predecessor timeout to Windows ([366a28b](https://github.com/Msgaihede/mtg-grimoire/commit/366a28bdcc953442496e59e44d40b7be13a2a34a))
* **update:** wait on the predecessor's process, not on deleting its image ([f2f31f6](https://github.com/Msgaihede/mtg-grimoire/commit/f2f31f6306bbbac3364096203b796869b7403485))


### Performance Improvements

* **images:** stop pacing an origin that has no rate limit ([221f774](https://github.com/Msgaihede/mtg-grimoire/commit/221f774eba2b8c5d0da5e01e9f4b0f8097eacf24))

## [0.2.0](https://github.com/Msgaihede/mtg-grimoire/compare/mtg-collection-tracker-v0.1.0...mtg-collection-tracker-v0.2.0) (2026-08-09)


### Features

* a printings row opens the printing it names ([a95c3d0](https://github.com/Msgaihede/mtg-grimoire/commit/a95c3d0587b68d275319d66ee67996d7fd855e9f))
* art-grid view for search results with lazy-loaded card images ([02922a3](https://github.com/Msgaihede/mtg-grimoire/commit/02922a37a94ebfb7d738218de3201b9e862dde7c))
* card detail and printings-by-oracle-id commands through the read connection ([189d280](https://github.com/Msgaihede/mtg-grimoire/commit/189d280ba6e0444a0058ef5b6a66c464ab1e453f))
* card detail pane with face flip, printings by artwork, per-finish prices ([82fcd7d](https://github.com/Msgaihede/mtg-grimoire/commit/82fcd7dcc422135918de4b31055fd96cb9e6612f))
* card search command (FTS prefix, format/color/set filters) ([46896cf](https://github.com/Msgaihede/mtg-grimoire/commit/46896cf82fdf904efd3ca88b42282deae86022d9))
* CardRow JSONL parsing covering all Scryfall layout gotchas ([4eec570](https://github.com/Msgaihede/mtg-grimoire/commit/4eec570ee1edc130694018438b887391f1dad6f0))
* cards/sets/sync_meta schema with staging swap + FTS5 rebuild ([3bfa177](https://github.com/Msgaihede/mtg-grimoire/commit/3bfa17727b7dff74fd1d56ea0d4b2f9c38ed665d))
* chunk the staging ingest so a sync no longer owns the write connection ([71a0777](https://github.com/Msgaihede/mtg-grimoire/commit/71a07775dd87ab29418281fd73174e889d581634))
* collection entries - add, adjust and remove at the spec grain ([0168139](https://github.com/Msgaihede/mtg-grimoire/commit/0168139535619c5e6cea160160bf87cbd07b5cec))
* collection IPC types, finish and condition vocabularies, shared filter chrome ([c5192f0](https://github.com/Msgaihede/mtg-grimoire/commit/c5192f0dd46f9ba639d3e23176f9511e66fb9ce3))
* collection list and value summary over shared card filters ([b90a43d](https://github.com/Msgaihede/mtg-grimoire/commit/b90a43d508a1d0d5433681208845458c3341e561))
* commander eligibility, partner pairing, colour identity validation ([aad1053](https://github.com/Msgaihede/mtg-grimoire/commit/aad10535b92c237fb06ba5d5e514e0aff7f762bd))
* companion validation and the advisory bracket estimate ([3ec4c63](https://github.com/Msgaihede/mtg-grimoire/commit/3ec4c63b8df2825f2db6398401588d6f9a5a7265))
* database maintenance - incremental auto-vacuum and post-swap page return ([e3320a6](https://github.com/Msgaihede/mtg-grimoire/commit/e3320a697286c6e9ff30e806dc244a781a29aba6))
* deck CRUD and zone writes; deck cards join the image pre-warm ([94d82f0](https://github.com/Msgaihede/mtg-grimoire/commit/94d82f0946cd49520c67d090283898f80dccd435))
* deck editor — zone columns, grouping, steppers, inline rename, cover pick ([f6195a1](https://github.com/Msgaihede/mtg-grimoire/commit/f6195a1259edebdec0f409a46a7bd4c9e87be9c1))
* deck IPC mirrors, query hooks, format-spec cache, decks in sync invalidation ([7b83587](https://github.com/Msgaihede/mtg-grimoire/commit/7b83587cdea998053224f78797cd3c07ad082144))
* deck read with validation facts, the greedy allocator, missing-to-wishlist ([74240c1](https://github.com/Msgaihede/mtg-grimoire/commit/74240c17f4cb8b32970630b02391e4e5855c22e0))
* deck validation engine — size, copies, legality, singleton exceptions ([bb9c6c7](https://github.com/Msgaihede/mtg-grimoire/commit/bb9c6c76c03c591a772a20db52483dc1a20ad121))
* decks gallery with card-art covers and create/duplicate/archive ([489c45d](https://github.com/Msgaihede/mtg-grimoire/commit/489c45d3e35cb8042c147fd2436829185e63cd7f))
* docked search panel in the deck editor, click-to-add with target zone ([d052304](https://github.com/Msgaihede/mtg-grimoire/commit/d052304b67a9c475d345700e1d549a9c21b3e2d9))
* drag-and-drop across zones, search panel and remove tray ([e2b95b4](https://github.com/Msgaihede/mtg-grimoire/commit/e2b95b4095fda304d2f60e292bbccf0108310429))
* every card surface is a drag source ([531f2d0](https://github.com/Msgaihede/mtg-grimoire/commit/531f2d0d3b5eadbf69abd5bb4054bdfabb1cb360))
* image cache with per-face resolution, URI-versioned invalidation, paced fetching ([6bbed7f](https://github.com/Msgaihede/mtg-grimoire/commit/6bbed7f4344ba267df3e16238bea9c08ae327f7f))
* image fetching, 429 backoff with a real duration, sets page cap ([cdf9803](https://github.com/Msgaihede/mtg-grimoire/commit/cdf9803411382ad22b16b568291e24ed876dd4a3))
* live deck stats and the validation panel with bracket advisory ([b73385b](https://github.com/Msgaihede/mtg-grimoire/commit/b73385b9e9af3b092a432267c74566d076f3b54b))
* lock down the CSP and refuse second instances ([959aebb](https://github.com/Msgaihede/mtg-grimoire/commit/959aebba03c6919692b856942772311b1add199c))
* mana-symbol colour chips, set picker, mana-value chips and Reset all ([312c869](https://github.com/Msgaihede/mtg-grimoire/commit/312c869085c0c9d987a3f70b642627658a8631f7))
* multi-set and mana-value search filters, plus a list_sets command ([5b8bfd7](https://github.com/Msgaihede/mtg-grimoire/commit/5b8bfd7f415ccd979e3aa66b3823edfe50b891f0))
* printing hover preview on a quarter-second dwell ([3a24d9a](https://github.com/Msgaihede/mtg-grimoire/commit/3a24d9a186b7efdf32149f815e0854425ff204cb))
* quick-add to collection and wishlist from every card surface ([932daf5](https://github.com/Msgaihede/mtg-grimoire/commit/932daf5090df182727f732115ed2e2fcfa0eb9f4))
* reconcile Scryfall id migrations and flag orphaned user rows ([9f4bf85](https://github.com/Msgaihede/mtg-grimoire/commit/9f4bf85b6ccc4b088c75f66eda57be851f58b3db))
* reconciler covers deck rows; fold repoints allocations; transitive merge chains ([445c229](https://github.com/Msgaihede/mtg-grimoire/commit/445c229f781ffbedebef1ba19b11796834718741))
* resolve and store per-face WEBP image URIs during ingest ([8c42465](https://github.com/Msgaihede/mtg-grimoire/commit/8c42465022de556c07d4ccd8543eb87545950847))
* schema v2 with image columns backfilled from raw and an image_cache table ([f6faec8](https://github.com/Msgaihede/mtg-grimoire/commit/f6faec881f4caf1a08b5422e854c221310b87634))
* schema v3 - an artist column and a gzipped raw archive ([ca93650](https://github.com/Msgaihede/mtg-grimoire/commit/ca936503d3f8054bdf1ec3bc8fd760d6fc0442ed))
* schema v4 - collection, wishlist and card-migration tables ([36f6e9a](https://github.com/Msgaihede/mtg-grimoire/commit/36f6e9a4a9972cd44b4cb8eeea31a2caf13f2add))
* schema v5 — decks, deck_cards, deck_allocations, format_specs seed, cards P/T ([19dec9f](https://github.com/Msgaihede/mtg-grimoire/commit/19dec9fbb1a3375ab809aa3730f221429dffb88f))
* Scryfall client with ETag checks, resumable downloads, sets pagination ([630cef5](https://github.com/Msgaihede/mtg-grimoire/commit/630cef58e28ad5512943ad5ff14b09d9feac72e8))
* search page with debounced FTS search and virtualized results ([dc4598a](https://github.com/Msgaihede/mtg-grimoire/commit/dc4598a18aa7e0e2582933685356e57b92e30256))
* serve card images over the mtgimg:// protocol from the read-only connection ([3e4f150](https://github.com/Msgaihede/mtg-grimoire/commit/3e4f150000aaff544ae92cea81b2a5b4feabe2dd))
* single-flight image fetches, a body size cap, and a collection pre-warm ([ddd7a71](https://github.com/Msgaihede/mtg-grimoire/commit/ddd7a716d63e83d1cec4482704d2ef0e74fa3c2b))
* SQLite module with verified FTS5 + portable data dir resolution ([9e03450](https://github.com/Msgaihede/mtg-grimoire/commit/9e03450b7a3db94fe740d8572de0c4f73cb37f02))
* streaming gz JSONL ingest with staging swap ([2dc26c4](https://github.com/Msgaihede/mtg-grimoire/commit/2dc26c44e5aa943c50296666d854581a090c9076))
* swap a deck card to another printing in one transaction ([a0f6be2](https://github.com/Msgaihede/mtg-grimoire/commit/a0f6be2e9c637d6bfe1981416f04a09db4151567))
* swap a deck card's printing from the card pane ([6955d12](https://github.com/Msgaihede/mtg-grimoire/commit/6955d12f30d70e1fb04e5a7603a03da99b6536c0))
* sync orchestrator with 24h throttle, progress events, startup hook ([f8ab81d](https://github.com/Msgaihede/mtg-grimoire/commit/f8ab81d41eca45ebb3e36464818f32d229b16438))
* the collection view - aggregates, filters, inline steppers ([3a66119](https://github.com/Msgaihede/mtg-grimoire/commit/3a661194267560f29c7351f913def814b5365e12))
* the deck is thumbnail rows — the art crop joins the dense list, and the stacked view goes ([2fe0292](https://github.com/Msgaihede/mtg-grimoire/commit/2fe0292861b51318fe4496a12eba67254accc54c))
* the printing swap joins the editor's six-write family ([a133c8d](https://github.com/Msgaihede/mtg-grimoire/commit/a133c8dba6da1c9ff5dd9354d44692cd556087fe))
* the sidebar catches card drags — open deck and wishlist ([d9f4ccf](https://github.com/Msgaihede/mtg-grimoire/commit/d9f4ccf15296f0fc63bdd8e7487ed33ccd5c2939))
* the visual deck builder — stacked card images with a compact-list toggle ([71bd787](https://github.com/Msgaihede/mtg-grimoire/commit/71bd78769bd2e63b559e321849dad93a011d9561))
* the wishlist view, and owned badges back in search ([96415c1](https://github.com/Msgaihede/mtg-grimoire/commit/96415c1c7a4dffb9cfa246e9e9e3d1e5c7114aac))
* typed IPC layer, app shell with nav + refresh, sync progress UI ([263349d](https://github.com/Msgaihede/mtg-grimoire/commit/263349d6598010c0b18b0127d50bdc162b4f3067))
* visual foundation — mana tokens, Cinzel display face, global ribbon with the mana line ([cf72d0a](https://github.com/Msgaihede/mtg-grimoire/commit/cf72d0a0c215381170c3614a7679ba7b65db0937))
* wishlist entries, and owned/wished status on every search result ([f62327e](https://github.com/Msgaihede/mtg-grimoire/commit/f62327e3b9bdbc7d7c2a5875ce6aa7cb3b24555b))
* wishlist needs-review filter and EUR pricing ([891fb25](https://github.com/Msgaihede/mtg-grimoire/commit/891fb25f549b0dbab38aa5ebf2a885318b714dad))


### Bug Fixes

* a fold carries the receipt, and a chain of merges is walked oldest first ([811e13f](https://github.com/Msgaihede/mtg-grimoire/commit/811e13f280c9746080e50836412f84688c7fb4a4))
* a press on a card's own controls is not a drag of the card ([d6d7253](https://github.com/Msgaihede/mtg-grimoire/commit/d6d7253fc01f49a832b2506a5bd9ab162e965921))
* a wish is filled by the finish it asks for, and blank ids are no ids ([682d10e](https://github.com/Msgaihede/mtg-grimoire/commit/682d10e52fad8df7cad9bdd0f9e0daeae97d0d37))
* address final-review findings (search ranking, timeouts, WAL, schema hardening) ([fa9875e](https://github.com/Msgaihede/mtg-grimoire/commit/fa9875e9ca2e287726790909e382778add58b86d))
* address plan-2 final review (image poisoning, packaged CSP, conformance) ([e9db12f](https://github.com/Msgaihede/mtg-grimoire/commit/e9db12f2b90428b99fee7cf00d1df1d2a52c839d))
* address plan-3 final review (sync-completion invalidation, doc truth) ([3161459](https://github.com/Msgaihede/mtg-grimoire/commit/3161459b14c29ce2f23316733b42d4d8adaa2388))
* answer rate limits instead of queueing on them, and store cache files atomically ([a8c7c9e](https://github.com/Msgaihede/mtg-grimoire/commit/a8c7c9e708fea7e019e5ecff712bb0ec0fd7f0bb))
* ask the write connection whether a conversion is due ([9b2b564](https://github.com/Msgaihede/mtg-grimoire/commit/9b2b564c0d60016f3300b76d4e6e871adf5ed062))
* carry finishes and the oracle card on a search result row ([c489495](https://github.com/Msgaihede/mtg-grimoire/commit/c489495e7d02ad16daca32b36b451a5a2ecf47ac))
* correct and finish three notes from the whole-branch review ([e3a1e7e](https://github.com/Msgaihede/mtg-grimoire/commit/e3a1e7e7e49c1dd0c7e99de66a7626c56e073f49))
* correct the v3 doc figures, record the json_raw rule, pin artist parity ([776d145](https://github.com/Msgaihede/mtg-grimoire/commit/776d145ac55156901d471fa9a5d7c53785d1175a))
* correct three documentation claims from the task 9 review ([2965643](https://github.com/Msgaihede/mtg-grimoire/commit/29656436034f298ef4947b8c3e52f9e5228193c9))
* do not owe a rebuild for a VACUUM that rolled back, and yield between chunks ([d652f96](https://github.com/Msgaihede/mtg-grimoire/commit/d652f9691981e2986483f6764cc117913d72494d))
* drop a killed ingest's staging table at launch, and move the raw line ([f7dfce5](https://github.com/Msgaihede/mtg-grimoire/commit/f7dfce5f3421278002ce95c1b1a95406fd06d201))
* end the v4 step with its own literal, and give every grain term teeth ([9ee3ae0](https://github.com/Msgaihede/mtg-grimoire/commit/9ee3ae06906e3a30c9a8c59780d90d529b47adcc))
* fence the zero-quantity ruling, and let a set filter read the entry's own set code ([4f4745f](https://github.com/Msgaihede/mtg-grimoire/commit/4f4745f3a263b473716d664b985fc239eecd1d8a))
* final review wave — one size definition, five-write family, third inner peer, self-consistent sentences ([f32fccc](https://github.com/Msgaihede/mtg-grimoire/commit/f32fccc6730006599d41432da09fcda71bcfda97))
* gate the P/T recovery by type, and make a build toggle one transaction ([e8e2b58](https://github.com/Msgaihede/mtg-grimoire/commit/e8e2b58384a79e46a855afbece12ce0de0f86b1c))
* give the first-run overlay a way out of a failed sync ([12d7853](https://github.com/Msgaihede/mtg-grimoire/commit/12d785308095b28b8dc3aa9b74f134c9060f3994))
* guard the create form's blur mid-write, and stop the prose teaching a rule it disproved ([1bf0093](https://github.com/Msgaihede/mtg-grimoire/commit/1bf0093e83e8d3795073852b1e8e93eb5472c9d8))
* hand focus back on Escape, pin the filter wiring, cap the set picker ([63a8a67](https://github.com/Msgaihede/mtg-grimoire/commit/63a8a671731021872b9b277cd0633cb70edabfda))
* hand HTML5 drag-and-drop back to the webview on Windows ([2fe122d](https://github.com/Msgaihede/mtg-grimoire/commit/2fe122d4758b5e70dfdb47f2ea124be60e9f6859))
* hand the caret back to the deck's card after a swap, and say what folded ([92cba0f](https://github.com/Msgaihede/mtg-grimoire/commit/92cba0f340d33e2bac9bd2b6515b590d9278c712))
* keep a prototype out of the condition table, and stop the docs styling the app ([0d1af1e](https://github.com/Msgaihede/mtg-grimoire/commit/0d1af1e1e6279a50656f0f0d939107b07a2f07eb))
* keep digital printings out of the printings list and report the uncapped total ([823b6fa](https://github.com/Msgaihede/mtg-grimoire/commit/823b6fa2f1a97d2f0c7f216e0d6ec69ea5acb2b7))
* keep loaded rows when a page fails, and reset scroll on a new search ([c56263a](https://github.com/Msgaihede/mtg-grimoire/commit/c56263a9fdb9958839e328766f25d5d25753bfc6))
* keep sync status live through db_read, bound the exit checkpoint, complete mergeStatus ([039a62c](https://github.com/Msgaihede/mtg-grimoire/commit/039a62c1ed19cf3fec1c058bed418a4278debe0c))
* keep the rail reachable, and give the caret somewhere to go when the panel takes its home ([d700430](https://github.com/Msgaihede/mtg-grimoire/commit/d7004307cf0fcb30827f5e4913c6166ba73dafb9))
* leave an untokened rarity's word dim, and read Poor as damaged ([5a24cde](https://github.com/Msgaihede/mtg-grimoire/commit/5a24cdea9698eba7198afe1f582d7ee30ceff5b1))
* let a status count that cannot run answer null instead of zero ([be379a6](https://github.com/Msgaihede/mtg-grimoire/commit/be379a629453bba8386d523a6a06ef9cd967668e))
* make migrate and swap_staging atomic, rollback-safe ([3d22fca](https://github.com/Msgaihede/mtg-grimoire/commit/3d22fcad45d0419b31bfe38eda569f9cb94c8d73))
* make sync failures visible, retryable, and answerable mid-run ([cd45518](https://github.com/Msgaihede/mtg-grimoire/commit/cd45518aabf3ceb98a03251119ca6af67dff678a))
* make the compaction survive a kill, and chunk the page reclaim ([e6e0941](https://github.com/Msgaihede/mtg-grimoire/commit/e6e0941d48eec8c1286b8b88d01fb97faa014bd7))
* make the download future spawnable and its resume path honest ([b69fbac](https://github.com/Msgaihede/mtg-grimoire/commit/b69fbacadf322625e55aa5bbc9310300a7ca4729))
* mount the swap report where a live region can announce it ([8bcf530](https://github.com/Msgaihede/mtg-grimoire/commit/8bcf530eb951d5a7daea88702d27cc775476af48))
* one badge on the collection wall, and no corner for an empty mark ([35913b5](https://github.com/Msgaihede/mtg-grimoire/commit/35913b5b3d53d713fa2bb312b56b0a84c883e0e2))
* one keypress is two events, and a drag that never started still has to clean up ([7d4e760](https://github.com/Msgaihede/mtg-grimoire/commit/7d4e7607dc3f954975f9704475a6cb73009f8ef9))
* one sentence is one finding, and Basic alone is not a basic land ([43196f6](https://github.com/Msgaihede/mtg-grimoire/commit/43196f64c66ad2a26f5bbd915d688547904cedc3))
* one view title, one progress subscription, one font format ([244586c](https://github.com/Msgaihede/mtg-grimoire/commit/244586cac08efa6b9730745164547a70221d96bc))
* optimistic stepper, a menu that opens the way it fits, and one Escape at a time ([d43b371](https://github.com/Msgaihede/mtg-grimoire/commit/d43b3715cc45108065f1f445476bbc03a4ee5f87))
* partner oathbreakers, Spacecraft in Tiny Leaders, and three folded minors ([25b9816](https://github.com/Msgaihede/mtg-grimoire/commit/25b981631114a8187153d5b69d230abbf750a8a0))
* re-arm a failed tile once more so a lockout longer than the floor heals ([8b145b6](https://github.com/Msgaihede/mtg-grimoire/commit/8b145b66f4b23612c95e108d6e8880aef7d7bfa6))
* re-read the deck when a panel add is refused, and give the panel way when the deck cannot fit ([cf6e583](https://github.com/Msgaihede/mtg-grimoire/commit/cf6e583fa2729b81bb57308e4df14faafe383938))
* reach the search index by subquery, so a text filter cannot list orphans ([f76fe84](https://github.com/Msgaihede/mtg-grimoire/commit/f76fe8474fbf73ef2385dc4306d97a352a3e8640))
* refresh the wishlist after a collection write, and stop clipping the reason ([a875188](https://github.com/Msgaihede/mtg-grimoire/commit/a8751884863c012ad5bb5c8309bf1373886ab2c4))
* refuse to swap an ingest that yielded no cards ([0c692e3](https://github.com/Msgaihede/mtg-grimoire/commit/0c692e3ce4e7ce1ad994b513cfb4609c988c72ba))
* release the spent wishlist button for good, not until the number comes back ([d6a940a](https://github.com/Msgaihede/mtg-grimoire/commit/d6a940a6185667f614f6f5d776b67e288ff57dbc))
* revert the card name to Geist and dismiss one layer per Escape ([7fcb5ae](https://github.com/Msgaihede/mtg-grimoire/commit/7fcb5ae1e4e9bff713b2c8a25a8cb8697f7060eb))
* say what an empty wishlist write meant, and size the deck the way the rules do ([41a0783](https://github.com/Msgaihede/mtg-grimoire/commit/41a0783a9e9b4938a42d2141d5833ced7e87db69))
* split search text on punctuation instead of deleting it ([7ab54bb](https://github.com/Msgaihede/mtg-grimoire/commit/7ab54bb3b4a104924c5b8f5d318bafca16baef53))
* split the delete question's two ways out, and stop cdp size lying ([b70d346](https://github.com/Msgaihede/mtg-grimoire/commit/b70d346b2dbf7f7cb1c8b4e1f3483f92c97e8332))
* stream the image body against the size cap, and say when single-flight holds ([5002d54](https://github.com/Msgaihede/mtg-grimoire/commit/5002d54654953a546111a611d71bb02d91fd8f18))
* test extra-turn denial per sentence, and re-measure every count code's-eye ([fea961b](https://github.com/Msgaihede/mtg-grimoire/commit/fea961b8c62d856756bbf19ac858ed60bac09022))
* the card-type bars stop at a readable width ([b87be36](https://github.com/Msgaihede/mtg-grimoire/commit/b87be361b19b5666c738778109e6848a55f6a2a1))
* the preview's exclusivity is a popup's signature, and both halves are tested ([edd81a1](https://github.com/Msgaihede/mtg-grimoire/commit/edd81a1117e011e07575f0454cec638775fc09f1))
* the third list had the same swallowed Escape, and the harness is now checked in ([7989422](https://github.com/Msgaihede/mtg-grimoire/commit/7989422533e2d45894bcbc78defc93476963201f))
* the visual card's title plate rejoins the accessibility tree ([f1cc76c](https://github.com/Msgaihede/mtg-grimoire/commit/f1cc76c2d59abc3d8e5aba429fa6e3e91356bc50))
* the wishlist push flips the search's hearts, so it invalidates the search ([629c16a](https://github.com/Msgaihede/mtg-grimoire/commit/629c16a6ef48157665751feda7c721730c93a661))
* two measurably wrong greps — Zirda's keyword list and the MLD sentence ([ee69f2c](https://github.com/Msgaihede/mtg-grimoire/commit/ee69f2ccd703f57218e6c4562da341b513a01873))
* walk the prefetch batch away from the tiles, and abandon it on a 429 ([4ff9824](https://github.com/Msgaihede/mtg-grimoire/commit/4ff9824dca1d1f9981e6f3f29cd374fdc9d4aab2))
* write the collapse key's separator as an escape, not a raw NUL byte ([0accaff](https://github.com/Msgaihede/mtg-grimoire/commit/0accaffdbca0810dfcc4c542d6d3de6e59012ce8))
* zero keeps the row, and canonicalize grading at the boundary ([812f90e](https://github.com/Msgaihede/mtg-grimoire/commit/812f90e33002bf5d0c7a49e597b1c2c32e8a4248))
