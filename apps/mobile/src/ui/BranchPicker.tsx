import { ChevronDown, Store } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { chooseBranch, useSession } from '@/session/store';
import { Button, ListItem, Panel, Txt } from './base';
import { BottomSheet } from './sheet';
import { color, radius, space } from './theme';

export function useBranch() {
  const session = useSession((s) => s.session);
  const id = useSession((s) => s.branchId);
  const branches = session?.branches ?? [];
  return { branches, id, name: branches.find((b) => b.id === id)?.name ?? (session?.branchAccess.all ? 'All branches' : 'All your branches') };
}

/** The main branch is where most of the stock and the bills are, so a list says which one it is. */
const about = (b: { code: string; isDefault: boolean }) => (b.isDefault ? `${b.code} · Main branch` : b.code);

/** Shows which branch the figures belong to, and changes it. */
export function BranchPicker() {
  const { branches, id, name } = useBranch();
  const [open, setOpen] = useState(false);
  const pick = (b: string | null) => { void chooseBranch(b); setOpen(false); };
  if (branches.length < 2) return branches[0] ? <Txt v="small" c={color.ink3}>{branches[0].name}</Txt> : null;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Branch: ${name}. Change`} onPress={() => setOpen(true)} hitSlop={6} style={({ pressed }) => [s.pill, pressed && s.pressed]}>
        <Store size={16} color={color.brand} /><Txt v="label" numberOfLines={1} style={s.name}>{name}</Txt><ChevronDown size={16} color={color.ink3} />
      </Pressable>
      <BottomSheet open={open} title="Branch" onClose={() => setOpen(false)}>
        <Panel>
          <ListItem first title="All branches you can see" onPress={() => pick(null)} badge={id === null ? <Txt v="caption" c={color.brand}>Selected</Txt> : undefined} />
          {branches.map((b) => <ListItem key={b.id} title={b.name} sub={about(b)} onPress={() => pick(b.id)} badge={id === b.id ? <Txt v="caption" c={color.brand}>Selected</Txt> : undefined} />)}
        </Panel>
      </BottomSheet>
    </>
  );
}

/** For actions that must belong to one branch. */
export function NeedBranch({ what }: { what: string }) {
  const { branches } = useBranch();
  return (
    <Panel title="Choose a branch">
      <Txt v="small" c={color.ink3} style={s.pad}>{what}</Txt>
      {branches.length ? branches.map((b) => <ListItem key={b.id} title={b.name} sub={about(b)} chevron onPress={() => void chooseBranch(b.id)} />) : <Button kind="quiet" label="No branch is assigned to you" disabled onPress={() => undefined} />}
    </Panel>
  );
}
const s = StyleSheet.create({
  pill: { alignSelf: 'flex-start', minHeight: 38, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.surface, borderRadius: radius.pill, paddingHorizontal: space.md },
  pressed: { backgroundColor: color.sunken }, name: { flexShrink: 1 }, pad: { padding: space.lg },
});
