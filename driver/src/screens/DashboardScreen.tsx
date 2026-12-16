import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Vibration,
  Image,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AlertTriangle,
  MapPin,
  Compass,
  ShieldCheck,
  LogOut,
  RefreshCw,
  Radio,
  Clock,
  Activity,
  Users,
  Play,
  Bus,
  Ticket,
} from 'lucide-react-native';
import {
  sessionsApi,
  tripsApi,
  setAuthToken,
  PassengerDashboardResponse,
  SessionResponse,
} from '../services/api';
import { Theme } from '../constants/theme';

export default function DashboardScreen({ route, navigation }: { route: any; navigation: any }) {
  const { driverName } = route.params || { driverName: 'Driver' };

  const [activeSession, setActiveSession] = useState<SessionResponse | null>(null);
  const [assignedTrip, setAssignedTrip] = useState<any>(null);
  const [passengers, setPassengers] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [startingSession, setStartingSession] = useState(false);
  const [dashboard, setDashboard] = useState<PassengerDashboardResponse | null>(null);
  const [staleConnection, setStaleConnection] = useState(false);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    try {
      const token = await AsyncStorage.getItem('jwt_token');
      if (!token) {
        navigation.replace('Login');
        return;
      }
      setAuthToken(token);

      const history = await sessionsApi.getHistory();
      if (history && history.length > 0 && !history[0].ended_at) {
        setActiveSession(history[0]);
      } else {
        const trip = await tripsApi.getAssignedTrip();
        if (trip) {
          setAssignedTrip(trip);
          const pax = await tripsApi.getTripPassengers(trip.id);
          setPassengers(pax || []);
        } else {
          setAssignedTrip(null);
          setPassengers([]);
        }
      }
    } catch (err: any) {
      console.error('Failed to load dashboard data:', err);
      if (err.message && err.message.includes('credentials')) {
        await AsyncStorage.removeItem('jwt_token');
        navigation.replace('Login');
      }
    } finally {
      setLoading(false);
    }
  }, [navigation]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Telemetry polling for active driving sessions
  useEffect(() => {
    let isMounted = true;
    let interval: NodeJS.Timeout;

    const fetchStatus = async () => {
      if (!activeSession) return;
      try {
        const latestEvent = await sessionsApi.getLatestEvent(activeSession.id);
        if (!isMounted) return;

        if (latestEvent) {
          const isStale = (new Date().getTime() - new Date(latestEvent.timestamp).getTime()) / 1000 > 30;
          setStaleConnection(isStale);

          setDashboard({
            vehicle_id: activeSession.vehicle_id,
            route_name: assignedTrip?.route_name || 'Active Route',
            trip_status: 'ACTIVE',
            driver_safety_status: latestEvent.status || 'NORMAL',
            latest_alert: latestEvent.reason || 'Monitoring active...',
            current_speed: latestEvent.speed || 0,
            location_name: `Lat: ${latestEvent.latitude?.toFixed(4) || 'N/A'}, Lng: ${latestEvent.longitude?.toFixed(4) || 'N/A'}`,
            map_supported: true,
            last_updated: latestEvent.timestamp,
          });

          if (latestEvent.status === 'HIGH RISK') {
            Vibration.vibrate([0, 200, 100, 200]);
          } else if (latestEvent.status === 'WARNING') {
            Vibration.vibrate(200);
          }
        }
      } catch (err) {
        console.error('Error polling dashboard status:', err);
      }
    };

    if (activeSession) {
      fetchStatus();
      interval = setInterval(fetchStatus, 2000);
    }

    return () => {
      isMounted = false;
      if (interval) clearInterval(interval);
      Vibration.cancel();
    };
  }, [activeSession, assignedTrip]);

  const handleStartSession = async () => {
    if (!assignedTrip?.vehicle_id) return;
    setStartingSession(true);
    try {
      const session = await sessionsApi.start(assignedTrip.vehicle_id);
      setActiveSession(session);
      setDashboard({
        vehicle_id: session.vehicle_id,
        route_name: assignedTrip.route_name,
        trip_status: 'ACTIVE',
        driver_safety_status: 'NORMAL',
        latest_alert: 'Session Initialized',
        current_speed: 0,
        map_supported: true,
        last_updated: new Date().toISOString(),
      });
    } catch (err: any) {
      alert(err.message || 'Failed to start session.');
    } finally {
      setStartingSession(false);
    }
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    try {
      await sessionsApi.end(activeSession.id);
      setActiveSession(null);
      setDashboard(null);
      loadInitialData();
    } catch (err: any) {
      alert(err.message || 'Failed to end session');
    }
  };

  const handleLogout = async () => {
    try {
      await AsyncStorage.removeItem('jwt_token');
      await AsyncStorage.removeItem('driver_name');
    } catch (e) {}
    navigation.replace('Login');
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Theme.colors.brandEmerald} />
          <Text style={{ marginTop: 12, color: Theme.colors.brandGray }}>Loading assignments...</Text>
        </View>
      </SafeAreaView>
    );
  }

  // View: No Active Session (Assigned Trip & Passenger List View)
  if (!activeSession) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Image source={require('../../images/drivko_logo-nobg.png')} style={{ width: 110, height: 42 }} resizeMode="contain" />
          <TouchableOpacity style={styles.exitBtn} onPress={handleLogout}>
            <LogOut size={16} color={Theme.colors.error} />
            <Text style={styles.exitBtnText}>Logout</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.preTripScroll}>
          <Text style={styles.welcomeText}>Welcome, {driverName}</Text>

          {!assignedTrip ? (
            <View style={styles.noTripCard}>
              <Bus size={48} color={Theme.colors.border} />
              <Text style={styles.noTripText}>No trip assigned yet.</Text>
              <Text style={styles.noTripSubText}>Please wait for the administrator to assign a vehicle and route to you.</Text>
              <TouchableOpacity style={styles.refreshBtn} onPress={loadInitialData}>
                <RefreshCw size={16} color="#fff" style={{ marginRight: 8 }} />
                <Text style={styles.refreshBtnText}>Check for Assignments</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.assignedCard}>
                <View style={styles.assignedHeader}>
                  <Text style={styles.assignedLabel}>ASSIGNED ROUTE</Text>
                  <Text style={styles.assignedRoute}>{assignedTrip.route_name}</Text>
                </View>
                <View style={styles.vehicleRow}>
                  <Bus size={20} color={Theme.colors.brandEmerald} />
                  <Text style={styles.vehicleIdText}>{assignedTrip.vehicle_id}</Text>
                </View>
              </View>

              <Text style={styles.sectionTitle}>Passenger Manifest ({passengers.length})</Text>
              {passengers.length === 0 ? (
                <Text style={styles.noPassengersText}>No passengers assigned to this trip manifest.</Text>
              ) : (
                <View style={styles.manifestContainer}>
                  {passengers.map((pax, index) => (
                    <View key={index} style={styles.paxItem}>
                      <View style={styles.paxAvatar}>
                        <Text style={styles.paxAvatarText}>{pax.passenger_name?.charAt(0) || 'P'}</Text>
                      </View>
                      <View style={styles.paxInfo}>
                        <Text style={styles.paxName}>{pax.passenger_name}</Text>
                        <View style={styles.paxTicketRow}>
                          <Ticket size={12} color={Theme.colors.brandGray} />
                          <Text style={styles.paxTicketText}>{pax.pnr_number || pax.ticket_number || pax.serial_number || 'Ticket Active'}</Text>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <TouchableOpacity style={styles.startBtn} onPress={handleStartSession} disabled={startingSession}>
                {startingSession ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Play size={18} color="#fff" style={{ marginRight: 8 }} />
                    <Text style={styles.startBtnText}>Start Driving Session</Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity style={styles.historyBtn} onPress={() => navigation.navigate('History')}>
            <Text style={styles.historyBtnText}>View Past Sessions</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // View: Active Driving Session (Telemetry Monitoring)
  const getStatusStyle = (status: string, isStale: boolean) => {
    if (isStale) return { bg: '#FFF7E6', text: Theme.colors.warning, border: Theme.colors.warning, icon: <Radio size={28} color={Theme.colors.warning} /> };
    
    const currentStatus = status ? status.toUpperCase() : 'NORMAL';

    switch (currentStatus) {
      case 'NORMAL':
      case 'SAFE':
        return { bg: '#EAF8EF', text: Theme.colors.brandEmerald, border: Theme.colors.brandBrightGreen, icon: <ShieldCheck size={28} color={Theme.colors.brandEmerald} /> };
      
      case 'WARNING':
        return { bg: '#FFF7E6', text: Theme.colors.warning, border: Theme.colors.warning, icon: <AlertTriangle size={28} color={Theme.colors.warning} /> };
      
      case 'HIGH RISK':
      default:
        return { bg: '#FEF2F2', text: Theme.colors.error, border: Theme.colors.error, icon: <AlertTriangle size={28} color={Theme.colors.error} /> };
    }
  };

  const statusStyle = getStatusStyle(dashboard?.driver_safety_status || 'NORMAL', staleConnection);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.header}>
        <Image source={require('../../images/drivko_logo-nobg.png')} style={{ width: 110, height: 42 }} resizeMode="contain" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => navigation.navigate('History')}>
            <Clock size={16} color={Theme.colors.brandGray} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => navigation.navigate('Reports')}>
            <Activity size={16} color={Theme.colors.brandGray} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.exitBtn} onPress={handleEndSession}>
            <LogOut size={16} color={Theme.colors.error} />
            <Text style={styles.exitBtnText}>End Session</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={[styles.statusCard, { backgroundColor: statusStyle.bg, borderColor: statusStyle.border }]}>
          <View style={styles.statusRow}>
            {statusStyle.icon}
            <View style={styles.statusTextContainer}>
              <Text style={styles.statusLabel}>MY SAFETY STATUS</Text>
              <Text style={[styles.statusValue, { color: statusStyle.text }]}>
                {staleConnection ? 'Connection Lost' : (dashboard?.driver_safety_status || 'NORMAL')}
              </Text>
            </View>
          </View>
          <View style={styles.statusDivider} />
          <View style={styles.alertDetailContainer}>
            <Text style={styles.alertDetailLabel}>Latest Safety Feed:</Text>
            <Text style={styles.alertDetailText}>
              {staleConnection ? 'Camera feed offline. System will resume automatically when connection restores.' : (dashboard?.latest_alert || 'System Active')}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.passengerBtn}
          onPress={() => navigation.navigate('PassengerList', { sessionId: activeSession.id, vehicleId: activeSession.vehicle_id })}
        >
          <Users size={20} color="#fff" />
          <Text style={styles.passengerBtnText}>View Passenger List</Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Live Telemetry</Text>
        <View style={[styles.telemetryContainer, staleConnection && { opacity: 0.5 }]}>
          <View style={styles.telemetryCard}>
            <View style={styles.telemetryHeader}>
              <Compass size={18} color={Theme.colors.brandEmerald} />
              <Text style={styles.telemetryLabel}>Current Speed</Text>
            </View>
            <Text style={styles.speedText}>{staleConnection ? '--' : (dashboard?.current_speed || 0)}</Text>
            <Text style={styles.speedUnit}>{staleConnection ? 'OFFLINE' : 'KM/H'}</Text>
          </View>

          <View style={styles.telemetryCard}>
            <View style={styles.telemetryHeader}>
              <MapPin size={18} color={Theme.colors.brandEmerald} />
              <Text style={styles.telemetryLabel}>Current Location</Text>
            </View>
            <Text style={styles.locationText} numberOfLines={2}>
              {dashboard?.location_name || 'Acquiring...'}
            </Text>
          </View>
        </View>

        <Text style={styles.lastUpdatedText}>
          Last Synced: {dashboard?.last_updated ? new Date(dashboard.last_updated).toLocaleTimeString() : '...'}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.colors.background },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: Theme.colors.card, borderBottomWidth: 1, borderColor: Theme.colors.border },
  exitBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(220, 38, 38, 0.2)' },
  exitBtnText: { fontSize: 11, color: Theme.colors.error, fontWeight: 'bold', marginLeft: 6 },
  headerIconBtn: { padding: 7, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(100, 116, 139, 0.15)', backgroundColor: Theme.colors.card, alignItems: 'center', justifyContent: 'center' },
  preTripScroll: { padding: 24, paddingBottom: 40 },
  welcomeText: { fontSize: 24, fontWeight: 'bold', color: Theme.colors.brandDarkBlue, marginBottom: 20 },
  noTripCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 12, padding: 30, alignItems: 'center', marginTop: 20 },
  noTripText: { fontSize: 16, fontWeight: 'bold', color: Theme.colors.brandDarkBlue, marginTop: 16, marginBottom: 8 },
  noTripSubText: { fontSize: 13, color: Theme.colors.brandGray, textAlign: 'center', marginBottom: 24 },
  refreshBtn: { flexDirection: 'row', backgroundColor: Theme.colors.brandEmerald, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 8, alignItems: 'center' },
  refreshBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 14 },
  assignedCard: { backgroundColor: '#EAF8EF', borderWidth: 1, borderColor: Theme.colors.brandBrightGreen, borderRadius: 12, padding: 20, marginBottom: 24 },
  assignedHeader: { marginBottom: 12 },
  assignedLabel: { fontSize: 10, fontWeight: 'bold', color: Theme.colors.brandEmerald, letterSpacing: 1, marginBottom: 4 },
  assignedRoute: { fontSize: 18, fontWeight: 'bold', color: Theme.colors.brandDarkBlue },
  vehicleRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(11, 126, 82, 0.2)' },
  vehicleIdText: { fontSize: 16, fontWeight: 'bold', color: Theme.colors.brandDarkBlue, marginLeft: 10 },
  sectionTitle: { fontSize: 13, fontWeight: 'bold', color: Theme.colors.brandGray, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 },
  manifestContainer: { backgroundColor: '#fff', borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 12, overflow: 'hidden', marginBottom: 24 },
  paxItem: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: Theme.colors.border },
  paxAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: Theme.colors.brandLightTeal, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  paxAvatarText: { color: Theme.colors.brandEmerald, fontWeight: 'bold', fontSize: 16 },
  paxInfo: { flex: 1 },
  paxName: { fontSize: 14, fontWeight: 'bold', color: Theme.colors.brandDarkBlue, marginBottom: 4 },
  paxTicketRow: { flexDirection: 'row', alignItems: 'center' },
  paxTicketText: { fontSize: 11, color: Theme.colors.brandGray, marginLeft: 4, fontWeight: '500' },
  noPassengersText: { fontSize: 13, color: Theme.colors.brandGray, fontStyle: 'italic', marginBottom: 24 },
  startBtn: { backgroundColor: Theme.colors.brandEmerald, flexDirection: 'row', height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  startBtnText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  historyBtn: { marginTop: 24, alignItems: 'center' },
  historyBtnText: { color: Theme.colors.brandEmerald, fontWeight: 'bold' },
  scrollContent: { padding: 20, paddingBottom: 40 },
  statusCard: { borderRadius: 16, borderWidth: 1, padding: 20, marginBottom: 20, shadowColor: Theme.colors.brandDarkBlue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center' },
  statusTextContainer: { marginLeft: 14 },
  statusLabel: { fontSize: 9, fontWeight: 'bold', color: Theme.colors.brandGray, letterSpacing: 1 },
  statusValue: { fontSize: 20, fontWeight: 'bold', marginTop: 2 },
  statusDivider: { height: 1, backgroundColor: 'rgba(0, 0, 0, 0.05)', marginVertical: 14 },
  alertDetailContainer: { flexDirection: 'column' },
  alertDetailLabel: { fontSize: 11, fontWeight: 'bold', color: Theme.colors.brandGray, marginBottom: 4 },
  alertDetailText: { fontSize: 14, color: Theme.colors.brandDarkBlue, fontWeight: '600' },
  passengerBtn: { backgroundColor: Theme.colors.brandDarkBlue, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: 12, marginBottom: 20 },
  passengerBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 14, marginLeft: 10 },
  telemetryContainer: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  telemetryCard: { width: '48%', backgroundColor: Theme.colors.card, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 12, padding: 16, alignItems: 'center' },
  telemetryHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  telemetryLabel: { fontSize: 11, color: Theme.colors.brandGray, fontWeight: 'bold', marginLeft: 6 },
  speedText: { fontSize: 32, fontWeight: 'bold', color: Theme.colors.brandDarkBlue },
  speedUnit: { fontSize: 10, color: Theme.colors.brandGray, fontWeight: 'bold', marginTop: 2 },
  locationText: { fontSize: 12, color: Theme.colors.brandDarkBlue, fontWeight: 'bold', textAlign: 'center', marginTop: 4 },
  lastUpdatedText: { textAlign: 'center', color: Theme.colors.brandGray, fontSize: 10, fontWeight: '600' },
});