import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ticket, LogOut, ShieldAlert, Clock, Activity } from 'lucide-react-native';
import { tripsApi, authApi } from '../services/api';
import { Theme } from '../constants/theme';

export default function VerifyScreen({ route, navigation }: { route: any; navigation: any }) {
  const { passengerName } = route.params || { passengerName: 'Passenger' };
  const [referenceNumber, setReferenceNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleVerify = async () => {
    const trimmedRef = referenceNumber.trim();
    if (!trimmedRef) {
      setError('Please enter a ticket reference number.');
      return;
    }

    setError('');
    setLoading(true);

    try {
      const response = await tripsApi.verify(trimmedRef);

      // Save trip metadata for startup recovery
      await AsyncStorage.setItem('active_trip_id', response.trip_id);
      await AsyncStorage.setItem('active_vehicle_id', response.vehicle_id);
      await AsyncStorage.setItem('active_route_name', response.route_name);

      // Navigate to passenger dashboard with active trip ID
      navigation.replace('Dashboard', {
        tripId: response.trip_id,
        vehicleId: response.vehicle_id,
        routeName: response.route_name,
        passengerName,
      });
    } catch (err: any) {
      setError(err.message || 'Verification failed. Please check the reference number.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    authApi.logout();
    try {
      await AsyncStorage.removeItem('jwt_token');
      await AsyncStorage.removeItem('passenger_name');
      await AsyncStorage.removeItem('active_trip_id');
      await AsyncStorage.removeItem('active_vehicle_id');
      await AsyncStorage.removeItem('active_route_name');
    } catch (e) {
      console.error('Failed to clear credentials:', e);
    }
    navigation.replace('Login');
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <View style={styles.topHeader}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity style={styles.headerNavBtn} onPress={() => navigation.navigate('History')}>
              <Clock size={16} color={Theme.colors.brandEmerald} />
              <Text style={styles.headerNavText}>History</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.headerNavBtn} onPress={() => navigation.navigate('Reports')}>
              <Activity size={16} color={Theme.colors.brandEmerald} />
              <Text style={styles.headerNavText}>Reports</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
            <LogOut size={18} color={Theme.colors.brandGray} />
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContainer}>
          <View style={styles.headerContainer}>
            <Image
              source={require('../../images/drivko_logo-nobg.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
            <Text style={styles.title}>Welcome, {passengerName}</Text>
            <Text style={styles.subtitle}>Verify Your Active Trip</Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>Enter Ticket Reference Number</Text>
            <Text style={styles.cardDesc}>
              Enter your PNR, Ticket, or Serial number to connect to the vehicle safety dashboard.
            </Text>

            {error ? (
              <View style={styles.errorContainer}>
                <ShieldAlert size={16} color={Theme.colors.error} style={styles.errorIcon} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.inputWrapper}>
              <TextInput
                style={styles.input}
                placeholder="e.g., PNR1002030, TKT998877"
                placeholderTextColor={Theme.colors.brandGray}
                value={referenceNumber}
                onChangeText={setReferenceNumber}
                autoCapitalize="characters"
                autoCorrect={false}
              />
            </View>

            <TouchableOpacity style={styles.submitBtn} onPress={handleVerify} disabled={loading}>
              {loading ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.submitBtnText}>VERIFY TRIP</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.manifestNotes}>
            <Text style={styles.notesTitle}>Accepted Reference Categories:</Text>
            <Text style={styles.notesText}>• PNR Number (e.g. PNR1002030)</Text>
            <Text style={styles.notesText}>• Ticket Number (e.g. TKT998877)</Text>
            <Text style={styles.notesText}>• Serial ID (e.g. SRL112233)</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
    paddingTop: 8,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 8,
    backgroundColor: Theme.colors.background,
  },
  headerNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Theme.colors.brandLightTeal,
    backgroundColor: Theme.colors.card,
  },
  headerNavText: {
    color: Theme.colors.brandDarkBlue,
    fontSize: 12,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Theme.colors.brandLightTeal,
    backgroundColor: Theme.colors.card,
  },
  logoutText: {
    color: Theme.colors.brandGray,
    fontSize: 12,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  headerContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoImage: {
    width: 165,
    height: 70,
    marginBottom: 16,
    marginTop: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 12,
    color: Theme.colors.brandGray,
    marginTop: 4,
    letterSpacing: 1,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  formCard: {
    backgroundColor: Theme.colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 24,
    shadowColor: Theme.colors.brandDarkBlue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 4,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    marginBottom: 6,
  },
  cardDesc: {
    fontSize: 12,
    color: Theme.colors.brandGray,
    lineHeight: 18,
    marginBottom: 20,
  },
  inputWrapper: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 8,
    marginBottom: 16,
    paddingHorizontal: 16,
    height: 48,
    justifyContent: 'center',
  },
  input: {
    color: Theme.colors.brandDarkBlue,
    fontSize: 14,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  submitBtn: {
    backgroundColor: Theme.colors.brandEmerald,
    borderRadius: 8,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  errorContainer: {
    flexDirection: 'row',
    backgroundColor: Theme.colors.errorBg,
    borderWidth: 1,
    borderColor: Theme.colors.error,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    alignItems: 'flex-start',
  },
  errorIcon: {
    marginRight: 8,
    marginTop: 2,
  },
  errorText: {
    flex: 1,
    color: Theme.colors.error,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
  },
  manifestNotes: {
    marginTop: 24,
    backgroundColor: Theme.colors.card,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    padding: 16,
  },
  notesTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    marginBottom: 8,
  },
  notesText: {
    fontSize: 12,
    color: Theme.colors.brandGray,
    lineHeight: 20,
  },
});
