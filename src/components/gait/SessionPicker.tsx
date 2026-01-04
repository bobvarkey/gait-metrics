import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Archive, Clock, Footprints, Trash2, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';
import { GaitSession } from '@/types/gaitSession';
import { useGaitSessions } from '@/hooks/useGaitSessions';

interface SessionPickerProps {
  onSessionSelect: (session: GaitSession | null) => void;
  selectedSessionId?: string;
}

export function SessionPicker({ onSessionSelect, selectedSessionId }: SessionPickerProps) {
  const { sessions, archiveSession, deleteSession, getActiveSessions, getArchivedSessions } = useGaitSessions();
  const [showArchived, setShowArchived] = useState(false);

  const activeSessions = getActiveSessions();
  const archivedSessions = getArchivedSessions();
  const displaySessions = showArchived ? archivedSessions : activeSessions;

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  };

  const getTypeLabel = (type: GaitSession['type']) => {
    switch (type) {
      case 'quick':
        return 'Quick';
      case 'walk-test':
        return 'Walk Test';
      case 'free-living':
        return 'Free Living';
      case 'full-analysis':
        return 'Full Analysis';
      default:
        return type;
    }
  };

  const getTypeBadgeVariant = (type: GaitSession['type']) => {
    switch (type) {
      case 'quick':
        return 'secondary';
      case 'walk-test':
        return 'default';
      case 'free-living':
        return 'outline';
      case 'full-analysis':
        return 'default';
      default:
        return 'secondary';
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            Saved Sessions
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {activeSessions.length} active
            </Badge>
            {archivedSessions.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowArchived(!showArchived)}
                className="text-xs"
              >
                <Archive className="h-3 w-3 mr-1" />
                {showArchived ? 'Show Active' : `${archivedSessions.length} Archived`}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {sessions.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            <Footprints className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">No recordings yet</p>
            <p className="text-xs">Start a quick recording above</p>
          </div>
        ) : displaySessions.length === 0 ? (
          <div className="text-center py-4 text-muted-foreground text-sm">
            {showArchived ? 'No archived sessions' : 'No active sessions'}
          </div>
        ) : (
          <ScrollArea className="h-[200px] pr-4">
            <div className="space-y-2">
              {displaySessions.map(session => (
                <div
                  key={session.id}
                  className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                    selectedSessionId === session.id
                      ? 'border-primary bg-primary/5'
                      : 'hover:bg-muted/50'
                  }`}
                  onClick={() =>
                    onSessionSelect(selectedSessionId === session.id ? null : session)
                  }
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant={getTypeBadgeVariant(session.type) as any} className="text-xs">
                        {getTypeLabel(session.type)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {format(new Date(session.timestamp), 'MMM d, HH:mm')}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <span>
                        <strong>{session.stepCount}</strong> steps
                      </span>
                      <span className="text-muted-foreground">
                        {formatDuration(session.durationSeconds)}
                      </span>
                      {session.metrics?.cadence && (
                        <span className="text-muted-foreground">
                          {session.metrics.cadence.toFixed(0)} steps/min
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {!session.archived && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={e => {
                          e.stopPropagation();
                          archiveSession(session.id);
                        }}
                      >
                        <Archive className="h-3 w-3" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={e => {
                        e.stopPropagation();
                        deleteSession(session.id);
                        if (selectedSessionId === session.id) {
                          onSessionSelect(null);
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}

// Dropdown version for compact use
interface SessionDropdownProps {
  onSessionSelect: (session: GaitSession | null) => void;
  selectedSessionId?: string;
}

export function SessionDropdown({ onSessionSelect, selectedSessionId }: SessionDropdownProps) {
  const { sessions, getActiveSessions } = useGaitSessions();
  const activeSessions = getActiveSessions();

  const selectedSession = sessions.find(s => s.id === selectedSessionId);

  return (
    <Select
      value={selectedSessionId || 'live'}
      onValueChange={value => {
        if (value === 'live') {
          onSessionSelect(null);
        } else {
          const session = sessions.find(s => s.id === value);
          if (session) onSessionSelect(session);
        }
      }}
    >
      <SelectTrigger className="w-[200px]">
        <SelectValue placeholder="Select session" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="live">Live / Current</SelectItem>
        {activeSessions.map(session => (
          <SelectItem key={session.id} value={session.id}>
            {format(new Date(session.timestamp), 'MMM d HH:mm')} – {session.stepCount} steps
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
