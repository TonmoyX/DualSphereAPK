import { LinearGradient } from 'expo-linear-gradient';
import { Mic, MicOff, Minimize2, Phone, PhoneOff, ScreenShare, ScreenShareOff, SwitchCamera, Users, Video, VideoOff } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, PanResponder, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { rtc } from '@/lib/rtc';
import type { CallUser, DirectCall, Phase, Tile } from '@/providers/calls';
import { Avatar } from './ui';

const BG: [string, string, string] = ['#1e1b4b', '#0f172a', '#042f2e'];

/** Speaker cone (same drawing as the lucide icons) with sound waves: 2 on the earpiece, 3 when loud. */
const WAVES = [
  'M13.95 9.11A4.5 4.5 0 0 1 13.95 14.89',
  'M16.63 6.86A8 8 0 0 1 16.63 17.14',
  'M19.31 4.61A11.5 11.5 0 0 1 19.31 19.39',
];
function SpeakerIcon({ waves, size, color }: { waves: 2 | 3; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
      {WAVES.slice(0, waves).map((d) => <Path key={d} d={d} />)}
    </Svg>
  );
}

function CtrlBtn({ icon, label, onPress, active, accent, danger, size = 60 }: { icon: ReactNode; label?: string; onPress: () => void; active?: boolean; accent?: string; danger?: boolean; size?: number }) {
  return (
    <View style={{ alignItems: 'center', gap: 6, minWidth: size + 4 }}>
      <Pressable
        onPress={onPress}
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        style={({ pressed }) => ({
          width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
          transform: [{ scale: pressed ? 0.92 : 1 }],
          backgroundColor: danger ? '#ef4444' : accent ?? (active ? '#fff' : 'rgba(255,255,255,0.12)'),
          borderWidth: active || accent || danger ? 0 : 1, borderColor: 'rgba(255,255,255,0.22)',
          shadowColor: accent ?? '#000', shadowOpacity: accent ? 0.6 : 0.25, shadowRadius: accent ? 12 : 6, shadowOffset: { width: 0, height: 3 },
          elevation: accent ? 8 : 0,
        })}
      >
        {icon}
      </Pressable>
      {!!label && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ maxWidth: size + 14, color: 'rgba(255,255,255,0.9)', fontSize: 11, fontWeight: '600', textAlign: 'center' }}>{label}</Text>}
    </View>
  );
}

function Pulse({ children, on }: { children: ReactNode; on: boolean }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on) return;
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [on, v]);
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      {on && (
        <Animated.View
          style={{
            position: 'absolute', width: 132, height: 132, borderRadius: 66, backgroundColor: 'rgba(255,255,255,0.25)',
            transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.6] }) }],
            opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
          }}
        />
      )}
      {children}
    </View>
  );
}

/** Small floating pill shown while a call is minimized. */
function MiniPill({ title, status, onExpand, onHangUp }: { title: string; status: string; onExpand: () => void; onHangUp: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 64, left: 12, right: 12, alignItems: 'center', zIndex: 1000 }}>
      <Pressable onPress={onExpand} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#16a34a', borderRadius: 26, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, elevation: 8, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }}>
        <Phone size={16} color="#fff" />
        <View style={{ maxWidth: 200 }}>
          <Text numberOfLines={1} style={{ color: '#fff', fontWeight: '700' }}>{title}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 11 }}>{status} · tap to return</Text>
        </View>
        <Pressable onPress={onHangUp} hitSlop={6} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Hang up">
          <PhoneOff size={18} color="#fff" />
        </Pressable>
      </Pressable>
    </View>
  );
}

