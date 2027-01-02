#!/usr/bin/env node
/* Russian Rummy — room server.
   A tiny Node relay: it owns the game state (so the same rules engine runs on the
   server), hands each player only their own hand, and passes actions through.
   Start it with:   node server.js          (serves the page on http://127.0.0.1:8080)

   Why a server: in an online game a player's hand must never be sent to the other
   players' browsers, so the rules engine has to run somewhere neutral. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const PORT = +(process.env.PORT || 8080);
const ROOT = __dirname;

/* ---- load the same rules engine the page uses, without the browser bits ---- */
let js = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
js = js.split('/* ---------- wiring')[0];
js = js.replace(/^\s*(const|let) /gm, 'var ');
const engine = {};
// the engine's render() reaches for the DOM; give it a harmless stub so the
// server can run the rules with no browser at all
function stubEl(){
  const el = {
    innerHTML: '', textContent: '', className: '', value: '', disabled: false, onclick: null,
    style: { cssText: '', width: '', display: '' },
    children: [],
    classList: { add(){}, remove(){}, contains(){ return false }, toggle(){} },
    appendChild(){ return el; }, insertAdjacentHTML(){}, addEventListener(){},
  };
  return el;
}
const document = { getElementById: () => stubEl(), createElement: () => stubEl() };
engine.document = document;
engine.setTimeout = () => 0;
engine.clearTimeout = () => {};
vm.createContext(engine);
vm.runInContext(js + `
  this.__engine = {
    STEPS, ROUNDS, HAND_SIZE, stepText, stepPts, handPts, cardPts,
    newGame, startRound, drawStock, takeDiscard, layDown, addToMeld, doAdd, doAddCards,
    discardSel, finishRound, continueRound, nextTurn, cur, aiPlay, aiRun,
    meldTargets, meldTargetsForCards, wildSwapTargets, doSwap, splitIntoMelds, stepMatches,
    isLegalMeld, ui, selectionCards,
    getG: () => G, setG: (v) => { G = v; }
  };
`, engine);
const E = engine.__engine;

/* ---- rooms ---- */
const rooms = new Map();   // code -> {code, names, started, G, host}
const sockets = new Map(); // ws -> {code, seat}

/* Save the room list to disk after every change, so restarting the server
   (which the app does when this computer restarts) does not lose a game in
   progress. A player reconnects by typing the same name and code. */
const SAVE = path.join(ROOT, 'rooms.json');
// On a hosted free tier the disk is wiped on every deploy and may be read-only:
// set RR_NO_SAVE=1 to keep rooms in memory only.
const SAVE_ON = !process.env.RR_NO_SAVE;
function saveRooms(){
  if (!SAVE_ON) return;
  try {
    const out = {};
    for (const [code, r] of rooms) if (r.started && r.G) out[code] = { names: r.names, G: r.G };
    fs.writeFileSync(SAVE, JSON.stringify(out));
  } catch(e){}
}
function loadRooms(){
  if (!SAVE_ON) return;
  try {
    const raw = JSON.parse(fs.readFileSync(SAVE, 'utf8'));
    for (const code of Object.keys(raw)){
      const r = raw[code];
      if (r.G && Array.isArray(r.G.players)) {
        for (const p of r.G.players) {
          if (!Number.isInteger(p.step)) {
            const round = Math.max(0, Math.min(r.G.round || 0, E.ROUNDS));
            p.step =
              round +
              (r.G.phase === 'roundover' && p.laid && round < E.ROUNDS
                ? 1
                : 0);
          }
        }
        if (
          r.G.phase === 'gameover' &&
          r.G.roundResult &&
          !Array.isArray(r.G.roundResult.finishers)
        ) {
          const finishers = r.G.players.map((_, i) => i);
          const lowestScore = Math.min(...r.G.players.map((p) => p.score));
          r.G.roundResult.finishers = finishers;
          r.G.roundResult.winners = finishers.filter(
            (i) => r.G.players[i].score === lowestScore,
          );
        } else if (
          r.G.phase === 'roundover' &&
          r.G.roundResult &&
          !Array.isArray(r.G.roundResult.finishers)
        ) {
          const finishers = r.G.players
            .map((p, i) => (p.step === E.ROUNDS ? i : -1))
            .filter((i) => i >= 0);
          if (finishers.length) {
            const lowestScore = Math.min(
              ...finishers.map((i) => r.G.players[i].score),
            );
            r.G.roundResult.finishers = finishers;
            r.G.roundResult.winners = finishers.filter(
              (i) => r.G.players[i].score === lowestScore,
            );
            r.G.phase = 'gameover';
          }
        }
      }
      rooms.set(code, { code, names: r.names, started: true, G: r.G, host: 0 });
    }
  } catch(e){}
}
loadRooms();

