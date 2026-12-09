import { useMutation, useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, Circle, ImagePlus, Play, Sparkles, X, XCircle } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useMyBusinesses } from '@/components/ads/ads-bits';
import { pickAdMedia } from '@/components/ads/pick-media';
import { Chips, Field, Label } from '@/components/money/pay';
import { Section } from '@/components/money/section';
import { BackBar } from '@/components/top-bar';
import { Button, Spinner, Toggle } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { toMinor } from '@/lib/money';
import { getSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import { uploadAsset } from '@/lib/upload';
import { useToast } from '@/providers/toast';

interface Job { id: string; status: 'queued' | 'processing' | 'ready' | 'failed'; step: string; progress: number; campaignId: string | null; engine: string; error: string | null; steps: string[] }

/** AI Ad Studio (FrontDS /ads/studio): product media + description → analysed, written, safety-checked campaign. */
export default function Studio() {
  const { c } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ b?: string }>();
  const { data: biz } = useMyBusinesses();
  const businessId = params.b ?? biz?.businesses[0]?.id ?? '';
  const business = biz?.businesses.find((b) => b.id === businessId);
  const { data: status } = useQuery({ queryKey: ['studio-status'], queryFn: () => get<{ aiEnabled: boolean; ffmpeg: boolean; jobsPerDay: number; maxVideoSec: number }>('/ads/studio') });
  const [media, setMedia] = useState<{ id: string; preview: string; type: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [f, setF] = useState({ productName: '', concept: '', language: 'banglish', goal: 'sales', daily: '20', linkUrl: '', geo: '', autoPublish: false });
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);

  const upload = async () => {
    const assets = await pickAdMedia(6 - media.length, toast);
    if (!assets?.length) return;
    setUploading(true);
    try {
      const done = await Promise.all(assets.map(async (a) => { const m = await uploadAsset(a, 'ad'); return { id: m.id, preview: a.uri, type: a.type === 'video' ? 'video' : 'image' }; }));
      setMedia((cur) => [...cur, ...done]);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setUploading(false);
    }
  };

  const start = useMutation({
    mutationFn: () => post<{ job: Job }>('/ads/studio/jobs', {
      businessId, mediaIds: media.map((m) => m.id), productName: f.productName.trim(), concept: f.concept, language: f.language, goal: f.goal,
      dailyBudgetMinor: toMinor(f.daily), autoPublish: f.autoPublish, ...(f.linkUrl ? { linkUrl: f.linkUrl } : {}),
      geo: f.geo.split(',').map((g) => g.trim()).filter(Boolean),
    }),
    onSuccess: ({ job: j }) => { setJobId(j.id); setJob(j); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  // Live progress over the socket, plus polling (the worker may run in a separate process)
  const done = job?.status === 'ready' || job?.status === 'failed';
  useEffect(() => {
    if (!jobId || done) return;
    const s = getSocket();
    const load = () => { void get<{ job: Job }>(`/ads/studio/jobs/${jobId}`).then((r) => setJob(r.job)).catch(() => {}); };
    const onProgress = (p: { jobId: string }) => { if (p.jobId === jobId) load(); };
    s.on('adjob:progress', onProgress);
    s.on('adjob:ready', onProgress);
    const t = setInterval(load, 2000);
    return () => { s.off('adjob:progress', onProgress); s.off('adjob:ready', onProgress); clearInterval(t); };
  }, [jobId, done]);

  const stepIndex = job ? Math.max(0, job.steps.indexOf(job.step)) : -1;
  const muted = { color: c.mutedFg, fontSize: 12 } as const;
  const canStart = !!businessId && !!f.productName.trim() && (media.length > 0 || f.concept.trim().length >= 15) && !uploading && !start.isPending && (!jobId || done)
    && Number.isFinite(toMinor(f.daily)) && (!f.linkUrl || f.linkUrl.startsWith('https://'));

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title={`AI Ad Studio${business ? ` · ${business.name}` : ''}`} />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {status && !status.aiEnabled && (
          <Text style={{ borderRadius: 10, padding: 10, fontSize: 13, overflow: 'hidden', color: c.warning, backgroundColor: c.warning + '1a' }}>
            AI isn&apos;t connected yet, so the studio writes ads from templates using your description.
          </Text>
        )}
        {!businessId && biz && <Text style={{ color: c.mutedFg }}>Create a business page in Ads Manager first.</Text>}

        {job && (
          <Section title="Progress">
            {job.steps.map((s, i) => {
              const state = job.status === 'ready' || i < stepIndex ? 'done' : job.status === 'failed' && i === stepIndex ? 'failed' : i === stepIndex && job.status === 'processing' ? 'running' : 'todo';
              return (
                <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {state === 'done' ? <Check size={16} color="#10b981" /> : state === 'running' ? <Spinner /> : state === 'failed' ? <XCircle size={16} color={c.destructive} /> : <Circle size={16} color={c.border} />}
                  <Text style={{ color: state === 'todo' ? c.mutedFg : c.foreground }}>{s}</Text>
                </View>
              );
            })}
            {job.status === 'failed' && <Text style={{ color: c.destructive, fontSize: 13 }}>{job.error}</Text>}
            {job.status === 'ready' && !!job.campaignId && (
              <>
                <Text style={muted}>Done{job.engine === 'template' ? ' (template mode)' : ''}. Check the variants in your campaign.</Text>
                <Button title="Open campaign" onPress={() => router.replace(`/ads/${job.campaignId}`)} />
              </>
            )}
          </Section>
        )}

        <Section title="1 · Product photos or video" hint={`Up to 6 files${status ? ` · videos up to ${status.maxVideoSec}s` : ''}.`}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {media.map((m) => (
              <View key={m.id} style={{ width: 88, height: 88, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: c.border, backgroundColor: c.muted, alignItems: 'center', justifyContent: 'center' }}>
                {m.type === 'video' ? <Play size={24} color={c.mutedFg} /> : <Image source={{ uri: m.preview }} style={{ width: '100%', height: '100%' }} contentFit="cover" />}
                <Pressable onPress={() => setMedia((cur) => cur.filter((x) => x.id !== m.id))} accessibilityLabel="Remove" style={{ position: 'absolute', top: 3, right: 3, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', padding: 2 }}><X size={12} color="#fff" /></Pressable>
              </View>
            ))}
            {media.length < 6 && (
              <Pressable onPress={() => void upload()} disabled={uploading} accessibilityLabel="Add photo or video" style={{ width: 88, height: 88, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: c.mutedFg, alignItems: 'center', justifyContent: 'center' }}>
                {uploading ? <Spinner /> : <ImagePlus size={28} color={c.mutedFg} />}
              </Pressable>
            )}
          </View>
        </Section>

        <Section title="2 · About the product">
          <View><Label>Product name</Label><Field value={f.productName} maxLength={120} placeholder="Wireless earbuds X2" onChangeText={(v) => setF((x) => ({ ...x, productName: v }))} /></View>
          <View><Label>Describe it (features, who it&apos;s for, price)</Label><Field value={f.concept} maxLength={2000} multiline onChangeText={(v) => setF((x) => ({ ...x, concept: v }))} /></View>
          <View><Label>Language</Label><Chips value={f.language} onChange={(v) => setF((x) => ({ ...x, language: v }))} options={[{ v: 'banglish', label: 'Banglish' }, { v: 'en', label: 'English' }, { v: 'bn', label: 'বাংলা' }]} /></View>
          <View><Label>Goal</Label><Chips value={f.goal} onChange={(v) => setF((x) => ({ ...x, goal: v }))} options={[{ v: 'sales', label: 'Sales' }, { v: 'messages', label: 'Messages' }, { v: 'awareness', label: 'Awareness' }]} /></View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Label>Daily budget ($)</Label><Field keyboardType="decimal-pad" value={f.daily} onChangeText={(v) => setF((x) => ({ ...x, daily: v }))} /></View>
            <View style={{ flex: 1 }}><Label>Places (optional)</Label><Field value={f.geo} placeholder="Dhaka" onChangeText={(v) => setF((x) => ({ ...x, geo: v }))} /></View>
          </View>
          <View><Label>Link (https, optional)</Label><Field value={f.linkUrl} placeholder="https://your-shop.com/product" autoCapitalize="none" keyboardType="url" onChangeText={(v) => setF((x) => ({ ...x, linkUrl: v.trim() }))} /></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, padding: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.foreground }}>Publish right away</Text>
              <Text style={muted}>Runs as soon as your business page is approved and funded. Off = saved as a draft for you to check first.</Text>
            </View>
            <Toggle value={f.autoPublish} onValueChange={(v) => setF((x) => ({ ...x, autoPublish: v }))} />
          </View>
          {!job && <Text style={muted}>Your ad will be analysed, written in 3 variants, safety-checked and turned into a campaign.</Text>}
          <Button icon={<Sparkles size={18} color="#fff" />} title="Generate ad" loading={start.isPending} disabled={!canStart} onPress={() => start.mutate()} />
        </Section>
      </ScrollView>
    </View>
  );
}
