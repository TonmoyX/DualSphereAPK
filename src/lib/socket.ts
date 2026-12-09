import { io, type Socket } from 'socket.io-client';
import { API_URL, freshAccessToken } from './api';

let socket: Socket | null = null;

/** One shared connection; the access token rides in the handshake (auth.token). */
export function getSocket(): Socket {
  if (!socket) {
    socket = io(API_URL, {
      // WebSocket first; on networks that block or keep breaking it (some mobile carriers, captive Wi-Fi) fall back
      // to HTTP long-polling instead of never connecting — messages and calls still arrive
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      // come back fast after a drop (phone waking up, network switch): a call may be ringing for us right now
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
      // refreshed before every (re)connect — see freshAccessToken
      auth: (cb) => void freshAccessToken().then((token) => cb({ token: token ?? '' }), () => cb({ token: '' })),
    });
  }
  return socket;
}

export function reconnectSocket() {
  if (!socket) return;
  socket.disconnect();
  socket.connect();
}

export function closeSocket() {
  socket?.disconnect();
  socket = null;
}
