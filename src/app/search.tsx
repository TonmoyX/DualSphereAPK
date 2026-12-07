import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ArrowLeft, Search as SearchIcon, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, Spinner } from '@/components/ui';
import { UserRow } from '@/components/user-row';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { PublicUser } from '@/lib/types';

/** People search (name in any word order, or @username) — like the web's /search. */
export default function Search() {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const r = useQuery({
    queryKey: ['search', term],
    queryFn: async () => (await get<{ users: PublicUser[] }>(`/users?q=${encodeURIComponent(term)}`)).users,
    enabled: term.length >= 1,
  });
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ paddingTop: insets.top, backgroundColor: c.card, borderBottomWidth: 1, borderColor: c.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 }}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={{ padding: 6 }} accessibilityLabel="Back"><ArrowLeft size={24} color={c.foreground} /></Pressable>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: c.muted, borderRadius: 999, paddingHorizontal: 14 }}>
            <SearchIcon size={18} color={c.mutedFg} />
            <TextInput autoFocus value={q} onChangeText={setQ} placeholder="Search DualSphere" placeholderTextColor={c.mutedFg} returnKeyType="search" autoCapitalize="none" style={{ flex: 1, height: 42, marginLeft: 8, color: c.foreground, fontSize: 16 }} />
            {!!q && <Pressable onPress={() => setQ('')} hitSlop={8}><X size={18} color={c.mutedFg} /></Pressable>}
          </View>
        </View>
      </View>
      <FlatList
        data={term ? r.data ?? [] : []}
        keyExtractor={(u) => u.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <UserRow u={item} />}
        ListEmptyComponent={
          !term ? <Text style={{ color: c.mutedFg, textAlign: 'center', marginTop: 40 }}>Search for people by name or @username</Text>
          : r.isLoading ? <Spinner style={{ marginTop: 30 }} />
          : <Empty icon={<SearchIcon size={30} color={c.mutedFg} />} title={`No results for "${term}"`} />
        }
      />
    </View>
  );
}
