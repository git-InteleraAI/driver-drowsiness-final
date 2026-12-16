import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Vibration,
  Image,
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
} from 'lucide-react-native';
import { tripsApi, PassengerDashboardResponse } from '../services/api';
import { Theme } from '../constants/theme';

export default function DashboardScreen({
  route,
  navigation,
}: {
  route: any;
  navigation: any;
}) {
  const {
    tripId,
    vehicleId,
    routeName,
    passengerName,
  } = route.params || {
    tripId: '',
    vehicleId: 'Unknown',
    routeName: 'Unknown Route',
    passengerName: 'Passenger',
  };

  const [dashboard, setDashboard] =
    useState<PassengerDashboardResponse>({
      vehicle_id: vehicleId,
      route_name: routeName,
      trip_status: 'ACTIVE',
      driver_safety_status: 'NORMAL', // Updated to match backend default
      latest_alert: 'Initializing connection...',
      current_speed: 0,
      location_name: 'Checking position...',
      map_supported: false,
      last_updated: new Date().toISOString(),
      passenger_name: passengerName || 'Passenger',
    });

  const [staleConnection, setStaleConnection] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const fetchStatus = async () => {
      if (!tripId) {
        console.warn('Passenger Dashboard: tripId is missing');
        return;
      }

      try {
        const data = await tripsApi.getDashboard(tripId);

        console.log(
          'PASSENGER DASHBOARD RESPONSE:',
          JSON.stringify(data, null, 2)
        );

        if (!isMounted) return;

        /*
         * IMPORTANT:
         *
         * Do NOT redirect to Verify for every status other than ACTIVE.
         *
         * The dashboard is already successfully opened after PNR
         * verification. A temporary PENDING/other backend state should
         * not destroy the passenger's active-trip information.
         *
         * Only leave the dashboard when the trip is explicitly finished
         * or cancelled.
         */
        if (
          data.trip_status === 'COMPLETED' ||
          data.trip_status === 'CANCELLED'
        ) {
          console.log(
            'Passenger trip ended:',
            data.trip_status
          );

          try {
            await AsyncStorage.removeItem('active_trip_id');
            await AsyncStorage.removeItem('active_vehicle_id');
            await AsyncStorage.removeItem('active_route_name');
          } catch (storageErr) {
            console.error(
              'Failed to clear completed trip info:',
              storageErr
            );
          }

          if (isMounted) {
            navigation.replace('Verify', {
              passengerName,
            });
          }

          return;
        }

        /*
         * For ACTIVE, PENDING, or any temporary backend state,
         * keep the passenger on the dashboard and continue polling.
         */
        setDashboard(data);
        setLoading(false);

        /*
         * Check telemetry data age for stale connection warning.
         *
         * This does NOT redirect the user.
         * It only changes the UI to "Connection Lost".
         */
        if (data.last_updated) {
          const updatedTime = new Date(
            data.last_updated
          ).getTime();

          const now = new Date().getTime();

          const dataAgeSeconds =
            (now - updatedTime) / 1000;

          if (dataAgeSeconds > 30) {
            setStaleConnection(true);
          } else {
            setStaleConnection(false);
          }
        } else {
          setStaleConnection(true);
        }

        /*
         * Passenger UI Haptic Notifications
         * Updated to match exactly with the 3-tier backend statuses.
         */
        const currentStatus = data.driver_safety_status ? data.driver_safety_status.toUpperCase() : 'NORMAL';
        if (currentStatus === 'HIGH RISK') {
          Vibration.vibrate([0, 200, 100, 200]);
        } else if (currentStatus === 'WARNING') {
          Vibration.vibrate(200);
        }
      } catch (err) {
        /*
         * Do not navigate away when one polling request fails.
         *
         * The next polling request will automatically retry.
         */
        console.error(
          'Error polling dashboard status:',
          err
        );
      }
    };

    /*
     * Initial dashboard request.
     */
    fetchStatus();

    /*
     * Continue polling every 1.5 seconds.
     */
    const interval = setInterval(fetchStatus, 1500);

    return () => {
      isMounted = false;
      clearInterval(interval);
      Vibration.cancel();
    };
  }, [tripId, navigation, passengerName]);

  const handleExitTrip = async () => {
    try {
      await AsyncStorage.removeItem('active_trip_id');
      await AsyncStorage.removeItem('active_vehicle_id');
      await AsyncStorage.removeItem('active_route_name');
    } catch (e) {
      console.error(
        'Failed to clear active trip info:',
        e
      );
    }

    navigation.replace('Verify', {
      passengerName,
    });
  };

  const getStatusStyle = (
    status: string,
    isStale: boolean
  ) => {
    if (isStale) {
      return {
        bg: '#FFF7E6',
        text: Theme.colors.warning,
        border: Theme.colors.warning,
        icon: (
          <Radio
            size={28}
            color={Theme.colors.warning}
          />
        ),
      };
    }

    const currentStatus = status ? status.toUpperCase() : 'NORMAL';

    switch (currentStatus) {
      case 'NORMAL':
      case 'SAFE':
        return {
          bg: '#EAF8EF',
          text: Theme.colors.brandEmerald,
          border: Theme.colors.brandBrightGreen,
          icon: (
            <ShieldCheck
              size={28}
              color={Theme.colors.brandEmerald}
            />
          ),
        };

      case 'WARNING':
        return {
          bg: '#FFF7E6',
          text: Theme.colors.warning,
          border: Theme.colors.warning,
          icon: (
            <AlertTriangle
              size={28}
              color={Theme.colors.warning}
            />
          ),
        };

      case 'HIGH RISK':
      default:
        return {
          bg: '#FEF2F2',
          text: Theme.colors.error,
          border: Theme.colors.error,
          icon: (
            <AlertTriangle
              size={28}
              color={Theme.colors.error}
            />
          ),
        };
    }
  };

  const statusStyle = getStatusStyle(
    dashboard.driver_safety_status,
    staleConnection
  );

  return (
    <SafeAreaView
      style={styles.container}
      edges={['top', 'left', 'right', 'bottom']}
    >
      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleGroup}>
          <Image
            source={require('../../images/drivko_logo-nobg.png')}
            style={{
              width: 110,
              height: 42,
            }}
            resizeMode="contain"
          />
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() =>
              navigation.navigate('History')
            }
          >
            <Clock
              size={16}
              color={Theme.colors.brandGray}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() =>
              navigation.navigate('Reports')
            }
          >
            <Activity
              size={16}
              color={Theme.colors.brandGray}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.exitBtn}
            onPress={handleExitTrip}
          >
            <LogOut
              size={16}
              color={Theme.colors.error}
            />

            <Text style={styles.exitBtnText}>
              Exit Trip
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
      >
        {/* Large Safety Status Card */}
        <View
          style={[
            styles.statusCard,
            {
              backgroundColor: statusStyle.bg,
              borderColor: statusStyle.border,
            },
          ]}
        >
          <View style={styles.statusRow}>
            {statusStyle.icon}

            <View
              style={styles.statusTextContainer}
            >
              <Text style={styles.statusLabel}>
                DRIVER SAFETY STATUS
              </Text>

              <Text
                style={[
                  styles.statusValue,
                  {
                    color: statusStyle.text,
                  },
                ]}
              >
                {staleConnection
                  ? 'Connection Lost'
                  : dashboard.driver_safety_status}
              </Text>
            </View>
          </View>

          <View style={styles.statusDivider} />

          <View
            style={styles.alertDetailContainer}
          >
            <Text style={styles.alertDetailLabel}>
              Latest Safety Feed:
            </Text>

            <Text style={styles.alertDetailText}>
              {staleConnection
                ? 'Searching for safety monitor signal. Live status will resume automatically once the system is online.'
                : dashboard.latest_alert}
            </Text>
          </View>
        </View>

        {/* Trip Meta Information */}
        <Text style={styles.sectionTitle}>
          Trip Details
        </Text>

        <View style={styles.infoCard}>
          {dashboard.passenger_name ? (
            <>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>
                  Passenger Name
                </Text>

                <Text style={styles.infoValueText}>
                  {dashboard.passenger_name}
                </Text>
              </View>

              <View style={styles.infoSeparator} />
            </>
          ) : null}

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>
              Route
            </Text>

            <Text style={styles.infoValueText}>
              {dashboard.route_name}
            </Text>
          </View>

          <View style={styles.infoSeparator} />

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>
              Vehicle Number
            </Text>

            <Text style={styles.infoValueText}>
              {dashboard.vehicle_id}
            </Text>
          </View>

          <View style={styles.infoSeparator} />

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>
              Trip Status
            </Text>

            <View style={styles.activePill}>
              <Text style={styles.activePillText}>
                {dashboard.trip_status}
              </Text>
            </View>
          </View>
        </View>

        {/* Live Gauges */}
        <Text style={styles.sectionTitle}>
          Live Telemetry
        </Text>

        <View
          style={[
            styles.telemetryContainer,
            staleConnection && {
              opacity: 0.5,
            },
          ]}
        >
          <View style={styles.telemetryCard}>
            <View style={styles.telemetryHeader}>
              <Compass
                size={18}
                color={Theme.colors.brandEmerald}
              />

              <Text style={styles.telemetryLabel}>
                Current Speed
              </Text>
            </View>

            <Text style={styles.speedText}>
              {staleConnection
                ? '--'
                : dashboard.current_speed}
            </Text>

            <Text style={styles.speedUnit}>
              {staleConnection
                ? 'OFFLINE'
                : 'KM/H'}
            </Text>
          </View>

          <View style={styles.telemetryCard}>
            <View style={styles.telemetryHeader}>
              <MapPin
                size={18}
                color={Theme.colors.brandEmerald}
              />

              <Text style={styles.telemetryLabel}>
                Current Location
              </Text>
            </View>

            <Text
              style={styles.locationText}
              numberOfLines={2}
            >
              {staleConnection &&
                dashboard.location_name &&
                !dashboard.location_name.startsWith(
                  'Last Known:'
                )
                ? `Last Known: ${dashboard.location_name}`
                : dashboard.location_name}
            </Text>

            {dashboard.map_supported &&
              !staleConnection && (
                <View style={styles.mapBadge}>
                  <RefreshCw
                    size={10}
                    color={
                      Theme.colors.brandEmerald
                    }
                    style={{
                      marginRight: 4,
                    }}
                  />

                  <Text style={styles.mapBadgeText}>
                    GPS Sync OK
                  </Text>
                </View>
              )}
          </View>
        </View>

        {/* Map Placeholder */}
        <View
          style={[
            styles.mapContainer,
            staleConnection && {
              opacity: 0.5,
            },
          ]}
        >
          <View style={styles.mapPlaceholder}>
            <MapPin
              size={32}
              color={Theme.colors.brandEmerald}
            />

            <Text style={styles.mapText}>
              {staleConnection
                ? 'Live Route Map (Offline)'
                : 'Live Route Map Tracking'}
            </Text>

            <Text style={styles.mapSubText}>
              {staleConnection
                ? 'GPS signal lost'
                : 'GPS position sync active'}
            </Text>
          </View>
        </View>

        <Text style={styles.lastUpdatedText}>
          Last Synced:{' '}
          {new Date(
            dashboard.last_updated
          ).toLocaleTimeString()}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Theme.colors.card,
    borderBottomWidth: 1,
    borderColor: Theme.colors.border,
  },

  headerTitleGroup: {
    flexDirection: 'column',
  },

  brandTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Theme.colors.brandEmerald,
    letterSpacing: 1,
  },

  brandSubtitle: {
    fontSize: 10,
    color: Theme.colors.brandGray,
    fontWeight: 'bold',
  },

  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(220, 38, 38, 0.2)',
  },

  exitBtnText: {
    fontSize: 11,
    color: Theme.colors.error,
    fontWeight: 'bold',
    marginLeft: 6,
  },

  headerIconBtn: {
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(100, 116, 139, 0.15)',
    backgroundColor: Theme.colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },

  statusCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    marginBottom: 20,
    shadowColor: Theme.colors.brandDarkBlue,
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  statusTextContainer: {
    marginLeft: 14,
  },

  statusLabel: {
    fontSize: 9,
    fontWeight: 'bold',
    color: Theme.colors.brandGray,
    letterSpacing: 1,
  },

  statusValue: {
    fontSize: 20,
    fontWeight: 'bold',
    marginTop: 2,
  },

  statusDivider: {
    height: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
    marginVertical: 14,
  },

  alertDetailContainer: {
    flexDirection: 'column',
  },

  alertDetailLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: Theme.colors.brandGray,
    marginBottom: 4,
  },

  alertDetailText: {
    fontSize: 14,
    color: Theme.colors.brandDarkBlue,
    fontWeight: '600',
  },

  sectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: Theme.colors.brandGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 8,
  },

  infoCard: {
    backgroundColor: Theme.colors.card,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    paddingVertical: 4,
    paddingHorizontal: 16,
    marginBottom: 20,
  },

  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },

  infoLabel: {
    fontSize: 13,
    color: Theme.colors.brandGray,
    fontWeight: '600',
  },

  infoValueText: {
    fontSize: 13,
    color: Theme.colors.brandDarkBlue,
    fontWeight: 'bold',
    maxWidth: '65%',
    textAlign: 'right',
  },

  infoSeparator: {
    height: 1,
    backgroundColor: Theme.colors.border,
  },

  activePill: {
    backgroundColor: '#EAF8EF',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Theme.colors.brandBrightGreen,
  },

  activePillText: {
    color: Theme.colors.brandEmerald,
    fontSize: 10,
    fontWeight: 'bold',
  },

  telemetryContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },

  telemetryCard: {
    width: '48%',
    backgroundColor: Theme.colors.card,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
  },

  telemetryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },

  telemetryLabel: {
    fontSize: 11,
    color: Theme.colors.brandGray,
    fontWeight: 'bold',
    marginLeft: 6,
  },

  speedText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
  },

  speedUnit: {
    fontSize: 10,
    color: Theme.colors.brandGray,
    fontWeight: 'bold',
    marginTop: 2,
  },

  locationText: {
    fontSize: 12,
    color: Theme.colors.brandDarkBlue,
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 4,
  },

  mapBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    backgroundColor: '#EAF8EF',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },

  mapBadgeText: {
    fontSize: 8,
    color: Theme.colors.brandEmerald,
    fontWeight: 'bold',
  },

  mapContainer: {
    height: 140,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.card,
    marginBottom: 20,
  },

  mapPlaceholder: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },

  mapText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    marginTop: 10,
  },

  mapSubText: {
    fontSize: 10,
    color: Theme.colors.brandGray,
    marginTop: 2,
  },

  lastUpdatedText: {
    textAlign: 'center',
    color: Theme.colors.brandGray,
    fontSize: 10,
    fontWeight: '600',
  },
});