export function IncomingBanner({ name, subtitle, avatarUrl, kind, group, onAccept, onDecline }: {
  name: string; subtitle?: string; avatarUrl: string | null; kind: 'audio' | 'video'; group: boolean; onAccept: () => void; onDecline: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onDecline}>
      <LinearGradient colors={BG} style={{ flex: 1, paddingTop: insets.top + 60, paddingBottom: insets.bottom + 50, alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: 14 }}>
          <Pulse on>
            {group && !avatarUrl ? (
              <View style={{ width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}><Users size={48} color="#fff" /></View>
            ) : <Avatar uri={avatarUrl} name={name} size={110} />}
          </Pulse>
          <Text style={{ color: '#fff', fontSize: 26, fontWeight: '800', marginTop: 16, textAlign: 'center', paddingHorizontal: 24 }}>{name}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 15, textAlign: 'center', paddingHorizontal: 24 }}>
            {subtitle ?? `Incoming ${kind === 'video' ? 'video' : 'voice'} call…`}
          </Text>
          {!rtc.available && <Text style={{ color: '#fca5a5', fontSize: 12, textAlign: 'center', paddingHorizontal: 30 }}>{rtc.unavailableReason}</Text>}
        </View>
        <View style={{ flexDirection: 'row', gap: 80 }}>
          <CtrlBtn danger size={70} label="Decline" onPress={onDecline} icon={<PhoneOff size={30} color="#fff" />} />
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Pressable onPress={onAccept} accessibilityLabel={group ? 'Join' : 'Accept'} style={({ pressed }) => ({ width: 70, height: 70, borderRadius: 35, backgroundColor: '#22c55e', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}>
              {kind === 'video' ? <Video size={30} color="#fff" /> : <Phone size={30} color="#fff" />}
            </Pressable>
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 11 }}>{group ? 'Join' : 'Accept'}</Text>
          </View>
        </View>
      </LinearGradient>
    </Modal>
  );
}

type Controls = {
  cameraOn: boolean; muted: boolean; speaker: boolean;
  onMute: () => void; onCamera: () => void; onFlip: () => void; onSpeaker: () => void;
};
type ShareControls = { sharing?: boolean; onShare?: () => void };

const SHARE_ON = '#10b981';

/** In-call buttons: round buttons in one row inside a frosted panel that stands out over video or the gradient. */
function ControlBar({ cameraOn, muted, speaker, onMute, onCamera, onFlip, onSpeaker, onEnd, endLabel, sharing, onShare }: Controls & ShareControls & { onEnd: () => void; endLabel: string }) {
  const { width } = useWindowDimensions();
  const count = 3 + (rtc.speakerControl ? 1 : 0) + (rtc.canSwitchCamera && cameraOn && !sharing ? 1 : 0) + (onShare ? 1 : 0);
  // Up to six round buttons must fit a small phone: shrink them a little rather than wrap
  const size = Math.max(42, Math.min(56, Math.floor((Math.min(width, 520) - 28 - 32 - (count - 1) * 8) / count) - 4));
  const icon = Math.round(size * 0.42);
  return (
    <View style={{ marginHorizontal: 14, alignSelf: 'center', width: Math.min(width - 28, 520), borderRadius: 32, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(12,14,32,0.62)' }}>
      {/* Glassy light: brighter at the top edge, fading down — reads as a raised panel over any background */}
      <LinearGradient colors={['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0)']} locations={[0, 0.45, 1]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          {rtc.speakerControl && (
            <CtrlBtn size={size} label={speaker ? 'Speaker' : 'Phone'} active={speaker} onPress={onSpeaker} icon={speaker ? <SpeakerIcon waves={3} size={icon} color="#111" /> : <SpeakerIcon waves={2} size={icon} color="#fff" />} />
          )}
          <CtrlBtn size={size} label="Camera" active={cameraOn && !sharing} onPress={onCamera} icon={cameraOn && !sharing ? <Video size={icon} color="#111" /> : <VideoOff size={icon} color="#fff" />} />
          {rtc.canSwitchCamera && cameraOn && !sharing && <CtrlBtn size={size} label="Flip" onPress={onFlip} icon={<SwitchCamera size={icon} color="#fff" />} />}
          <CtrlBtn size={size} label={muted ? 'Unmute' : 'Mute'} active={muted} onPress={onMute} icon={muted ? <MicOff size={icon} color="#111" /> : <Mic size={icon} color="#fff" />} />
          {onShare && (
            <CtrlBtn size={size} label={sharing ? 'Stop' : 'Share'} accent={sharing ? SHARE_ON : undefined} onPress={onShare}
              icon={sharing ? <ScreenShareOff size={icon} color="#fff" /> : <ScreenShare size={icon} color="#fff" />} />
          )}
          <CtrlBtn size={size} label={endLabel} danger onPress={onEnd} icon={<PhoneOff size={icon} color="#fff" />} />
        </View>
      </View>
    </View>
  );
}

function ShareChip({ text, onStop }: { text: string; onStop?: () => void }) {
  return (
    <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, paddingLeft: 12, paddingRight: onStop ? 6 : 12, paddingVertical: 6, backgroundColor: 'rgba(16,185,129,0.92)' }}>
      <ScreenShare size={15} color="#fff" />
      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{text}</Text>
      {onStop && (
        <Pressable onPress={onStop} hitSlop={8} style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: 'rgba(0,0,0,0.25)' }}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Stop</Text>
        </Pressable>
      )}
    </View>
  );
}

