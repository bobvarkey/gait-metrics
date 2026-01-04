import { useLocalStorage } from './useLocalStorage';
import { GaitSession, FreeLivingData } from '@/types/gaitSession';

export function useGaitSessions() {
  const [sessions, setSessions, removeSessions] = useLocalStorage<GaitSession[]>(
    'gaitmetrics_sessions',
    []
  );

  const addSession = (session: Omit<GaitSession, 'id'>) => {
    const newSession: GaitSession = {
      ...session,
      id: `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    };
    setSessions(prev => [newSession, ...prev]);
    return newSession.id;
  };

  const updateSession = (id: string, updates: Partial<GaitSession>) => {
    setSessions(prev =>
      prev.map(s => (s.id === id ? { ...s, ...updates } : s))
    );
  };

  const deleteSession = (id: string) => {
    setSessions(prev => prev.filter(s => s.id !== id));
  };

  const archiveSession = (id: string) => {
    updateSession(id, { archived: true });
  };

  const getActiveSessions = () => sessions.filter(s => !s.archived);
  const getArchivedSessions = () => sessions.filter(s => s.archived);

  return {
    sessions,
    addSession,
    updateSession,
    deleteSession,
    archiveSession,
    getActiveSessions,
    getArchivedSessions,
    clearAll: removeSessions,
  };
}

export function useFreeLivingData() {
  const [data, setData, removeData] = useLocalStorage<FreeLivingData[]>(
    'gaitmetrics_freeliving',
    []
  );

  const startNewStudy = (patientId?: string) => {
    const newStudy: FreeLivingData = {
      id: `freeliving-${Date.now()}`,
      startDate: new Date(),
      archived: false,
      sessions: [],
      dailySummaries: [],
    };
    setData(prev => [newStudy, ...prev]);
    return newStudy.id;
  };

  const archiveStudy = (id: string) => {
    setData(prev =>
      prev.map(d =>
        d.id === id ? { ...d, archived: true, endDate: new Date() } : d
      )
    );
  };

  const addSessionToStudy = (studyId: string, session: GaitSession) => {
    setData(prev =>
      prev.map(d =>
        d.id === studyId
          ? { ...d, sessions: [...d.sessions, session] }
          : d
      )
    );
  };

  const getActiveStudies = () => data.filter(d => !d.archived);
  const getArchivedStudies = () => data.filter(d => d.archived);

  return {
    data,
    startNewStudy,
    archiveStudy,
    addSessionToStudy,
    getActiveStudies,
    getArchivedStudies,
    clearAll: removeData,
  };
}
