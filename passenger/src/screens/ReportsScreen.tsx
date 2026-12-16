import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
  Dimensions,
  Alert,
  Modal,
} from 'react-native';
import {
  ChevronLeft,
  RefreshCw,
  Car,
  Clock,
  Shield,
  Activity,
  Award,
  AlertTriangle,
  AlertOctagon,
} from 'lucide-react-native';
import { sessionsApi, DriverReportResponse } from '../services/api';
import { Theme } from '../constants/theme';

const WINDOW_WIDTH = Dimensions.get('window').width;

export default function ReportsScreen({ navigation }: { navigation: any }) {
  const [reportData, setReportData] = useState<DriverReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filterDays, setFilterDays] = useState<number | undefined>(30); // Default: 30 Days

  // Custom safety popup states
  const [modalVisible, setModalVisible] = useState(false);
  const [modalTitle, setModalTitle] = useState('');
  const [modalMessage, setModalMessage] = useState('');
  const [modalColor, setModalColor] = useState('');

  const fetchReports = async (days?: number) => {
    setError('');
    if (!refreshing) setLoading(true);
    try {
      const data = await sessionsApi.getReports(days);
      setReportData(data);
    } catch (err: any) {
      setError(err.message || 'Failed to retrieve reports and analytics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchReports(filterDays);
  };

  useEffect(() => {
    fetchReports(filterDays);
  }, [filterDays]);

  const formatDuration = (seconds: number) => {
    if (seconds <= 0) return '0s';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    const parts = [];
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    if (s > 0 || parts.length === 0) parts.push(`${s}s`);
    return parts.join(' ');
  };

  const getFrequencyText = (rate?: number) => {
    if (!rate || rate <= 0) return 'No alerts';
    const minutes = 60 / rate;
    if (minutes >= 60) {
      const hours = minutes / 60;
      const formattedHours = hours % 1 === 0 ? hours.toFixed(0) : hours.toFixed(1);
      return `Every ${formattedHours} hrs`;
    } else {
      const formattedMins = minutes % 1 === 0 ? minutes.toFixed(0) : minutes.toFixed(1);
      return `Every ${formattedMins} mins`;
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

  const formatSessionTimeRange = (startedAt: string, endedAt?: string) => {
    const startDate = new Date(startedAt);
    const dateStr = startDate.toLocaleDateString();
    const startTimeStr = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    if (endedAt) {
      const endDate = new Date(endedAt);
      const endTimeStr = endDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `${dateStr} • ${startTimeStr} - ${endTimeStr}`;
    } else {
      return `${dateStr} • ${startTimeStr} - Active`;
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ChevronLeft size={20} color={Theme.colors.brandDarkBlue} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Reports & Analytics</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh} disabled={refreshing}>
          <RefreshCw size={18} color={Theme.colors.brandEmerald} />
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterContainer}>
        <TouchableOpacity
          style={[styles.filterTab, filterDays === 7 && styles.filterTabActive]}
          onPress={() => setFilterDays(7)}
        >
          <Text style={[styles.filterTabText, filterDays === 7 && styles.filterTabTextActive]}>
            7 Days
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterTab, filterDays === 30 && styles.filterTabActive]}
          onPress={() => setFilterDays(30)}
        >
          <Text style={[styles.filterTabText, filterDays === 30 && styles.filterTabTextActive]}>
            30 Days
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterTab, filterDays === undefined && styles.filterTabActive]}
          onPress={() => setFilterDays(undefined)}
        >
          <Text style={[styles.filterTabText, filterDays === undefined && styles.filterTabTextActive]}>
            All Time
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loaderView}>
          <ActivityIndicator size="large" color="#c4874a" />
          <Text style={styles.loaderText}>CALCULATING REPORT DATA...</Text>
        </View>
      ) : error ? (
        <View style={styles.errorView}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => fetchReports(filterDays)}>
            <Text style={styles.retryBtnText}>RETRY SYNC</Text>
          </TouchableOpacity>
        </View>
      ) : !reportData || reportData.summary.total_trips === 0 ? (
        <View style={styles.emptyView}>
          <Car size={48} color="#2e2c29" />
          <Text style={styles.emptyText}>No driving sessions found in this window.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionTitle}>INDIVIDUAL TRIP REPORTS</Text>
          {reportData.sessions.map((item) => {
            const wCount = item.warning_count || 0;
            const hCount = item.high_risk_count || 0;
            const totalAlerts = wCount + hCount;
            const rate = item.alert_rate || 0;

            const wPercentage = totalAlerts > 0 ? (wCount / totalAlerts) * 100 : 0;
            const hPercentage = totalAlerts > 0 ? (hCount / totalAlerts) * 100 : 0;

            // Calculate duration in hours
            const durationHours = item.duration_seconds / 3600.0;
            const sleepRate = durationHours > 0 ? hCount / durationHours : 0;

            let safetyStatus = 'Safe Ride';
            let safetyColor = '#22c55e'; // Green

            // For extremely short trips under 5 minutes, use absolute values
            if (item.duration_seconds < 300) {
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

            // Duration format showing hours and minutes cleanly without seconds
            const durationHrs = Math.floor(item.duration_seconds / 3600);
            const durationMins = Math.floor((item.duration_seconds % 3600) / 60);
            const formattedDuration = durationHrs > 0 
              ? `${durationHrs}h ${durationMins}m` 
              : `${durationMins}m`;

            // Friendly frequency sentence
            let frequencySentence = 'No drowsiness alerts detected on this ride.';
            if (rate > 0) {
              const spacing = getFrequencyText(rate).toLowerCase().replace('every ', '');
              frequencySentence = `Driver triggered an alert every ${spacing} on average.`;
            }

            return (
              <View key={item.id} style={styles.sessionCard}>
                <View style={styles.sessionCardHeader}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.routeTitle}>{item.route_name || 'Route Details'}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                      <Car size={12} color="#c4874a" />
                      <Text style={styles.sessionVehicleId}>{item.vehicle_id}</Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity
                      onPress={() => showSafetyExplanation(safetyStatus)}
                      style={[styles.statusPill, { backgroundColor: safetyColor + '15', borderColor: safetyColor + '30' }]}
                    >
                      <Text style={[styles.sessionStatusText, { color: safetyColor }]}>
                        {safetyStatus}
                      </Text>
                    </TouchableOpacity>
                    <View
                      style={[
                        styles.statusPill,
                        item.ended_at ? styles.statusCompleted : styles.statusActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sessionStatusText,
                          { color: item.ended_at ? '#94a3b8' : '#22c55e' },
                        ]}
                      >
                        {item.ended_at ? 'Completed' : 'Active'}
                      </Text>
                    </View>
                  </View>
                </View>

                <Text style={styles.sessionTime}>
                  {formatSessionTimeRange(item.started_at, item.ended_at)}
                </Text>

                {/* Visual Severity Breakdown Bar */}
                <View style={styles.severityMeterContainer}>
                  {totalAlerts === 0 ? (
                    <View style={[styles.meterSegment, { backgroundColor: '#22c55e', width: '100%' }]} />
                  ) : (
                    <>
                      {wPercentage > 0 && (
                        <View style={[styles.meterSegment, { backgroundColor: '#f59e0b', width: `${wPercentage}%` }]} />
                      )}
                      {hPercentage > 0 && (
                        <View style={[styles.meterSegment, { backgroundColor: '#ef4444', width: `${hPercentage}%` }]} />
                      )}
                    </>
                  )}
                </View>
                
                <View style={styles.meterLegendRow}>
                  {totalAlerts === 0 ? (
                    <Text style={styles.legendText}>🟢 100% Safe (No warnings)</Text>
                  ) : (
                    <>
                      {wPercentage > 0 && (
                        <Text style={styles.legendText}>🟡 {wPercentage.toFixed(0)}% Minor Warnings</Text>
                      )}
                      {hPercentage > 0 && (
                        <Text style={styles.legendText}>🔴 {hPercentage.toFixed(0)}% Critical Alerts</Text>
                      )}
                    </>
                  )}
                </View>

                {/* Friendly frequency helper sentence */}
                <Text style={styles.frequencySentenceText}>{frequencySentence}</Text>

                {/* Telemetry Grid (3 spacious columns) */}
                <View style={styles.tripGrid}>
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>Duration</Text>
                    <Text style={styles.gridValue}>{formattedDuration}</Text>
                  </View>
                  <View style={styles.gridDivider} />
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>Warnings</Text>
                    <Text style={styles.gridValue}>{wCount}</Text>
                  </View>
                  <View style={styles.gridDivider} />
                  <View style={styles.gridItem}>
                    <Text style={styles.gridLabel}>Sleep Alerts</Text>
                    <Text style={styles.gridValue}>{hCount}</Text>
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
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
  filterContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 10,
    backgroundColor: Theme.colors.card,
    borderBottomWidth: 1,
    borderColor: Theme.colors.border,
  },
  filterTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  filterTabActive: {
    backgroundColor: Theme.colors.brandEmerald + '15',
    borderWidth: 1,
    borderColor: Theme.colors.brandEmerald + '30',
  },
  filterTabText: {
    color: Theme.colors.brandGray,
    fontSize: 12,
    fontWeight: '600',
  },
  filterTabTextActive: {
    color: Theme.colors.brandEmerald,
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
  scrollContainer: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: Theme.colors.brandGray,
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 14,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  gridCard: {
    backgroundColor: Theme.colors.card,
    width: (WINDOW_WIDTH - 38) / 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 12,
    marginBottom: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  gridCardTitle: {
    fontSize: 10,
    color: Theme.colors.brandGray,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  gridCardValue: {
    fontSize: 22,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    marginVertical: 4,
  },
  gridCardSubtitle: {
    fontSize: 9,
    color: Theme.colors.brandGray,
  },
  scoreRangeRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    marginTop: 6,
    paddingVertical: 4,
  },
  scoreRangeItem: {
    alignItems: 'center',
  },
  scoreRangeLabel: {
    fontSize: 8,
    color: Theme.colors.brandGray,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  scoreRangeVal: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
  },
  divider: {
    width: 1,
    height: 24,
    backgroundColor: Theme.colors.border,
  },
  distributionCard: {
    backgroundColor: Theme.colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 14,
    marginBottom: 16,
  },
  distributionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 6,
  },
  distLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: Theme.colors.brandDarkBlue,
    width: '32%',
  },
  barContainer: {
    flex: 1,
    height: 8,
    backgroundColor: Theme.colors.background,
    borderRadius: 4,
    marginHorizontal: 10,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  distCount: {
    fontSize: 10,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    textAlign: 'right',
    width: 20,
  },
  breakdownContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderColor: Theme.colors.border,
    marginTop: 12,
    paddingTop: 10,
  },
  breakdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breakdownLabel: {
    color: Theme.colors.brandGray,
    fontSize: 10,
    marginLeft: 6,
  },
  breakdownVal: {
    color: Theme.colors.brandDarkBlue,
    fontSize: 10,
    fontWeight: 'bold',
    marginLeft: 4,
  },
  sessionCard: {
    backgroundColor: Theme.colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 12,
    marginBottom: 10,
  },
  sessionCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  routeTitle: {
    color: Theme.colors.brandDarkBlue,
    fontSize: 14,
    fontWeight: 'bold',
  },
  sessionVehicleId: {
    color: Theme.colors.brandGray,
    fontSize: 11,
    fontWeight: '500',
    marginLeft: 6,
  },
  statusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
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
  sessionStatusText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  sessionTime: {
    color: Theme.colors.brandGray,
    fontSize: 12,
    marginVertical: 4,
  },
  sessionMetricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.background,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    marginRight: 6,
    marginVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  meterLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: Theme.colors.brandGray,
    marginTop: 10,
    marginBottom: 5,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  severityMeterContainer: {
    height: 8,
    flexDirection: 'row',
    backgroundColor: '#e5e7eb',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 6,
  },
  meterSegment: {
    height: '100%',
  },
  meterLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.brandGray,
  },
  tripGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.background,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingVertical: 10,
    marginBottom: 12,
  },
  gridItem: {
    flex: 1,
    alignItems: 'center',
  },
  gridLabel: {
    fontSize: 10,
    color: Theme.colors.brandGray,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  gridValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
  },
  gridDivider: {
    width: 1,
    height: 20,
    backgroundColor: Theme.colors.border,
  },
  safetyStatusContainer: {
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyStatusText: {
    fontSize: 11,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  frequencySentenceText: {
    fontSize: 12,
    color: Theme.colors.brandGray,
    marginBottom: 10,
    fontStyle: 'italic',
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
