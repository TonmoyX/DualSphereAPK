import { CalendarDays, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Sheet } from '@/components/ui';
import { useTheme } from '@/lib/theme';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MINUTES = [0, 15, 30, 45];
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const fmtDateTime = (d: Date) => d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * Date + time picker written in plain React Native (no native module, so it ships by OTA): a field that opens a
 * month calendar with hour and minute controls. Past days can't be picked.
 */
export function DateField({ value, onChange, placeholder, min }: { value: Date | null; onChange: (d: Date | null) => void; placeholder: string; min?: Date | null }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(new Date());
  const [month, setMonth] = useState(() => new Date());
  const [openedAt, setOpenedAt] = useState(() => new Date());

  const show = () => {
    const base = value ?? (() => { const d = new Date(Math.max(Date.now(), min?.getTime() ?? 0) + 86_400_000); d.setHours(9, 0, 0, 0); return d; })();
    setOpenedAt(new Date());
    setDraft(base);
    setMonth(new Date(base.getFullYear(), base.getMonth(), 1));
    setOpen(true);
  };
  const floor = startOfDay(min && min > openedAt ? min : openedAt);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const canPrev = new Date(month.getFullYear(), month.getMonth(), 0) >= floor;
  const set = (patch: { day?: number; hour?: number; minute?: number }) => setDraft((d) => {
    const n = new Date(d);
    if (patch.day != null) n.setFullYear(month.getFullYear(), month.getMonth(), patch.day);
    if (patch.hour != null) n.setHours((patch.hour + 24) % 24);
    if (patch.minute != null) n.setMinutes(patch.minute);
    return n;
  });

  return (
    <>
      <Pressable onPress={show} accessibilityRole="button" accessibilityLabel={value ? fmtDateTime(value) : placeholder}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.background, paddingHorizontal: 12, height: 44 }}>
        <CalendarDays size={18} color={c.mutedFg} />
        <Text style={{ flex: 1, color: value ? c.foreground : c.mutedFg }}>{value ? fmtDateTime(value) : placeholder}</Text>
        {value && <Pressable onPress={() => onChange(null)} hitSlop={8}><Text style={{ color: c.primary, fontWeight: '600' }}>Clear</Text></Pressable>}
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={placeholder}>
        <View style={{ padding: 16, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable disabled={!canPrev} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} hitSlop={10} accessibilityLabel="Previous month" style={{ opacity: canPrev ? 1 : 0.3 }}><ChevronLeft size={22} color={c.foreground} /></Pressable>
            <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 16 }}>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
            <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} hitSlop={10} accessibilityLabel="Next month"><ChevronRight size={22} color={c.foreground} /></Pressable>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {WEEK.map((w, i) => <Text key={i} style={{ width: `${100 / 7}%`, textAlign: 'center', color: c.mutedFg, fontSize: 12, paddingBottom: 6 }}>{w}</Text>)}
            {cells.map((d, i) => {
              if (d == null) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, height: 40 }} />;
              const date = new Date(month.getFullYear(), month.getMonth(), d);
              const past = date < floor;
              const on = draft.getFullYear() === month.getFullYear() && draft.getMonth() === month.getMonth() && draft.getDate() === d;
              return (
                <Pressable key={d} disabled={past} onPress={() => set({ day: d })} style={{ width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primary : 'transparent' }}>
                    <Text style={{ color: on ? c.primaryFg : past ? c.mutedFg + '66' : c.foreground, fontWeight: on ? '700' : '400' }}>{d}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ color: c.mutedFg, width: 44 }}>Time</Text>
            <Pressable onPress={() => set({ hour: draft.getHours() - 1 })} hitSlop={6} accessibilityLabel="Earlier hour" style={{ padding: 6, borderRadius: 8, backgroundColor: c.muted }}><Minus size={16} color={c.foreground} /></Pressable>
            <Text style={{ color: c.foreground, fontWeight: '700', minWidth: 54, textAlign: 'center' }}>{draft.toLocaleTimeString('en-US', { hour: 'numeric' })}</Text>
            <Pressable onPress={() => set({ hour: draft.getHours() + 1 })} hitSlop={6} accessibilityLabel="Later hour" style={{ padding: 6, borderRadius: 8, backgroundColor: c.muted }}><Plus size={16} color={c.foreground} /></Pressable>
            <View style={{ flexDirection: 'row', gap: 4, marginLeft: 'auto' }}>
              {MINUTES.map((m) => {
                const on = draft.getMinutes() === m;
                return <Pressable key={m} onPress={() => set({ minute: m })} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: on ? c.primary + '22' : c.muted }}><Text style={{ color: on ? c.primary : c.foreground, fontSize: 12, fontWeight: '600' }}>:{String(m).padStart(2, '0')}</Text></Pressable>;
              })}
            </View>
          </View>
          <Button title={`Set · ${fmtDateTime(draft)}`} disabled={draft.getTime() < openedAt.getTime() - 60_000} onPress={() => { onChange(draft); setOpen(false); }} />
        </View>
      </Sheet>
    </>
  );
}
