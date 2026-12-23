import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { useCan } from '../../../lib/session';

/** This person's cash shift at the branch: 'open', 'none', or 'unknown' while loading. The server decides; this only warns early. */
export function useShiftAt(branchId?: string | null): 'open' | 'none' | 'unknown' {
  const can = useCan();
  const q = useQuery({ queryKey: ['registers'], queryFn: () => tenantApi.get<{ mine: { branchId: string } | null }>('/registers'), enabled: can('pos.register.view'), refetchOnMount: 'always' });
  if (!q.isSuccess || q.isFetching) return 'unknown';
  return branchId && q.data.mine?.branchId === branchId ? 'open' : 'none';
}
export const useNoShift = (branchId: string) => useShiftAt(branchId) === 'none';

export function NoShiftNotice({ children }: { children: string }) {
  return (
    <p role="alert" className="mt-3 rounded-control bg-warning-soft px-3 py-2 text-[13px] text-warning">
      {children} <Link to="/app/registers" className="font-semibold underline">Open a shift</Link>
    </p>
  );
}