function newCode(){
  let c;
  do { c = crypto.randomBytes(2).toString('hex').toUpperCase(); } while (rooms.has(c));
  return c;
}

// Build the game on the server: every seat is a human (no AI in online rooms).
function startRoom(room){
  const names = room.names.slice();
  E.newGame(names);
  // newGame deals round 1 through startRound, which calls render() — there is no
  // DOM here, so the engine's render() is a no-op in this context.
  room.G = E.getG();
  room.started = true;
}

// The snapshot a player is allowed to see: their own hand only, everyone else's
// hand as a count.
function snapshot(room, seat){
  const G = room.G;
  // seats that exist in this room but have nobody connected right now
  const live = new Set();
  for (const [, info] of sockets) if (info.code === room.code && info.ws && info.ws.readyState === 1) live.add(info.seat);
  const names = G ? G.players.map(p=>p.name) : room.names;
  const open = names.map((n, i)=> i).filter(i => !live.has(i));
  if (!G){
    // waiting room: everyone sees the seats that have filled, no cards yet
    return {
      t: 'state', code: room.code, seat, open,
      waiting: true,
      maxPlayers: room.maxPlayers || 6, host: room.host || 0,
      players: room.names.map(n=>({ name: n, score: 0, step: 0, out: false, laid: false, count: 0, hand: null })),
      phase: 'draw', round: 0, turn: 0, dealer: 0, laidDown: false,
      stock: 0, discardTop: null, discardCount: 0, melds: [], log: [], roundResult: null,
      started: false,
    };
  }
  const players = G.players.map((p, i)=>({
    name: p.name, score: p.score, out: p.out,
    step: p.step, laid: p.laid,
    count: p.hand.length,
    hand: i === seat ? p.hand : null,
  }));
  return {
    t: 'state',
    code: room.code,
    seat,
    open,
    maxPlayers: room.maxPlayers || 6, host: room.host || 0,
    phase: G.phase, round: G.round, turn: G.turn,
    dealer: G.dealer, laidDown: !!(G.players[G.turn] && G.players[G.turn].laid),
    players,
    stock: G.stock.length,
    discardTop: G.discard.length ? G.discard[G.discard.length-1] : null,
    discardCount: G.discard.length,
    melds: G.melds,
    log: G.log.slice(0, 60),
    roundResult: G.roundResult,
    started: room.started,
  };
}

function broadcast(room){
  for (const [ws, info] of sockets){
    if (info.code !== room.code) continue;
    if (ws.readyState !== 1 || info.seat == null || info.seat < 0) continue;
    try { ws.send(JSON.stringify(snapshot(room, info.seat))); } catch(e){}
  }
}

