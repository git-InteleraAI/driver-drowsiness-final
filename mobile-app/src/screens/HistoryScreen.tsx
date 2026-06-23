import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Calendar, Car, AlertOctagon, ChevronLeft, RefreshCw } from 'lucide-react-native';
import { sessionsApi, SessionResponse, TelemetryEventResponse } from '../services/api';

export default function HistoryScreen({ navigation }: { navigation: any }) {
  const [sessions, setSessions] = useState<SessionResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Session drill-down details state
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [sessionEvents, setSessionEvents] = useState<TelemetryEventResponse[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  const fetchHistory = async () => {
    setError('');
    try {
      const data = await sessionsApi.getHistory();
      setSessions(data);
    } catch (err: any) {
      setError(err.message || 'Failed to retrieve session logs.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchHistory();
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleSelectSession = async (sessionId: string) => {
    if (selectedSessionId === sessionId) {
      // Toggle close
      setSelectedSessionId(null);
      return;
    }

    setSelectedSessionId(sessionId);
    setEventsLoading(true);
    try {
      const events = await sessionsApi.getSessionEvents(sessionId);
      setSessionEvents(events);
    } catch (err: any) {
      alert(`Could not load session events: ${err.message || err}`);
    } finally {
      setEventsLoading(false);
    }
  };

  const formatDate = (isoStr: string) => {
    const d = new Date(isoStr);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const formatDuration = (startedAt: string, endedAt?: string) => {
    const start = new Date(startedAt).getTime();
    const end = endedAt ? new Date(endedAt).getTime() : Date.now();
    const diffMs = end - start;
    if (diffMs <= 0) return '0s';

    const diffSecs = Math.floor(diffMs / 1000);
    const hours = Math.floor(diffSecs / 3600);
    const minutes = Math.floor((diffSecs % 3600) / 60);
    const seconds = diffSecs % 60;

    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);

    return parts.join(' ');
  };

  const formatSessionTime = (startedAt: string, endedAt?: string) => {
    const startDate = new Date(startedAt);
    const dateStr = startDate.toLocaleDateString();
    const startTimeStr = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    if (endedAt) {
      const endDate = new Date(endedAt);
      const endTimeStr = endDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const duration = formatDuration(startedAt, endedAt);
      return `${dateStr} • ${startTimeStr} - ${endTimeStr} (${duration})`;
    } else {
      const duration = formatDuration(startedAt, endedAt);
      return `${dateStr} • ${startTimeStr} - Active (${duration})`;
    }
  };

  const renderSessionItem = ({ item }: { item: SessionResponse }) => {
    const isExpanded = selectedSessionId === item.id;
    const hasAlerts = item.total_alerts > 0;
    const alertColor = hasAlerts ? '#ef4444' : '#22c55e';
    const rateColor = '#3b82f6';
    const scoreColor = item.safety_score !== undefined
      ? (item.safety_score >= 90 ? '#22c55e' :
         item.safety_score >= 75 ? '#eab308' :
         item.safety_score >= 60 ? '#f97316' : '#ef4444')
      : '#22c55e';
    
    return (
      <View style={styles.card}>
        <TouchableOpacity style={styles.cardHeader} onPress={() => handleSelectSession(item.id)}>
          <View style={styles.cardTitleRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Car size={16} color="#c4874a" />
              <Text style={styles.vehicleId}>{item.vehicle_id}</Text>
            </View>
            <View style={[
              styles.statusPill,
              item.ended_at ? styles.statusCompleted : styles.statusActive
            ]}>
              <Text style={[
                styles.sessionStatus,
                { color: item.ended_at ? '#94a3b8' : '#22c55e' }
              ]}>
                {item.ended_at ? 'Completed' : 'Active Ride'}
              </Text>
            </View>
          </View>
          <Text style={styles.dateText}>
            {formatSessionTime(item.started_at, item.ended_at)}
          </Text>
          <View style={styles.cardBottomRow}>
            <View style={[styles.badge, { backgroundColor: alertColor + '10', borderColor: alertColor + '30' }]}>
              <AlertOctagon size={12} color={alertColor} />
              <Text style={[
                styles.badgeText,
                { color: alertColor }
              ]}>
                {item.total_alerts} Fatigue Events
              </Text>
            </View>
            {item.safety_score !== undefined && (
              <View style={[styles.badge, { backgroundColor: scoreColor + '10', borderColor: scoreColor + '30' }]}>
                <Text style={[
                  styles.badgeText,
                  { color: scoreColor }
                ]}>
                  Score: {item.safety_score} ({item.safety_grade || 'High Risk'})
                </Text>
              </View>
            )}
            {item.alert_rate !== undefined && item.alert_rate !== null && (
              <View style={[styles.badge, { backgroundColor: rateColor + '10', borderColor: rateColor + '30' }]}>
                <Text style={[styles.badgeText, { color: rateColor }]}>
                  Rate: {item.alert_rate.toFixed(1)}/h
                </Text>
              </View>
            )}
          </View>
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.eventsContainer}>
            <Text style={styles.eventsTitle}>Fatigue Event Logs</Text>
            {eventsLoading ? (
              <ActivityIndicator color="#c4874a" style={styles.spinner} />
            ) : sessionEvents.length === 0 ? (
              <Text style={styles.noEventsText}>No warnings triggered during this session.</Text>
            ) : (
              <FlatList
                data={sessionEvents}
                keyExtractor={(evt) => evt.id}
                renderItem={({ item: evt }) => (
                  <View style={styles.eventItem}>
                    <View style={styles.eventDotRow}>
                      <View style={[
                        styles.dot, 
                        evt.status === 'HIGH RISK' ? styles.dotHigh : styles.dotWarn
                      ]} />
                      <Text style={[
                        styles.eventStatus,
                        evt.status === 'HIGH RISK' ? {color: '#ef4444'} : {color: '#f59e0b'}
                      ]}>
                        {evt.status}
                      </Text>
                    </View>
                    <Text style={styles.eventReason}>{evt.reason}</Text>
                    <Text style={styles.eventTime}>
                      {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </Text>
                  </View>
                )}
                scrollEnabled={false}
              />
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ChevronLeft size={20} color="#f8fafc" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Driving Logs</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh} disabled={refreshing}>
          <RefreshCw size={18} color="#c4874a" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loaderView}>
          <ActivityIndicator size="large" color="#c4874a" />
          <Text style={styles.loaderText}>LOADING SUPABASE HISTORY...</Text>
        </View>
      ) : error ? (
        <View style={styles.errorView}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={fetchHistory}>
            <Text style={styles.retryBtnText}>RETRY SYNC</Text>
          </TouchableOpacity>
        </View>
      ) : sessions.length === 0 ? (
        <View style={styles.emptyView}>
          <Car size={48} color="#2e2c29" />
          <Text style={styles.emptyText}>No driving sessions logged yet.</Text>
        </View>
      ) : (
        <FlatList
          data={sessions}
          keyExtractor={(item) => item.id}
          renderItem={renderSessionItem}
          contentContainerStyle={styles.listContainer}
          refreshing={refreshing}
          onRefresh={handleRefresh}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0e0d',
    paddingTop: Platform.OS === 'ios' ? 44 : 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: '#1e1c1a',
  },
  backBtn: {
    padding: 6,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f8fafc',
  },
  refreshBtn: {
    padding: 6,
  },
  listContainer: {
    padding: 16,
  },
  card: {
    backgroundColor: '#161513',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2e2c29',
    marginBottom: 12,
    overflow: 'hidden',
  },
  cardHeader: {
    padding: 14,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  vehicleId: {
    color: '#f8fafc',
    fontSize: 14,
    fontWeight: 'bold',
    marginLeft: 8,
  },
  dateText: {
    color: '#64748b',
    fontSize: 12,
    marginVertical: 4,
  },
  cardBottomRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f0e0d',
    borderWidth: 1,
    borderColor: '#2e2c29',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    marginRight: 6,
    marginVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  statusCompleted: {
    backgroundColor: '#64748b15',
    borderColor: '#64748b30',
  },
  statusActive: {
    backgroundColor: '#22c55e15',
    borderColor: '#22c55e30',
  },
  sessionStatus: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  eventsContainer: {
    backgroundColor: '#0f0e0d',
    borderTopWidth: 1,
    borderColor: '#2e2c29',
    padding: 14,
  },
  eventsTitle: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  eventItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderColor: '#1e1c1a',
    paddingVertical: 8,
  },
  eventDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '30%',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  dotHigh: {
    backgroundColor: '#ef4444',
  },
  dotWarn: {
    backgroundColor: '#f59e0b',
  },
  eventStatus: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  eventReason: {
    color: '#f8fafc',
    fontSize: 12,
    flex: 1,
    paddingHorizontal: 8,
  },
  eventTime: {
    color: '#64748b',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  spinner: {
    marginVertical: 12,
  },
  noEventsText: {
    color: '#475569',
    fontSize: 12,
    fontStyle: 'italic',
    textAlign: 'center',
    marginVertical: 8,
  },
  loaderView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    color: '#64748b',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 12,
    letterSpacing: 1,
  },
  errorView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryBtn: {
    backgroundColor: '#c4874a',
    borderRadius: 6,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    letterSpacing: 1,
  },
  emptyView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: '#64748b',
    fontSize: 14,
    marginTop: 12,
  },
});
