import { useCallback, useEffect, useRef, useState } from 'react';
import { listMembers } from '../lib/api/MemberAPI';
import type { Member } from '../types';
import useToast from './useToast';

export default function useMembers() {
  const { showToast } = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const rosterRequest = useRef<Promise<void> | null>(null);

  const loadMembers = useCallback(() => {
    if (rosterRequest.current) {
      return rosterRequest.current;
    }
    setLoading(true);
    const request = (async () => {
      try {
        const roster = await listMembers();
        setMembers(roster.members);
        setWarnings(roster.warnings);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Unable to load members',
          'error',
          true,
        );
      } finally {
        rosterRequest.current = null;
        setLoading(false);
      }
    })();
    rosterRequest.current = request;
    return request;
  }, [showToast]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  return { members, warnings, loading, loadMembers };
}
