import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import { useRef, useState, type ComponentRef, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Page } from '@/api/types';
import { Notice, Txt } from './base';
import { useSidePadding } from './sides';
import { ErrorState, Skeleton } from './states';
import { color, space } from './theme';

/** Shows a pull-to-refresh spinner only for a pull, not for background refreshes. */
function usePull(refetch: () => Promise<unknown>) {
  const [on, setOn] = useState(false);
  return <RefreshControl refreshing={on} tintColor={color.brand} colors={[color.brand]} onRefresh={() => { setOn(true); void refetch().finally(() => setOn(false)); }} />;
}

/** `end` is for conversations: when it changes, or the keyboard takes room, the screen moves to its last line. */
export function Screen({ children, footer, refetch, end }: { children: ReactNode; footer?: ReactNode; refetch?: () => Promise<unknown>; end?: string }) {
  const { bottom } = useSafeAreaInsets();
  const sides = useSidePadding(space.lg);
  const pull = usePull(refetch ?? (() => Promise.resolve()));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const reached = useRef<string>(undefined);
  const toEnd = () => scroll.current?.scrollToEnd({ animated: false });
  return (
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 96 : 0}>
      <ScrollView ref={scroll} onContentSizeChange={() => { if (end && reached.current !== end) { reached.current = end; toEnd(); } }} onLayout={end ? toEnd : undefined} refreshControl={refetch ? pull : undefined} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={[s.content, sides, { paddingBottom: footer ? space.xl : bottom + space.xl }]}>
        <View style={s.column}>{children}</View>
      </ScrollView>
      {footer ? <View style={[s.footer, sides, { paddingBottom: bottom + space.md }]}><View style={s.column}>{footer}</View></View> : null}
    </KeyboardAvoidingView>
  );
}

const Stale = () => <Notice tone="warning">Could not refresh. These figures may be out of date.</Notice>;

/** Loading, failure and stale handling for a page built from one query. */
export function QueryScreen<T>({ query, children, footer }: { query: UseQueryResult<T, Error>; children: (data: T) => ReactNode; footer?: (data: T) => ReactNode }) {
  const { data } = query;
  return (
    <Screen refetch={query.refetch} footer={data !== undefined ? footer?.(data) : undefined}>
      {data !== undefined ? <>{query.isError ? <Stale /> : null}{children(data)}</> : query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <Skeleton />}
    </Screen>
  );
}

type ListProps<T> = {
  query: UseInfiniteQueryResult<{ pages: Page<T>[] }, Error>;
  render: (item: T) => ReactElement;
  id?: (item: T) => string;
  header?: ReactElement;
  empty: ReactElement;
  noun: string;
};
/** Server-paged list: loads the next page on scroll and only keeps nearby rows mounted. */
export function PagedList<T>({ query, render, id = (x) => (x as { id: string }).id, header, empty, noun }: ListProps<T>) {
  const { bottom } = useSafeAreaInsets();
  const sides = useSidePadding();
  const pull = usePull(query.refetch);
  const pages = query.data?.pages ?? [];
  // A row can repeat when new records push it onto the next page; keep the first copy.
  const items = [...new Map(pages.flatMap((p) => p.items).map((x) => [id(x), x])).values()];
  const total = pages[0]?.total ?? 0;
  const more = () => { if (query.hasNextPage && !query.isFetchingNextPage && !query.isError) void query.fetchNextPage(); };
  return (
    <FlatList
      style={s.fill} data={items} keyExtractor={id} refreshControl={pull} renderItem={({ item }) => <View style={s.item}>{render(item)}</View>}
      contentContainerStyle={[sides, { paddingBottom: bottom + space.xl }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      windowSize={7} initialNumToRender={12} onEndReached={more} onEndReachedThreshold={0.6}
      ListHeaderComponent={<View style={s.listHead}>{header}{query.isError && items.length ? <Stale /> : null}{total > 0 ? <Txt v="small" c={color.ink3}>{total.toLocaleString('en-IN')} {total === 1 ? noun.replace(' and ', ' or ').replace(/ies\b/g, 'y').replace(/s\b/g, '') : noun}</Txt> : null}</View>}
      ListEmptyComponent={<View style={s.listEmpty}>{query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : query.isPending ? <Skeleton rows={8} /> : empty}</View>}
      ListFooterComponent={query.isFetchingNextPage ? <ActivityIndicator color={color.brand} style={s.more} /> : undefined}
    />
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.canvas },
  content: { paddingTop: space.lg },
  column: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: space.lg },
  footer: { backgroundColor: color.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.lineStrong, paddingTop: space.md },
  listHead: { padding: space.lg, paddingBottom: space.sm, gap: space.md, width: '100%', maxWidth: 752, alignSelf: 'center' },
  listEmpty: { paddingHorizontal: space.lg, width: '100%', maxWidth: 752, alignSelf: 'center' },
  item: { width: '100%', maxWidth: 752, alignSelf: 'center' },
  more: { padding: space.lg },
});
