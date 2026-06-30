import React, { useState, useEffect } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Shield, Server, Mail, Lock, User } from 'lucide-react-native';
import { authApi, setApiBaseUrl, getApiBaseUrl, setAuthToken, tripsApi } from '../services/api';
import { Theme } from '../constants/theme';

export default function LoginScreen({ navigation }: { navigation: any }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());
  
  const [isRegister, setIsRegister] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const checkSessionAndTrip = async () => {
      try {
        const savedServerUrl = await AsyncStorage.getItem('server_url');
        if (savedServerUrl) {
          setServerUrl(savedServerUrl);
          setApiBaseUrl(savedServerUrl);
        }

        const token = await AsyncStorage.getItem('jwt_token');
        const name = await AsyncStorage.getItem('passenger_name');

        if (token && name) {
          setAuthToken(token);
          
          // Check if there was an active trip saved
          const savedTripId = await AsyncStorage.getItem('active_trip_id');
          const savedVehicleId = await AsyncStorage.getItem('active_vehicle_id');
          const savedRouteName = await AsyncStorage.getItem('active_route_name');

          if (savedTripId && savedVehicleId && savedRouteName) {
            // Verify if the trip is still active in database
            try {
              const data = await tripsApi.getDashboard(savedTripId);
              if (data && data.trip_status === 'ACTIVE') {
                navigation.replace('Dashboard', {
                  tripId: savedTripId,
                  vehicleId: savedVehicleId,
                  routeName: savedRouteName,
                  passengerName: name,
                });
                return;
              } else {
                // Trip is completed or cancelled, clear trip storage
                await AsyncStorage.removeItem('active_trip_id');
                await AsyncStorage.removeItem('active_vehicle_id');
                await AsyncStorage.removeItem('active_route_name');
              }
            } catch (apiErr) {
              console.warn("Failed to check active trip status on startup:", apiErr);
              // Connection error or trip not found, fallback to verify screen
            }
          }
          
          navigation.replace('Verify', { passengerName: name });
        }
      } catch (err) {
        console.error("Error reading session info on mount:", err);
      } finally {
        setCheckingSession(false);
      }
    };
    checkSessionAndTrip();
  }, []);

  const handleAuth = async () => {
    if (!email || !password || (isRegister && !fullName)) {
      setError('Please fill in all required fields.');
      return;
    }

    setError('');
    setSuccess('');
    setLoading(true);
    
    // Save backend IP address
    setApiBaseUrl(serverUrl);

    try {
      if (isRegister) {
        await authApi.register(email, password, fullName);
        setSuccess('Account created! Please log in.');
        setIsRegister(false);
        setPassword('');
      } else {
        const res = await authApi.login(email, password);
        
        // Persist session variables in storage
        await AsyncStorage.setItem('jwt_token', res.access_token);
        await AsyncStorage.setItem('passenger_name', res.name);
        await AsyncStorage.setItem('server_url', serverUrl);
        
        // Clear forms
        setEmail('');
        setPassword('');
        navigation.replace('Verify', { passengerName: res.name });
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Please verify credentials/server.');
    } finally {
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={Theme.colors.brandEmerald} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContainer}>
          <View style={styles.headerContainer}>
            <View style={styles.logoCircle}>
              <View style={styles.logoAccent}>
                <Shield size={32} color={Theme.colors.brandEmerald} />
              </View>
            </View>
            <Text style={styles.title}>Drivko Safety</Text>
            <Text style={styles.subtitle}>Drive Safe, Stay Connected</Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>{isRegister ? 'Passenger Registration' : 'Passenger Login'}</Text>
            
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {success ? <Text style={styles.successText}>{success}</Text> : null}

            {isRegister && (
              <View style={styles.inputWrapper}>
                <User size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Full Name"
                  placeholderTextColor={Theme.colors.brandGray}
                  value={fullName}
                  onChangeText={setFullName}
                  autoCapitalize="words"
                />
              </View>
            )}

            <View style={styles.inputWrapper}>
              <Mail size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Passenger Email"
                placeholderTextColor={Theme.colors.brandGray}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.inputWrapper}>
              <Lock size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Password"
                placeholderTextColor={Theme.colors.brandGray}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.separator} />
            
            <Text style={styles.sectionLabel}>Backend Server IP</Text>
            <View style={styles.inputWrapper}>
              <Server size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="http://10.0.2.2:8000/api"
                placeholderTextColor={Theme.colors.brandGray}
                value={serverUrl}
                onChangeText={setServerUrl}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <TouchableOpacity style={styles.submitBtn} onPress={handleAuth} disabled={loading}>
              {loading ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.submitBtnText}>
                  {isRegister ? 'REGISTER PROFILE' : 'AUTHENTICATE'}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toggleBtn}
              onPress={() => setIsRegister(!isRegister)}
              disabled={loading}
            >
              <Text style={styles.toggleBtnText}>
                {isRegister ? 'Already registered? Login here' : 'New Passenger? Register profile here'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.footerText}>DRIVKO PASSENGER MODULE v1.0.0</Text>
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
    padding: 24,
    paddingTop: 48,
  },
  headerContainer: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    borderColor: Theme.colors.brandLightTeal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  logoAccent: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.brandEmerald,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 11,
    color: Theme.colors.brandGray,
    marginTop: 4,
    letterSpacing: 1,
    fontWeight: '600',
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
    fontSize: 16,
    fontWeight: 'bold',
    color: Theme.colors.brandDarkBlue,
    marginBottom: 20,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: Theme.colors.brandGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
    marginTop: 4,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 8,
    marginBottom: 16,
    paddingHorizontal: 12,
    height: 48,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    color: Theme.colors.brandDarkBlue,
    fontSize: 14,
  },
  separator: {
    height: 1,
    backgroundColor: Theme.colors.border,
    marginVertical: 12,
  },
  submitBtn: {
    backgroundColor: Theme.colors.brandEmerald,
    borderRadius: 8,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  toggleBtn: {
    marginTop: 16,
    alignItems: 'center',
  },
  toggleBtnText: {
    color: Theme.colors.brandGray,
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    color: Theme.colors.error,
    fontSize: 13,
    marginBottom: 16,
  },
  successText: {
    color: Theme.colors.success,
    fontSize: 13,
    marginBottom: 16,
  },
  footerText: {
    textAlign: 'center',
    color: Theme.colors.brandGray,
    fontSize: 9,
    marginTop: 32,
    letterSpacing: 1,
    fontWeight: 'bold',
  },
});
