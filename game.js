      /* =====================================================================
   RUSSIAN RUMMY — rules engine
   Source: the user's rule sheet (russian rummy, 20-step ladder).
   - 2–6 players, 2 decks + 4 jokers
   - 12 cards each, Jokers and 2s are wild
   - each turn: draw (stock or discard top), optionally lay down the
     round's step, optionally add cards to melds on the table, discard 1
   - a round ends when a player goes out (lays down their step and
     discards their last card); everyone else scores their hand
   - points: wild 20, Ace 15, K/10/J/Q 10, 3–9 5  → lowest total wins
   ===================================================================== */

      const STEPS = [
        [
          [3, 'set'],
          [3, 'set'],
        ],
        [
          [3, 'set'],
          [4, 'run'],
        ],
        [
          [4, 'set'],
          [4, 'set'],
        ],
        [
          [4, 'set'],
          [4, 'run'],
        ],
        [
          [3, 'set'],
          [3, 'set'],
          [3, 'set'],
        ],
        [
          [4, 'run'],
          [4, 'run'],
        ],
        [
          [3, 'set'],
          [7, 'run'],
        ],
        [
          [3, 'set'],
          [3, 'set'],
          [4, 'run'],
        ],
        [
          [5, 'set'],
          [5, 'set'],
        ],
        [
          [5, 'run'],
          [5, 'run'],
        ],
        [[8, 'set']],
        [[10, 'run']],
        [
          [5, 'set'],
          [4, 'run'],
        ],
        [
          [3, 'set'],
          [3, 'set'],
          [3, 'run'],
        ],
        [
          [5, 'run'],
          [5, 'set'],
        ],
        [
          [3, 'run'],
          [3, 'run'],
          [4, 'set'],
        ],
        [
          [3, 'set'],
          [6, 'run'],
        ],
        [
          [6, 'set'],
          [3, 'run'],
        ],
        [
          [8, 'run'],
          [3, 'set'],
        ],
        [
          [7, 'set'],
          [3, 'run'],
        ],
      ];
      const ROUNDS = STEPS.length;
      const HAND_SIZE = 12;
      const MAX_PLAYERS = 6;

      const SUITS = ['♠', '♥', '♦', '♣'];
      const RANKNAME = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
      const isRed = (s) => s === '♥' || s === '♦';
      const rankLabel = (r) => RANKNAME[r] || String(r);
      const isWildRank = (r) => r === 2; // 2s are wild
      const cardPts = (c) =>
        c.joker
          ? 20
          : c.rank === 1
            ? 15
            : c.rank >= 10
              ? 10
              : c.rank === 2
                ? 20
                : 5;
      const handPts = (h) => h.reduce((a, c) => a + (c ? cardPts(c) : 0), 0);
      const stepPts = (i) => STEPS[i].reduce((a, [n]) => a + n, 0);
      const stepText = (i) =>
        STEPS[i]
          .map(([n, k]) => `${n} ${k === 'set' ? 'set' : 'run'}`)
          .join(' + ');

      let uid = 0;
      function makeDeck() {
        const cards = [];
        for (let d = 0; d < 2; d++)
          for (const s of SUITS)
            for (let r = 1; r <= 13; r++)
              cards.push({ id: 'c' + uid++, rank: r, suit: s, joker: false });
        for (let j = 0; j < 4; j++)
          cards.push({ id: 'j' + uid++, rank: 0, suit: '', joker: true });
        return cards;
      }
      function shuffle(a) {
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      }

      /* ---------- meld validation ---------- */
      // A meld = {type:'set'|'run', cards:[...]}
      // Wild cards may stand in for any card. A set is 3+ cards of one rank,
      // no duplicate suit (max 2 of a suit with two decks), at least one natural.
      // A run is 3+ consecutive cards of one suit, Ace low or high, at least one natural.
      function describeMeld(meld) {
        const cards = meld.cards;
        const naturals = cards.filter((c) => !c.joker && !isWildRank(c.rank));
        const wilds = cards.length - naturals.length;
        if (!naturals.length)
          return { ok: false, why: 'A meld needs at least one natural card.' };

        if (meld.type === 'set') {
          const rank = naturals[0].rank;
          if (naturals.some((c) => c.rank !== rank))
            return {
              ok: false,
              why: 'All natural cards in a set must be the same rank.',
            };
          // count suits among naturals, using two decks
          const counts = {};
          for (const c of naturals) {
            counts[c.suit] = (counts[c.suit] || 0) + 1;
          }
          if (Object.values(counts).some((n) => n > 2))
            return {
              ok: false,
              why: 'A set can hold at most two cards of one suit (two decks).',
            };
          if (naturals.length + wilds > 8)
            return { ok: false, why: 'A set cannot be longer than 8 cards.' };
          if (cards.length < 3)
            return { ok: false, why: 'A set needs at least 3 cards.' };
          return { ok: true, rank, wilds, orderedCards: cards.slice() };
        } else {
          const suit = naturals[0].suit;
          if (naturals.some((c) => c.suit !== suit))
            return {
              ok: false,
              why: 'All natural cards in a run must be the same suit.',
            };
          if (cards.length < 3)
            return { ok: false, why: 'A run needs at least 3 cards.' };
          const wildCards = cards.filter(
            (c) => c.joker || isWildRank(c.rank),
          );
          let orderedCards = null;
          let orderedStart = null;
          let bestOrderScore = Infinity;
          const originalOrder = new Map(cards.map((c, i) => [c.id, i]));
          for (
            let start = 1;
            start + cards.length - 1 <= 14;
            start++
          ) {
            const slots = new Array(cards.length).fill(null);
            const end = start + cards.length - 1;
            let valid = true;
            for (const c of naturals) {
              const rank = (c.rank === 1 ? [1, 14] : [c.rank]).find(
                (r) => r >= start && r <= end,
              );
              if (rank == null || slots[rank - start]) {
                valid = false;
                break;
              }
              slots[rank - start] = c;
            }
            if (!valid) continue;
            let wild = 0;
            for (let i = 0; i < slots.length; i++)
              if (!slots[i]) slots[i] = wildCards[wild++];
            if (wild !== wildCards.length) continue;
            let orderScore = 0;
            for (let i = 0; i < slots.length; i++)
              for (let j = i + 1; j < slots.length; j++)
                if (originalOrder.get(slots[i].id) > originalOrder.get(slots[j].id))
                  orderScore++;
            if (orderScore < bestOrderScore) {
              bestOrderScore = orderScore;
              orderedCards = slots;
              orderedStart = start;
            }
          }
          if (!orderedCards)
            return {
              ok: false,
              why: 'Not a valid run — it must be consecutive within one suit (gaps can only be filled by wild cards).',
            };
          return { ok: true, suit, wilds, orderedCards, start: orderedStart };
        }
      }
      function isLegalMeld(meld) {
        return describeMeld(meld).ok;
      }

      /* ---------- state ---------- */
      let G = null;
      const ui = {
        sel: new Set(),
        handOrders: Object.create(null),
        selectionOrder: null,
        dragCardId: null,
        suppressHandClick: false,
        touchDrag: null,
      };

      function newGame(names, aiSeats) {
        // aiSeats: which seats the computer plays (optional; older callers can pass
        // names starting with "AI" and those seats are still the computer's)
        const bots = Array.isArray(aiSeats) ? aiSeats : null;
        ui.handOrders = Object.create(null);
        G = {
          players: names.map((n, i) => ({
            name: n,
            hand: [],
            score: 0,
            out: false,
            laid: false,
            ai: bots ? bots.indexOf(i) >= 0 : n.startsWith('AI'),
          })),
          round: 0, // 0-based index into STEPS
          dealer: names.length - 1,
          turn: 0,
          phase: 'draw', // 'draw' | 'act' | 'roundover' | 'gameover'
          stock: [],
          discard: [],
          melds: [], // {id, type, cards, owner}
          log: [],
          laidDown: false, // has current player completed their step this round
          lastDraw: null,
          roundResult: null,
        };
        for (const p of G.players) p.done = false;
        startRound();
      }

      function startRound() {
        ui.handOrders = Object.create(null);
        const deck = shuffle(makeDeck());
        G.stock = deck;
        G.discard = [];
        G.melds = [];
        G.roundResult = null;
        G.phase = 'draw';
        G.laidDown = false;
        G.lastDraw = null;
        ui.sel.clear();
        // a fresh round: no player has gone out yet (out only marks the one who
        // emptied their hand, and it must not carry over from the last round)
        for (const p of G.players) {
          p.hand = [];
          p.out = false;
          p.done = false;
          p.laid = false;
        }
        G.turn = (G.dealer + 1) % G.players.length;
        for (let i = 0; i < HAND_SIZE; i++)
          for (const p of G.players) p.hand.push(G.stock.pop());
        G.discard.push(G.stock.pop());
        addLog(
          `Round ${G.round + 1} begins — step ${G.round + 1}: ${stepText(G.round)}. ${G.players[G.turn].name} starts.`,
        );
        render();
        aiAutoRun();
      }

      // The computer takes its turns in the background, one after the other, with
      // nothing shown until it is your turn again (or the round ends). A human seat
      // stops the run and the table redraws once, so you never see the bot's cards
      // or a half-finished turn.
      function aiAutoRun() {
        if (!G || G.phase === 'roundover' || G.phase === 'gameover') return;
        if (!cur().ai) return;
        // Work on a copy of the round: the bots play it out silently and only the
        // finished state is shown. If the last bot to play went out, the score table
        // and the "Next round" button come up straight away; the round number does
        // not change until that button is pressed.
        let guard = 0;
        while (
          G &&
          G.phase !== 'roundover' &&
          G.phase !== 'gameover' &&
          cur().ai &&
          guard++ < 200
        ) {
          aiPlay();
        }
        render();
      }
      function aiTurnPending() {
        return !!(
          G &&
          G.phase !== 'roundover' &&
          G.phase !== 'gameover' &&
          cur().ai
        );
      }

      function addLog(t) {
        G.log.unshift(t);
        if (G.log.length > 60) G.log.pop();
      }

      // The player whose turn it is. In a room this is still the server's turn
      // order — callers that act for "me" use mySeat() instead.
      function cur() {
        return G.players[G.turn];
      }
      // Has the player whose turn it is completed their step this round? Kept on the
      // player, so a bot's laid-down state never leaks into the human's turn.
      function hasLaid() {
        const p = cur();
        return !!(p && p.laid);
      }
      function mySeat() {
        return ON.active ? ON.seat : G.turn;
      }
      function me() {
        return G.players[mySeat()] || cur();
      }

      /* ---------- drawing ---------- */
      function drawStock() {
        if (G.phase !== 'draw') return;
        if (!G.stock.length) reshuffle();
        if (!G.stock.length) {
          toast('The stock is empty — round is stuck. Restart.');
          return;
        }
        const c = G.stock.pop();
        cur().hand.push(c);
        G.lastDraw = c.id;
        G.phase = 'act';
        addLog(`${cur().name} drew from the stock.`);
        render();
      }
      function reshuffle() {
        if (G.discard.length <= 1) return;
        const top = G.discard.pop();
        G.stock = shuffle(G.discard);
        G.discard = [top];
        addLog('Stock ran out — the discard pile was reshuffled.');
      }
      function takeDiscard() {
        if (ON.active) {
          onlineSend({ a: 'draw', from: 'discard' });
          return;
        }
        if (G.phase !== 'draw') return;
        if (!G.discard.length) return;
        const c = G.discard.pop();
        cur().hand.push(c);
        G.lastDraw = c.id;
        G.phase = 'act';
        addLog(`${cur().name} took the ${cardName(c)} from the discard pile.`);
        render();
      }

      /* ---------- melding ---------- */
      function selectionCards() {
        // in a room the hand on screen is my own; cur() may be another player
        const who = me();
        if (!who || !who.hand) return [];
        const byId = new Map(who.hand.filter((c) => c).map((c) => [c.id, c]));
        const selected = [...ui.sel]
          .map((id) => byId.get(id))
          .filter((c) => c);
        const order = ui.selectionOrder || ui.handOrders[handOrderKey()];
        if (!order) return selected;
        const positions = new Map(order.map((id, i) => [id, i]));
        return selected.sort((a, b) => {
          const aPosition = positions.has(a.id)
            ? positions.get(a.id)
            : Number.MAX_SAFE_INTEGER;
          const bPosition = positions.has(b.id)
            ? positions.get(b.id)
            : Number.MAX_SAFE_INTEGER;
          return aPosition - bPosition;
        });
      }
      function layDown() {
        if (G.phase !== 'act' || hasLaid()) return;
        const chosen = selectionCards();
        if (!chosen.length) {
          toast('Select the cards for your melds first.');
          return;
        }
        const plan = splitIntoMelds(chosen);
        if (!plan.ok) {
          toast(plan.why);
          return;
        }
        if (!stepMatches(plan.melds)) {
          toast(
            `That is not step ${G.round + 1}. You need: ${stepText(G.round)}.`,
          );
          return;
        }
        for (const m of plan.melds) {
          G.melds.push({
            id: 'm' + uid++,
            type: m.type,
            cards: m.cards,
            owner: G.turn,
          });
          for (const c of m.cards)
            cur().hand = cur().hand.filter((h) => h.id !== c.id);
        }
        ui.sel.clear();
        cur().laid = true;
        G.laidDown = true;
        addLog(
          `${cur().name} laid down step ${G.round + 1}: ${stepText(G.round)}.`,
        );
        if (!cur().hand.length) {
          finishRound();
          return;
        }
        render();
      }

      // Split a selection into melds: a partition search over every legal grouping,
      // returning the one that matches the current step if any does.
      function splitIntoMelds(cards) {
        const n = cards.length;
        if (n < 3) return { ok: false, why: 'A meld needs at least 3 cards.' };
        const results = [];
        const idx = cards.map((_, i) => i);

        function search(remaining, acc) {
          if (acc.length > 3) return;
          if (!remaining.length) {
            results.push(
              acc.map((m) => ({ type: m.type, cards: m.cards.slice() })),
            );
            return;
          }
          // every group that contains the first remaining card
          const [first, ...rest] = remaining;
          const k = rest.length;
          for (let mask = 0; mask < 1 << k; mask++) {
            const bits = [];
            for (let b = 0; b < k; b++) if (mask & (1 << b)) bits.push(rest[b]);
            if (bits.length < 2) continue; // need 3 cards total
            const group = [first, ...bits].map((i) => cards[i]);
            const others = rest.filter((_, b) => !(mask & (1 << b)));
            for (const type of ['set', 'run']) {
              if (isLegalMeld({ type, cards: group })) {
                acc.push({ type, cards: group });
                search(others, acc);
                acc.pop();
              }
            }
          }
        }
        search(idx, []);

        if (!results.length)
          return {
            ok: false,
            why: 'Those cards do not form valid sets or runs.',
          };
        const matching = results.find((r) => stepMatches(r));
        if (matching) return { ok: true, melds: matching };
        return { ok: true, melds: results[0] };
      }

      function stepMatches(melds) {
        const want = STEPS[G.round];
        if (melds.length !== want.length) return false;
        const pool = want.slice();
        for (const m of melds) {
          const i = pool.findIndex(
            ([len, type]) => type === m.type && m.cards.length >= len,
          );
          if (i < 0) return false;
          pool.splice(i, 1);
        }
        return pool.length === 0;
      }

      /* ---------- adding to melds on the table ---------- */
      function addToMeld() {
        if (G.phase !== 'act') return;
        const chosen = selectionCards();
        if (chosen.length !== 1) {
          toast('Select exactly one card, then press Add to meld.');
          return;
        }
        const c = chosen[0];
        const targets = meldTargets(c);
        if (!targets.length) {
          toast(`${cardName(c)} does not fit any meld on the table.`);
          return;
        }
        if (targets.length === 1) {
          doAdd(targets[0], c);
          return;
        }
        ui.sel.clear();
        ui.addCard = c.id;
        render();
        toast('Two melds can take it — press Add here on the one you want.');
      }
      function meldTargets(c) {
        return G.melds.filter((m) =>
          isLegalMeld({ type: m.type, cards: [...m.cards, c] }),
        );
      }
      function wildSwapTargets(c) {
        if (!c || c.joker || isWildRank(c.rank)) return [];
        const targets = [];
        for (const meld of G.melds) {
          const info = describeMeld(meld);
          if (!info.ok) continue;
          for (const wild of meld.cards.filter(
            (card) => card.joker || isWildRank(card.rank),
          )) {
            if (meld.type === 'set') {
              const suitCount = meld.cards.filter(
                (card) =>
                  !card.joker &&
                  !isWildRank(card.rank) &&
                  card.suit === c.suit,
              ).length;
              if (c.rank === info.rank && suitCount < 2)
                targets.push({ meld, wild });
            } else {
              const slot = info.orderedCards.findIndex(
                (card) => card.id === wild.id,
              );
              const rank = info.start + slot;
              const representedRank = rank === 14 ? 1 : rank;
              if (
                slot >= 0 &&
                c.suit === info.suit &&
                c.rank === representedRank
              )
                targets.push({ meld, wild });
            }
          }
        }
        return targets;
      }
      function doSwap(meld, wild, replacement) {
        if (G.phase !== 'act') return false;
        const target = wildSwapTargets(replacement).some(
          (candidate) =>
            candidate.meld.id === meld.id && candidate.wild.id === wild.id,
        );
        const handIndex = cur().hand.findIndex(
          (card) => card.id === replacement.id,
        );
        const meldIndex = meld.cards.findIndex((card) => card.id === wild.id);
        if (!target || handIndex < 0 || meldIndex < 0) return false;

        meld.cards[meldIndex] = replacement;
        cur().hand[handIndex] = wild;
        const order = ui.handOrders[handOrderKey()];
        if (order) {
          const orderIndex = order.indexOf(replacement.id);
          if (orderIndex >= 0) order[orderIndex] = wild.id;
        }
        ui.sel.clear();
        ui.addCard = null;
        addLog(
          `${cur().name} swapped ${cardName(replacement)} for ${cardName(wild)} in a meld.`,
        );
        render();
        return true;
      }
      function doAdd(meld, c) {
        meld.cards.push(c);
        cur().hand = cur().hand.filter((h) => h.id !== c.id);
        ui.sel.clear();
        ui.addCard = null;
        addLog(`${cur().name} added ${cardName(c)} to a meld on the table.`);
        if (!cur().hand.length && hasLaid()) {
          finishRound();
          return;
        }
        render();
      }

      /* ---------- discard / round end ---------- */
      function discardSel() {
        if (G.phase !== 'act') return;
        const chosen = selectionCards();
        if (chosen.length !== 1) {
          toast('Select one card to discard.');
          return;
        }
        const c = chosen[0];
        cur().hand = cur().hand.filter((h) => h.id !== c.id);
        G.discard.push(c);
        ui.sel.clear();
        addLog(`${cur().name} discarded ${cardName(c)}.`);
        // a player who has laid down and now holds no cards has gone out
        if (!cur().hand.length && hasLaid()) {
          finishRound();
          return;
        }
        nextTurn();
      }
      function nextTurn() {
        G.phase = 'draw';
        G.laidDown = false;
        G.lastDraw = null;
        ui.sel.clear();
        let guard = 0;
        do {
          G.turn = (G.turn + 1) % G.players.length;
          guard++;
        } while (G.players[G.turn].out && guard < 20);
        render();
        aiAutoRun();
      }
      function finishRound() {
        G.phase = 'roundover';
        const outP = cur();
        outP.out = true;
        const res = { goOut: G.turn, rows: [] };
        let anyNegative = false;
        for (let i = 0; i < G.players.length; i++) {
          const p = G.players[i];
          let pts = i === G.turn ? 0 : handPts(p.hand);
          if (i === G.turn) pts = -Math.min(stepPts(G.round), 25);
          if (pts < 0) anyNegative = true;
          res.rows.push({
            name: p.name,
            pts,
            cards: i === G.turn ? [] : p.hand.filter((c) => c),
          });
        }
        if (!anyNegative) for (const r of res.rows) if (r.pts > 0) r.pts += 25;
        for (let i = 0; i < G.players.length; i++)
          G.players[i].score += res.rows[i].pts;
        G.roundResult = res;
        addLog(`${outP.name} went out in round ${G.round + 1}!`);
        render();
        showRoundOver();
      }
      function continueRound() {
        G.round++;
        if (G.round >= ROUNDS) {
          G.phase = 'gameover';
          showGameOver();
          return;
        }
        G.dealer = (G.dealer + 1) % G.players.length;
        closeModal();
        startRound();
      }

      /* ---------- simple computer opponent ---------- */
      // Looks for a legal way to lay down the current step (exact size first, then
      // oversized), plays it, adds what it can, then discards the least useful card.
      function combos(arr, size, limit) {
        const out = [];
        (function walk(start, acc) {
          if (out.length >= limit) return;
          if (acc.length === size) {
            out.push(acc.slice());
            return;
          }
          for (let i = start; i < arr.length; i++) {
            acc.push(arr[i]);
            walk(i + 1, acc);
            acc.pop();
          }
        })(0, []);
        return out;
      }
      // Find a legal way to lay down the step: look for each required meld in turn,
      // so a hand that can lay down is never missed just because the partition search
      // happened to return a different grouping first.
      function aiFindLaydown(hand) {
        const want = STEPS[G.round];
        const taken = new Set();
        const melds = [];
        const search = (i) => {
          if (i === want.length) return true;
          const [len, type] = want[i];
          const pool = hand.filter((c) => !taken.has(c.id));
          for (const group of combos(pool, len, 4000)) {
            if (!isLegalMeld({ type, cards: group })) continue;
            for (const c of group) taken.add(c.id);
            melds.push({ type, cards: group });
            if (search(i + 1)) return true;
            melds.pop();
            for (const c of group) taken.delete(c.id);
          }
          return false;
        };
        if (search(0)) return melds;
        // oversized melds: try one meld larger than the step asks for
        const over = (i, extra) => {
          if (i === want.length) return true;
          const [len, type] = want[i];
          const pool = hand.filter((c) => !taken.has(c.id));
          for (let size = len + extra; size <= len + extra; size++) {
            for (const group of combos(pool, size, 4000)) {
              if (!isLegalMeld({ type, cards: group })) continue;
              for (const c of group) taken.add(c.id);
              melds.push({ type, cards: group });
              if (over(i + 1, extra)) return true;
              melds.pop();
              for (const c of group) taken.delete(c.id);
            }
          }
          return false;
        };
        for (let extra = 1; extra <= 2; extra++) {
          taken.clear();
          melds.length = 0;
          if (over(0, extra)) return melds;
        }
        return null;
      }
      function aiPlay() {
        if (!G || G.phase === 'roundover' || G.phase === 'gameover') return;
        const p = cur();
        if (!p.ai) return;
        if (G.phase === 'draw') {
          // take the discard only if it completes the step (or, once laid down, fits a meld);
          // otherwise draw from the stock
          const top = G.discard[G.discard.length - 1];
          const completes = top && aiFindLaydown(p.hand.concat([top]));
          const fits = top && p.laid && meldTargets(top).length > 0;
          if (top && (completes || fits)) takeDiscard();
          else drawStock();
          if (!G || G.phase === 'roundover') return;
        }
        if (G.phase !== 'act') return;
        // lay down if we can
        if (!p.laid) {
          const melds = aiFindLaydown(p.hand);
          if (melds) {
            for (const m of melds) {
              G.melds.push({
                id: 'm' + uid++,
                type: m.type,
                cards: m.cards,
                owner: G.turn,
              });
              for (const c of m.cards)
                p.hand = p.hand.filter((h) => h.id !== c.id);
            }
            p.laid = true;
            addLog(
              `${p.name} laid down step ${G.round + 1}: ${stepText(G.round)}.`,
            );
            if (!p.hand.length) {
              finishRound();
              return;
            }
          }
        }
        // add any card that fits a meld on the table
        if (p.laid) {
          // add what fits, but keep one card back so we can still discard
          let moved = true;
          while (moved && p.hand.length > 1) {
            moved = false;
            for (const c of p.hand.slice()) {
              const t = meldTargets(c)[0];
              if (t && p.hand.length > 1) {
                doAdd(t, c);
                moved = true;
                if (G.phase === 'roundover') return;
                break;
              }
            }
          }
        }
        // if only one card is left and we are laid down, throw it and go out
        if (p.laid && p.hand.length === 1) {
          const c = p.hand[0];
          p.hand = p.hand.filter((h) => h.id !== c.id);
          G.discard.push(c);
          addLog(`${p.name} discarded ${cardName(c)}.`);
          finishRound();
          return;
        }
        // discard the least useful card: lowest points, preferring cards that fit nothing
        if (G.phase !== 'act') return;
        const scored = p.hand.slice().sort((a, b) => {
          // prefer to throw a card that fits nothing, and never the one we just drew
          const fa = a.id === G.lastDraw ? 2 : meldTargets(a).length ? 1 : 0;
          const fb = b.id === G.lastDraw ? 2 : meldTargets(b).length ? 1 : 0;
          if (fa !== fb) return fa - fb;
          return cardPts(a) - cardPts(b);
        });
        const c = scored[0];
        if (!c) {
          nextTurn();
          return;
        }
        p.hand = p.hand.filter((h) => h.id !== c.id);
        G.discard.push(c);
        addLog(`${p.name} discarded ${cardName(c)}.`);
        if (!p.hand.length && p.laid) {
          finishRound();
          return;
        }
        nextTurn();
      }
      function aiRun() {
        aiAutoRun();
      }
      /* ---------- render ---------- */
      function cardEl(c, opts = {}) {
        const d = document.createElement('div');
        d.className = 'card' + (opts.sm ? ' sm' : '');
        if (!c) {
          d.classList.add('back');
          if (opts.pickable) d.classList.add('pickable');
          return d;
        }
        if (c.joker) {
          d.classList.add('wild');
          d.innerHTML =
            '<div class="r">JOKER</div><div class="mid">★</div><div class="s" style="text-align:right">JOKER</div>';
        } else {
          if (isRed(c.suit)) d.classList.add('red');
          if (isWildRank(c.rank)) d.classList.add('wild');
          const rl = rankLabel(c.rank);
          d.innerHTML = `<div class="r">${rl}</div><div class="mid">${c.suit}</div><div class="s" style="text-align:right">${rl}</div>`;
          if (isWildRank(c.rank))
            d.insertAdjacentHTML(
              'beforeend',
              '<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,18px);font-size:7px;letter-spacing:1px;opacity:.65">WILD</div>',
            );
        }
        if (ui.sel.has(c.id)) d.classList.add('sel');
        if (opts.swapTarget) d.classList.add('swap-target');
        if (opts.pickable) {
          d.classList.add('pickable');
          d.onclick = opts.onclick;
        }
        if (opts.draggable) {
          d.rrCardId = c.id;
          d.draggable =
            typeof window === 'undefined' ||
            !window.matchMedia ||
            !window.matchMedia('(pointer: coarse)').matches;
          d.addEventListener('dragstart', (e) => {
            ui.dragCardId = c.id;
            d.classList.add('dragging');
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', c.id);
            }
          });
          d.addEventListener('dragover', (e) => {
            if (ui.dragCardId) e.preventDefault();
          });
          d.addEventListener('drop', (e) => {
            e.preventDefault();
            const from = ui.dragCardId;
            if (from && from !== c.id) {
              const rect = d.getBoundingClientRect();
              moveHandCard(from, c.id, e.clientX > rect.left + rect.width / 2);
            }
          });
          d.addEventListener('dragend', () => {
            ui.dragCardId = null;
            d.classList.remove('dragging');
            ui.suppressHandClick = true;
            setTimeout(() => {
              ui.suppressHandClick = false;
            }, 0);
          });
        }
        return d;
      }
      function cardName(c) {
        if (c.joker) return 'a Joker';
        return `${rankLabel(c.rank)}${c.suit}${isWildRank(c.rank) ? ' (wild)' : ''}`;
      }
      function handOrderKey() {
        return `${ON.active ? ON.code : 'local'}:${G.round}:${mySeat()}`;
      }
      function orderedHand(cards) {
        const key = handOrderKey();
        const byId = new Map(cards.map((c) => [c.id, c]));
        let order = ui.handOrders[key];
        if (!order) {
          const sorted = cards.slice().sort(
            (a, b) =>
              (a.joker ? 15 : a.rank) - (b.joker ? 15 : b.rank) ||
              SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit),
          );
          ui.handOrders[key] = sorted.map((c) => c.id);
          return sorted;
        }
        const seen = new Set();
        const hand = order
          .map((id) => byId.get(id))
          .filter((c) => {
            if (!c || seen.has(c.id)) return false;
            seen.add(c.id);
            return true;
          });
        for (const c of cards) {
          if (!seen.has(c.id)) {
            hand.push(c);
            seen.add(c.id);
          }
        }
        ui.handOrders[key] = hand.map((c) => c.id);
        return hand;
      }
      function moveHandCard(from, to, after) {
        const order = ui.handOrders[handOrderKey()];
        if (!order) return;
        const fromIndex = order.indexOf(from);
        if (fromIndex < 0 || !order.includes(to)) return;
        order.splice(fromIndex, 1);
        const targetIndex = order.indexOf(to);
        order.splice(targetIndex + (after ? 1 : 0), 0, from);
        render();
      }

      /* ---------- online room (server-driven) ---------- */
      // When a room is joined the server owns the game: it holds the deck and every
      // hand, and this page only sends actions and draws the snapshot it gets back.
      const ON = {
        active: false,
        connected: false,
        code: null,
        seat: 0,
        state: null,
        name: '',
        shownSig: '',
      };

      function onlineRefresh() {
        const st = ON.state;
        if (!st || !ON.active) return;
        // ignore a snapshot that arrives before the first deal (nothing to draw yet)
        if (!st.started && !G) {
          renderWaitingOnly();
          return;
        }
        if (st.started) {
          G = {
            players: st.players.map((p) => ({
              name: p.name,
              score: p.score,
              out: p.out,
              ai: false,
              laid: false,
              hand: (p.hand || []).slice(),
            })),
            round: st.round,
            dealer: st.dealer,
            turn: st.turn,
            phase: st.phase,
            stock: new Array(st.stock).fill(0),
            discard: st.discardTop ? [st.discardTop] : [],
            melds: st.melds || [],
            log: st.log || [],
            laidDown: st.laidDown,
            lastDraw: null,
            roundResult: st.roundResult,
          };
          st.players.forEach((p, i) => {
            if (i !== ON.seat)
              G.players[i].hand = new Array(p.count).fill(null);
          });
        }
        render();
        // the round-over / game-over panels are shown once, not re-opened on every refresh
        const sig = st.started ? st.round + ':' + st.phase : '';
        if (st.started && st.phase === 'roundover' && ON.shownSig !== sig) {
          ON.shownSig = sig;
          showRoundOver();
        } else if (
          st.started &&
          st.phase === 'gameover' &&
          ON.shownSig !== sig
        ) {
          ON.shownSig = sig;
          showGameOver();
        } else if (
          st.started &&
          st.phase !== 'roundover' &&
          st.phase !== 'gameover'
        ) {
          ON.shownSig = '';
          // close a round-over / game-over panel once play has moved on (the other
          // player pressed Next round)
          const ov = document.getElementById('overlay');
          if (ov && ov.classList.contains('show')) closeModal();
        }
      }

      // While the room waits for players there is no game object; keep the waiting
      // panel up and the table empty.
      function renderWaitingOnly() {
        const st = ON.state;
        if (!st || !ON.active) return;
        document.getElementById('roundInfo').innerHTML =
          'Round <b>—</b> of ' +
          ROUNDS +
          (ON.code
            ? ` · Room <b style="color:var(--gold)">${esc(ON.code)}</b>`
            : '');
        const board = document.getElementById('board');
        board.innerHTML = '';
        document.getElementById('hand').innerHTML = '';
        document.getElementById('melds').innerHTML =
          '<div class="mini">Waiting for the deal…</div>';
        document.getElementById('log').innerHTML = '';
        document.getElementById('hint').innerHTML = '';
        document.getElementById('handInfo').textContent = '';
        document.getElementById('stepBig').textContent = '—';
        document.getElementById('stepNeed').textContent = '';
        document.getElementById('status').innerHTML = 'Waiting for players…';
        const st2 = document.getElementById('status2');
        if (st2) st2.innerHTML = 'Waiting for players…';
        ['btnMeld', 'btnDiscard', 'btnClear'].forEach((id) => {
          const b = document.getElementById(id);
          if (b) b.disabled = true;
        });
      }

      function onlineSend(action) {
        if (!ON.active || !window.RRNet) return false;
        if (!ON.connected) {
          toast('Still reconnecting — try again in a moment.');
          return false;
        }
        return window.RRNet.send(action);
      }

      function render() {
        if (!G) return;
        // a computer turn is in flight: nothing to show until it is over (the bots
        // run in the background, and aiAutoRun draws once it is your turn again)
        if (aiTurnPending()) return;
        // header
        document.getElementById('roundInfo').innerHTML =
          `Round <b>${Math.min(G.round + 1, ROUNDS)}</b> of ${ROUNDS}` +
          (ON.active && ON.code
            ? ` · Room <b style="color:var(--gold)">${esc(ON.code)}</b>`
            : '');
        const board = document.getElementById('board');
        board.innerHTML = '';
        G.players.forEach((p, i) => {
          const d = document.createElement('div');
          d.className =
            'chip' +
            (i === G.turn && G.phase !== 'roundover' && G.phase !== 'gameover'
              ? ' turn'
              : '') +
            (p.out ? ' done' : '');
          d.innerHTML = `<div class="n">${i === G.turn && G.phase !== 'roundover' && G.phase !== 'gameover' ? '<span class="dot"></span>' : ''}${esc(p.name)}</div><div class="s">${p.score} pts · ${p.hand.length} cards</div>`;
          board.appendChild(d);
        });

        // piles
        const sc = document.getElementById('stockCard');
        sc.innerHTML = '';
        if (G.stock.length)
          sc.appendChild(
            cardEl(null, {
              pickable:
                G.phase === 'draw' && (!ON.active || G.turn === ON.seat),
            }),
          );
        else {
          const e = document.createElement('div');
          e.className = 'card back';
          e.style.opacity = '.25';
          sc.appendChild(e);
        }
        document.getElementById('stockCount').textContent = G.stock.length
          ? `(${G.stock.length})`
          : '(empty)';
        const dc = document.getElementById('discardCard');
        dc.innerHTML = '';
        const top = G.discard[G.discard.length - 1];
        if (top) {
          const mine = !ON.active || G.turn === ON.seat;
          const el = cardEl(top, {
            pickable: G.phase === 'draw' && mine,
            onclick: takeDiscard,
          });
          dc.appendChild(el);
        }
        const discardN =
          ON.active && ON.state ? ON.state.discardCount : G.discard.length;
        document.getElementById('discardCount').textContent = discardN
          ? `(${discardN})`
          : '';

        const lv = document.getElementById('btnLeave');
        if (lv) lv.style.display = ON.active && ON.code ? '' : 'none';
        const rl = document.getElementById('roomLine');
        if (rl) {
          if (ON.active && ON.code) {
            rl.style.display = '';
            rl.innerHTML =
              `Room <b style="color:var(--gold)">${esc(ON.code)}</b> · you are <b>${esc(G.players[ON.seat] ? G.players[ON.seat].name : '')}</b>` +
              (ON.connected
                ? ''
                : `<br><span class="mini" style="color:#ffb86b">Reconnecting…</span>`) +
              `<br><span class="mini">Friends join with this code. Close the app and type the same name to come back.</span>`;
          } else rl.style.display = 'none';
        }

        // In a room, the draw piles are only live on your own turn.
        // hand — in a room I always see my own seat's cards, whoever's turn it is
        const p = me();
        const myTurn = !ON.active || (G.turn === ON.seat && ON.connected);
        const hand = orderedHand((p.hand || []).filter((c) => c));
        const handEl = document.getElementById('hand');
        const handScrollLeft = handEl.scrollLeft;
        handEl.innerHTML = '';
        const canSel = G.phase === 'act' && myTurn;
        for (const c of hand) {
          handEl.appendChild(
            cardEl(c, {
              pickable: canSel,
              draggable: true,
              onclick: () => {
                if (ui.suppressHandClick) {
                  ui.suppressHandClick = false;
                  return;
                }
                ui.addCard = null;
                if (ui.sel.has(c.id)) ui.sel.delete(c.id);
                else ui.sel.add(c.id);
                render();
              },
            }),
          );
        }
        handEl.scrollLeft = handScrollLeft;
        document.getElementById('handInfo').textContent =
          `${hand.length} cards · ${handPts(hand)} pts in hand`;

        // hint
        const hint = document.getElementById('hint');
        const need = stepText(G.round);
        if (!myTurn)
          hint.innerHTML = `<b style="color:var(--gold)">${esc(p.name)}</b> is taking a turn. You will see it here as soon as they finish.`;
        else if (G.phase === 'draw') hint.innerHTML = `Waiting for a draw.`;
        else if (p.laid)
          hint.innerHTML = `Step complete. Select one card and press <b>Discard</b> to end your turn — or add cards to melds on the table first.`;
        else
          hint.innerHTML = `Step ${G.round + 1}: <b>${need}</b>. Select cards from your hand, then press <b>Lay down</b>. Select a single card and press <b>Add to meld</b> to put it on a meld.`;

        // melds
        const meldsEl = document.getElementById('melds');
        meldsEl.innerHTML = '';
        if (!G.melds.length) {
          meldsEl.innerHTML =
            '<div class="mini">No melds on the table yet.</div>';
        }
        const selectedForSwap = selectionCards();
        const swapCard =
          myTurn &&
          G.phase === 'act' &&
          selectedForSwap.length === 1 &&
          !selectedForSwap[0].joker &&
          !isWildRank(selectedForSwap[0].rank)
            ? selectedForSwap[0]
            : null;
        const availableSwaps = swapCard ? wildSwapTargets(swapCard) : [];
        for (const m of G.melds) {
          const d = document.createElement('div');
          d.className = 'meld';
          const row = document.createElement('div');
          row.className = 'mrow';
          const info = describeMeld(m);
          const meldSwaps = availableSwaps.filter(
            (target) => target.meld.id === m.id,
          );
          for (const c of info.orderedCards || m.cards) {
            const target = meldSwaps.find(
              (candidate) => candidate.wild.id === c.id,
            );
            row.appendChild(
              cardEl(c, {
                sm: true,
                pickable: !!target,
                swapTarget: !!target,
                onclick: target
                  ? () => {
                      if (ON.active) {
                        if (
                          onlineSend({
                            a: 'swap',
                            card: swapCard.id,
                            meld: m.id,
                            wild: c.id,
                          })
                        ) {
                          ui.sel.clear();
                          render();
                        }
                      } else doSwap(m, target.wild, swapCard);
                    }
                  : undefined,
              }),
            );
          }
          d.appendChild(row);
          const cap = document.createElement('div');
          cap.className = 'mcap';
          cap.textContent = `${m.type === 'set' ? `Set of ${rankLabel(info.rank || '')}s` : `Run of ${info.suit || ''}`} · ${m.cards.length} cards`;
          d.appendChild(cap);
          if (ui.addCard && myTurn) {
            const c = G.players[G.turn].hand.find((h) => h.id === ui.addCard);
            if (c && meldTargets(c).some((target) => target.id === m.id)) {
              const b = document.createElement('button');
              b.className = 'btn ghost';
              b.style.cssText =
                'margin-top:6px;padding:5px 10px;font-size:11px;width:100%';
              b.textContent = 'Add here';
              b.onclick = () => {
                if (ON.active) {
                  if (onlineSend({ a: 'add', card: c.id, meld: m.id })) {
                    ui.addCard = null;
                    render();
                  }
                } else doAdd(m, c);
              };
              d.appendChild(b);
            }
          }
          meldsEl.appendChild(d);
        }

        // step panel
        document.getElementById('stepBig').textContent = `Step ${G.round + 1}`;
        document.getElementById('stepNeed').textContent = need;
        const needCount = stepPts(G.round);
        document.getElementById('stepBar').style.width =
          Math.min(100, Math.round((p && p.laid ? 1 : 0) * 100)) + '%';
        const sl = document.getElementById('stepList');
        sl.innerHTML = '';
        STEPS.forEach((s, i) => {
          const li = document.createElement('li');
          li.className = i === G.round ? 'cur' : i < G.round ? 'ok' : '';
          li.innerHTML = `<span>${i + 1}</span><span>${s.map(([n, k]) => `${n} ${k}`).join(' + ')}</span>`;
          sl.appendChild(li);
        });

        // actions
        const sel = selectionCards();
        const meldBtn = document.getElementById('btnMeld');
        const live =
          G.phase === 'act' &&
          (!ON.active || (G.turn === ON.seat && ON.connected));
        const canLay = live && !(p && p.laid) && sel.length >= 3;
        const canAdd =
          live && sel.length === 1 && meldTargets(sel[0]).length > 0;
        const canDiscard = live && sel.length === 1;
        meldBtn.disabled = !(canLay || canAdd);
        meldBtn.textContent = canAdd ? 'Add to meld' : 'Lay down';
        document.getElementById('btnDiscard').disabled = !canDiscard;
        document.getElementById('btnClear').disabled = !sel.length;
        document.getElementById('actionNote').textContent = sel.length
          ? sel.length === 1 && wildSwapTargets(sel[0]).length
            ? 'Card selected · click a highlighted wild to swap.'
            : `${sel.length} selected · ${handPts(sel)} pts`
          : 'Tap to select · drag to arrange (hold on touch).';

        const statusHtml =
          G.phase === 'roundover'
            ? 'Round complete.'
            : G.phase === 'gameover'
              ? 'Game complete.'
              : `Turn: <b>${esc(cur().name)}</b> — ${G.phase === 'draw' ? 'draw a card' : 'play or discard'}`;
        document.getElementById('status').innerHTML = statusHtml;
        const st2 = document.getElementById('status2');
        if (st2) st2.innerHTML = statusHtml;

        // log
        const lg = document.getElementById('log');
        lg.innerHTML = G.log.map((t) => `<div>${esc(t)}</div>`).join('');
      }
      function esc(s) {
        return String(s).replace(
          /[&<>"]/g,
          (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m],
        );
      }

      /* ---------- modals ---------- */
      function openModal(html) {
        const o = document.getElementById('overlay');
        document.getElementById('modal').innerHTML = html;
        o.classList.add('show');
      }
      function closeModal() {
        document.getElementById('overlay').classList.remove('show');
      }
      let toastT;
      function toast(msg) {
        const t = document.getElementById('toast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toastT);
        toastT = setTimeout(() => t.classList.remove('show'), 2600);
      }

      function showRoundOver() {
        const r = G.roundResult;
        const rows = r.rows
          .map(
            (row) =>
              `<tr><td>${esc(row.name)}${row.pts < 0 ? ' 🏅' : ''}</td><td style="text-align:right">${row.pts > 0 ? '+' : ''}${row.pts}</td><td style="text-align:right;opacity:.7">${G.players.find((p) => p.name === row.name).score}</td></tr>`,
          )
          .join('');
        openModal(`
    <h2>Round ${G.round + 1} complete</h2>
    <p>${esc(r.rows[r.goOut].name)} went out. Scores for this round:</p>
    <table style="width:100%;font-size:13px;border-collapse:collapse">
      <tr style="opacity:.6;font-size:11px;text-transform:uppercase;letter-spacing:1px"><th style="text-align:left">Player</th><th style="text-align:right">Round</th><th style="text-align:right">Total</th></tr>
      ${rows}
    </table>
    <p class="mini" style="margin-top:12px">Go-out bonus: ${Math.min(stepPts(G.round), 25)} points off. Hands that could not lay down: +25 penalty. Lowest total wins.</p>
    <div class="row" style="margin-top:14px"><button class="btn" id="mNext">${G.round + 1 >= ROUNDS ? 'See final scores' : 'Next round'}</button></div>
  `);
        document.getElementById('mNext').onclick = () => {
          if (ON.active) {
            onlineSend({ a: 'continue' });
            return;
          }
          continueRound();
        };
      }
      function showGameOver() {
        const sorted = G.players
          .map((p, i) => ({ ...p }))
          .sort((a, b) => a.score - b.score);
        openModal(`
    <h2>Game over 🏆</h2>
    <p>Lowest total wins.</p>
    <table style="width:100%;font-size:13.5px;border-collapse:collapse">
      ${sorted.map((p, i) => `<tr><td>${i + 1}. ${esc(p.name)}</td><td style="text-align:right">${p.score} pts</td></tr>`).join('')}
    </table>
    <div class="row" style="margin-top:16px"><button class="btn" id="mNew">New game</button></div>
  `);
        document.getElementById('mNew').onclick = () => {
          closeModal();
          chooseGameModal();
        };
      }

      function chooseGameModal() {
        openModal(`
    <h2>Russian Rummy</h2>
    <p>Start a new game or join a friend's room.</p>
    <div class="row" style="margin-top:14px">
      <button class="btn" id="mNewGame">New game</button>
      <button class="btn ghost" id="mJoinGame">Join game</button>
    </div>
  `);
        document.getElementById('mNewGame').onclick = () =>
          setupModal('new');
        document.getElementById('mJoinGame').onclick = () =>
          setupModal('join');
      }

      function setupModal(flow) {
        const joining = flow === 'join';
        const modeField = joining
          ? `<div class="field" style="margin-bottom:10px"><label>Game type</label><div>Friends online</div><input id="seatMode" type="hidden" value="online"></div>`
          : `<div class="field" style="margin-bottom:10px">
      <label>Who is playing?</label>
      <select id="seatMode">
        <option value="online" selected>Friends online — room code</option>
        <option value="human">People at this device</option>
        <option value="computer">Me vs computer</option>
      </select>
    </div>`;
        const onlineInstructions = joining
          ? `Enter your name and the code shared by the host. The game starts automatically when all players have joined.`
          : `Choose <b>Friends online</b> to create a room. Share its code with friends; the game starts automatically when all selected players have joined.`;
        openModal(`
    <h2>Russian Rummy</h2>
    <p>Twenty rounds, each with a required combination. Lowest total points at the end wins.</p>
    ${modeField}
    <div class="field" style="margin-bottom:10px" id="nPlayersRow">
      <label id="nPlayersLbl">Players (2–6)</label>
      <select id="nPlayers">${[2, 3, 4, 5, 6].map((n) => `<option ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select>
    </div>
    <div id="names"></div>
    <div id="onlineBox" style="display:none;margin-top:6px">
      <div class="field" style="margin-bottom:8px">
        <label>Your name (not needed to rejoin a room you are already in)</label>
        <input id="oName" placeholder="Your name" maxlength="14">
      </div>
      <div class="field" style="margin-bottom:8px" id="onlineCodeRow">
        <label>Room code</label>
        <input id="oCode" placeholder="Enter the host's code" maxlength="4" autocomplete="off" style="text-transform:uppercase">
      </div>
      <p class="mini">${onlineInstructions} One turn at a time — close the app and come back whenever you like.</p>
    </div>
    <div class="row" style="margin-top:14px"><button class="btn" id="mStart">${joining ? 'Join game' : 'Create game'}</button><button class="btn ghost" id="mRules">Rules</button></div>
  `);
        const drawNames = () => {
          const mode = document.getElementById('seatMode').value;
          const total = +document.getElementById('nPlayers').value;
          const box = document.getElementById('names');
          box.innerHTML = '';
          const ob = document.getElementById('onlineBox');
          if (ob) ob.style.display = mode === 'online' ? '' : 'none';
          // "Players" is the seat count for local modes and the room's cap for online
          const npRow = document.getElementById('nPlayersRow');
          if (npRow) npRow.style.display = joining ? 'none' : '';
          const lbl = document.getElementById('nPlayersLbl');
          if (lbl)
            lbl.textContent =
              mode === 'online'
                ? 'Max players in the room (2–6)'
                : 'Players (2–6)';
          const codeRow = document.getElementById('onlineCodeRow');
          if (codeRow)
            codeRow.style.display =
              mode === 'online' && joining ? '' : 'none';
          const start = document.getElementById('mStart');
          if (start)
            start.textContent =
              mode === 'online'
                ? joining
                  ? 'Join game'
                  : 'Create game'
                : 'Deal';
          if (mode === 'online') return;
          if (mode === 'human') {
            for (let i = 0; i < total; i++) {
              const f = document.createElement('div');
              f.className = 'field';
              f.style.marginBottom = '8px';
              f.innerHTML = `<label>Player ${i + 1}</label><input id="pn${i}" placeholder="Player ${i + 1}" maxlength="14" value="Player ${i + 1}">`;
              box.appendChild(f);
            }
            return;
          }
          // me vs computer: you are player 1, the rest of the seats are the computer
          const f = document.createElement('div');
          f.className = 'field';
          f.style.marginBottom = '8px';
          f.innerHTML = `<label>Your name</label><input id="pn0" placeholder="You" maxlength="14" value="You">`;
          box.appendChild(f);
          const note = document.createElement('div');
          note.className = 'mini';
          note.style.marginBottom = '8px';
          note.textContent =
            total === 2
              ? 'You and the computer.'
              : `You and ${total - 1} computer players.`;
          box.appendChild(note);
        };
        document.getElementById('nPlayers').onchange = drawNames;
        document.getElementById('seatMode').onchange = drawNames;
        drawNames();
        document.getElementById('mStart').onclick = () => {
          const mode = document.getElementById('seatMode').value;
          const total = +document.getElementById('nPlayers').value;
          if (mode === 'online') {
            startOnline(joining);
            return;
          }
          const names = [];
          const humans = mode === 'human' ? total : 1;
          for (let i = 0; i < humans; i++)
            names.push(
              (document.getElementById('pn' + i).value || '').trim() ||
                (mode === 'computer' ? 'You' : `Player ${i + 1}`),
            );
          const bots = [];
          if (mode !== 'human')
            for (let i = humans; i < total; i++) {
              names.push(total === 2 ? 'Computer' : `Computer ${i}`);
              bots.push(i);
            }
          closeModal();
          newGame(names, bots);
        };
        document.getElementById('mRules').onclick = rulesModal;
      }
      function rulesModal() {
        openModal(`
    <h2>How to play</h2>
    <p style="opacity:1;font-size:13px">
      <b>Deck:</b> 2 decks plus 4 jokers (2–6 players).<br>
      <b>Deal:</b> 12 cards each; the rest is the stock, one card starts the discard pile.<br>
      <b>Wild cards:</b> Jokers and all 2s. A wild can stand in for any card in a set or run. Play its natural match from your hand and click the highlighted wild to swap; the wild returns to your hand.<br>
      <b>A turn:</b> draw one card (stock or the top of the discard pile) → optionally lay down the round's step → optionally add cards to melds already on the table → discard one card.<br>
      <b>Going out:</b> lay down your step and discard your last card. The round ends at once.<br>
      <b>Scoring:</b> wild 20 · Ace 15 · King, Queen, Jack, 10 = 10 · 3–9 = 5.<br>
      A player who went out scores 0 minus a bonus of up to 25; everyone else adds their hand to their total, and a hand that never laid down takes a +25 penalty. Lowest total after round 20 wins.
    </p>
    <p style="opacity:.9;font-size:12.5px;margin-top:6px"><b>The 20 steps</b> are listed in the right-hand panel and in the modal at the start of each round.</p>
    <div class="row"><button class="btn" id="mClose">Close</button></div>
  `);
        document.getElementById('mClose').onclick = () => {
          if (!G) setupModal();
          else closeModal();
        };
      }

      /* ---------- online room: connect, show the code, wait for players ---------- */
      // The browser remembers which seat you had in a room, so a reload or a closed
      // tab puts you back in the same seat without typing anything.
      function rememberSeat(code, seat, name) {
        try {
          localStorage.setItem(
            'rr-seat-' + code,
            JSON.stringify({ seat, name }),
          );
        } catch (e) {}
      }
      function recallSeat(code) {
        try {
          return JSON.parse(localStorage.getItem('rr-seat-' + code) || 'null');
        } catch (e) {
          return null;
        }
      }
      function forgetSeat(code) {
        try {
          localStorage.removeItem('rr-seat-' + code);
        } catch (e) {}
      }

      function startOnline(joining) {
        const name = (document.getElementById('oName').value || '')
          .trim()
          .slice(0, 14);
        const code = (document.getElementById('oCode').value || '')
          .trim()
          .toUpperCase();
        const maxP = +(document.getElementById('nPlayers') || {}).value || 6;
        if (joining && !code) {
          toast('Enter the room code to join a game.');
          return;
        }
        ON.name = name;
        ui.handOrders = Object.create(null);
        ui.addCard = null;
        ui.sel.clear();
        closeModal();
        if (!window.RRNet) {
          toast('Room client did not load.');
          setupModal(joining ? 'join' : 'new');
          return;
        }
        // a remembered seat for this room (a reload) goes first
        const mem = joining ? recallSeat(code) : null;
        const sendSeat = mem ? mem.seat : null;
        const onState = (st) => {
          if (st.pickSeat) {
            pickSeatModal(st);
            return;
          }
          ON.active = true;
          ON.connected = true;
          ON.code = st.code;
          ON.seat = st.seat;
          ON.state = st;
          if (st.seat >= 0)
            rememberSeat(
              st.code,
              st.seat,
              (st.players[st.seat] || {}).name || name,
            );
          if (st.waiting) {
            waitingModal(st);
            return;
          }
          closeModal();
          onlineRefresh();
        };
        // joining / creating failed (bad code, room full, wrong seat): show why, then
        // go back to the setup dialog so the code or name can be fixed
        const onError = (msg) => {
          toast(msg);
          if (!ON.active) setupModal(joining ? 'join' : 'new');
        };
        const onClosed = (msg) => {
          toast(msg);
          ON.connected = false;
          if (ON.active) onlineRefresh();
        };
        if (joining)
          window.RRNet.join(code, name, onState, onError, onClosed, sendSeat);
        else window.RRNet.create(name, onState, onError, onClosed, maxP);
      }

      // Join by code alone: the server sends the seats that are not connected right
      // now, and the player taps the one that is theirs.
      function pickSeatModal(st) {
        const rows = st.players
          .map((p, i) => {
            const open = (st.open || []).indexOf(i) >= 0;
            return `<button class="btn ${open ? '' : 'ghost'}" data-seat="${i}" ${open ? '' : 'disabled'} style="width:100%;margin-bottom:6px;display:flex;justify-content:space-between">
      <span>${esc(p.name)}</span><span class="mini">${open ? 'pick' : 'playing now'}</span></button>`;
          })
          .join('');
        openModal(`
    <h2>Room ${esc(st.code)}</h2>
    <p>Which player are you? Tap your name and you get your seat and your cards back.</p>
    <div>${rows}</div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="mCancel">Cancel</button></div>
  `);
        const m = document.getElementById('modal');
        if (m && m.querySelectorAll) {
          m.querySelectorAll('[data-seat]').forEach((b) => {
            b.onclick = () => {
              const seat = +b.getAttribute('data-seat');
              // ask again, this time naming the seat that is mine
              if (window.RRNet && window.RRNet.reclaim)
                window.RRNet.reclaim(st.code, seat);
            };
          });
        }
        const c = document.getElementById('mCancel');
        if (c)
          c.onclick = () => {
            if (window.RRNet) window.RRNet.close();
            ON.active = false;
            chooseGameModal();
          };
      }

      function waitingModal(st) {
        const maxP = st.maxPlayers || 6;
        const hostSeat = st.host == null ? 0 : st.host;
        const joined = st.players.length;
        const seats = st.players
          .map(
            (p, i) =>
              `<tr><td style="padding:3px 0">${esc(p.name)}${i === st.seat ? ' <span class="mini">(you)</span>' : ''}${i === hostSeat ? ' <span class="mini">· host</span>' : ''}</td></tr>`,
          )
          .join('');
        const free = [];
        for (let i = joined; i < maxP; i++)
          free.push(
            `<tr><td style="padding:3px 0;opacity:.45">seat ${i + 1} — waiting</td></tr>`,
          );
        openModal(`
    <h2>Room ${esc(st.code)}</h2>
    <p>Share this code with your friends — they pick <b>Friends online</b>, type their name and this code.</p>
    <div style="font-size:34px;letter-spacing:8px;text-align:center;color:var(--gold);font-weight:700;margin:6px 0 14px">${esc(st.code)}</div>
    <table style="width:100%;font-size:13.5px;border-collapse:collapse">${seats}${free.join('')}</table>
    <p class="mini" style="margin-top:10px"><b>${joined} of ${maxP}</b> joined. The game starts automatically when all players have joined.</p>
    <div class="row" style="margin-top:14px"><button class="btn ghost" id="mLeave">Leave room</button></div>
  `);
        const lv = document.getElementById('mLeave');
        if (lv)
          lv.onclick = () => {
            if (window.RRNet) window.RRNet.close();
            ON.active = false;
            ON.connected = false;
            ON.code = null;
            chooseGameModal();
          };
      }

      /* ---------- wiring ---------- */
      document.getElementById('stockPile').onclick = () => {
        if (ON.active) {
          onlineSend({ a: 'draw', from: 'stock' });
          return;
        }
        drawStock();
      };
      // In a room the server applies every action, so the buttons send instead of running locally.
      document.getElementById('btnMeld').onclick = () => {
        const s = selectionCards();
        if (ON.active) {
          if (s.length === 1) {
            const targets = meldTargets(s[0]);
            if (targets.length === 1)
              onlineSend({
                a: 'add',
                card: s[0].id,
                meld: targets[0].id,
              });
            else if (targets.length > 1) {
              ui.addCard = s[0].id;
              ui.sel.clear();
              render();
              toast('Choose which meld to add the card to.');
              return;
            } else onlineSend({ a: 'lay', cards: [s[0].id] });
          } else onlineSend({ a: 'lay', cards: s.map((c) => c.id) });
          ui.sel.clear();
          return;
        }
        if (s.length === 1 && meldTargets(s[0]).length) addToMeld();
        else layDown();
      };
      document.getElementById('btnDiscard').onclick = () => {
        if (ON.active) {
          onlineSend({ a: 'discard', card: [...ui.sel][0] });
          ui.sel.clear();
          return;
        }
        discardSel();
      };
      document.getElementById('btnClear').onclick = () => {
        ui.sel.clear();
        ui.addCard = null;
        render();
      };
      document.getElementById('btnRestart').onclick = () => chooseGameModal();
      document.getElementById('btnLeave').onclick = () => {
        if (window.RRNet) window.RRNet.close();
        ON.active = false;
        ON.code = null;
        ON.state = null;
        ON.shownSig = '';
        toast('Left the room.');
        chooseGameModal();
      };
      document.getElementById('btnHelp').onclick = rulesModal;
      document.getElementById('overlay').onclick = (e) => {
        if (e.target.id === 'overlay' && G) closeModal();
      };

      /* ---------- phone: play in landscape, scroll the hand into view ---------- */
      function checkOrientation() {
        const el = document.getElementById('rotate');
        if (!el) return;
        // phones held upright are the only case we block; tablets and desktops are wide enough
        const upright = window.matchMedia(
          '(orientation:portrait) and (max-width:600px) and (pointer:coarse)',
        ).matches;
        el.classList.toggle('show', upright);
        document.body.style.overflow = upright ? 'hidden' : '';
      }
      window.addEventListener('resize', checkOrientation);
      window.addEventListener('orientationchange', () =>
        setTimeout(checkOrientation, 120),
      );
      document.addEventListener('visibilitychange', checkOrientation);
      checkOrientation();

      // On a phone the hand scrolls sideways; keep the card just tapped in view.
      const handArea = document.getElementById('hand');
      handArea.addEventListener(
        'touchstart',
        (e) => {
          ui.suppressHandClick = false;
          const card = e.target.closest
            ? e.target.closest('.hand .card')
            : null;
          if (!card || !handArea.contains(card) || !card.rrCardId) return;
          const touch = e.touches[0];
          const state = {
            id: card.rrCardId,
            card,
            startX: touch.clientX,
            startY: touch.clientY,
            scrollLeft: handArea.scrollLeft,
            targetId: null,
            dragging: false,
            scrolling: false,
            timer: 0,
          };
          state.timer = setTimeout(() => {
            if (ui.touchDrag !== state) return;
            state.dragging = true;
            ui.dragCardId = state.id;
            state.card.classList.add('dragging');
          }, 350);
          ui.touchDrag = state;
        },
        { passive: true },
      );
      handArea.addEventListener(
        'touchmove',
        (e) => {
          const state = ui.touchDrag;
          if (!state) return;
          const touch = e.touches[0];
          const dx = touch.clientX - state.startX;
          const dy = touch.clientY - state.startY;
          if (state.dragging) {
            e.preventDefault();
            const target = document.elementFromPoint(
              touch.clientX,
              touch.clientY,
            );
            const card = target && target.closest
              ? target.closest('.hand .card')
              : null;
            state.targetId =
              card && handArea.contains(card) ? card.rrCardId : null;
          } else if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
            clearTimeout(state.timer);
            if (Math.abs(dx) > Math.abs(dy)) {
              state.scrolling = true;
              handArea.scrollLeft = state.scrollLeft - dx;
              e.preventDefault();
            }
          }
        },
        { passive: false },
      );
      handArea.addEventListener(
        'touchend',
        (e) => {
          const state = ui.touchDrag;
          if (!state) return;
          clearTimeout(state.timer);
          ui.touchDrag = null;
          if (state.dragging) {
            e.preventDefault();
            const touch = e.changedTouches[0];
            const target = document.elementFromPoint(
              touch.clientX,
              touch.clientY,
            );
            const card = target && target.closest
              ? target.closest('.hand .card')
              : null;
            const targetId =
              card && handArea.contains(card) ? card.rrCardId : null;
            state.card.classList.remove('dragging');
            ui.dragCardId = null;
            ui.suppressHandClick = true;
            setTimeout(() => {
              ui.suppressHandClick = false;
            }, 400);
            if (targetId && targetId !== state.id) {
              const rect = card.getBoundingClientRect();
              moveHandCard(
                state.id,
                targetId,
                touch.clientX > rect.left + rect.width / 2,
              );
            }
          } else if (state.scrolling) {
            ui.suppressHandClick = true;
            setTimeout(() => {
              ui.suppressHandClick = false;
            }, 400);
          }
        },
        { passive: false },
      );
      handArea.addEventListener('touchcancel', () => {
        const state = ui.touchDrag;
        if (!state) return;
        clearTimeout(state.timer);
        state.card.classList.remove('dragging');
        ui.touchDrag = null;
        ui.dragCardId = null;
      });
      document.getElementById('hand').addEventListener(
        'click',
        (e) => {
          const card = e.target.closest ? e.target.closest('.card') : null;
          if (!card || !card.scrollIntoView) return;
          const r = card.getBoundingClientRect();
          if (r.left < 0 || r.right > (window.innerWidth || 0)) {
            card.scrollIntoView({
              inline: 'center',
              block: 'nearest',
              behavior: 'smooth',
            });
          }
        },
        true,
      );

      chooseGameModal();

      /* ---------- native Android app (WebView): keep its back button inside the game ---------- */
      document.addEventListener('backbutton', () => {
        const ov = document.getElementById('overlay');
        if (ov && ov.classList.contains('show')) {
          closeModal();
          return;
        }
        if (typeof window.RRBack === 'function') window.RRBack();
      });

      /* ---------- offline: service worker ---------- */
      if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        window.addEventListener('load', () => {
          navigator.serviceWorker.register('sw.js').catch(() => {});
        });
      }
      // No in-page Install button: the game is installed from the browser menu
      // ("Add to Home Screen") or from the Android APK.