export function CallScreen({ call, phase, status, localStream, remoteStream, remoteVideo, remoteScreen, minimized, onMinimize, onHangUp, sharing, onShare, ...controls }: Controls & ShareControls & {
  call: DirectCall; phase: Phase; status: string; localStream: MediaStream | null; remoteStream: MediaStream | null; remoteVideo: boolean; remoteScreen?: boolean;
  minimized: boolean; onMinimize: (v: boolean) => void; onHangUp: () => void;
}) {
  const insets = useSafeAreaInsets();
  // While sharing, the camera isn't being sent — no self-view bubble (it would cover what's being shown)
  const showLocal = controls.cameraOn && !!localStream && !sharing;
  const ended = phase === 'ended';
  const [fill, setFill] = useState(false);
  const lastTap = useRef(0);
  const onVideoTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) setFill((f) => !f);
    lastTap.current = now;
  };

  return (
    <>
      {/* Remote audio must keep playing while minimized (web preview needs an <audio> element) */}
      <rtc.RemoteAudio stream={remoteStream} volume={controls.speaker ? 1 : 0.35} />
      {minimized && !ended && <MiniPill title={call.peer.displayName} status={status} onExpand={() => onMinimize(false)} onHangUp={onHangUp} />}
      <Modal visible={!minimized || ended} animationType="slide" statusBarTranslucent onRequestClose={() => onMinimize(true)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          {remoteVideo && remoteStream ? (
            // Their video, centred on screen (whole picture); double-tap to fill the screen
            <Pressable onPress={onVideoTap} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <rtc.Video stream={remoteStream} fit={fill && !remoteScreen ? 'cover' : 'contain'} style={{ width: '100%', height: '100%' }} />
            </Pressable>
          ) : (
            <LinearGradient colors={BG} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
          )}
          <View style={{ flex: 1, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 28 }}>
            <View style={{ flexDirection: 'row', paddingHorizontal: 16 }}>
              {!ended && (
                <Pressable onPress={() => onMinimize(true)} hitSlop={10} style={{ padding: 8, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.25)' }} accessibilityLabel="Minimize">
                  <Minimize2 size={20} color="#fff" />
                </Pressable>
              )}
            </View>
            {remoteVideo ? (
              <View style={{ alignItems: 'center', marginTop: 4 }}>
                <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 6 }}>{call.peer.displayName}</Text>
                <Text style={{ color: '#fff', fontSize: 13, textShadowColor: '#000', textShadowRadius: 6 }}>{status}</Text>
                {remoteScreen && <ShareChip text={`${call.peer.displayName.split(' ')[0]} is sharing their screen`} />}
              </View>
            ) : (
              <View style={{ alignItems: 'center', marginTop: 50, gap: 12 }}>
                <Pulse on={phase === 'outgoing' || phase === 'connecting'}>
                  <Avatar uri={call.peer.avatarUrl} name={call.peer.displayName} size={120} />
                </Pulse>
                <Text style={{ color: '#fff', fontSize: 26, fontWeight: '800', marginTop: 16 }}>{call.peer.displayName}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15 }}>{status}</Text>
              </View>
            )}
            <View style={{ flex: 1 }} />
            {sharing && !ended && (
              <View style={{ alignItems: 'center', marginBottom: 12 }}>
                <ShareChip text="You're sharing your screen" onStop={onShare} />
              </View>
            )}
            {!ended && <ControlBar {...controls} sharing={sharing} onShare={onShare} onEnd={onHangUp} endLabel="End" />}
          </View>
          {showLocal && (
            <DraggablePip top={insets.top + 64} bottom={insets.bottom + 230}>
              <rtc.Video stream={localStream} mirror fit="cover" style={{ width: '100%', height: '100%' }} />
            </DraggablePip>
          )}
        </View>
      </Modal>
    </>
  );
}

