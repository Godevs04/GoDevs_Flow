import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { AttendanceMark, Employee, Leave } from '@/api/types';
import { date, humanize, qty } from '@/lib/format';
import { Avatar, Field, ListItem, Panel, StatusBadge, Txt } from '@/ui/base';
import { ContactActions } from '@/ui/contact';
import { QueryScreen } from '@/ui/screen';
import { statusBadge } from '@/ui/status';
import { color, space } from '@/ui/theme';

/** Salary, bank and identity details exist in the reply but are left out here on purpose. */
export default function EmployeeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApi<{ employee: Employee; attendance: (AttendanceMark & { id: string; date: string })[]; leaves: Leave[] }>(`/employees/${id}`);
  return (
    <QueryScreen query={q}>
      {({ employee: e, attendance, leaves }) => {
        const count = (st: string) => attendance.filter((a) => a.status === st).length;
        return (
          <>
            <View style={s.who}><Avatar name={e.name} size={52} /><View style={s.flex}><Txt v="title">{e.name}</Txt><Txt v="small" c={color.ink3}>{[e.designation, e.department].filter(Boolean).join(' · ')}</Txt></View></View>
            <ContactActions phone={e.phone} email={e.email} />
            <Panel title="Details"><View style={s.pad}><Field label="Code" value={e.code} /><Field label="Status" value={humanize(e.status)} /><Field label="Joined" value={date(e.joinDate)} /></View></Panel>
            {e.leaveBalance ? <Panel title="Leave balance"><View style={s.pad}>{Object.entries(e.leaveBalance).map(([k, v]) => <Field key={k} label={humanize(k)} value={`${qty(v)} days`} />)}</View></Panel> : null}
            <Panel title="Recent attendance"><View style={s.pad}><Field label="Present" value={`${count('present')} days`} /><Field label="Half days" value={String(count('half_day'))} /><Field label="On leave" value={`${count('leave')} days`} /><Field label="Absent" value={`${count('absent')} days`} /></View></Panel>
            {leaves.length ? <Panel title="Leave requests">{leaves.slice(0, 10).map((l, i) => <ListItem key={l.id} first={!i} title={humanize(l.type)} sub={`${date(l.from)} to ${date(l.to)}`} badge={<StatusBadge {...statusBadge(l.status)} />} />)}</Panel> : null}
          </>
        );
      }}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ who: { flexDirection: 'row', gap: space.lg, alignItems: 'center' }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
