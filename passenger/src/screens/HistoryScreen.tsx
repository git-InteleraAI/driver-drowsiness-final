import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
  Modal,
} from 'react-native';
import { Calendar, Car, AlertOctagon, ChevronLeft, RefreshCw, Shield, AlertTriangle } from 'lucide-react-native';
import { sessionsApi, SessionResponse, TelemetryEventResponse } from '../services/api';
import { Theme } from '../constants/theme';

export default function HistoryScreen({ navigation }: { navigation: any }) {
  const [sessions, setSessions] = useState<SessionResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Custom safety popup states
  const [modalVisible, setModalVisible] = useState(false);
  const [modalTitle, setModalTitle] = useState('');
  const [modalMessage, setModalMessage] = useState('');
  const [modalColor, setModalColor] = useState('');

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

  const getFrequencyText = (rate?: number) => {
    if (!rate || rate <= 0) return 'No alerts';
    const minutes = 60 / rate;
    if (minutes >= 60) {
      const hours = minutes / 60;
      const formattedHours = hours % 1 === 0 ? hours.toFixed(0) : hours.toFixed(1);
      return `1 alert every ${formattedHours} hours`;
    } else {
      const formattedMins = minutes % 1 === 0 ? minutes.toFixed(0) : minutes.toFixed(1);
      return `1 alert every ${formattedMins} mins`;
    }
  };

  const showSafetyExplanation = (status: string) => {
    let title = '';
    let msg = '';
    let color = '#22c55e';
    if (status === 'Safe Ride') {
      title = 'Safe Ride';
      msg = 'The driver was active and alert. Very few or no sleepy events were detected.';
      color = '#22c55e';
    } else if (status === 'Caution Ride') {
      title = 'Caution Ride';
      msg = 'The driver showed signs of sleepiness. We suggest the driver takes a short break to rest.';
      color = '#f59e0b';
    } else if (status === 'Unsafe Ride') {
      title = 'Unsafe Ride';
      msg = 'The driver closed their eyes or fell asleep repeatedly. It is highly recommended that the driver stops to rest immediately.';
      color = '#ef4444';
    }

    if (title && msg) {
      setModalTitle(title);
      setModalMessage(msg);
      setModalColor(color);
      setModalVisible(true);
    }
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

  const renderSessionItem = ({ item }: { item: any }) => {
    const isExpanded = selectedSessionId === item.id;
    const hasAlerts = item.total_alerts > 0;
    const alertColor = hasAlerts ? '#ef4444' : '#22c55e';
    const rateColor = '#3b82f6';
    const scoreColor = item.safety_score !== undefined
      ? (item.safety_score >= 90 ? '#22c55e' :
         item.safety_score >= 75 ? '#eab308' :
         item.safety_score >= 60 ? '#f97316' : '#ef4444')
      : '#22c55e';
    const isActive = item.trip_status === 'ACTIVE';

    const wCount = item.warning_count || 0;
    const hCount = item.high_risk_count || 0;
    const rate = item.alert_rate || 0;

    // Calculate duration in hours
    let durationSeconds = 0;
    if (item.started_at) {
      const start = new Date(item.started_at).getTime();
      const end = item.ended_at ? new Date(item.ended_at).getTime() : new Date().getTime();
      durationSeconds = Math.max(0, Math.floor((end - start) / 1000));
    }
    const durationHours = durationSeconds / 3600.0;
    const sleepRate = durationHours > 0 ? hCount / durationHours : 0;

    let safetyStatus = 'Safe Ride';
    let safetyColor = '#22c55e'; // Green

    // For extremely short trips under 5 minutes, use absolute values
    if (durationSeconds < 300) {
      if (hCount >= 2 || (wCount + hCount) >= 5) {
        safetyStatus = 'Unsafe Ride';
        safetyColor = '#ef4444';
      } else if (hCount > 0 || (wCount + hCount) > 1) {
        safetyStatus = 'Caution Ride';
        safetyColor = '#f59e0b';
      }
    } else {
      if (sleepRate > 0.5 || rate > 3.0) {
        safetyStatus = 'Unsafe Ride';
        safetyColor = '#ef4444';
      } else if (sleepRate > 0.1 || rate > 1.0) {
        safetyStatus = 'Caution Ride';
        safetyColor = '#f59e0b';
      }
    }
    
    return (
      <View style={styles.card}>
        <TouchableOpacity style={styles.cardHeader} onPress={() => handleSelectSession(item.id)}>
          <View style={styles.cardTitleRow}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.routeTitle}>{item.route_name || 'Route Details'}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                <Car size={12} color="#c4874a" />
                <Text style={styles.vehicleId}>{item.vehicle_id}</Text>
              </View>
            </View>
            <View style={[
              styles.statusPill,
              isActive ? styles.statusActive : styles.statusCompleted
            ]}>
              <Text style={[
                styles.sessionStatus,
                { color: isActive ? '#22c55e' : '#94a3b8' }
              ]}>
                {isActive ? 'Active Ride' : 'Completed'}
              </Text>
            </View>
          </View>
          <Text style={styles.dateText}>
            {formatSessionTime(item.started_at, item.ended_at)}
          </Text>
          <View style={styles.cardBottomRow}>
            <View style={[styles.badge, { backgroundColor: '#f3f4f6', borderColor: '#e5e7eb' }]}>
              <Text style={[styles.badgeText, { color: '#374151' }]}>
                Drowsiness Warnings: {wCount}
              </Text>
            </View>
            <View style={[styles.badge, { backgroundColor: '#f3f4f6', borderColor: '#e5e7eb' }]}>
              <Text style={[styles.badgeText, { color: '#374151' }]}>
                Critical Sleep Alerts: {hCount}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => showSafetyExplanation(safetyStatus)}
              style={[styles.badge, { backgroundColor: safetyColor + '10', borderColor: safetyColor + '30' }]}
            >
              <Text style={[styles.badgeText, { color: safetyColor }]}>
                Status: {safetyStatus}
              </Text>
            </TouchableOpacity>
          </View>
          
          {isActive && (
            <TouchableOpacity 
              style={styles.accessDashboardBtn}
              onPress={() => navigation.navigate('Dashboard', {
                tripId: item.trip_id,
                vehicleId: item.vehicle_id,
                routeName: item.route_name
              })}
            >
              <Text style={styles.accessDashboardText}>Access Live Dashboard</Text>
            </TouchableOpacity>
          )}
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
          <ChevronLeft size={20} color={Theme.colors.brandDarkBlue} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Travel History</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh} disabled={refreshing}>
          <RefreshCw size={18} color={Theme.colors.brandEmerald} />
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

      <Modal
        animationType="fade"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={[styles.modalIconContainer, { backgroundColor: modalColor + '15' }]}>
              {modalTitle === 'Safe Ride' ? (
                <Shield size={32} color="#22c55e" />
              ) : modalTitle === 'Caution Ride' ? (
                <AlertTriangle size={32} color="#f59e0b" />
              ) : (
                <AlertOctagon size={32} color="#ef4444" />
              )}
            </View>
            <Text style={[styles.modalTitleText, { color: modalColor }]}>{modalTitle}</Text>
            <Text style={styles.modalMessageText}>{modalMessage}</Text>
            <TouchableOpacity
              style={[styles.modalCloseBtn, { backgroundColor: modalColor }]}
              onPress={() => setModalVisible(false)}
            >
              <Text style={styles.modalCloseText}>Got It</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
    paddingTop: Platform.OS === 'ios' ? 44 : 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.card,
  },
  backBtn: {
    padding: 6,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
  },
  refreshBtn: {
    padding: 6,
  },
  listContainer: {
    padding: 16,
  },
  card: {
    backgroundColor: Theme.colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    marginBottom: 12,
    overflow: 'hidden',
  },
  cardHeader: {
    padding: 14,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  routeTitle: {
    color: Theme.colors.brandDarkBlue,
    fontSize: 15,
    fontWeight: 'bold',
  },
  vehicleId: {
    color: Theme.colors.brandGray,
    fontSize: 13,
    fontWeight: '500',
    marginLeft: 6,
  },
  accessDashboardBtn: {
    backgroundColor: Theme.colors.brandEmerald,
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    borderWidth: 1,
    borderColor: Theme.colors.brandEmerald + '30',
  },
  accessDashboardText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  dateText: {
    color: Theme.colors.brandGray,
    fontSize: 13,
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
    backgroundColor: Theme.colors.background,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    marginRight: 6,
    marginVertical: 2,
  },
  badgeText: {
    fontSize: 12,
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
    fontSize: 12,
    fontWeight: 'bold',
  },
  eventsContainer: {
    backgroundColor: Theme.colors.background,
    borderTopWidth: 1,
    borderColor: Theme.colors.border,
    padding: 14,
  },
  eventsTitle: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: Theme.colors.brandGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  eventItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderColor: Theme.colors.border,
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
    color: Theme.colors.brandDarkBlue,
    fontSize: 12,
    flex: 1,
    paddingHorizontal: 8,
  },
  eventTime: {
    color: Theme.colors.brandGray,
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  spinner: {
    marginVertical: 12,
  },
  noEventsText: {
    color: Theme.colors.brandGray,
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
    color: Theme.colors.brandGray,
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
    color: Theme.colors.error,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryBtn: {
    backgroundColor: Theme.colors.brandEmerald,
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
    color: Theme.colors.brandGray,
    fontSize: 14,
    marginTop: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContainer: {
    backgroundColor: Theme.colors.card,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
  },
  modalIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitleText: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  modalMessageText: {
    fontSize: 14,
    color: Theme.colors.brandDarkBlue,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  modalCloseBtn: {
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 24,
    width: '100%',
    alignItems: 'center',
  },
  modalCloseText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: 'bold',
  },
});