function GroupTile({ user, stream, video, muted, connected, local, w, h }: { user: CallUser; stream: MediaStream | null; video: boolean; muted: boolean; connected: boolean; local?: boolean; w: number; h: number }) {
  return (
    <View style={{ width: w, height: h, borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
      {video && stream ? (
        <rtc.Video stream={stream} mirror={local} fit="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      ) : (
        <Avatar uri={user.avatarUrl} name={user.displayName} size={Math.min(w, h) * 0.4} />
      )}
      {!local && <rtc.RemoteAudio stream={stream} />}
      <View style={{ position: 'absolute', left: 6, bottom: 6, right: 6, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, maxWidth: '100%' }}>
          {muted && <MicOff size={12} color="#f87171" />}
          <Text numberOfLines={1} style={{ color: '#fff', fontSize: 12, fontWeight: '600', flexShrink: 1 }}>{local ? 'You' : user.displayName}{!local && !connected ? ' · connecting' : ''}</Text>
        </View>
      </View>
    </View>
  );
}

export function GroupCallScreen({ title, connecting, elapsed, tiles, localStream, me, minimized, onMinimize, onLeave, ...controls }: Controls & {
  title: string; connecting: boolean; elapsed: string; tiles: Tile[]; localStream: MediaStream | null; me: CallUser | null;
  minimized: boolean; onMinimize: (v: boolean) => void; onLeave: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const count = tiles.length + 1;
  const cols = count <= 2 ? 1 : 2;
  const rows = Math.ceil(count / cols);
  const gap = 8;
  const areaH = height - insets.top - insets.bottom - 220;
  const w = (width - 24 - gap * (cols - 1)) / cols;
  const h = Math.max(140, Math.min((areaH - gap * (rows - 1)) / rows, w * 1.5));

  return (
    <>
      {minimized && (
        <>
          {tiles.map((t) => <rtc.RemoteAudio key={t.user.id} stream={t.stream} />)}
          <MiniPill title={title} status={elapsed} onExpand={() => onMinimize(false)} onHangUp={onLeave} />
        </>
      )}
      <Modal visible={!minimized} animationType="slide" statusBarTranslucent onRequestClose={() => onMinimize(true)}>
        <LinearGradient colors={BG} style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, marginBottom: 10 }}>
            <Pressable onPress={() => onMinimize(true)} hitSlop={10} style={{ padding: 8, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.25)' }} accessibilityLabel="Minimize">
              <Minimize2 size={20} color="#fff" />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>{title}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>{connecting ? 'Starting…' : `${count} in call · ${elapsed}`}</Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap, paddingHorizontal: 12 }}>
            {me && <GroupTile user={me} stream={localStream} video={controls.cameraOn} muted={controls.muted} connected local w={w} h={h} />}
            {tiles.map((t) => <GroupTile key={t.user.id} {...t} w={w} h={h} />)}
          </ScrollView>
          <View style={{ paddingTop: 12 }}>
            <ControlBar {...controls} onEnd={onLeave} endLabel="Leave" />
          </View>
        </LinearGradient>
      </Modal>
    </>
  );
}

const PIP_W = 110;
const PIP_H = 160;
const PIP_MARGIN = 12;
/** My camera preview: drag it anywhere on the screen (kept inside the edges, clear of the top bar and controls). */
function DraggablePip({ top, bottom, children }: { top: number; bottom: number; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const [pos] = useState(() => new Animated.ValueXY({ x: width - PIP_W - 16, y: top }));
  // Plain mutable drag state, read only inside the gesture handlers
  const [drag] = useState(() => ({ start: { x: 0, y: 0 }, bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 } }));
  const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 2,
      onPanResponderGrant: () => {
        pos.stopAnimation((v) => { drag.start = v; });
      },
      onPanResponderMove: (_e, g) => {
        const b = drag.bounds;
        pos.setValue({ x: clamp(drag.start.x + g.dx, b.minX, b.maxX), y: clamp(drag.start.y + g.dy, b.minY, b.maxY) });
      },
      onPanResponderRelease: () => {},
      onPanResponderTerminationRequest: () => false,
    }),
  );
  // New edges (first render, rotation, window resize): remember them and pull it back inside
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- plain drag state, only read by the gesture handlers
    drag.bounds = { minX: PIP_MARGIN, maxX: width - PIP_W - PIP_MARGIN, minY: top, maxY: Math.max(top, height - bottom - PIP_H) };
    pos.stopAnimation((v) => {
      const b = drag.bounds;
      Animated.spring(pos, { toValue: { x: clamp(v.x, b.minX, b.maxX), y: clamp(v.y, b.minY, b.maxY) }, useNativeDriver: false }).start();
    });
  }, [width, height, top, bottom]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View
      {...pan.panHandlers}
      style={{
        position: 'absolute', left: 0, top: 0, width: PIP_W, height: PIP_H, transform: pos.getTranslateTransform(),
        borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)', backgroundColor: '#111',
        elevation: 8, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
        ...(Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object) : null),
      }}
    >
      <View pointerEvents="none" style={{ flex: 1 }}>{children}</View>
    </Animated.View>
  );
}
