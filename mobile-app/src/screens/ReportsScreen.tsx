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
} from 'lucide-react-native';
import { sessionsApi, DriverReportResponse } from '../services/api';

const WINDOW_WIDTH = Dimensions.get('window').width;

export default function ReportsScreen({ navigation }: { navigation: any }) {
  const [reportData, setReportData] = useState<DriverReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filterDays, setFilterDays] = useState<number | undefined>(30); // Default: 30 Days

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
          <ChevronLeft size={20} color="#f8fafc" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Reports & Analytics</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh} disabled={refreshing}>
          <RefreshCw size={18} color="#c4874a" />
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
          {/* Driver Summary Title */}
          <Text style={styles.sectionTitle}>DRIVER SUMMARY</Text>

          {/* Grid Stats */}
          <View style={styles.gridContainer}>
            {/* Trips */}
            <View style={styles.gridCard}>
              <View style={styles.cardHeaderRow}>
                <Car size={16} color="#c4874a" />
                <Text style={styles.gridCardTitle}>Total Trips</Text>
              </View>
              <Text style={styles.gridCardValue}>{reportData.summary.total_trips}</Text>
              <Text style={styles.gridCardSubtitle}>Sessions logged</Text>
            </View>

            {/* Time */}
            <View style={styles.gridCard}>
              <View style={styles.cardHeaderRow}>
                <Clock size={16} color="#3b82f6" />
                <Text style={styles.gridCardTitle}>Driving Time</Text>
              </View>
              <Text style={styles.gridCardValue}>
                {reportData.summary.total_driving_hours.toFixed(1)}h
              </Text>
              <Text style={styles.gridCardSubtitle}>Cumulative hours</Text>
            </View>

            {/* Avg Score */}
            <View style={styles.gridCard}>
              <View style={styles.cardHeaderRow}>
                <Shield size={16} color="#22c55e" />
                <Text style={styles.gridCardTitle}>Avg Score</Text>
              </View>
              <Text style={styles.gridCardValue}>
                {reportData.summary.average_safety_score.toFixed(0)}
              </Text>
              <Text style={styles.gridCardSubtitle}>Out of 100 base</Text>
            </View>

            {/* Avg Rate */}
            <View style={styles.gridCard}>
              <View style={styles.cardHeaderRow}>
                <Activity size={16} color="#a855f7" />
                <Text style={styles.gridCardTitle}>Avg Alert Rate</Text>
              </View>
              <Text style={styles.gridCardValue}>
                {reportData.summary.average_alert_rate.toFixed(1)}/h
              </Text>
              <Text style={styles.gridCardSubtitle}>Alerts per hour</Text>
            </View>

            {/* Best/Worst Scores */}
            <View style={[styles.gridCard, { width: '100%' }]}>
              <View style={styles.cardHeaderRow}>
                <Award size={16} color="#eab308" />
                <Text style={styles.gridCardTitle}>Safety Score Range</Text>
              </View>
              <View style={styles.scoreRangeRow}>
                <View style={styles.scoreRangeItem}>
                  <Text style={styles.scoreRangeLabel}>BEST TRIP</Text>
                  <Text style={[styles.scoreRangeVal, { color: '#22c55e' }]}>
                    {reportData.summary.best_safety_score}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.scoreRangeItem}>
                  <Text style={styles.scoreRangeLabel}>WORST TRIP</Text>
                  <Text style={[styles.scoreRangeVal, { color: '#ef4444' }]}>
                    {reportData.summary.worst_safety_score}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.scoreRangeItem}>
                  <Text style={styles.scoreRangeLabel}>AVG DURATION</Text>
                  <Text style={styles.scoreRangeVal}>
                    {reportData.summary.average_trip_duration_minutes.toFixed(1)}m
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Grade Distribution */}
          <Text style={styles.sectionTitle}>GRADE DISTRIBUTION</Text>
          <View style={styles.distributionCard}>
            {/* Excellent */}
            <View style={styles.distributionRow}>
              <Text style={[styles.distLabel, { color: '#22c55e' }]}>{"Excellent (\u226590)"}</Text>
              <View style={styles.barContainer}>
                <View
                  style={[
                    styles.barFill,
                    {
                      backgroundColor: '#22c55e',
                      width: `${
                        (reportData.summary.grade_distribution.excellent /
                          reportData.summary.total_trips) *
                        100
                      }%`,
                    },
                  ]}
                />
              </View>
              <Text style={styles.distCount}>{reportData.summary.grade_distribution.excellent}</Text>
            </View>

            {/* Good */}
            <View style={styles.distributionRow}>
              <Text style={[styles.distLabel, { color: '#eab308' }]}>Good (75-89)</Text>
              <View style={styles.barContainer}>
                <View
                  style={[
                    styles.barFill,
                    {
                      backgroundColor: '#eab308',
                      width: `${
                        (reportData.summary.grade_distribution.good /
                          reportData.summary.total_trips) *
                        100
                      }%`,
                    },
                  ]}
                />
              </View>
              <Text style={styles.distCount}>{reportData.summary.grade_distribution.good}</Text>
            </View>

            {/* Needs Attention */}
            <View style={styles.distributionRow}>
              <Text style={[styles.distLabel, { color: '#f97316' }]}>Needs Attention (60-74)</Text>
              <View style={styles.barContainer}>
                <View
                  style={[
                    styles.barFill,
                    {
                      backgroundColor: '#f97316',
                      width: `${
                        (reportData.summary.grade_distribution.needs_attention /
                          reportData.summary.total_trips) *
                        100
                      }%`,
                    },
                  ]}
                />
              </View>
              <Text style={styles.distCount}>
                {reportData.summary.grade_distribution.needs_attention}
              </Text>
            </View>

            {/* High Risk */}
            <View style={styles.distributionRow}>
              <Text style={[styles.distLabel, { color: '#ef4444' }]}>{"High Risk (<60)"}</Text>
              <View style={styles.barContainer}>
                <View
                  style={[
                    styles.barFill,
                    {
                      backgroundColor: '#ef4444',
                      width: `${
                        (reportData.summary.grade_distribution.high_risk /
                          reportData.summary.total_trips) *
                        100
                      }%`,
                    },
                  ]}
                />
              </View>
              <Text style={styles.distCount}>{reportData.summary.grade_distribution.high_risk}</Text>
            </View>

            {/* Warning vs High Risks Breakdown */}
            <View style={styles.breakdownContainer}>
              <View style={styles.breakdownItem}>
                <AlertTriangle size={14} color="#eab308" />
                <Text style={styles.breakdownLabel}>Total Warnings:</Text>
                <Text style={styles.breakdownVal}>{reportData.summary.total_warnings}</Text>
              </View>
              <View style={styles.breakdownItem}>
                <AlertTriangle size={14} color="#ef4444" />
                <Text style={styles.breakdownLabel}>Total High Risks:</Text>
                <Text style={styles.breakdownVal}>{reportData.summary.total_high_risks}</Text>
              </View>
            </View>
          </View>

          {/* Session Timeline Reports */}
          <Text style={styles.sectionTitle}>SESSION HISTORIES</Text>
          {reportData.sessions.map((item) => {
            const hasAlerts = item.total_alerts > 0;
            const alertColor = hasAlerts ? '#ef4444' : '#22c55e';
            const rateColor = '#3b82f6';
            const scoreColor =
              item.safety_score >= 90
                ? '#22c55e'
                : item.safety_score >= 75
                ? '#eab308'
                : item.safety_score >= 60
                ? '#f97316'
                : '#ef4444';

            return (
              <View key={item.id} style={styles.sessionCard}>
                <View style={styles.sessionCardHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Car size={14} color="#c4874a" />
                    <Text style={styles.sessionVehicleId}>{item.vehicle_id}</Text>
                  </View>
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

                <Text style={styles.sessionTime}>
                  {formatSessionTimeRange(item.started_at, item.ended_at)} ({formatDuration(item.duration_seconds)})
                </Text>

                <View style={styles.sessionMetricsRow}>
                  {/* Score */}
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: scoreColor + '10', borderColor: scoreColor + '30' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: scoreColor }]}>
                      Score: {item.safety_score} ({item.safety_grade})
                    </Text>
                  </View>

                  {/* Rate */}
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: rateColor + '10', borderColor: rateColor + '30' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: rateColor }]}>
                      Rate: {item.alert_rate.toFixed(1)}/h
                    </Text>
                  </View>

                  {/* Alerts */}
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: alertColor + '10', borderColor: alertColor + '30' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: alertColor }]}>
                      Alerts: {item.total_alerts} (W: {item.warning_count}, H: {item.high_risk_count})
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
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
  filterContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 10,
    backgroundColor: '#161513',
    borderBottomWidth: 1,
    borderColor: '#2e2c29',
  },
  filterTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  filterTabActive: {
    backgroundColor: '#c4874a15',
    borderWidth: 1,
    borderColor: '#c4874a40',
  },
  filterTabText: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '600',
  },
  filterTabTextActive: {
    color: '#c4874a',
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
  scrollContainer: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#64748b',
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
    backgroundColor: '#161513',
    width: (WINDOW_WIDTH - 38) / 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2c29',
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
    color: '#64748b',
    fontWeight: 'bold',
    marginLeft: 6,
  },
  gridCardValue: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#f8fafc',
    marginVertical: 4,
  },
  gridCardSubtitle: {
    fontSize: 9,
    color: '#475569',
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
    color: '#64748b',
    fontWeight: 'bold',
    marginBottom: 2,
  },
  scoreRangeVal: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f8fafc',
  },
  divider: {
    width: 1,
    height: 24,
    backgroundColor: '#2e2c29',
  },
  distributionCard: {
    backgroundColor: '#161513',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2c29',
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
    width: '32%',
  },
  barContainer: {
    flex: 1,
    height: 8,
    backgroundColor: '#0f0e0d',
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
    color: '#f8fafc',
    textAlign: 'right',
    width: 20,
  },
  breakdownContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderColor: '#2e2c29',
    marginTop: 12,
    paddingTop: 10,
  },
  breakdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breakdownLabel: {
    color: '#64748b',
    fontSize: 10,
    marginLeft: 6,
  },
  breakdownVal: {
    color: '#f8fafc',
    fontSize: 10,
    fontWeight: 'bold',
    marginLeft: 4,
  },
  sessionCard: {
    backgroundColor: '#161513',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2c29',
    padding: 12,
    marginBottom: 10,
  },
  sessionCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sessionVehicleId: {
    color: '#f8fafc',
    fontSize: 12,
    fontWeight: 'bold',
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
    fontSize: 8,
    fontWeight: 'bold',
  },
  sessionTime: {
    color: '#64748b',
    fontSize: 10,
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
    backgroundColor: '#0f0e0d',
    borderWidth: 1,
    borderColor: '#2e2c29',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    marginRight: 6,
    marginVertical: 2,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: 'bold',
  },
});