/* ---- apply one action on the server, for the seat that sent it ---- */
function applyAction(room, seat, a){
  if (a.a === 'start'){
    if (room.started) return 'The game has already started.';
    if (seat !== (room.host || 0)) return 'Only the host can deal.';
    if (room.names.length < (room.maxPlayers || 6)) return 'Wait for all players to join.';
    startRoom(room);
    return null;
  }
  const G = room.G;
  if (!G) return 'The game has not started yet.';
  if (a.a === 'continue'){
    if (G.phase !== 'roundover') return 'The round is not over yet.';
    E.setG(G);
    E.continueRound();
    return null;
  }
  if (G.turn !== seat) return 'It is not your turn.';
  E.setG(G);
  if (a.a === 'draw'){
    if (G.phase !== 'draw') return 'You already drew.';
    if (a.from === 'discard') E.takeDiscard(); else E.drawStock();
  } else if (a.a === 'lay'){
    if (Array.isArray(a.melds)) {
      if (!E.layDown(a.melds)) {
        const step = G.players[seat] ? G.players[seat].step : 0;
        return 'Those groups do not satisfy step ' + (step + 1) + ': you need ' + E.stepText(step) + '.';
      }
    } else {
      E.ui.selectionOrder = (a.cards || []).slice();
      try {
        E.ui.sel.clear(); (a.cards || []).forEach(id => E.ui.sel.add(id));
        if (!E.selectionCards().length) return 'Those cards are not in your hand.';
        const before = G.melds.length;
        E.layDown();
        if (G.melds.length === before && !(G.players[seat] && G.players[seat].laid)) {
          const step = G.players[seat] ? G.players[seat].step : 0;
          return 'That is not step ' + (step + 1) + ': you need ' + E.stepText(step) + '.';
        }
      } finally {
        E.ui.selectionOrder = null;
      }
    }
    // going out ends the round; the round result is now waiting for "next round"
    if (G.phase === 'roundover' && G.roundResult){
      // fall through: the snapshot carries roundResult
    }
  } else if (a.a === 'add'){
    const ids = Array.isArray(a.cards) ? a.cards : a.card ? [a.card] : [];
    E.ui.sel.clear(); ids.forEach(id => E.ui.sel.add(id));
    const selected = E.selectionCards();
    if (!ids.length || selected.length !== ids.length)
      return 'Those cards are not in your hand.';
    const targets = E.meldTargetsForCards(selected);
    if (!targets.length)
      return selected.length > 1
        ? 'Those cards do not fit together on a set.'
        : 'That card does not fit any meld on the table.';
    const meld = a.meld
      ? targets.find((candidate) => candidate.id === a.meld)
      : targets.length === 1
        ? targets[0]
        : null;
    if (!meld)
      return 'Choose which meld to add those cards to.';
    if (!E.doAddCards(meld, selected))
      return 'Those cards could not be added to that meld.';
  } else if (a.a === 'swap'){
    E.ui.sel.clear(); if (a.card) E.ui.sel.add(a.card);
    const selected = E.selectionCards();
    if (selected.length !== 1) return 'That card is not in your hand.';
    const target = E.wildSwapTargets(selected[0]).find(
      candidate =>
        candidate.meld.id === a.meld && candidate.wild.id === a.wild
    );
    if (!target) return 'That card cannot replace that wild card.';
    if (!E.doSwap(target.meld, target.wild, selected[0]))
      return 'The wild card could not be swapped.';
  } else if (a.a === 'discard'){
    E.ui.sel.clear(); if (a.card) E.ui.sel.add(a.card);
    if (!E.selectionCards().length) return 'That card is not in your hand.';
    E.discardSel();
  } else if (a.a === 'restart'){
    startRoom(room);
  } else {
    return 'Unknown action.';
  }
  return null;
}

/* ---- minimal WebSocket (RFC6455) so the server needs no packages ---- */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function wsAccept(key){
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}
function wsFrame(str, opcode){
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536){ head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
  return Buffer.concat([head, payload]);
}
function wsParse(buf){
  // returns {opcode, payload} for a single client frame (unmasked from client)
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f, off = 2;
  if (len === 126){ if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127){ if (buf.length < 10) return null; len = buf.readUInt32BE(6); off = 10; }
  const maskOff = off;
  if (masked) off += 4;
  if (buf.length < off + len) return null;
  let payload = buf.slice(off, off + len);
  if (masked){
    const mask = buf.slice(maskOff, maskOff + 4);
    payload = Buffer.from(payload.map((b, i) => b ^ mask[i % 4]));
  }
  return { opcode, payload, rest: buf.slice(off + len) };
}

/* ---- static files ---- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const server = http.createServer((req, res)=>{
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  if (p === '/health'){ res.writeHead(200, {'Content-Type':'text/plain'}); res.end('ok'); return; }
  const file = path.join(ROOT, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(ROOT)){ res.writeHead(403); res.end('no'); return; }
  fs.readFile(file, (err, data)=>{
    if (err){ res.writeHead(404, {'Content-Type':'text/plain'}); res.end('not found'); return; }
    res.writeHead(200, {'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'});
    res.end(data);
  });
});

/* ---- upgrade to WebSocket ---- */
server.on('upgrade', (req, socket)=>{
  if (!req.url.startsWith('/ws')){ socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key){ socket.destroy(); return; }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n'
  );
  const ws = {
    send(str){ try { socket.write(wsFrame(str, 0x1)); } catch(e){} },
    close(){ try { socket.write(wsFrame('', 0x8)); socket.end(); } catch(e){} },
    readyState: 1,
  };
  ws.ws = ws;
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk)=>{
    buf = Buffer.concat([buf, chunk]);
    for (;;){
      const f = wsParse(buf);
      if (!f) break;
      buf = f.rest;
      if (f.opcode === 0x8){ sockets.delete(ws); try { socket.end(); } catch(e){} return; }
      if (f.opcode === 0x9){ try { socket.write(wsFrame('', 0xa)); } catch(e){} continue; }
      if (f.opcode !== 0x1) continue;
      let msg; try { msg = JSON.parse(f.payload.toString('utf8')); } catch(e){ continue; }
      handleMessage(ws, msg);
    }
  });
  const gone = ()=>{ ws.readyState = 3; sockets.delete(ws); };
  socket.on('close', gone);
  socket.on('error', gone);
  socket.on('end', gone);
});

