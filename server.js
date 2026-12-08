const WebSocket = require('ws');
const port = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port });

const rooms = {};

function getRoom(code) {
  if (!rooms[code]) {
    rooms[code] = { roles: { BLIND: null, MUTE: null, DEAF: null }, ready: new Set() };
  }
  return rooms[code];
}

function broadcastRoomState(code) {
  const r = rooms[code];
  if (!r) return;
  const taken = Object.keys(r.roles).filter(k => r.roles[k] !== null);
  const msg = JSON.stringify({
    type: 'room_state',
    room: code,
    taken: taken,
    ready_count: r.ready.size
  });
  wss.clients.forEach(c => {
    if (c.roomCode === code && c.readyState === WebSocket.OPEN) {
      c.send(msg);
    }
  });
}

wss.on('connection', (ws) => {
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      wss.clients.forEach((client) => {
        if (client !== ws && client.roomCode === ws.roomCode && client.readyState === WebSocket.OPEN) {
          client.send(data, { binary: true });
        }
      });
      return;
    }

    let msg;
    try { msg = JSON.parse(data.toString()); } catch (e) { return; }
    const code = msg.room;
    if (!code) return;

    if (msg.type === 'check_room') {
      ws.roomCode = code;
      getRoom(code);
      broadcastRoomState(code);
    }
    else if (msg.type === 'claim_role') {
      const r = getRoom(code);
      const role = msg.role;
      if (r.roles[role] === null) {
        for (const k of Object.keys(r.roles)) {
          if (r.roles[k] === ws) r.roles[k] = null;
        }
        r.roles[role] = ws;
        ws.roomCode = code;
        ws.role = role;
        ws.send(JSON.stringify({ type: 'role_ok', room: code, role: role }));
        broadcastRoomState(code);
      } else {
        ws.send(JSON.stringify({ type: 'role_busy', room: code, role: role }));
      }
    }
    else if (msg.type === 'ready') {
      const r = getRoom(code);
      if (ws.role) {
        r.ready.add(ws.role);
        broadcastRoomState(code);
      }
    }
    else {
      wss.clients.forEach((client) => {
        if (client !== ws && client.roomCode === code && client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(msg));
        }
      });
    }
  });

  ws.on('close', () => {
    const code = ws.roomCode;
    if (code && rooms[code]) {
      const r = rooms[code];
      for (const k of Object.keys(r.roles)) {
        if (r.roles[k] === ws) {
          r.roles[k] = null;
          r.ready.delete(k);
        }
      }
      broadcastRoomState(code);
    }
  });
});
