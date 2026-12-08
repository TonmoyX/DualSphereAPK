import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, ChevronRight, Clock } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorMessage, get, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { VerificationCategory, VerificationStatus } from '@/lib/types';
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

  const apply = useMutation({
    mutationFn: () => post('/account/verification', { fullName, category, reason, links: link.trim() ? [link.trim()] : [] }),
    onSuccess: () => { toast("Request sent — we'll let you know", 'success'); setOpen(false); void qc.invalidateQueries({ queryKey: ['verification'] }); },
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
        {!s.emailVerified && <Text style={{ color: c.warning, fontSize: 13 }}>Verify your email address first to apply.</Text>}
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
          <Button title="Send request" onPress={() => apply.mutate()} loading={apply.isPending} disabled={reason.trim().length < 20 || fullName.trim().length < 2} />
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
