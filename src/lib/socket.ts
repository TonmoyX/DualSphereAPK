import { io, type Socket } from 'socket.io-client';
import { API_URL, freshAccessToken } from './api';

let socket: Socket | null = null;

/** One shared connection; the access token rides in the handshake (auth.token). */
export function getSocket(): Socket {
  if (!socket) {
    socket = io(API_URL, {
      transports: ['websocket'],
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
