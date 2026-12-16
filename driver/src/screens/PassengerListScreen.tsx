import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Users, Ticket, RefreshCw } from 'lucide-react-native';
import { sessionsApi } from '../services/api';
import { Theme } from '../constants/theme';

export default function PassengerListScreen({ navigation, route }: { navigation: any, route: any }) {
  const { sessionId, vehicleId } = route.params;
  const [passengers, setPassengers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchPassengers = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await sessionsApi.getPassengers(sessionId);
      setPassengers(data);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch passengers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (sessionId) {
      fetchPassengers();
    } else {
      setLoading(false);
      setError('No active session provided');
    }
  }, [sessionId]);

  const renderPassengerCard = ({ item }: { item: any }) => (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{item.passenger_name.charAt(0).toUpperCase()}</Text>
        </View>
        <Text style={styles.passengerName}>{item.passenger_name}</Text>
      </View>
      <View style={styles.cardBody}>
        {item.pnr_number && (
          <View style={styles.ticketRow}>
            <Ticket size={14} color={Theme.colors.brandGray} />
            <Text style={styles.ticketText}>PNR: <Text style={styles.ticketValue}>{item.pnr_number}</Text></Text>
          </View>
        )}
        {item.ticket_number && (
          <View style={styles.ticketRow}>
            <Ticket size={14} color={Theme.colors.brandGray} />
            <Text style={styles.ticketText}>TKT: <Text style={styles.ticketValue}>{item.ticket_number}</Text></Text>
          </View>
        )}
        {item.serial_number && (
          <View style={styles.ticketRow}>
            <Ticket size={14} color={Theme.colors.brandGray} />
            <Text style={styles.ticketText}>SRL: <Text style={styles.ticketValue}>{item.serial_number}</Text></Text>
          </View>
        )}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ArrowLeft size={24} color={Theme.colors.brandDarkBlue} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Passenger List</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.vehicleBanner}>
        <Users size={20} color={Theme.colors.brandEmerald} />
        <Text style={styles.vehicleText}>Vehicle: {vehicleId}</Text>
      </View>

      {loading && passengers.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Theme.colors.brandEmerald} />
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={fetchPassengers}>
            <RefreshCw size={16} color="#fff" style={{ marginRight: 8 }} />
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={passengers}
          keyExtractor={(item, index) => index.toString()}
          renderItem={renderPassengerCard}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchPassengers} />}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No passengers found for this trip.</Text>
            </View>
          }
        />
      )}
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: Theme.colors.brandWhite,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.border,
  },
  backBtn: {
    padding: 8,
    marginLeft: -8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
  },
  vehicleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E6F4F1',
    padding: 16,
    marginHorizontal: 20,
    marginTop: 20,
    borderRadius: 8,
  },
  vehicleText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    marginLeft: 10,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  listContent: {
    padding: 20,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: Theme.colors.brandWhite,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    shadowColor: Theme.colors.brandDarkBlue,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.border,
    paddingBottom: 12,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Theme.colors.brandEmerald,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  passengerName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
  },
  cardBody: {
    gap: 8,
  },
  ticketRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ticketText: {
    fontSize: 12,
    color: Theme.colors.brandGray,
    marginLeft: 8,
  },
  ticketValue: {
    fontWeight: '600',
    color: Theme.colors.brandDarkBlue,
  },
  errorText: {
    color: Theme.colors.error,
    fontSize: 14,
    marginBottom: 16,
    textAlign: 'center',
  },
  retryBtn: {
    flexDirection: 'row',
    backgroundColor: Theme.colors.brandEmerald,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  retryText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  emptyContainer: {
    alignItems: 'center',
    marginTop: 40,
  },
  emptyText: {
    color: Theme.colors.brandGray,
    fontSize: 14,
  },
});
