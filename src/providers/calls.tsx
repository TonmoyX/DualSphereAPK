import { activityTarget, isActivityPush } from '@/lib/activity-notify';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { CallScreen, GroupCallScreen, IncomingBanner } from '@/components/call-screen';
import { get } from '@/lib/api';
import { getChatPrefs } from '@/lib/chat-prefs';
import { startRingtone } from '@/lib/sounds';
import { rtc } from '@/lib/rtc';
import { getSocket } from '@/lib/socket';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { ACCEPT_ACTION, DECLINE_ACTION, dismissCallNotifications, isCallPush, isMessagePush } from '@/lib/push';
import { callServiceRunning } from '@/lib/call-service';
import CallNotify from '../../modules/call-notify';
import { useAuth } from './auth';
import { useToast } from './toast';

export type Kind = 'audio' | 'video';
export interface CallUser { id: string; username?: string; displayName: string; avatarUrl: string | null }
export type Phase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';
export interface DirectCall { callId: string | null; conversationId: string; peer: CallUser; kind: Kind; direction: 'out' | 'in' }
export interface GroupCallState { callId: string; kind: Kind; participants: CallUser[] }
export interface Ring { callId: string; conversationId: string; kind: Kind; title: string | null; from: CallUser }
export interface ActiveGroup { callId: string; conversationId: string; kind: Kind; title: string }
export interface Tile { user: CallUser; stream: MediaStream; video: boolean; muted: boolean; connected: boolean }
type Signal = { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; on?: boolean; muted?: boolean; video?: boolean; screen?: boolean };
type Ack = { callId?: string; conversationId?: string; kind?: Kind; participants?: CallUser[]; error?: string };

interface Ctx {
  startCall: (conversationId: string, peer: CallUser, kind: Kind) => void;
  startGroup: (conversationId: string, title: string, kind: Kind) => void;
  joinGroup: (callId: string, conversationId: string, title: string, kind: Kind) => void;
  groupCalls: Record<string, GroupCallState | null>;
  watchGroup: (conversationId: string) => void;
  busy: boolean;
}
const CallCtx = createContext<Ctx>({ startCall: () => {}, startGroup: () => {}, joinGroup: () => {}, groupCalls: {}, watchGroup: () => {}, busy: false });
export const useCalls = () => useContext(CallCtx);

export const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

// ── Ringing: incoming → the ringtone and / or vibration (Chat settings → Calls);
//    outgoing → the "ringing…" tone on the earpiece, loud when the speaker is turned on (rtc.ringback*)
function startRing(pattern: 'ring' | 'ringback'): () => void {
  if (pattern === 'ring') {
    const { callSound, callVibrate } = getChatPrefs();
    return startRingtone(callSound, callVibrate);
  }
  rtc.ringbackStart();
  return () => rtc.ringbackStop();
}

let iceCache: RTCIceServer[] | null = null;
async function iceServers() {
  if (!iceCache) iceCache = (await get<{ iceServers: RTCIceServer[] }>('/calls/config').catch(() => ({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }))).iceServers;
  return iceCache;
}

const permissionText = (e: unknown) =>
  e instanceof Error && /permission|notallowed/i.test(`${e.name} ${e.message}`) ? 'Allow microphone and camera access to make calls' : null;