function handleMessage(ws, m){
  if (m.t === 'join'){
    let code = (m.code || '').toUpperCase().trim();
    let room = code ? rooms.get(code) : null;
    if (!code){
      // create a fresh room; this player takes seat 0
      code = newCode();
      const maxP = Math.min(6, Math.max(2, +m.maxPlayers || 6));
      room = { code, names: [], started: false, G: null, host: 0, maxPlayers: maxP };
      rooms.set(code, room);
    }
    if (!room){ ws.send(JSON.stringify({ t:'error', msg:'No room with that code.' })); return; }
    // Who is this? Three ways, in order:
    //   1. the browser remembered the seat for this room (a reload, a closed tab)
    //   2. they typed the same name as a seat that exists
    //   3. the room is still waiting and has a free seat -> take it
    // Otherwise, a code-only rejoin: they get the list of seats that are not
    // connected right now and pick which one is theirs (no name needed).
    const name = (m.name || 'Player').slice(0, 14);
    const seats = room.G ? room.G.players.length : room.names.length;
    const live = new Set();
    for (const [, info] of sockets) if (info.code === room.code && info.ws && info.ws.readyState === 1) live.add(info.seat);
    const open = [];
    for (let i=0;i<seats;i++) if (!live.has(i)) open.push(i);

    let seat = -1;
    // a remembered seat (a reload) is trusted only if it is free right now
    if (m.seat != null && m.seat >= 0 && m.seat < seats && !live.has(m.seat)) seat = m.seat;
    if (seat < 0 && m.name) seat = room.names.findIndex(n => n === name);
    if (seat < 0 && m.name && !room.started && room.names.length < (room.maxPlayers || 6)){
      seat = room.names.length;
      room.names.push(name);
    }
    if (seat < 0 && m.code && !m.name){
      // code only, no name: let them pick the seat they were in — unless they
      // asked for a seat that is taken right now, which is an error, not a list
      const askedTaken = (m.seat != null && m.seat >= 0 && m.seat < seats && live.has(m.seat));
      if (!askedTaken){
      ws.send(JSON.stringify({ t:'state', code: room.code, seat: -1, open,
        waiting: true, pickSeat: true,
        maxPlayers: room.maxPlayers || 6, host: room.host || 0,
        started: room.started,
        players: (room.G ? room.G.players : room.names.map(n=>({name:n}))).map(p=>({ name:p.name, score:p.score||0, out:false, count:0, hand:null })),
        phase:'draw', round:0, turn:0, dealer:0, laidDown:false, stock:0, discardTop:null, discardCount:0, melds:[], log:[], roundResult:null }));
      return;
      }
    }
    if (seat < 0){
      // someone else is in that seat right now, or the room is full
      const why = (m.seat != null && m.seat >= 0 && live.has(m.seat))
        ? 'Someone is already playing that seat. Pick another name.'
        : (room.started ? 'That room is already playing. Type the same name you used to get back in.' : 'That room is full (' + (room.maxPlayers || 6) + ' players).');
      ws.send(JSON.stringify({ t:'error', msg: why }));
      return;
    }
    // a seat that is connected right now belongs to whoever is playing it
    if (live.has(seat)){
      ws.send(JSON.stringify({ t:'error', msg:'Someone is already playing that seat. Pick another name.' }));
      return;
    }
    sockets.set(ws, { code, seat, ws });
    if (!room.started && room.names.length >= (room.maxPlayers || 6)){
      startRoom(room);
      saveRooms();
    }
    // tell everyone about the seat that just came online (or the one that was
    // filled the room), then send this player their own snapshot
    broadcast(room);
    ws.send(JSON.stringify(snapshot(room, seat)));
    return;
  }
  const info = sockets.get(ws);
  if (!info) return;
  const room = rooms.get(info.code);
  if (!room) return;
  if (m.t === 'action'){
    const err = applyAction(room, info.seat, m);
    if (err){ ws.send(JSON.stringify({ t:'error', msg: err })); return; }
    saveRooms();
    broadcast(room);
  }
}

server.listen(PORT, '0.0.0.0', ()=>{
  console.log('Russian Rummy room server listening on port ' + PORT);
});
