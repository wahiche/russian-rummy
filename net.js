/* Russian Rummy — online room client.
   Talks to the small relay server (server.js) over a WebSocket. The server owns
   the game state and the deck; this client sends actions and redraws whatever
   snapshot it gets back. Works for both "play at this device" and "join by code". */
(function(){
  const Net = {
    ws: null, code: null, seat: null, connected: false, mode: 'local',
    onState: null, onError: null, onClosed: null, lastPing: 0,

    // The room server is a small Node program (server.js). It can be on this
    // same address (when the page is served by it) or on a different port
    // (when the page is served by the app's static server): try this origin
    // first, then the local room-server port.
    _candidates(){
      // A page opened from the Android app (file://) or from a static host has
      // no room server on its own address: it asks the deployed one instead.
      const hosted = 'wss://russian-rummy-room.onrender.com/ws';
      const local = location.protocol === 'file:' || !location.host;
      if (local) return [hosted];
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const here = proto + '//' + location.host + '/ws';
      if (location.protocol === 'https:') return [here, hosted];
      if (location.port === '8080') return [here];
      // the dev server (62579): try this origin, the local room server, then the hosted one
      return [here, proto + '//' + location.hostname + ':8080/ws', hosted];
    },

    connect(code, seat, name, onState, onError, onClosed, wantSeat, maxPlayers){
      Net.close();
      Net.onState = onState; Net.onError = onError; Net.onClosed = onClosed;
      const urls = Net._candidates();
      let idx = 0, gotState = false;
      const tryNext = ()=>{
        if (idx >= urls.length){ onError && onError('No room server is running. Start it with: node server.js'); return; }
        const url = urls[idx++];
        let ws;
        try { ws = new WebSocket(url); } catch(e){ tryNext(); return; }
        Net.ws = ws;
        let opened = false;
        ws.onopen = ()=>{
          opened = true;
          Net.connected = true;
          ws.send(JSON.stringify({ t:'join', code, seat: (wantSeat == null ? seat : wantSeat), name, maxPlayers: maxPlayers || 6 }));
        };
        ws.onmessage = (ev)=>{
          let m; try { m = JSON.parse(ev.data); } catch(e){ return; }
          if (m.t === 'state'){ gotState = true; Net.code = m.code || Net.code; Net.seat = m.seat; onState && onState(m); }
          else if (m.t === 'error'){ onError && onError(m.msg || 'Server error.'); }
          else if (m.t === 'closed'){ onClosed && onClosed(m.msg || 'Room closed.'); }
        };
        ws.onerror = ()=>{ /* handled in onclose */ };
        ws.onclose = ()=>{
          if (Net.ws !== ws) return;
          Net.connected = false;
          if (!opened && !gotState){ tryNext(); return; }
          if (gotState) onClosed && onClosed('Disconnected from the room.');
          else onError && onError('Connection error.');
        };
      };
      tryNext();
    },

    send(action){
      if (!Net.ws || Net.ws.readyState !== 1) return false;
      Net.ws.send(JSON.stringify(Object.assign({ t:'action' }, action)));
      return true;
    },

    close(){
      if (Net.ws){
        try { Net.ws.onclose = null; Net.ws.close(); } catch(e){}
      }
      Net.ws = null; Net.connected = false; Net.code = null; Net.seat = null;
    },

    create(name, onState, onError, onClosed, maxPlayers){
      Net.mode = 'online';
      Net.connect('', null, name, onState, onError, onClosed, null, maxPlayers);
    },

    join(code, name, onState, onError, onClosed, wantSeat){
      Net.mode = 'online';
      Net.connect(code.toUpperCase().trim(), null, name, onState, onError, onClosed, wantSeat);
    },

    // Code-only rejoin: ask again naming the seat that is mine.
    reclaim(code, seat){
      const st = Net.onState, err = Net.onError, closed = Net.onClosed;
      Net.connect(code, seat, '', st, err, closed, seat);
    },
  };
  window.RRNet = Net;
})();