export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const toast = useToast();

  // ═════════════ 1:1 calls ═════════════
  const [phase, setPhase] = useState<Phase>('idle');
  const [call, setCall] = useState<DirectCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const [speaker, setSpeakerState] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [endText, setEndText] = useState('');
  const [minimized, setMinimized] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [sharing, setSharing] = useState(false); // I'm sharing my screen
  const [remoteScreen, setRemoteScreen] = useState(false); // they're sharing theirs
  const screenTrack = useRef<MediaStreamTrack | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const remote = useRef<MediaStream | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const stopTone = useRef<() => void>(() => {});
  const inAppRing = useRef(false);
  const startInAppRing = () => {
    const stop = startRing('ring');
    inAppRing.current = true;
    stopTone.current = () => { inAppRing.current = false; stop(); };
  };
  const callRef = useRef<DirectCall | null>(null);
  const groupRef = useRef<ActiveGroup | null>(null);
  const startedAt = useRef(0);
  const phaseRef = useRef<Phase>('idle');
  const pendingPush = useRef<{ callId: string; answer: boolean } | null>(null);
  const acceptRef = useRef<() => Promise<void>>(async () => {});
  const declineRef = useRef<() => void>(() => {});
  const setPhaseBoth = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const updateCall = (next: DirectCall | null) => { callRef.current = next; setCall(next); };

  const setSpeaker = (on: boolean) => { setSpeakerState(on); rtc.setSpeaker(on); };

  const cleanup = useCallback(() => {
    stopTone.current();
    if (screenTrack.current) { screenTrack.current.onended = null; screenTrack.current.stop(); screenTrack.current = null; }
    setSharing(false);
    setRemoteScreen(false);
    pc.current?.close();
    pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    remote.current = null;
    pendingIce.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOn(false);
    setRemoteVideo(false);
    setMinimized(false);
    rtc.audioStop();
  }, []);

  const finish = useCallback((text: string) => {
    cleanup();
    setEndText(text);
    setPhaseBoth('ended');
    setTimeout(() => { setPhaseBoth('idle'); updateCall(null); setElapsed(0); }, 1600);
  }, [cleanup]);

  const signal = (data: Signal) => {
    const c = callRef.current;
    if (c?.callId) getSocket().emit('call:signal', { callId: c.callId, data });
  };

  const getMedia = async (kind: Kind) => {
    const s = await rtc.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: kind === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false });
    local.current = s;
    setLocalStream(s);
    setCameraOn(kind === 'video');
    return s;
  };

  const createPc = async () => {
    const conn = new rtc.PeerConnection({ iceServers: await iceServers() });
    pc.current = conn;
    const rs = new rtc.MediaStream();
    remote.current = rs;
    setRemoteStream(rs);
    local.current?.getTracks().forEach((t) => conn.addTrack(t, local.current!));
    conn.addEventListener('icecandidate', (e: RTCPeerConnectionIceEvent) => { if (e.candidate) signal({ type: 'ice', candidate: e.candidate.toJSON() }); });
    conn.addEventListener('track', (e: RTCTrackEvent) => {
      rs.addTrack(e.track);
      if (e.track.kind === 'video') setRemoteVideo(true);
      // new object so the views re-attach
      setRemoteStream(rs);
    });
    conn.addEventListener('connectionstatechange', () => {
      if (conn.connectionState === 'connected') {
        stopTone.current();
        if (!startedAt.current) startedAt.current = Date.now();
        setPhaseBoth('active');
      }
      if (conn.connectionState === 'failed') {
        toast('Call connection failed — try Wi-Fi or mobile data', 'error');
        const c = callRef.current;
        if (c?.callId) getSocket().emit('call:end', { callId: c.callId });
      }
    });
    return conn;
  };

  const flushIce = async () => {
    for (const c of pendingIce.current) await pc.current?.addIceCandidate(c).catch(() => {});
    pendingIce.current = [];
  };

  const ensureAvailable = () => {
    if (rtc.available) return true;
    Alert.alert('Calls', rtc.unavailableReason);
    return false;
  };

  const startCall = useCallback(async (conversationId: string, peer: CallUser, kind: Kind) => {
    if (callRef.current || groupRef.current) return toast("You're already in a call");
    if (!ensureAvailable()) return;
    const attempt = { callId: null, conversationId, peer, kind, direction: 'out' } as DirectCall;
    // Hung up while we were still getting the mic / waiting for the server → this attempt is over
    const cancelled = () => callRef.current !== attempt || phaseRef.current !== 'outgoing';
    try {
      updateCall(attempt);
      setPhaseBoth('outgoing');
      startedAt.current = 0;
      rtc.audioStart(kind);
      setSpeakerState(kind === 'video');
      const media = await getMedia(kind);
      if (cancelled()) {
        media.getTracks().forEach((t) => t.stop());
        if (local.current === media) { local.current = null; setLocalStream(null); setCameraOn(false); }
        return;
      }
      const r = await new Promise<{ callId?: string; error?: string }>((res) => getSocket().emit('call:invite', { conversationId, kind }, res));
      if (cancelled()) { if (r.callId) getSocket().emit('call:end', { callId: r.callId }); return; }
      if (r.error || !r.callId) return finish(r.error ?? 'Call failed');
      const placed = { ...attempt, callId: r.callId };
      updateCall(placed);
      stopTone.current = startRing('ringback');
    } catch (e) {
      if (!cancelled()) finish(permissionText(e) ?? "Couldn't start the call");
    }
  }, [finish]); // eslint-disable-line react-hooks/exhaustive-deps

  const accept = async () => {
    const c = callRef.current;
    if (!c?.callId) return;
    stopTone.current();
    if (!ensureAvailable()) { getSocket().emit('call:reject', { callId: c.callId }); return finish('Call declined'); }
    try {
      setPhaseBoth('connecting');
      rtc.audioStart(c.kind);
      setSpeakerState(c.kind === 'video');
      await getMedia(c.kind);
      await createPc();
      getSocket().emit('call:accept', { callId: c.callId });
    } catch (e) {
      getSocket().emit('call:reject', { callId: c.callId });
      finish(permissionText(e) ?? "Couldn't join the call");
    }
  };
  const decline = () => {
    const c = callRef.current;
    if (c?.callId) getSocket().emit('call:reject', { callId: c.callId });
    finish('Call declined');
  };
  // The red button always works right away: tell the server, but don't wait for its answer (the connection may be
  // reconnecting, or the server may have restarted and forgotten the call) — end it here too.
  const hangUp = () => {
    const c = callRef.current;
    if (!c || phaseRef.current === 'ended' || phaseRef.current === 'idle') return;
    if (c.callId) getSocket().emit('call:end', { callId: c.callId });
    const live = phaseRef.current === 'active';
    finish(live ? `Call ended · ${fmt(Math.floor((Date.now() - startedAt.current) / 1000))}` : 'Call cancelled');
  };
  const toggleMute = () => {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };
  const toggleCamera = async () => {
    if (screenTrack.current) return toast('Stop sharing your screen to use the camera', 'info');
    const conn = pc.current;
    const existing = local.current?.getVideoTracks()[0];
    if (existing) {
      existing.enabled = !existing.enabled;
      setCameraOn(existing.enabled);
      signal({ type: 'camera', on: existing.enabled });
      return;
    }
    try {
      const v = await rtc.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } });
      const track = v.getVideoTracks()[0];
      local.current?.addTrack(track);
      setLocalStream(local.current);
      setCameraOn(true);
      if (conn) {
        // Voice call → video: add the track and renegotiate
        conn.addTrack(track, local.current!);
        const offer = await conn.createOffer({});
        await conn.setLocalDescription(offer);
        signal({ type: 'offer', sdp: offer });
      }
      signal({ type: 'camera', on: true });
      setSpeaker(true);
    } catch {
      toast("Couldn't turn on the camera", 'error');
    }
  };
  const flipCamera = () => {
    const t = local.current?.getVideoTracks()[0];
    if (t) rtc.switchCamera(t);
  };

  // ── Screen share (1:1): the screen takes the place of the camera on the video lane; a voice call gets one ──
  const renegotiate = async (conn: RTCPeerConnection) => {
    const offer = await conn.createOffer({});
    await conn.setLocalDescription(offer);
    signal({ type: 'offer', sdp: offer });
  };
  const videoTransceiver = (conn: RTCPeerConnection) =>
    conn.getTransceivers().find((t) => (t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video') && t.currentDirection !== 'stopped');

  const stopShare = async () => {
    const t = screenTrack.current;
    if (!t) return;
    screenTrack.current = null;
    t.onended = null;
    t.stop();
    setSharing(false);
    const conn = pc.current;
    const cam = local.current?.getVideoTracks()[0] ?? null; // back to the camera (as it was before sharing)
    const tr = conn ? videoTransceiver(conn) : undefined;
    if (tr) await tr.sender.replaceTrack(cam).catch(() => {});
    signal({ type: 'screen', on: false });
    signal({ type: 'camera', on: !!cam?.enabled });
  };

  const startShare = async () => {
    const conn = pc.current;
    if (!conn || screenTrack.current || phaseRef.current !== 'active') return;
    if (!rtc.canShareScreen) return toast('Screen sharing needs the latest DualSphere app', 'info');
    let display: MediaStream;
    try {
      display = await rtc.getDisplayMedia();
    } catch (e) {
      // Cancelled at the system prompt → nothing to say; anything else is shown
      const msg = e instanceof Error ? e.message : '';
      if (msg && !/denied|cancel|abort|permission/i.test(msg)) toast(msg, 'error');
      return;
    }
    const track = display.getVideoTracks()[0];
    if (!track) return;
    if (pc.current !== conn || phaseRef.current !== 'active') { track.stop(); return; } // call ended meanwhile
    screenTrack.current = track;
    track.onended = () => void stopShare(); // stopped from the system bar / notification
    try {
      const tr = videoTransceiver(conn);
      if (tr) {
        await tr.sender.replaceTrack(track);
        if (tr.direction === 'recvonly' || tr.direction === 'inactive') { tr.direction = 'sendrecv'; await renegotiate(conn); }
      } else {
        conn.addTrack(track, new rtc.MediaStream([track])); // voice call: add a video lane once
        await renegotiate(conn);
      }
      setSharing(true);
      setSpeaker(true);
      signal({ type: 'screen', on: true });
      toast('Sharing your screen', 'success');
    } catch {
      toast("Couldn't share your screen", 'error');
      void stopShare();
    }
  };

  // ═════════════ Group calls (mesh) ═════════════
  const [active, setActiveState] = useState<ActiveGroup | null>(null);
  const [ring, setRing] = useState<Ring | null>(null);
  const [tiles, setTiles] = useState<Record<string, Tile>>({});
  const [groupCalls, setGroupCalls] = useState<Record<string, GroupCallState | null>>({});
  const [gMuted, setGMuted] = useState(false);
  const [gCamera, setGCamera] = useState(false);
  const [gLocal, setGLocal] = useState<MediaStream | null>(null);
  const [gElapsed, setGElapsed] = useState(0);
  const [gMin, setGMin] = useState(false);
  const [gLive, setGLive] = useState(false);
  const gLocalRef = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, { pc: RTCPeerConnection; stream: MediaStream; pendingIce: RTCIceCandidateInit[] }>());
  const gStarted = useRef(0);
  const gStopTone = useRef<() => void>(() => {});
  const groupCallsRef = useRef(groupCalls);
  useEffect(() => { groupCallsRef.current = groupCalls; }, [groupCalls]);
  const setActive = (a: ActiveGroup | null) => { groupRef.current = a; setActiveState(a); };
  const patchTile = (id: string, fn: (t: Tile) => Tile) => setTiles((all) => (all[id] ? { ...all, [id]: fn(all[id]) } : all));
  const gSignal = (to: string, data: Signal) => {
    const a = groupRef.current;
    if (a) getSocket().emit('gcall:signal', { callId: a.callId, to, data });
  };

  const connectTo = async (u: CallUser) => {
    const existing = peers.current.get(u.id);
    if (existing) return existing;
    const conn = new rtc.PeerConnection({ iceServers: await iceServers() });
    const stream = new rtc.MediaStream();
    const entry = { pc: conn, stream, pendingIce: [] as RTCIceCandidateInit[] };
    peers.current.set(u.id, entry);
    gLocalRef.current?.getTracks().forEach((t) => conn.addTrack(t, gLocalRef.current!));
    conn.addEventListener('icecandidate', (e: RTCPeerConnectionIceEvent) => { if (e.candidate) gSignal(u.id, { type: 'ice', candidate: e.candidate.toJSON() }); });
    conn.addEventListener('track', (e: RTCTrackEvent) => {
      stream.addTrack(e.track);
      setTiles((all) => (all[u.id] ? { ...all, [u.id]: { ...all[u.id], stream, video: all[u.id].video || e.track.kind === 'video' } } : all));
    });
    conn.addEventListener('connectionstatechange', () => {
      if (conn.connectionState === 'connected') {
        gStopTone.current();
        patchTile(u.id, (t) => ({ ...t, connected: true }));
        if (!gStarted.current) { gStarted.current = Date.now(); setGLive(true); }
        gSignal(u.id, { type: 'state', muted: !gLocalRef.current?.getAudioTracks()[0]?.enabled, video: !!gLocalRef.current?.getVideoTracks()[0]?.enabled });
      }
    });
    setTiles((all) => ({ ...all, [u.id]: all[u.id] ?? { user: u, stream, video: false, muted: false, connected: false } }));
    return entry;
  };
  const dropPeer = (id: string) => {
    peers.current.get(id)?.pc.close();
    peers.current.delete(id);
    setTiles((all) => { const next = { ...all }; delete next[id]; return next; });
  };
  const gCleanup = useCallback(() => {
    gStopTone.current();
    peers.current.forEach((p) => p.pc.close());
    peers.current.clear();
    gLocalRef.current?.getTracks().forEach((t) => t.stop());
    gLocalRef.current = null;
    setGLocal(null);
    setTiles({});
    setGMuted(false);
    setGCamera(false);
    setGMin(false);
    setGElapsed(0);
    gStarted.current = 0;
    setGLive(false);
    groupRef.current = null;
    setActiveState(null);
    rtc.audioStop();
  }, []);

  const begin = async (emitName: 'gcall:start' | 'gcall:join', payload: object, title: string, kind: Kind) => {
    if (groupRef.current || callRef.current) return toast("You're already in a call");
    if (!ensureAvailable()) return;
    try {
      gStopTone.current();
      setRing(null);
      setActive({ callId: '', conversationId: '', kind, title });
      rtc.audioStart(kind);
      setSpeakerState(kind === 'video');
      const s = await rtc.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: kind === 'video' ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false });
      gLocalRef.current = s;
      setGLocal(s);
      setGCamera(kind === 'video');
      const r = await new Promise<Ack>((res) => getSocket().emit(emitName, payload, res));
      if (r.error || !r.callId || !r.conversationId || !r.kind) {
        gCleanup();
        return toast(r.error ?? "Couldn't join the call", 'error');
      }
      setActive({ callId: r.callId, conversationId: r.conversationId, kind: r.kind, title });
      for (const u of r.participants ?? []) {
        const { pc: conn } = await connectTo(u);
        const offer = await conn.createOffer({});
        await conn.setLocalDescription(offer);
        gSignal(u.id, { type: 'offer', sdp: offer });
      }
    } catch (e) {
      gCleanup();
      toast(permissionText(e) ?? "Couldn't join the call", 'error');
    }
  };
  const startGroup = useCallback((conversationId: string, title: string, kind: Kind) => void begin('gcall:start', { conversationId, kind }, title, kind), []); // eslint-disable-line react-hooks/exhaustive-deps
  const joinGroup = useCallback((callId: string, _c: string, title: string, kind: Kind) => void begin('gcall:join', { callId }, title, kind), []); // eslint-disable-line react-hooks/exhaustive-deps
  const leaveGroup = () => {
    const a = groupRef.current;
    if (a?.callId) getSocket().emit('gcall:leave', { callId: a.callId });
    gCleanup();
  };
  const watchGroup = useCallback((conversationId: string) => {
    getSocket().emit('gcall:status', { conversationId }, (r: Ack) =>
      setGroupCalls((all) => ({ ...all, [conversationId]: r.callId ? { callId: r.callId, kind: r.kind!, participants: r.participants ?? [] } : null })),
    );
  }, []);
  const broadcast = (patch: { muted?: boolean; video?: boolean }) => {
    const base = { muted: !gLocalRef.current?.getAudioTracks()[0]?.enabled, video: !!gLocalRef.current?.getVideoTracks()[0]?.enabled };
    peers.current.forEach((_p, id) => gSignal(id, { type: 'state', ...base, ...patch }));
  };
  const gToggleMute = () => {
    const next = !gMuted;
    gLocalRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setGMuted(next);
    broadcast({ muted: next });
  };
  const gToggleCamera = async () => {
    const existing = gLocalRef.current?.getVideoTracks()[0];
    if (existing) {
      existing.enabled = !existing.enabled;
      setGCamera(existing.enabled);
      broadcast({ video: existing.enabled });
      return;
    }
    try {
      const v = await rtc.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
      const track = v.getVideoTracks()[0];
      gLocalRef.current?.addTrack(track);
      setGLocal(gLocalRef.current);
      setGCamera(true);
      for (const [id, p] of peers.current) {
        p.pc.addTrack(track, gLocalRef.current!);
        const offer = await p.pc.createOffer({});
        await p.pc.setLocalDescription(offer);
        gSignal(id, { type: 'offer', sdp: offer });
      }
      broadcast({ video: true });
    } catch {
      toast("Couldn't turn on the camera", 'error');
    }
  };
  const gFlip = () => {
    const t = gLocalRef.current?.getVideoTracks()[0];
    if (t) rtc.switchCamera(t);
  };

  // ═════════════ socket events ═════════════
  useEffect(() => {
    if (!user) return;
    const s = getSocket();
    // 1:1
    const onIncoming = (p: { callId: string; conversationId: string; kind: Kind; from: CallUser }) => {
      if (callRef.current || groupRef.current) return;
      startedAt.current = 0;
      updateCall({ callId: p.callId, conversationId: p.conversationId, peer: p.from, kind: p.kind, direction: 'in' });
      setPhaseBoth('incoming');
      // Off screen with the background service on → the phone-style call notification rings (call-service); the app's
      // own ringtone starts once it's opened (see "Back in the app" below), so it never rings twice
      if (AppState.currentState === 'active' || !CallNotify || !callServiceRunning()) startInAppRing();
      // Opened from the ringing notification before this event arrived → finish what the person tapped
      const pend = pendingPush.current;
      if (pend?.callId === p.callId) {
        pendingPush.current = null;
        if (pend.answer) void acceptRef.current();
      }
    };
    const onAccepted = async ({ callId }: { callId: string }) => {
      if (callRef.current?.callId !== callId) return;
      stopTone.current();
      setPhaseBoth('connecting');
      const conn = await createPc();
      const offer = await conn.createOffer({});
      await conn.setLocalDescription(offer);
      signal({ type: 'offer', sdp: offer });
    };
    const onSignal = async ({ callId, data }: { callId: string; data: Signal }) => {
      if (callRef.current?.callId !== callId) return;
      if (data.type === 'camera') { setRemoteVideo(!!data.on); return; }
      if (data.type === 'screen') { setRemoteScreen(!!data.on); if (data.on) setRemoteVideo(true); return; }
      const conn = pc.current;
      if (!conn) return;
      if (data.type === 'offer' && data.sdp) {
        await conn.setRemoteDescription(data.sdp);
        await flushIce();
        const answer = await conn.createAnswer();
        await conn.setLocalDescription(answer);
        signal({ type: 'answer', sdp: answer });
      } else if (data.type === 'answer' && data.sdp) {
        await conn.setRemoteDescription(data.sdp);
        await flushIce();
      } else if (data.type === 'ice' && data.candidate) {
        if (conn.remoteDescription) await conn.addIceCandidate(data.candidate).catch(() => {});
        else pendingIce.current.push(data.candidate);
      }
    };
    const onEnded = ({ callId, reason, duration }: { callId: string; reason: string; duration: number }) => {
      void dismissCallNotifications();
      if (pendingPush.current?.callId === callId) pendingPush.current = null;
      if (callRef.current?.callId !== callId || phaseRef.current === 'ended') return; // already ended here (hung up)
      const out = callRef.current.direction === 'out';
      finish(reason === 'ended' ? `Call ended · ${fmt(duration)}` : reason === 'declined' ? (out ? 'Call declined' : 'Call ended') : reason === 'busy' ? 'User is busy' : out ? 'No answer' : 'Missed call');
    };
    const onHandled = ({ callId, by }: { callId: string; by: string }) => {
      void dismissCallNotifications();
      if (callRef.current?.callId === callId && by !== s.id && phaseRef.current === 'incoming') { cleanup(); setPhaseBoth('idle'); updateCall(null); }
    };
    // group
    const onRing = (r: Ring) => {
      if (groupRef.current || callRef.current) return;
      setRing(r);
      gStopTone.current();
      gStopTone.current = startRing('ring');
      setTimeout(() => setRing((cur) => { if (cur?.callId === r.callId) { gStopTone.current(); return null; } return cur; }), 45_000);
    };
    const onGHandled = ({ callId, by }: { callId: string; by: string }) => {
      if (by === s.id) return;
      setRing((cur) => { if (cur?.callId === callId) { gStopTone.current(); return null; } return cur; });
    };
    const onState = (p: { conversationId: string; callId: string | null; kind?: Kind; participants?: CallUser[] }) => {
      setGroupCalls((all) => ({ ...all, [p.conversationId]: p.callId ? { callId: p.callId, kind: p.kind!, participants: p.participants ?? [] } : null }));
      if (!p.callId) setRing((cur) => { if (cur?.conversationId === p.conversationId) { gStopTone.current(); return null; } return cur; });
    };
    const onPeerJoined = async ({ callId, user: u }: { callId: string; user: CallUser }) => {
      if (groupRef.current?.callId === callId) await connectTo(u);
    };
    const onPeerLeft = ({ callId, userId }: { callId: string; userId: string }) => {
      if (groupRef.current?.callId === callId) dropPeer(userId);
    };
    const onGSignal = async ({ callId, from, data }: { callId: string; from: string; data: Signal }) => {
      const a = groupRef.current;
      if (a?.callId !== callId) return;
      if (data.type === 'state') { patchTile(from, (t) => ({ ...t, muted: !!data.muted, video: !!data.video || !!data.screen })); return; }
      let entry = peers.current.get(from);
      if (!entry && data.type === 'offer') {
        const info = groupCallsRef.current[a.conversationId]?.participants.find((p) => p.id === from);
        entry = await connectTo(info ?? { id: from, displayName: 'Member', avatarUrl: null });
      }
      if (!entry) return;
      const conn = entry.pc;
      if (data.type === 'offer' && data.sdp) {
        await conn.setRemoteDescription(data.sdp);
        for (const c of entry.pendingIce.splice(0)) await conn.addIceCandidate(c).catch(() => {});
        const answer = await conn.createAnswer();
        await conn.setLocalDescription(answer);
        gSignal(from, { type: 'answer', sdp: answer });
      } else if (data.type === 'answer' && data.sdp) {
        await conn.setRemoteDescription(data.sdp);
        for (const c of entry.pendingIce.splice(0)) await conn.addIceCandidate(c).catch(() => {});
      } else if (data.type === 'ice' && data.candidate) {
        if (conn.remoteDescription) await conn.addIceCandidate(data.candidate).catch(() => {});
        else entry.pendingIce.push(data.candidate);
      }
    };
    const onGEnded = ({ callId }: { callId: string }) => {
      if (groupRef.current?.callId === callId) { gCleanup(); toast('Call ended'); }
    };
    s.on('call:incoming', onIncoming);
    s.on('call:accepted', onAccepted);
    s.on('call:signal', onSignal);
    s.on('call:ended', onEnded);
    s.on('call:handled', onHandled);
    s.on('gcall:ring', onRing);
    s.on('gcall:handled', onGHandled);
    s.on('gcall:state', onState);
    s.on('gcall:peer-joined', onPeerJoined);
    s.on('gcall:peer-left', onPeerLeft);
    s.on('gcall:signal', onGSignal);
    s.on('gcall:ended', onGEnded);
    return () => {
      s.off('call:incoming', onIncoming); s.off('call:accepted', onAccepted); s.off('call:signal', onSignal); s.off('call:ended', onEnded); s.off('call:handled', onHandled);
      s.off('gcall:ring', onRing); s.off('gcall:handled', onGHandled); s.off('gcall:state', onState); s.off('gcall:peer-joined', onPeerJoined);
      s.off('gcall:peer-left', onPeerLeft); s.off('gcall:signal', onGSignal); s.off('gcall:ended', onGEnded);
    };
  }, [user, finish, cleanup, gCleanup]); // eslint-disable-line react-hooks/exhaustive-deps

  // ═════════════ ringing push notification (app in background / closed / screen off) ═════════════
  // Answer → open the app and pick up as soon as the call reaches this connection; Decline → reject it;
  // tapping the notification itself → open the app on the in-app ringing banner.
  useEffect(() => {
    acceptRef.current = accept;
    declineRef.current = decline;
  });
  useEffect(() => {
    if (!user) return;
    // A tap on a ringing call (notification, its Answer / Decline, or the full-screen call screen)
    const onCallTap = (callId: string, action: 'accept' | 'decline' | 'open') => {
      const ringingHere = callRef.current?.callId === callId && phaseRef.current === 'incoming';
      if (action === 'decline') {
        if (ringingHere) declineRef.current();
        else getSocket().emit('call:reject', { callId });
        return;
      }
      const answer = action === 'accept';
      if (ringingHere) {
        if (answer) void acceptRef.current();
        return;
      }
      pendingPush.current = { callId, answer };
      if (!getSocket().connected) getSocket().connect();
      getSocket().emit('call:resync'); // the socket may have stayed connected (background service) — ask again
    };
    const handle = (r: Notifications.NotificationResponse) => {
      const d = r.notification.request.content.data;
      void Notifications.dismissNotificationAsync(r.notification.request.identifier).catch(() => {});
      // New-message notification → open that chat (a moment later on cold start, once navigation is mounted)
      if (isMessagePush(d)) { setTimeout(() => router.push(`/messages/${d.conversationId}`), 300); return; }
      // Activity (like, comment, friend request…) → the post / profile / friends page
      if (isActivityPush(d)) { setTimeout(() => router.push(activityTarget(d)), 300); return; }
      if (!isCallPush(d)) return;
      onCallTap(d.callId, r.actionIdentifier === DECLINE_ACTION ? 'decline' : r.actionIdentifier === ACCEPT_ACTION ? 'accept' : 'open');
    };
    // Phone-style call notification (native): Decline is handled by call-service while the app is closed; here the
    // app is open (or was opened by the tap) → Answer / open. The tap that cold-started the app is waiting for us.
    const nativeSub = CallNotify?.addListener('onCallAction', (a) => { if (a.action !== 'decline') onCallTap(a.callId, a.action); });
    const launchTap = CallNotify?.takePendingAction();
    if (launchTap) onCallTap(launchTap.callId, launchTap.action);
    // App (re)opened while a call is still ringing for me (e.g. it was swiped away) → show the ringing banner again
    getSocket().emit('call:resync');
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    // Cold start: the tap that launched the app
    void Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        if (!r) return;
        void Notifications.clearLastNotificationResponseAsync().catch(() => {});
        handle(r);
      })
      .catch(() => {});
    return () => { sub.remove(); nativeSub?.remove(); };
  }, [user]);
  // Back in the app: drop stale "Incoming call" notifications (keep the one still ringing, if any). A call still
  // ringing moves from the phone-style notification to the in-app call screen and its ringtone.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      const ringingId = phaseRef.current === 'incoming' ? (callRef.current?.callId ?? undefined) : undefined;
      void dismissCallNotifications(ringingId);
      if (ringingId && CallNotify) {
        CallNotify.cancelIncomingCall(ringingId);
        // a moment later — opened by Accept on the call screen, it's being picked up already (no ring blip)
        setTimeout(() => {
          if (phaseRef.current === 'incoming' && callRef.current?.callId === ringingId && !inAppRing.current) startInAppRing();
        }, 500);
      }
    });
    return () => sub.remove();
  }, []);
  // Opened over the lock screen for a call → stay there while it rings / lasts, then hand the phone back to the lock
  // screen (the app isn't shown over it otherwise)
  const inCall = phase !== 'idle' || !!active;
  useEffect(() => {
    if (!inCall) void CallNotify?.setShowOverLockScreen(false).catch(() => {});
  }, [inCall]);

  // Ringing out but the server never says how it ended (e.g. it restarted) → stop after a minute
  useEffect(() => {
    if (phase !== 'outgoing') return;
    const t = setTimeout(() => {
      const c = callRef.current;
      if (phaseRef.current !== 'outgoing') return;
      if (c?.callId) getSocket().emit('call:end', { callId: c.callId });
      finish('No answer');
    }, 60_000);
    return () => clearTimeout(t);
  }, [phase, finish]);

  // Stuck connecting → give up after 30 s
  useEffect(() => {
    if (phase !== 'connecting') return;
    const t = setTimeout(() => {
      toast("Couldn't connect the call — one of you may be on a network that blocks calls", 'error');
      const c = callRef.current;
      if (c?.callId) getSocket().emit('call:end', { callId: c.callId });
      else finish("Couldn't connect");
    }, 30_000);
    return () => clearTimeout(t);
  }, [phase, finish]); // eslint-disable-line react-hooks/exhaustive-deps

  // Timers
  useEffect(() => {
    if (phase !== 'active') return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (!active?.callId) return;
    const t = setInterval(() => gStarted.current && setGElapsed(Math.floor((Date.now() - gStarted.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [active?.callId]);

  // Signed out mid-call → hang up
  useEffect(() => {
    if (user) return;
    if (callRef.current) hangUp();
    if (groupRef.current) leaveGroup();
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the socket alive while the app is in the background during a call
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && !getSocket().connected) getSocket().connect();
    });
    return () => sub.remove();
  }, []);

  const busy = phase !== 'idle' || !!active;

  return (
    <CallCtx.Provider value={{ startCall, startGroup, joinGroup, groupCalls, watchGroup, busy }}>
      {children}
      {phase === 'incoming' && call && (
        <IncomingBanner name={call.peer.displayName} avatarUrl={call.peer.avatarUrl} kind={call.kind} group={false} onAccept={accept} onDecline={decline} />
      )}
      {ring && !active && (
        <IncomingBanner
          name={ring.title ?? 'Group call'}
          subtitle={`${ring.from.displayName} started a ${ring.kind === 'video' ? 'video' : 'voice'} call`}
          avatarUrl={ring.from.avatarUrl}
          kind={ring.kind}
          group
          onAccept={() => joinGroup(ring.callId, ring.conversationId, ring.title ?? 'Group call', ring.kind)}
          onDecline={() => { getSocket().emit('gcall:decline', { callId: ring.callId }); gStopTone.current(); setRing(null); }}
        />
      )}
      {phase !== 'idle' && phase !== 'incoming' && call && (
        <CallScreen
          call={call}
          phase={phase}
          status={phase === 'outgoing' ? (call.callId ? 'Ringing…' : 'Calling…') : phase === 'connecting' ? 'Connecting…' : phase === 'active' ? fmt(elapsed) : endText}
          localStream={localStream}
          remoteStream={remoteStream}
          remoteVideo={remoteVideo && phase === 'active'}
          cameraOn={cameraOn}
          muted={muted}
          speaker={speaker}
          minimized={minimized}
          onMinimize={setMinimized}
          onMute={toggleMute}
          onCamera={() => void toggleCamera()}
          onFlip={flipCamera}
          onSpeaker={() => setSpeaker(!speaker)}
          sharing={sharing}
          remoteScreen={remoteScreen && phase === 'active'}
          onShare={phase === 'active' && rtc.canShareScreen ? () => void (sharing ? stopShare() : startShare()) : undefined}
          onHangUp={hangUp}
        />
      )}
      {active && (
        <GroupCallScreen
          title={active.title}
          connecting={!active.callId}
          elapsed={gLive ? fmt(gElapsed) : Object.keys(tiles).length ? 'Connecting…' : 'Waiting for others to join…'}
          tiles={Object.values(tiles)}
          localStream={gLocal}
          me={user ? { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl } : null}
          cameraOn={gCamera}
          muted={gMuted}
          speaker={speaker}
          minimized={gMin}
          onMinimize={setGMin}
          onMute={gToggleMute}
          onCamera={() => void gToggleCamera()}
          onFlip={gFlip}
          onSpeaker={() => setSpeaker(!speaker)}
          onLeave={leaveGroup}
        />
      )}
    </CallCtx.Provider>
  );
}
