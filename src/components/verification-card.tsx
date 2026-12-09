import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { BadgeCheck, Camera, ChevronRight, Clock, IdCard, Lock, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorMessage, get, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { VerificationCategory, VerificationDocumentType, VerificationStatus } from '@/lib/types';
import { uploadVerificationDoc } from '@/lib/upload';
import { useToast } from '@/providers/toast';
import { Button, Card, Input, Sheet, Spinner } from './ui';

const CATEGORIES: { v: VerificationCategory; label: string }[] = [
  { v: 'creator', label: 'Creator' },
  { v: 'public_figure', label: 'Public figure' },
  { v: 'business', label: 'Business / brand' },
  { v: 'organization', label: 'Organization' },
  { v: 'journalist', label: 'Journalist / media' },
  { v: 'other', label: 'Other' },
];

const DOC_TYPES: { v: VerificationDocumentType; label: string }[] = [
  { v: 'national_id', label: 'National ID card (NID)' },
  { v: 'passport', label: 'Passport' },
];
const DOC_SLOTS: Record<VerificationDocumentType, { key: string; label: string }[]> = {
  passport: [{ key: 'passport', label: 'Passport photo page' }],
  national_id: [{ key: 'front', label: 'Front side' }, { key: 'back', label: 'Back side' }],
};
const DOC_MAX_BYTES = 8 * 1024 * 1024;

/** Settings: apply for the verification badge, or see where your request stands (staff review it). */
export function VerificationCard({ displayName }: { displayName: string }) {
  const { c } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: s, isError } = useQuery({ queryKey: ['verification'], queryFn: () => get<VerificationStatus>('/account/verification'), retry: false });
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState(displayName);
  const [category, setCategory] = useState<VerificationCategory>('creator');
  const [reason, setReason] = useState('');
  const [link, setLink] = useState('');
  const [docType, setDocType] = useState<VerificationDocumentType>('national_id');
  const [docs, setDocs] = useState<Record<string, ImagePicker.ImagePickerAsset | undefined>>({});
  const slots = DOC_SLOTS[docType];
  const docsReady = slots.every((sl) => docs[sl.key]);

  const pick = async (key: string, camera: boolean) => {
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return toast('Allow camera access to take a photo', 'error');
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, exif: false };
      const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const a = r.canceled ? undefined : r.assets[0];
      if (!a) return;
      if (a.fileSize && a.fileSize > DOC_MAX_BYTES) return toast('The photo must be under 8 MB', 'error');
      setDocs((d) => ({ ...d, [key]: a }));
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const apply = useMutation({
    mutationFn: async () => {
      // Each ID photo goes to our API on its own (stored encrypted, only staff can open it), then the request references them.
      const documentIds: string[] = [];
      for (const sl of slots) documentIds.push(await uploadVerificationDoc(docs[sl.key]!));
      return post('/account/verification', { fullName, category, reason, links: link.trim() ? [link.trim()] : [], documentType: docType, documentIds });
    },
    onSuccess: () => { toast("Request sent — we'll let you know", 'success'); setOpen(false); setDocs({}); void qc.invalidateQueries({ queryKey: ['verification'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const req = s?.request;
  if (isError) return null; // API without verification requests yet
  let body;
  if (!s) body = <Spinner />;
  else if (s.isVerified) body = <Row icon={<BadgeCheck size={20} color={c.identity} />} text="Your account is verified." color={c.identity} />;
  else if (req?.status === 'pending') body = <Row icon={<Clock size={18} color={c.warning} />} text="Your request is being reviewed. We'll notify you." color={c.foreground} />;
  else {
    body = (
      <View style={{ gap: 8 }}>
        {req?.status === 'rejected' && (
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>
            Your last request wasn&apos;t approved{req.adminNote ? `: ${req.adminNote}` : '.'}
            {s.nextApplyAt ? ` You can apply again after ${new Date(s.nextApplyAt).toLocaleDateString()}.` : ''}
          </Text>
        )}
        {!s.emailVerified && s.emailRequired !== false && <Text style={{ color: c.warning, fontSize: 13 }}>Verify your email address first to apply.</Text>}
        <Pressable disabled={!s.canApply} onPress={() => setOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', opacity: s.canApply ? 1 : 0.5 }}>
          <BadgeCheck size={18} color={c.primary} />
          <Text style={{ flex: 1, marginLeft: 8, color: c.primary, fontWeight: '600', fontSize: 15 }}>Apply for verification</Text>
          <ChevronRight size={16} color={c.mutedFg} />
        </Pressable>
      </View>
    );
  }

  return (
    <>
      <Card style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 15 }}>Verification badge</Text>
        <Text style={{ color: c.mutedFg, fontSize: 13 }}>The badge shows people that a notable account is authentic. Apply and our team will review it.</Text>
        {body}
      </Card>
      <Sheet open={open} onClose={() => setOpen(false)} title="Apply for verification" scroll>
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>Full name or official name</Text>
          <Input value={fullName} onChangeText={setFullName} maxLength={100} />
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>Category</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {CATEGORIES.map((x) => (
              <Pressable key={x.v} onPress={() => setCategory(x.v)} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: category === x.v ? c.primary : c.border, backgroundColor: category === x.v ? c.primary + '1a' : 'transparent' }}>
                <Text style={{ color: category === x.v ? c.primary : c.foreground, fontWeight: '600', fontSize: 13 }}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>Why should this account be verified?</Text>
          <Input value={reason} onChangeText={setReason} multiline maxLength={1500} placeholder="Who you are, what you do, why people look for you (at least 20 characters)" style={{ minHeight: 100, textAlignVertical: 'top' }} />
          <Text style={{ color: reason.trim().length >= 20 ? c.mutedFg : c.destructive, fontSize: 12, marginTop: -6, textAlign: 'right' }}>
            {reason.trim().length >= 20 ? `${reason.trim().length}/1500` : `At least 20 characters (${20 - reason.trim().length} more)`}
          </Text>
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>A link that shows who you are (optional)</Text>
          <Input value={link} onChangeText={setLink} placeholder="https://" autoCapitalize="none" keyboardType="url" />
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>ID document (required)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {DOC_TYPES.map((x) => (
              <Pressable key={x.v} onPress={() => { setDocType(x.v); setDocs({}); }} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: docType === x.v ? c.primary : c.border, backgroundColor: docType === x.v ? c.primary + '1a' : 'transparent' }}>
                <Text style={{ color: docType === x.v ? c.primary : c.foreground, fontWeight: '600', fontSize: 13 }}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {slots.map((sl) => {
              const a = docs[sl.key];
              return (
                <View key={sl.key} style={{ flex: 1, gap: 6 }}>
                  <Pressable
                    onPress={() => pick(sl.key, false)}
                    accessibilityLabel={`${sl.label}: choose photo`}
                    style={{ aspectRatio: 1.58, borderRadius: 10, borderWidth: 1, borderStyle: a ? 'solid' : 'dashed', borderColor: c.border, backgroundColor: c.muted, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
                  >
                    {a ? (
                      <Image source={{ uri: a.uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" />
                    ) : (
                      <View style={{ alignItems: 'center', gap: 4 }}>
                        <IdCard size={22} color={c.mutedFg} />
                        <Text style={{ color: c.mutedFg, fontSize: 12 }}>Choose photo</Text>
                      </View>
                    )}
                  </Pressable>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: c.mutedFg, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>{sl.label}</Text>
                    {a ? (
                      <Pressable hitSlop={8} onPress={() => setDocs((d) => ({ ...d, [sl.key]: undefined }))} accessibilityLabel={`Remove ${sl.label}`}>
                        <X size={16} color={c.destructive} />
                      </Pressable>
                    ) : (
                      <Pressable hitSlop={8} onPress={() => pick(sl.key, true)} accessibilityLabel={`${sl.label}: take photo`}>
                        <Camera size={16} color={c.primary} />
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Lock size={13} color={c.mutedFg} style={{ marginTop: 2 }} />
            <Text style={{ color: c.mutedFg, fontSize: 12, flex: 1 }}>
              The name must match the one above. Photos are stored encrypted, seen only by our review team, and deleted once your request is reviewed.
            </Text>
          </View>
          <Button title="Send request" onPress={() => apply.mutate()} loading={apply.isPending} disabled={reason.trim().length < 20 || fullName.trim().length < 2 || !docsReady} />
        </View>
      </Sheet>
    </>
  );
}

function Row({ icon, text, color }: { icon: React.ReactNode; text: string; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {icon}
      <Text style={{ color, fontWeight: '600', fontSize: 14, flex: 1 }}>{text}</Text>
    </View>
  );
}
